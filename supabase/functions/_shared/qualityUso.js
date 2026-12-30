// Contadores de uso da API Quality (migration 284, DECISIONS D49). JS puro: usado
// pelo portal, pelas Edge Functions e pelo Vitest. Nunca recebe a chave.
export const CAMINHO_IP = '_ip'; // no repassador: devolve o IP de quem chamou

// "O IP 1.2.3.4 não está autorizado a usar esta chave…" → '1.2.3.4'
export function ipRecusado(texto) {
  return /\bIP\s+(\d{1,3}(?:\.\d{1,3}){3})\b/i.exec(texto || '')?.[1] || '';
}

// Uma linha por minuto; `atras` diz ao banco há quantos segundos ela começou.
export function criarAcumulador({ agora = Date.now } = {}) {
  let linhas = new Map();
  return {
    get vazio() { return linhas.size === 0; },
    // status: HTTP da resposta (0 = sem resposta; null = amostra de IP, não é consulta)
    somar({ chave_api_id, origem = '', caminho, ip = '', fonte = '', status = null, erro = '' }) {
      if (!chave_api_id || !caminho) return;
      const inicio = agora();
      const id = [Math.floor(inicio / 60_000), chave_api_id, origem, caminho, ip, fonte].join('|');
      const l = linhas.get(id) || { inicio, chave_api_id, origem, caminho, ip, fonte, consultas: 0, recusadas: 0, erros: 0, ultimo_erro: null };
      if (status !== null) {
        l.consultas += 1;
        if (status === 403) l.recusadas += 1;
        else if (status === 0 || status >= 400) l.erros += 1;
        if (erro) l.ultimo_erro = String(erro).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
      }
      linhas.set(id, l);
    },
    // Lotes de até 200, o limite da RPC
    drenar() {
      const todas = [...linhas.values()].map(({ inicio, ...l }) => ({ ...l, atras: Math.round((agora() - inicio) / 1000) }));
      linhas = new Map();
      const lotes = [];
      for (let i = 0; i < todas.length; i += 200) lotes.push(todas.slice(i, i + 200));
      return lotes;
    },
  };
}
