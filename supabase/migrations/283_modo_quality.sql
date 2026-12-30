-- ============================================================================
-- 283 — Por onde cada rede Webposto consulta a API Quality (DECISIONS D48)
--
-- A Quality só aceita a mesma chave em até 5 IPs a cada 5 min; o site (Vercel) e
-- as Edge Functions saem por IPs variáveis. Os repassadores têm IP fixo, e esta
-- coluna escolhe o caminho, rede a rede:
--   direto (padrão, como sempre foi) | repassador1 | repassador2 | automatico
--
-- Sem policy nova: a leitura segue a de chaves_api (admin com acesso à rede ou a
-- própria rede) e a escrita é só de admin (238). Todas as redes nascem 'direto'.
-- Aplicar ANTES de publicar as Edge Functions, que passam a ler a coluna.
-- Idempotente.
-- ============================================================================
alter table chaves_api
  add column if not exists modo_quality text not null default 'direto';

alter table chaves_api drop constraint if exists chaves_api_modo_quality_chk;
alter table chaves_api add constraint chaves_api_modo_quality_chk
  check (modo_quality in ('direto', 'repassador1', 'repassador2', 'automatico'));

comment on column chaves_api.modo_quality is
  'Caminho das consultas à API Quality: direto, repassador1, repassador2 ou automatico (283)';

-- ============================================================================
-- ROLLBACK (voltar antes as Edge Functions à versão anterior):
--   alter table chaves_api drop column modo_quality;
-- ============================================================================
