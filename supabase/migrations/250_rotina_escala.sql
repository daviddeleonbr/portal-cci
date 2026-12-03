-- 250_rotina_escala
-- ============================================================
-- Recorrência por ESCALA de trabalho (trabalha N dias × folga M dias), ex.:
-- 4×4, 1×1, 2×1, 6×1 — igual ao Visor360 (cci_v360_as 0153). Nova opção da
-- recorrência personalizada: frequencia = 'escala' (aqui o "modo" da
-- personalizada é a própria frequência, desde a 196).
--
-- escala_ancora = um dia que é o 1º dia de um bloco de trabalho. O dia d é de
-- trabalho quando (d − âncora) mod (N + M) < N. Na tela, o usuário diz em que
-- ponto do ciclo o responsável está na data de início (ex.: "2º dia de
-- trabalho" = já trabalhou ontem) e o app grava âncora = início − posição.
-- Assim a 1ª leva gera só os dias que faltam do bloco atual e segue a escala.
-- Idempotente.
-- ============================================================

alter table cci_rotina add column if not exists escala_trabalho smallint;
alter table cci_rotina add column if not exists escala_folga    smallint;
alter table cci_rotina add column if not exists escala_ancora   date;

alter table cci_rotina drop constraint if exists cci_rotina_frequencia_chk;
alter table cci_rotina add constraint cci_rotina_frequencia_chk
  check (frequencia in ('diaria', 'dias_uteis', 'dias_semana', 'dias_mes', 'dias_ano', 'escala'));

alter table cci_rotina drop constraint if exists cci_rotina_escala_chk;
alter table cci_rotina add constraint cci_rotina_escala_chk check (
  (escala_trabalho is null or escala_trabalho between 1 and 60)
  and (escala_folga is null or escala_folga between 1 and 60)
  and (frequencia <> 'escala'
       or (escala_trabalho is not null and escala_folga is not null and escala_ancora is not null))
);

-- ─── Recorrência (mesma da 196 + escala) ─────────────────────────
create or replace function cci_rotina_no_dia(r cci_rotina, p_data date)
returns boolean language sql immutable
as $$
  select case r.frequencia
    when 'diaria' then true
    when 'dias_uteis' then extract(isodow from p_data) between 1 and 5
    when 'dias_semana' then extract(isodow from p_data)::smallint = any(r.dias_semana)
    -- 29/30/31 em mês mais curto: cai no último dia do mês
    when 'dias_mes' then exists (
      select 1 from unnest(r.dias_mes) md
       where least(md, extract(day from (date_trunc('month', p_data) + interval '1 month - 1 day'))::int)
             = extract(day from p_data)::int)
    when 'dias_ano' then exists (
      select 1 from unnest(r.dias_ano) yd
       where split_part(yd, '-', 1)::int = extract(month from p_data)::int
         and least(split_part(yd, '-', 2)::int, extract(day from (date_trunc('month', p_data) + interval '1 month - 1 day'))::int)
             = extract(day from p_data)::int)
    -- escala: posição no ciclo (mod sempre positivo, mesmo antes da âncora)
    when 'escala' then
      r.escala_trabalho is not null and r.escala_folga is not null and r.escala_ancora is not null
      and (((p_data - r.escala_ancora) % (r.escala_trabalho + r.escala_folga)) + (r.escala_trabalho + r.escala_folga))
          % (r.escala_trabalho + r.escala_folga) < r.escala_trabalho
    else false
  end
$$;
