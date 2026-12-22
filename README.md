# ⛽ Kernel Energy · Control de Combustible

Aplicación web instalable (PWA) para controlar el consumo de combustible de una flota.
Funciona sobre infraestructura **gratuita** (GitHub Pages + Supabase).

## 📦 Versión producto (para instalar en empresas clientes)

Esta aplicación está preparada para venderse e instalarse en otras empresas **sin tocar el código**:
toda la personalización (nombre, NIT, logo, colores, flota, combustibles, alertas, datos del
proveedor) está en un solo archivo, [`js/cliente.js`](js/cliente.js).

| Documento | Para qué |
|---|---|
| [GUIA-INSTALACION.md](GUIA-INSTALACION.md) | Instalar la app en un cliente nuevo (25 min, paso a paso) |
| [MANUAL-ADMINISTRADOR.md](MANUAL-ADMINISTRADOR.md) | Entregar al cliente |
| [HOJA-CONDUCTOR.md](HOJA-CONDUCTOR.md) | Imprimir y entregar a cada conductor |
| [supabase/instalacion-completa.sql](supabase/instalacion-completa.sql) | Deja la base de datos lista con un solo pegado |
| [comercial/PROPUESTA-COMERCIAL.md](comercial/PROPUESTA-COMERCIAL.md) | Propuesta para enviar al prospecto |
| [comercial/CONTRATO-LICENCIA.md](comercial/CONTRATO-LICENCIA.md) | Contrato de licencia, soporte y tratamiento de datos |
| [comercial/PRECIOS-Y-ESTRATEGIA.md](comercial/PRECIOS-Y-ESTRATEGIA.md) | Interno: precios, objeciones y proceso de venta |

> La carpeta `comercial/` es de uso interno del proveedor. **No la subas al repositorio público de
> un cliente**: contiene tu lista de precios.

**Modelo de licencia:** cada cliente tiene su propia cuenta de Supabase y su propio sitio, creados
**a nombre del cliente**. Él es el dueño de sus datos; el proveedor entra como colaborador para dar
soporte. Esto separa la información entre empresas, mantiene el costo de infraestructura en cero y
evita que el proveedor quede como responsable del tratamiento de datos ajenos.

| Rol | Qué puede hacer |
|---|---|
| **Auditor** | Ve y exporta **toda** la información (tanqueos, fotos, recargas, auditoría) pero **no puede modificar nada**. Pensado para el contador o el revisor fiscal. |
| **Administrador** | Panel completo: saldo, recargas en COP, todos los tanqueos con foto del recibo, aprobar/rechazar, gráficas, exportar a Excel (CSV), gestionar vehículos y conductores. También puede registrar sus propios tanqueos con foto (botón **📷 Registrar tanqueo**); quedan aprobados de inmediato. |
| **Conductor** | Únicamente: tomar la foto del recibo desde la app; **la app lee automáticamente los datos del recibo** (fecha, N° recibo, galones, $/galón, total, combustible, estación, placa, kilometraje), el conductor los verifica y envía. Ve el estado de sus propios envíos. No ve nada más. |

## 🚨 Control de consumos anómalos

La app revisa sola cada tanqueo ([`js/alertas.js`](js/alertas.js)) y marca los que se salen del
patrón. Es la función que convierte el registro en un control real:

| Alerta | Se dispara cuando |
|---|---|
| ⛔ Supera el tanque | Se cargaron más galones de los que cabe en el vehículo |
| ⛔ Kilometraje inconsistente | El kilometraje es menor que el del tanqueo anterior |
| ⛔ Recibo repetido | El mismo número de recibo aparece en dos tanqueos |
| ⛔ El total no cuadra | El valor registrado no corresponde a galones × precio |
| ⚠️ Rendimiento bajo | El vehículo rindió muy por debajo de su promedio de km/galón |
| ⚠️ Tanqueos muy seguidos | Dos tanqueos del mismo vehículo con pocas horas de diferencia |
| ⚠️ Fuera de jornada | Tanqueo en día no laboral o fuera del horario habitual |
| ℹ️ Precio fuera de rango | El precio por galón se aleja del habitual del período |
| ℹ️ Conductor no asignado | Lo tanqueó alguien distinto al conductor del vehículo |
| ℹ️ Estación inusual | Única vez que ese vehículo tanqueó en esa estación |

