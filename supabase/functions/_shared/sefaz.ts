// ============================================================
// SEFAZ com o certificado digital A1 (Manifestação de Notas — Fase 4,
// migration 264, DECISIONS D33). Adaptado do _shared/sefaz.ts do NotaOK.
//
// - Ciência (210210) e Confirmação da Operação (210200) no Ambiente Nacional,
//   assinadas com o certificado (XMLDSig enveloped, RSA-SHA1, C14N — o padrão da
//   NF-e; o XML é montado já na forma canônica).
// - XML completo da nota pela Distribuição DF-e (consulta por chave).
//
// O certificado é um por RAIZ de CNPJ; arquivo e senha ficam no Vault e só são
// lidos aqui (RPC nf_certificado_obter, service_role). A chamada à SEFAZ passa
// pela ponte em Node na Vercel (api/sefaz.js): a SEFAZ pede o certificado no meio
// da conexão (renegociação TLS) e o servidor de eventos só aceita cifras CBC — o
// Deno não faz nenhuma das duas. Secrets: SEFAZ_PONTE_URL e SEFAZ_PONTE_SEGREDO
// (o mesmo segredo nas variáveis da Vercel).
//
// Todo uso do certificado é gravado em nf_certificado_uso (migration 267, D35)
// por registrarUsoCertificado — quem abre a credencial e fala com a SEFAZ/ADN
// registra o uso, com quem pediu (quemDaSessao) e o resultado.
// ============================================================
// deno-lint-ignore-file no-explicit-any
import forge from 'npm:node-forge@1.3.1';
import { claimsVerificados } from './auth-jwt.ts';

export class ErroSefaz extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

const NS_NFE = 'http://www.portalfiscal.inf.br/nfe';
const NS_DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const URL_DIST = 'https://www1.nfe.fazenda.gov.br/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx';
const URL_EVENTO = 'https://www.nfe.fazenda.gov.br/NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx';
const ACAO_DIST = 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse';
const ACAO_EVENTO = 'http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento';
export const EVENTO_CIENCIA = 210210;
export const EVENTO_CONFIRMACAO = 210200;   // aceita até 180 dias da emissão
const DESCRICAO_EVENTO: Record<number, string> = { [EVENTO_CIENCIA]: 'Ciencia da Operacao', [EVENTO_CONFIRMACAO]: 'Confirmacao da Operacao' };

export const UFS: Record<string, number> = {
  AC: 12, AL: 27, AP: 16, AM: 13, BA: 29, CE: 23, DF: 53, ES: 32, GO: 52, MA: 21, MT: 51, MS: 50, MG: 31, PA: 15,
  PB: 25, PR: 41, PE: 26, PI: 22, RJ: 33, RN: 24, RS: 43, RO: 11, RR: 14, SC: 42, SP: 35, SE: 28, TO: 17,
};

export const soDigitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');

