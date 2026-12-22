-- ============================================================
--  VERSIÓN PRODUCTO: rol Auditor (solo lectura) + datos del vehículo
--  para el control de consumos anómalos.
--  Ejecutar en: Supabase → SQL Editor → New query → Run
--  (después de schema.sql, actualizacion-conductores.sql y seguridad.sql;
--   es seguro ejecutarlo más de una vez)
-- ============================================================

-- ------------------------------------------------------------
-- 1. Nuevo rol: auditor (ve todo, no modifica nada)
-- ------------------------------------------------------------
alter table public.perfiles drop constraint if exists perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check
  check (rol in ('admin', 'auditor', 'conductor'));

-- ¿Es auditor activo? (si tiene verificación en dos pasos, debe haberla superado)
create or replace function public.es_auditor()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
           select 1 from public.perfiles
           where id = auth.uid() and rol = 'auditor' and activo
         )
     and (
           coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
           or not exists (select 1 from auth.mfa_factors where user_id = auth.uid() and status = 'verified')
         );
$$;

-- Quien puede CONSULTAR toda la información: administrador o auditor
create or replace function public.puede_ver_todo()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.es_admin() or public.es_auditor();
$$;

-- ------------------------------------------------------------
-- 2. Políticas de lectura ampliadas al auditor
--    (las de escritura siguen exigiendo es_admin(): el auditor no modifica nada)
-- ------------------------------------------------------------
drop policy if exists perfiles_select on public.perfiles;
create policy perfiles_select on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.puede_ver_todo());

drop policy if exists vehiculos_select on public.vehiculos;
create policy vehiculos_select on public.vehiculos
  for select to authenticated
  using ((activo and public.es_activo()) or public.puede_ver_todo());

drop policy if exists tanqueos_select on public.tanqueos;
create policy tanqueos_select on public.tanqueos
  for select to authenticated
  using ((conductor_id = auth.uid() and public.es_activo()) or public.puede_ver_todo());

drop policy if exists recargas_select on public.recargas;
create policy recargas_select on public.recargas
  for select to authenticated
  using (public.puede_ver_todo());

drop policy if exists auditoria_select_admin on public.auditoria;
create policy auditoria_select_admin on public.auditoria
  for select to authenticated using (public.puede_ver_todo());

drop policy if exists autorizados_select on public.conductores_autorizados;
create policy autorizados_select on public.conductores_autorizados
  for select to authenticated using (public.puede_ver_todo());

drop policy if exists recibos_select on storage.objects;
create policy recibos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'recibos'
    and (((storage.foldername(name))[1] = auth.uid()::text and public.es_activo()) or public.puede_ver_todo())
  );

-- Seguros (SOAT / todo riesgo): el auditor también puede consultarlos
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'seguros') then
    execute 'drop policy if exists seguros_select on public.seguros';
    execute 'create policy seguros_select on public.seguros for select to authenticated using (public.puede_ver_todo())';
  end if;
end $$;

drop policy if exists seguros_archivos_select on storage.objects;
create policy seguros_archivos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'seguros' and public.puede_ver_todo());

-- ------------------------------------------------------------
-- 3. Datos del vehículo necesarios para detectar consumos anómalos
-- ------------------------------------------------------------
alter table public.vehiculos add column if not exists capacidad_tanque numeric(8,2);   -- galones
alter table public.vehiculos add column if not exists rendimiento_esperado numeric(8,2); -- km por galón
alter table public.vehiculos add column if not exists kilometraje_inicial integer;

comment on column public.vehiculos.capacidad_tanque is 'Capacidad del tanque en galones. Se usa para avisar si un tanqueo supera lo que cabe en el vehículo.';
comment on column public.vehiculos.rendimiento_esperado is 'Kilómetros por galón esperados. Si se deja vacío, la app lo calcula con el historial.';

-- Capacidades aproximadas de la flota inicial (ajustar si se conocen las reales)
update public.vehiculos set capacidad_tanque = 21 where placa in ('KST307','NYU846','JOL153') and capacidad_tanque is null;
update public.vehiculos set capacidad_tanque = 16 where placa = 'LPN205' and capacidad_tanque is null;
update public.vehiculos set capacidad_tanque = 13 where placa = 'LZQ931' and capacidad_tanque is null;

-- ------------------------------------------------------------
-- 4. Para convertir un usuario existente en auditor (ejemplo):
--    update public.perfiles set rol = 'auditor', activo = true
--    where email = 'contador@empresa.com';
-- ------------------------------------------------------------
