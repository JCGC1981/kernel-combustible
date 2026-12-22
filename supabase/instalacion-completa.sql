-- ############################################################
--  INSTALACION COMPLETA - Control de Combustible
--  Pegar TODO este archivo en: Supabase -> SQL Editor -> New query -> Run
--  Deja la base lista para un cliente nuevo. Es seguro ejecutarlo mas de una vez.
--  OJO: la parte 7 usa la zona horaria America/Bogota. Cambiala si el cliente
--  esta en otro huso (debe coincidir con js/cliente.js -> ZONA_HORARIA).
--  Generado el 2026-12-22
-- ############################################################


-- ############################################################
--  PARTE 1 de 7 - ESTRUCTURA BASE (tablas, seguridad, fotos)
-- ############################################################

-- ============================================================
--  Kernel Energy · Control de Combustible
--  Esquema de base de datos + seguridad (RLS) + Storage
--  Ejecutar COMPLETO en: Supabase → SQL Editor → New query → Run
-- ============================================================

create extension if not exists "pgcrypto";

-- ------------------------------------------------------------
-- 1. PERFILES (uno por usuario de Authentication)
-- ------------------------------------------------------------
create table if not exists public.perfiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  nombre      text not null default '',
  telefono    text,
  rol         text not null default 'conductor' check (rol in ('admin', 'conductor')),
  activo      boolean not null default true,
  creado_en   timestamptz not null default now()
);

-- Crea el perfil automáticamente cuando se crea un usuario en Authentication
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfiles (id, email, nombre)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ¿El usuario actual es administrador activo?
create or replace function public.es_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.perfiles
    where id = auth.uid() and rol = 'admin' and activo
  );
$$;

-- ------------------------------------------------------------
-- 2. VEHÍCULOS
-- ------------------------------------------------------------
create table if not exists public.vehiculos (
  placa                     text primary key,
  tipo                      text not null,               -- Camioneta / Automóvil / Moto...
  marca_modelo              text not null,               -- Nissan NP300 Frontier
  anio                      int,
  color                     text,
  combustible_predeterminado text default 'Diésel (ACPM)',
  conductor_id              uuid references public.perfiles(id) on delete set null,
  activo                    boolean not null default true,
  creado_en                 timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 3. RECARGAS (dinero que el administrador carga al fondo de combustible, en COP)
-- ------------------------------------------------------------
create table if not exists public.recargas (
  id          uuid primary key default gen_random_uuid(),
  fecha       date not null default current_date,
  valor       numeric(14,2) not null check (valor > 0),
  medio       text,
  referencia  text,
  descripcion text,
  creado_por  uuid references public.perfiles(id),
  creado_en   timestamptz not null default now()
);

-- ------------------------------------------------------------
-- 4. TANQUEOS (cada recibo enviado por un conductor)
-- ------------------------------------------------------------
create table if not exists public.tanqueos (
  id               uuid primary key default gen_random_uuid(),
  fecha_tanqueo    timestamptz not null default now(),
  numero_recibo    text not null,
  placa            text not null references public.vehiculos(placa),
  conductor_id     uuid not null references public.perfiles(id),
  tipo_combustible text not null,
  galones          numeric(10,3) not null check (galones > 0),
  valor_galon      numeric(12,2) not null check (valor_galon > 0),
  valor_total      numeric(14,2) generated always as (round(galones * valor_galon, 0)) stored,
  kilometraje      integer,
  estacion         text,
  ciudad           text,
  observaciones    text,
  foto_path        text,                                  -- ruta en Storage (bucket recibos)
  origen           text not null default 'manual' check (origen in ('manual', 'ocr')),  -- ¿los datos los leyó la app?
  texto_ocr        text,                                  -- texto reconocido en la foto (trazabilidad)
  campos_ocr       jsonb,                                 -- valores que la app leyó antes de que el conductor los revisara
  estado           text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado')),
  motivo_rechazo   text,
  revisado_por     uuid references public.perfiles(id),
  revisado_en      timestamptz,
  creado_en        timestamptz not null default now()
);

-- (si la tabla ya existía de una versión anterior, agrega las columnas de lectura automática)
alter table public.tanqueos add column if not exists origen     text not null default 'manual';
alter table public.tanqueos add column if not exists texto_ocr  text;
alter table public.tanqueos add column if not exists campos_ocr jsonb;

create index if not exists tanqueos_fecha_idx     on public.tanqueos (fecha_tanqueo desc);
create index if not exists tanqueos_placa_idx     on public.tanqueos (placa);
create index if not exists tanqueos_conductor_idx on public.tanqueos (conductor_id);
create index if not exists tanqueos_estado_idx    on public.tanqueos (estado);
-- Evita registrar dos veces el mismo recibo para la misma placa
create unique index if not exists tanqueos_recibo_placa_uidx on public.tanqueos (placa, numero_recibo);

-- ------------------------------------------------------------
-- 5. SEGURIDAD (Row Level Security)
-- ------------------------------------------------------------
alter table public.perfiles  enable row level security;
alter table public.vehiculos enable row level security;
alter table public.recargas  enable row level security;
alter table public.tanqueos  enable row level security;

-- PERFILES: cada quien ve el suyo; el admin ve y edita todos
drop policy if exists perfiles_select on public.perfiles;
create policy perfiles_select on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.es_admin());