// ─── base64 / binário ───────────────────────────────────────────────────────
export function deBase64(b64: string): Uint8Array {
  const bin = atob(String(b64).replace(/^data:[^,]*,/, '').replace(/\s/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export function paraBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const binario = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
};

// ─── leitura do certificado ─────────────────────────────────────────────────
export interface Credencial {
  cnpj: string; titular: string; validade: Date;
  certB64: string; chave: any;
  /** Cópia regravada para a ponte e a senha descartável dela (não são o arquivo/senha do cliente). */
  pfxB64: string; senha: string;
}

/**
 * Regrava o certificado em AES-256 só para a chamada pela ponte (não vai para o
 * Vault). Muitos A1 são exportados com a criptografia antiga (RC2/RC4), que o
 * forge abre mas o OpenSSL 3 do Node recusa ("Unsupported PKCS12 PFX data").
 * A senha é descartável: a original do cliente nem sai daqui.
 */
function pfxParaPonte(chave: any, folha: any, certs: any[]) {
  const senha = forge.util.bytesToHex(forge.random.getBytesSync(24));
  const cadeia = [folha, ...certs.filter((c) => c !== folha)]; // a 1ª é a pareada com a chave
  const p12 = forge.pkcs12.toPkcs12Asn1(chave, cadeia, senha, { algorithm: 'aes256' });
  return { pfxB64: forge.util.encode64(forge.asn1.toDer(p12).getBytes()), senha };
}

export function lerPfx(arquivo: Uint8Array, senha: string): Credencial {
  let p12: any;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(binario(arquivo)));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, senha);
  } catch (e) {
    const m = String((e as Error)?.message || e);
    if (/mac|password|invalid/i.test(m)) throw new ErroSefaz(400, 'Senha do certificado incorreta.');
    throw new ErroSefaz(400, 'Não consegui abrir o arquivo. Envie o certificado A1 (.pfx ou .p12).');
  }
  const sacos = (tipo: string) => (p12.getBags({ bagType: tipo })[tipo] || []) as any[];
  const chave = [...sacos(forge.pki.oids.pkcs8ShroudedKeyBag), ...sacos(forge.pki.oids.keyBag)].map((b) => b.key).find(Boolean);
  const certs = sacos(forge.pki.oids.certBag).map((b) => b.cert).filter(Boolean);
  if (!chave) throw new ErroSefaz(400, 'O arquivo não tem a chave privada. Exporte o certificado A1 com a chave.');
  if (!chave.n) throw new ErroSefaz(400, 'Só certificados com chave RSA são aceitos pela SEFAZ.');
  const folha = certs.find((c) => c.publicKey?.n && c.publicKey.n.equals(chave.n));
  if (!folha) throw new ErroSefaz(400, 'O arquivo não tem o certificado da chave privada.');

  const cn = String(folha.subject.getField('CN')?.value || '');
  let cnpj = (cn.match(/(\d{14})/) || [])[1] || '';
  if (!cnpj) {
    // e-CNPJ ICP-Brasil: o CNPJ também vem no otherName 2.16.76.1.3.3 do subjectAltName.
    const san = folha.getExtension('subjectAltName') as any;
    cnpj = ((san ? JSON.stringify(san) : '').match(/(\d{14})/) || [])[1] || '';
  }
  if (!cnpj) throw new ErroSefaz(400, 'Este certificado não é de CNPJ (e-CNPJ). Use o certificado A1 da empresa.');

  return {
    cnpj,
    titular: cn.split(':')[0].trim() || cn,
    validade: folha.validity.notAfter,
    certB64: forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(folha)).getBytes()),
    chave, ...pfxParaPonte(chave, folha, certs),
  };
}

// ─── assinatura e evento ────────────────────────────────────────────────────
function sha1Base64(txt: string) {
  const md = forge.md.sha1.create();
  md.update(txt, 'utf8');
  return forge.util.encode64(md.digest().getBytes());
}

/** Data e hora de Brasília no formato da NF-e (AAAA-MM-DDThh:mm:ss-03:00). */
export function dataHoraBrasilia(d: Date) {
  const b = new Date(d.getTime() - 3 * 3600_000);
  return `${b.toISOString().slice(0, 19)}-03:00`;
}

