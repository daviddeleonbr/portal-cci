// Etiquetas das NFS-e de serviços (migration 270): chip, seletor (popover em
// portal — a lista tem overflow-hidden) e gestão do catálogo (só a CCI).

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Pencil, Plus, Settings2, Tag, Trash2, X } from 'lucide-react';
import Modal from '../ui/Modal';
import * as nfseService from '../../services/nfseService';
import { CORES_ETIQUETA } from '../../utils/etiquetasNfse';

const cor = (c) => CORES_ETIQUETA[c] || CORES_ETIQUETA.cinza;

export function ChipEtiqueta({ etiqueta, onRetirar }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${cor(etiqueta.cor).chip}`}>
      <Tag className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{etiqueta.nome}</span>
      {onRetirar && (
        <button type="button" onClick={onRetirar} className="-mr-0.5 rounded-full p-0.5 opacity-60 hover:opacity-100" aria-label={`Retirar a etiqueta ${etiqueta.nome}`}>
          <X className="h-2.5 w-2.5" aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

// Botão "Etiquetas" + lista para marcar/desmarcar numa nota
export function SeletorEtiquetas({ etiquetas, marcadas, onAlternar, ocupado = false, ehAdmin = false, onGerenciar, className = '' }) {
  const [aberto, setAberto] = useState(false);
  const [pos, setPos] = useState(null);
  const botaoRef = useRef(null);
  const painelRef = useRef(null);

  // Abaixo do botão, alinhado à direita; vira para cima se não couber
  const abrir = () => {
    if (aberto) { setAberto(false); return; }
    const r = botaoRef.current?.getBoundingClientRect();
    if (!r) return;
    const largura = 232;
    const altura = Math.min(etiquetas.length, 8) * 32 + 40 + (ehAdmin ? 40 : 0);
    const cabeAbaixo = r.bottom + 6 + altura <= window.innerHeight;
    setPos({
      left: Math.max(8, Math.min(r.right - largura, window.innerWidth - largura - 8)),
      top: cabeAbaixo ? r.bottom + 6 : Math.max(8, r.top - 6 - altura),
      largura,
    });
    setAberto(true);
  };

  useEffect(() => {
    if (!aberto) return;
    const fora = (e) => {
      if (!painelRef.current?.contains(e.target) && !botaoRef.current?.contains(e.target)) setAberto(false);
    };
    const tecla = (e) => { if (e.key === 'Escape') { setAberto(false); botaoRef.current?.focus(); } };
    const fechar = (e) => { if (!painelRef.current?.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', tecla);
    window.addEventListener('scroll', fechar, true);
    window.addEventListener('resize', fechar);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', tecla);
      window.removeEventListener('scroll', fechar, true);
      window.removeEventListener('resize', fechar);
    };
  }, [aberto]);

  return (
    <>
      <button ref={botaoRef} type="button" onClick={abrir} aria-expanded={aberto} aria-haspopup="true"
        title="Etiquetas da nota" aria-label="Etiquetas da nota"
        className={`inline-flex h-8 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold transition ${marcadas.size ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'} ${className}`}>
        {ocupado ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Tag className="h-3 w-3" aria-hidden="true" />}
        {marcadas.size > 0 && <span className="tabular-nums">{marcadas.size}</span>}
      </button>
      {aberto && createPortal(
        <div ref={painelRef} role="dialog" aria-label="Etiquetas da nota"
          style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: pos?.largura ?? 232, zIndex: 60 }}
          className="overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500">Etiquetas</p>
          {etiquetas.length === 0 ? (
            <p className="px-3 py-2 text-xs text-gray-600">Nenhuma etiqueta cadastrada.</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto">
              {etiquetas.map(e => {
                const on = marcadas.has(e.id);
                return (
                  <li key={e.id}>
                    <button type="button" onClick={() => onAlternar(e.id, !on)} aria-pressed={on}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50">
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-teal-600 bg-teal-600 text-white' : 'border-gray-300 bg-white'}`}>
                        {on && <Check className="h-3 w-3" aria-hidden="true" />}
                      </span>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${cor(e.cor).ponto}`} aria-hidden="true" />
                      <span className="truncate">{e.nome}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {ehAdmin && onGerenciar && (
            <button type="button" onClick={() => { setAberto(false); onGerenciar(); }}
              className="mt-1 flex w-full items-center gap-2 border-t border-gray-100 px-3 py-2 text-left text-xs font-semibold text-gray-600 hover:bg-gray-50">
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" /> Gerenciar etiquetas
            </button>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}

// Catálogo (CCI): criar, renomear, trocar a cor e excluir
export function ModalGerenciarEtiquetas({ open, onClose, etiquetas, onMudou }) {
  const [nome, setNome] = useState('');
  const [corNova, setCorNova] = useState('verde');
  const [editando, setEditando] = useState(null); // { id, nome, cor }
  const [excluindo, setExcluindo] = useState(null); // id aguardando confirmação
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState(null);

  useEffect(() => { if (!open) { setNome(''); setEditando(null); setExcluindo(null); setErro(null); } }, [open]);

  const executar = async (fn) => {
    setSalvando(true); setErro(null);
    try { await fn(); await onMudou?.(); return true; }
    catch (e) { setErro(e.message); return false; }
    finally { setSalvando(false); }
  };
  const criar = async (ev) => {
    ev.preventDefault();
    if (!nome.trim()) return;
    const ordem = Math.max(0, ...etiquetas.map(e => e.ordem || 0)) + 1;
    if (await executar(() => nfseService.criarEtiqueta({ nome, cor: corNova, ordem }))) setNome('');
  };
  const salvarEdicao = async () => {
    if (!editando?.nome.trim()) return;
    if (await executar(() => nfseService.atualizarEtiqueta(editando.id, editando))) setEditando(null);
  };
  const excluir = async (id) => {
    if (await executar(() => nfseService.excluirEtiqueta(id))) setExcluindo(null);
  };

  return (
    <Modal open={open} onClose={onClose} title="Etiquetas das notas de serviço" size="md">
      <div className="space-y-4">
        <p className="text-xs text-gray-600">As etiquetas valem para todas as redes. Excluir uma etiqueta também a retira das notas marcadas.</p>

        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
          {etiquetas.length === 0 && <li className="px-3 py-3 text-sm text-gray-600">Nenhuma etiqueta ainda.</li>}
          {etiquetas.map(e => (
            <li key={e.id} className="flex items-center gap-2 px-3 py-2">
              {editando?.id === e.id ? (
                <>
                  <input value={editando.nome} onChange={ev => setEditando(d => ({ ...d, nome: ev.target.value }))} maxLength={40} autoFocus
                    onKeyDown={ev => { if (ev.key === 'Enter') salvarEdicao(); if (ev.key === 'Escape') setEditando(null); }}
                    aria-label="Nome da etiqueta" className="h-8 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-2 text-sm" />
                  <SeletorCor valor={editando.cor} onChange={c => setEditando(d => ({ ...d, cor: c }))} />
                  <button type="button" onClick={salvarEdicao} disabled={salvando} className="rounded-md p-1.5 text-teal-700 hover:bg-teal-50" aria-label="Salvar"><Check className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" onClick={() => setEditando(null)} className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100" aria-label="Cancelar"><X className="h-4 w-4" aria-hidden="true" /></button>
                </>
              ) : excluindo === e.id ? (
                <>
                  <span className="min-w-0 flex-1 text-sm text-gray-800">Excluir <strong>{e.nome}</strong>? Ela sai de todas as notas.</span>
                  <button type="button" onClick={() => excluir(e.id)} disabled={salvando} className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700">Excluir</button>
                  <button type="button" onClick={() => setExcluindo(null)} className="rounded-md px-2.5 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100">Cancelar</button>
                </>
              ) : (
                <>
                  <span className="min-w-0 flex-1"><ChipEtiqueta etiqueta={e} /></span>
                  <button type="button" onClick={() => { setExcluindo(null); setEditando({ id: e.id, nome: e.nome, cor: e.cor }); }} className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800" aria-label={`Editar ${e.nome}`}><Pencil className="h-3.5 w-3.5" aria-hidden="true" /></button>
                  <button type="button" onClick={() => { setEditando(null); setExcluindo(e.id); }} className="rounded-md p-1.5 text-gray-500 hover:bg-red-50 hover:text-red-700" aria-label={`Excluir ${e.nome}`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
                </>
              )}
            </li>
          ))}
        </ul>

        <form onSubmit={criar} className="flex flex-wrap items-center gap-2">
          <input value={nome} onChange={e => setNome(e.target.value)} maxLength={40} placeholder="Nova etiqueta (ex.: Aguardando boleto)"
            aria-label="Nome da nova etiqueta" className="h-9 min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 text-sm" />
          <SeletorCor valor={corNova} onChange={setCorNova} />
          <button type="submit" disabled={salvando || !nome.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-teal-600 px-3 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50">
            {salvando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />} Criar
          </button>
        </form>
        {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</p>}
      </div>
    </Modal>
  );
}

function SeletorCor({ valor, onChange }) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="Cor da etiqueta">
      {Object.entries(CORES_ETIQUETA).map(([k, c]) => (
        <button key={k} type="button" role="radio" aria-checked={valor === k} aria-label={c.rot} title={c.rot} onClick={() => onChange(k)}
          className={`h-5 w-5 rounded-full ${c.ponto} ${valor === k ? 'ring-2 ring-gray-900 ring-offset-1' : 'opacity-70 hover:opacity-100'}`} />
      ))}
    </div>
  );
}