drop policy if exists perfiles_update_admin on public.perfiles;
create policy perfiles_update_admin on public.perfiles
  for update to authenticated
  using (public.es_admin()) with check (public.es_admin());

drop policy if exists perfiles_delete_admin on public.perfiles;
create policy perfiles_delete_admin on public.perfiles
  for delete to authenticated
  using (public.es_admin());

-- VEHÍCULOS: todos los usuarios ven los activos; solo el admin crea/edita/borra
drop policy if exists vehiculos_select on public.vehiculos;
create policy vehiculos_select on public.vehiculos
  for select to authenticated
  using (activo or public.es_admin());

drop policy if exists vehiculos_admin_all on public.vehiculos;
create policy vehiculos_admin_all on public.vehiculos
  for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- RECARGAS: exclusivas del administrador
drop policy if exists recargas_admin_all on public.recargas;
create policy recargas_admin_all on public.recargas
  for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- TANQUEOS: el conductor solo crea y ve los suyos (siempre en estado pendiente);
--           el admin ve, edita, aprueba/rechaza y borra todos
drop policy if exists tanqueos_select on public.tanqueos;
create policy tanqueos_select on public.tanqueos
  for select to authenticated
  using (conductor_id = auth.uid() or public.es_admin());

drop policy if exists tanqueos_insert on public.tanqueos;
create policy tanqueos_insert on public.tanqueos
  for insert to authenticated
  with check (
    public.es_admin()
    or (conductor_id = auth.uid() and estado = 'pendiente')
  );

drop policy if exists tanqueos_update_admin on public.tanqueos;
create policy tanqueos_update_admin on public.tanqueos
  for update to authenticated
  using (public.es_admin()) with check (public.es_admin());

drop policy if exists tanqueos_delete_admin on public.tanqueos;
create policy tanqueos_delete_admin on public.tanqueos
  for delete to authenticated
  using (public.es_admin());

-- ------------------------------------------------------------
-- 6. STORAGE: bucket privado "recibos" para las fotos
--    Cada conductor sube a su carpeta (<uid>/archivo.jpg) y solo puede ver la suya;
--    el admin ve todas.
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recibos', 'recibos', false, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists recibos_insert on storage.objects;
create policy recibos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'recibos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists recibos_select on storage.objects;
create policy recibos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'recibos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.es_admin())
  );

drop policy if exists recibos_delete on storage.objects;
create policy recibos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'recibos' and public.es_admin());

-- ------------------------------------------------------------
-- 6b. TIEMPO REAL: el panel del admin se actualiza solo cuando llega un recibo
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tanqueos'
  ) then
    alter publication supabase_realtime add table public.tanqueos;
  end if;
end $$;

-- ------------------------------------------------------------
7. (La flota se registra desde la app: pestana Vehiculos -> + Nuevo vehiculo)
-- ------------------------------------------------------------

