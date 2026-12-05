// Caixa Administrativo (Webposto): abre a transferência de sangria do turno em uma
// linha por sangria.
//
// No fechamento do caixa o Webposto lança UM movimento por turno com o total em
// dinheiro ("TRANSF. SANGRIA EM DINHEIRO CAIXA dd/mm/aaaa Nº TURNO 001 -> CAIXA
// ESCRITORIO"). Ligação conferida com dados reais (Dona Rosa II, 23/11 a 03/12/2026):
//   MOVIMENTO_CONTA.tipoDocumentoOrigem = 'TRANSFERENCIA_SANGRIA'
//   MOVIMENTO_CONTA.documentoOrigemCodigo = CAIXA.caixaCodigo = SANGRIA_CAIXA.caixaCodigo
//   Σ SANGRIA_CAIXA.dinheiro (do caixa, com contaCodigo = conta do movimento) = valor
// Às vezes o mesmo caixa gera MAIS DE UMA transferência p/ a mesma conta (ex.: sangria
// incluída depois → 470 + 3.235 no 2º turno de 26/11). Aí as sangrias são repartidas
// entre as transferências pela combinação que bate centavo a centavo.
// Sem combinação exata, mantém a linha do total e marca `_sangriasNaoConferem`.

const centavos = (v) => Math.round(Number(v || 0) * 100);
const somaCent = (lista) => lista.reduce((t, s) => t + centavos(s.dinheiro), 0);
const MAX_SANGRIAS_COMBINACAO = 16; // busca exaustiva só em caixa com poucas sangrias

export function isTransferenciaSangria(m) {
  return String(m?.tipoDocumentoOrigem || '').toUpperCase() === 'TRANSFERENCIA_SANGRIA'
    && m?.documentoOrigemCodigo != null;
}

// Reparte `sangrias` entre `alvos` (centavos), cada sangria em exatamente um alvo.
// Devolve [[sangrias do alvo 0], [do alvo 1], ...] ou null se não houver combinação.
function repartir(alvos, sangrias) {
  if (somaCent(sangrias) !== alvos.reduce((t, v) => t + v, 0)) return null;
  if (alvos.length === 1) return [sangrias];
  if (sangrias.length > MAX_SANGRIAS_COMBINACAO) return null;
  const valores = sangrias.map(s => centavos(s.dinheiro));
  const dono = new Array(sangrias.length).fill(-1);
  // preenche o alvo `a` escolhendo sangrias livres a partir de `de`; fechado o alvo, segue p/ o próximo
  const busca = (a, falta, de) => {
    if (a === alvos.length - 1) { // o último fica com o que sobrou (a soma total já bate)
      dono.forEach((d, i) => { if (d === -1) dono[i] = a; });
      return true;
    }
    if (falta === 0) {
      if (busca(a + 1, alvos[a + 1], 0)) return true;
      return false;
    }
    for (let i = de; i < sangrias.length; i++) {
      if (dono[i] !== -1 || valores[i] > falta) continue;
      dono[i] = a;
      if (busca(a, falta - valores[i], i + 1)) return true;
      dono[i] = -1;
    }
    return false;
  };
  if (!busca(0, alvos[0], 0)) return null;
  return alvos.map((_, a) => sangrias.filter((_, i) => dono[i] === a));
}

// movimentos: MOVIMENTO_CONTA já enriquecidos (empresaCodigo, _ordem, _empresa*)
// sangrias:   SANGRIA_CAIXA das mesmas empresas (período com folga de 1 dia no fim:
//             o caixa que vira a meia-noite tem sangria datada no dia seguinte)
// nomesFuncionarios: Map(String(funcionarioCodigo) -> nome)
export function detalharSangrias(movimentos = [], sangrias = [], nomesFuncionarios = new Map()) {
  const porCaixa = new Map();
  sangrias.forEach(s => {
    if (!(Number(s?.dinheiro) > 0) || s.caixaCodigo == null) return;
    const k = `${Number(s.empresaCodigo)}|${Number(s.caixaCodigo)}`;
    if (!porCaixa.has(k)) porCaixa.set(k, []);
    porCaixa.get(k).push(s);
  });

  // Transferências agrupadas por (empresa, caixa, conta, lado): cada grupo reparte as sangrias.
  const grupos = new Map();
  movimentos.forEach(m => {
    if (!isTransferenciaSangria(m)) return;
    const k = `${Number(m.empresaCodigo)}|${Number(m.documentoOrigemCodigo)}|${Number(m.contaCodigo)}|${m.tipo}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(m);
  });
  const atribuicao = new Map(); // movimento -> sangrias | { naoConferem }
  grupos.forEach(movs => {
    const m0 = movs[0];
    const todas = porCaixa.get(`${Number(m0.empresaCodigo)}|${Number(m0.documentoOrigemCodigo)}`) || [];
    if (!todas.length) return;
    // Destino (crédito na conta caixa): só as sangrias que foram para esta conta.
    // Origem (débito no caixa do PDV): todas as do caixa.
    const daConta = todas.filter(s => Number(s.contaCodigo) === Number(m0.contaCodigo));
    const alvos = movs.map(m => centavos(m.valor));
    const partes = (daConta.length && repartir(alvos, daConta)) || repartir(alvos, todas);
    if (partes) { movs.forEach((m, i) => atribuicao.set(m, partes[i])); return; }
    const ref = daConta.length ? daConta : todas;
    movs.forEach(m => atribuicao.set(m, { naoConferem: { soma: somaCent(ref) / 100, qtd: ref.length } }));
  });

  const out = [];
  movimentos.forEach(m => {
    const usar = atribuicao.get(m);
    if (!usar) { out.push(m); return; }
    if (!Array.isArray(usar)) { out.push({ ...m, _sangriasNaoConferem: usar.naoConferem }); return; }
    const ordenadas = [...usar].sort((a, b) =>
      `${a.dataSangria || ''} ${a.horaSangria || ''}`.localeCompare(`${b.dataSangria || ''} ${b.horaSangria || ''}`)
      || Number(a.sangriaCodigo ?? a.codigo) - Number(b.sangriaCodigo ?? b.codigo));
    ordenadas.forEach((s, i) => {
      const func = s.funcionarioCodigo != null ? String(s.funcionarioCodigo) : null;
      out.push({
        ...m,
        valor: Number(s.dinheiro),
        _ordem: m._ordem + (i + 1) / 1000, // mesmo lugar do total, na ordem das sangrias
        // o saldo da API (quando vem) é depois da transferência inteira: só a última fica com ele
        _semSaldoApi: i < ordenadas.length - 1,
        _sangria: {
          codigo: s.sangriaCodigo ?? s.codigo,
          caixaCodigo: Number(s.caixaCodigo),
          data: String(s.dataSangria || '').slice(0, 10),
          hora: String(s.horaSangria || '').slice(0, 5),
          funcionarioCodigo: func,
          funcionarioNome: func ? (nomesFuncionarios.get(func) || `Funcionário #${func}`) : '',
          coo: /^\d+$/.test(String(s.coo ?? '').trim()) ? String(Number(s.coo)) : '', // vem "Não Inf." quando não tem
          observacao: (s.observacao || '').trim(),
          alterada: !!s.alterada,
          indice: i + 1,
          total: ordenadas.length,
          valorTransferencia: Number(m.valor),
        },
      });
    });
  });
  return out;
}
