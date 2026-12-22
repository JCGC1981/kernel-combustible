# Guía de instalación para un cliente nuevo

Tiempo estimado: **25 minutos**. No se necesita saber programar.
Al terminar, el cliente tiene su propia app, con su logo y sus colores, en su propia cuenta.

> **Principio del modelo de licencia:** la cuenta de Supabase y el repositorio se crean **a nombre
> del cliente**. Él es el dueño de sus datos; tú entras como colaborador para instalar y dar soporte.
> Esto protege al cliente, te protege a ti legalmente (no quedas como responsable del tratamiento
> de datos ajenos) y es un argumento de venta: *"los datos son suyos, no míos"*.

---

## Antes de empezar: pídele al cliente

| Dato | Para qué |
|---|---|
| Razón social y NIT | Encabezado de la app y de los reportes |
| Logo en PNG con fondo transparente | Pantalla de ingreso y barra superior |
| Colores de la marca (código hexadecimal, ej. `#0f766e`) | Botones y gráficas |
| Un correo de la empresa | Dueño de la cuenta de Supabase y de GitHub |
| Lista de vehículos: placa, tipo, marca/modelo, año, color, **capacidad del tanque en galones** | Registro de la flota y alertas de consumo |
| Lista de conductores: nombre completo y cédula | Usuarios de la app |
| Quién será el administrador y quién el auditor/contador | Roles |

---

## Paso 1 · Crear la cuenta de Supabase (base de datos)

1. Entra a <https://supabase.com> → **Start your project** → crea la cuenta **con el correo del cliente**
   (que él escriba la contraseña; tú no la necesitas).
2. **New project**:
   - **Name:** `combustible-<nombre del cliente>`
   - **Database Password:** que la genere y la guarde el cliente
   - **Region:** `South America (São Paulo)`
   - **Create new project** → espera 1-2 minutos.
3. Pídele que te agregue como colaborador para el soporte:
   **Organization settings → Team → Invite member** (rol *Developer*).

## Paso 2 · Crear la base de datos (un solo pegado)

1. Menú izquierdo → **SQL Editor** → **New query**.
2. Abre `supabase/instalacion-completa.sql`, copia **todo** (`Ctrl+A`, `Ctrl+C`) y pégalo ahí.
   Si el cliente **no** está en la zona horaria de Colombia, cambia antes `America/Bogota`
   por la suya en la parte 7 (cierre mensual), y ponla también en `js/cliente.js → ZONA_HORARIA`.
3. **Run**. Debe terminar en **Success. No rows returned**.

Esto crea tablas, seguridad, almacén de fotos, auditoría, seguros y el control de consumos.

## Paso 3 · Ajustes de autenticación

1. **Authentication → Sign In / Providers**:
   - **Allow new users to sign up**: encendido (el administrador necesita poder crear usuarios).
   - **Confirm email**: apagado (los conductores no tienen correo real).
2. **Authentication → Sign In / Providers → Email**: *Minimum password length* = **8** → Save.
3. **Authentication → Multi-Factor**: verifica que **TOTP (App Authenticator)** esté habilitado.

*(Los "Rate limits" se dejan como vienen: son la protección contra intentos masivos.)*

## Paso 4 · Crear el usuario administrador

1. **Authentication → Users → Add user → Create new user**: correo del administrador +
   contraseña, con **Auto Confirm User** marcado.
2. **SQL Editor → New query**, cambiando el correo:

```sql
update public.perfiles
   set rol = 'admin', activo = true, nombre = 'Nombre del administrador'
 where email = 'administrador@empresa.com';
```

## Paso 5 · Preparar los archivos de la app

1. Copia toda la carpeta del proyecto a una carpeta nueva: `combustible-<cliente>`.
   **Borra de esa copia la carpeta `comercial/`**: contiene tu lista de precios y tu estrategia de
   venta, y el repositorio del cliente es público.
2. Pon el logo del cliente en `assets/`:
   - `assets/logo-cliente.png` — logo completo (se ve en la pantalla de ingreso)
   - `assets/isotipo-cliente.png` — solo el símbolo (barra superior); si no tiene, repite el logo
   - `assets/icon-192.png` y `assets/icon-512.png` — ícono de la app en el celular (cuadrado, fondo blanco)
