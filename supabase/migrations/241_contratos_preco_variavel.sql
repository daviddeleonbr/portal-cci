-- Contratos: cláusula de preço deixa de ser sempre "valor total mensal fixo".
-- Serviços cobrados por unidade (extratos, contas, notas…) variam mês a mês:
-- o contrato passa a cobrar parcela fixa + parcela variável pelo realizado, com
-- quadro de preços (marcador quadro_precos, montado pelo motor) e parágrafo de
-- estimativa (some quando tudo é fixo). Espelha src/data/clausulasSeed.js.

update cci_clausulas
   set variaveis = array['contrato.precoDescricao','contrato.precoVariavel','pagamento.vencimentoDia','pagamento.forma','pagamento.encargosAtraso']::text[],
       corpo = $j$[{"tipo": "paragrafo", "texto": "{{contrato.precoDescricao}}"}, {"tipo": "marcador", "nome": "quadro_precos"}, {"tipo": "paragrafo", "texto": "{{contrato.precoVariavel}}"}, {"tipo": "paragrafo", "texto": "O pagamento será realizado até o dia {{pagamento.vencimentoDia}} de cada mês, por meio de {{pagamento.forma}}."}, {"tipo": "paragrafo", "texto": "O atraso no pagamento acarretará {{pagamento.encargosAtraso}}, sem prejuízo das demais medidas previstas neste contrato e na legislação aplicável."}]$j$::jsonb
 where chave = 'geral_preco_pagamento';