Los umbrales se ajustan por cliente en `js/cliente.js → ALERTAS`. El Resumen muestra el rendimiento
real (km/galón) y el costo por kilómetro de cada vehículo, y el Excel incluye las columnas de alertas.

### Urea (AdBlue) y otros insumos que no son combustible

Los motores diésel modernos requieren urea, que se carga en la misma estación y se paga con la misma
tarjeta, pero **no mueve el vehículo**. Si se registra como diésel, infla los galones del vehículo,
hunde su rendimiento aparente y dispara alertas de precio que no corresponden a ningún problema.

La app trae el tipo **Urea (AdBlue)** y la lista `js/cliente.js → TIPOS_NO_COMBUSTIBLE`, que define
cuáles de los tipos no son combustible. Para esos registros:

| | |
|---|---|
| Su costo | **Sí** cuenta como gasto del vehículo y entra en el cuadre de saldos |
| Sus galones | **No** entran en el rendimiento (km/galón) ni en el balance de combustible |
| Alerta "supera el tanque" | No se aplica: van a un depósito aparte, mucho más pequeño |
| Alerta "tanqueos muy seguidos" | No se aplica: cargar urea no es tanquear |
| Kilometraje, aritmética, recibo repetido | **Sí** se revisan, como en cualquier otro registro |
| Costo por galón promedio | Se calcula solo con el combustible, para que sea un precio real |

El lector de recibos reconoce `UREA`, `ADBLUE`, `AUS 32` y `ARLA 32`, y los evalúa **antes** que el
diésel, porque esos recibos suelen traer impresa también la palabra "diesel".

Si un cliente no usa urea, basta con dejar `TIPOS_NO_COMBUSTIBLE: []`.

## 🎯 Control de riesgo por pérdida ([`js/riesgo.js`](js/riesgo.js))

Pestaña **Riesgo**: convierte las alertas en cifras y en seguimiento.

**Balance de combustible por vehículo.** Compara los galones comprados con los que el recorrido
justifica (`km ÷ rendimiento base`) y valoriza la diferencia en pesos. Entrega la **pérdida
estimada** del período.

> **Límite del método, declarado en la propia pantalla:** el balance solo es concluyente cuando el
> vehículo tiene registrado su **rendimiento esperado** (ficha técnica o medición controlada). Si no
> lo tiene, se compara contra su propio histórico: eso detecta *deterioro*, no el nivel absoluto de
> pérdida. La app marca con `✓` los vehículos concluyentes y con `~` los indicativos.

**Índice de riesgo 0-100** por vehículo y por conductor, que pondera densidad y gravedad de alertas
(40), exceso del balance (35) y caída de rendimiento (25).

**Casos de investigación** ([`supabase/riesgo.sql`](supabase/riesgo.sql)): cada hallazgo puede
abrirse como caso con responsable, valor estimado, conclusión, acción tomada y valor recuperado.
Estados: abierto → en revisión → justificado / pérdida confirmada / descartado. Todo queda en la
auditoría inalterable. **Informe de riesgo en Excel** con 5 hojas, incluida la nota metodológica.

## 🔒 Cierre mensual ([`supabase/cierres.sql`](supabase/cierres.sql))

Pestaña **Cierre mensual**: congela el período para efectos contables.

- Al cerrar un mes, sus tanqueos y recargas quedan **bloqueados por la base de datos** (trigger):
  no se pueden crear, modificar ni eliminar, ni siquiera llamando directamente a la API.
- El cierre se firma con usuario, fecha y hora, y guarda una **huella SHA-256** de todos los
  movimientos. La app la recalcula cada vez y marca **✓ íntegro** o **⚠ alterado**, de modo que una
  manipulación posterior de la base queda en evidencia.
