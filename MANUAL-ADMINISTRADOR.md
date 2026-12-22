# Manual del administrador
### Control de consumo de combustible

---

## 1. Entrar a la aplicación

Abre la dirección que te entregaron y escribe **tu correo** y tu contraseña.
Los conductores entran con su **cédula** en ese mismo campo.

- **Huella / Face ID:** la primera vez la app pregunta si quieres usarla. Si aceptas, la próxima
  vez entras con la huella en lugar de la contraseña. Puedes activarla o desactivarla con el
  botón **🔓 Huella**.
- **Verificación en dos pasos (recomendada):** botón **🛡️** → *Activar*. Escanea el código QR con
  Google Authenticator o Microsoft Authenticator. Desde entonces, además de la contraseña se pide
  un código de 6 dígitos. Aunque alguien conozca tu contraseña, no podrá entrar ni modificar nada.

---

## 2. Las pestañas

| Pestaña | Para qué sirve |
|---|---|
| **Resumen** | Saldo, gasto del mes, gráficas, consumo y rendimiento por vehículo, tanqueos con alerta |
| **Tanqueos** | Todos los registros: revisar, aprobar, rechazar, corregir y exportar |
| **Recargas** | Registrar el dinero que se carga al fondo de combustible |
| **Vehículos** | Alta y edición de la flota |
| **Seguros** | SOAT y todo riesgo, con aviso de vencimiento |
| **Conductores** | Crear conductores y usuarios del panel |
| **Auditoría** | Historial de todo lo que se ha creado, cambiado o borrado |

El panel se actualiza **solo** cuando un conductor envía un recibo.

---

## 3. El día a día: revisar un tanqueo

1. Pestaña **Tanqueos**. Los nuevos llegan en estado **pendiente** (contador naranja arriba).
2. Haz clic en la fila. Verás a la izquierda **la foto del recibo** y a la derecha los datos.
3. Compara la foto con los datos. Si algo está mal, corrígelo ahí mismo.
4. Botones:
   - **✓ Aprobar** — el tanqueo queda confirmado.
   - **✗ Rechazar** — pide un motivo; el conductor lo verá en su app.
   - **Guardar cambios** — corrige sin cambiar el estado.
   - **Eliminar** — borra el registro y su foto (no se puede deshacer).

> 🔎 El ícono junto a la foto significa que los datos los **leyó la app automáticamente** del recibo.
> Puedes ver el texto reconocido desplegando *"Texto reconocido en el recibo"*.

---

## 4. Alertas de consumo (lo más importante del control)

La app revisa **sola** cada tanqueo y marca los que se salen del patrón. En el Resumen verás
**"Tanqueos con alerta"**; haz clic para ver solo esos.

| Alerta | Qué significa | Qué revisar |
|---|---|---|
| ⛔ **Supera el tanque** | Se cargaron más galones de los que cabe en el vehículo | ¿Se llenaron bidones? ¿Se tanqueó otro vehículo? ¿Error de digitación? |
| ⛔ **Kilometraje inconsistente** | El kilometraje es menor que el del tanqueo anterior | ¿Se digitó mal? ¿Se manipuló el odómetro? |
| ⛔ **Recibo repetido** | El mismo número de recibo aparece en dos tanqueos | Posible doble cobro del mismo recibo |
| ⚠️ **Rendimiento bajo** | El vehículo rindió muchos menos km por galón de lo normal | Fuga, falla mecánica, uso no autorizado o combustible desviado |
| ⚠️ **Tanqueos muy seguidos** | Dos tanqueos del mismo vehículo con pocas horas de diferencia | ¿Está justificado? |
| ℹ️ **Precio fuera de rango** | El precio por galón se aleja mucho del habitual | ¿Estación más cara? ¿Sobrefacturación? |

**Una alerta no es una acusación**: es una señal para revisar la foto del recibo antes de aprobar.

Para que funcionen bien, cada vehículo debe tener registrada su **capacidad de tanque**
(Vehículos → clic en la placa). El rendimiento esperado puede dejarse vacío: la app lo aprende
del historial.

---

## 4b. La pestaña Riesgo: cuánto se está perdiendo

Mientras las alertas señalan **tanqueos sueltos**, la pestaña **Riesgo** responde la pregunta de
fondo: *¿se está comprando más combustible del que el recorrido justifica?*

**Balance de combustible.** Por cada vehículo compara:

```
Galones comprados   vs.   Galones esperados ( km recorridos ÷ km por galón )
```

