// Rotas do Asaas que o portal usa. Só estas passam pelo asaas-proxy: a chave da
// conta também move dinheiro (transferências, Pix), então o resto fica fechado.
// JS puro (sem Deno) para ter teste no Vitest.
const ID = '[A-Za-z0-9_-]{1,80}';
const ROTAS = [
  ['GET', '/finance/balance', true],
  ['GET', '/invoices/municipalServices', true],
  ['GET', '/customers'],
  ['GET', `/customers/${ID}`],
  ['POST', '/customers'],
  ['PUT', `/customers/${ID}`],
  ['GET', '/invoices'],
  ['GET', `/invoices/${ID}`],
  ['POST', '/invoices'],
  ['POST', `/invoices/${ID}/cancel`],
  ['POST', `/invoices/${ID}/authorize`],
].map(([metodo, padrao, consulta]) => ({ metodo, re: new RegExp(`^${padrao}$`), consulta: !!consulta }));

// → null (não permitida) | { aceitaChaveDigitada }
// aceitaChaveDigitada: rotas da tela de configuração, que testam a chave antes de salvar.
export function rotaPermitida(metodo, caminho) {
  const r = ROTAS.find((x) => x.metodo === metodo && typeof caminho === 'string' && x.re.test(caminho));
  return r ? { aceitaChaveDigitada: r.consulta } : null;
}

export function urlAsaas(ambiente, caminho, query) {
  const base = ambiente === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3';
  const url = new URL(base + caminho);
  for (const [k, v] of Object.entries(query || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  return url.toString();
}