-- -- 7b. CONDUCTORES CREADOS DESDE LA APP (ingreso con cédula + contraseña)
--     Ver detalle en supabase/actualizacion-conductores.sql (se ejecuta después de este archivo)
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- 8. DESPUÉS de crear tu usuario en Authentication → Users,
--    conviértelo en administrador ejecutando (con tu correo):
--
--    update public.perfiles set rol = 'admin', nombre = 'Administrador'
--    where email = 'CORREO_DEL_ADMINISTRADOR';
-- ------------------------------------------------------------



-- ############################################################
--  PARTE 2 de 7 - CONDUCTORES QUE INGRESAN CON CEDULA
-- ############################################################

-- ============================================================
--  ACTUALIZACIÓN: conductores creados desde la app (ingreso con cédula)
--  Ejecutar COMPLETO en: Supabase → SQL Editor → New query → Run
--  (es seguro ejecutarlo más de una vez)
-- ============================================================

-- 1. Cédula en el perfil
alter table public.perfiles add column if not exists cedula text;
create unique index if not exists perfiles_cedula_uidx on public.perfiles (cedula) where cedula is not null;

-- 2. Conductores autorizados por el administrador.
--    Solo se puede crear la cuenta de un conductor si el administrador lo registró aquí primero.
create table if not exists public.conductores_autorizados (
  cedula     text primary key,
  nombre     text not null,
  telefono   text,
  creado_por uuid references public.perfiles(id),
  creado_en  timestamptz not null default now()
);
alter table public.conductores_autorizados enable row level security;
drop policy if exists autorizados_admin_all on public.conductores_autorizados;
create policy autorizados_admin_all on public.conductores_autorizados
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- 3. Al crearse un usuario: si es una cuenta de conductor (cedula@conductores.kernelenergy.com)
--    debe estar autorizada; si no, se rechaza la creación.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cedula text;
  v_aut    public.conductores_autorizados%rowtype;
begin
  if new.email ~ '^[0-9]{5,15}@conductores\.kernelenergy\.com$' then
    v_cedula := split_part(new.email, '@', 1);
    select * into v_aut from public.conductores_autorizados where cedula = v_cedula;
    if not found then
      raise exception 'Conductor con cédula % no autorizado por el administrador', v_cedula;
    end if;
    insert into public.perfiles (id, email, nombre, telefono, cedula, rol)
    values (new.id, new.email, v_aut.nombre, v_aut.telefono, v_cedula, 'conductor')
    on conflict (id) do nothing;
  else
    insert into public.perfiles (id, email, nombre)
    values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1)))
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 4. El administrador puede asignar una nueva contraseña a un conductor desde la app
create or replace function public.admin_restablecer_clave(p_uid uuid, p_clave text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public.es_admin() then
    raise exception 'Solo el administrador puede asignar contraseñas';
  end if;
  if p_clave is null or length(p_clave) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_uid;
  if not found then
    raise exception 'Usuario no encontrado';
  end if;
end;
$$;
revoke all on function public.admin_restablecer_clave(uuid, text) from public;
grant execute on function public.admin_restablecer_clave(uuid, text) to authenticated;



-- ############################################################
--  PARTE 3 de 7 - REFUERZO DE SEGURIDAD Y AUDITORIA
-- ############################################################

-- ============================================================
--  REFUERZO DE SEGURIDAD
--  Ejecutar COMPLETO en: Supabase → SQL Editor → New query → Run
--  (después de schema.sql y actualizacion-conductores.sql; seguro de repetir)
-- ============================================================

-- ------------------------------------------------------------
-- 1. Solo usuarios ACTIVOS tienen permisos. Los administradores que activaron
--    la verificación en dos pasos (2FA) deben haberla superado (aal2) para
--    cualquier operación de administrador, incluso llamando a la API directamente.
-- ------------------------------------------------------------
create or replace function public.es_activo()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo);
$$;

create or replace function public.es_admin()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select exists (
           select 1 from public.perfiles
           where id = auth.uid() and rol = 'admin' and activo
         )
     and (
           coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
           or not exists (
             select 1 from auth.mfa_factors
             where user_id = auth.uid() and status = 'verified'
           )
         );
$$;