La diferencia, valorizada en pesos, es la **pérdida estimada**. Si un vehículo recorrió 6.000 km y
rinde 30 km/galón, debió consumir 200 galones; si compró 240, sobran 40 galones que alguien debe
explicar.

> **Importante — cómo leer la cifra.** El balance solo es **concluyente** cuando el vehículo tiene
> registrado su **rendimiento esperado** (Vehículos → clic en la placa). Ese dato debe venir de una
> fuente independiente: la ficha técnica del fabricante o una medición controlada (llenar tanque,
> recorrer una ruta conocida, volver a llenar). La columna *Km/gal base* marca con **✓** los
> vehículos concluyentes y con **~** los que se comparan contra su propio histórico: en estos
> últimos la cifra detecta **deterioro en el tiempo**, no el nivel real de pérdida.

**Índice de riesgo (0 a 100).** Resume en un solo número la situación de cada vehículo y cada
conductor: alertas (hasta 40 puntos), exceso del balance (hasta 35) y caída de rendimiento (hasta
25). Sirve para saber **por dónde empezar a revisar**, no para sancionar.

| Índice | Nivel | Qué hacer |
|---|---|---|
| 70 – 100 | Crítico | Revisar esta semana: abrir caso y verificar recibos y vehículo |
| 45 – 69 | Alto | Revisar este mes |
| 20 – 44 | Medio | Observar la tendencia |
| 0 – 19 | Bajo | Sin novedad |

## 4c. Casos de investigación

Un hallazgo no sirve si no queda constancia de qué se hizo con él. Desde el balance (**Abrir caso**)
o desde un tanqueo con alerta (**Abrir caso de riesgo**) se crea un caso con la información ya
diligenciada.

Cada caso lleva: responsable del seguimiento, galones y valor estimado, **conclusión** de lo que se
verificó, **acción tomada** y **valor recuperado**.

**Estados:** Abierto → En revisión → y cierra en *Justificado* (había explicación), *Pérdida
confirmada* o *Descartado* (falsa alarma).

Esto da tres cosas: trazabilidad frente a la revisoría fiscal, soporte documental si hay que tomar
una decisión laboral, y una medida real de cuánto recuperó el control.

> **Antes de cerrar un caso como "pérdida confirmada":** verifica siempre la foto del recibo, el
> estado mecánico del vehículo y la versión del conductor. Una alerta es una señal estadística,
> **no es una prueba**. Varias de las causas más comunes son mecánicas (fuga, inyectores, filtro),
> no humanas.

**Exportar informe** genera un Excel de 5 hojas con el balance, el riesgo por conductor, los casos
y la nota metodológica: es el documento para llevar a comité o a la revisoría.

## 4d. Cierre mensual

Cuando el mes termina y ya revisaste todos los tanqueos, se **cierra contablemente**.

**Qué pasa al cerrar un mes**
- Sus tanqueos y recargas quedan **bloqueados**: no se pueden crear, modificar ni eliminar. El
  bloqueo está en la base de datos, no solo en la pantalla.
- Queda firmado con tu nombre, la fecha y la hora.
- Se guarda una **huella de integridad**: un código calculado a partir de todos los movimientos del
  mes. Si alguien altera un dato después, la app lo detecta al recalcularla y lo marca como
  **⚠ alterado**. La pestaña Auditoría dirá quién lo hizo.
- El **saldo final** del mes se convierte en el **saldo inicial** del siguiente.

**Cómo se hace**

1. Pestaña **Cierre mensual**. Verás una tarjeta por cada mes sin cerrar, con su cuadre completo.
2. Un mes no se puede cerrar si está en curso, si quedan tanqueos sin revisar o si el mes anterior
   sigue abierto. La tarjeta te dice qué falta.
3. Botón **🔒 Cerrar**: revisa el cuadre, escribe el número de acta y las observaciones, marca la
   declaración y confirma.

**Después del cierre**

- **📄 Acta**: descarga el acta en Excel con el cuadre, los indicadores del mes (costo por galón,
  costo por kilómetro, alertas, pérdida estimada), la huella de integridad, el detalle por vehículo
  y los tanqueos del mes. Es el documento para la contabilidad o la revisoría.
- La columna **Integridad** muestra **✓ íntegro** o **⚠ alterado**.

**Si hay que corregir algo de un mes cerrado:** clic sobre el mes → **Reabrir cierre**, indicando el
motivo. La reapertura queda registrada en la auditoría con tu nombre y el motivo. Corriges, y vuelves
a cerrar.

## 5. Rendimiento por vehículo

En **Resumen → Consumo por vehículo** aparece:

- **Km/galón** — rendimiento real medido entre tanqueos. En rojo si está muy por debajo de lo esperado.
- **Costo por km** — cuánto cuesta cada kilómetro recorrido. Sirve para comparar vehículos y decidir
  renovaciones.

Para que estos números sean confiables, pide a los conductores que **siempre anoten el kilometraje**.

Dos cosas que debes comparar con cuidado:

- **Compara cada vehículo contra su propio combustible.** Un diésel rinde entre 25 % y 30 % más que
  una gasolina del mismo modelo. Si ves una camioneta rindiendo mucho más que otra igual, lo primero
  es verificar que la ficha de cada una diga el combustible correcto, en **Vehículos**.
- **El precio por galón delata el combustible.** Si un registro dice "Diésel" pero se pagó a precio de
  gasolina, el tipo quedó mal escrito. La alerta *Precio fuera de rango* los caza sola, porque compara
  cada recibo solo contra los de su mismo tipo.

### La urea (AdBlue)

Si tienes vehículos diésel modernos que cargan urea, regístrala con el tipo **Urea (AdBlue)**, nunca
como diésel. La app la trata aparte: su costo cuenta como gasto del vehículo, pero sus galones no
entran en el rendimiento ni en el balance de combustible, que es lo correcto, porque la urea no mueve
el vehículo. Si se registra como diésel, el vehículo aparece gastando más combustible del que gastó y
su rendimiento se hunde sin motivo.

---

## 6. Recargas y saldo

**Recargas** es el dinero que la empresa carga al fondo de combustible (transferencia, efectivo,
tarjeta, chip). El **saldo disponible** del Resumen es:

```
Saldo = Recargas − Tanqueos (aprobados y pendientes)
```

Si el saldo sale en rojo, se ha gastado más de lo recargado.

---

## 7. Usuarios

**Conductor** (entra con cédula): solo toma la foto del recibo y la envía. No ve nada más.

**Auditor** (entra con correo): ve y exporta **toda** la información, pero **no puede modificar nada**.
Ideal para el contador o el revisor fiscal.

**Administrador** (entra con correo): control total.

- **Crear conductor:** Conductores → *Agregar conductor* → nombre, cédula, teléfono, contraseña y
  vehículo → **📲 Copiar mensaje para enviarle** y pégalo en WhatsApp.
- **Crear auditor o administrador:** Conductores → *Agregar usuario del panel*.
- **Alguien olvidó la contraseña:** clic sobre su nombre → **🔑 Nueva contraseña**.
- **Alguien se va de la empresa:** clic sobre su nombre → **Estado: Inactivo**. Pierde el acceso de
  inmediato y sus registros históricos se conservan.

---

## 8. Reportes

- **Resumen → 📊 Exportar todo a Excel:** un archivo con 7 hojas (Resumen, Tanqueos, Recargas,
  Vehículos, Seguros, Conductores y Auditoría), con totales, fórmulas y filtros ya puestos.
- **Tanqueos → 📊 Excel (según filtros):** solo lo que estés viendo (una placa, un mes, un conductor).
- **⬇ CSV:** archivo de texto para otros sistemas.

Las columnas **Alertas** y **Detalle de alertas** del Excel permiten ordenar y entregar un informe
de novedades al gerente o al contador.

---

## 9. Auditoría

Cada creación, cambio o eliminación queda registrada con **quién**, **cuándo** y los valores
**antes y después**. Nadie —ni el administrador— puede borrar ese historial desde la app.
Úsalo si hay una discusión sobre quién cambió un dato.

---

## 10. Preguntas frecuentes

**¿La app funciona sin internet?**
Abre, pero para enviar un tanqueo se necesita conexión. El conductor puede tomar la foto y enviarla
al recuperar señal.

**¿Qué pasa si el conductor se equivoca?**
Tú corriges el dato desde el panel o rechazas el tanqueo con un motivo.

**¿Se puede subir una foto que llegó por WhatsApp?**
Sí, pero solo el administrador: en **📷 Registrar tanqueo** → *Subir foto recibida*, y se elige a
nombre de qué conductor queda.

**¿Cuánto cuesta mantenerla?**
La infraestructura es gratuita en el uso normal de una flota pequeña. Si el almacén de fotos se
llena (1 GB ≈ 5.000 recibos), se pueden descargar y borrar las fotos antiguas, o ampliar el plan.

**¿Y si no uso la app por varias semanas?**
Las cuentas gratuitas de base de datos se pausan tras 7 días sin actividad; se reactivan entrando
al panel de Supabase y presionando *Restore*. Con uso semanal normal no ocurre.
