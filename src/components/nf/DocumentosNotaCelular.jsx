// Documentos da nota no celular: nota fiscal (verde) e boleto (amarelo) em cartões
// separados, com a situação de cada um. No computador segue a ZonaArquivos da página.
import { useRef, useState } from 'react';
import { Barcode, Camera, Check, ChevronDown, Download, FileText, FolderOpen, Image as Imagem, Loader2, Trash2 } from 'lucide-react';

const TEMAS = {
  nota: { faixa: 'bg-blue-600', icone: 'bg-blue-600 text-white', foto: 'bg-blue-600 text-white active:bg-blue-700', arquivo: 'border-blue-300 text-blue-800 dark:border-blue-500/40 dark:text-blue-300' },
  boleto: { faixa: 'bg-amber-400', icone: 'bg-amber-400 text-amber-950', foto: 'bg-amber-400 text-amber-950 active:bg-amber-500', arquivo: 'border-amber-300 text-amber-900 dark:border-amber-500/40 dark:text-amber-300' },
};
// [rótulo curto, texto gravado] — os textos são os mesmos das sugestões do computador.
const MOTIVOS = [
  ['Paga em dinheiro', 'Nota fiscal paga em dinheiro'],
  ['Veio sem boleto', 'Nota fiscal veio sem boleto'],
  ['PIX direto ao fornecedor', 'Pagamento via PIX direto ao fornecedor'],
  ['Compra à vista', 'Compra à vista'],
];

function CartaoDocumento({ tema, titulo, ajuda, icone, arquivos, feito, situacao, corrigir, readonly, tamanho, onUpload, onRemove, onBaixar, children }) {
  const foto = useRef(null), arquivo = useRef(null);
  const t = TEMAS[tema];
  const [enviando, setEnviando] = useState(false);
  const enviar = async (e) => {
    const lista = Array.from(e.target.files || []);
    e.target.value = '';
    if (!lista.length) return;
    setEnviando(true);
    try { await Promise.all(lista.map(onUpload)); } finally { setEnviando(false); }
  };
  const tem = arquivos.length > 0;
  return (
    <section className="relative overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-white/10 dark:bg-slate-900">
      <span className={`absolute inset-y-0 left-0 w-1.5 ${t.faixa}`} aria-hidden="true" />
      <div className="space-y-3 py-4 pl-5 pr-4">
        <div className="flex items-center gap-3">
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl [&>svg]:h-6 [&>svg]:w-6 ${t.icone}`}>{icone}</span>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold leading-tight text-gray-900 dark:text-gray-100">{titulo}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">{ajuda}</p>
          </div>
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${feito ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300'}`}>
            {feito && <Check className="h-3 w-3" />}{situacao}
          </span>
        </div>
        {corrigir && (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
            <strong className="font-semibold">⚠ Corrigir: </strong>{corrigir}
          </p>
        )}
        {tem && (
          <ul className="space-y-2">
            {arquivos.map((a) => (
              <li key={a.id} className="flex items-center gap-1 rounded-xl bg-gray-50 pl-3 dark:bg-white/[0.05]">
                {/\.(jpe?g|png|webp|heic)$/i.test(a.nome_original) ? <Imagem className="h-4 w-4 shrink-0 text-gray-500" /> : <FileText className="h-4 w-4 shrink-0 text-gray-500" />}
                <div className="min-w-0 flex-1 px-2 py-2">
                  <p className="truncate text-[13px] font-medium text-gray-900 dark:text-gray-100">{a.nome_original}</p>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">{tamanho(a.tamanho_bytes)}</p>
                </div>
                <button type="button" onClick={() => onBaixar(a)} aria-label={`Baixar ${a.nome_original}`} className="flex h-11 w-10 items-center justify-center text-gray-600 dark:text-gray-300"><Download className="h-4 w-4" /></button>
                {!readonly && <button type="button" onClick={() => onRemove(a)} aria-label={`Remover ${a.nome_original}`} className="flex h-11 w-10 items-center justify-center text-gray-500 dark:text-gray-400"><Trash2 className="h-4 w-4" /></button>}
              </li>
            ))}
          </ul>
        )}
        {!readonly && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => foto.current?.click()} disabled={enviando}
              className={`disabled:opacity-60 inline-flex h-11 items-center justify-center gap-2 rounded-xl text-[13px] font-semibold ${tem ? `border ${t.arquivo}` : t.foto}`}>
              {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} {enviando ? 'Enviando…' : tem ? 'Outra foto' : 'Tirar foto'}
            </button>
            <button type="button" onClick={() => arquivo.current?.click()} disabled={enviando}
              className={`disabled:opacity-60 inline-flex h-11 items-center justify-center gap-2 rounded-xl border text-[13px] font-semibold ${t.arquivo}`}>
              <FolderOpen className="h-4 w-4" /> {tem ? 'Outro arquivo' : 'Escolher arquivo'}
            </button>
            <input ref={foto} type="file" className="hidden" accept="image/*" capture="environment" onChange={enviar} />
            <input ref={arquivo} type="file" className="hidden" multiple accept="application/pdf,image/*,application/xml,text/xml" onChange={enviar} />
          </div>
        )}
        {children}
      </div>
    </section>
  );
}