-- ------------------------------------------------------------
-- 2. Cuentas no autorizadas quedan INACTIVAS. Solo se activan automáticamente
--    los conductores creados por el administrador desde la app.
-- ------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cedula text;
  v_aut    public.conductores_autorizados%rowtype;
begin
  if new.email ~ '^[0-9]{5,15}@conductores\.kernelenergy\.com$' then
    v_cedula := split_part(new.email, '@', 1);
    select * into v_aut from public.conductores_autorizados where cedula = v_cedula;
    if not found then
      raise exception 'Conductor con cédula % no autorizado por el administrador', v_cedula;
    end if;
    insert into public.perfiles (id, email, nombre, telefono, cedula, rol, activo)
    values (new.id, new.email, v_aut.nombre, v_aut.telefono, v_cedula, 'conductor', true)
    on conflict (id) do nothing;
  else
    -- Usuario con correo (creado en el panel de Supabase o por registro externo):
    -- queda INACTIVO hasta que el administrador lo active o lo promueva.
    insert into public.perfiles (id, email, nombre, rol, activo)
    values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email, '@', 1)), 'conductor', false)
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------------
-- 3. Políticas: todo acceso de conductor exige usuario activo
-- ------------------------------------------------------------
drop policy if exists vehiculos_select on public.vehiculos;
create policy vehiculos_select on public.vehiculos
  for select to authenticated
  using ((activo and public.es_activo()) or public.es_admin());

drop policy if exists tanqueos_select on public.tanqueos;
create policy tanqueos_select on public.tanqueos
  for select to authenticated
  using ((conductor_id = auth.uid() and public.es_activo()) or public.es_admin());

drop policy if exists tanqueos_insert on public.tanqueos;
create policy tanqueos_insert on public.tanqueos
  for insert to authenticated
  with check (
    public.es_admin()
    or (conductor_id = auth.uid() and estado = 'pendiente' and public.es_activo())
  );

drop policy if exists recibos_insert on storage.objects;
create policy recibos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'recibos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.es_activo()
  );

drop policy if exists recibos_select on storage.objects;
create policy recibos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'recibos'
    and (((storage.foldername(name))[1] = auth.uid()::text and public.es_activo()) or public.es_admin())
  );

-- ------------------------------------------------------------
-- 4. AUDITORÍA inalterable: quién hizo qué y cuándo.
--    Nadie (ni el administrador) puede modificar o borrar el historial desde la app.
-- ------------------------------------------------------------
create table if not exists public.auditoria (
  id         bigserial primary key,
  fecha      timestamptz not null default now(),
  usuario_id uuid,
  usuario    text,
  tabla      text not null,
  operacion  text not null,      -- INSERT / UPDATE / DELETE
  registro   text,               -- id o placa del registro afectado
  antes      jsonb,
  despues    jsonb
);
create index if not exists auditoria_fecha_idx on public.auditoria (fecha desc);
alter table public.auditoria enable row level security;
drop policy if exists auditoria_select_admin on public.auditoria;
create policy auditoria_select_admin on public.auditoria
  for select to authenticated using (public.es_admin());
-- (sin políticas de insert/update/delete: solo el trigger, que corre con privilegios, escribe)

create or replace function public.registrar_auditoria()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_registro text;
  v_usuario  text;
begin
  select coalesce(nombre, email) into v_usuario from public.perfiles where id = auth.uid();
  if tg_op = 'DELETE' then
    v_registro := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'placa', to_jsonb(old) ->> 'cedula');
    insert into public.auditoria (usuario_id, usuario, tabla, operacion, registro, antes)
    values (auth.uid(), v_usuario, tg_table_name, tg_op, v_registro, to_jsonb(old));
    return old;
  elsif tg_op = 'UPDATE' then
    v_registro := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'placa', to_jsonb(new) ->> 'cedula');
    insert into public.auditoria (usuario_id, usuario, tabla, operacion, registro, antes, despues)
    values (auth.uid(), v_usuario, tg_table_name, tg_op, v_registro, to_jsonb(old), to_jsonb(new));
    return new;
  else
    v_registro := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'placa', to_jsonb(new) ->> 'cedula');
    insert into public.auditoria (usuario_id, usuario, tabla, operacion, registro, despues)
    values (auth.uid(), v_usuario, tg_table_name, tg_op, v_registro, to_jsonb(new));
    return new;
  end if;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['tanqueos', 'recargas', 'vehiculos', 'perfiles', 'conductores_autorizados'] loop
    execute format('drop trigger if exists auditoria_%s on public.%I', t, t);
    execute format('create trigger auditoria_%s after insert or update or delete on public.%I for each row execute procedure public.registrar_auditoria()', t, t);
  end loop;
