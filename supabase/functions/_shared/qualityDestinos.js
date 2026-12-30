// Por onde as consultas à API Quality saem (DECISIONS D48). A Quality só aceita a
// mesma chave em até 5 IPs a cada 5 min; os repassadores têm IP fixo.
// JS puro (sem Deno nem DOM): usado pelo portal, pelas Edge Functions e pelo Vitest.
export const URL_QUALITY = 'https://web.qualityautomacao.com.br/INTEGRACAO';

// `ativo: false` = ainda não instalado: some da escolha e do modo automático.
// `rota` é o rewrite do vercel.json/vite.config.js; `url` é o acesso pelas Edges.
export const REPASSADORES = [
  { id: 'repassador1', nome: 'Repassador 1', local: 'AWS Lightsail', ip: '18.230.102.150', ativo: true,
    rota: '/api/repassador1', url: 'https://repassador1.cci.app.br/INTEGRACAO' },
  { id: 'repassador2', nome: 'Repassador 2', local: 'Hostinger', ip: null, ativo: false,
    rota: '/api/repassador2', url: 'https://repassador2.cci.app.br/INTEGRACAO' },
];

export const CAMINHO_SAUDE = '_saude';

// Modo salvo na rede → ids dos destinos, em ordem de preferência. Modo vazio,
// desconhecido ou de repassador não instalado cai em 'direto' (como sempre foi).
// O automático NÃO volta para o direto: os IPs variáveis estourariam o limite.
export function destinosDoModo(modo, repassadores = REPASSADORES) {
  const ativos = repassadores.filter((r) => r.ativo).map((r) => r.id);
  if (modo === 'automatico' && ativos.length) return ativos;
  return ativos.includes(modo) ? [modo] : ['direto'];
}

export function modoDisponivel(modo, repassadores = REPASSADORES) {
  if (modo === 'direto') return true;
  const ativos = repassadores.filter((r) => r.ativo);
  if (modo === 'automatico') return ativos.length > 1; // com um só não há para onde trocar
  return ativos.some((r) => r.id === modo);
}

// Escolhe o destino da vez. `sondar(id)` → Promise<boolean>: o repassador responde?
// A resposta vale por um tempo, para não sondar a cada consulta.
export function criarSeletor({ sondar, agora = Date.now, validadeOk = 60_000, validadeFora = 30_000, repassadores = REPASSADORES }) {
  const saude = new Map(); // id → { ate, ok, promessa }

  function responde(id) {
    const s = saude.get(id);
    if (s && agora() < s.ate) return s.promessa;
    const novo = { ate: agora() + validadeOk, ok: null, promessa: null };
    novo.promessa = Promise.resolve().then(() => sondar(id)).then(Boolean, () => false).then((ok) => {
      novo.ok = ok;
      if (!ok) novo.ate = agora() + validadeFora;
      return ok;
    });
    saude.set(id, novo);
    return novo.promessa;
  }

  return {
    async escolher(modo) {
      const destinos = destinosDoModo(modo, repassadores);
      if (destinos.length === 1) return destinos[0];
      for (const id of destinos) if (await responde(id)) return id;
      return destinos[0]; // todos fora: tenta o principal e deixa o erro aparecer
    },
    // Depois de uma falha: a próxima escolha sonda de novo. Se já se sabe que está
    // fora (ou a sonda está em curso), mantém: numa queda, dezenas de consultas
    // falham juntas e cada uma recomeçaria a sonda.
    invalidar(id) { if (saude.get(id)?.ok) saude.delete(id); },
  };
}
