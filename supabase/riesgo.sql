-- ============================================================
--  CONTROL DE RIESGO: casos de investigación por pérdida de combustible
--  Ejecutar en: Supabase → SQL Editor → New query → Run
--  (después de producto.sql; es seguro ejecutarlo más de una vez)
-- ============================================================

-- ------------------------------------------------------------
-- 1. Casos: deja constancia de qué se revisó y en qué terminó
-- ------------------------------------------------------------
create table if not exists public.casos_riesgo (
  id             uuid primary key default gen_random_uuid(),
  tanqueo_id     uuid references public.tanqueos(id) on delete cascade,
  placa          text references public.vehiculos(placa),
  conductor_id   uuid references public.perfiles(id),
  origen         text not null default 'alerta',    -- alerta | balance | manual
  tipo_alerta    text,                              -- capacidad, duplicado, rendimiento, balance...
  descripcion    text not null,
  estado         text not null default 'abierto'
                 check (estado in ('abierto', 'en_revision', 'justificado', 'confirmado', 'descartado')),
  valor_estimado numeric(14,2) default 0,           -- pérdida estimada en pesos
  galones_estimados numeric(10,3) default 0,
  responsable_id uuid references public.perfiles(id),
  conclusion     text,
  accion         text,                              -- qué se hizo: descuento, llamado de atención, mantenimiento...
  valor_recuperado numeric(14,2) default 0,
  abierto_por    uuid references public.perfiles(id),
  abierto_en     timestamptz not null default now(),
  cerrado_por    uuid references public.perfiles(id),
  cerrado_en     timestamptz
);

create index if not exists casos_estado_idx  on public.casos_riesgo (estado);
create index if not exists casos_placa_idx   on public.casos_riesgo (placa);
create index if not exists casos_fecha_idx   on public.casos_riesgo (abierto_en desc);
-- Un tanqueo no puede tener dos casos abiertos por el mismo motivo
create unique index if not exists casos_tanqueo_tipo_uidx
  on public.casos_riesgo (tanqueo_id, tipo_alerta) where tanqueo_id is not null and tipo_alerta is not null;

-- ------------------------------------------------------------
-- 2. Seguridad: el administrador gestiona, el auditor consulta,
--    el conductor no ve nada de esta tabla.
-- ------------------------------------------------------------
alter table public.casos_riesgo enable row level security;

drop policy if exists casos_admin_all on public.casos_riesgo;
create policy casos_admin_all on public.casos_riesgo
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists casos_select on public.casos_riesgo;
create policy casos_select on public.casos_riesgo
  for select to authenticated using (public.puede_ver_todo());

-- ------------------------------------------------------------
-- 3. Auditoría: los casos también quedan en el historial inalterable
-- ------------------------------------------------------------
drop trigger if exists auditoria_casos_riesgo on public.casos_riesgo;
create trigger auditoria_casos_riesgo
  after insert or update or delete on public.casos_riesgo
  for each row execute procedure public.registrar_auditoria();

-- ------------------------------------------------------------
-- 4. Marca de cierre automática
-- ------------------------------------------------------------
create or replace function public.casos_marcar_cierre()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.estado in ('justificado', 'confirmado', 'descartado') and
     (old.estado is distinct from new.estado) then
    new.cerrado_en := now();
    new.cerrado_por := auth.uid();
  elsif new.estado in ('abierto', 'en_revision') then
    new.cerrado_en := null;
    new.cerrado_por := null;
  end if;
  return new;
end;
$$;

drop trigger if exists casos_cierre on public.casos_riesgo;
create trigger casos_cierre
  before update on public.casos_riesgo
  for each row execute procedure public.casos_marcar_cierre();
