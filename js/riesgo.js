/* ============================================================
   CONTROL DE RIESGO POR PÉRDIDA DE COMBUSTIBLE
   ------------------------------------------------------------
   Responde tres preguntas con cifras:
     1. ¿Se compró más combustible del que el recorrido justifica?
        (BALANCE: galones comprados vs. galones teóricos según km y rendimiento base)
     2. ¿Qué vehículos y qué conductores concentran el riesgo?
        (ÍNDICE 0-100 que pondera alertas, desviación del balance y caída de rendimiento)
     3. ¿Cuánto dinero representa esa diferencia?

   IMPORTANTE SOBRE EL MÉTODO
   El balance solo es concluyente cuando el vehículo tiene registrado un
   "rendimiento esperado" (km/galón) tomado de una fuente independiente:
   ficha técnica, histórico auditado o medición controlada.
   Si no lo tiene, se compara contra el propio histórico antiguo del vehículo,
   lo que detecta DETERIORO en el tiempo, no el nivel absoluto de pérdida.
   Cada resultado indica qué referencia usó para que nadie saque conclusiones
   de más.

   UREA / ADBLUE
   Los insumos marcados en KE_CONFIG.TIPOS_NO_COMBUSTIBLE no mueven el vehículo:
   su costo sí cuenta como gasto (sale del mismo presupuesto), pero sus galones
   quedan fuera del rendimiento y del balance, y el precio promedio por galón se
   calcula solo con el combustible.
   ============================================================ */
