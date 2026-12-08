(function () {
  const parametros = new URLSearchParams(window.location.search);
  const idMesa = parametros.get("mesa") || "default";
  const canalTv = typeof BroadcastChannel === "function"
    ? new BroadcastChannel(`canal_cronometro_${idMesa}`)
    : null;

  let tiempoInicio = 0;
  let tiempoAcumulado = 0;
  let enMarcha = false;
  let limiteActualMs = 0;
  let formaActual = "-";
  let nombreCompetidorActual = "-";
  let idCompetidorActual = null;
  let notasTVActuales = null;
  let enlaceQrJueces = null;
  let animacionPC = null;

  function obtenerLimiteMs(nombreForma) {
    const tiempoTexto = window.TorneoTules?.TULES[nombreForma];
    if (!tiempoTexto) return 0;
    return parseInt(tiempoTexto, 10) * 1000;
  }

  // Si incluirMs es true, muestra mm:ss:ms; si es false, solo mm:ss
  function formatearTiempo(milisegundosTotales, incluirMs = false) {
    const min = Math.floor(milisegundosTotales / 60000)
      .toString()
      .padStart(2, "0");
    const seg = Math.floor((milisegundosTotales % 60000) / 1000)
      .toString()
      .padStart(2, "0");

    if (!incluirMs) {
      const decima = Math.floor((milisegundosTotales % 1000) / 100);
      return `${min}:${seg}.${decima}`;
    }

    const ms = (milisegundosTotales % 1000).toString().padStart(3, "0");
    return `${min}:${seg}:${ms}`;
  }

  function emitirATV(accion) {
    const comando = {
      accion: accion,
      nombreForma: formaActual,
      nombreCompetidor: nombreCompetidorActual,
      limite: limiteActualMs,
      tiempoAcumulado: tiempoAcumulado,
      timestamp: Date.now(),
    };
    canalTv?.postMessage(comando);
  }

  function emitirEstadoATV() {
    canalTv?.postMessage({
      accion: "ESTADO",
      nombreForma: formaActual,
      nombreCompetidor: nombreCompetidorActual,
      limite: limiteActualMs,
      tiempoAcumulado,
      timestamp: tiempoInicio,
      enMarcha,
      notasReveladas: notasTVActuales,
      enlaceQrJueces,
    });
  }

  function actualizarQrJueces(enlace) {
    enlaceQrJueces = typeof enlace === "string" && enlace ? enlace : null;
    canalTv?.postMessage({ accion: "QR_JUECES", enlace: enlaceQrJueces });
  }

  function mostrarNotasEnTV(datos) {
    if (!Array.isArray(datos?.notas)) return false;

    notasTVActuales = {
      nombreCompetidor: datos.nombreCompetidor || nombreCompetidorActual,
      nombreForma: datos.nombreForma || formaActual,
      ronda: Number(datos.ronda) || 1,
      notas: datos.notas,
    };
    canalTv?.postMessage({
      accion: "NOTAS_REVELADAS",
      ...notasTVActuales,
    });
    return !!canalTv;
  }

  function buclePC() {
    if (!enMarcha) return;
    const transcurrido = tiempoAcumulado + (Date.now() - tiempoInicio);

    const displayPC = document.getElementById("displayCronometroPC");
    if (displayPC) {
      // Mientras corre: solo mm:ss
      displayPC.innerText = formatearTiempo(transcurrido, false);
      displayPC.style.color = limiteActualMs > 0 && transcurrido >= limiteActualMs ? "#dc3545" : "white";
    }

    animacionPC = requestAnimationFrame(buclePC);
  }

  function iniciar() {
    if (enMarcha) return;
    tiempoInicio = Date.now();
    enMarcha = true;
    emitirATV("INICIAR");
    if (animacionPC) cancelAnimationFrame(animacionPC);
    buclePC();
  }

  function pausar() {
    if (!enMarcha) return;
    enMarcha = false;
    if (animacionPC) cancelAnimationFrame(animacionPC);
    tiempoAcumulado += Date.now() - tiempoInicio;
    emitirATV("PAUSAR");

    // Al pausar: se revelan las milésimas
    const displayPC = document.getElementById("displayCronometroPC");
    if (displayPC) {
      displayPC.innerText = formatearTiempo(tiempoAcumulado, true);
    }
  }

  function alternar() {
    if (enMarcha) {
      pausar();
    } else {
      iniciar();
    }
  }

  function mostrarFormaEnWidget() {
    const el = document.getElementById("formaCronometro");
    if (!el) return;
    el.textContent = formaActual !== "-" ? formaActual : "Sin forma";
    el.title = el.textContent;
  }

  function actualizarCompetidor(nombreCompetidor, idCompetidor = null) {
    if (idCompetidor === null || idCompetidor !== idCompetidorActual) return;

    nombreCompetidorActual = nombreCompetidor?.trim() || "-";
    emitirEstadoATV();
  }

  function reiniciar(nombreForma = null, nombreCompetidor = null, idCompetidor = null) {
    pausar();
    tiempoInicio = 0;
    tiempoAcumulado = 0;
    enMarcha = false;
    notasTVActuales = null;

    if (nombreCompetidor) {
      nombreCompetidorActual = nombreCompetidor.trim();
      idCompetidorActual = idCompetidor;
    } else {
      nombreCompetidorActual = "-";
      idCompetidorActual = null;
    }

    if (nombreForma && nombreForma !== "-") {
      formaActual = nombreForma;
      limiteActualMs = obtenerLimiteMs(nombreForma);
    } else {
      formaActual = "-";
      limiteActualMs = 0;
    }

    const displayPC = document.getElementById("displayCronometroPC");
    if (displayPC) {
      displayPC.innerText = "00:00:000";
      displayPC.style.color = "white";
    }
    mostrarFormaEnWidget();
    emitirATV("REINICIAR");
  }

  function abrirTV() {
    const urlParams = new URLSearchParams(window.location.search);
    const idMesa = urlParams.get("mesa");
    window.open(`./pages/marcador.html?mesa=${idMesa}`, "MarcadorTV", "width=800,height=600");
  }

  function estaEnUso() {
    return enMarcha || tiempoAcumulado > 0;
  }

  canalTv?.addEventListener("message", (event) => {
    if (event.data?.accion === "SOLICITAR_ESTADO") emitirEstadoATV();
  });

  window.TorneoCronometro = {
    iniciar,
    pausar,
    alternar,
    reiniciar,
    actualizarCompetidor,
    mostrarNotasEnTV,
    actualizarQrJueces,
    abrirTV,
    estaEnUso,
  };
})();