- El **saldo final** de un mes es el **saldo inicial** del siguiente.
- No deja cerrar un mes en curso, con tanqueos sin revisar o con el mes anterior abierto.
- **Acta en Excel** con el cuadre, indicadores (costo por galón y por kilómetro), pérdida estimada,
  huella, detalle por vehículo y los tanqueos del mes.
- **Reapertura** posible solo por el administrador y exigiendo motivo, que queda en la auditoría.

> ⚠️ `cierres.sql` usa la zona horaria `America/Bogota`. Si el cliente está en otro huso, cámbiala
> para que coincida con `js/cliente.js → ZONA_HORARIA`.

## 🛡️ Seguridad

Ejecuta una vez [`supabase/seguridad.sql`](supabase/seguridad.sql) (SQL Editor → Run). Con eso:

| Capa | Qué protege |
|---|---|
| **Reglas en la base de datos (RLS)** | Un conductor solo puede crear sus propios tanqueos (siempre "pendientes") y ver los suyos; no puede editar, borrar, aprobar, ver recargas, vehículos de otros ni cambiar su rol. Aunque manipule la app o llame a la API directamente, el servidor lo rechaza. |
| **Cuentas no autorizadas** | Solo el administrador crea conductores (por cédula). Cualquier otra cuenta que aparezca queda **inactiva y sin permisos** hasta que el administrador la active. Un usuario inactivo pierde el acceso al instante. |
| **Verificación en dos pasos (2FA)** | Botón 🛡️ en el panel → *Activar*: escanea el QR con Google/Microsoft Authenticator. Desde entonces se pide el código de 6 dígitos al ingresar y la base de datos **exige** ese segundo paso para toda operación de administrador. |
| **Auditoría inalterable** | Pestaña **Auditoría**: cada creación, modificación o eliminación en tanqueos, recargas, vehículos y usuarios queda registrada con quién y cuándo (valores antes/después). Nadie puede editarla ni borrarla desde la app. También se incluye en el Excel completo. |
| **Fotos privadas** | Almacén privado; cada conductor solo sube a su carpeta y no puede sobrescribir ni borrar; los enlaces a las fotos caducan en 1 hora. |
| **Blindaje del navegador (CSP)** | Las páginas solo ejecutan código propio y de las librerías conocidas (Supabase, Chart.js, SheetJS, Tesseract). Bloquea inyección de scripts. Sin referrer hacia terceros. |
| **Contraseñas** | Mínimo 8 caracteres. Huella/Face ID opcional por dispositivo. El administrador puede asignar una nueva contraseña a un conductor; los conductores pueden cambiar la suya. |
| **Transporte** | Todo va cifrado por HTTPS (GitHub Pages y Supabase). |

Recomendaciones adicionales en Supabase: **Authentication → Providers → Email → Minimum password length: 8**;
y en **Authentication → Rate limits** deja los valores por defecto (protegen contra intentos masivos).

## 🛡️ SOAT y seguro todo riesgo (alerta 30 días antes)

Activación (una sola vez): ejecuta [`supabase/seguros.sql`](supabase/seguros.sql) en **Supabase → SQL Editor → Run**
(crea la tabla `seguros`, el almacén privado de archivos, la auditoría y el tiempo real).

- Pestaña **Seguros**: cada vehículo con su SOAT y su todo riesgo; toca una fila para registrar
  aseguradora, N° de póliza, fecha de inicio/vencimiento, valor pagado y **adjuntar la foto o el PDF**
  de la póliza (privado, enlaces que caducan en 1 hora). También desde **Vehículos** (columna *Seguros*).
- **Resumen**: aparece un aviso amarillo con los seguros que vencen en **30 días o menos** y rojo con los
  **vencidos**, más el indicador *Seguros por vencer*. La pestaña Seguros muestra el contador en rojo.
- Al renovar, actualiza la fecha de vencimiento y adjunta la nueva póliza; el aviso desaparece.
- El Excel completo incluye la hoja **Seguros** con días restantes y estado. Todo cambio queda en la **Auditoría**.