3. Abre **`js/cliente.js`** y completa:
   - `SUPABASE_URL` y `SUPABASE_ANON_KEY` → Supabase → **Project Settings → API**
     (la clave **anon public**; **nunca** la `service_role`)
   - `EMPRESA`: nombre, nombre corto, NIT, rutas de los logos y colores
   - `DOMINIO_CONDUCTORES`: por ejemplo `conductores.nombrecliente.com` (puede no existir, no se envían correos)
   - `URL_APP`: se completa en el paso 6
   - `PROVEEDOR`: tus datos de soporte

**No hay que tocar ningún otro archivo.**

## Paso 6 · Publicar la app (GitHub Pages, gratis)

1. <https://github.com> → crear cuenta **con el correo del cliente** si no tiene.
2. **New repository**: nombre `combustible`, **Public**, → **Create repository**.
3. **uploading an existing file** → arrastra **todo el contenido** de la carpeta del cliente →
   **Commit changes**.
4. **Settings → Pages → Source: Deploy from a branch** → Branch `main` / `/ (root)` → **Save**.
5. En 1-2 minutos aparece la dirección: `https://<usuario>.github.io/combustible/`
6. Vuelve a `js/cliente.js`, pon esa dirección en `URL_APP` y vuelve a subir el archivo.
7. En Supabase → **Authentication → URL Configuration**:
   - *Site URL*: la dirección de la app
   - *Redirect URLs*: la misma dirección terminada en `**`

## Paso 7 · Cargar la flota y los usuarios (desde la app)

Entra como administrador a la dirección publicada:

1. **Vehículos → + Nuevo vehículo**: placa, tipo, marca/modelo, año, color,
   **capacidad del tanque** y **rendimiento esperado en km/galón**.
   *Estos dos datos activan las alertas y hacen que el balance de riesgo sea concluyente.*
   El rendimiento esperado debe salir de la ficha técnica o de una medición controlada; si se deja
   vacío, el balance solo detectará deterioro frente al propio histórico.
2. **Conductores → Agregar conductor**: nombre, cédula, teléfono, contraseña inicial y vehículo.
   Usa **📲 Copiar mensaje para enviarle** y pégalo en WhatsApp.
3. **Conductores → Agregar usuario del panel**: el contador o revisor como **Auditor (solo consulta)**.
4. **Recargas**: registra el saldo inicial del fondo de combustible, si aplica.
5. Botón **🛡️** → activa la **verificación en dos pasos** del administrador.

## Paso 8 · Entrega

- Envía al cliente el **Manual del administrador** (`MANUAL-ADMINISTRADOR.md`).
- Imprime la **Hoja del conductor** (`HOJA-CONDUCTOR.md`) y entrégala a cada conductor.
- Explica el aviso de tratamiento de datos (pie de la pantalla de ingreso) y pídele que lo revise
  con su área administrativa.
- Deja por escrito qué incluye el soporte y qué no.

---

## Lista de verificación final

- [ ] La app abre y muestra el logo y los colores del cliente
- [ ] El administrador entra y ve el panel completo
- [ ] El auditor entra y **no** puede modificar nada
- [ ] Un conductor entra con su cédula y solo ve "Registrar tanqueo"
- [ ] Un tanqueo de prueba llega al panel con su foto
- [ ] El Excel se descarga con todas las hojas
- [ ] La verificación en dos pasos del administrador está activa
- [ ] El cliente es el dueño de la cuenta de Supabase y de GitHub

---

## Actualizar un cliente ya instalado

Cuando haya una mejora:

1. Copia los archivos nuevos sobre la carpeta del cliente **sin tocar `js/cliente.js`**
   (ese archivo es el único propio de cada cliente).
2. Sube los archivos cambiados al repositorio del cliente (**Add file → Upload files**).
3. Si la mejora trae cambios de base de datos, ejecuta el `.sql` indicado en Supabase.
4. Pide al cliente que abra la app y presione `Ctrl + F5` (en el celular: cerrar y abrir la app).

> El número de versión en `sw.js` (`const CACHE = "ke-combustible-vN"`) debe subir en cada
> actualización: es lo que hace que los celulares tomen la versión nueva.