window.KE_RIESGO = (function () {

  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const mediana = (arr) => {
    if (!arr.length) return null;
    const a = [...arr].sort((x, y) => x - y), m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  const DIA = 86400000;

  const NIVELES = [
    { min: 70, clave: "critico", etiqueta: "Crítico", color: "alta" },
    { min: 45, clave: "alto",    etiqueta: "Alto",    color: "alta" },
    { min: 20, clave: "medio",   etiqueta: "Medio",   color: "media" },
    { min: 0,  clave: "bajo",    etiqueta: "Bajo",    color: "baja" },
  ];
  const nivelDe = (p) => NIVELES.find((n) => p >= n.min) || NIVELES[NIVELES.length - 1];

  /** ¿Mueve el vehículo? La urea (AdBlue) se paga igual pero no es combustible. */
  const esCombustible = (t) => (window.KE_CONFIG && KE_CONFIG.esCombustible) ? KE_CONFIG.esCombustible(t) : true;

  /** Pares consecutivos (km recorridos / galones) de un vehículo, en orden cronológico.
   *  Solo cargas de combustible: una parada a cargar urea no aporta galones que muevan
   *  el vehículo, así que el tramo va de una carga de combustible a la siguiente. */
  function paresRendimiento(lista) {
    const conKm = lista.filter((t) => esCombustible(t) && num(t.kilometraje)).sort((a, b) => new Date(a.fecha_tanqueo) - new Date(b.fecha_tanqueo));
    const pares = [];
    for (let i = 1; i < conKm.length; i++) {
      const dif = num(conKm[i].kilometraje) - num(conKm[i - 1].kilometraje);
      const gal = num(conKm[i].galones);
      if (dif > 0 && gal > 0) pares.push({ fecha: new Date(conKm[i].fecha_tanqueo).getTime(), kmGalon: dif / gal, km: dif, galones: gal });
    }
    return pares;
  }

  /**
   * @param tanqueos  todos los tanqueos (se excluyen los rechazados)
   * @param vehiculos lista de vehículos
   * @param perfiles  lista de perfiles (para nombrar conductores)
   * @param alertas   resultado de KE_ALERTAS.analizar()
   * @param opciones  { desde, hasta } fechas 'YYYY-MM-DD' que delimitan el período analizado
   */
  function analizar(tanqueos, vehiculos, perfiles, alertas, opciones) {
    const o = Object.assign({ desde: null, hasta: null }, opciones || {});
    const tipos = (window.KE_ALERTAS && KE_ALERTAS.TIPOS) || {};
    const pesoAlerta = (a) => (tipos[a.tipo] && tipos[a.tipo].peso) || 1;
    const alertasDe = (id) => (alertas && alertas.porId.get(id)) || [];

    const dentro = (t) => {
      const d = new Date(t.fecha_tanqueo).toISOString().slice(0, 10);
      if (o.desde && d < o.desde) return false;
      if (o.hasta && d > o.hasta) return false;
      return true;
    };
    const validosTodos = tanqueos.filter((t) => t.estado !== "rechazado");
    const validos = validosTodos.filter(dentro);
    const nombreDe = (id) => (perfiles.find((p) => p.id === id) || {}).nombre || "—";

    // ---------- BALANCE POR VEHÍCULO ----------
    const vehiculosRiesgo = [];
    const placas = [...new Set(validos.map((t) => t.placa))];

    placas.forEach((placa) => {
      const v = vehiculos.find((x) => x.placa === placa) || { placa };
      const lista = validos.filter((t) => t.placa === placa).sort((a, b) => new Date(a.fecha_tanqueo) - new Date(b.fecha_tanqueo));
      const historico = validosTodos.filter((t) => t.placa === placa);

      // Galones: solo combustible (la urea no mueve el vehículo).
      // Gasto: todo lo pagado, urea incluida, porque sí sale del mismo presupuesto.
      const listaComb = lista.filter(esCombustible);
      const galones = listaComb.reduce((a, t) => a + (num(t.galones) || 0), 0);
      const gastoCombustible = listaComb.reduce((a, t) => a + (num(t.valor_total) || 0), 0);
      const gasto = lista.reduce((a, t) => a + (num(t.valor_total) || 0), 0);
      const gastoOtros = gasto - gastoCombustible;
      const galonesOtros = lista.filter((t) => !esCombustible(t)).reduce((a, t) => a + (num(t.galones) || 0), 0);
      // El precio por galón que se usa para valorar la diferencia debe ser el del
      // combustible: mezclarlo con la urea, mucho más barata, lo subestimaría.
      const precioPromedio = galones ? gastoCombustible / galones : 0;

      const pares = paresRendimiento(lista);
      const km = pares.reduce((a, p) => a + p.km, 0);
      const galonesMedidos = pares.reduce((a, p) => a + p.galones, 0);
      const rendimientoReal = km && galonesMedidos ? km / galonesMedidos : null;

      // Línea base: 1) rendimiento esperado del vehículo  2) histórico anterior al período  3) su propio histórico
      let base = num(v.rendimiento_esperado), referencia = "ficha";
      if (!base) {
        const inicio = o.desde ? new Date(o.desde).getTime() : null;
        const antiguos = paresRendimiento(historico).filter((p) => (inicio ? p.fecha < inicio : true));
        if (antiguos.length >= 3 && inicio) { base = mediana(antiguos.map((p) => p.kmGalon)); referencia = "historico"; }
        else { base = mediana(paresRendimiento(historico).map((p) => p.kmGalon)); referencia = "propio"; }
      }

      const galonesTeoricos = base && km ? km / base : null;
      const diferenciaGal = galonesTeoricos !== null ? galonesMedidos - galonesTeoricos : null;
      const diferenciaPct = galonesTeoricos ? (diferenciaGal / galonesTeoricos) * 100 : null;
      const valorDiferencia = diferenciaGal !== null && diferenciaGal > 0 ? diferenciaGal * precioPromedio : 0;

      // Alertas del período
      let puntosAlerta = 0, nAlertas = 0, conAlerta = 0;
      const detalleAlertas = {};
      lista.forEach((t) => {
        const al = alertasDe(t.id);
        if (al.length) conAlerta++;
        al.forEach((a) => { puntosAlerta += pesoAlerta(a); nAlertas++; detalleAlertas[a.tipo] = (detalleAlertas[a.tipo] || 0) + 1; });
      });

      // ---------- ÍNDICE DE RIESGO (0-100) ----------
      // 40 pts por densidad y gravedad de alertas
      const densidad = lista.length ? puntosAlerta / (lista.length * 3) : 0;   // 3 = peso máximo
      const pAlertas = Math.min(40, densidad * 40 * 2);
      // 35 pts por exceso de consumo frente a la línea base
      const exceso = diferenciaPct !== null ? Math.max(0, diferenciaPct) : 0;
      const pBalance = Math.min(35, (exceso / 20) * 35);                       // 20 % de exceso = puntaje máximo
      // 25 pts por caída del rendimiento frente a la base
      const caida = base && rendimientoReal ? Math.max(0, (1 - rendimientoReal / base) * 100) : 0;
      const pRendimiento = Math.min(25, (caida / 25) * 25);                    // 25 % de caída = puntaje máximo

      const indice = Math.round(pAlertas + pBalance + pRendimiento);
      const confiable = referencia === "ficha" && pares.length >= 3;

      vehiculosRiesgo.push({
        placa, vehiculo: v.marca_modelo || "", conductor: nombreDe(v.conductor_id), conductor_id: v.conductor_id || null,
        tanqueos: lista.length, galones, gasto, gastoCombustible, gastoOtros, galonesOtros, precioPromedio, km,
        rendimientoReal, base, referencia, confiable,
        galonesTeoricos, diferenciaGal, diferenciaPct, valorDiferencia,
        conAlerta, nAlertas, detalleAlertas,
        indice, nivel: nivelDe(indice),
        desglose: { alertas: Math.round(pAlertas), balance: Math.round(pBalance), rendimiento: Math.round(pRendimiento) },
      });
    });

    vehiculosRiesgo.sort((a, b) => b.indice - a.indice);

    // ---------- RIESGO POR CONDUCTOR ----------
    const porConductor = {};
    validos.forEach((t) => {
      const id = t.conductor_id || "sin";
      const c = (porConductor[id] = porConductor[id] || {
        id, nombre: id === "sin" ? "Sin conductor" : nombreDe(id), tanqueos: 0, galones: 0, gasto: 0,
        conAlerta: 0, puntos: 0, detalleAlertas: {}, placas: new Set(),
      });
      c.tanqueos++; c.gasto += num(t.valor_total) || 0; c.placas.add(t.placa);
      if (esCombustible(t)) c.galones += num(t.galones) || 0;
      const al = alertasDe(t.id);
      if (al.length) c.conAlerta++;
      al.forEach((a) => { c.puntos += pesoAlerta(a); c.detalleAlertas[a.tipo] = (c.detalleAlertas[a.tipo] || 0) + 1; });
    });
    const conductoresRiesgo = Object.values(porConductor).map((c) => {
      const densidad = c.tanqueos ? c.puntos / (c.tanqueos * 3) : 0;
      // Exceso de los vehículos que condujo, ponderado por los galones que él cargó
      const suyos = vehiculosRiesgo.filter((v) => validos.some((t) => t.placa === v.placa && (t.conductor_id || "sin") === c.id));
      const galSuyos = suyos.reduce((a, v) => a + v.galones, 0) || 1;
      const excesoPond = suyos.reduce((a, v) => a + Math.max(0, v.diferenciaPct || 0) * (v.galones / galSuyos), 0);
      const pAlertas = Math.min(60, densidad * 60 * 2);
      const pBalance = Math.min(40, (excesoPond / 20) * 40);
      const indice = Math.round(pAlertas + pBalance);
      return { ...c, placas: [...c.placas], excesoPct: excesoPond, indice, nivel: nivelDe(indice),
               desglose: { alertas: Math.round(pAlertas), balance: Math.round(pBalance), rendimiento: 0 } };
    }).sort((a, b) => b.indice - a.indice);

    // ---------- TOTALES ----------
    const totales = {
      tanqueos: validos.length,
      galones: vehiculosRiesgo.reduce((a, v) => a + v.galones, 0),
      gasto: vehiculosRiesgo.reduce((a, v) => a + v.gasto, 0),
      gastoCombustible: vehiculosRiesgo.reduce((a, v) => a + v.gastoCombustible, 0),
      gastoOtros: vehiculosRiesgo.reduce((a, v) => a + v.gastoOtros, 0),
      galonesOtros: vehiculosRiesgo.reduce((a, v) => a + v.galonesOtros, 0),
      galonesExceso: vehiculosRiesgo.reduce((a, v) => a + Math.max(0, v.diferenciaGal || 0), 0),
      valorExceso: vehiculosRiesgo.reduce((a, v) => a + v.valorDiferencia, 0),
      conAlerta: vehiculosRiesgo.reduce((a, v) => a + v.conAlerta, 0),
      vehiculosEnRiesgo: vehiculosRiesgo.filter((v) => v.indice >= 45).length,
      vehiculosConcluyentes: vehiculosRiesgo.filter((v) => v.confiable).length,
      km: vehiculosRiesgo.reduce((a, v) => a + v.km, 0),
    };
    totales.porcentajeExceso = totales.galones ? (totales.galonesExceso / totales.galones) * 100 : 0;

    return { vehiculos: vehiculosRiesgo, conductores: conductoresRiesgo, totales, periodo: { desde: o.desde, hasta: o.hasta } };
  }

  /** Texto explicativo de la referencia usada para el balance. */
  const EXPLICA_REFERENCIA = {
    ficha: "Comparado contra el rendimiento esperado registrado en el vehículo. Resultado concluyente.",
    historico: "Comparado contra el propio histórico del vehículo anterior al período. Detecta deterioro, no el nivel absoluto.",
    propio: "Comparado contra el propio promedio del vehículo: indicativo. Registra el rendimiento esperado del vehículo para que el resultado sea concluyente.",
  };

  return { analizar, nivelDe, NIVELES, EXPLICA_REFERENCIA };
})();