/** Evento (Ciência ou Confirmação) assinado — o <envEvento> inteiro. */
export function montarEvento(c: Credencial, cnpjDestinatario: string, chave: string, evento: number, quando = new Date()) {
  const id = `ID${evento}${chave}01`;
  // Um minuto antes: relógio adiantado faz a SEFAZ recusar ("data do evento no futuro").
  const dh = dataHoraBrasilia(new Date(quando.getTime() - 60_000));
  const corpo = `<cOrgao>91</cOrgao><tpAmb>1</tpAmb><CNPJ>${cnpjDestinatario}</CNPJ><chNFe>${chave}</chNFe>`
    + `<dhEvento>${dh}</dhEvento><tpEvento>${evento}</tpEvento><nSeqEvento>1</nSeqEvento><verEvento>1.00</verEvento>`
    + `<detEvento versao="1.00"><descEvento>${DESCRICAO_EVENTO[evento]}</descEvento></detEvento>`;
  // Forma canônica (C14N) do <infEvento>: herda o xmlns da NF-e do <evento>.
  const infCanonico = `<infEvento xmlns="${NS_NFE}" Id="${id}">${corpo}</infEvento>`;
  const signedInfo = (ns: boolean) => `<SignedInfo${ns ? ` xmlns="${NS_DSIG}"` : ''}>`
    + `<CanonicalizationMethod Algorithm="${C14N}"></CanonicalizationMethod>`
    + `<SignatureMethod Algorithm="${NS_DSIG}rsa-sha1"></SignatureMethod>`
    + `<Reference URI="#${id}"><Transforms>`
    + `<Transform Algorithm="${NS_DSIG}enveloped-signature"></Transform>`
    + `<Transform Algorithm="${C14N}"></Transform></Transforms>`
    + `<DigestMethod Algorithm="${NS_DSIG}sha1"></DigestMethod>`
    + `<DigestValue>${sha1Base64(infCanonico)}</DigestValue></Reference></SignedInfo>`;
  const md = forge.md.sha1.create();
  md.update(signedInfo(true), 'utf8');
  const assinatura = forge.util.encode64(c.chave.sign(md));
  const signature = `<Signature xmlns="${NS_DSIG}">${signedInfo(false)}<SignatureValue>${assinatura}</SignatureValue>`
    + `<KeyInfo><X509Data><X509Certificate>${c.certB64}</X509Certificate></X509Data></KeyInfo></Signature>`;
  const lote = String(Date.now()).slice(-15);
  return `<envEvento xmlns="${NS_NFE}" versao="1.00"><idLote>${lote}</idLote>`
    + `<evento versao="1.00"><infEvento Id="${id}">${corpo}</infEvento>${signature}</evento></envEvento>`;
}

// ─── SOAP pela ponte ────────────────────────────────────────────────────────
const envelope = (corpo: string) => '<?xml version="1.0" encoding="utf-8"?>'
  + '<soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">'
  + `<soap12:Body>${corpo}</soap12:Body></soap12:Envelope>`;

export const ponteConfigurada = () => !!Deno.env.get('SEFAZ_PONTE_URL') && (Deno.env.get('SEFAZ_PONTE_SEGREDO') || '').length >= 16;

async function soap(c: Credencial, url: string, acao: string, corpo: string): Promise<string> {
  const ponte = Deno.env.get('SEFAZ_PONTE_URL') || '';
  const segredo = Deno.env.get('SEFAZ_PONTE_SEGREDO') || '';
  if (!ponte || segredo.length < 16) throw new ErroSefaz(500, 'A ligação com a SEFAZ ainda não foi configurada (SEFAZ_PONTE_URL / SEFAZ_PONTE_SEGREDO).');
  let r: Response;
  try {
    r = await fetch(ponte, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${segredo}` },
      body: JSON.stringify({ url, acao, corpo: envelope(corpo), pfx: c.pfxB64, senha: c.senha }),
      signal: AbortSignal.timeout(35_000),
    });
  } catch (e) {
    const m = (e as Error)?.name === 'TimeoutError' ? 'a SEFAZ demorou mais de 30 segundos' : (e as Error)?.message || String(e);
    throw new ErroSefaz(502, `Não consegui conectar na SEFAZ: ${m}`);
  }
  const j = await r.json().catch(() => ({} as any));
  if (!r.ok) throw new ErroSefaz(502, j?.error || `A ligação com a SEFAZ respondeu ${r.status}.`);
  const txt = String(j.texto || '');
  if (!/<(\w+:)?cStat>/.test(txt)) {
    throw new ErroSefaz(502, j.status === 403
      ? 'A SEFAZ recusou o certificado (403). Confira se é o A1 da empresa e se está válido.'
      : `A SEFAZ respondeu ${j.status}. Tente de novo em alguns minutos.`);
  }
  return txt;
}

const tag = (xml: string, nome: string) => {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`));
  return m ? m[1] : null;
};

