(function () {
  const parametros = new URLSearchParams(window.location.search);
  const idMesa = parametros.get("mesa") || "default";
  const canalTv = typeof BroadcastChannel === "function"
    ? new BroadcastChannel(`canal_cronometro_${idMesa}`)
    : null;

  let enMarcha = false;
  let tiempoInicio = 0;
  let tiempoAcumulado = 0;
  let limiteMs = 0;
  let animacionTV = null;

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

  function actualizarReloj() {
    if (!enMarcha) return;

    const transcurrido = tiempoAcumulado + (Date.now() - tiempoInicio);
    const display = document.getElementById("displayTV");

    if (!display) return;

    // Mientras corre: solo mm:ss para el estadio
    display.innerText = formatearTiempo(transcurrido, false);

    if (limiteMs > 0 && transcurrido >= limiteMs) {
      display.classList.add("tiempo-agotado");
    } else {
      display.classList.remove("tiempo-agotado");
    }

    animacionTV = requestAnimationFrame(actualizarReloj);
  }

  function mostrarNotasEnTV(datos) {
    const contenedor = document.getElementById("notasTV");
    if (!contenedor) return;

    if (!datos || !Array.isArray(datos.notas)) {
      contenedor.replaceChildren();
      contenedor.hidden = true;
      return;
    }

    const titulo = document.createElement("div");
    titulo.className = "notas-tv-titulo";
    titulo.textContent = `Puntuaciones · Ronda ${Number(datos.ronda) || 1}`;

    const lista = document.createElement("div");
    lista.className = "notas-tv-lista";
    if (datos.notas.length === 3) lista.classList.add("notas-tv-lista-tres-jueces");
    datos.notas.forEach((dato, indice) => {
      const juez = Number(dato?.juez) || indice + 1;
      const nota = Number.isInteger(dato?.nota) && dato.nota >= 0 && dato.nota <= 100
        ? String(dato.nota)
        : "—";
      const celda = document.createElement("div");
      celda.className = "nota-tv";
      celda.textContent = `Juez ${juez}: ${nota}`;
      lista.append(celda);
    });

    contenedor.replaceChildren(titulo, lista);
    contenedor.hidden = false;
  }

  function manejarComando(comando) {
    if (!comando || typeof comando !== "object") return;
    const display = document.getElementById("displayTV");
    const formaDisplay = document.getElementById("nombreFormaTV");
    const competidorDisplay = document.getElementById("nombreCompetidor");

    if (comando.accion === "NOTAS_REVELADAS") {
      mostrarNotasEnTV(comando);
      return;
    }

    limiteMs = Number(comando.limite) || 0;
    if (competidorDisplay) {
      competidorDisplay.innerText = comando.nombreCompetidor?.trim() || "-";
    }

    if (comando.accion === "INICIAR" || comando.accion === "ESTADO") {
      tiempoInicio = Number(comando.timestamp) || Date.now();
      tiempoAcumulado = Number(comando.tiempoAcumulado) || 0;
      enMarcha = comando.accion === "INICIAR" || comando.enMarcha === true;
      if (formaDisplay) formaDisplay.innerText = comando.nombreForma || "-";
      if (comando.accion === "ESTADO") mostrarNotasEnTV(comando.notasReveladas);

      if (animacionTV) cancelAnimationFrame(animacionTV);
      if (enMarcha) {
        actualizarReloj();
      } else {
        if (display) display.innerText = formatearTiempo(tiempoAcumulado, true);
        if (display && limiteMs > 0 && tiempoAcumulado >= limiteMs) {
          display.classList.add("tiempo-agotado");
        } else {
          display?.classList.remove("tiempo-agotado");
        }
      }
    } else if (comando.accion === "PAUSAR") {
      enMarcha = false;

      if (animacionTV) cancelAnimationFrame(animacionTV);
      tiempoAcumulado = Number(comando.tiempoAcumulado) || 0;

      // Al pausar: muestra el tiempo final exacto con milésimas
      if (display) display.innerText = formatearTiempo(tiempoAcumulado, true);
      if (formaDisplay) formaDisplay.innerText = comando.nombreForma || "-";
    } else if (comando.accion === "REINICIAR") {
      enMarcha = false;

      if (animacionTV) cancelAnimationFrame(animacionTV);
      tiempoAcumulado = 0;

      if (display) {
        display.innerText = "00:00:000";
        display.classList.remove("tiempo-agotado");
      }

      if (formaDisplay) {
        formaDisplay.innerText = comando.nombreForma || "-";
      }
      mostrarNotasEnTV(null);
    }
  }

  canalTv?.addEventListener("message", (event) => manejarComando(event.data));
  canalTv?.postMessage({ accion: "SOLICITAR_ESTADO" });
})();
