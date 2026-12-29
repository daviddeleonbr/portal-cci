// Aba "Certificados A1" do Editar rede (Cadastros › Clientes, D44): os certificados
// digitais das empresas DESTA rede, um por raiz de CNPJ (vale para a matriz e as
// filiais). O arquivo e a senha vão para o Vault no servidor (Edge nf-sefaz) e nunca
// voltam ao navegador. Admin N2 ou N3 envia; só N3 remove (tela, Edge e banco).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShieldCheck, ShieldAlert, ShieldOff, Upload, Trash2, Loader2, AlertTriangle, History, RefreshCw } from 'lucide-react';
import RegistroUsoCertificado from './RegistroUsoCertificado';
import * as nfService from '../../services/notaManifestacaoService';
import { formatarCnpj } from '../../utils/nfCertificadoUso';
import {
  UFS, agruparPorRaiz, contarSituacoes, situacaoCertificado, certificadoDeOutraEmpresa,
} from '../../utils/nfCertificados';

const VISUAL = {
  valido:   { Icon: ShieldCheck, icone: 'text-emerald-500', texto: 'text-gray-500 dark:text-gray-400' },
  vencendo: { Icon: ShieldAlert, icone: 'text-amber-500',   texto: 'text-amber-700 dark:text-amber-300' },
  vencido:  { Icon: ShieldAlert, icone: 'text-rose-500',    texto: 'text-rose-600 dark:text-rose-400' },
  sem:      { Icon: ShieldOff,   icone: 'text-gray-400',    texto: 'text-gray-500 dark:text-gray-400' },
};

const btn = 'inline-flex items-center gap-1.5 h-9 rounded-lg border border-gray-200 dark:border-white/10 px-3 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-white/[0.04] disabled:opacity-50';
const inp = 'h-9 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-2 text-sm';

function textoSituacao(cert, { chave, dias }) {
  if (chave === 'sem') return 'Sem certificado';
  const data = new Date(cert.validade).toLocaleDateString('pt-BR');
  if (chave === 'vencido') return `Venceu em ${data}`;
  return `Vence em ${data}${chave === 'vencendo' ? ` (${dias} dia${dias === 1 ? '' : 's'})` : ''}`;
}