end $$;



-- ############################################################
--  PARTE 4 de 7 - SEGUROS (SOAT Y TODO RIESGO)
-- ############################################################

-- ============================================================
--  SEGUROS DE LOS VEHÍCULOS: SOAT y Todo Riesgo
--  Ejecutar COMPLETO en: Supabase → SQL Editor → New query → Run
--  (después de schema.sql y seguridad.sql; seguro de repetir)
-- ============================================================

-- ------------------------------------------------------------
-- 1. Tabla: un registro por vehículo y tipo de seguro
-- ------------------------------------------------------------
create table if not exists public.seguros (
  id             uuid primary key default gen_random_uuid(),
  placa          text not null references public.vehiculos(placa) on delete cascade,
  tipo           text not null check (tipo in ('soat', 'todo_riesgo')),
  aseguradora    text,
  numero_poliza  text,
  fecha_inicio   date,
  fecha_fin      date not null,                -- vencimiento: la app avisa 30 días antes
  valor          numeric(14,2),                -- prima pagada (COP), opcional
  archivo_path   text,                         -- ruta en Storage (bucket seguros): foto o PDF
  archivo_tipo   text,                         -- image/jpeg · application/pdf
  observaciones  text,
  creado_por     uuid references public.perfiles(id),
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (placa, tipo)
);
create index if not exists seguros_fecha_fin_idx on public.seguros (fecha_fin);

-- mantiene actualizado_en
create or replace function public.seguros_touch()
returns trigger language plpgsql as $$
begin new.actualizado_en := now(); return new; end; $$;
drop trigger if exists seguros_touch on public.seguros;
create trigger seguros_touch before update on public.seguros
  for each row execute procedure public.seguros_touch();

-- ------------------------------------------------------------
-- 2. Seguridad: exclusivo del administrador (con 2FA si la activó)
-- ------------------------------------------------------------
alter table public.seguros enable row level security;
drop policy if exists seguros_admin_all on public.seguros;
create policy seguros_admin_all on public.seguros
  for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- ------------------------------------------------------------
-- 3. Storage: bucket privado "seguros" (fotos o PDF), solo administrador
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('seguros', 'seguros', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists seguros_storage_admin on storage.objects;
create policy seguros_storage_admin on storage.objects
  for all to authenticated
  using (bucket_id = 'seguros' and public.es_admin())
  with check (bucket_id = 'seguros' and public.es_admin());

-- ------------------------------------------------------------
-- 4. Auditoría inalterable también para los seguros
-- ------------------------------------------------------------
drop trigger if exists auditoria_seguros on public.seguros;
create trigger auditoria_seguros after insert or update or delete on public.seguros
  for each row execute procedure public.registrar_auditoria();

-- ------------------------------------------------------------
-- 5. Tiempo real: el panel se actualiza al cambiar un seguro
-- ------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'seguros'
  ) then
    alter publication supabase_realtime add table public.seguros;
  end if;
end $$;



-- ############################################################
--  PARTE 5 de 7 - ROL AUDITOR Y CONTROL DE CONSUMOS
-- ############################################################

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


-- ------------------------------------------------------------
-- 4. Para convertir un usuario existente en auditor (ejemplo):
--    update public.perfiles set rol = 'auditor', activo = true
--    where email = 'contador@empresa.com';
-- ------------------------------------------------------------



-- ############################################################
--  PARTE 6 de 7 - CASOS DE RIESGO POR PERDIDA DE COMBUSTIBLE
-- ############################################################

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



-- ############################################################
--  PARTE 7 de 7 - CIERRE MENSUAL CONTABLE
-- ############################################################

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

