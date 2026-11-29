// Cache dos dados BRUTOS do Fluxo de Caixa (o que vem da API: movimentos por mês,
// saldos, títulos...). A chave é empresa/rede + período (+ contas selecionadas no
// Autosystem, que mudam o cálculo no servidor) — NÃO a máscara: trocar de máscara
// reaproveita os mesmos dados. "Recarregar da API" ignora e regrava.
//
// IndexedDB direto (sem RAM nem hidratação no boot como o webpostoCacheV3): os
// datasets do fluxo são grandes e só esta tela usa. structured clone guarda Map/Set
// nativamente (e preserva objetos compartilhados entre os Maps de títulos).
// Limpo no logout (lib/auth) pra não vazar entre sessões no mesmo aparelho.

const DB_NAME = 'cci-fluxo-caixa-cache';
const STORE = 'fluxo';
const DB_VERSION = 1;
const TTL_MS = 24 * 60 * 60 * 1000; // 24h
const MAX_ENTRADAS = 12;            // poda as mais antigas além disso

let dbPromise = null;
function abrirDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB indisponível')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

const tx = (db, modo, fn) => new Promise((resolve, reject) => {
  const t = db.transaction(STORE, modo);
  let out;
  t.oncomplete = () => resolve(out);
  t.onerror = () => reject(t.error);
  t.onabort = () => reject(t.error);
  out = fn(t.objectStore(STORE));
});

// Monta a chave estável do cache. partes = { tipo, id, empresas[], meses[{dataInicial,dataFinal}], contas[] }
export function chaveFluxoCache({ tipo, id, empresas = [], meses = [], contas = [] }) {
  const emps = [...empresas].map(String).sort().join(',');
  const per = meses.map(m => `${m.dataInicial}~${m.dataFinal}`).join(',');
  const cts = [...contas].map(String).sort().join(',');
  return `v1|${tipo}|${id}|e:${emps}|p:${per}|c:${cts}`;
}

// → { salvoEm, dados } ou null (miss/expirado/erro)
export async function lerFluxoCache(chave) {
  try {
    const db = await abrirDb();
    const req = await tx(db, 'readonly', s => s.get(chave));
    const v = req?.result;
    if (!v) return null;
    if (Date.now() - (v.salvoEm || 0) > TTL_MS) { excluirFluxoCache(chave); return null; }
    return v;
  } catch (e) {
    console.warn('[fluxoCache] falha ao ler:', e?.message || e);
    return null;
  }
}

export async function salvarFluxoCache(chave, dados) {
  try {
    const db = await abrirDb();
    const salvoEm = Date.now();
    await tx(db, 'readwrite', s => s.put({ salvoEm, dados }, chave));
    podar(db).catch(() => {});
    return salvoEm;
  } catch (e) {
    // quota/clone: segue sem cache
    console.warn('[fluxoCache] falha ao salvar:', e?.message || e);
    return null;
  }
}

// Remove expiradas e mantém só as MAX_ENTRADAS mais recentes.
async function podar(db) {
  const entradas = [];
  await tx(db, 'readonly', s => {
    const req = s.openCursor();
    req.onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      entradas.push({ k: c.key, em: c.value?.salvoEm || 0 });
      c.continue();
    };
  });
  const agora = Date.now();
  entradas.sort((a, b) => b.em - a.em);
  const remover = entradas.filter((x, i) => i >= MAX_ENTRADAS || agora - x.em > TTL_MS).map(x => x.k);
  if (remover.length) await tx(db, 'readwrite', s => remover.forEach(k => s.delete(k)));
}

export async function excluirFluxoCache(chave) {
  try { const db = await abrirDb(); await tx(db, 'readwrite', s => s.delete(chave)); } catch { /* noop */ }
}

export async function limparFluxoCache() {
  try { const db = await abrirDb(); await tx(db, 'readwrite', s => s.clear()); } catch { /* noop */ }
}