## 📊 Exportar a Excel en tiempo real

El panel siempre muestra los datos vivos (se actualiza solo cuando llega un recibo). Desde ahí:
- **Resumen → 📊 Exportar todo a Excel**: genera al instante un archivo `.xlsx` con 5 hojas:
  *Resumen* (saldo, recargas, gasto, pendientes, consumo por vehículo, gasto mensual), *Tanqueos*
  (todos los registros, con fila TOTAL con fórmulas y filtros automáticos), *Recargas*, *Vehículos*
  y *Conductores*. Fechas y valores en pesos con formato real de Excel.
- **Tanqueos → 📊 Excel (según filtros)**: solo los tanqueos que cumplen los filtros aplicados
  (placa, conductor, estado, fechas, texto). También está el botón **CSV**.

## 🔒 Ingreso con huella digital / Face ID

La primera vez se entra con correo y contraseña; la app pregunta *"¿Usar tu huella para entrar?"*.
Si se acepta, cada vez que se abra la app en ese dispositivo pedirá la huella (o el rostro) del
propio celular en lugar de la contraseña. Siempre está la opción **Ingresar con contraseña**, y el
botón **🔒 Huella** dentro de la app permite activarla o desactivarla. Se usa la tecnología
WebAuthn del dispositivo (la misma de las apps bancarias); la huella nunca sale del celular.

## 📁 Subir una foto recibida (solo administrador)

En **📷 Registrar tanqueo**, el administrador tiene además el botón **Subir foto recibida** para
cargar una imagen de la galería, de WhatsApp o un archivo, y el campo **Conductor que realizó el
tanqueo** para registrarlo a nombre de quien corresponda. Al elegir la placa se propone
automáticamente el conductor asignado a ese vehículo. La lectura automática funciona igual.

## 🔎 Lectura automática del recibo (OCR)

Al tomar la foto, la app reconoce el texto **en el mismo celular** (Tesseract.js, gratuito, sin
servidores ni claves) y rellena el formulario. Los campos leídos se resaltan en amarillo para que
el conductor los revise; los que no se detectaron se indican para completarlos a mano.
El texto reconocido y los valores leídos quedan guardados con el registro (el administrador los
ve en el detalle del tanqueo, marcado con 🔎).

Consejos para que la lectura sea buena:
- Recibo **plano**, con buena luz y sin sombras; encuadrar solo el recibo.
- Tomar la foto apenas se imprime (los recibos térmicos se borran con el tiempo).
- La primera lectura descarga el modelo de idioma (~5 MB, una sola vez); las siguientes son más rápidas (5-15 s).

Si se requiere una precisión aún mayor (recibos muy dañados o formatos poco comunes), la
arquitectura permite conectar más adelante un lector con inteligencia artificial en la nube
(por ejemplo, la API de Claude con visión) mediante una Supabase Edge Function; tendría un
costo aproximado de $10-15 COP por foto.

## ¿Cómo funciona? (arquitectura, todo gratis)

```
 Celular del conductor              Computador / celular del admin
 ┌────────────────────┐             ┌──────────────────────────┐
 │  conductor.html    │             │  admin.html (dashboard)  │
 │  📷 foto + datos   │             │  KPIs · tablas · fotos   │
 └─────────┬──────────┘             └────────────┬─────────────┘
           │        Sitio publicado en GitHub Pages (HTTPS)     │
           └───────────────────┬────────────────────────────────┘
                               ▼
                 ┌───────────────────────────┐
                 │  Supabase (plan Free)     │
                 │  • Auth: usuarios/claves  │
                 │  • PostgreSQL: datos      │
                 │  • Storage: fotos recibos │
                 │  • RLS: el conductor solo │
                 │    ve/crea lo suyo        │
                 └───────────────────────────┘
```

- **GitHub Pages** aloja la app (archivos estáticos, gratis, con HTTPS → la cámara funciona).
- **Supabase Free** aporta login, base de datos y almacenamiento de fotos (500 MB de datos, 1 GB de
  fotos ≈ 5.000 recibos comprimidos, sin tarjeta de crédito).
