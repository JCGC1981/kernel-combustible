/* Panel del administrador: resumen, tanqueos, recargas, vehículos, conductores */
(async function () {
  if (window.KE_SIN_CONFIG) return;
  const { $, $$, cfg, fmtCOP, fmtNum, fmtFecha, fmtFechaHora, mesDe, diaDe, hoyISO, nombreMes, aDatetimeLocal,
          escapeHtml, toast, requireAuth, logout, comprimirImagen, urlFoto, descargarCSV, mensajeError } = KE;

  const { perfil } = await requireAuth("panel");
  const soloLectura = perfil.rol === "auditor";
  $("#userName").textContent = perfil.nombre;
  $("#btnLogout").addEventListener("click", logout);
  $("#btnRecargar").addEventListener("click", () => cargarTodo(true));
  const btnHuella = $("#btnHuella"); btnHuella.hidden = false; KE.configurarBotonHuella(btnHuella, perfil);

  const S = { perfiles: [], vehiculos: [], recargas: [], tanqueos: [], auditoria: [], seguros: [], segurosOk: true,
              alertas: { porId: new Map(), rendimiento: {}, total: 0 }, casos: [], casosOk: true, riesgo: null, cierres: [], cierresOk: true, charts: {} };
  const nombreDe = (id) => (S.perfiles.find((p) => p.id === id) || {}).nombre || "—";
  const vehiculoDe = (placa) => S.vehiculos.find((v) => v.placa === placa) || {};
  const cuentaGasto = (t) => t.estado !== "rechazado";
  // La urea (AdBlue) se paga con el mismo presupuesto, así que cuenta como gasto,
  // pero sus galones no son combustible: no entran en los totales de galones ni en
  // los cálculos de rendimiento. Ver KE_CONFIG.TIPOS_NO_COMBUSTIBLE.
  const esComb = (t) => (cfg.esCombustible ? cfg.esCombustible(t) : true);
  const sumaGal = (lista) => lista.reduce((a, t) => a + (esComb(t) ? Number(t.galones) || 0 : 0), 0);
  const conductores = () => S.perfiles.filter((p) => p.activo);

  // ============================================================
  //  Carga de datos
  // ============================================================
  async function cargarTodo(aviso = false) {
    const [p, v, r, t, a, sg, cs, ci] = await Promise.all([
      sb.from("perfiles").select("*").order("nombre"),
      sb.from("vehiculos").select("*").order("placa"),
      sb.from("recargas").select("*").order("fecha", { ascending: false }).order("creado_en", { ascending: false }),
      sb.from("tanqueos").select("*").order("fecha_tanqueo", { ascending: false }),
      sb.from("auditoria").select("*").order("fecha", { ascending: false }).limit(300),
      sb.from("seguros").select("*"),
      sb.from("casos_riesgo").select("*").order("abierto_en", { ascending: false }),
      sb.from("cierres").select("*").order("periodo", { ascending: false }),
    ]);
    const err = [p, v, r, t].find((x) => x.error);
    if (err) { toast(mensajeError(err.error), "error"); return; }
    S.perfiles = p.data; S.vehiculos = v.data; S.recargas = r.data; S.tanqueos = t.data;
    S.auditoria = a.error ? [] : a.data;   // (vacío si aún no se ejecutó seguridad.sql)
    S.segurosOk = !sg.error; S.seguros = sg.error ? [] : sg.data;   // (vacío si aún no se ejecutó seguros.sql)
    S.casosOk = !cs.error; S.casos = cs.error ? [] : cs.data;       // (vacío si aún no se ejecutó riesgo.sql)
    S.cierresOk = !ci.error; S.cierres = ci.error ? [] : ci.data;   // (vacío si aún no se ejecutó cierres.sql)
    renderTodo();
    $("#ultimaActualizacion").textContent = "Datos al " + fmtFechaHora(new Date().toISOString()) + " · se actualiza automáticamente";
    if (aviso) toast("Datos actualizados", "success");
  }

  /** El auditor ve toda la información pero no puede crear ni modificar nada. */
  function aplicarSoloLectura() {
    if (!soloLectura) return;
    ["#btnNuevoTanqueo", "#btnNuevoVehiculo", "#btnCompartir", "#btnNuevoSeguro",
     "#formRecarga", "#formConductor", "#formUsuarioPanel", "#btnNuevoCaso", "#cierrePendiente"].forEach((sel) => { const el = $(sel); if (el) el.hidden = true; });
    $$("#tablaConductores tr, #tablaVehiculos tr").forEach((tr) => tr.classList.remove("clickable"));
    const aviso = $("#avisoSoloLectura");
    if (aviso) { aviso.hidden = false; aviso.className = "alert info small"; aviso.textContent = "Tu usuario es de consulta (auditor): puedes ver y exportar toda la información, pero no modificarla."; }
  }

  function renderTodo() {
    S.alertas = window.KE_ALERTAS ? KE_ALERTAS.analizar(S.tanqueos, S.vehiculos, cfg.ALERTAS) : { porId: new Map(), rendimiento: {}, total: 0 };
    renderResumen();
    llenarFiltros();
    renderTanqueos();
    renderRecargas();
    renderVehiculos();
    renderSeguros();
    renderConductores();
    renderRiesgo();
    renderCierres();
    renderAuditoria();
    aplicarSoloLectura();
    const pend = S.tanqueos.filter((t) => t.estado === "pendiente").length;
    const b = $("#badgePendientes"); b.textContent = pend; b.hidden = !pend;
  }

  // ============================================================
  //  SEGUROS (SOAT y todo riesgo): estado por vencimiento
  // ============================================================
  const SEG_AVISO_DIAS = 30;
  const TIPOS_SEGURO = [["soat", "SOAT"], ["todo_riesgo", "Todo riesgo"]];
  const nombreSeguro = (tipo) => (TIPOS_SEGURO.find((x) => x[0] === tipo) || [])[1] || tipo;
  const seguroDe = (placa, tipo) => S.seguros.find((s) => s.placa === placa && s.tipo === tipo) || null;
  // días hasta la fecha (YYYY-MM-DD) contados en hora de Colombia
  function diasHasta(ymd) {
    if (!ymd) return null;
    const [y, m, d] = ymd.split("-").map(Number);
    const [hy, hm, hd] = hoyISO().split("-").map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(hy, hm - 1, hd)) / 86400000);
  }
  /** { clase, texto, urgencia }: 0 = sin novedad · 1 = por vencer (≤30 días) · 2 = vencido */
  function estadoSeguro(s) {
    const n = s ? diasHasta(s.fecha_fin) : null;
    if (n === null) return { clase: "conductor", texto: "Sin registrar", urgencia: 0, dias: null };
    if (n < 0) return { clase: "rechazado", texto: `Vencido hace ${-n} día${-n === 1 ? "" : "s"}`, urgencia: 2, dias: n };
    if (n === 0) return { clase: "rechazado", texto: "Vence hoy", urgencia: 2, dias: n };
    if (n <= SEG_AVISO_DIAS) return { clase: "pendiente", texto: `Vence en ${n} día${n === 1 ? "" : "s"}`, urgencia: 1, dias: n };
    return { clase: "aprobado", texto: `Vigente hasta ${fmtFecha(s.fecha_fin)}`, urgencia: 0, dias: n };
  }
  /** Lista de alertas (vencidos o por vencer) para vehículos activos, las más urgentes primero */
  function alertasSeguros() {
    const out = [];
    for (const v of S.vehiculos.filter((x) => x.activo)) for (const [tipo] of TIPOS_SEGURO) {
      const s = seguroDe(v.placa, tipo), e = estadoSeguro(s);
      if (e.urgencia) out.push({ placa: v.placa, tipo, seguro: s, estado: e });
    }
    return out.sort((a, b) => b.estado.urgencia - a.estado.urgencia || a.estado.dias - b.estado.dias);
  }

  // ============================================================
  //  Pestañas
  // ============================================================
  function mostrarTab(nombre) {
    $$("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === nombre));
    $$(".tab").forEach((s) => s.classList.toggle("active", s.id === `tab-${nombre}`));
    window.scrollTo(0, 0);
  }
  $("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) mostrarTab(b.dataset.tab); });
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-goto]"); if (b) mostrarTab(b.dataset.goto); });

  // ============================================================
  //  Modal genérico
  // ============================================================
  function abrirModal(html) {
    const root = $("#modalRoot");
    root.innerHTML = `<div class="modal-backdrop"><div class="modal">${html}</div></div>`;
    root.querySelector(".modal-backdrop").addEventListener("click", (e) => { if (e.target.classList.contains("modal-backdrop")) cerrarModal(); });
    root.querySelectorAll("[data-cerrar]").forEach((b) => b.addEventListener("click", cerrarModal));
    document.body.style.overflow = "hidden";
    // El auditor consulta pero no modifica: se retiran los controles de escritura
    if (soloLectura) {
      root.querySelectorAll('[data-accion], button[type="submit"]').forEach((b) => b.remove());
      root.querySelectorAll("input, select, textarea").forEach((el) => {
        if (el.type === "file") el.remove(); else if (el.tagName === "SELECT") el.disabled = true; else el.readOnly = true;
      });
    }
    return root.querySelector(".modal");
  }
  function cerrarModal() { $("#modalRoot").innerHTML = ""; document.body.style.overflow = ""; }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarModal(); });

  const opciones = (lista, sel, vacio) =>
    (vacio ? `<option value="">${vacio}</option>` : "") +
    lista.map((o) => `<option value="${escapeHtml(o.value)}" ${String(o.value) === String(sel ?? "") ? "selected" : ""}>${escapeHtml(o.label)}</option>`).join("");
  const opcPlacas = (sel) => opciones(S.vehiculos.map((v) => ({ value: v.placa, label: `${v.placa} · ${v.marca_modelo}` })), sel);
  const opcConductores = (sel, vacio) => opciones(conductores().map((p) => ({ value: p.id, label: p.nombre })), sel, vacio);
  const opcTipos = (sel) => opciones(cfg.TIPOS_COMBUSTIBLE.map((t) => ({ value: t, label: t })), sel);

  // ============================================================
  //  RESUMEN
  // ============================================================
  function renderResumen() {
    const hoy = hoyISO(), mesActual = hoy.slice(0, 7), anio = hoy.slice(0, 4);
    const validos = S.tanqueos.filter(cuentaGasto);
    const totalRecargas = S.recargas.reduce((a, r) => a + Number(r.valor), 0);
    const gastoTotal = validos.reduce((a, t) => a + Number(t.valor_total), 0);
    const delMes = validos.filter((t) => mesDe(t.fecha_tanqueo) === mesActual);
    const gastoMes = delMes.reduce((a, t) => a + Number(t.valor_total), 0);
    const galMes = sumaGal(delMes);
    const pendientes = S.tanqueos.filter((t) => t.estado === "pendiente");
    const saldo = totalRecargas - gastoTotal;

    $("#kpis").innerHTML = `
      <div class="kpi ${saldo < 0 ? "red" : "green"}"><div class="label">Saldo disponible</div><div class="value">${fmtCOP(saldo)}</div><div class="sub">recargas − tanqueos</div></div>
      <div class="kpi"><div class="label">Total recargado</div><div class="value">${fmtCOP(totalRecargas)}</div><div class="sub">${S.recargas.length} recargas</div></div>
      <div class="kpi"><div class="label">Gasto acumulado</div><div class="value">${fmtCOP(gastoTotal)}</div><div class="sub">${validos.length} tanqueos</div></div>
      <div class="kpi amber"><div class="label">Gasto ${nombreMes(mesActual)}</div><div class="value">${fmtCOP(gastoMes)}</div><div class="sub">${fmtNum(galMes, 2)} galones · ${delMes.length} tanqueos</div></div>
      <div class="kpi ${pendientes.length ? "amber" : ""}"><div class="label">Pendientes por revisar</div><div class="value">${pendientes.length}</div><div class="sub">${fmtCOP(pendientes.reduce((a, t) => a + Number(t.valor_total), 0))}</div></div>
      <div class="kpi ${S.alertas.porId.size ? "red" : "green"} clickable" data-ver-alertas style="cursor:pointer"><div class="label">Tanqueos con alerta</div><div class="value">${S.alertas.porId.size}</div><div class="sub">${S.alertas.porId.size ? "clic para revisarlos" : "sin anomalías detectadas"}</div></div>
      ${S.segurosOk ? (() => { const al = alertasSeguros(), venc = al.filter((x) => x.estado.urgencia === 2).length;
        return `<div class="kpi ${venc ? "red" : al.length ? "amber" : "green"} clickable" data-goto="seguros" style="cursor:pointer"><div class="label">Seguros por vencer</div><div class="value">${al.length}</div><div class="sub">${venc ? `${venc} vencido${venc === 1 ? "" : "s"} · ` : ""}aviso ${SEG_AVISO_DIAS} días antes</div></div>`; })() : ""}`;

    // Alerta de SOAT / todo riesgo vencidos o por vencer
    const alertaSeg = $("#alertaSeguros");
    const alertas = S.segurosOk ? alertasSeguros() : [];
    if (alertas.length) {
      const hayVencidos = alertas.some((x) => x.estado.urgencia === 2);
      alertaSeg.className = `alert ${hayVencidos ? "error" : "warn"}`;
      alertaSeg.innerHTML = `<strong>${hayVencidos ? "⚠️ Seguros vencidos" : "🛡️ Seguros por vencer"}:</strong> ` +
        alertas.map((x) => `<a href="#" data-seguro="${x.placa}|${x.tipo}" style="color:inherit"><strong>${x.placa}</strong> ${nombreSeguro(x.tipo)} — ${x.estado.texto.toLowerCase()}</a>`).join(" · ");
      alertaSeg.hidden = false;
    } else alertaSeg.hidden = true;

    // Gráfica mensual
    const meses = [];
    const d = new Date(Number(anio), Number(mesActual.slice(5)) - 1, 1);
    for (let i = 11; i >= 0; i--) { const m = new Date(d.getFullYear(), d.getMonth() - i, 1); meses.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`); }
    const porMes = Object.fromEntries(meses.map((m) => [m, 0]));
    validos.forEach((t) => { const m = mesDe(t.fecha_tanqueo); if (m in porMes) porMes[m] += Number(t.valor_total); });
    grafica("chartMeses", "bar", meses.map(nombreMes), [{ label: "Gasto (COP)", data: meses.map((m) => porMes[m]), backgroundColor: "#0b3d91" }]);

    // Por vehículo (año actual)
    const delAnio = validos.filter((t) => mesDe(t.fecha_tanqueo).startsWith(anio));
    const porVeh = {};
    delAnio.forEach((t) => { porVeh[t.placa] = porVeh[t.placa] || { gasto: 0, gal: 0, n: 0, km: [] }; porVeh[t.placa].gasto += Number(t.valor_total); if (esComb(t)) porVeh[t.placa].gal += Number(t.galones); porVeh[t.placa].n++; if (t.kilometraje) porVeh[t.placa].km.push(t.kilometraje); });
    const placas = S.vehiculos.map((v) => v.placa).filter((p) => porVeh[p]);
    grafica("chartVehiculos", "doughnut", placas, [{ data: placas.map((p) => porVeh[p].gasto), backgroundColor: ["#0b3d91", "#f59e0b", "#16a34a", "#dc2626", "#7c3aed", "#0891b2", "#db2777"] }]);

    $("#tablaResumenVeh").innerHTML = `<thead><tr><th>Placa</th><th>Vehículo</th><th>Conductor</th><th class="num">Tanqueos</th><th class="num">Galones</th><th class="num">Gasto</th><th class="num">$/galón prom.</th><th class="num">Km recorridos*</th><th class="num">Km/galón</th><th class="num">Costo por km</th><th class="num">Alertas</th></tr></thead><tbody>` +
      (placas.length ? placas.map((p) => {
        const v = vehiculoDe(p), s = porVeh[p];
        const km = s.km.length > 1 ? Math.max(...s.km) - Math.min(...s.km) : null;
        const r = S.alertas.rendimiento[p];
        const esperado = Number(v.rendimiento_esperado) || null;
        const bajo = r && esperado && r.kmGalon < esperado * 0.85;
        const nAl = S.tanqueos.filter((t) => t.placa === p && (S.alertas.porId.get(t.id) || []).length).length;
        return `<tr><td><strong>${p}</strong></td><td>${escapeHtml(v.marca_modelo || "")}</td><td>${escapeHtml(nombreDe(v.conductor_id))}</td><td class="num">${s.n}</td><td class="num">${fmtNum(s.gal, 2)}</td><td class="num">${fmtCOP(s.gasto)}</td><td class="num">${fmtCOP(s.gasto / s.gal)}</td><td class="num">${km !== null ? fmtNum(km, 0) : "—"}</td>
          <td class="num" ${bajo ? 'style="color:var(--red);font-weight:700"' : ""} title="${r ? r.muestras + " recorridos medidos" + (esperado ? " · esperado " + esperado + " km/gal" : "") : "Faltan kilometrajes para calcularlo"}">${r ? fmtNum(r.kmGalon, 1) : "—"}</td>
          <td class="num">${r && r.km ? fmtCOP(s.gasto / Math.max(km || r.km, 1)) : "—"}</td>
          <td class="num">${nAl ? `<span class="badge alerta-alta">${nAl}</span>` : '<span class="muted">—</span>'}</td></tr>`;
      }).join("")
      : `<tr><td colspan="11" class="muted center">Sin tanqueos este año</td></tr>`) + `</tbody>`;

    $("#tablaUltimos").innerHTML = cabeceraTanqueos() + `<tbody>` + S.tanqueos.slice(0, 8).map(filaTanqueo).join("") + `</tbody>`;
  }

  function grafica(id, tipo, labels, datasets) {
    if (S.charts[id]) S.charts[id].destroy();
    const ctx = $("#" + id);
    if (!ctx) return;
    S.charts[id] = new Chart(ctx, {
      type: tipo, data: { labels, datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: tipo === "doughnut", position: "right" }, tooltip: { callbacks: { label: (c) => ` ${fmtCOP(c.parsed.y ?? c.parsed)}` } } },
        scales: tipo === "bar" ? { y: { ticks: { callback: (v) => "$" + fmtNum(v / 1000, 0) + "k" } } } : {},
      },
    });
  }

  // ============================================================
  //  TANQUEOS
  // ============================================================
  const cabeceraTanqueos = () => `<thead><tr><th>Fecha</th><th>Recibo</th><th>Placa</th><th>Conductor</th><th>Combustible</th><th class="num">Galones</th><th class="num">$/galón</th><th class="num">Total</th><th>Estado</th><th>Alerta</th><th>Foto</th></tr></thead>`;
  const COL_TANQUEOS = 11;
  /** Distintivo de alerta para un tanqueo (vacío si no tiene). */
  const marcaAlerta = (t) => {
    const al = S.alertas.porId.get(t.id);
    if (!al || !al.length) return "";
    const nivel = KE_ALERTAS.nivelMaximo(al);
    const icono = nivel === "alta" ? "⛔" : nivel === "media" ? "⚠️" : "ℹ️";
    return `<span class="badge alerta-${nivel}" title="${escapeHtml(al.map((x) => x.etiqueta + ": " + x.texto).join(" | "))}">${icono} ${al.length}</span>`;
  };
  const filaTanqueo = (t) => `<tr class="clickable" data-id="${t.id}">
      <td>${fmtFechaHora(t.fecha_tanqueo)}</td><td>${escapeHtml(t.numero_recibo)}</td><td><strong>${escapeHtml(t.placa)}</strong></td>
      <td>${escapeHtml(nombreDe(t.conductor_id))}</td><td>${escapeHtml(t.tipo_combustible)}</td>
      <td class="num">${fmtNum(t.galones, 3)}</td><td class="num">${fmtCOP(t.valor_galon)}</td><td class="num"><strong>${fmtCOP(t.valor_total)}</strong></td>
      <td><span class="badge ${t.estado}">${t.estado}</span></td><td>${marcaAlerta(t) || '<span class="muted">—</span>'}</td>
      <td>${t.foto_path ? "📷" : '<span class="muted">—</span>'}${t.origen === "ocr" ? " 🔎" : ""}</td></tr>`;

  function llenarFiltros() {
    const fp = $("#fPlaca"), fc = $("#fConductor");
    const vp = fp.value, vc = fc.value;
    fp.innerHTML = `<option value="">Todas</option>` + S.vehiculos.map((v) => `<option value="${v.placa}">${v.placa}</option>`).join("");
    fc.innerHTML = `<option value="">Todos</option>` + S.perfiles.map((p) => `<option value="${p.id}">${escapeHtml(p.nombre)}</option>`).join("");
    fp.value = vp; fc.value = vc;
  }

  function tanqueosFiltrados() {
    const placa = $("#fPlaca").value, cond = $("#fConductor").value, estado = $("#fEstado").value;
    const desde = $("#fDesde").value, hasta = $("#fHasta").value, texto = $("#fTexto").value.trim().toLowerCase();
    return S.tanqueos.filter((t) => {
      if (placa && t.placa !== placa) return false;
      if (cond && t.conductor_id !== cond) return false;
      if (estado && t.estado !== estado) return false;
      const dia = diaDe(t.fecha_tanqueo);
      if (desde && dia < desde) return false;
      if (hasta && dia > hasta) return false;
      if (texto && !`${t.numero_recibo} ${t.estacion || ""} ${t.ciudad || ""} ${t.observaciones || ""}`.toLowerCase().includes(texto)) return false;
      const fa = $("#fAlerta") ? $("#fAlerta").value : "";
      if (fa) {
        const al = S.alertas.porId.get(t.id) || [];
        if (fa === "si" && !al.length) return false;
        if (fa === "no" && al.length) return false;
        if (fa !== "si" && fa !== "no" && !al.some((x) => x.tipo === fa)) return false;
      }
      return true;
    });
  }

  function renderTanqueos() {
    const lista = tanqueosFiltrados();
    const total = lista.filter(cuentaGasto).reduce((a, t) => a + Number(t.valor_total), 0);
    const gal = sumaGal(lista.filter(cuentaGasto));
    const conAlerta = lista.filter((t) => (S.alertas.porId.get(t.id) || []).length).length;
    $("#resumenFiltro").innerHTML = `${lista.length} registros · ${fmtNum(gal, 2)} galones · ${fmtCOP(total)} (sin rechazados)` +
      (conAlerta ? ` · <strong style="color:var(--red)">${conAlerta} con alerta</strong>` : "");
    $("#tablaTanqueos").innerHTML = cabeceraTanqueos() + `<tbody>` +
      (lista.length ? lista.map(filaTanqueo).join("") : `<tr><td colspan="${COL_TANQUEOS}" class="muted center">No hay tanqueos con esos filtros</td></tr>`) + `</tbody>`;
  }
  const FILTROS = ["fPlaca", "fConductor", "fEstado", "fAlerta", "fDesde", "fHasta", "fTexto"];
  FILTROS.forEach((id) => { const el = $("#" + id); if (el) el.addEventListener("input", renderTanqueos); });
  $("#btnLimpiarFiltros").addEventListener("click", () => { FILTROS.forEach((id) => { const el = $("#" + id); if (el) el.value = ""; }); renderTanqueos(); });
  // El indicador "Tanqueos con alerta" del resumen lleva a la lista ya filtrada
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-ver-alertas]")) return;
    FILTROS.forEach((id) => { const el = $("#" + id); if (el) el.value = ""; });
    if ($("#fAlerta")) $("#fAlerta").value = "si";
    renderTanqueos(); mostrarTab("tanqueos");
  });

  document.addEventListener("click", (e) => {
    const tr = e.target.closest("#tablaTanqueos tr[data-id], #tablaUltimos tr[data-id]");
    if (tr) abrirTanqueo(tr.dataset.id);
  });

  // ============================================================
  //  EXPORTAR A EXCEL (.xlsx) — se genera al instante con los datos actuales
  // ============================================================
  /** Nombre de la empresa apto para nombres de archivo. */
  const archivoEmpresa = () => (cfg.EMPRESA_CORTA || "Empresa").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const FMT_COP = '"$"#,##0';
  const FMT_FECHA_HORA = "dd/mm/yyyy hh:mm";
  const FMT_FECHA = "dd/mm/yyyy";
  // Fechas como número de serie de Excel calculado en hora de Colombia (evita corrimientos de zona horaria)
  const DIAS_1970 = 25569; // serie Excel del 1/1/1970
  function fechaExcel(iso) {
    if (!iso) return null;
    const partes = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: KE.TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
      .formatToParts(new Date(iso)).filter((x) => x.type !== "literal").map((x) => [x.type, Number(x.value)]));
    const dias = Date.UTC(partes.year, partes.month - 1, partes.day) / 86400000 + DIAS_1970;
    return dias + ((partes.hour % 24) * 3600 + partes.minute * 60 + partes.second) / 86400;
  }
  function fechaSolo(ymd) {
    if (!ymd) return null;
    const [y, m, d] = ymd.split("-").map(Number);
    return Date.UTC(y, m - 1, d) / 86400000 + DIAS_1970;
  }

  /** Aplica formato numérico/fecha por columna (por nombre de encabezado) y ancho. */
  function estilizarHoja(ws, formatos = {}, anchos = []) {
    const rango = XLSX.utils.decode_range(ws["!ref"]);
    const encabezados = {};
    for (let c = rango.s.c; c <= rango.e.c; c++) { const cel = ws[XLSX.utils.encode_cell({ r: rango.s.r, c })]; if (cel) encabezados[c] = String(cel.v); }
    for (let c = rango.s.c; c <= rango.e.c; c++) {
      const z = formatos[encabezados[c]]; if (!z) continue;
      for (let r = rango.s.r + 1; r <= rango.e.r; r++) { const cel = ws[XLSX.utils.encode_cell({ r, c })]; if (cel && (cel.t === "n" || cel.t === "d")) cel.z = z; }
    }
    ws["!cols"] = anchos.map((w) => ({ wch: w }));
    ws["!autofilter"] = { ref: ws["!ref"] };
    ws["!freeze"] = { xSplit: 0, ySplit: 1 };
  }

  function hojaTanqueos(lista) {
    const filas = lista.map((t) => ({
      "Fecha tanqueo": fechaExcel(t.fecha_tanqueo), "N° recibo": t.numero_recibo, "Placa": t.placa, "Vehículo": vehiculoDe(t.placa).marca_modelo || "",
      "Conductor": nombreDe(t.conductor_id), "Combustible": t.tipo_combustible, "Galones": Number(t.galones), "Valor galón": Number(t.valor_galon),
      "Valor total": Number(t.valor_total), "Kilometraje": t.kilometraje ?? null, "Estación": t.estacion || "", "Ciudad": t.ciudad || "", "Estado": t.estado,
      "Motivo rechazo": t.motivo_rechazo || "", "Observaciones": t.observaciones || "", "Origen datos": t.origen === "ocr" ? "Lectura automática" : "Manual",
      "Revisado por": t.revisado_por ? nombreDe(t.revisado_por) : "", "Fecha revisión": fechaExcel(t.revisado_en), "Registrado en": fechaExcel(t.creado_en), "Foto": t.foto_path ? "Sí" : "No",
      "Alertas": (S.alertas.porId.get(t.id) || []).map((x) => x.etiqueta).join(" | "),
      "Detalle de alertas": (S.alertas.porId.get(t.id) || []).map((x) => x.texto).join(" | "),
    }));
    const ws = XLSX.utils.json_to_sheet(filas.length ? filas : [{ "Fecha tanqueo": "", "N° recibo": "", "Placa": "", "Vehículo": "", "Conductor": "", "Combustible": "", "Galones": "", "Valor galón": "", "Valor total": "" }]);
    if (filas.length) {
      const n = filas.length + 1; // última fila de datos
      XLSX.utils.sheet_add_aoa(ws, [["TOTAL", "", "", "", "", "", { f: `SUBTOTAL(9,G2:G${n})` }, "", { f: `SUBTOTAL(9,I2:I${n})` }]], { origin: n });
      ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: n, c: 21 } });
    }
    estilizarHoja(ws, { "Fecha tanqueo": FMT_FECHA_HORA, "Valor galón": FMT_COP, "Valor total": FMT_COP, "Galones": "0.000", "Kilometraje": "#,##0", "Fecha revisión": FMT_FECHA_HORA, "Registrado en": FMT_FECHA_HORA },
      [17, 14, 9, 24, 24, 15, 10, 13, 14, 12, 22, 14, 11, 22, 26, 18, 20, 17, 17, 6, 26, 60]);
    if (filas.length) { const n = filas.length + 1; ["G", "I"].forEach((col) => { const c = ws[`${col}${n + 1}`]; if (c) c.z = col === "G" ? "0.000" : FMT_COP; }); ws["!autofilter"] = { ref: `A1:V${n}` }; }
    return ws;
  }

  function hojaResumen() {
    const hoy = hoyISO(), mesActual = hoy.slice(0, 7), anio = hoy.slice(0, 4);
    const validos = S.tanqueos.filter(cuentaGasto);
    const totalRecargas = S.recargas.reduce((a, r) => a + Number(r.valor), 0);
    const gastoTotal = validos.reduce((a, t) => a + Number(t.valor_total), 0);
    const delMes = validos.filter((t) => mesDe(t.fecha_tanqueo) === mesActual);
    const pendientes = S.tanqueos.filter((t) => t.estado === "pendiente");
    const filas = [
      [cfg.EMPRESA + (cfg.NIT ? " · NIT " + cfg.NIT : "") + " · Control de combustible"],
      ["Generado", fechaExcel(new Date().toISOString())],
      [],
      ["Indicador", "Valor"],
      ["Saldo disponible (recargas − tanqueos)", totalRecargas - gastoTotal],
      ["Total recargado", totalRecargas],
      ["Gasto acumulado (aprobados + pendientes)", gastoTotal],
      ["Gasto del mes actual", delMes.reduce((a, t) => a + Number(t.valor_total), 0)],
      ["Galones del mes actual", sumaGal(delMes)],
      ["Tanqueos pendientes por revisar", pendientes.length],
      ["Valor pendiente por revisar", pendientes.reduce((a, t) => a + Number(t.valor_total), 0)],
      [],
      [`Consumo por vehículo (${anio})`],
      ["Placa", "Vehículo", "Conductor", "Tanqueos", "Galones", "Gasto", "$/galón promedio", "Km recorridos*"],
    ];
    const porVeh = {};
    validos.filter((t) => mesDe(t.fecha_tanqueo).startsWith(anio)).forEach((t) => { const s = (porVeh[t.placa] = porVeh[t.placa] || { gasto: 0, gal: 0, n: 0, km: [] }); s.gasto += Number(t.valor_total); if (esComb(t)) s.gal += Number(t.galones); s.n++; if (t.kilometraje) s.km.push(t.kilometraje); });
    S.vehiculos.forEach((v) => { const s = porVeh[v.placa]; if (!s) return; filas.push([v.placa, v.marca_modelo, nombreDe(v.conductor_id), s.n, s.gal, s.gasto, s.gal ? s.gasto / s.gal : 0, s.km.length > 1 ? Math.max(...s.km) - Math.min(...s.km) : null]); });
    filas.push(["* Diferencia entre el mayor y menor kilometraje registrado en el año"]);
    filas.push([]);
    filas.push(["Gasto mensual"]);
    filas.push(["Mes", "Tanqueos", "Galones", "Gasto"]);
    const porMes = {};
    validos.forEach((t) => { const m = mesDe(t.fecha_tanqueo); const s = (porMes[m] = porMes[m] || { n: 0, gal: 0, gasto: 0 }); s.n++; if (esComb(t)) s.gal += Number(t.galones); s.gasto += Number(t.valor_total); });
    Object.keys(porMes).sort().forEach((m) => filas.push([m, porMes[m].n, porMes[m].gal, porMes[m].gasto]));

    const ws = XLSX.utils.aoa_to_sheet(filas);
    ws["!cols"] = [{ wch: 42 }, { wch: 26 }, { wch: 24 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 16 }, { wch: 14 }];
    ws["B2"].z = FMT_FECHA_HORA;
    ["B5", "B6", "B7", "B8", "B11"].forEach((c) => { if (ws[c]) ws[c].z = FMT_COP; });
    if (ws["B9"]) ws["B9"].z = "0.00";
    // formatos de la tabla por vehículo y mensual
    for (let r = 14; r < filas.length; r++) {
      const e = ws[`E${r + 1}`], f = ws[`F${r + 1}`], g = ws[`G${r + 1}`], h = ws[`H${r + 1}`], c = ws[`C${r + 1}`], d = ws[`D${r + 1}`];
      if (e && e.t === "n") e.z = "0.00"; if (f && f.t === "n") f.z = FMT_COP; if (g && g.t === "n") g.z = FMT_COP; if (h && h.t === "n") h.z = "#,##0";
      // tabla mensual: C = galones, D = gasto
      if (c && c.t === "n" && !(f && f.t === "n")) c.z = "0.00"; if (d && d.t === "n" && !(f && f.t === "n")) d.z = FMT_COP;
    }
    return ws;
  }

  function hojaRecargas() {
    const ws = XLSX.utils.json_to_sheet(S.recargas.map((r) => ({ "Fecha": fechaSolo(r.fecha), "Valor": Number(r.valor), "Medio": r.medio || "", "Referencia": r.referencia || "", "Descripción": r.descripcion || "", "Registrado por": nombreDe(r.creado_por), "Registrado en": fechaExcel(r.creado_en) })));
    if (S.recargas.length) { const n = S.recargas.length + 1; XLSX.utils.sheet_add_aoa(ws, [["TOTAL", { f: `SUM(B2:B${n})` }]], { origin: n }); const c = ws[`B${n + 1}`]; if (c) c.z = FMT_COP; }
    estilizarHoja(ws, { "Fecha": FMT_FECHA, "Valor": FMT_COP, "Registrado en": FMT_FECHA_HORA }, [12, 14, 24, 18, 36, 22, 17]);
    return ws;
  }
  function hojaVehiculos() {
    const ws = XLSX.utils.json_to_sheet(S.vehiculos.map((v) => ({ "Placa": v.placa, "Tipo": v.tipo, "Marca / modelo": v.marca_modelo, "Año": v.anio, "Color": v.color || "", "Combustible habitual": v.combustible_predeterminado || "", "Conductor asignado": v.conductor_id ? nombreDe(v.conductor_id) : "", "Estado": v.activo ? "Activo" : "Inactivo",
      "Capacidad tanque (gal)": v.capacidad_tanque ?? null, "Rendimiento esperado (km/gal)": v.rendimiento_esperado ?? null,
      "Rendimiento real (km/gal)": S.alertas.rendimiento[v.placa] ? Number(S.alertas.rendimiento[v.placa].kmGalon.toFixed(2)) : null })));
    estilizarHoja(ws, { "Rendimiento real (km/gal)": "0.0", "Rendimiento esperado (km/gal)": "0.0", "Capacidad tanque (gal)": "0.0" }, [9, 12, 26, 6, 10, 20, 26, 10, 20, 26, 24]);
    return ws;
  }
  function hojaSeguros() {
    const filas = [];
    for (const v of S.vehiculos) for (const [tipo, nom] of TIPOS_SEGURO) {
      const s = seguroDe(v.placa, tipo), e = estadoSeguro(s);
      filas.push({ "Placa": v.placa, "Vehículo": v.marca_modelo, "Seguro": nom, "Aseguradora": s ? s.aseguradora || "" : "", "N° póliza": s ? s.numero_poliza || "" : "",
        "Inicio": s ? fechaSolo(s.fecha_inicio) : null, "Vencimiento": s ? fechaSolo(s.fecha_fin) : null, "Días restantes": e.dias, "Estado": e.texto,
        "Valor pagado": s && s.valor != null ? Number(s.valor) : null, "Archivo": s && s.archivo_path ? "Sí" : "No", "Observaciones": s ? s.observaciones || "" : "" });
    }
    const ws = XLSX.utils.json_to_sheet(filas.length ? filas : [{ "Placa": "", "Vehículo": "", "Seguro": "", "Vencimiento": "" }]);
    estilizarHoja(ws, { "Inicio": FMT_FECHA, "Vencimiento": FMT_FECHA, "Días restantes": "0", "Valor pagado": FMT_COP }, [9, 24, 12, 20, 16, 12, 12, 12, 24, 14, 8, 30]);
    return ws;
  }
  function hojaConductores() {
    const ws = XLSX.utils.json_to_sheet(S.perfiles.map((p) => ({ "Nombre": p.nombre, "Correo": p.email || "", "Teléfono": p.telefono || "", "Rol": p.rol, "Vehículos asignados": S.vehiculos.filter((v) => v.conductor_id === p.id).map((v) => v.placa).join(", "), "Estado": p.activo ? "Activo" : "Inactivo", "Creado": fechaExcel(p.creado_en) })));
    estilizarHoja(ws, { "Creado": FMT_FECHA }, [26, 30, 14, 10, 24, 10, 12]);
    return ws;
  }

  function hojaAuditoria() {
    const ws = XLSX.utils.json_to_sheet(S.auditoria.map((a) => ({ "Fecha": fechaExcel(a.fecha), "Usuario": a.usuario || "sistema", "Tabla": NOMBRE_TABLA[a.tabla] || a.tabla, "Operación": NOMBRE_OP[a.operacion] || a.operacion, "Registro": a.registro || "", "Detalle": detalleAud(a).replace(/<[^>]+>/g, "") })));
    estilizarHoja(ws, { "Fecha": FMT_FECHA_HORA }, [17, 24, 14, 13, 38, 90]);
    return ws;
  }

  function hojaRiesgo() {
    const r = S.riesgo || calcularRiesgo();
    const filas = (r ? r.vehiculos : []).map((v) => ({
      "Placa": v.placa, "Vehículo": v.vehiculo, "Conductor": v.conductor, "Tanqueos": v.tanqueos,
      "Galones comprados": Number(v.galones.toFixed(2)), "Gasto": Math.round(v.gasto), "Km recorridos": Math.round(v.km),
      "Km/galón real": v.rendimientoReal ? Number(v.rendimientoReal.toFixed(2)) : null,
      "Km/galón base": v.base ? Number(v.base.toFixed(2)) : null,
      "Origen de la base": { ficha: "Rendimiento esperado (concluyente)", historico: "Histórico anterior", propio: "Promedio propio (indicativo)" }[v.referencia],
      "Galones esperados": v.galonesTeoricos !== null ? Number(v.galonesTeoricos.toFixed(2)) : null,
      "Diferencia (gal)": v.diferenciaGal !== null ? Number(v.diferenciaGal.toFixed(2)) : null,
      "Diferencia %": v.diferenciaPct !== null ? Number(v.diferenciaPct.toFixed(1)) : null,
      "Pérdida estimada": Math.round(v.valorDiferencia),
      "Tanqueos con alerta": v.conAlerta, "Total alertas": v.nAlertas,
      "Índice de riesgo": v.indice, "Nivel": v.nivel.etiqueta,
    }));
    const ws = XLSX.utils.json_to_sheet(filas.length ? filas : [{ "Placa": "", "Vehículo": "", "Conductor": "" }]);
    estilizarHoja(ws, { "Gasto": FMT_COP, "Pérdida estimada": FMT_COP, "Galones comprados": "0.00", "Galones esperados": "0.00",
      "Diferencia (gal)": "0.00", "Diferencia %": '0.0"%"', "Km recorridos": "#,##0", "Km/galón real": "0.0", "Km/galón base": "0.0" },
      [9, 24, 24, 10, 18, 14, 14, 14, 14, 32, 18, 16, 12, 16, 18, 14, 16, 10]);
    return ws;
  }

  function hojaCasos() {
    const filas = S.casos.map((c) => ({
      "Abierto": fechaExcel(c.abierto_en), "Abierto por": nombreDe(c.abierto_por), "Placa": c.placa || "",
      "Conductor": c.conductor_id ? nombreDe(c.conductor_id) : "", "Origen": c.origen, "Motivo": c.descripcion,
      "Galones estimados": Number(c.galones_estimados) || 0, "Valor estimado": Math.round(c.valor_estimado || 0),
      "Estado": (ESTADOS_CASO[c.estado] || {}).etiqueta || c.estado, "Responsable": c.responsable_id ? nombreDe(c.responsable_id) : "",
      "Conclusión": c.conclusion || "", "Acción": c.accion || "", "Valor recuperado": Math.round(c.valor_recuperado || 0),
      "Cerrado": fechaExcel(c.cerrado_en),
    }));
    const ws = XLSX.utils.json_to_sheet(filas.length ? filas : [{ "Abierto": "", "Placa": "", "Motivo": "" }]);
    estilizarHoja(ws, { "Abierto": FMT_FECHA_HORA, "Cerrado": FMT_FECHA_HORA, "Valor estimado": FMT_COP, "Valor recuperado": FMT_COP, "Galones estimados": "0.00" },
      [17, 22, 9, 24, 10, 60, 18, 16, 20, 22, 50, 30, 18, 17]);
    return ws;
  }

  /** Informe de riesgo: balance, conductores y casos. */
  function exportarRiesgo() {
    if (!window.XLSX) { toast("No se pudo cargar el generador de Excel.", "error"); return; }
    const r = S.riesgo || calcularRiesgo();
    const wb = XLSX.utils.book_new();
    wb.Props = { Title: cfg.EMPRESA_CORTA + " · Informe de riesgo de combustible", Author: perfil.nombre, Company: cfg.EMPRESA, CreatedDate: new Date() };
    const t = r.totales;
    const resumen = [
      [cfg.EMPRESA + (cfg.NIT ? " · NIT " + cfg.NIT : "")],
      ["Informe de control de riesgo por pérdida de combustible"],
      ["Período", (r.periodo.desde || "desde el inicio") + " a " + (r.periodo.hasta || "hoy")],
      ["Generado", fechaExcel(new Date().toISOString())],
      [],
      ["Indicador", "Valor"],
      ["Combustible comprado (galones)", Number(t.galones.toFixed(2))],
      ["Gasto en combustible", Math.round(t.gastoCombustible ?? t.gasto)],
      ["Gasto en urea / otros insumos", Math.round(t.gastoOtros || 0)],
      ["Gasto del período", Math.round(t.gasto)],
      ["Kilómetros recorridos", Math.round(t.km)],
      ["Galones por encima de lo esperado", Number(t.galonesExceso.toFixed(2))],
      ["Pérdida estimada", Math.round(t.valorExceso)],
      ["Exceso sobre el consumo teórico (%)", Number(t.porcentajeExceso.toFixed(1))],
      ["Tanqueos con alerta", t.conAlerta],
      ["Vehículos en nivel alto o crítico", t.vehiculosEnRiesgo],
      ["Vehículos con balance concluyente", t.vehiculosConcluyentes + " de " + r.vehiculos.length],
      [],
      ["Nota metodológica"],
      ["El balance compara los galones comprados con los que el recorrido justifica, usando como referencia el"],
      ["rendimiento esperado del vehículo. Cuando ese dato no está registrado, se compara contra el propio"],
      ["histórico del vehículo: en ese caso el resultado detecta deterioro y es indicativo, no concluyente."],
      ["Las cifras son una herramienta de control y no constituyen prueba ni imputación de conducta."],
    ];
    const wsR = XLSX.utils.aoa_to_sheet(resumen);
    wsR["!cols"] = [{ wch: 48 }, { wch: 22 }];
    if (wsR["B4"]) wsR["B4"].z = FMT_FECHA_HORA;
    // Filas en pesos: gasto en combustible (8), en urea (9), total (10) y pérdida estimada (13)
    ["B8", "B9", "B10", "B13"].forEach((c) => { if (wsR[c]) wsR[c].z = FMT_COP; });
    XLSX.utils.book_append_sheet(wb, wsR, "Resumen de riesgo");
    XLSX.utils.book_append_sheet(wb, hojaRiesgo(), "Balance por vehículo");
    const wsC = XLSX.utils.json_to_sheet(r.conductores.map((c) => ({
      "Conductor": c.nombre, "Vehículos": c.placas.join(", "), "Tanqueos": c.tanqueos,
      "Galones": Number(c.galones.toFixed(2)), "Gasto": Math.round(c.gasto),
      "Tanqueos con alerta": c.conAlerta, "Exceso medio %": Number(c.excesoPct.toFixed(1)),
      "Índice de riesgo": c.indice, "Nivel": c.nivel.etiqueta,
    })));
    estilizarHoja(wsC, { "Gasto": FMT_COP, "Galones": "0.00", "Exceso medio %": '0.0"%"' }, [26, 28, 10, 12, 16, 18, 16, 16, 10]);
    XLSX.utils.book_append_sheet(wb, wsC, "Por conductor");
    XLSX.utils.book_append_sheet(wb, hojaCasos(), "Casos");
    XLSX.utils.book_append_sheet(wb, hojaTanqueos(S.tanqueos.filter((x) => (S.alertas.porId.get(x.id) || []).length)), "Tanqueos con alerta");
    XLSX.writeFile(wb, `Riesgo_${archivoEmpresa()}_${hoyISO()}.xlsx`);
    toast("Informe de riesgo generado", "success");
  }
  $("#btnExcelRiesgo").addEventListener("click", exportarRiesgo);

  function exportarExcel(soloFiltrados) {
    if (!window.XLSX) { toast("No se pudo cargar el generador de Excel. Verifica tu conexión.", "error"); return; }
    const wb = XLSX.utils.book_new();
    wb.Props = { Title: cfg.EMPRESA_CORTA + " · Control de combustible", Author: perfil.nombre, Company: cfg.EMPRESA, CreatedDate: new Date() };
    if (soloFiltrados) {
      XLSX.utils.book_append_sheet(wb, hojaTanqueos(tanqueosFiltrados()), "Tanqueos");
      XLSX.writeFile(wb, `Tanqueos_${archivoEmpresa()}_${hoyISO()}.xlsx`);
    } else {
      XLSX.utils.book_append_sheet(wb, hojaResumen(), "Resumen");
      XLSX.utils.book_append_sheet(wb, hojaTanqueos(S.tanqueos), "Tanqueos");
      XLSX.utils.book_append_sheet(wb, hojaRecargas(), "Recargas");
      XLSX.utils.book_append_sheet(wb, hojaVehiculos(), "Vehículos");
      if (S.segurosOk) XLSX.utils.book_append_sheet(wb, hojaSeguros(), "Seguros");
      XLSX.utils.book_append_sheet(wb, hojaConductores(), "Conductores");
      XLSX.utils.book_append_sheet(wb, hojaRiesgo(), "Riesgo");
      if (S.casosOk) XLSX.utils.book_append_sheet(wb, hojaCasos(), "Casos de riesgo");
      XLSX.utils.book_append_sheet(wb, hojaAuditoria(), "Auditoría");
      XLSX.writeFile(wb, `${archivoEmpresa()}_Combustible_${hoyISO()}.xlsx`);
    }
    toast("Excel generado con los datos actuales", "success");
  }
  $("#btnExcelTodo").addEventListener("click", () => exportarExcel(false));
  $("#btnExportar").addEventListener("click", () => exportarExcel(true));

  $("#btnExportarCSV").addEventListener("click", () => {
    const filas = [["Fecha tanqueo", "Número recibo", "Placa", "Vehículo", "Conductor", "Tipo combustible", "Galones", "Valor galón", "Valor total", "Kilometraje", "Estación", "Ciudad", "Estado", "Motivo rechazo", "Observaciones", "Origen datos", "Revisado por", "Fecha revisión", "Registrado en"]];
    tanqueosFiltrados().forEach((t) => filas.push([fmtFechaHora(t.fecha_tanqueo), t.numero_recibo, t.placa, vehiculoDe(t.placa).marca_modelo, nombreDe(t.conductor_id), t.tipo_combustible,
      String(t.galones).replace(".", ","), Math.round(t.valor_galon), Math.round(t.valor_total), t.kilometraje ?? "", t.estacion ?? "", t.ciudad ?? "", t.estado, t.motivo_rechazo ?? "", t.observaciones ?? "",
      t.origen === "ocr" ? "Lectura automática" : "Manual", t.revisado_por ? nombreDe(t.revisado_por) : "", t.revisado_en ? fmtFechaHora(t.revisado_en) : "", fmtFechaHora(t.creado_en)]));
    descargarCSV(`tanqueos_${archivoEmpresa().toLowerCase()}_${hoyISO()}.csv`, filas);
  });

  // ---------- Detalle / edición de un tanqueo ----------
  function formularioTanqueo(t) {
    const fechaLocal = t.fecha_tanqueo ? aDatetimeLocal(new Date(t.fecha_tanqueo)) : aDatetimeLocal();
    return `
      <div class="grid grid-2">
        <div class="field"><label>Fecha y hora *</label><input type="datetime-local" name="fecha_tanqueo" value="${fechaLocal}" required></div>
        <div class="field"><label>Número de recibo *</label><input type="text" name="numero_recibo" value="${escapeHtml(t.numero_recibo || "")}" required maxlength="40"></div>
        <div class="field"><label>Placa *</label><select name="placa" required>${opcPlacas(t.placa)}</select></div>
        <div class="field"><label>Conductor *</label><select name="conductor_id" required>${opcConductores(t.conductor_id, "Selecciona…")}</select></div>
        <div class="field"><label>Tipo de combustible *</label><select name="tipo_combustible">${opcTipos(t.tipo_combustible || "Diésel (ACPM)")}</select></div>
        <div class="field"><label>Kilometraje</label><input type="number" name="kilometraje" value="${t.kilometraje ?? ""}" min="0" step="1"></div>
        <div class="field"><label>Galones *</label><input type="number" name="galones" value="${t.galones ?? ""}" min="0.001" step="0.001" required></div>
        <div class="field"><label>Valor por galón (COP) *</label><input type="number" name="valor_galon" value="${t.valor_galon ? Math.round(t.valor_galon) : ""}" min="1" step="1" required></div>
        <div class="field"><label>Estación</label><input type="text" name="estacion" value="${escapeHtml(t.estacion || "")}" maxlength="80"></div>
        <div class="field"><label>Ciudad</label><input type="text" name="ciudad" value="${escapeHtml(t.ciudad || "")}" maxlength="60"></div>
      </div>
      <div class="field"><label>Observaciones</label><input type="text" name="observaciones" value="${escapeHtml(t.observaciones || "")}" maxlength="200"></div>
      <div class="total-box"><span>Valor total</span><span data-total>${fmtCOP(t.valor_total || 0)}</span></div>`;
  }
  function enlazarTotal(form) {
    const calc = () => { const g = parseFloat(form.galones.value) || 0, v = parseFloat(form.valor_galon.value) || 0; form.querySelector("[data-total]").textContent = fmtCOP(Math.round(g * v)); };
    form.galones.addEventListener("input", calc); form.valor_galon.addEventListener("input", calc);
  }
  function leerFormularioTanqueo(form) {
    return {
      fecha_tanqueo: new Date(form.fecha_tanqueo.value).toISOString(),
      numero_recibo: form.numero_recibo.value.trim(),
      placa: form.placa.value,
      conductor_id: form.conductor_id.value,
      tipo_combustible: form.tipo_combustible.value,
      galones: parseFloat(form.galones.value),
      valor_galon: parseFloat(form.valor_galon.value),
      kilometraje: form.kilometraje.value ? parseInt(form.kilometraje.value, 10) : null,
      estacion: form.estacion.value.trim() || null,
      ciudad: form.ciudad.value.trim() || null,
      observaciones: form.observaciones.value.trim() || null,
    };
  }

  async function abrirTanqueo(id) {
    const t = S.tanqueos.find((x) => x.id === id);
    if (!t) return;
    const modal = abrirModal(`
      <div class="modal-head">
        <div><h2>Recibo ${escapeHtml(t.numero_recibo)} · ${escapeHtml(t.placa)}</h2>
          <span class="badge ${t.estado}">${t.estado}</span>
          <span class="muted small"> · Enviado por ${escapeHtml(nombreDe(t.conductor_id))} el ${fmtFechaHora(t.creado_en)}</span>
          ${t.revisado_por ? `<span class="muted small"> · Revisado por ${escapeHtml(nombreDe(t.revisado_por))} el ${fmtFechaHora(t.revisado_en)}</span>` : ""}
          ${t.motivo_rechazo ? `<div class="small" style="color:var(--red)">Motivo de rechazo: ${escapeHtml(t.motivo_rechazo)}</div>` : ""}
        </div>
        <button class="close" data-cerrar aria-label="Cerrar">×</button>
      </div>
      ${(() => {
        const al = S.alertas.porId.get(t.id) || [];
        if (!al.length) return "";
        const nivel = KE_ALERTAS.nivelMaximo(al);
        const abierto = S.casos.find((c) => c.tanqueo_id === t.id && ABIERTOS.includes(c.estado));
        return `<div class="alert ${nivel === "alta" ? "error" : "warn"}" style="margin-bottom:.75rem">
          <strong>${nivel === "alta" ? "⛔" : "⚠️"} Este tanqueo requiere revisión</strong>
          <ul style="margin:.4rem 0 0;padding-left:1.2rem">${al.map((x) => `<li><strong>${x.etiqueta}:</strong> ${escapeHtml(x.texto)}</li>`).join("")}</ul>
          <div class="row between mt">
            <span class="small muted">Verifica la foto del recibo antes de aprobar.</span>
            ${abierto ? `<span class="badge pendiente">Caso de riesgo abierto</span>`
                      : `<button type="button" class="btn sm danger" data-abrir-caso="${t.id}">Abrir caso de riesgo</button>`}
          </div></div>`;
      })()}
      <div class="detalle">
        <div>
          <div class="foto-box" id="fotoBox"><span class="muted">${t.foto_path ? "Cargando foto…" : "Sin foto adjunta"}</span></div>
          <div class="row mt"><a id="linkFoto" class="btn sm" target="_blank" rel="noopener" hidden>Abrir foto en tamaño completo</a>
            ${t.origen === "ocr" ? `<span class="badge admin" title="Los datos fueron leídos automáticamente de la foto">🔎 Leído automáticamente</span>` : ""}</div>
          ${t.texto_ocr ? `<details class="mt"><summary>Texto reconocido en el recibo</summary><div class="ocr-texto mt">${escapeHtml(t.texto_ocr)}</div>
            ${t.campos_ocr ? `<div class="muted small mt">Valores leídos por la app: ${escapeHtml(Object.entries(t.campos_ocr).map(([k, v]) => `${k}=${v}`).join(" · "))}</div>` : ""}</details>` : ""}
        </div>
        <form id="formDetalle">${formularioTanqueo(t)}
          <div class="actions">
            ${t.estado !== "aprobado" ? `<button type="button" class="btn success" data-accion="aprobar">✓ Aprobar</button>` : ""}
            ${t.estado !== "rechazado" ? `<button type="button" class="btn danger" data-accion="rechazar">✗ Rechazar</button>` : ""}
            <button type="submit" class="btn primary">Guardar cambios</button>
            <button type="button" class="btn ghost" data-accion="eliminar">Eliminar</button>
          </div>
        </form>
      </div>`);

    const btnCaso = modal.querySelector("[data-abrir-caso]");
    if (btnCaso) btnCaso.addEventListener("click", () => {
      const al = S.alertas.porId.get(t.id) || [];
      const grave = al.slice().sort((a, b) => (KE_ALERTAS.TIPOS[b.tipo].peso || 1) - (KE_ALERTAS.TIPOS[a.tipo].peso || 1))[0];
      cerrarModal();
      abrirCaso(null, {
        tanqueo_id: t.id, placa: t.placa, conductor_id: t.conductor_id, origen: "alerta",
        tipo_alerta: grave ? grave.tipo : null,
        descripcion: `Recibo ${t.numero_recibo} del ${fmtFechaHora(t.fecha_tanqueo)} (${fmtNum(t.galones, 2)} gal · ${fmtCOP(t.valor_total)}).\n` +
          al.map((x) => `• ${x.etiqueta}: ${x.texto}`).join("\n"),
        valor_estimado: al.some((x) => x.tipo === "duplicado" || x.tipo === "aritmetica") ? Math.round(Number(t.valor_total) || 0) : 0,
      });
    });

    const form = modal.querySelector("#formDetalle");
    if (form && form.galones) enlazarTotal(form);

    if (t.foto_path) {
      const url = await urlFoto(t.foto_path);
      const box = modal.querySelector("#fotoBox");
      if (url) { box.innerHTML = `<img src="${url}" alt="Recibo">`; const a = modal.querySelector("#linkFoto"); a.href = url; a.hidden = false; }
      else box.innerHTML = `<span class="muted">No se pudo cargar la foto</span>`;
    }

    async function actualizar(cambios, msg) {
      const { error } = await sb.from("tanqueos").update(cambios).eq("id", id);
      if (error) { toast(mensajeError(error), "error"); return false; }
      toast(msg, "success"); cerrarModal(); await cargarTodo(); return true;
    }

    form.addEventListener("submit", async (e) => { e.preventDefault(); await actualizar(leerFormularioTanqueo(form), "Tanqueo actualizado"); });
    form.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-accion]"); if (!b) return;
      const ahora = new Date().toISOString();
      if (b.dataset.accion === "aprobar") {
        await actualizar({ ...leerFormularioTanqueo(form), estado: "aprobado", motivo_rechazo: null, revisado_por: perfil.id, revisado_en: ahora }, "Tanqueo aprobado");
      } else if (b.dataset.accion === "rechazar") {
        const motivo = prompt("Motivo del rechazo (el conductor lo verá):", t.motivo_rechazo || "");
        if (motivo === null) return;
        await actualizar({ estado: "rechazado", motivo_rechazo: motivo.trim() || "Sin motivo", revisado_por: perfil.id, revisado_en: ahora }, "Tanqueo rechazado");
      } else if (b.dataset.accion === "eliminar") {
        if (!confirm("¿Eliminar definitivamente este tanqueo y su foto? Esta acción no se puede deshacer.")) return;
        const { error } = await sb.from("tanqueos").delete().eq("id", id);
        if (error) { toast(mensajeError(error), "error"); return; }
        if (t.foto_path) await sb.storage.from(cfg.BUCKET_RECIBOS).remove([t.foto_path]);
        toast("Tanqueo eliminado", "success"); cerrarModal(); await cargarTodo();
      }
    });
  }

  // ---------- Registro manual por el administrador ----------
  $("#btnNuevoTanqueo").addEventListener("click", () => {
    const modal = abrirModal(`
      <div class="modal-head"><h2>Registrar tanqueo manualmente</h2><button class="close" data-cerrar aria-label="Cerrar">×</button></div>
      <p class="muted small">Úsalo cuando el conductor no pudo enviarlo desde su celular. Queda aprobado de inmediato.</p>
      <form id="formNuevo">${formularioTanqueo({})}
        <div class="field mt"><label>Foto del recibo (opcional)</label><input type="file" name="foto" accept="image/*"></div>
        <div class="actions"><button type="submit" class="btn primary">Guardar tanqueo</button><button type="button" class="btn" data-cerrar>Cancelar</button></div>
      </form>`);
    const form = modal.querySelector("#formNuevo");
    enlazarTotal(form);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = form.querySelector("[type=submit]"); btn.disabled = true;
      const datos = leerFormularioTanqueo(form);
      let foto_path = null;
      const file = form.foto.files[0];
      if (file) {
        try {
          const blob = await comprimirImagen(file);
          foto_path = `${perfil.id}/${Date.now()}_${datos.placa}.jpg`;
          const up = await sb.storage.from(cfg.BUCKET_RECIBOS).upload(foto_path, blob, { contentType: "image/jpeg" });
          if (up.error) throw up.error;
        } catch (err) { toast("Foto: " + mensajeError(err), "error"); btn.disabled = false; return; }
      }
      const { error } = await sb.from("tanqueos").insert({ ...datos, foto_path, estado: "aprobado", revisado_por: perfil.id, revisado_en: new Date().toISOString() });
      if (error) { toast(mensajeError(error), "error"); btn.disabled = false; return; }
      toast("Tanqueo registrado", "success"); cerrarModal(); await cargarTodo();
    });
  });

  // ============================================================
  //  RECARGAS
  // ============================================================
  $("#rMedio").innerHTML = cfg.MEDIOS_RECARGA.map((m) => `<option>${m}</option>`).join("");
  $("#rFecha").value = hoyISO();

  function renderRecargas() {
    const total = S.recargas.reduce((a, r) => a + Number(r.valor), 0);
    $("#totalRecargas").textContent = fmtCOP(total);
    $("#tablaRecargas").innerHTML = `<thead><tr><th>Fecha</th><th class="num">Valor</th><th>Medio</th><th>Referencia</th><th>Descripción</th><th>Registrado por</th><th></th></tr></thead><tbody>` +
      (S.recargas.length ? S.recargas.map((r) => `<tr>
        <td>${fmtFecha(r.fecha)}</td><td class="num"><strong>${fmtCOP(r.valor)}</strong></td><td>${escapeHtml(r.medio || "")}</td>
        <td>${escapeHtml(r.referencia || "")}</td><td>${escapeHtml(r.descripcion || "")}</td><td>${escapeHtml(nombreDe(r.creado_por))}</td>
        <td><button class="btn sm ghost" data-del-recarga="${r.id}">Eliminar</button></td></tr>`).join("")
      : `<tr><td colspan="7" class="muted center">Aún no hay recargas</td></tr>`) + `</tbody>`;
  }

  $("#formRecarga").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { error } = await sb.from("recargas").insert({
      fecha: $("#rFecha").value, valor: parseFloat($("#rValor").value), medio: $("#rMedio").value,
      referencia: $("#rReferencia").value.trim() || null, descripcion: $("#rDescripcion").value.trim() || null, creado_por: perfil.id,
    });
    if (error) { toast(mensajeError(error), "error"); return; }
    toast("Recarga guardada", "success");
    ["rValor", "rReferencia", "rDescripcion"].forEach((id) => ($("#" + id).value = ""));
    await cargarTodo();
  });

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-del-recarga]"); if (!b) return;
    if (!confirm("¿Eliminar esta recarga?")) return;
    const { error } = await sb.from("recargas").delete().eq("id", b.dataset.delRecarga);
    if (error) { toast(mensajeError(error), "error"); return; }
    toast("Recarga eliminada", "success"); await cargarTodo();
  });

  // ============================================================
  //  VEHÍCULOS
  // ============================================================
  function renderVehiculos() {
    const segCol = (v) => S.segurosOk ? TIPOS_SEGURO.map(([tipo, nom]) => { const e = estadoSeguro(seguroDe(v.placa, tipo)); return `<span class="badge ${e.clase}" data-seguro="${v.placa}|${tipo}" title="${nom}: ${escapeHtml(e.texto)}" style="cursor:pointer">${nom.split(" ")[0]}${e.urgencia === 2 ? " ✗" : e.urgencia === 1 ? " !" : e.dias === null ? " ?" : " ✓"}</span>`; }).join(" ") : "";
    $("#tablaVehiculos").innerHTML = `<thead><tr><th>Placa</th><th>Tipo</th><th>Marca / modelo</th><th>Año</th><th>Color</th><th>Combustible</th><th>Conductor asignado</th><th>Seguros</th><th>Estado</th></tr></thead><tbody>` +
      S.vehiculos.map((v) => `<tr class="clickable" data-placa="${v.placa}">
        <td><strong>${v.placa}</strong></td><td>${escapeHtml(v.tipo)}</td><td>${escapeHtml(v.marca_modelo)}</td><td>${v.anio ?? ""}</td><td>${escapeHtml(v.color || "")}</td>
        <td>${escapeHtml(v.combustible_predeterminado || "")}</td><td>${v.conductor_id ? escapeHtml(nombreDe(v.conductor_id)) : '<span class="muted">Sin asignar</span>'}</td>
        <td>${segCol(v)}</td>
        <td>${v.activo ? '<span class="badge aprobado">activo</span>' : '<span class="badge inactivo">inactivo</span>'}</td></tr>`).join("") + `</tbody>`;
  }
  document.addEventListener("click", (e) => { if (e.target.closest("[data-seguro]")) return; const tr = e.target.closest("#tablaVehiculos tr[data-placa]"); if (tr) abrirVehiculo(tr.dataset.placa); });

  // ============================================================
  //  SEGUROS: pestaña, modal y adjuntos
  // ============================================================
  function renderSeguros() {
    $("#msgSeguros").hidden = S.segurosOk;
    const b = $("#badgeSeguros");
    const alertas = S.segurosOk ? alertasSeguros() : [];
    b.textContent = alertas.length; b.hidden = !alertas.length;
    const filas = [];
    for (const v of S.vehiculos) for (const [tipo, nom] of TIPOS_SEGURO) {
      const s = seguroDe(v.placa, tipo), e = estadoSeguro(s);
      filas.push(`<tr class="clickable" data-seguro="${v.placa}|${tipo}">
        <td><strong>${v.placa}</strong>${v.activo ? "" : ' <span class="badge inactivo">inactivo</span>'}</td><td>${escapeHtml(v.marca_modelo)}</td><td>${nom}</td>
        <td>${s ? escapeHtml(s.aseguradora || "—") : '<span class="muted">—</span>'}</td><td>${s ? escapeHtml(s.numero_poliza || "—") : '<span class="muted">—</span>'}</td>
        <td>${s ? fmtFecha(s.fecha_fin) : '<span class="muted">—</span>'}</td>
        <td><span class="badge ${e.clase}">${escapeHtml(e.texto)}</span></td>
        <td>${s && s.archivo_path ? (s.archivo_tipo === "application/pdf" ? "📄" : "📷") : '<span class="muted">—</span>'}</td></tr>`);
    }
    $("#tablaSeguros").innerHTML = `<thead><tr><th>Placa</th><th>Vehículo</th><th>Seguro</th><th>Aseguradora</th><th>N° póliza</th><th>Vence</th><th>Estado</th><th>Archivo</th></tr></thead><tbody>` +
      (filas.length ? filas.join("") : `<tr><td colspan="8" class="muted center">Registra primero los vehículos</td></tr>`) + `</tbody>`;
  }
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-seguro]"); if (!el) return;
    e.preventDefault();
    if (!S.segurosOk) { mostrarTab("seguros"); return; }
    const [placa, tipo] = el.dataset.seguro.split("|"); abrirSeguro(placa, tipo);
  });

  async function urlSeguro(path) {
    if (!path) return null;
    const { data, error } = await sb.storage.from("seguros").createSignedUrl(path, 3600);
    if (error) { console.warn(error); return null; }
    return data.signedUrl;
  }

  function abrirSeguro(placa, tipo) {
    const v = vehiculoDe(placa), s = seguroDe(placa, tipo) || {}, e = estadoSeguro(s.id ? s : null);
    let archivoNuevo = null;
    const modal = abrirModal(`
      <div class="modal-head">
        <div><h2>${nombreSeguro(tipo)} · ${placa}</h2><span class="muted small">${escapeHtml(v.marca_modelo || "")}</span> <span class="badge ${e.clase}" id="segEstado">${escapeHtml(e.texto)}</span></div>
        <button class="close" data-cerrar aria-label="Cerrar">×</button>
      </div>
      <div class="detalle">
        <div>
          <div class="foto-box" id="segBox"><span class="muted">${s.archivo_path ? "Cargando archivo…" : "Sin archivo adjunto"}</span></div>
          <div class="row mt" style="flex-wrap:wrap;gap:.4rem">
            <a id="segLink" class="btn sm" target="_blank" rel="noopener" hidden>Abrir archivo</a>
            <label class="btn sm primary" style="cursor:pointer">📎 Adjuntar foto o PDF<input type="file" id="segArchivo" accept="image/*,application/pdf" hidden></label>
            <span class="muted small" id="segArchivoNombre"></span>
          </div>
          <p class="muted small mt">Foto de la carátula o el PDF de la póliza. Máximo 10 MB; las fotos se comprimen automáticamente.</p>
        </div>
        <form id="formSeguro">
          <div class="grid grid-2">
            <div class="field"><label>Fecha de vencimiento *</label><input name="fecha_fin" type="date" value="${s.fecha_fin || ""}" required></div>
            <div class="field"><label>Fecha de inicio</label><input name="fecha_inicio" type="date" value="${s.fecha_inicio || ""}"></div>
            <div class="field"><label>Aseguradora</label><input name="aseguradora" value="${escapeHtml(s.aseguradora || "")}" maxlength="60" placeholder="Ej: Sura, Bolívar, Axa Colpatria"></div>
            <div class="field"><label>N° póliza</label><input name="numero_poliza" value="${escapeHtml(s.numero_poliza || "")}" maxlength="40"></div>
            <div class="field"><label>Valor pagado (COP)</label><input name="valor" type="number" min="0" step="1" inputmode="numeric" value="${s.valor ?? ""}"></div>
            <div class="field" style="grid-column:1/-1"><label>Observaciones</label><input name="observaciones" value="${escapeHtml(s.observaciones || "")}" maxlength="200"></div>
          </div>
          <div class="actions">
            <button type="submit" class="btn primary" id="segGuardar">Guardar</button>
            ${s.id ? `<button type="button" class="btn ghost" data-accion="eliminar">Eliminar registro</button>` : ""}
            <button type="button" class="btn" data-cerrar>Cancelar</button>
          </div>
        </form>
      </div>`);

    const form = modal.querySelector("#formSeguro"), box = modal.querySelector("#segBox"), link = modal.querySelector("#segLink");
    const pintarArchivo = (url, tipoArchivo) => {
      if (!url) { box.innerHTML = `<span class="muted">No se pudo cargar el archivo</span>`; return; }
      box.innerHTML = tipoArchivo === "application/pdf" ? `<div class="center" style="padding:1.5rem"><div style="font-size:3rem">📄</div><div class="muted small">Documento PDF</div></div>` : `<img src="${url}" alt="${nombreSeguro(tipo)}">`;
      link.href = url; link.hidden = false;
    };
    if (s.archivo_path) urlSeguro(s.archivo_path).then((u) => pintarArchivo(u, s.archivo_tipo));

    form.fecha_fin.addEventListener("input", () => { const st = estadoSeguro({ fecha_fin: form.fecha_fin.value }); const b = modal.querySelector("#segEstado"); b.className = `badge ${st.clase}`; b.textContent = st.texto; });

    modal.querySelector("#segArchivo").addEventListener("change", async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      try {
        if (f.type === "application/pdf") { if (f.size > 10 * 1024 * 1024) { toast("El PDF supera 10 MB", "error"); return; } archivoNuevo = { blob: f, tipo: "application/pdf", ext: "pdf" }; }
        else { const blob = await comprimirImagen(f, 1800, 0.85); archivoNuevo = { blob, tipo: "image/jpeg", ext: "jpg" }; }
        modal.querySelector("#segArchivoNombre").textContent = `${f.name} · se guarda al pulsar Guardar`;
        pintarArchivo(URL.createObjectURL(archivoNuevo.blob), archivoNuevo.tipo); link.hidden = true;
      } catch (err) { toast(mensajeError(err), "error"); }
    });

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const btn = modal.querySelector("#segGuardar"); btn.disabled = true; btn.textContent = "Guardando…";
      try {
        const datos = {
          placa, tipo, fecha_fin: form.fecha_fin.value, fecha_inicio: form.fecha_inicio.value || null,
          aseguradora: form.aseguradora.value.trim() || null, numero_poliza: form.numero_poliza.value.trim() || null,
          valor: form.valor.value ? Number(form.valor.value) : null, observaciones: form.observaciones.value.trim() || null, creado_por: perfil.id,
        };
        if (archivoNuevo) {
          const path = `${placa}/${tipo}-${Date.now()}.${archivoNuevo.ext}`;
          const { error: eUp } = await sb.storage.from("seguros").upload(path, archivoNuevo.blob, { contentType: archivoNuevo.tipo, upsert: false });
          if (eUp) throw eUp;
          datos.archivo_path = path; datos.archivo_tipo = archivoNuevo.tipo;
        }
        const { error } = await sb.from("seguros").upsert(datos, { onConflict: "placa,tipo" });
        if (error) throw error;
        if (archivoNuevo && s.archivo_path) await sb.storage.from("seguros").remove([s.archivo_path]);
        toast(`${nombreSeguro(tipo)} de ${placa} guardado`, "success"); cerrarModal(); await cargarTodo();
      } catch (err) { toast(mensajeError(err), "error"); btn.disabled = false; btn.textContent = "Guardar"; }
    });

    form.addEventListener("click", async (ev) => {
      if (!ev.target.closest("[data-accion=eliminar]")) return;
      if (!confirm(`¿Eliminar el registro de ${nombreSeguro(tipo)} de ${placa} y su archivo?`)) return;
      const { error } = await sb.from("seguros").delete().eq("id", s.id);
      if (error) { toast(mensajeError(error), "error"); return; }
      if (s.archivo_path) await sb.storage.from("seguros").remove([s.archivo_path]);
      toast("Registro eliminado", "success"); cerrarModal(); await cargarTodo();
    });
  }
  $("#btnNuevoVehiculo").addEventListener("click", () => abrirVehiculo(null));

  function abrirVehiculo(placa) {
    const v = placa ? vehiculoDe(placa) : { activo: true, tipo: "Camioneta", combustible_predeterminado: "Diésel (ACPM)" };
    const modal = abrirModal(`
      <div class="modal-head"><h2>${placa ? "Editar vehículo " + placa : "Nuevo vehículo"}</h2><button class="close" data-cerrar aria-label="Cerrar">×</button></div>
      <form id="formVeh">
        <div class="grid grid-2">
          <div class="field"><label>Placa *</label><input name="placa" value="${escapeHtml(v.placa || "")}" required maxlength="10" style="text-transform:uppercase" ${placa ? "readonly" : ""}></div>
          <div class="field"><label>Tipo *</label><select name="tipo">${opciones(["Camioneta", "Automóvil", "Camión", "Motocicleta", "Otro"].map((x) => ({ value: x, label: x })), v.tipo)}</select></div>
          <div class="field"><label>Marca / modelo *</label><input name="marca_modelo" value="${escapeHtml(v.marca_modelo || "")}" required maxlength="60"></div>
          <div class="field"><label>Año</label><input name="anio" type="number" value="${v.anio ?? ""}" min="1990" max="2100"></div>
          <div class="field"><label>Color</label><input name="color" value="${escapeHtml(v.color || "")}" maxlength="30"></div>
          <div class="field"><label>Combustible habitual</label><select name="combustible_predeterminado">${opcTipos(v.combustible_predeterminado)}</select></div>
          <div class="field"><label>Conductor asignado</label><select name="conductor_id">${opcConductores(v.conductor_id, "Sin asignar")}</select></div>
          <div class="field"><label>Estado</label><select name="activo">${opciones([{ value: "true", label: "Activo" }, { value: "false", label: "Inactivo" }], String(v.activo))}</select></div>
          <div class="field"><label>Capacidad del tanque (galones)</label><input name="capacidad_tanque" type="number" step="0.1" min="0" value="${v.capacidad_tanque ?? ""}" placeholder="Ej: 21"></div>
          <div class="field"><label>Rendimiento esperado (km/galón)</label><input name="rendimiento_esperado" type="number" step="0.1" min="0" value="${v.rendimiento_esperado ?? ""}" placeholder="Se calcula solo si se deja vacío"></div>
        </div>
        <p class="muted small">Estos dos datos activan las alertas de consumo: avisan si un tanqueo supera lo que cabe en el tanque o si el rendimiento cae de forma anormal.</p>
        <div class="actions">
          <button type="submit" class="btn primary">Guardar</button>
          ${placa ? `<button type="button" class="btn ghost" data-accion="eliminar">Eliminar</button>` : ""}
          <button type="button" class="btn" data-cerrar>Cancelar</button>
        </div>
      </form>`);
    const form = modal.querySelector("#formVeh");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const datos = {
        placa: form.placa.value.trim().toUpperCase().replace(/\s+/g, ""), tipo: form.tipo.value, marca_modelo: form.marca_modelo.value.trim(),
        anio: form.anio.value ? parseInt(form.anio.value, 10) : null, color: form.color.value.trim() || null,
        combustible_predeterminado: form.combustible_predeterminado.value, conductor_id: form.conductor_id.value || null, activo: form.activo.value === "true",
        capacidad_tanque: form.capacidad_tanque.value ? parseFloat(form.capacidad_tanque.value) : null,
        rendimiento_esperado: form.rendimiento_esperado.value ? parseFloat(form.rendimiento_esperado.value) : null,
      };
      const { error } = await sb.from("vehiculos").upsert(datos, { onConflict: "placa" });
      if (error) { toast(mensajeError(error), "error"); return; }
      toast("Vehículo guardado", "success"); cerrarModal(); await cargarTodo();
    });
    form.addEventListener("click", async (e) => {
      if (!e.target.closest("[data-accion=eliminar]")) return;
      if (!confirm(`¿Eliminar el vehículo ${placa}? Si tiene tanqueos registrados, mejor márcalo como inactivo.`)) return;
      const { error } = await sb.from("vehiculos").delete().eq("placa", placa);
      if (error) { toast(/foreign key/i.test(error.message) ? "No se puede eliminar: tiene tanqueos asociados. Márcalo como inactivo." : mensajeError(error), "error"); return; }
      toast("Vehículo eliminado", "success"); cerrarModal(); await cargarTodo();
    });
  }

  // ============================================================
  //  CONDUCTORES / USUARIOS
  // ============================================================
  function renderConductores() {
    const sel = $("#cVehiculo"); const v0 = sel.value;
    sel.innerHTML = `<option value="">Sin asignar</option>` + S.vehiculos.filter((v) => v.activo).map((v) => `<option value="${v.placa}">${v.placa} · ${escapeHtml(v.marca_modelo)}${v.conductor_id ? " (actual: " + escapeHtml(nombreDe(v.conductor_id)) + ")" : ""}</option>`).join("");
    sel.value = v0;
    $("#tablaConductores").innerHTML = `<thead><tr><th>Nombre</th><th>Cédula</th><th>Correo</th><th>Teléfono</th><th>Rol</th><th>Vehículos asignados</th><th>Estado</th><th>Creado</th></tr></thead><tbody>` +
      S.perfiles.map((p) => `<tr class="clickable" data-uid="${p.id}">
        <td><strong>${escapeHtml(p.nombre)}</strong></td><td>${escapeHtml(p.cedula || "")}</td><td>${KE.esCorreoConductor(p.email) ? '<span class="muted">(ingresa con cédula)</span>' : escapeHtml(p.email || "")}</td><td>${escapeHtml(p.telefono || "")}</td>
        <td><span class="badge ${p.rol}">${p.rol}</span></td>
        <td>${S.vehiculos.filter((v) => v.conductor_id === p.id).map((v) => v.placa).join(", ") || '<span class="muted">—</span>'}</td>
        <td>${p.activo ? '<span class="badge aprobado">activo</span>' : '<span class="badge inactivo">inactivo</span>'}</td>
        <td>${fmtFecha(p.creado_en)}</td></tr>`).join("") + `</tbody>`;
  }
  document.addEventListener("click", (e) => { const tr = e.target.closest("#tablaConductores tr[data-uid]"); if (tr) abrirConductor(tr.dataset.uid); });

  function abrirConductor(uid) {
    const p = S.perfiles.find((x) => x.id === uid); if (!p) return;
    const esYo = uid === perfil.id;
    const modal = abrirModal(`
      <div class="modal-head"><h2>Editar usuario</h2><button class="close" data-cerrar aria-label="Cerrar">×</button></div>
      <form id="formCond">
        <div class="grid grid-2">
          <div class="field"><label>Nombre completo *</label><input name="nombre" value="${escapeHtml(p.nombre)}" required maxlength="80"></div>
          <div class="field"><label>Correo</label><input value="${escapeHtml(p.email || "")}" readonly></div>
          <div class="field"><label>Teléfono</label><input name="telefono" value="${escapeHtml(p.telefono || "")}" maxlength="20"></div>
          <div class="field"><label>Rol</label><select name="rol" ${esYo ? "disabled" : ""}>${opciones([{ value: "conductor", label: "Conductor (solo envía recibos)" }, { value: "auditor", label: "Auditor (solo consulta)" }, { value: "admin", label: "Administrador (acceso total)" }], p.rol)}</select></div>
          <div class="field"><label>Estado</label><select name="activo" ${esYo ? "disabled" : ""}>${opciones([{ value: "true", label: "Activo" }, { value: "false", label: "Inactivo (no puede ingresar)" }], String(p.activo))}</select></div>
        </div>
        ${esYo ? `<p class="muted small">No puedes cambiar tu propio rol ni desactivarte.</p>` : ""}
        ${p.cedula ? `<p class="muted small">Ingresa con la cédula <strong>${escapeHtml(p.cedula)}</strong>. Si olvidó la contraseña, asígnale una nueva con el botón 🔑.</p>` : `<p class="muted small">Para cambiar la contraseña de un usuario con correo: Supabase → Authentication → Users.</p>`}
        <div class="actions">
          <button type="submit" class="btn primary">Guardar</button>
          ${!esYo ? `<button type="button" class="btn" data-accion="clave">🔑 Nueva contraseña</button>` : ""}
          <button type="button" class="btn" data-cerrar>Cancelar</button>
        </div>
      </form>`);
    const form = modal.querySelector("#formCond");
    form.addEventListener("click", async (e) => {
      if (!e.target.closest("[data-accion=clave]")) return;
      const clave = prompt(`Nueva contraseña para ${p.nombre} (mínimo 8 caracteres):`);
      if (clave === null) return;
      if (clave.trim().length < 8) { toast("La contraseña debe tener al menos 8 caracteres", "error"); return; }
      const { error } = await sb.rpc("admin_restablecer_clave", { p_uid: uid, p_clave: clave.trim() });
      if (error) { toast(mensajeError(error), "error"); return; }
      toast(`Contraseña actualizada para ${p.nombre}`, "success");
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const cambios = { nombre: form.nombre.value.trim(), telefono: form.telefono.value.trim() || null };
      if (!esYo) { cambios.rol = form.rol.value; cambios.activo = form.activo.value === "true"; }
      const { error } = await sb.from("perfiles").update(cambios).eq("id", uid);
      if (error) { toast(mensajeError(error), "error"); return; }
      toast("Usuario actualizado", "success"); cerrarModal(); await cargarTodo();
    });
  }

  // ============================================================
  //  CREAR CONDUCTOR desde la app (cuenta técnica cedula@dominio)
  //  Se usa un segundo cliente de Supabase sin sesión persistente para que
  //  el registro del conductor no reemplace la sesión del administrador.
  // ============================================================
  const sbRegistro = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  function mostrarMsgConductor(texto, tipo) { const el = $("#msgConductor"); el.innerHTML = texto; el.className = `alert ${tipo}`; el.hidden = !texto; }

  // ---------- Usuarios del panel: administrador o auditor (ingresan con correo) ----------
  const msgUsuario = (texto, tipo) => { const el = $("#msgUsuario"); el.innerHTML = texto; el.className = `alert ${tipo}`; el.hidden = !texto; };
  const formPanel = $("#formUsuarioPanel");
  if (formPanel) formPanel.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nombre = $("#uNombre").value.trim(), correo = $("#uCorreo").value.trim().toLowerCase();
    const rol = $("#uRol").value, clave = $("#uClave").value;
    if (clave.length < 8) { msgUsuario("La contraseña debe tener al menos 8 caracteres.", "error"); return; }
    if (S.perfiles.some((p) => (p.email || "").toLowerCase() === correo)) { msgUsuario("Ya existe un usuario con ese correo.", "error"); return; }
    const btn = $("#btnCrearUsuario"); btn.disabled = true; btn.textContent = "Creando…"; msgUsuario("");

    const reg = await sbRegistro.auth.signUp({ email: correo, password: clave, options: { data: { nombre } } });
    if (reg.error) { msgUsuario(mensajeError(reg.error), "error"); btn.disabled = false; btn.textContent = "+ Crear usuario"; return; }
    const nuevo = reg.data && reg.data.user;
    if (!nuevo || (nuevo.identities && nuevo.identities.length === 0)) {
      msgUsuario("Ya existe una cuenta con ese correo.", "error"); btn.disabled = false; btn.textContent = "+ Crear usuario"; return;
    }
    // La cuenta nace inactiva por seguridad: el administrador le asigna rol y la activa.
    const up = await sb.from("perfiles").update({ nombre, rol, activo: true }).eq("id", nuevo.id);
    if (up.error) {
      msgUsuario("La cuenta se creó pero no se pudo activar: " + mensajeError(up.error) +
        "<br>¿Ejecutaste <code>supabase/producto.sql</code>? Ahí se habilita el rol auditor.", "warn");
    } else {
      msgUsuario(`✅ Usuario <strong>${escapeHtml(nombre)}</strong> creado como <strong>${rol === "admin" ? "administrador" : "auditor"}</strong>. ` +
        `Ingresa con el correo <strong>${escapeHtml(correo)}</strong> y la contraseña que definiste. Pídele que la cambie al entrar.`, "info");
      formPanel.reset();
    }
    btn.disabled = false; btn.textContent = "+ Crear usuario";
    await cargarTodo();
  });

  $("#formConductor").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nombre = $("#cNombre").value.trim(), cedula = $("#cCedula").value.trim(), telefono = $("#cTelefono").value.trim() || null;
    const clave = $("#cClave").value, placa = $("#cVehiculo").value;
    if (!KE.esCedula(cedula)) { mostrarMsgConductor("La cédula debe tener solo números (5 a 15 dígitos).", "error"); return; }
    if (clave.length < 8) { mostrarMsgConductor("La contraseña debe tener al menos 8 caracteres.", "error"); return; }
    if (S.perfiles.some((p) => p.cedula === cedula)) { mostrarMsgConductor("Ya existe un conductor con esa cédula.", "error"); return; }
    const btn = $("#btnCrearConductor"); btn.disabled = true; btn.textContent = "Creando…"; mostrarMsgConductor("");

    // 1) autorizar la cédula (solo el admin puede)
    const aut = await sb.from("conductores_autorizados").upsert({ cedula, nombre, telefono, creado_por: perfil.id }, { onConflict: "cedula" });
    if (aut.error) { mostrarMsgConductor(mensajeError(aut.error), "error"); btn.disabled = false; btn.textContent = "+ Crear conductor"; return; }

    // 2) crear la cuenta técnica
    const email = KE.aCorreoUsuario(cedula);
    const reg = await sbRegistro.auth.signUp({ email, password: clave, options: { data: { nombre, cedula } } });
    if (reg.error) {
      mostrarMsgConductor(mensajeError(reg.error), "error");
      btn.disabled = false; btn.textContent = "+ Crear conductor"; return;
    }
    if (reg.data && reg.data.user && !reg.data.session && reg.data.user.identities && reg.data.user.identities.length === 0) {
      mostrarMsgConductor("Ya existe una cuenta con esa cédula.", "error"); btn.disabled = false; btn.textContent = "+ Crear conductor"; return;
    }
    // 3) asignar vehículo (opcional)
    let avisoVeh = "";
    if (placa && reg.data.user) {
      const up = await sb.from("vehiculos").update({ conductor_id: reg.data.user.id }).eq("placa", placa);
      avisoVeh = up.error ? `<br>No se pudo asignar el vehículo: ${escapeHtml(mensajeError(up.error))}` : `<br>Vehículo asignado: <strong>${placa}</strong>.`;
    }
    mostrarMsgConductor(`✅ Conductor <strong>${escapeHtml(nombre)}</strong> creado. Ingresa a la app con la cédula <strong>${cedula}</strong> y la contraseña <strong>${escapeHtml(clave)}</strong>.${avisoVeh}` +
      `<br><button type="button" class="btn sm mt" data-msg-conductor="${escapeHtml(nombre)}|${cedula}|${escapeHtml(clave)}">📲 Copiar mensaje para enviarle</button>`, "info");
    $("#formConductor").reset();
    btn.disabled = false; btn.textContent = "+ Crear conductor";
    await cargarTodo();
  });

  function textoInstrucciones(nombre, cedula, clave) {
    const url = cfg.URL_APP || location.origin + location.pathname.replace(/admin\.html$/, "");
    return `Hola ${nombre}, esta es la app de ${cfg.EMPRESA_CORTA} para registrar los tanqueos de combustible.\n\n` +
      `1. Abre este enlace en tu celular: ${url}\n` +
      `2. Instálala: Android/Chrome → menú ⋮ → "Instalar aplicación" · iPhone/Safari → Compartir → "Añadir a pantalla de inicio".\n` +
      `3. Ingresa con tu cédula ${cedula}` + (clave ? ` y la contraseña: ${clave}` : " y la contraseña que te asignaron") + `.\n` +
      `4. Cada vez que tanquees: toca "Tomar foto del recibo", revisa los datos que la app lee y presiona "Enviar al administrador".\n\n` +
      `Puedes activar el ingreso con huella cuando la app te lo pregunte.`;
  }
  async function compartirTexto(texto) {
    if (navigator.share) { try { await navigator.share({ title: "App de combustible · " + cfg.EMPRESA_CORTA, text: texto }); return; } catch (e) { if (e.name === "AbortError") return; } }
    try { await navigator.clipboard.writeText(texto); toast("Mensaje copiado. Pégalo en WhatsApp.", "success"); }
    catch { prompt("Copia este mensaje:", texto); }
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-msg-conductor]"); if (!b) return;
    const [nombre, cedula, clave] = b.dataset.msgConductor.split("|");
    compartirTexto(textoInstrucciones(nombre, cedula, clave));
  });
  $("#btnCompartir").addEventListener("click", () => compartirTexto(textoInstrucciones("", "(tu cédula)", "").replace("Hola , ", "Hola, ")));

  // ============================================================
  //  CONTROL DE RIESGO POR PÉRDIDA DE COMBUSTIBLE
  // ============================================================
  const ESTADOS_CASO = {
    abierto:     { etiqueta: "Abierto",            clase: "pendiente" },
    en_revision: { etiqueta: "En revisión",        clase: "pendiente" },
    justificado: { etiqueta: "Justificado",        clase: "aprobado" },
    confirmado:  { etiqueta: "Pérdida confirmada", clase: "rechazado" },
    descartado:  { etiqueta: "Descartado",         clase: "conductor" },
  };
  const ABIERTOS = ["abierto", "en_revision"];

  function periodoRiesgo() {
    const dias = $("#rgPeriodo").value;
    let desde = $("#rgDesde").value || null, hasta = $("#rgHasta").value || null;
    if (dias && !desde && !hasta) {
      const d = new Date(); d.setDate(d.getDate() - Number(dias));
      desde = d.toISOString().slice(0, 10);
    }
    return { desde, hasta };
  }

  function calcularRiesgo() {
    if (!window.KE_RIESGO) return null;
    S.riesgo = KE_RIESGO.analizar(S.tanqueos, S.vehiculos, S.perfiles, S.alertas, periodoRiesgo());
    return S.riesgo;
  }

  const nivelBadge = (n) => `<span class="badge alerta-${n.color}">${n.etiqueta}</span>`;
  const barraIndice = (v) => {
    const d = v.desglose;
    const detalle = d ? `Alertas ${d.alertas} + Balance ${d.balance} + Rendimiento ${d.rendimiento}` : `Índice de riesgo ${v.indice} de 100`;
    return `<div class="indice-barra" title="${detalle}">
      <div class="relleno nivel-${v.nivel.clave}" style="width:${Math.min(100, v.indice)}%"></div><span>${v.indice}</span></div>`;
  };

  function renderRiesgo() {
    const r = calcularRiesgo();
    if (!r) return;
    const t = r.totales;

    $("#rgKpis").innerHTML = `
      <div class="kpi ${t.valorExceso > 0 ? "red" : "green"}"><div class="label">Pérdida estimada</div><div class="value">${fmtCOP(t.valorExceso)}</div><div class="sub">${fmtNum(t.galonesExceso, 1)} galones de más</div></div>
      <div class="kpi"><div class="label">Combustible comprado</div><div class="value">${fmtNum(t.galones, 0)} gal</div><div class="sub">${fmtCOP(t.gastoCombustible ?? t.gasto)} · ${fmtNum(t.km, 0)} km${t.gastoOtros ? ` · + ${fmtCOP(t.gastoOtros)} en urea` : ""}</div></div>
      <div class="kpi ${t.porcentajeExceso > 10 ? "red" : t.porcentajeExceso > 5 ? "amber" : "green"}"><div class="label">Exceso sobre lo esperado</div><div class="value">${fmtNum(t.porcentajeExceso, 1)} %</div><div class="sub">sobre el consumo teórico</div></div>
      <div class="kpi ${t.vehiculosEnRiesgo ? "red" : "green"}"><div class="label">Vehículos en riesgo</div><div class="value">${t.vehiculosEnRiesgo}</div><div class="sub">de ${r.vehiculos.length} con movimiento</div></div>
      <div class="kpi ${casosAbiertos().length ? "amber" : "green"}"><div class="label">Casos por resolver</div><div class="value">${casosAbiertos().length}</div><div class="sub">${fmtCOP(casosAbiertos().reduce((a, c) => a + Number(c.valor_estimado || 0), 0))} en revisión</div></div>`;

    // Aviso metodológico honesto
    const sinFicha = r.vehiculos.filter((v) => v.referencia !== "ficha");
    const aviso = $("#rgMetodo");
    if (sinFicha.length) {
      aviso.innerHTML = `<strong>Cómo leer estas cifras:</strong> ${sinFicha.length} de ${r.vehiculos.length} vehículos
        (${escapeHtml(sinFicha.map((v) => v.placa).join(", "))}) no tienen registrado su <strong>rendimiento esperado</strong>,
        así que se comparan contra su propio histórico. Eso detecta <em>deterioro</em>, no el nivel real de pérdida.
        Para que el balance sea concluyente, registra el rendimiento esperado en <strong>Vehículos</strong>
        (ficha técnica o una medición controlada con tanque lleno).`;
      aviso.hidden = false;
    } else aviso.hidden = true;

    // ---- Tabla por vehículo ----
    $("#tablaRiesgoVeh").innerHTML = `<thead><tr>
        <th>Placa</th><th>Conductor</th><th class="num">Tanqueos</th><th class="num">Galones</th><th class="num">Km</th>
        <th class="num">Km/gal real</th><th class="num">Km/gal base</th><th class="num">Galones esperados</th>
        <th class="num">Diferencia</th><th class="num">%</th><th class="num">Valor</th><th class="num">Alertas</th><th>Índice</th><th></th>
      </tr></thead><tbody>` +
      (r.vehiculos.length ? r.vehiculos.map((v) => {
        const sobra = v.diferenciaGal !== null && v.diferenciaGal > 0;
        return `<tr class="clickable" data-riesgo-veh="${v.placa}">
          <td><strong>${v.placa}</strong><br><span class="muted small">${escapeHtml(v.vehiculo)}</span></td>
          <td>${escapeHtml(v.conductor)}</td>
          <td class="num">${v.tanqueos}</td>
          <td class="num">${fmtNum(v.galones, 1)}</td>
          <td class="num">${fmtNum(v.km, 0)}</td>
          <td class="num">${v.rendimientoReal ? fmtNum(v.rendimientoReal, 1) : "—"}</td>
          <td class="num" title="${KE_RIESGO.EXPLICA_REFERENCIA[v.referencia]}">${v.base ? fmtNum(v.base, 1) : "—"} ${v.referencia === "ficha" ? "✓" : "~"}</td>
          <td class="num">${v.galonesTeoricos !== null ? fmtNum(v.galonesTeoricos, 1) : "—"}</td>
          <td class="num" ${sobra ? 'style="color:var(--red);font-weight:700"' : ""}>${v.diferenciaGal !== null ? (v.diferenciaGal > 0 ? "+" : "") + fmtNum(v.diferenciaGal, 1) : "—"}</td>
          <td class="num" ${sobra ? 'style="color:var(--red)"' : ""}>${v.diferenciaPct !== null ? (v.diferenciaPct > 0 ? "+" : "") + fmtNum(v.diferenciaPct, 1) + " %" : "—"}</td>
          <td class="num">${v.valorDiferencia > 0 ? `<strong style="color:var(--red)">${fmtCOP(v.valorDiferencia)}</strong>` : "—"}</td>
          <td class="num">${v.nAlertas ? `<span class="badge alerta-alta">${v.nAlertas}</span>` : '<span class="muted">—</span>'}</td>
          <td>${barraIndice(v)} ${nivelBadge(v.nivel)}</td>
          <td><button class="btn sm" data-caso-veh="${v.placa}">Abrir caso</button></td></tr>`;
      }).join("")
      : `<tr><td colspan="14" class="muted center">Sin movimiento en el período</td></tr>`) + `</tbody>`;

    // ---- Tabla por conductor ----
    $("#tablaRiesgoCond").innerHTML = `<thead><tr>
        <th>Conductor</th><th>Vehículos</th><th class="num">Tanqueos</th><th class="num">Galones</th><th class="num">Gasto</th>
        <th class="num">Con alerta</th><th class="num">Exceso medio</th><th>Índice</th></tr></thead><tbody>` +
      (r.conductores.length ? r.conductores.map((c) => `<tr>
          <td><strong>${escapeHtml(c.nombre)}</strong></td>
          <td class="small">${escapeHtml(c.placas.join(", "))}</td>
          <td class="num">${c.tanqueos}</td>
          <td class="num">${fmtNum(c.galones, 1)}</td>
          <td class="num">${fmtCOP(c.gasto)}</td>
          <td class="num">${c.conAlerta ? `${c.conAlerta} <span class="muted">(${fmtNum(c.conAlerta / c.tanqueos * 100, 0)} %)</span>` : '<span class="muted">—</span>'}</td>
          <td class="num" ${c.excesoPct > 5 ? 'style="color:var(--red)"' : ""}>${fmtNum(c.excesoPct, 1)} %</td>
          <td>${barraIndice(c)} ${nivelBadge(c.nivel)}</td></tr>`).join("")
      : `<tr><td colspan="8" class="muted center">Sin movimiento en el período</td></tr>`) + `</tbody>`;

    renderCasos();
  }
  ["rgDesde", "rgHasta", "rgPeriodo"].forEach((id) => { const el = $("#" + id); if (el) el.addEventListener("input", renderRiesgo); });

  // ---------- Casos de investigación ----------
  const casosAbiertos = () => S.casos.filter((c) => ABIERTOS.includes(c.estado));

  function renderCasos() {
    const f = $("#rgEstadoCaso").value;
    const lista = S.casos.filter((c) => !f || (f === "abiertos" ? ABIERTOS.includes(c.estado) : c.estado === f));
    const b = $("#badgeCasos"); b.textContent = casosAbiertos().length; b.hidden = !casosAbiertos().length;

    $("#tablaCasos").innerHTML = `<thead><tr><th>Abierto</th><th>Placa</th><th>Conductor</th><th>Motivo</th>
        <th class="num">Valor estimado</th><th class="num">Recuperado</th><th>Estado</th><th>Conclusión</th></tr></thead><tbody>` +
      (lista.length ? lista.map((c) => {
        const e = ESTADOS_CASO[c.estado] || ESTADOS_CASO.abierto;
        return `<tr class="clickable" data-caso="${c.id}">
          <td>${fmtFecha(c.abierto_en)}<br><span class="muted small">${escapeHtml(nombreDe(c.abierto_por))}</span></td>
          <td><strong>${escapeHtml(c.placa || "—")}</strong></td>
          <td>${escapeHtml(c.conductor_id ? nombreDe(c.conductor_id) : "—")}</td>
          <td class="small" style="white-space:normal;min-width:280px">${escapeHtml(c.descripcion)}</td>
          <td class="num">${fmtCOP(c.valor_estimado)}</td>
          <td class="num">${Number(c.valor_recuperado) ? `<strong style="color:var(--green)">${fmtCOP(c.valor_recuperado)}</strong>` : "—"}</td>
          <td><span class="badge ${e.clase}">${e.etiqueta}</span></td>
          <td class="small" style="white-space:normal;min-width:200px">${escapeHtml(c.conclusion || "")}</td></tr>`;
      }).join("")
      : `<tr><td colspan="8" class="muted center">${S.casosOk ? "No hay casos con ese filtro" : "Ejecuta supabase/riesgo.sql para habilitar los casos"}</td></tr>`) + `</tbody>`;
  }
  $("#rgEstadoCaso").addEventListener("input", renderCasos);

  /** Abre el formulario de un caso: nuevo (datos previos) o existente. */
  function abrirCaso(caso, previo) {
    const c = caso || Object.assign({ estado: "abierto", origen: "manual", valor_estimado: 0, galones_estimados: 0, valor_recuperado: 0 }, previo || {});
    const esNuevo = !caso;
    const modal = abrirModal(`
      <div class="modal-head">
        <div><h2>${esNuevo ? "Abrir caso de riesgo" : "Caso de " + escapeHtml(c.placa || "")}</h2>
          ${!esNuevo ? `<span class="muted small">Abierto por ${escapeHtml(nombreDe(c.abierto_por))} el ${fmtFechaHora(c.abierto_en)}${c.cerrado_en ? ` · cerrado el ${fmtFechaHora(c.cerrado_en)}` : ""}</span>` : ""}
        </div>
        <button class="close" data-cerrar aria-label="Cerrar">×</button>
      </div>
      <form id="formCaso">
        <div class="grid grid-3">
          <div class="field"><label>Placa</label><select name="placa">${opciones([{ value: "", label: "Sin placa" }].concat(S.vehiculos.map((v) => ({ value: v.placa, label: v.placa }))), c.placa || "")}</select></div>
          <div class="field"><label>Conductor</label><select name="conductor_id">${opcConductores(c.conductor_id, "Sin conductor")}</select></div>
          <div class="field"><label>Responsable del seguimiento</label><select name="responsable_id">${opcConductores(c.responsable_id || perfil.id, "Sin asignar")}</select></div>
        </div>
        <div class="field"><label>Motivo / hallazgo *</label><textarea name="descripcion" required maxlength="500">${escapeHtml(c.descripcion || "")}</textarea></div>
        <div class="grid grid-3">
          <div class="field"><label>Galones estimados</label><input name="galones_estimados" type="number" step="0.01" min="0" value="${c.galones_estimados ?? 0}"></div>
          <div class="field"><label>Valor estimado (COP)</label><input name="valor_estimado" type="number" step="1" min="0" value="${Math.round(c.valor_estimado || 0)}"></div>
          <div class="field"><label>Estado</label><select name="estado">${opciones(Object.entries(ESTADOS_CASO).map(([k, v]) => ({ value: k, label: v.etiqueta })), c.estado)}</select></div>
        </div>
        <div class="field"><label>Conclusión de la revisión</label><textarea name="conclusion" maxlength="500" placeholder="Qué se verificó y qué se encontró">${escapeHtml(c.conclusion || "")}</textarea></div>
        <div class="grid grid-2">
          <div class="field"><label>Acción tomada</label><input name="accion" maxlength="200" value="${escapeHtml(c.accion || "")}" placeholder="Mantenimiento, descuento, llamado de atención…"></div>
          <div class="field"><label>Valor recuperado (COP)</label><input name="valor_recuperado" type="number" step="1" min="0" value="${Math.round(c.valor_recuperado || 0)}"></div>
        </div>
        <div class="actions">
          <button type="submit" class="btn primary">${esNuevo ? "Abrir caso" : "Guardar"}</button>
          ${!esNuevo ? `<button type="button" class="btn ghost" data-accion="eliminar">Eliminar</button>` : ""}
          <button type="button" class="btn" data-cerrar>Cancelar</button>
        </div>
      </form>`);
    const form = modal.querySelector("#formCaso");
    if (!form) return;   // auditor: solo lectura
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const datos = {
        placa: form.placa.value || null, conductor_id: form.conductor_id.value || null,
        responsable_id: form.responsable_id.value || null, descripcion: form.descripcion.value.trim(),
        galones_estimados: parseFloat(form.galones_estimados.value) || 0,
        valor_estimado: parseFloat(form.valor_estimado.value) || 0,
        estado: form.estado.value, conclusion: form.conclusion.value.trim() || null,
        accion: form.accion.value.trim() || null, valor_recuperado: parseFloat(form.valor_recuperado.value) || 0,
      };
      let error;
      if (esNuevo) {
        ({ error } = await sb.from("casos_riesgo").insert({ ...datos, origen: c.origen || "manual", tipo_alerta: c.tipo_alerta || null, tanqueo_id: c.tanqueo_id || null, abierto_por: perfil.id }));
      } else {
        ({ error } = await sb.from("casos_riesgo").update(datos).eq("id", c.id));
      }
      if (error) { toast(/casos_tanqueo_tipo/.test(error.message) ? "Ya existe un caso abierto para ese tanqueo y motivo." : mensajeError(error), "error"); return; }
      toast(esNuevo ? "Caso abierto" : "Caso actualizado", "success"); cerrarModal(); await cargarTodo();
    });
    form.addEventListener("click", async (e) => {
      if (!e.target.closest("[data-accion=eliminar]")) return;
      if (!confirm("¿Eliminar este caso? La acción queda registrada en la auditoría.")) return;
      const { error } = await sb.from("casos_riesgo").delete().eq("id", c.id);
      if (error) { toast(mensajeError(error), "error"); return; }
      toast("Caso eliminado", "success"); cerrarModal(); await cargarTodo();
    });
  }

  $("#btnNuevoCaso").addEventListener("click", () => abrirCaso(null, null));
  document.addEventListener("click", (e) => {
    const fila = e.target.closest("#tablaCasos tr[data-caso]");
    if (fila) { const c = S.casos.find((x) => x.id === fila.dataset.caso); if (c) abrirCaso(c); return; }
    const btnVeh = e.target.closest("[data-caso-veh]");
    if (btnVeh) {
      e.stopPropagation();
      const v = (S.riesgo && S.riesgo.vehiculos.find((x) => x.placa === btnVeh.dataset.casoVeh)) || null;
      if (!v) return;
      abrirCaso(null, {
        placa: v.placa, conductor_id: v.conductor_id, origen: "balance",
        descripcion: `Balance del período: compró ${fmtNum(v.galones, 1)} galones para ${fmtNum(v.km, 0)} km. ` +
          `Lo esperado eran ${v.galonesTeoricos !== null ? fmtNum(v.galonesTeoricos, 1) : "—"} galones ` +
          `(base ${v.base ? fmtNum(v.base, 1) : "—"} km/gal). Diferencia: ${v.diferenciaGal !== null ? fmtNum(v.diferenciaGal, 1) : "—"} galones. ` +
          `Alertas en el período: ${v.nAlertas}.`,
        galones_estimados: Math.max(0, Number((v.diferenciaGal || 0).toFixed(2))),
        valor_estimado: Math.round(v.valorDiferencia || 0),
      });
    }
  });

  // ============================================================
  //  CIERRE MENSUAL
  // ============================================================
  const mesAnterior = (ym) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const mesSiguiente = (ym) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const finDeMes = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m, 0).toISOString().slice(0, 10); };
  const cierreDe = (ym) => S.cierres.find((c) => c.periodo === ym) || null;

  /** Huella SHA-256 de los movimientos del período: delata cualquier alteración posterior. */
  async function huellaPeriodo(tanqueos, recargas) {
    const base = [
      ...tanqueos.map((t) => `T|${t.id}|${t.fecha_tanqueo}|${t.placa}|${t.numero_recibo}|${t.galones}|${t.valor_galon}|${t.valor_total}|${t.estado}`),
      ...recargas.map((r) => `R|${r.id}|${r.fecha}|${r.valor}`),
    ].sort().join("\n");
    try {
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(base));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch { return null; }
  }

  /** Reúne todas las cifras de un mes. */
  function datosDelMes(ym) {
    const tanqueos = S.tanqueos.filter((t) => mesDe(t.fecha_tanqueo) === ym);
    const recargas = S.recargas.filter((r) => String(r.fecha).slice(0, 7) === ym);
    const validos = tanqueos.filter(cuentaGasto);
    const desde = `${ym}-01`, hasta = finDeMes(ym);

    // Saldo inicial: el saldo final del cierre anterior, o lo acumulado antes de este mes
    const previo = cierreDe(mesAnterior(ym));
    let saldoInicial;
    if (previo) saldoInicial = Number(previo.saldo_final);
    else {
      const recAnt = S.recargas.filter((r) => String(r.fecha).slice(0, 7) < ym).reduce((a, r) => a + Number(r.valor), 0);
      const gasAnt = S.tanqueos.filter((t) => cuentaGasto(t) && mesDe(t.fecha_tanqueo) < ym).reduce((a, t) => a + Number(t.valor_total), 0);
      saldoInicial = recAnt - gasAnt;
    }

    const totalRecargas = recargas.reduce((a, r) => a + Number(r.valor), 0);
    const totalGasto = validos.reduce((a, t) => a + Number(t.valor_total), 0);
    const riesgo = window.KE_RIESGO ? KE_RIESGO.analizar(S.tanqueos, S.vehiculos, S.perfiles, S.alertas, { desde, hasta }) : null;
    const nAlertas = tanqueos.filter((t) => (S.alertas.porId.get(t.id) || []).length).length;

    return {
      periodo: ym, desde, hasta, tanqueos, recargas, validos,
      saldoInicial, totalRecargas, totalGasto,
      saldoFinal: saldoInicial + totalRecargas - totalGasto,
      galones: sumaGal(validos),
      galonesOtros: validos.reduce((a, t) => a + (esComb(t) ? 0 : Number(t.galones) || 0), 0),
      gastoOtros: validos.reduce((a, t) => a + (esComb(t) ? 0 : Number(t.valor_total) || 0), 0),
      km: riesgo ? Math.round(riesgo.totales.km) : 0,
      pendientes: tanqueos.filter((t) => t.estado === "pendiente").length,
      rechazados: tanqueos.filter((t) => t.estado === "rechazado").length,
      nAlertas,
      perdida: riesgo ? riesgo.totales.valorExceso : 0,
      detalleVehiculos: riesgo ? riesgo.vehiculos.map((v) => ({
        placa: v.placa, tanqueos: v.tanqueos, galones: Number(v.galones.toFixed(2)), gasto: Math.round(v.gasto),
        km: Math.round(v.km), kmGalon: v.rendimientoReal ? Number(v.rendimientoReal.toFixed(2)) : null,
        diferenciaGal: v.diferenciaGal !== null ? Number(v.diferenciaGal.toFixed(2)) : null, indice: v.indice,
      })) : [],
    };
  }

  /** Meses con movimiento que todavía no están cerrados. */
  function mesesAbiertos() {
    const conMovimiento = new Set([
      ...S.tanqueos.map((t) => mesDe(t.fecha_tanqueo)),
      ...S.recargas.map((r) => String(r.fecha).slice(0, 7)),
    ]);
    const mesActual = hoyISO().slice(0, 7);
    return [...conMovimiento].filter((m) => m && !cierreDe(m)).sort();
  }

  function renderCierres() {
    const cont = $("#cierrePendiente");
    if (!S.cierresOk) {
      cont.innerHTML = `<div class="alert warn">Ejecuta <code>supabase/cierres.sql</code> en Supabase para habilitar el cierre mensual.</div>`;
      $("#tablaCierres").innerHTML = ""; return;
    }
    const abiertos = mesesAbiertos();
    const mesActual = hoyISO().slice(0, 7);
    const cerrables = abiertos.filter((m) => m < mesActual);   // el mes en curso no se cierra

    if (!abiertos.length) {
      cont.innerHTML = `<div class="alert info">Todos los meses con movimiento están cerrados.</div>`;
    } else {
      cont.innerHTML = `<div class="grid grid-2">` + abiertos.map((ym) => {
        const d = datosDelMes(ym);
        const esActual = ym === mesActual;
        const trabas = [];
        if (esActual) trabas.push("El mes todavía está en curso.");
        if (d.pendientes) trabas.push(`Hay ${d.pendientes} tanqueo${d.pendientes === 1 ? "" : "s"} sin revisar.`);
        const anterior = mesAnterior(ym);
        const faltaAnterior = abiertos.includes(anterior) && anterior < ym;
        if (faltaAnterior) trabas.push(`Primero debe cerrarse ${nombreMes(anterior)}.`);
        return `<div class="card" style="margin:0;border-left:4px solid ${trabas.length ? "var(--accent)" : "var(--green)"}">
          <h3 style="text-transform:capitalize">${nombreMes(ym)}</h3>
          <table class="mini"><tbody>
            <tr><td>Saldo inicial</td><td class="num">${fmtCOP(d.saldoInicial)}</td></tr>
            <tr><td>+ Recargas (${d.recargas.length})</td><td class="num">${fmtCOP(d.totalRecargas)}</td></tr>
            <tr><td>− Tanqueos (${d.validos.length})</td><td class="num">${fmtCOP(d.totalGasto)}</td></tr>
            <tr class="total"><td><strong>Saldo final</strong></td><td class="num"><strong>${fmtCOP(d.saldoFinal)}</strong></td></tr>
            <tr><td class="muted small">Galones · km</td><td class="num muted small">${fmtNum(d.galones, 1)} gal · ${fmtNum(d.km, 0)} km</td></tr>
            <tr><td class="muted small">Con alerta · pérdida estimada</td><td class="num muted small">${d.nAlertas} · ${fmtCOP(d.perdida)}</td></tr>
          </tbody></table>
          ${trabas.length ? `<div class="alert warn small mt">${trabas.join("<br>")}</div>` : ""}
          <button class="btn primary block mt" data-cerrar-mes="${ym}" ${esActual || faltaAnterior ? "disabled" : ""}>
            🔒 Cerrar ${nombreMes(ym)}</button>
        </div>`;
      }).join("") + `</div>`;
    }

    // ---- Historial de cierres ----
    const lista = [...S.cierres].sort((a, b) => (a.periodo < b.periodo ? 1 : -1));
    $("#cierreResumenTotales").textContent = lista.length ? `${lista.length} mes${lista.length === 1 ? "" : "es"} cerrado${lista.length === 1 ? "" : "s"}` : "";
    $("#tablaCierres").innerHTML = `<thead><tr><th>Período</th><th>Acta</th><th class="num">Saldo inicial</th><th class="num">Recargas</th>
        <th class="num">Gasto</th><th class="num">Saldo final</th><th class="num">Galones</th><th class="num">Alertas</th>
        <th class="num">Pérdida est.</th><th>Cerrado por</th><th>Integridad</th><th></th></tr></thead><tbody>` +
      (lista.length ? lista.map((c) => `<tr class="clickable" data-ver-cierre="${c.periodo}">
          <td><strong style="text-transform:capitalize">${nombreMes(c.periodo)}</strong></td>
          <td class="small">${escapeHtml(c.numero_acta || "—")}</td>
          <td class="num">${fmtCOP(c.saldo_inicial)}</td>
          <td class="num">${fmtCOP(c.total_recargas)}</td>
          <td class="num">${fmtCOP(c.total_gasto)}</td>
          <td class="num"><strong>${fmtCOP(c.saldo_final)}</strong></td>
          <td class="num">${fmtNum(c.galones, 1)}</td>
          <td class="num">${c.n_alertas || 0}</td>
          <td class="num">${Number(c.perdida_estimada) ? fmtCOP(c.perdida_estimada) : "—"}</td>
          <td class="small">${escapeHtml(nombreDe(c.cerrado_por))}<br><span class="muted">${fmtFecha(c.cerrado_en)}</span></td>
          <td><span class="badge" data-huella="${c.periodo}">comprobar</span></td>
          <td><button class="btn sm" data-acta="${c.periodo}">📄 Acta</button></td></tr>`).join("")
      : `<tr><td colspan="12" class="muted center">Todavía no hay meses cerrados</td></tr>`) + `</tbody>`;

    verificarHuellas();
  }

  /** Recalcula la huella de cada cierre y la compara con la guardada. */
  async function verificarHuellas() {
    for (const c of S.cierres) {
      const el = $(`[data-huella="${c.periodo}"]`);
      if (!el) continue;
      if (!c.huella) { el.className = "badge conductor"; el.textContent = "sin huella"; continue; }
      const d = datosDelMes(c.periodo);
      const actual = await huellaPeriodo(d.tanqueos, d.recargas);
      const ok = actual === c.huella;
      el.className = `badge ${ok ? "aprobado" : "rechazado"}`;
      el.textContent = ok ? "✓ íntegro" : "⚠ alterado";
      el.title = ok ? "Los datos del período coinciden con los firmados al cerrar."
                    : "Los datos del período NO coinciden con los firmados al cerrar. Revisa la auditoría.";
    }
  }

  async function cerrarMes(ym) {
    const d = datosDelMes(ym);
    const modal = abrirModal(`
      <div class="modal-head"><h2 style="text-transform:capitalize">Cerrar ${nombreMes(ym)}</h2><button class="close" data-cerrar aria-label="Cerrar">×</button></div>
      <div class="alert warn"><strong>Esta acción bloquea el período.</strong> Después del cierre no se podrán crear,
        modificar ni eliminar tanqueos ni recargas de ${nombreMes(ym)}. Si más adelante hay que corregir algo,
        habrá que reabrir el cierre dejando constancia del motivo.</div>
      <form id="formCierre">
        <table class="mini mb"><tbody>
          <tr><td>Saldo inicial</td><td class="num">${fmtCOP(d.saldoInicial)}</td></tr>
          <tr><td>+ Recargas (${d.recargas.length})</td><td class="num">${fmtCOP(d.totalRecargas)}</td></tr>
          <tr><td>− Tanqueos (${d.validos.length}${d.rechazados ? `, ${d.rechazados} rechazado${d.rechazados === 1 ? "" : "s"} excluido${d.rechazados === 1 ? "" : "s"}` : ""})</td><td class="num">${fmtCOP(d.totalGasto)}</td></tr>
          <tr class="total"><td><strong>Saldo final</strong></td><td class="num"><strong>${fmtCOP(d.saldoFinal)}</strong></td></tr>
          <tr><td>Galones</td><td class="num">${fmtNum(d.galones, 2)}</td></tr>
          <tr><td>Kilómetros recorridos</td><td class="num">${fmtNum(d.km, 0)}</td></tr>
          <tr><td>Tanqueos con alerta</td><td class="num">${d.nAlertas}</td></tr>
          <tr><td>Pérdida estimada del período</td><td class="num">${fmtCOP(d.perdida)}</td></tr>
        </tbody></table>
        <div class="grid grid-2">
          <div class="field"><label>Número de acta</label><input name="numero_acta" maxlength="30" value="CC-${ym}" placeholder="Opcional"></div>
          <div class="field"><label>Fecha del cierre</label><input value="${fmtFecha(hoyISO())}" readonly></div>
        </div>
        <div class="field"><label>Observaciones</label><textarea name="observaciones" maxlength="500" placeholder="Novedades del mes, casos pendientes, aclaraciones…"></textarea></div>
        <label class="small" style="font-weight:400"><input type="checkbox" name="confirmo" required style="width:auto;margin-right:.4rem">
          Declaro que revisé los movimientos del período y que las cifras corresponden a los soportes.</label>
        <div class="actions">
          <button type="submit" class="btn primary">🔒 Cerrar el mes</button>
          <button type="button" class="btn" data-cerrar>Cancelar</button>
        </div>
      </form>`);
    const form = modal.querySelector("#formCierre");
    if (!form) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = form.querySelector("[type=submit]"); btn.disabled = true; btn.textContent = "Cerrando…";
      const huella = await huellaPeriodo(d.tanqueos, d.recargas);
      const { error } = await sb.from("cierres").insert({
        periodo: ym, numero_acta: form.numero_acta.value.trim() || null,
        fecha_inicio: d.desde, fecha_fin: d.hasta,
        saldo_inicial: d.saldoInicial, total_recargas: d.totalRecargas, total_gasto: d.totalGasto, saldo_final: d.saldoFinal,
        galones: Number(d.galones.toFixed(3)), km_recorridos: d.km, n_tanqueos: d.validos.length,
        gasto_otros: Math.round(d.gastoOtros || 0), galones_otros: Number((d.galonesOtros || 0).toFixed(3)),
        n_recargas: d.recargas.length, n_rechazados: d.rechazados, n_alertas: d.nAlertas,
        perdida_estimada: Math.round(d.perdida), casos_abiertos: casosAbiertos().length,
        detalle: d.detalleVehiculos, observaciones: form.observaciones.value.trim() || null,
        huella, cerrado_por: perfil.id,
      });
      if (error) { toast(mensajeError(error), "error"); btn.disabled = false; btn.textContent = "🔒 Cerrar el mes"; return; }
      toast(`${nombreMes(ym)} cerrado`, "success"); cerrarModal(); await cargarTodo();
    });
  }

  async function verCierre(ym) {
    const c = cierreDe(ym);
    if (!c) return;
    const d = datosDelMes(ym);
    const actual = await huellaPeriodo(d.tanqueos, d.recargas);
    const integro = c.huella && actual === c.huella;
    const modal = abrirModal(`
      <div class="modal-head">
        <div><h2 style="text-transform:capitalize">${nombreMes(ym)} · cerrado</h2>
          <span class="muted small">Acta ${escapeHtml(c.numero_acta || "—")} · cerrado por ${escapeHtml(nombreDe(c.cerrado_por))} el ${fmtFechaHora(c.cerrado_en)}</span></div>
        <button class="close" data-cerrar aria-label="Cerrar">×</button>
      </div>
      <div class="alert ${integro ? "info" : "error"}">
        <strong>${integro ? "✓ Integridad verificada" : c.huella ? "⚠ Los datos cambiaron después del cierre" : "Sin huella de integridad"}</strong><br>
        <span class="small">${integro ? "Los movimientos del período son idénticos a los firmados al cerrar."
          : c.huella ? "Los movimientos no coinciden con la huella firmada. Revisa la pestaña Auditoría para ver qué cambió y quién lo hizo."
          : "Este cierre se guardó sin huella (navegador sin soporte criptográfico)."}</span>
        ${c.huella ? `<div class="ocr-texto mt" style="max-height:none;font-size:.7rem">${escapeHtml(c.huella)}</div>` : ""}
      </div>
      <table class="mini mb"><tbody>
        <tr><td>Saldo inicial</td><td class="num">${fmtCOP(c.saldo_inicial)}</td></tr>
        <tr><td>+ Recargas (${c.n_recargas})</td><td class="num">${fmtCOP(c.total_recargas)}</td></tr>
        <tr><td>− Tanqueos (${c.n_tanqueos})</td><td class="num">${fmtCOP(c.total_gasto)}</td></tr>
        <tr class="total"><td><strong>Saldo final</strong></td><td class="num"><strong>${fmtCOP(c.saldo_final)}</strong></td></tr>
        <tr><td>Galones · kilómetros</td><td class="num">${fmtNum(c.galones, 2)} gal · ${fmtNum(c.km_recorridos, 0)} km</td></tr>
        <tr><td>Tanqueos con alerta</td><td class="num">${c.n_alertas || 0}</td></tr>
        <tr><td>Pérdida estimada</td><td class="num">${fmtCOP(c.perdida_estimada)}</td></tr>
      </tbody></table>
      ${c.observaciones ? `<div class="field"><label>Observaciones</label><div class="ocr-texto" style="max-height:none">${escapeHtml(c.observaciones)}</div></div>` : ""}
      <div class="actions">
        <button type="button" class="btn" data-acta="${ym}">📄 Descargar acta</button>
        <button type="button" class="btn ghost" data-reabrir="${ym}">Reabrir cierre</button>
        <button type="button" class="btn" data-cerrar>Cerrar</button>
      </div>`);
    const btnReabrir = modal.querySelector("[data-reabrir]");
    if (btnReabrir) btnReabrir.addEventListener("click", async () => {
      const motivo = prompt(`Motivo de la reapertura de ${nombreMes(ym)} (queda registrado en la auditoría):`);
      if (motivo === null) return;
      if (!motivo.trim()) { toast("Debes indicar el motivo", "error"); return; }
      const { error } = await sb.rpc("reabrir_cierre", { p_periodo: ym, p_motivo: motivo.trim() });
      if (error) { toast(mensajeError(error), "error"); return; }
      toast("Cierre reabierto", "success"); cerrarModal(); await cargarTodo();
    });
  }

  /** Acta del cierre en Excel. */
  function actaCierre(ym) {
    const c = cierreDe(ym); if (!c || !window.XLSX) return;
    const wb = XLSX.utils.book_new();
    wb.Props = { Title: `Acta de cierre ${ym} · ${cfg.EMPRESA_CORTA}`, Author: perfil.nombre, Company: cfg.EMPRESA, CreatedDate: new Date() };
    const filas = [
      [cfg.EMPRESA + (cfg.NIT ? " · NIT " + cfg.NIT : "")],
      ["ACTA DE CIERRE MENSUAL DE CONSUMO DE COMBUSTIBLE"],
      ["Acta número", c.numero_acta || "—"],
      ["Período", `${c.fecha_inicio} a ${c.fecha_fin}`],
      ["Cerrado por", nombreDe(c.cerrado_por)],
      ["Fecha y hora del cierre", fechaExcel(c.cerrado_en)],
      [],
      ["CONCEPTO", "VALOR"],
      ["Saldo inicial del período", Number(c.saldo_inicial)],
      ["Recargas del período (" + c.n_recargas + ")", Number(c.total_recargas)],
      ["Consumo del período (" + c.n_tanqueos + " tanqueos)", Number(c.total_gasto)],
      ["SALDO FINAL", Number(c.saldo_final)],
      [],
      ["INDICADORES", ""],
      ["Galones de combustible consumidos", Number(c.galones)],
      [`Urea / otros insumos (${fmtNum(Number(c.galones_otros) || 0, 2)} gal, ya incluidos arriba en el consumo)`, Number(c.gasto_otros) || 0],
      ["Kilómetros recorridos", Number(c.km_recorridos)],
      // El costo por galón se calcula solo con el combustible: la urea es mucho más
      // barata y mezclarla daría un promedio que no corresponde a ningún precio real.
      ["Costo por galón promedio", Number(c.galones) ? (Number(c.total_gasto) - (Number(c.gasto_otros) || 0)) / Number(c.galones) : 0],
      ["Costo por kilómetro", Number(c.km_recorridos) ? Number(c.total_gasto) / Number(c.km_recorridos) : 0],
      ["Tanqueos rechazados", c.n_rechazados || 0],
      ["Tanqueos con alerta", c.n_alertas || 0],
      ["Pérdida estimada del período", Number(c.perdida_estimada)],
      ["Casos de riesgo abiertos al cierre", c.casos_abiertos || 0],
      [],
      ["Observaciones", c.observaciones || "Sin observaciones"],
      [],
      ["HUELLA DE INTEGRIDAD (SHA-256)"],
      [c.huella || "No registrada"],
      ["Esta huella se calcula sobre los movimientos del período. Si los datos se alteran después del cierre,"],
      ["la aplicación lo detecta al recalcularla y lo advierte en la pestaña Cierre mensual."],
      [],
      ["Firma del responsable", "_______________________________"],
      ["Nombre", nombreDe(c.cerrado_por)],
    ];
    const ws = XLSX.utils.aoa_to_sheet(filas);
    ws["!cols"] = [{ wch: 44 }, { wch: 30 }];
    // Pesos: saldo inicial (9), recargas (10), consumo (11), saldo final (12),
    // urea (16), costo por galón (18), costo por km (19) y pérdida estimada (22).
    ["B9", "B10", "B11", "B12", "B16", "B18", "B19", "B22"].forEach((k) => { if (ws[k]) ws[k].z = FMT_COP; });
    if (ws["B6"]) ws["B6"].z = FMT_FECHA_HORA;
    if (ws["B15"]) ws["B15"].z = "0.00";     // galones de combustible
    if (ws["B17"]) ws["B17"].z = "#,##0";    // kilómetros
    XLSX.utils.book_append_sheet(wb, ws, "Acta");

    const det = Array.isArray(c.detalle) ? c.detalle : [];
    if (det.length) {
      const wsD = XLSX.utils.json_to_sheet(det.map((v) => ({
        "Placa": v.placa, "Tanqueos": v.tanqueos, "Galones": v.galones, "Gasto": v.gasto,
        "Km": v.km, "Km/galón": v.kmGalon, "Diferencia (gal)": v.diferenciaGal, "Índice de riesgo": v.indice,
      })));
      estilizarHoja(wsD, { "Gasto": FMT_COP, "Galones": "0.00", "Km": "#,##0", "Km/galón": "0.0", "Diferencia (gal)": "0.00" }, [9, 10, 12, 14, 12, 12, 18, 16]);
      XLSX.utils.book_append_sheet(wb, wsD, "Por vehículo");
    }
    XLSX.utils.book_append_sheet(wb, hojaTanqueos(S.tanqueos.filter((t) => mesDe(t.fecha_tanqueo) === ym)), "Tanqueos del mes");
    XLSX.writeFile(wb, `Acta_cierre_${ym}_${archivoEmpresa()}.xlsx`);
    toast("Acta generada", "success");
  }

  document.addEventListener("click", (e) => {
    const bc = e.target.closest("[data-cerrar-mes]"); if (bc) { cerrarMes(bc.dataset.cerrarMes); return; }
    const ba = e.target.closest("[data-acta]"); if (ba) { e.stopPropagation(); actaCierre(ba.dataset.acta); return; }
    const bv = e.target.closest("[data-ver-cierre]"); if (bv) { verCierre(bv.dataset.verCierre); return; }
  });

  // ============================================================
  //  AUDITORÍA (solo lectura)
  // ============================================================
  const NOMBRE_TABLA = { tanqueos: "Tanqueo", recargas: "Recarga", vehiculos: "Vehículo", seguros: "Seguro", perfiles: "Usuario", conductores_autorizados: "Conductor autorizado" };
  const NOMBRE_OP = { INSERT: "Creación", UPDATE: "Modificación", DELETE: "Eliminación" };
  const CAMPOS_AUD = ["numero_recibo", "placa", "conductor_id", "fecha_tanqueo", "galones", "valor_galon", "valor_total", "estado", "motivo_rechazo", "kilometraje", "estacion", "fecha", "valor", "medio", "referencia", "descripcion", "nombre", "rol", "activo", "cedula", "telefono", "marca_modelo", "anio", "color", "tipo", "combustible_predeterminado", "observaciones"];
  const valorAud = (k, v) => {
    if (v === null || v === undefined || v === "") return "—";
    if (k === "conductor_id" || k === "revisado_por" || k === "creado_por") return nombreDe(v);
    if (/^(valor|valor_galon|valor_total)$/.test(k)) return fmtCOP(v);
    if (k === "fecha_tanqueo") return fmtFechaHora(v);
    return String(v);
  };
  function detalleAud(a) {
    if (a.operacion === "UPDATE" && a.antes && a.despues) {
      const cambios = CAMPOS_AUD.filter((k) => JSON.stringify(a.antes[k]) !== JSON.stringify(a.despues[k]))
        .map((k) => `<b>${k}</b>: ${escapeHtml(valorAud(k, a.antes[k]))} → ${escapeHtml(valorAud(k, a.despues[k]))}`);
      return cambios.join(" · ") || '<span class="muted">sin cambios en campos visibles</span>';
    }
    const d = a.despues || a.antes || {};
    return CAMPOS_AUD.filter((k) => d[k] !== undefined && d[k] !== null && d[k] !== "").slice(0, 7).map((k) => `<b>${k}</b>: ${escapeHtml(valorAud(k, d[k]))}`).join(" · ");
  }
  function renderAuditoria() {
    const tabla = $("#aTabla").value, op = $("#aOperacion").value, texto = $("#aTexto").value.trim().toLowerCase();
    const lista = S.auditoria.filter((a) => (!tabla || a.tabla === tabla) && (!op || a.operacion === op) &&
      (!texto || `${a.usuario || ""} ${a.registro || ""} ${JSON.stringify(a.despues || a.antes || {})}`.toLowerCase().includes(texto)));
    $("#tablaAuditoria").innerHTML = `<thead><tr><th>Fecha</th><th>Usuario</th><th>Tabla</th><th>Operación</th><th>Registro</th><th>Detalle</th></tr></thead><tbody>` +
      (lista.length ? lista.map((a) => `<tr><td>${fmtFechaHora(a.fecha)}</td><td>${escapeHtml(a.usuario || "sistema")}</td><td>${NOMBRE_TABLA[a.tabla] || escapeHtml(a.tabla)}</td>
        <td><span class="badge ${a.operacion === "DELETE" ? "rechazado" : a.operacion === "UPDATE" ? "pendiente" : "aprobado"}">${NOMBRE_OP[a.operacion] || a.operacion}</span></td>
        <td class="small">${escapeHtml((a.registro || "").slice(0, 8))}</td><td class="small" style="white-space:normal;min-width:320px">${detalleAud(a)}</td></tr>`).join("")
      : `<tr><td colspan="6" class="muted center">${S.auditoria.length ? "Sin movimientos con esos filtros" : "Aún no hay registros de auditoría (ejecuta supabase/seguridad.sql)"}</td></tr>`) + `</tbody>`;
  }
  ["aTabla", "aOperacion", "aTexto"].forEach((id) => $("#" + id).addEventListener("input", renderAuditoria));

  // ============================================================
  //  SEGURIDAD DE LA CUENTA: verificación en dos pasos (TOTP)
  // ============================================================
  async function estadoMFA() {
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) throw error;
    const todos = data.all || data.totp || [];
    return { verificados: todos.filter((f) => f.status === "verified"), pendientes: todos.filter((f) => f.status !== "verified") };
  }
  $("#btnSeguridad").addEventListener("click", abrirSeguridad);
  async function abrirSeguridad() {
    let est; try { est = await estadoMFA(); } catch (e) { toast(mensajeError(e), "error"); return; }
    const activo = est.verificados.length > 0;
    const modal = abrirModal(`
      <div class="modal-head"><h2>🛡️ Seguridad de la cuenta</h2><button class="close" data-cerrar aria-label="Cerrar">×</button></div>
      <div class="card" style="margin:0 0 1rem">
        <h3>Verificación en dos pasos ${activo ? '<span class="badge aprobado">activa</span>' : '<span class="badge pendiente">inactiva</span>'}</h3>
        <p class="muted small">Además de la contraseña, se pide un código de 6 dígitos de una app de autenticación (Google Authenticator, Microsoft Authenticator, Authy).
        Con esto, aunque alguien conozca tu contraseña, no podrá entrar ni modificar nada: la base de datos exige el segundo paso para toda operación de administrador.</p>
        <div id="mfaZona">
          ${activo
            ? `<button class="btn danger" id="btnMfaOff">Desactivar verificación en dos pasos</button>`
            : `<button class="btn primary" id="btnMfaOn">Activar verificación en dos pasos</button>`}
        </div>
      </div>
      <div class="card" style="margin:0">
        <h3>Recomendaciones</h3>
        <ul class="small muted" style="margin:0;padding-left:1.2rem">
          <li>Usa una contraseña larga y única para el administrador (mínimo 8 caracteres; ideal 12+).</li>
          <li>No compartas tu cuenta: crea a cada conductor con su propia cédula y contraseña.</li>
          <li>Si un conductor deja la empresa, márcalo <b>Inactivo</b> en Conductores; pierde el acceso de inmediato.</li>
          <li>Revisa la pestaña <b>Auditoría</b>: cada cambio queda registrado con quién y cuándo, y no puede borrarse.</li>
        </ul>
      </div>`);
    const zona = modal.querySelector("#mfaZona");
    const btnOn = modal.querySelector("#btnMfaOn"), btnOff = modal.querySelector("#btnMfaOff");
    if (btnOn) btnOn.addEventListener("click", async () => {
      btnOn.disabled = true;
      try {
        for (const f of est.pendientes) await sb.auth.mfa.unenroll({ factorId: f.id }); // limpiar intentos previos
        const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: cfg.EMPRESA_CORTA + " Combustible" });
        if (error) throw error;
        zona.innerHTML = `
          <p class="small"><b>1.</b> Instala una app de autenticación en tu celular (Google Authenticator o Microsoft Authenticator).<br>
          <b>2.</b> Escanea este código QR desde la app (o escribe la clave manualmente).<br>
          <b>3.</b> Escribe aquí el código de 6 dígitos que muestra la app.</p>
          <div class="row" style="align-items:flex-start">
            <img src="${data.totp.qr_code}" alt="Código QR" style="width:180px;height:180px;border:1px solid var(--border);border-radius:8px;background:#fff">
            <div class="grow">
              <label>Clave manual</label><div class="ocr-texto" style="max-height:none">${escapeHtml(data.totp.secret)}</div>
              <label class="mt" for="mfaCodigo">Código de 6 dígitos</label>
              <input id="mfaCodigo" inputmode="numeric" maxlength="6" pattern="[0-9]{6}" placeholder="000000" style="font-size:1.3rem;letter-spacing:.3em;text-align:center">
              <div class="actions"><button class="btn primary" id="btnMfaVerificar">Confirmar y activar</button></div>
              <p class="small" id="mfaMsg"></p>
            </div>
          </div>`;
        zona.querySelector("#btnMfaVerificar").addEventListener("click", async () => {
          const code = zona.querySelector("#mfaCodigo").value.replace(/\s+/g, "");
          const m = zona.querySelector("#mfaMsg");
          if (!/^\d{6}$/.test(code)) { m.textContent = "El código tiene 6 dígitos."; return; }
          const r = await sb.auth.mfa.challengeAndVerify({ factorId: data.id, code });
          if (r.error) { m.textContent = "Código incorrecto o vencido. Intenta con el siguiente código."; return; }
          toast("Verificación en dos pasos activada", "success"); cerrarModal();
        });
      } catch (e) { toast(mensajeError(e), "error"); btnOn.disabled = false; }
    });
    if (btnOff) btnOff.addEventListener("click", async () => {
      if (!confirm("¿Desactivar la verificación en dos pasos? Tu cuenta quedará protegida solo por la contraseña.")) return;
      for (const f of [...est.verificados, ...est.pendientes]) {
        const { error } = await sb.auth.mfa.unenroll({ factorId: f.id });
        if (error) { toast(mensajeError(error), "error"); return; }
      }
      toast("Verificación en dos pasos desactivada"); cerrarModal();
    });
  }

  // ============================================================
  //  Tiempo real: refresca cuando un conductor envía un tanqueo
  // ============================================================
  sb.channel("tanqueos-admin")
    .on("postgres_changes", { event: "*", schema: "public", table: "tanqueos" }, () => {
      cargarTodo();
      if (document.hidden === false) toast("Nuevo movimiento en tanqueos");
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "seguros" }, () => cargarTodo())
    .subscribe();

  await cargarTodo();
})();
