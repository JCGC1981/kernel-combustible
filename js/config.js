/* ============================================================
   NÚCLEO DE CONFIGURACIÓN — no editar al instalar un cliente.
   Toma los valores de js/cliente.js y los aplica a toda la app:
   conexión, textos, colores de marca, logos y títulos.
   ============================================================ */
(function () {
  const C = window.KE_CLIENTE || {};
  const E = C.EMPRESA || {};

  // ---------- Configuración que usa el resto de la aplicación ----------
  window.KE_CONFIG = {
    SUPABASE_URL: C.SUPABASE_URL,
    SUPABASE_ANON_KEY: C.SUPABASE_ANON_KEY,

    EMPRESA: E.nombre || "Mi Empresa",
    EMPRESA_CORTA: E.nombreCorto || E.nombre || "Mi Empresa",
    NIT: E.nit || "",
    LOGO: E.logo || "assets/logo-kernel.png",
    ISOTIPO: E.isotipo || E.logo || "assets/isotipo.png",

    DOMINIO_CONDUCTORES: C.DOMINIO_CONDUCTORES || "conductores.empresa.com",
    URL_APP: C.URL_APP || (location.origin + location.pathname.replace(/[^/]*$/, "")),
    ZONA_HORARIA: C.ZONA_HORARIA || "America/Bogota",
    MONEDA: C.MONEDA || "COP",
    TIPOS_COMBUSTIBLE: C.TIPOS_COMBUSTIBLE || ["Corriente", "Extra", "Diésel (ACPM)", "GNV", "Urea (AdBlue)"],
    TIPOS_NO_COMBUSTIBLE: C.TIPOS_NO_COMBUSTIBLE || ["Urea (AdBlue)"],
    MEDIOS_RECARGA: C.MEDIOS_RECARGA || ["Transferencia", "Efectivo", "Tarjeta corporativa", "Otro"],
    BUCKET_RECIBOS: C.BUCKET_RECIBOS || "recibos",

    ALERTAS: Object.assign({
      activas: true, margenCapacidadTanque: 10, variacionPrecioGalon: 20,
      caidaRendimiento: 25, horasEntreTanqueos: 8, revisarKilometraje: true,
    }, C.ALERTAS || {}),

    PROVEEDOR: C.PROVEEDOR || {},
    PRIVACIDAD: C.PRIVACIDAD || { mostrar: false, texto: "" },
  };

  // ---------- Insumos que se cargan en la estación pero NO son combustible ----------
  // Caso típico: la urea (AdBlue) que requieren los motores diésel modernos.
  // Su costo SÍ cuenta como gasto del vehículo y entra en el cuadre de saldos,
  // pero sus galones NO entran en el rendimiento (km/galón) ni en el balance de
  // combustible, porque no mueven el vehículo. Tampoco se les aplica la alerta de
  // capacidad del tanque: van a un depósito aparte, mucho más pequeño.
  const NO_COMB = (window.KE_CONFIG.TIPOS_NO_COMBUSTIBLE || []).map((s) => String(s).trim().toLowerCase());
  window.KE_CONFIG.esCombustible = function (t) {
    const tipo = String((t && (t.tipo_combustible ?? t)) || "").trim().toLowerCase();
    return !NO_COMB.includes(tipo);
  };

  // ---------- Colores de la marca del cliente ----------
  const raiz = document.documentElement.style;
  if (E.colorPrimario) { raiz.setProperty("--primary", E.colorPrimario); raiz.setProperty("--blue", E.colorAcento || E.colorPrimario); }
  if (E.colorOscuro) { raiz.setProperty("--primary-dark", E.colorOscuro); raiz.setProperty("--navy", E.colorOscuro); }
  if (E.colorExito) raiz.setProperty("--green", E.colorExito);

  // ---------- Logos, nombres y títulos ----------
  function aplicarMarca() {
    const cfg = window.KE_CONFIG;
    document.querySelectorAll("[data-logo]").forEach((el) => { el.src = cfg.LOGO; el.alt = cfg.EMPRESA_CORTA; });
    document.querySelectorAll("[data-isotipo]").forEach((el) => { el.src = cfg.ISOTIPO; el.alt = cfg.EMPRESA_CORTA; });
    document.querySelectorAll("[data-empresa]").forEach((el) => (el.textContent = cfg.EMPRESA_CORTA));
    document.querySelectorAll("[data-empresa-legal]").forEach((el) => (el.textContent = cfg.EMPRESA + (cfg.NIT ? " · NIT " + cfg.NIT : "")));
    if (document.title.includes("{empresa}")) document.title = document.title.replace("{empresa}", cfg.EMPRESA_CORTA);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && E.colorPrimario) meta.setAttribute("content", E.colorPrimario);
    const icono = document.querySelector('link[rel="icon"]'), apple = document.querySelector('link[rel="apple-touch-icon"]');
    if (E.favicon) { if (icono) icono.href = E.favicon; if (apple) apple.href = E.favicon; }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", aplicarMarca);
  else aplicarMarca();
})();
