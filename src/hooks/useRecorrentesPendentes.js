// Lembrete GLOBAL das contas recorrentes (cabeçalho do admin, qualquer página): as
// ocorrências pendentes cujo aviso já começou (data − antecedência ≤ hoje), de todas
// as redes que o admin enxerga. Ficam até alguém marcar "Lançado no sistema" ou
// "Não haverá". Atrasadas cobram por até DIAS_ATRASO_LEMBRAR dias. Tempo real.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAtualizacaoAutomatica } from './useAtualizacaoAutomatica';
import * as recService from '../services/bpoContasRecorrentesService';
import { DIAS_ATRASO_LEMBRAR, lembretesDoDia, montarOcorrencias, somarDias } from '../utils/contasRecorrentes';
import { isoDate } from '../utils/diasUteis';

export function useRecorrentesPendentes(ativo = true) {
  const hoje = isoDate(new Date());
  const [recorrentes, setRecorrentes] = useState([]);
  const [lancamentos, setLancamentos] = useState([]);
  const [disponivel, setDisponivel] = useState(false); // tabela existe e leu sem erro

  // busca (sem mexer no estado) → aplica; sem a migration 256 ou sem acesso: o lembrete some
  const buscar = useCallback(async () => {
    try {
      const rs = await recService.listarAtivasComEmpresa();
      const ls = await recService.listarLancamentos(rs.map(r => r.id), somarDias(hoje, -DIAS_ATRASO_LEMBRAR), somarDias(hoje, 31));
      return { rs, ls, ok: true };
    } catch { return { rs: [], ls: [], ok: false }; }
  }, [hoje]);
  const aplicar = useCallback(({ rs, ls, ok }) => { setRecorrentes(rs); setLancamentos(ls); setDisponivel(ok); }, []);
  const recarregar = useCallback(async () => { if (ativo) aplicar(await buscar()); }, [ativo, buscar, aplicar]);

  useEffect(() => {
    if (!ativo) return undefined;
    let vivo = true;
    buscar().then(d => { if (vivo) aplicar(d); });
    return () => { vivo = false; };
  }, [ativo, buscar, aplicar]);
  useAtualizacaoAutomatica({
    canal: 'bpo-cp-rec-global',
    tabelas: [{ table: 'bpo_cp_recorrentes' }, { table: 'bpo_cp_recorrente_lancamentos' }],
    recarregar,
    ativo,
    conferirMs: 15 * 60 * 1000, // vira o dia com a tela aberta: confere de tempos em tempos
  });

  const pendentes = useMemo(() => {
    const ocs = montarOcorrencias(recorrentes, lancamentos, somarDias(hoje, -DIAS_ATRASO_LEMBRAR), somarDias(hoje, 31), hoje);
    return lembretesDoDia(ocs, hoje);
  }, [recorrentes, lancamentos, hoje]);

  return { pendentes, disponivel, recarregar };
}
