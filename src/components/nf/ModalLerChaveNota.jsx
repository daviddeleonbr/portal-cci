// Lê o código de barras do DANFE (a própria chave de acesso, 44 dígitos) e abre
// a nota. Se ela ainda não chegou ao portal, oferece sincronizar a rede na hora.
// Sem câmera (ou com leitor USB), a chave é digitada/colada no campo de baixo.
// Adaptado do ModalLerNota do NotaOK.

import { useState } from 'react';
import { ScanLine, Search, SearchX, RefreshCw, RotateCcw, X } from 'lucide-react';
import LeitorCamera from './LeitorCamera';
import { CAMERA_OK, ehChaveNfe } from './leitorCodigos';
import * as nfService from '../../services/notaManifestacaoService';
import { chaveNfeValida, numeroNotaDaChave } from '../../utils/nfe';

// Chave: cUF(2) AAMM(4) … → mês de emissão "MM/AAAA"
function mesDaChave(chave) {
  const aa = chave.slice(2, 4), mm = Number(chave.slice(4, 6));
  return mm >= 1 && mm <= 12 ? `${String(mm).padStart(2, '0')}/20${aa}` : '';
}

// abrir(id): navega para a nota. sincronizar(): busca a rede no ERP (pode demorar).
export default function ModalLerChaveNota({ abrir, sincronizar, onFechar }) {
  const [fase, setFase] = useState('lendo');     // lendo | procurando | nao_achou | sincronizando
  const [chave, setChave] = useState('');
  const [erro, setErro] = useState('');
  const [leitura, setLeitura] = useState(0);

  const procurar = async (c) => {
    setChave(c); setErro(''); setFase('procurando');
    try {
      const nota = await nfService.buscarPorChave(c);
      if (nota) { abrir(nota.id); return; }
      setFase('nao_achou');
    } catch (e) { setErro(e.message || String(e)); setFase('nao_achou'); }
  };

  const buscarNoErp = async () => {
    setFase('sincronizando'); setErro('');
    try {
      await sincronizar();
      const nota = await nfService.buscarPorChave(chave);
      if (nota) { abrir(nota.id); return; }
      setErro('A nota também não veio do ERP. Confira se ela é desta empresa ou se o fornecedor já transmitiu.');
      setFase('nao_achou');
    } catch (e) { setErro(e.message || String(e)); setFase('nao_achou'); }
  };

  const outra = () => { setChave(''); setErro(''); setFase('lendo'); setLeitura(n => n + 1); };
  const numero = chave ? numeroNotaDaChave(chave) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 sm:p-4"
      onClick={fase === 'sincronizando' ? undefined : onFechar}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-ler-nota"
        className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[92dvh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start gap-3 px-4 py-4 border-b border-gray-100 dark:border-white/10">
          <div className="h-10 w-10 rounded-lg bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center flex-shrink-0">
            <ScanLine className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 id="titulo-ler-nota" className="text-base font-semibold text-gray-900 dark:text-gray-100">Ler nota fiscal</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{CAMERA_OK ? 'Aponte para o código de barras do DANFE (o de cima, comprido) ou digite a chave.' : 'Digite a chave de acesso do DANFE ou use o leitor USB.'}</p>
          </div>
          <button onClick={onFechar} disabled={fase === 'sincronizando'} aria-label="Fechar"
            className="p-2 -mr-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.06] text-gray-500 dark:text-gray-400">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto">
          {fase === 'lendo' && CAMERA_OK && (
            <LeitorCamera key={leitura} largo aceitar={ehChaveNfe} instrucao="Aponte para o código de barras da nota"
              onLido={(v) => procurar(v.replace(/\D/g, ''))}
              onErro={(m) => { setErro(m); setFase('nao_achou'); }} />
          )}
          {(fase === 'procurando' || fase === 'sincronizando') && (
            <div className="py-10 text-center">
              <RefreshCw className="h-7 w-7 mx-auto text-blue-600 animate-spin mb-3" />
              <p className="text-sm font-medium text-gray-800 dark:text-gray-200">
                {fase === 'procurando' ? 'Procurando a nota…' : 'Buscando no ERP… pode levar alguns segundos.'}
              </p>
              {numero != null && <p className="text-xs text-gray-500 mt-1 font-mono">NF {numero.toLocaleString('pt-BR')} · emitida em {mesDaChave(chave)}</p>}
            </div>
          )}
          {fase === 'nao_achou' && (
            <div className="py-4 text-center">
              <SearchX className="h-8 w-8 mx-auto text-amber-600 dark:text-amber-400 mb-2" />
              {chave ? <>
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Esta nota ainda não está no portal</p>
                {numero != null && <p className="text-xs text-gray-500 mt-1 font-mono">NF {numero.toLocaleString('pt-BR')} · emitida em {mesDaChave(chave)}</p>}
                <p className="text-[13px] text-gray-600 dark:text-gray-300 mt-3 leading-snug">
                  {erro || 'Ela ainda não veio do ERP. Toque em Buscar no ERP para trazer agora.'}
                </p>
              </> : <p className="text-[13px] text-gray-600 dark:text-gray-300 leading-snug">{erro}</p>}
            </div>
          )}
          {(fase === 'lendo' || (fase === 'nao_achou' && !chave)) && <CampoChave onChave={procurar} focar={!CAMERA_OK} />}
        </div>

        {fase === 'nao_achou' && (
          <div className="px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-4 pt-1 flex gap-2 justify-end">
            {(chave || CAMERA_OK) && <button onClick={outra}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-white/10 px-3 h-10 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-white/[0.04]">
              <RotateCcw className="h-4 w-4" /> Ler outra
            </button>}
            {chave && (
              <button onClick={buscarNoErp}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 text-white px-3 h-10 text-sm font-semibold hover:bg-blue-700">
                <RefreshCw className="h-4 w-4" /> Buscar no ERP
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// Chave digitada, colada (com ou sem espaços) ou vinda do leitor USB, que
// digita os 44 números e dá Enter.
function CampoChave({ onChave, focar }) {
  const [texto, setTexto] = useState('');
  const [aviso, setAviso] = useState('');
  const digitos = texto.replace(/\D/g, '');
  const enviar = (e) => {
    e.preventDefault();
    if (digitos.length !== 44) { setAviso(`A chave tem 44 números; foram digitados ${digitos.length}.`); return; }
    if (!chaveNfeValida(digitos)) { setAviso('Algum número não confere. Compare com a chave impressa no DANFE.'); return; }
    onChave(digitos);
  };
  return (
    <form onSubmit={enviar} className={CAMERA_OK ? 'mt-4' : ''}>
      <label htmlFor="chave-nota" className="block text-[12.5px] font-medium text-gray-700 dark:text-gray-300 mb-1">
        Chave de acesso (44 números)
      </label>
      <div className="flex gap-2">
        <input id="chave-nota" type="text" inputMode="numeric" autoComplete="off" autoFocus={focar} value={texto}
          onChange={e => { setTexto(e.target.value); setAviso(''); }}
          aria-invalid={!!aviso} aria-describedby="chave-nota-ajuda"
          className="min-w-0 flex-1 h-11 rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-slate-800 text-gray-900 dark:text-gray-100 px-3 text-[13px] font-mono focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/40" />
        <button type="submit" disabled={!digitos}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 text-white px-3 h-11 text-sm font-semibold hover:bg-blue-700 disabled:opacity-50">
          <Search className="h-4 w-4" /> Abrir
        </button>
      </div>
      <p id="chave-nota-ajuda" className={`mt-1 text-[11.5px] ${aviso ? 'text-rose-600 dark:text-rose-400' : 'text-gray-500 dark:text-gray-400'}`}>
        {aviso || `${digitos.length} de 44`}
      </p>
    </form>
  );
}
