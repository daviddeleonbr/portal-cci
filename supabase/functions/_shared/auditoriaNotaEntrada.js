// Quem lançou a nota de entrada no Webposto, lido da auditoria da Quality
// (V1/AUDITORIA, origem RETAGUARDA). JS puro: roda no Deno (Edge
// nf-usuario-lancamento) e no Vitest.
//
// O endpoint COMPRA não informa o usuário. A auditoria traz um evento por
// operação, com itens { tabela, operacao, textoAuditado }; a inclusão da nota é
// o item de tabela "Nota Entrada" e operação "INCLUIR", com o texto em linhas
// "Campo: valor":
//   Usuário Inclusão: MARCOS ALICIO
//   Chave NFe Cte: 32261205552292000199550010006073001866426023
//   Número Nota: 000607300
//   Entrada: 03/12/2026
//   Data Hora da Inclusão: 03/12/2026 09:56:37

const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');

/** "Campo: valor" por linha → objeto (o primeiro ":" separa). */
export function camposDoTexto(texto) {
  const campos = {};
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const s = linha.trim();
    const i = s.indexOf(':');
    if (i > 0) campos[s.slice(0, i).trim()] = s.slice(i + 1).trim();
  }
  return campos;
}

const dataBRparaISO = (v) => {
  const m = String(v || '').match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

/**
 * Eventos da auditoria → Map(chave de 44 dígitos → { usuario, usuario_codigo, incluida_em, data_entrada }).
 * Se a mesma nota foi incluída mais de uma vez (excluída e relançada), vale a ÚLTIMA inclusão.
 */
export function usuariosDasNotasEntrada(eventos) {
  const porChave = new Map();
  for (const ev of eventos || []) {
    for (const it of ev?.itens || []) {
      if (String(it?.tabela || '').trim().toLowerCase() !== 'nota entrada') continue;
      if (String(it?.operacao || '').trim().toUpperCase() !== 'INCLUIR') continue;
      const c = camposDoTexto(it.textoAuditado);
      const chave = soDigitos(c['Chave NFe Cte'] ?? c['Chave NFe'] ?? c['Chave']);
      if (chave.length !== 44) continue;
      const usuario = String(c['Usuário Inclusão'] || ev.usuarioNome || '').trim();
      if (!usuario) continue;
      const quando = String(ev.dataHoraEvento || '');
      const atual = porChave.get(chave);
      if (atual && atual.incluida_em >= quando) continue;
      porChave.set(chave, {
        usuario: usuario.slice(0, 120),
        usuario_codigo: ev.usuarioCodigo ?? null,
        incluida_em: quando,
        data_entrada: dataBRparaISO(c['Entrada']),
      });
    }
  }
  return porChave;
}

// ─── Títulos a pagar lançados sem nota de entrada (cobrança do BPO, migration 275) ───
// Inclusão do título = item "Título Pagar"/INCLUIR. Quando nasce da nota de entrada, o
// texto traz a linha "Nota de Entrada: <empresa>, <número>, <série>" — esses já são
// cobrados como nota e ficam de fora. Chave: a "Referência" do título quando o texto a
// traz (só os que nascem da nota trazem); senão, o próprio item da auditoria
// ("A:<auditoriaCodigo>:<sequencia>"). Exclusão = "Título Pagar"/EXCLUIR: casa pela
// Referência ou, sem ela, por número + parcela + fornecedor + valor.

const valorBR = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};
const corta = (v, n) => { const s = String(v ?? '').trim(); return s ? s.slice(0, n) : null; };

/**
 * Eventos da auditoria → { incluidos: Map(chave → título), exclusoes: [{ referencia, numero, parcela, fornecedor, valor, quando }] }.
 * Título: { referencia, numero, parcela, parcelas, fornecedor, plano_conta, descricao, valor,
 *           data_movimento, vencimento, lancado_por, lancado_em, com_nota }.
 */
export function titulosDaAuditoria(eventos) {
  const incluidos = new Map();
  const exclusoes = [];
  for (const ev of eventos || []) {
    const quando = String(ev?.dataHoraEvento || '');
    for (const it of ev?.itens || []) {
      if (String(it?.tabela || '').trim().toLowerCase() !== 'título pagar') continue;
      const op = String(it?.operacao || '').trim().toUpperCase();
      if (op !== 'INCLUIR' && op !== 'EXCLUIR') continue;
      const c = camposDoTexto(it.textoAuditado);
      const refErp = corta(c['Referência'], 40);
      if (op === 'EXCLUIR') {
        exclusoes.push({
          referencia: refErp, numero: corta(c['Número do Título'], 60), parcela: corta(c['Parcela'], 10),
          fornecedor: corta(c['Fornecedor'], 200), valor: valorBR(c['Valor']), quando,
        });
        continue;
      }
      const ref = refErp || (ev?.auditoriaCodigo ? `A:${ev.auditoriaCodigo}:${it.sequencia ?? 0}` : null);
      if (!ref) continue;
      const atual = incluidos.get(ref);
      if (atual && atual.lancado_em >= quando) continue;
      incluidos.set(ref, {
        referencia: ref,
        numero: corta(c['Número do Título'], 60),
        parcela: corta(c['Parcela'], 10),
        parcelas: corta(c['Quantidade de parcelas totais'], 10),
        fornecedor: corta(c['Fornecedor'], 200),
        plano_conta: corta(c['Plano de Conta'], 200),
        descricao: corta(c['Descrição'], 300),
        valor: valorBR(c['Valor']),
        data_movimento: dataBRparaISO(c['Data de Movimento']),
        vencimento: dataBRparaISO(c['Data de Vencimento']),
        lancado_por: corta(c['Usuário Inclusão'] || ev.usuarioNome, 120),
        lancado_em: quando,
        com_nota: Object.prototype.hasOwnProperty.call(c, 'Nota de Entrada') && !!String(c['Nota de Entrada']).trim(),
      });
    }
  }
  return { incluidos, exclusoes };
}
