// ============================================================
// Edge Function: nf-sefaz
//
// Manifestação de Notas — Fase 4 (SEFAZ com certificado A1; migration 264,
// DECISIONS D33). Body: { acao, ... }.
//
//   certificado_salvar  { arquivo_b64, senha, uf }  → abre o .pfx, confere a senha,
//                       a chave RSA e o CNPJ; grava os metadados e o segredo no
//                       Vault (por raiz de CNPJ). Só admin N2 ou N3.
//   certificado_excluir { raiz }                    → só admin N3.
//   ciencia             { nf_id }   → Ciência da Operação (210210). CCI (notas_fiscais) ou cliente da
//                                     empresa enquanto a nota está com ele (migration 277, D42).
//   confirmacao         { nf_id }   → Confirmação da Operação (210200). CCI.
//   baixar_xml          { nf_id }   → { xml | null, motivo } pela Distribuição DF-e.
//                                     CCI ou cliente da empresa da nota.
//   status              → { ponte } (a ligação com a SEFAZ está configurada?). CCI.
//
// O arquivo e a senha do certificado nunca voltam ao navegador. Cada uso do
// certificado (e o cadastro/remoção) vai para nf_certificado_uso (migration 267).
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { claimsVerificados } from '../_shared/auth-jwt.ts';
import {
  ErroSefaz, lerPfx, deBase64, paraBase64, soDigitos, manifestar, baixarXml, ponteConfigurada,
  EVENTO_CIENCIA, EVENTO_CONFIRMACAO, UFS, carregarNota, registrarUsoCertificado, type QuemUsa,
} from '../_shared/sefaz.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const ACOES = ['certificado_salvar', 'certificado_excluir', 'ciencia', 'confirmacao', 'baixar_xml', 'status'];
const MAX_PFX = 64 * 1024;

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }
  const acao = String(body?.acao || '');
  if (!ACOES.includes(acao)) return json({ error: 'Ação inválida' }, 400);

  // Sessão primeiro (antes de qualquer consulta).
  const c = await claimsVerificados(req);
  const tipo = String(c?.cci_tipo || '');
  if (!['admin', 'cliente'].includes(tipo)) return json({ error: 'Sessão inválida. Entre de novo.' }, 401);
  const perms: string[] = Array.isArray(c?.cci_permissoes) ? c!.cci_permissoes : [];
  const ehCci = tipo === 'admin' && perms.includes('notas_fiscais');
  const nivel = tipo === 'admin' ? Number(c?.cci_nivel_admin) : 0;
  const ehN3 = nivel === 3;
  const ehN2ouN3 = nivel === 2 || nivel === 3;
  const usuario: QuemUsa = { id: c?.cci_usuario_id ? String(c.cci_usuario_id) : null, nome: null, tipo: tipo as 'admin' | 'cliente' };

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  try {
    if (usuario.id) {
      const { data: u } = await supabase.from('cci_usuarios_sistema').select('nome').eq('id', usuario.id).maybeSingle();
      usuario.nome = u?.nome || null;
    }

    if (acao === 'status') {
      if (tipo !== 'admin') throw new ErroSefaz(403, 'Só a CCI.');
      return json({ ponte: ponteConfigurada() });
    }

    if (acao === 'certificado_salvar') {
      if (!ehN2ouN3) throw new ErroSefaz(403, 'Só administrador N2 ou N3 cadastra certificados digitais.');
      const b64 = String(body.arquivo_b64 || '').replace(/^data:[^,]*,/, '');
      if (!b64) throw new ErroSefaz(400, 'Envie o arquivo do certificado (.pfx).');
      const bytes = deBase64(b64);
      if (bytes.length > MAX_PFX) throw new ErroSefaz(400, 'Arquivo grande demais para um certificado A1.');
      const uf = String(body.uf || '').toUpperCase();
      if (!UFS[uf]) throw new ErroSefaz(400, 'Informe a UF da empresa (ex.: ES, SP).');
      const cred = lerPfx(bytes, String(body.senha ?? ''));
      if (cred.validade.getTime() < Date.now()) throw new ErroSefaz(400, `Este certificado venceu em ${cred.validade.toLocaleDateString('pt-BR')}.`);
      // O banco confere de novo o nível do usuário (migration 271)
      const { error } = await supabase.rpc('nf_certificado_salvar', {
        p_usuario_id: usuario.id, p_raiz: cred.cnpj.slice(0, 8), p_cnpj: cred.cnpj, p_titular: cred.titular, p_validade: cred.validade.toISOString(),
        p_uf: uf, p_pfx_b64: paraBase64(bytes), p_senha: String(body.senha ?? ''), p_usuario_nome: usuario.nome,
      });
      if (error) throw new Error(error.message);
      await registrarUsoCertificado(supabase, {
        cnpj: cred.cnpj, finalidade: 'cadastro', resultado: 'ok', quem: usuario,
        detalhe: `${cred.titular || 'Certificado'} · vence em ${cred.validade.toLocaleDateString('pt-BR')} · UF ${uf}`,
      });
      return json({ ok: true, raiz: cred.cnpj.slice(0, 8), cnpj: cred.cnpj, titular: cred.titular, validade: cred.validade.toISOString() });
    }

    if (acao === 'certificado_excluir') {
      if (!ehN3) throw new ErroSefaz(403, 'Só administrador N3 remove certificados digitais.');
      const raiz = soDigitos(body.raiz);
      if (raiz.length !== 8) throw new ErroSefaz(400, 'Raiz de CNPJ inválida.');
      const { data: antes } = await supabase.from('nf_certificado').select('cnpj, titular').eq('raiz', raiz).maybeSingle();
      const { error } = await supabase.rpc('nf_certificado_excluir', { p_usuario_id: usuario.id, p_raiz: raiz });
      if (error) throw new Error(error.message);
      await registrarUsoCertificado(supabase, {
        raiz, cnpj: antes?.cnpj || null, finalidade: 'remocao', resultado: 'ok', quem: usuario,
        detalhe: antes ? `${antes.titular || 'Certificado'} removido do portal` : 'Nenhum certificado cadastrado para a raiz',
      });
      return json({ ok: true });
    }

    // Ações numa nota
    const nfId = String(body?.nf_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(nfId)) throw new ErroSefaz(400, 'nf_id inválido');

    if (acao === 'confirmacao' && !ehCci) {
      throw new ErroSefaz(403, 'Só a CCI (permissão Manifestação de Notas) confirma a operação na SEFAZ.');
    }

    // ciencia e baixar_xml: CCI ou cliente da empresa da nota
    if (!ehCci) {
      if (tipo !== 'cliente' || !perms.includes('notas_fiscais')) throw new ErroSefaz(403, 'Sem permissão para Notas Fiscais.');
      const { data: nota } = await supabase.from('nf_manifestacao').select('cliente_id, status_portal').eq('id', nfId).maybeSingle();
      const { data: cli } = nota ? await supabase.from('clientes').select('chave_api_id, as_rede_id').eq('id', nota.cliente_id).maybeSingle() : { data: null };
      const daRede = cli && ((cli.chave_api_id && String(c?.chave_api_id || '') === cli.chave_api_id)
        || (cli.as_rede_id && String(c?.as_rede_id || '') === cli.as_rede_id));
      const permitidas = c?.empresas_permitidas;
      const empresaOk = !Array.isArray(permitidas) || permitidas.length === 0 || permitidas.map(String).includes(String(nota?.cliente_id));
      if (!daRede || !empresaOk) throw new ErroSefaz(404, 'Nota não encontrada.');
      if (acao === 'ciencia' && !['pendente', 'em_preenchimento', 'devolvida'].includes(nota!.status_portal)) {
        throw new ErroSefaz(409, 'Esta nota já está com a CCI.');
      }
    }

    if (acao === 'ciencia' || acao === 'confirmacao') {
      await carregarNota(supabase, nfId);   // valida nota/CNPJ antes de abrir o certificado
      return json(await manifestar(supabase, nfId, acao === 'ciencia' ? EVENTO_CIENCIA : EVENTO_CONFIRMACAO, usuario));
    }
    return json(await baixarXml(supabase, nfId, usuario));
  } catch (e) {
    const msg = (e as Error).message || String(e);
    return json({ error: msg }, e instanceof ErroSefaz ? e.status : 502);
  }
});
