// Contas recorrentes do BPO › Contas a pagar (migration 256): carrega as contas da
// rede e as marcações do período [de, ate]; tempo real nas duas tabelas.
// Ocorrências montadas por utils/contasRecorrentes.montarOcorrencias.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAtualizacaoAutomatica } from './useAtualizacaoAutomatica';
import * as recService from '../services/bpoContasRecorrentesService';
import { montarOcorrencias } from '../utils/contasRecorrentes';

export function useContasRecorrentes({ empresas, ativo = true, de, ate, hoje }) {
  const ids = useMemo(() => (empresas || []).map(e => e.id), [empresas]);
  const chave = ids.join(',');
  const [recorrentes, setRecorrentes] = useState([]);
  const [lancamentos, setLancamentos] = useState([]);
  const [erro, setErro] = useState(null);
  const [carregado, setCarregado] = useState(false);

  const recarregar = useCallback(async () => {
    if (!ativo || !chave) return;
    try {
      const rs = await recService.listar(chave.split(','));
      const ls = await recService.listarLancamentos(rs.map(r => r.id), de, ate);
      setRecorrentes(rs);
      setLancamentos(ls);
      setErro(null);
    } catch (e) { setErro(e.message); }
    finally { setCarregado(true); }
  }, [ativo, chave, de, ate]);

  useEffect(() => { recarregar(); }, [recarregar]);
  useAtualizacaoAutomatica({
    canal: `bpo-cp-rec-${chave.slice(0, 80)}`,
    tabelas: [{ table: 'bpo_cp_recorrentes' }, { table: 'bpo_cp_recorrente_lancamentos' }],
    recarregar,
    ativo: ativo && !!chave,
  });

  const ocorrencias = useMemo(
    () => montarOcorrencias(recorrentes, lancamentos, de, ate, hoje),
    [recorrentes, lancamentos, de, ate, hoje]);
  return { recorrentes, lancamentos, ocorrencias, erro, carregado, recarregar };
}