async function gunzip(b64: string) {
  const fluxo = new Blob([deBase64(b64) as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(fluxo).text();
}

/** Distribuição DF-e: o documento pela chave (o XML completo só vem depois da Ciência). */
export async function consultarChave(c: Credencial, uf: string, cnpjInteressado: string, chave: string) {
  const cUF = UFS[uf] || 35;
  const dist = `<distDFeInt xmlns="${NS_NFE}" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>${cUF}</cUFAutor>`
    + `<CNPJ>${cnpjInteressado}</CNPJ><consChNFe><chNFe>${chave}</chNFe></consChNFe></distDFeInt>`;
  const txt = await soap(c, URL_DIST, ACAO_DIST,
    `<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg>${dist}</nfeDadosMsg></nfeDistDFeInteresse>`);
  const docs: { nsu: string; schema: string; xml: string }[] = [];
  for (const m of txt.matchAll(/<(?:\w+:)?docZip\s+([^>]*)>([^<]+)<\/(?:\w+:)?docZip>/g)) {
    docs.push({
      nsu: (m[1].match(/NSU="(\d+)"/) || [])[1] || '',
      schema: (m[1].match(/schema="([^"]+)"/) || [])[1] || '',
      xml: await gunzip(m[2]),
    });
  }
  return { cStat: tag(txt, 'cStat') || '', xMotivo: tag(txt, 'xMotivo') || '', docs };
}

/** Envia o evento. ok = registrado agora (135/136) ou já existia (573). */
export async function enviarEvento(c: Credencial, cnpjDestinatario: string, chave: string, evento: number) {
  const env = montarEvento(c, cnpjDestinatario, chave, evento);
  const txt = await soap(c, URL_EVENTO, ACAO_EVENTO,
    `<nfeDadosMsg xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4">${env}</nfeDadosMsg>`);
  const ret = tag(txt, 'retEvento') || '';
  const cStat = tag(ret, 'cStat') || tag(txt, 'cStat') || '';
  const xMotivo = tag(ret, 'xMotivo') || tag(txt, 'xMotivo') || '';
  return { cStat, xMotivo, protocolo: tag(ret, 'nProt'), ok: ['135', '136', '573'].includes(cStat) };
}

// ─── Operações numa nota (supabase = client service_role) ───────────────────
const hora = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

export interface NotaSefaz { id: string; chave: string; empresa_cnpj: string; data_emissao: string | null }

/** Nota + CNPJ da empresa destinatária (o "interessado" na SEFAZ). */
export async function carregarNota(supabase: any, nfId: string): Promise<NotaSefaz & { cliente_id: string }> {
  const { data, error } = await supabase.from('nf_manifestacao')
    .select('id, chave_documento, cliente_id, data_emissao, cliente:clientes(cnpj)').eq('id', nfId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new ErroSefaz(404, 'Nota não encontrada.');
  const cnpj = soDigitos(data.cliente?.cnpj);
  const chave = soDigitos(data.chave_documento);
  if (cnpj.length !== 14) throw new ErroSefaz(400, 'A empresa desta nota está sem CNPJ válido no cadastro do cliente.');
  if (chave.length !== 44) throw new ErroSefaz(400, 'A nota não tem chave de acesso.');
  return { id: data.id, chave, empresa_cnpj: cnpj, data_emissao: data.data_emissao, cliente_id: data.cliente_id };
}

/** Certificado A1 da raiz do CNPJ (null = a CCI não tem o certificado desta empresa). */
export async function credencialDoCnpj(supabase: any, cnpj: string): Promise<(Credencial & { uf: string }) | null> {
  const { data, error } = await supabase.rpc('nf_certificado_obter', { p_raiz: cnpj.slice(0, 8) });
  if (error) throw new Error(error.message);
  const c = Array.isArray(data) ? data[0] : data;
  if (!c?.pfx_b64) return null;
  if (new Date(c.validade).getTime() < Date.now()) {
    throw new ErroSefaz(400, `O certificado digital da raiz ${cnpj.slice(0, 8)} venceu. Envie o novo em Cadastros › Clientes › Editar rede › Certificados A1.`);
  }
  return { ...lerPfx(deBase64(c.pfx_b64), c.senha || ''), uf: c.uf || 'SP' };
}

// ─── Registro de uso do certificado (migration 267, D35) ────────────────────
export type FinalidadeUso = 'ciencia' | 'confirmacao' | 'consulta_xml' | 'nfse_distribuicao' | 'nfse_pdf'
  | 'nfse_diagnostico' | 'cadastro' | 'remocao';

/** Quem pediu o uso: usuário do portal ou o próprio sistema (cron, regra automática). */
export interface QuemUsa { id?: string | null; nome?: string | null; tipo?: 'admin' | 'cliente' | 'sistema' | null }

export const SISTEMA: QuemUsa = { id: null, nome: 'Sistema', tipo: 'sistema' };

/** Usuário da sessão da requisição (sem sessão de usuário = sistema: cron/service_role). */
export async function quemDaSessao(supabase: any, req: Request): Promise<QuemUsa> {
  const c = await claimsVerificados(req);
  const tipo = String(c?.cci_tipo || '');
  if (!['admin', 'cliente'].includes(tipo)) return SISTEMA;
  const id = c?.cci_usuario_id ? String(c.cci_usuario_id) : null;
  let nome: string | null = null;
  if (id) {
    const { data } = await supabase.from('cci_usuarios_sistema').select('nome').eq('id', id).maybeSingle();
    nome = data?.nome || null;
  }
  return { id, nome, tipo: tipo as 'admin' | 'cliente' };
}

/**
 * Grava um uso do certificado. Nunca derruba a operação: falha de gravação só
 * vai para o log da função (o uso em si já aconteceu).
 */
export async function registrarUsoCertificado(supabase: any, uso: {
  cnpj?: string | null; raiz?: string | null; finalidade: FinalidadeUso; resultado: 'ok' | 'recusado' | 'erro';
  quem?: QuemUsa | null; automatico?: boolean; clienteId?: string | null; nfId?: string | null;
  nfseId?: string | null; chave?: string | null; detalhe?: string | null;
}) {
  const cnpj = soDigitos(uso.cnpj);
  const raiz = soDigitos(uso.raiz) || cnpj.slice(0, 8);
  if (raiz.length !== 8) { console.error('[registrarUsoCertificado] raiz inválida', uso.finalidade); return; }
  const quem = uso.quem || SISTEMA;
  const { error } = await supabase.from('nf_certificado_uso').insert({
    raiz, cnpj: cnpj.length === 14 ? cnpj : null, cliente_id: uso.clienteId || null,
    finalidade: uso.finalidade, resultado: uso.resultado, automatico: !!uso.automatico,
    usuario_id: quem.id || null, usuario_nome: quem.nome || null, usuario_tipo: quem.tipo || null,
    nf_manifestacao_id: uso.nfId || null, nfse_documento_id: uso.nfseId || null,
    chave: uso.chave || null, detalhe: uso.detalhe ? String(uso.detalhe).slice(0, 500) : null,
  });
  if (error) console.error('[registrarUsoCertificado]', uso.finalidade, error.message);
}

async function bloqueado(supabase: any, cnpj: string) {
  const { data } = await supabase.from('nf_sefaz_bloqueio').select('bloqueado_ate').eq('cnpj', cnpj).maybeSingle();
  return data && new Date(data.bloqueado_ate).getTime() > Date.now() ? new Date(data.bloqueado_ate) : null;
}
async function bloquear(supabase: any, cnpj: string, motivo: string) {
  await supabase.from('nf_sefaz_bloqueio').upsert({
    cnpj, bloqueado_ate: new Date(Date.now() + 3600_000).toISOString(), motivo,
  }, { onConflict: 'cnpj' });
}

async function gravarControle(supabase: any, nfId: string, campos: Record<string, unknown>) {
  await supabase.from('nf_sefaz_nota').upsert({ nf_manifestacao_id: nfId, ...campos, atualizado_em: new Date().toISOString() },
    { onConflict: 'nf_manifestacao_id' });
}

async function evento(supabase: any, nfId: string, tipo: string, usuario: { id?: string | null; nome?: string | null }, detalhe: Record<string, unknown>) {
  await supabase.from('nf_manifestacao_evento').insert({
    nf_manifestacao_id: nfId, tipo, usuario_id: usuario.id || null, usuario_nome: usuario.nome || null, detalhe,
  });
}

/**
 * Ciência (210210) ou Confirmação (210200) da Operação pela SEFAZ.
 * Ciência passou dos 10 dias (596) → devolve prazo_vencido (a tela oferece a Confirmação).
 */
export async function manifestar(supabase: any, nfId: string, tipoEvento: number,
  usuario: QuemUsa, automatica = false) {
  const nota = await carregarNota(supabase, nfId);
  const cred = await credencialDoCnpj(supabase, nota.empresa_cnpj);
  if (!cred) throw new ErroSefaz(400, `A CCI não tem o certificado digital desta empresa (raiz ${nota.empresa_cnpj.slice(0, 8)}).`);
  const ate = await bloqueado(supabase, nota.empresa_cnpj);
  if (ate) throw new ErroSefaz(429, `A SEFAZ pediu para esperar. Tente de novo depois das ${hora(ate)}.`);

  const uso = {
    cnpj: nota.empresa_cnpj, finalidade: (tipoEvento === EVENTO_CIENCIA ? 'ciencia' : 'confirmacao') as FinalidadeUso,
    quem: automatica ? { ...SISTEMA, nome: usuario.nome || 'Ciência automática' } : usuario,
    automatico: automatica, clienteId: nota.cliente_id, nfId, chave: nota.chave,
  };
  let r: Awaited<ReturnType<typeof enviarEvento>>;
  try { r = await enviarEvento(cred, nota.empresa_cnpj, nota.chave, tipoEvento); }
  catch (e) { await registrarUsoCertificado(supabase, { ...uso, resultado: 'erro', detalhe: (e as Error).message }); throw e; }
  await registrarUsoCertificado(supabase, {
    ...uso, resultado: r.ok ? 'ok' : 'recusado',
    detalhe: r.ok ? `Protocolo ${r.protocolo || '—'}${r.cStat === '573' ? ' (evento já registrado)' : ''}` : `${r.cStat} ${r.xMotivo}`,
  });
  if (r.cStat === '656') await bloquear(supabase, nota.empresa_cnpj, r.xMotivo);
  const nome = tipoEvento === EVENTO_CIENCIA ? 'Ciência' : 'Confirmação da Operação';
  if (!r.ok) {
    await gravarControle(supabase, nfId, { recusa: `${r.cStat} ${r.xMotivo}`.slice(0, 300) });
    if (r.cStat === '596') return { feita: false, prazo_vencido: true, motivo: 'A SEFAZ só aceita a Ciência até 10 dias depois da emissão. Use a Confirmação da Operação.' };
    throw new ErroSefaz(400, `A SEFAZ recusou a ${nome}: ${r.cStat} – ${r.xMotivo}`);
  }
  const agora = new Date().toISOString();
  await gravarControle(supabase, nfId, tipoEvento === EVENTO_CIENCIA
    ? { ciencia_em: agora, ciencia_protocolo: r.protocolo, ciencia_automatica: automatica, recusa: null }
    : { confirmacao_em: agora, confirmacao_protocolo: r.protocolo, recusa: null });
  await evento(supabase, nfId, tipoEvento === EVENTO_CIENCIA ? 'ciencia_sefaz' : 'confirmacao_sefaz', usuario,
    { protocolo: r.protocolo, automatica, ...(r.cStat === '573' ? { ja_existia: true } : {}) });
  return { feita: true, ja_tinha: r.cStat === '573', protocolo: r.protocolo };
}

/** XML completo da nota na SEFAZ. null = ainda não disponível (com o motivo). */
export async function baixarXml(supabase: any, nfId: string, quem: QuemUsa | null = null): Promise<{ xml: string | null; motivo: string; sem_certificado?: boolean }> {
  const nota = await carregarNota(supabase, nfId);
  const cred = await credencialDoCnpj(supabase, nota.empresa_cnpj);
  if (!cred) return { xml: null, sem_certificado: true, motivo: 'A CCI não tem o certificado digital desta empresa para buscar o XML na SEFAZ.' };
  if (!ponteConfigurada()) return { xml: null, motivo: 'A ligação com a SEFAZ ainda não foi configurada.' };
  const ate = await bloqueado(supabase, nota.empresa_cnpj);
  if (ate) return { xml: null, motivo: `A SEFAZ pediu para esperar. Tente depois das ${hora(ate)}.` };

  // Não consulta a mesma nota de novo em menos de 1 minuto (limite de consumo da SEFAZ).
  const { data: ctl } = await supabase.from('nf_sefaz_nota').select('consulta_em').eq('nf_manifestacao_id', nfId).maybeSingle();
  if (ctl?.consulta_em && Date.now() - new Date(ctl.consulta_em).getTime() < 60_000) {
    return { xml: null, motivo: 'A SEFAZ foi consultada há menos de 1 minuto. Tente de novo daqui a pouco.' };
  }

  const uso = { cnpj: nota.empresa_cnpj, finalidade: 'consulta_xml' as FinalidadeUso, quem, clienteId: nota.cliente_id, nfId, chave: nota.chave };
  let r: Awaited<ReturnType<typeof consultarChave>>;
  try { r = await consultarChave(cred, cred.uf, nota.empresa_cnpj, nota.chave); }
  catch (e) { await registrarUsoCertificado(supabase, { ...uso, resultado: 'erro', detalhe: (e as Error).message }); throw e; }
  const completo = r.docs.find((d) => d.schema.startsWith('procNFe'));
  // 137 = nenhum documento; 138 = documento localizado. Os demais são recusas.
  await registrarUsoCertificado(supabase, {
    ...uso, resultado: ['137', '138'].includes(r.cStat) ? 'ok' : 'recusado',
    detalhe: `${r.cStat} ${r.xMotivo}${completo ? ' — XML completo baixado' : ''}`,
  });
  if (r.cStat === '656') await bloquear(supabase, nota.empresa_cnpj, r.xMotivo);
  const agora = new Date().toISOString();
  await gravarControle(supabase, nfId, {
    consulta_em: agora, consulta_resultado: `${r.cStat} ${r.xMotivo}`.slice(0, 300), ...(completo ? { xml_em: agora } : {}),
  });
  if (completo) return { xml: completo.xml, motivo: '' };
  return {
    xml: null,
    motivo: r.docs.some((d) => d.schema.startsWith('resNFe'))
      ? 'A SEFAZ ainda só tem o resumo desta nota. O XML completo chega depois da Ciência da Operação.'
      : `A SEFAZ respondeu: ${r.cStat} – ${r.xMotivo}`,
  };
}

/**
 * Ciência automática (regra da rede): notas desta rede ainda com o cliente,
 * emitidas há até 10 dias, sem Ciência dada pelo portal nem recusa anterior.
 */
export async function cienciaAutomatica(supabase: any, clienteIds: string[], limite = 20) {
  if (!clienteIds.length || !ponteConfigurada()) return 0;
  const desde = new Date(Date.now() - 3 * 3600_000 - 10 * 864e5).toISOString().slice(0, 10);
  const { data, error } = await supabase.from('nf_manifestacao')
    .select('id, cliente:clientes(cnpj)')
    .in('cliente_id', clienteIds)
    .in('status_portal', ['pendente', 'em_preenchimento', 'devolvida', 'enviada'])
    .gte('data_emissao', desde)
    .order('data_emissao', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  if (!data?.length) return 0;
  const { data: ctl } = await supabase.from('nf_sefaz_nota').select('nf_manifestacao_id, ciencia_em, confirmacao_em, recusa')
    .in('nf_manifestacao_id', data.map((n: any) => n.id));
  const pular = new Set((ctl || []).filter((c: any) => c.ciencia_em || c.confirmacao_em || c.recusa).map((c: any) => c.nf_manifestacao_id));
  const { data: certs } = await supabase.from('nf_certificado').select('raiz, validade');
  const raizes = new Set((certs || []).filter((c: any) => new Date(c.validade).getTime() > Date.now()).map((c: any) => c.raiz));
  const alvo = data.filter((n: any) => !pular.has(n.id) && raizes.has(soDigitos(n.cliente?.cnpj).slice(0, 8))).slice(0, limite);
  let feitas = 0;
  for (const n of alvo) {
    try { const r = await manifestar(supabase, n.id, EVENTO_CIENCIA, { nome: 'Ciência automática' }, true); if (r.feita) feitas++; }
    catch (e) {
      console.error('[cienciaAutomatica]', n.id, (e as Error).message);
      if (e instanceof ErroSefaz && e.status === 429) break;     // a SEFAZ pediu para esperar
    }
  }
  return feitas;
}
