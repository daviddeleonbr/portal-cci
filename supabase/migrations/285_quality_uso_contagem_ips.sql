-- ============================================================================
-- 285 — Uso da API Quality: amostra não conta como IP usado (D49)
--
-- Na 284, "mais IPs em 5 min" somava os IPs de amostra, que não consultaram a
-- Quality: com 1 consulta e 3 amostras, mostrava 3 IPs. Agora a janela conta os IPs
-- que fizeram consulta e só completa com amostras até o número de consultas sem IP
-- conhecido (telas no modo direto). Só muda a leitura; nenhum dado é alterado.
-- Idempotente. Rollback: recriar quality_uso_relatorio com o corpo da 284.
-- ============================================================================
create or replace function quality_uso_relatorio(p_de timestamptz, p_ate timestamptz, p_chave_api_id uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with u as (
    select q.*, date_bin('5 minutes', q.minuto, timestamptz '2026-01-01') as janela
    from quality_uso q
    where q.minuto >= p_de and q.minuto <= p_ate
      and (p_chave_api_id is null or q.chave_api_id = p_chave_api_id)
  ),
  -- IPs de cada janela: reais (fizeram consulta) e os vistos só em amostra
  ips_janela as (
    select x.janela, x.chave_api_id, count(*) filter (where x.fez_consulta) reais, count(*) filter (where not x.fez_consulta) so_amostra
    from (select u.janela, u.chave_api_id, u.ip, bool_or(u.fonte <> 'amostra') fez_consulta
          from u where u.ip <> '' group by 1, 2, 3) x
    group by 1, 2
  ),
  somas as (
    select u.janela, u.chave_api_id, sum(u.consultas) consultas, sum(u.recusadas) recusadas, sum(u.erros) erros,
           coalesce(sum(u.consultas) filter (where u.ip = ''), 0) sem_ip
    from u group by 1, 2 having sum(u.consultas) > 0
  ),
  jan as (
    select s.*, greatest(coalesce(i.reais, 0) + least(s.sem_ip, coalesce(i.so_amostra, 0)), 1) qtd_ips
    from somas s left join ips_janela i on i.janela = s.janela and i.chave_api_id = s.chave_api_id
  ),
  redes as (
    select j.chave_api_id, c.nome, c.modo_quality modo, sum(j.consultas) consultas, sum(j.recusadas) recusadas,
           sum(j.erros) erros, max(j.qtd_ips) pico_ips, count(*) filter (where j.qtd_ips > 5) janelas_acima,
           (select x.ultimo_erro from u x where x.chave_api_id = j.chave_api_id and x.ultimo_erro is not null
             order by x.atualizado_em desc limit 1) ultimo_erro
    from jan j join chaves_api c on c.id = j.chave_api_id group by 1, 2, 3
  ),
  origens as (
    select origem, caminho, sum(consultas) consultas, sum(recusadas) recusadas, sum(erros) erros
    from u group by 1, 2 having sum(consultas) > 0
  ),
  ips as (
    select u.ip, u.fonte, c.nome rede, string_agg(distinct u.origem, ', ' order by u.origem) origens,
           sum(u.consultas) consultas, sum(u.recusadas) recusadas,
           min(u.minuto) primeira, max(u.atualizado_em) ultima
    from u join chaves_api c on c.id = u.chave_api_id where u.ip <> '' group by 1, 2, 3
  ),
  picos as (
    select j.janela, c.nome rede, j.qtd_ips, j.consultas, j.recusadas
    from jan j join chaves_api c on c.id = j.chave_api_id where j.qtd_ips > 5 or j.recusadas > 0
  )
  select jsonb_build_object(
    'redes',   coalesce((select jsonb_agg(to_jsonb(r) order by r.recusadas desc, r.consultas desc) from redes r), '[]'),
    'origens', coalesce((select jsonb_agg(to_jsonb(o) order by o.consultas desc) from origens o), '[]'),
    'ips',     coalesce((select jsonb_agg(to_jsonb(i) order by i.ultima desc) from (select * from ips order by ultima desc limit 500) i), '[]'),
    'total_ips', (select count(distinct ip) from ips),
    'picos',   coalesce((select jsonb_agg(to_jsonb(p) order by p.janela desc) from (select * from picos order by janela desc limit 100) p), '[]')
  );
$$;
