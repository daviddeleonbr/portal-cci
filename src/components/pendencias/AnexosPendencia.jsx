// Anexos das pendências (print, imagem ou arquivo).
//   CampoAnexos  — escolher, arrastar ou colar (Ctrl+V) arquivos antes de enviar;
//                  mostra também os já enviados (na edição), com remover.
//   ListaAnexos  — os anexos enviados: miniatura nas imagens; clique abre numa aba nova
//                  (URL assinada de 5 min, bucket privado).

import { useEffect, useMemo, useRef, useState } from 'react';
import { Paperclip, X, FileText, ImageIcon, Loader2, Upload } from 'lucide-react';
import * as svc from '../../services/pendenciasService';

const fmtTamanho = (b) => (b == null ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);
const ehImagem = (mime) => String(mime || '').startsWith('image/');

// Abre a aba já no clique (senão o bloqueador de pop-up barra depois do await).
async function abrirAnexo(anexo) {
  const aba = window.open('', '_blank');
  try {
    const url = await svc.urlAnexo(anexo);
    if (aba) { aba.opener = null; aba.location.href = url; } else window.location.href = url;
  } catch (err) {
    aba?.close();
    alert('Não foi possível abrir o anexo: ' + err.message);
  }
}

function Miniatura({ anexo }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let vivo = true;
    svc.urlAnexo(anexo).then(u => { if (vivo) setUrl(u); }).catch(() => {});
    return () => { vivo = false; };
  }, [anexo]);
  return url
    ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
    : <ImageIcon className="h-4 w-4 text-gray-400" />;
}

export function ListaAnexos({ anexos, onRemover = null, className = '' }) {
  const [removendo, setRemovendo] = useState(null);
  if (!anexos?.length) return null;
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {anexos.map(a => (
        <div key={a.id} className="group relative flex max-w-[260px] items-center gap-2 rounded-lg border border-gray-200 bg-white p-1.5 pr-2.5">
          <button type="button" onClick={e => { e.stopPropagation(); abrirAnexo(a); }} title={`Abrir ${a.nome}`}
            className="flex min-w-0 items-center gap-2 text-left">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-gray-50">
              {ehImagem(a.mime) ? <Miniatura anexo={a} /> : <FileText className="h-4 w-4 text-gray-400" />}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[12px] font-medium text-gray-800 group-hover:text-blue-700">{a.nome}</span>
              <span className="block text-[10.5px] text-gray-400">{fmtTamanho(a.tamanho)}</span>
            </span>
          </button>
          {onRemover && (
            <button type="button" disabled={removendo === a.id} title="Remover anexo"
              onClick={async e => {
                e.stopPropagation();
                setRemovendo(a.id);
                try { await onRemover(a); } finally { setRemovendo(null); }
              }}
              className="ml-1 rounded p-0.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
              {removendo === a.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// arquivos: File[] ainda não enviados; existentes: anexos já gravados (edição).
export function CampoAnexos({ arquivos, onChange, existentes = [], onRemoverExistente = null }) {
  const inputRef = useRef(null);
  const [arrastando, setArrastando] = useState(false);
  const adicionar = (lista) => {
    const novos = [...(lista || [])].filter(Boolean);
    if (novos.length) onChange([...arquivos, ...novos]);
  };
  return (
    <div className="space-y-2">
      <div
        onDragOver={e => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={e => { e.preventDefault(); setArrastando(false); adicionar(e.dataTransfer.files); }}
        className={`flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-[12px] transition-colors ${
          arrastando ? 'border-blue-400 bg-blue-50' : 'border-gray-300 bg-gray-50/50'}`}>
        <button type="button" onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1 font-semibold text-gray-700 hover:bg-gray-50">
          <Paperclip className="h-3.5 w-3.5" /> Anexar arquivo
        </button>
        <span className="text-gray-500">
          ou arraste aqui · <kbd className="rounded border border-gray-300 bg-white px-1 text-[10.5px]">Ctrl</kbd>+<kbd className="rounded border border-gray-300 bg-white px-1 text-[10.5px]">V</kbd> cola um print
        </span>
        <span className="ml-auto text-[10.5px] text-gray-400">até {svc.LIMITE_ANEXO_MB} MB cada</span>
        <input ref={inputRef} type="file" multiple accept={svc.ACEITA_ANEXOS} className="hidden"
          onChange={e => { adicionar(e.target.files); e.target.value = ''; }} />
      </div>

      <ListaAnexos anexos={existentes} onRemover={onRemoverExistente} />

      {arquivos.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {arquivos.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex max-w-[260px] items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/40 p-1.5 pr-2">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white">
                {ehImagem(f.type) ? <PreviaLocal file={f} /> : <FileText className="h-4 w-4 text-gray-400" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[12px] font-medium text-gray-800">{f.name}</span>
                <span className={`block text-[10.5px] ${f.size > svc.LIMITE_ANEXO_MB * 1024 * 1024 && !ehImagem(f.type) ? 'text-red-600' : 'text-gray-400'}`}>
                  {fmtTamanho(f.size)} · <Upload className="inline h-2.5 w-2.5" /> vai ao enviar
                </span>
              </span>
              <button type="button" title="Tirar" onClick={() => onChange(arquivos.filter((_, j) => j !== i))}
                className="ml-1 rounded p-0.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PreviaLocal({ file }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt="" className="h-full w-full object-cover" />;
}
