/* ============================================================
   CONTROL DE CONSUMOS ANÓMALOS
   Analiza los tanqueos y señala los que se salen del patrón:
   más galones de los que cabe en el tanque, precio por galón fuera
   de mercado, caída de rendimiento (km/galón), dos tanqueos muy
   seguidos, kilometraje que retrocede o recibo repetido.
   No modifica nada: solo marca para que el administrador revise.

   Los insumos que no son combustible (urea / AdBlue, ver
   KE_CONFIG.TIPOS_NO_COMBUSTIBLE) quedan fuera de las reglas que miden
   consumo —capacidad del tanque, frecuencia y rendimiento— pero siguen
   sujetos a las demás.
   ============================================================ */
window.KE_ALERTAS = (function () {

  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const mediana = (arr) => {
    if (!arr.length) return null;
    const a = [...arr].sort((x, y) => x - y), m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  const HORA = 3600000;
  const placasDe = (lista) => [...new Set(lista.map((t) => t.placa))];

  const TIPOS = {
    capacidad:   { nivel: "alta",  etiqueta: "Supera el tanque",            peso: 3 },
    kilometraje: { nivel: "alta",  etiqueta: "Kilometraje inconsistente",   peso: 3 },
    duplicado:   { nivel: "alta",  etiqueta: "Recibo repetido",             peso: 3 },
    aritmetica:  { nivel: "alta",  etiqueta: "El total no cuadra",          peso: 3 },
    rendimiento: { nivel: "media", etiqueta: "Rendimiento bajo",            peso: 2 },
    frecuencia:  { nivel: "media", etiqueta: "Tanqueos muy seguidos",       peso: 2 },
    jornada:     { nivel: "media", etiqueta: "Fuera de jornada",            peso: 2 },
    precio:      { nivel: "baja",  etiqueta: "Precio fuera de rango",       peso: 1 },
    conductor:   { nivel: "baja",  etiqueta: "Conductor no asignado",       peso: 1 },
    estacion:    { nivel: "baja",  etiqueta: "Estación inusual",            peso: 1 },
  };

  /**
   * @param tanqueos lista completa (se ignoran los rechazados para las estadísticas)
   * @param vehiculos lista de vehículos (usa capacidad_tanque y rendimiento_esperado)
   * @param opciones configuración KE_CONFIG.ALERTAS
   * @returns { porId: Map(id → [{tipo, nivel, texto}]), rendimiento: { placa → {kmGalon, muestras} }, total }
   */
  function analizar(tanqueos, vehiculos, opciones) {
    const o = Object.assign({ activas: true, margenCapacidadTanque: 10, variacionPrecioGalon: 20,
      caidaRendimiento: 25, horasEntreTanqueos: 8, revisarKilometraje: true,
      toleranciaAritmetica: 2, avisarConductorNoAsignado: true, avisarEstacionInusual: true,
      jornada: { dias: [1, 2, 3, 4, 5, 6], desde: "05:00", hasta: "20:00" } }, opciones || {});
    const porId = new Map();
    const rendimiento = {};
    if (!o.activas) return { porId, rendimiento, total: 0 };

    // ¿Es combustible que mueve el vehículo? La urea (AdBlue) y similares no lo son:
    // se excluyen de capacidad del tanque, frecuencia y rendimiento, pero sí se les
    // revisa el kilometraje, la aritmética del recibo y el resto de controles.
    const esCombustible = (window.KE_CONFIG && KE_CONFIG.esCombustible)
      ? KE_CONFIG.esCombustible
      : (() => {
          const lista = (o.tiposNoCombustible || []).map((s) => String(s).trim().toLowerCase());
          return (t) => !lista.includes(String((t && t.tipo_combustible) || "").trim().toLowerCase());
        })();

    const agregar = (id, tipo, texto) => {
      if (!porId.has(id)) porId.set(id, []);
      porId.get(id).push({ tipo, nivel: TIPOS[tipo].nivel, etiqueta: TIPOS[tipo].etiqueta, texto });
    };

    const vehiculoDe = (placa) => vehiculos.find((v) => v.placa === placa) || {};
    const validos = tanqueos.filter((t) => t.estado !== "rechazado");
    const soloCombustible = validos.filter(esCombustible);

    // ---------- 1. Capacidad del tanque ----------
    // La urea va a un depósito propio, mucho más pequeño: no se compara con el tanque.
    soloCombustible.forEach((t) => {
      const cap = num(vehiculoDe(t.placa).capacidad_tanque);
      const gal = num(t.galones);
      if (cap && gal && gal > cap * (1 + o.margenCapacidadTanque / 100)) {
        agregar(t.id, "capacidad", `Se registraron ${gal.toFixed(2)} galones y el tanque del vehículo es de ${cap} galones.`);
      }
    });

    // ---------- 2. Precio por galón fuera de rango ----------
    const porTipo = {};
    validos.forEach((t) => { (porTipo[t.tipo_combustible] = porTipo[t.tipo_combustible] || []).push(t); });
    Object.values(porTipo).forEach((lista) => {
      lista.forEach((t) => {
        const fecha = new Date(t.fecha_tanqueo).getTime();
        const cercanos = lista.filter((x) => x.id !== t.id && Math.abs(new Date(x.fecha_tanqueo).getTime() - fecha) <= 45 * 24 * HORA)
          .map((x) => num(x.valor_galon)).filter(Boolean);
        if (cercanos.length < 3) return;
        const ref = mediana(cercanos), v = num(t.valor_galon);
        if (!ref || !v) return;
        const desvio = ((v - ref) / ref) * 100;
        if (Math.abs(desvio) > o.variacionPrecioGalon) {
          agregar(t.id, "precio", `El precio por galón (${Math.round(v).toLocaleString("es-CO")}) está ${desvio > 0 ? "por encima" : "por debajo"} del habitual (${Math.round(ref).toLocaleString("es-CO")}) en ${Math.abs(desvio).toFixed(0)} %.`);
        }
      });
    });

    // ---------- 3. Por vehículo: rendimiento, frecuencia, kilometraje ----------
    const placas = placasDe(validos);
    placas.forEach((placa) => {
      const lista = validos.filter((t) => t.placa === placa)
        .sort((a, b) => new Date(a.fecha_tanqueo) - new Date(b.fecha_tanqueo));
      // Para frecuencia y rendimiento solo cuentan las cargas de combustible: una
      // parada a cargar urea no es un tanqueo ni aporta galones que muevan el vehículo.
      const listaComb = lista.filter(esCombustible);

      // 3a. Tanqueos muy seguidos
      for (let i = 1; i < listaComb.length; i++) {
        const horas = (new Date(listaComb[i].fecha_tanqueo) - new Date(listaComb[i - 1].fecha_tanqueo)) / HORA;
        if (horas >= 0 && horas < o.horasEntreTanqueos) {
          agregar(listaComb[i].id, "frecuencia", `Hay otro tanqueo del mismo vehículo ${horas < 1 ? "hace menos de una hora" : "hace " + horas.toFixed(1) + " horas"} (recibo ${listaComb[i - 1].numero_recibo}).`);
        }
      }

      // 3b. Kilometraje que retrocede. Se revisa en TODOS los registros, incluidos
      //     los de urea: un odómetro mal leído es un error en cualquier caso.
      if (o.revisarKilometraje) {
        const conKmTodos = lista.filter((t) => num(t.kilometraje));
        for (let i = 1; i < conKmTodos.length; i++) {
          const antes = conKmTodos[i - 1], ahora = conKmTodos[i];
          if (num(ahora.kilometraje) - num(antes.kilometraje) < 0) {
            agregar(ahora.id, "kilometraje", `El kilometraje (${num(ahora.kilometraje).toLocaleString("es-CO")}) es menor que el del registro anterior (${num(antes.kilometraje).toLocaleString("es-CO")}).`);
          }
        }
      }

      // 3c. Rendimiento: km por galón entre cargas de combustible consecutivas
      const conKm = listaComb.filter((t) => num(t.kilometraje));
      const pares = [];
      for (let i = 1; i < conKm.length; i++) {
        const antes = conKm[i - 1], ahora = conKm[i];
        const dif = num(ahora.kilometraje) - num(antes.kilometraje);
        const gal = num(ahora.galones);
        if (dif > 0 && gal > 0) pares.push({ t: ahora, kmGalon: dif / gal, km: dif });
      }
      if (pares.length) {
        const esperado = num(vehiculoDe(placa).rendimiento_esperado) || mediana(pares.map((p) => p.kmGalon));
        rendimiento[placa] = { kmGalon: mediana(pares.map((p) => p.kmGalon)), muestras: pares.length, km: pares.reduce((a, p) => a + p.km, 0) };
        if (pares.length >= 3 && esperado) {
          const limite = esperado * (1 - o.caidaRendimiento / 100);
          pares.forEach((p) => {
            if (p.kmGalon < limite) {
              agregar(p.t.id, "rendimiento", `Rindió ${p.kmGalon.toFixed(1)} km/galón, muy por debajo de lo normal del vehículo (${esperado.toFixed(1)} km/galón).`);
            }
          });
        }
      }
    });

    // ---------- 3b. El total no cuadra con galones × precio ----------
    validos.forEach((t) => {
      const g = num(t.galones), p = num(t.valor_galon), total = num(t.valor_total);
      if (!g || !p || !total) return;
      const calculado = g * p;
      const desvio = Math.abs(calculado - total) / total * 100;
      // se tolera el redondeo normal del surtidor
      if (desvio > Math.max(o.toleranciaAritmetica, 0.5) && Math.abs(calculado - total) > 500) {
        agregar(t.id, "aritmetica", `${g} galones × ${Math.round(p).toLocaleString("es-CO")} son ${Math.round(calculado).toLocaleString("es-CO")}, pero se registró un total de ${Math.round(total).toLocaleString("es-CO")}.`);
      }
    });

    // ---------- 3c. Tanqueo fuera de la jornada laboral ----------
    if (o.jornada && o.jornada.dias && o.jornada.dias.length) {
      const aMin = (hhmm) => { const [h, m] = String(hhmm || "00:00").split(":").map(Number); return h * 60 + (m || 0); };
      const desde = aMin(o.jornada.desde), hasta = aMin(o.jornada.hasta);
      const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
      validos.forEach((t) => {
        const f = new Date(t.fecha_tanqueo);
        if (isNaN(f)) return;
        const minuto = f.getHours() * 60 + f.getMinutes();
        // Exactamente medianoche suele significar "fecha sin hora conocida": no se evalúa,
        // para no generar alertas falsas en registros cargados manualmente.
        if (minuto === 0) return;
        const diaMal = !o.jornada.dias.includes(f.getDay());
        const horaMal = minuto < desde || minuto > hasta;
        if (diaMal || horaMal) {
          agregar(t.id, "jornada", `Tanqueo registrado el ${DIAS[f.getDay()]} a las ${String(f.getHours()).padStart(2, "0")}:${String(f.getMinutes()).padStart(2, "0")}` +
            (diaMal ? ", día no laboral." : `, fuera del horario habitual (${o.jornada.desde} a ${o.jornada.hasta}).`));
        }
      });
    }

    // ---------- 3d. Lo tanqueó un conductor distinto al asignado ----------
    if (o.avisarConductorNoAsignado) {
      validos.forEach((t) => {
        const v = vehiculoDe(t.placa);
        if (v && v.conductor_id && t.conductor_id && v.conductor_id !== t.conductor_id) {
          agregar(t.id, "conductor", "El vehículo tiene otro conductor asignado. Verifica que el cambio estuviera autorizado.");
        }
      });
    }

    // ---------- 3e. Estación usada una sola vez por ese vehículo ----------
    if (o.avisarEstacionInusual) {
      placasDe(validos).forEach((placa) => {
        const lista = validos.filter((t) => t.placa === placa && (t.estacion || "").trim());
        if (lista.length < 10) return;
        const cuenta = {};
        lista.forEach((t) => { const k = t.estacion.trim().toUpperCase(); cuenta[k] = (cuenta[k] || 0) + 1; });
        lista.forEach((t) => {
          if (cuenta[t.estacion.trim().toUpperCase()] === 1) {
            agregar(t.id, "estacion", `Es la única vez que este vehículo tanqueó en "${t.estacion.trim()}".`);
          }
        });
      });
    }

    // ---------- 4. Mismo número de recibo en vehículos distintos ----------
    const porRecibo = {};
    validos.forEach((t) => { const k = String(t.numero_recibo || "").trim().toUpperCase(); if (k) (porRecibo[k] = porRecibo[k] || []).push(t); });
    Object.entries(porRecibo).forEach(([recibo, lista]) => {
      if (lista.length < 2) return;
      lista.forEach((t) => agregar(t.id, "duplicado", `El recibo ${recibo} aparece en ${lista.length} tanqueos (placas: ${[...new Set(lista.map((x) => x.placa))].join(", ")}).`));
    });

    let total = 0; porId.forEach((a) => (total += a.length));
    return { porId, rendimiento, total };
  }

  const NIVEL_ORDEN = { alta: 0, media: 1, baja: 2 };
  /** Devuelve el nivel más grave de una lista de alertas. */
  function nivelMaximo(lista) {
    if (!lista || !lista.length) return null;
    return lista.slice().sort((a, b) => NIVEL_ORDEN[a.nivel] - NIVEL_ORDEN[b.nivel])[0].nivel;
  }

  return { analizar, nivelMaximo, TIPOS };
})();