- La seguridad se aplica **en el servidor** (Row Level Security): aunque un conductor abriera
  `admin.html`, la base de datos le niega todo lo que no sea suyo.

---

## Puesta en marcha (≈ 20 minutos)

### Paso 1 · Crear el proyecto en Supabase

1. Entra a <https://supabase.com> → **Start your project** → crea la cuenta (gratis).
2. **New project**: nombre `kernel-combustible`, región *South America (São Paulo)*, define una
   contraseña de base de datos (guárdala) → **Create new project**. Espera 1-2 minutos.
3. Menú lateral **SQL Editor** → **New query** → pega **todo** el contenido de
   [`supabase/schema.sql`](supabase/schema.sql) → **Run**. Debe terminar en *Success*.
   Esto crea las tablas, las reglas de seguridad, el bucket de fotos y **registra los 5 vehículos**.
4. Menú **Project Settings → API** y copia:
   - **Project URL** (ej. `https://abcd1234.supabase.co`)
   - **anon public** key (una clave larga que empieza por `eyJ...`)

### Paso 2 · Crear tu usuario administrador

1. Menú **Authentication → Users → Add user → Create new user**.
2. Escribe tu correo y una contraseña, activa **Auto Confirm User** → **Create user**.
3. Vuelve a **SQL Editor** y ejecuta (con tu correo):
   ```sql
   update public.perfiles set rol = 'admin', nombre = 'Nombre del administrador'
   where email = 'tu-correo@kernelenergy.com';
   ```

### Paso 3 · Configurar la app

Abre [`js/config.js`](js/config.js) y reemplaza las dos primeras líneas con tus valores:

```js
SUPABASE_URL: "https://abcd1234.supabase.co",
SUPABASE_ANON_KEY: "eyJhbGciOi...",
```

> La clave *anon* es pública por diseño (va en el navegador). La protección real está en las
> reglas RLS del paso 1. **Nunca** pongas la clave `service_role` en la app.

### Paso 4 · Publicar en GitHub Pages

1. Entra a <https://github.com> (crea cuenta si no tienes) → **New repository**:
   nombre `kernel-combustible`, **Public** (Pages gratuito requiere repositorio público;
   el código no contiene datos sensibles) → **Create repository**.
2. Sube **todos** los archivos de esta carpeta (botón *uploading an existing file*, o arrastra
   la carpeta completa; también sirve `git push` si usas Git).
3. En el repositorio: **Settings → Pages → Build and deployment → Source: Deploy from a branch**
   → Branch `main` / carpeta `/ (root)` → **Save**.
4. En 1-2 minutos la app queda en:
   `https://TU-USUARIO.github.io/kernel-combustible/`

### Paso 5 · Autorizar la URL en Supabase (para "olvidé mi contraseña" e invitaciones)

**Authentication → URL Configuration**:
- *Site URL*: `https://TU-USUARIO.github.io/kernel-combustible/`
- *Redirect URLs*: agrega `https://TU-USUARIO.github.io/kernel-combustible/**`

### Paso 6 · Crear los conductores desde la app (ingresan con cédula)

Preparación (una sola vez):
1. **SQL Editor → New query** → pega y ejecuta [`supabase/actualizacion-conductores.sql`](supabase/actualizacion-conductores.sql).
2. **Authentication → Providers → Email** → desactiva **Confirm email** → Save.
   (Los conductores no tienen correo real; la app les crea una cuenta técnica `cedula@conductores.kernelenergy.com`.
   Una regla en la base de datos rechaza cualquier cuenta que el administrador no haya autorizado desde el panel.)

Luego, en la app como administrador → pestaña **Conductores → Agregar conductor**: nombre, cédula,
teléfono, contraseña inicial y vehículo asignado → **Crear conductor**. Aparece el botón
**📲 Copiar mensaje para enviarle** con el enlace, la cédula, la contraseña y las instrucciones
de instalación (para WhatsApp). El botón **📲 Compartir app** arma el mensaje genérico.