function FormEnvio({ grupo, clientes, onSalvo, onCancelar, onToast }) {
  const [arquivo, setArquivo] = useState(null);
  const [senha, setSenha] = useState('');
  const [uf, setUf] = useState(grupo.uf);
  const [salvando, setSalvando] = useState(false);
  const arquivoRef = useRef(null);

  const enviar = async (e) => {
    e.preventDefault();
    setSalvando(true);
    try {
      const r = await nfService.salvarCertificado({ file: arquivo, senha, uf });
      const outra = certificadoDeOutraEmpresa(grupo.raiz, r.raiz, clientes);
      if (outra === null) onToast?.({ tipo: 'success', mensagem: `Certificado de ${r.titular} (${formatarCnpj(r.cnpj)}) salvo.` });
      else onToast?.({ tipo: 'error', mensagem: `Este arquivo é de outro CNPJ: ${r.titular} (${formatarCnpj(r.cnpj)}). Ele foi guardado para ${outra || 'esse CNPJ, que não está no cadastro'}, e ${grupo.empresas[0].nome} continua como estava.` });
      onSalvo();
    } catch (err) {
      onToast?.({ tipo: 'error', mensagem: err.message });
      setSalvando(false);
    }
  };

  return (
    <form onSubmit={enviar} className="mt-3 rounded-lg bg-gray-50 dark:bg-white/[0.04] p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => arquivoRef.current?.click()} className={`${btn} bg-white dark:bg-transparent max-w-full`}>
          <Upload className="h-4 w-4 flex-shrink-0" /> <span className="truncate">{arquivo ? arquivo.name : 'Escolher .pfx'}</span>
        </button>
        <input ref={arquivoRef} type="file" accept=".pfx,.p12,application/x-pkcs12" className="hidden"
          onChange={e => { setArquivo(e.target.files?.[0] || null); e.target.value = ''; }} />
        <input type="password" value={senha} onChange={e => setSenha(e.target.value)} placeholder="Senha do certificado"
          aria-label="Senha do certificado" autoComplete="new-password" className={`${inp} flex-1 min-w-[160px]`} />
        <select value={uf} onChange={e => setUf(e.target.value)} className={inp} aria-label="UF da empresa" title="UF da empresa (usada na consulta à SEFAZ)">
          <option value="">UF</option>
          {UFS.map(u => <option key={u} value={u}>{u}</option>)}
        </select>
        <button type="submit" disabled={salvando || !arquivo || !uf}
          className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-blue-600 text-white px-4 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
          {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Salvar
        </button>
        <button type="button" onClick={onCancelar} disabled={salvando} className="h-9 px-2 text-sm text-gray-500 dark:text-gray-400 hover:underline">Cancelar</button>
      </div>
      <p className="text-[11px] text-gray-500 dark:text-gray-400">O arquivo e a senha ficam guardados cifrados no servidor e não aparecem mais em nenhuma tela.</p>
    </form>
  );
}

// empresas = as da rede; clientes = todas (para dizer de quem é um arquivo trocado).
// onToast precisa ser estável (useCallback): o carregamento depende dele.
export default function PainelCertificadosRede({ empresas, clientes = empresas, podeIncluir, podeRemover, onToast }) {
  const [certificados, setCertificados] = useState([]);
  const [ponte, setPonte] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [falhou, setFalhou] = useState(false);
  const [enviando, setEnviando] = useState(null);   // raiz com o formulário aberto
  const [registro, setRegistro] = useState(null);   // null = lista; string = raiz ('' = todas da rede)

  const carregar = useCallback(async () => {
    setCarregando(true); setFalhou(false);
    try {
      const [l, st] = await Promise.all([nfService.listarCertificados(), nfService.statusSefaz().catch(() => null)]);
      setCertificados(l);
      setPonte(st?.ponte ?? null);
    } catch (err) {
      setFalhou(true);   // não mostrar "Sem certificado" quando só a consulta falhou
      onToast?.({ tipo: 'error', mensagem: err.message });
    } finally { setCarregando(false); }
  }, [onToast]);

  useEffect(() => { carregar(); }, [carregar]);

  const { grupos, semCnpj } = useMemo(() => agruparPorRaiz(empresas, certificados), [empresas, certificados]);
  const raizes = useMemo(() => grupos.map(g => g.raiz), [grupos]);
  const n = contarSituacoes(grupos);

  const remover = async (g) => {
    const c = g.certificado;
    if (!confirm(`Remover o certificado de ${c.titular || formatarCnpj(c.cnpj)}? A CCI deixa de manifestar e baixar XML na SEFAZ para essa raiz.`)) return;
    try {
      await nfService.excluirCertificado(g.raiz);
      onToast?.({ tipo: 'success', mensagem: 'Certificado removido.' });
      await carregar();
    } catch (err) { onToast?.({ tipo: 'error', mensagem: err.message }); }
  };

  if (registro !== null) {
    return (
      <RegistroUsoCertificado certificados={grupos.map(g => g.certificado).filter(Boolean)} raizInicial={registro}
        raizes={raizes} onVoltar={() => setRegistro(null)} onToast={onToast} />
    );
  }
  if (carregando && !certificados.length) return <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-blue-600" /></div>;
  if (falhou) {
    return (
      <div className="py-8 text-center space-y-3">
        <p className="text-sm text-gray-600 dark:text-gray-300">Não foi possível carregar os certificados.</p>
        <button onClick={carregar} className={btn}><RefreshCw className="h-4 w-4" /> Tentar de novo</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-300">
        Com o certificado A1, a CCI fala com a SEFAZ em nome da empresa e baixa as notas completas.
        Um certificado vale para a matriz e as filiais (mesma raiz de CNPJ).
      </p>
      {ponte === false && (
        <p className="rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 px-3 py-2 text-[12.5px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5" />
          A ligação com a SEFAZ ainda não foi configurada no servidor (SEFAZ_PONTE_URL / SEFAZ_PONTE_SEGREDO).
        </p>
      )}

      {grupos.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400 italic">Nenhuma empresa com CNPJ nesta rede.</p>
      ) : (
        <>
          <p className="text-[12.5px] text-gray-500 dark:text-gray-400">
            {n.total - n.sem} de {n.total} CNPJ{n.total === 1 ? '' : 's'} com certificado
            {n.vencendo > 0 && <span className="text-amber-700 dark:text-amber-300"> · {n.vencendo} vencendo</span>}
            {n.vencido > 0 && <span className="text-rose-600 dark:text-rose-400"> · {n.vencido} vencido{n.vencido === 1 ? '' : 's'}</span>}
          </p>
          <ul className="divide-y divide-gray-100 dark:divide-white/10 rounded-lg border border-gray-100 dark:border-white/10">
            {grupos.map(g => {
              const c = g.certificado;
              const sit = situacaoCertificado(c);
              const { Icon, icone, texto } = VISUAL[sit.chave];
              return (
                <li key={g.raiz} className="px-3 py-3">
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <Icon className={`h-5 w-5 flex-shrink-0 mt-0.5 ${icone}`} />
                    <div className="flex-1 min-w-[200px]">
                      {g.empresas.map(e => (
                        <p key={e.id} className="text-sm font-medium text-gray-900 dark:text-gray-100">
                          {e.nome} <span className="font-normal font-mono text-[11.5px] text-gray-500 dark:text-gray-400">{formatarCnpj(String(e.cnpj).replace(/\D/g, ''))}</span>
                          {e.status === 'inativo' && <span className="font-normal text-[11px] text-gray-400"> · inativa</span>}
                        </p>
                      ))}
                      <p className={`text-[12px] mt-0.5 ${texto}`}>{textoSituacao(c, sit)}{c?.uf ? ` · ${c.uf}` : ''}</p>
                      {c && (
                        <p className="text-[11.5px] text-gray-500 dark:text-gray-400">
                          Titular: {c.titular || '—'}
                          {c.atualizado_por_nome ? ` · enviado por ${c.atualizado_por_nome}` : ''}
                          {c.atualizado_em ? ` em ${new Date(c.atualizado_em).toLocaleDateString('pt-BR')}` : ''}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 ml-auto">
                      {podeIncluir && enviando !== g.raiz && (
                        <button onClick={() => setEnviando(g.raiz)} className={btn}><Upload className="h-4 w-4" /> {c ? 'Renovar' : 'Enviar'}</button>
                      )}
                      <button onClick={() => setRegistro(g.raiz)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-white/[0.06]"
                        aria-label={`Registro de uso do certificado de ${g.empresas[0].nome}`} title="Registro de uso"><History className="h-4 w-4" /></button>
                      {podeRemover && c && (
                        <button onClick={() => remover(g)} className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                          aria-label={`Remover certificado de ${g.empresas[0].nome}`} title="Remover"><Trash2 className="h-4 w-4" /></button>
                      )}
                    </div>
                  </div>
                  {enviando === g.raiz && (
                    <FormEnvio grupo={g} clientes={clientes} onToast={onToast} onCancelar={() => setEnviando(null)}
                      onSalvo={() => { setEnviando(null); carregar(); }} />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {semCnpj.length > 0 && (
        <p className="text-[12px] text-amber-700 dark:text-amber-300">Sem CNPJ completo no cadastro: {semCnpj.map(e => e.nome).join(', ')}.</p>
      )}
      {!podeIncluir && <p className="text-[12px] text-gray-500 dark:text-gray-400">Só administrador N2 ou N3 envia certificados.</p>}
      {grupos.length > 0 && (
        <button onClick={() => setRegistro('')} className="inline-flex items-center gap-1.5 text-sm text-blue-700 dark:text-blue-300 hover:underline">
          <History className="h-4 w-4" /> Registro de uso da rede
        </button>
      )}
    </div>
  );
}
