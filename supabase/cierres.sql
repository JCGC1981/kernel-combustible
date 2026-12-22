-- ============================================================
--  CIERRE MENSUAL
--  Congela un período: una vez cerrado, los tanqueos y las recargas de
--  ese mes no se pueden crear, modificar ni eliminar. Queda firmado por
--  el administrador y con una huella de integridad para detectar
--  cualquier alteración posterior de los datos.
--
--  Ejecutar en: Supabase → SQL Editor → New query → Run
--  (después de riesgo.sql; es seguro ejecutarlo más de una vez)
--
--  ⚠️ ZONA HORARIA: este archivo usa 'America/Bogota'. Si el cliente
--     está en otro huso, reemplázala en las dos apariciones de abajo
--     por la misma que tenga js/cliente.js → ZONA_HORARIA.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Tabla de cierres
-- ------------------------------------------------------------
create table if not exists public.cierres (
  periodo            text primary key,                   -- 'YYYY-MM'
  estado             text not null default 'cerrado' check (estado in ('cerrado')),
  numero_acta        text,
  fecha_inicio       date not null,
  fecha_fin          date not null,

  saldo_inicial      numeric(14,2) not null default 0,
  total_recargas     numeric(14,2) not null default 0,
  total_gasto        numeric(14,2) not null default 0,
  saldo_final        numeric(14,2) not null default 0,

  galones            numeric(12,3) not null default 0,   -- solo combustible
  gasto_otros        numeric(14,2) not null default 0,    -- urea/AdBlue: ya incluido en total_gasto
  galones_otros      numeric(12,3) not null default 0,    -- galones de urea: NO incluidos en "galones"
  km_recorridos      integer       not null default 0,
  n_tanqueos         integer       not null default 0,
  n_recargas         integer       not null default 0,
  n_rechazados       integer       not null default 0,
  n_alertas          integer       not null default 0,
  perdida_estimada   numeric(14,2) not null default 0,
  casos_abiertos     integer       not null default 0,

  detalle            jsonb,                               -- resumen por vehículo
  observaciones      text,
  huella             text,                                -- SHA-256 de los datos del período
  cerrado_por        uuid references public.perfiles(id),
  cerrado_en         timestamptz not null default now()
);

-- Si la tabla ya existía de una versión anterior, agrega las columnas nuevas.
alter table public.cierres add column if not exists gasto_otros   numeric(14,2) not null default 0;
alter table public.cierres add column if not exists galones_otros numeric(12,3) not null default 0;

comment on column public.cierres.gasto_otros is 'Gasto del período en insumos que no son combustible (urea/AdBlue). Ya viene incluido en total_gasto.';
comment on column public.cierres.galones_otros is 'Galones de esos insumos. NO están incluidos en la columna galones.';

alter table public.cierres enable row level security;

drop policy if exists cierres_admin_all on public.cierres;
create policy cierres_admin_all on public.cierres
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists cierres_select on public.cierres;
create policy cierres_select on public.cierres
  for select to authenticated using (public.puede_ver_todo());

drop trigger if exists auditoria_cierres on public.cierres;
create trigger auditoria_cierres
  after insert or update or delete on public.cierres
  for each row execute procedure public.registrar_auditoria();

-- ------------------------------------------------------------
-- 2. Bloqueo real del período cerrado
--    Impide crear, modificar o eliminar movimientos de un mes ya cerrado,
--    incluso llamando directamente a la API.
-- ------------------------------------------------------------
create or replace function public.periodo_de(p_tabla text, p_fila jsonb)
returns text
language plpgsql
stable
as $$
begin
  if p_fila is null then return null; end if;
  if p_tabla = 'tanqueos' then
    return to_char(((p_fila ->> 'fecha_tanqueo')::timestamptz at time zone 'America/Bogota')::date, 'YYYY-MM');
  else
    return to_char((p_fila ->> 'fecha')::date, 'YYYY-MM');
  end if;
end;
$$;

create or replace function public.bloquear_periodo_cerrado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  p_nuevo text := public.periodo_de(tg_table_name, case when tg_op = 'DELETE' then null else to_jsonb(new) end);
  p_viejo text := public.periodo_de(tg_table_name, case when tg_op = 'INSERT' then null else to_jsonb(old) end);
  v_bloqueado text;
begin
  select periodo into v_bloqueado
    from public.cierres
   where periodo in (coalesce(p_nuevo, ''), coalesce(p_viejo, ''))
   limit 1;

  if v_bloqueado is not null then
    raise exception 'El período % ya fue cerrado contablemente. Para corregir un movimiento de ese mes, primero hay que reabrir el cierre.', v_bloqueado
      using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists bloqueo_cierre_tanqueos on public.tanqueos;
create trigger bloqueo_cierre_tanqueos
  before insert or update or delete on public.tanqueos
  for each row execute procedure public.bloquear_periodo_cerrado();

drop trigger if exists bloqueo_cierre_recargas on public.recargas;
create trigger bloqueo_cierre_recargas
  before insert or update or delete on public.recargas
  for each row execute procedure public.bloquear_periodo_cerrado();

-- ------------------------------------------------------------
-- 3. Reapertura de un cierre (solo administrador; queda en la auditoría)
--    Se elimina el registro del cierre, lo que libera el período.
--    La eliminación queda registrada en public.auditoria con quién y cuándo.
-- ------------------------------------------------------------
create or replace function public.reabrir_cierre(p_periodo text, p_motivo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.es_admin() then
    raise exception 'Solo el administrador puede reabrir un cierre';
  end if;
  if coalesce(trim(p_motivo), '') = '' then
    raise exception 'Debe indicar el motivo de la reapertura';
  end if;

  update public.cierres
     set observaciones = coalesce(observaciones, '') ||
         E'\n[REAPERTURA ' || to_char(now() at time zone 'America/Bogota', 'YYYY-MM-DD HH24:MI') || '] ' || p_motivo
   where periodo = p_periodo;

  delete from public.cierres where periodo = p_periodo;

  if not found then
    raise exception 'No existe un cierre para el período %', p_periodo;
  end if;
end;
$$;

revoke all on function public.reabrir_cierre(text, text) from public;
grant execute on function public.reabrir_cierre(text, text) to authenticated;