Conductores iniciales:

| Conductor | Cédula | Vehículo |
|---|---|---|
| Jorge Alberto Prieto Castro | 14135620 | LPN205 |
| Johana Karina Paniza Erazo | 1116780506 | LZQ931 |
| Castor Paul Gonzalez Hernandez | 17595357 | (asignar) |

El conductor entra con **cédula + contraseña**, puede cambiarla con el botón 🔑 dentro de la app y
activar la huella. Si la olvida, el administrador le asigna una nueva: **Conductores → clic en el
conductor → 🔑 Nueva contraseña**. Para desactivar a un conductor: mismo cuadro → Estado → Inactivo.

### Paso 7 · Instalar en el celular como app

- **Android (Chrome)**: abre la URL → menú ⋮ → **Instalar aplicación** / *Agregar a pantalla de inicio*.
- **iPhone (Safari)**: abre la URL → botón Compartir → **Añadir a pantalla de inicio**.

Al abrirla, el conductor solo ve la pantalla de registro con el botón **Tomar foto del recibo**.

---

## Uso diario

**Conductor**: abre la app → toma la foto → la app lee el recibo y llena placa, fecha, N° recibo,
tipo de combustible, galones, valor por galón (el total se calcula solo), kilometraje y estación →
el conductor verifica/corrige → **Enviar al administrador**.

**Administrador** (`admin.html`):
- **Resumen**: saldo disponible (recargas − tanqueos), gasto del mes, galones, pendientes, gráficas
  por mes y por vehículo, $/galón promedio y km recorridos por placa.
- **Tanqueos**: llega cada envío en tiempo real. Clic en una fila → ves la **foto del recibo**,
  puedes corregir datos, **Aprobar** o **Rechazar** (con motivo que el conductor verá).
  Filtros por placa, conductor, estado, fechas y texto. **Exportar CSV** abre en Excel.
- **Recargas**: registra el dinero (COP) que cargas al fondo de combustible: fecha, valor,
  medio, referencia.
- **Vehículos** y **Conductores**: administración de la flota y de quién conduce qué.

## Trazabilidad que queda registrada por cada tanqueo

Fecha y hora del tanqueo · número de recibo (único por placa) · placa · conductor · tipo de
combustible · galones · valor por galón · valor total · kilometraje · estación · ciudad ·
observaciones · **foto del recibo** · estado (pendiente/aprobado/rechazado) · motivo de rechazo ·
quién revisó y cuándo · fecha/hora en que fue enviado desde la app.

## Estructura del proyecto

```
kernel-combustible/
├── index.html            Inicio de sesión (redirige según rol)
├── admin.html            Panel del administrador
├── conductor.html        App del conductor (cámara + formulario)
├── css/styles.css
├── js/config.js          ← Tus credenciales de Supabase
├── js/common.js          Utilidades, sesión, compresión de fotos
├── js/ocr.js             Lectura automática del recibo (OCR + intérprete de recibos colombianos)
├── js/admin.js
├── js/conductor.js
├── sw.js                 Service worker (PWA)
├── manifest.webmanifest
├── assets/icon-*.png
├── supabase/schema.sql   Base de datos + seguridad + flota inicial
└── supabase/seguros.sql  Módulo SOAT / todo riesgo (tabla, archivos, auditoría)
```

## Preguntas frecuentes

- **¿Tiene algún costo?** No. GitHub Pages y Supabase Free bastan de sobra para una flota de
  5 vehículos durante años. Supabase pausa proyectos gratuitos tras **7 días sin uso**; basta con
  entrar al panel de Supabase y presionar *Restore*. Con uso semanal normal no ocurre.
- **¿Y si un conductor abre `admin.html`?** Lo redirige a su pantalla; además la base de datos
  le niega el acceso a datos ajenos aunque manipule la página.
- **¿Puedo cambiar los tipos de combustible o medios de recarga?** Sí, en `js/config.js`.
- **¿Copia de seguridad?** Exporta CSV desde Tanqueos, o en Supabase: *Database → Backups*.