// Alternativa ao anexo: toque num motivo pronto (toque de novo desmarca) ou escreva.
function SemBoleto({ valor, temBoletos, readonly, onSalvar }) {
  const [aberto, setAberto] = useState(!!valor);
  const [salvando, setSalvando] = useState(false);
  const pronto = MOTIVOS.some(([, texto]) => texto === valor);
  const salvar = async (texto) => {
    if (texto === valor) return;
    setSalvando(true);
    try { await onSalvar(texto); } finally { setSalvando(false); }
  };
  if (readonly) {
    return valor ? <p className="rounded-xl bg-gray-50 px-3 py-2 text-[13px] text-gray-700 dark:bg-white/[0.05] dark:text-gray-300">{temBoletos ? 'Observação' : 'Sem boleto'}: {valor}</p> : null;
  }
  return (
    <div className="border-t border-gray-100 pt-1 dark:border-white/10">
      <button type="button" onClick={() => setAberto(!aberto)} aria-expanded={aberto}
        className="flex h-11 w-full items-center justify-between text-[13px] font-medium text-gray-700 dark:text-gray-300">
        {temBoletos ? 'Observação sobre o boleto' : 'Esta nota não tem boleto'}
        {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronDown className={`h-4 w-4 transition-transform ${aberto ? 'rotate-180' : ''}`} />}
      </button>
      {aberto && (
        <div className="space-y-2 pt-1">
          {!temBoletos && (
            <div className="grid grid-cols-2 gap-2">
              {MOTIVOS.map(([rotulo, texto]) => (
                <button key={texto} type="button" disabled={salvando} onClick={() => salvar(valor === texto ? '' : texto)} aria-pressed={valor === texto}
                  className={`min-h-11 rounded-xl border px-2 text-xs font-medium ${valor === texto ? 'border-amber-400 bg-amber-100 text-amber-950 dark:bg-amber-500/20 dark:text-amber-200' : 'border-gray-200 text-gray-700 dark:border-white/10 dark:text-gray-300'}`}>{rotulo}</button>
              ))}
            </div>
          )}
          <input key={valor} type="text" defaultValue={pronto && !temBoletos ? '' : valor} aria-label="Outro motivo" placeholder="Ou escreva outro motivo"
            onBlur={(e) => { const v = e.target.value.trim(); if (v || !pronto || temBoletos) salvar(v); }}
            className="h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-base text-gray-900 placeholder:text-sm placeholder:text-gray-500 focus:border-amber-400 focus:outline-none dark:border-white/10 dark:bg-slate-800 dark:text-gray-100" />
        </div>
      )}
    </div>
  );
}

const quantos = (n, um) => (n === 1 ? um : `${n} anexados`);

export default function DocumentosNotaCelular({ mostrarNF, mostrarBoletos, arquivosNF, arquivosBol, devolNF, devolBoleto, semBoleto = '', readonly, tamanho, onUpload, onRemove, onBaixar, onSemBoleto }) {
  const nfOk = arquivosNF.length > 0;
  const bolOk = arquivosBol.length > 0 || !!semBoleto.trim();
  const visiveis = [mostrarNF && [nfOk], mostrarBoletos && [bolOk]].filter(Boolean);
  const comum = { readonly, tamanho, onRemove, onBaixar };
  const falta = readonly ? 'Sem anexo' : 'Falta anexar';
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">Documentos</h2>
        <span className="text-xs text-gray-600 dark:text-gray-400">{visiveis.filter(([ok]) => ok).length} de {visiveis.length} {visiveis.length === 1 ? 'pronto' : 'prontos'}</span>
      </div>
      {mostrarNF && (
        <CartaoDocumento {...comum} tema="nota" titulo="Nota fiscal" ajuda="Foto, PDF ou XML" icone={<FileText />}
          arquivos={arquivosNF} feito={nfOk} situacao={nfOk ? quantos(arquivosNF.length, 'Anexada') : falta}
          corrigir={devolNF} onUpload={(f) => onUpload(f, 'nota_fiscal')} />
      )}
      {mostrarBoletos && (
        <CartaoDocumento {...comum} tema="boleto" titulo="Boleto" ajuda="Pode anexar vários" icone={<Barcode />}
          arquivos={arquivosBol} feito={bolOk} situacao={arquivosBol.length ? quantos(arquivosBol.length, 'Anexado') : bolOk ? 'Sem boleto' : falta}
          corrigir={devolBoleto} onUpload={(f) => onUpload(f, 'boleto')}>
          {(!arquivosBol.length || !!semBoleto) && (
            <SemBoleto valor={semBoleto} temBoletos={arquivosBol.length > 0} readonly={readonly} onSalvar={onSemBoleto} />
          )}
        </CartaoDocumento>
      )}
    </div>
  );
}
