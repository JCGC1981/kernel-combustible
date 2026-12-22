/* ============================================================
   ARCHIVO DE CONFIGURACIÓN DEL CLIENTE
   ------------------------------------------------------------
   Este es el ÚNICO archivo que se cambia al instalar la app en
   una empresa nueva. No hace falta tocar nada más del código.

   Pasos resumidos (ver GUIA-INSTALACION.md):
     1. Crear el proyecto en Supabase con el correo del cliente.
     2. Pegar aquí SUPABASE_URL y SUPABASE_ANON_KEY.
     3. Poner el nombre, NIT, logo y colores del cliente.
     4. Publicar en GitHub Pages.
   ============================================================ */
window.KE_CLIENTE = {

  // ---------- 1. CONEXIÓN (Supabase → Project Settings → API) ----------
  SUPABASE_URL: "https://wkdujsrafumcbjoalpfb.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndrZHVqc3JhZnVtY2Jqb2FscGZiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkzMzU2ODksImV4cCI6MjEwNDkxMTY4OX0.yWHx21doBAF5W0IinSUxz591f4kpgcX9Lv40ArCYcCg",

  // ---------- 2. IDENTIDAD DE LA EMPRESA CLIENTE (marca blanca) ----------
  EMPRESA: {
    nombre: "Kernel Energy S.A.S.",
    nombreCorto: "Kernel Energy",
    nit: "",                                  // Ej: "900.123.456-7" (sale en los reportes)
    logo: "assets/logo-kernel.png",           // Logo completo (pantalla de ingreso)
    isotipo: "assets/isotipo.png",            // Símbolo solo (barra superior)
    // Colores de la marca del cliente (código hexadecimal)
    colorPrimario: "#001a7c",
    colorOscuro: "#00124d",
    colorAcento: "#1549f6",
    colorExito: "#137a00",
  },

  // ---------- 3. OPERACIÓN ----------
  // Los conductores ingresan con su cédula; la app les crea una cuenta técnica cedula@DOMINIO.
  // Puede ser un dominio inventado: no se envían correos a esta dirección.
  DOMINIO_CONDUCTORES: "conductores.kernelenergy.com",
  URL_APP: "https://jcgc1981.github.io/kernel-combustible/",
  ZONA_HORARIA: "America/Bogota",
  MONEDA: "COP",
  TIPOS_COMBUSTIBLE: ["Corriente", "Extra", "Diésel (ACPM)", "GNV", "Urea (AdBlue)"],
  // De la lista anterior, cuáles NO son combustible que mueva el vehículo.
  // La urea (AdBlue) se carga en la estación y se paga con la misma tarjeta, pero
  // va a un depósito aparte: su costo cuenta como gasto, sus galones no entran en
  // el rendimiento ni en el balance de combustible. Si un cliente no usa urea,
  // basta con dejar la lista vacía: [].
  TIPOS_NO_COMBUSTIBLE: ["Urea (AdBlue)"],
  MEDIOS_RECARGA: ["Transferencia", "Efectivo", "Tarjeta corporativa", "Chip / Tarjeta de combustible", "Otro"],
  BUCKET_RECIBOS: "recibos",

  // ---------- 4. ALERTAS DE CONTROL (detección de consumos anómalos) ----------
  ALERTAS: {
    activas: true,
    // Un tanqueo con más galones que la capacidad del tanque del vehículo es imposible:
    // se avisa si supera la capacidad registrada en el vehículo + este margen (%).
    margenCapacidadTanque: 10,
    // Avisa si el precio por galón se aleja de lo normal del mes más de este porcentaje.
    variacionPrecioGalon: 20,
    // Avisa si el rendimiento (km por galón) cae más de este porcentaje frente al promedio del vehículo.
    caidaRendimiento: 25,
    // Avisa si el mismo vehículo registra más de un tanqueo en estas horas.
    horasEntreTanqueos: 8,
    // Avisa si el kilometraje registrado es menor al del tanqueo anterior.
    revisarKilometraje: true,
    // Avisa si el total registrado no coincide con galones × precio (en %).
    toleranciaAritmetica: 2,
    // Avisa si el tanqueo lo hizo un conductor distinto al asignado al vehículo.
    avisarConductorNoAsignado: true,
    // Avisa si el vehículo tanqueó una sola vez en esa estación (requiere 10+ tanqueos).
    avisarEstacionInusual: true,
    // Jornada habitual. Un tanqueo fuera de ella se marca para revisión.
    // dias: 0 = domingo, 1 = lunes … 6 = sábado. Los registros sin hora (00:00) no se evalúan.
    jornada: { dias: [1, 2, 3, 4, 5, 6], desde: "05:00", hasta: "20:00" },
  },

  // ---------- 5. PROVEEDOR DEL SOFTWARE (tú) ----------
  PROVEEDOR: {
    nombre: "Kernel Energy S.A.S.",
    soporte: "julboherces@gmail.com",
    mostrarCredito: true,     // Muestra "Desarrollado por ..." al pie de la pantalla de ingreso
  },

  // ---------- 6. AVISO DE TRATAMIENTO DE DATOS (Ley 1581 de 2012) ----------
  PRIVACIDAD: {
    mostrar: true,
    texto: "Esta aplicación registra el nombre, la cédula, el teléfono y las fotos de los recibos de " +
           "combustible de los conductores, con la única finalidad de controlar el consumo de combustible " +
           "de la flota. Los datos son tratados por la empresa titular de la cuenta, se conservan mientras " +
           "dure la relación laboral o contractual y no se comparten con terceros. El titular puede conocer, " +
           "actualizar, rectificar o solicitar la supresión de sus datos escribiendo al área administrativa " +
           "de la empresa (Ley 1581 de 2012 y Decreto 1377 de 2013).",
  },
};
