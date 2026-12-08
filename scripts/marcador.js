(function () {
  const parametros = new URLSearchParams(window.location.search);
  const idMesa = parametros.get("mesa") || "default";
  const QRCODE_URL = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
  const canalTv = typeof BroadcastChannel === "function"
    ? new BroadcastChannel(`canal_cronometro_${idMesa}`)
    : null;

  let enMarcha = false;
  let tiempoInicio = 0;
  let tiempoAcumulado = 0;
  let limiteMs = 0;
  let animacionTV = null;
  let promesaQr = null;
  let enlaceQrJuecesActual = null;

  function obtenerQRCode() {
    if (window.QRCode) return Promise.resolve(window.QRCode);
    if (promesaQr) return promesaQr;

    promesaQr = new Promise((resolve, reject) => {
      let script = document.querySelector("script[data-qrcode]");
      if (!script) {
        script = document.createElement("script");
        script.dataset.qrcode = "true";
        document.head.append(script);
      }

      let finalizado = false;
      const timeout = window.setTimeout(() => terminar(new Error("Tiempo de espera agotado")), 10000);
      const terminar = (error) => {
        if (finalizado) return;
        finalizado = true;
        window.clearTimeout(timeout);
        script.removeEventListener("load", alCargar);
        script.removeEventListener("error", alFallar);
        if (error) reject(error);
        else resolve(window.QRCode);
      };
      const alCargar = () => {
        if (window.QRCode) terminar(null);
        else terminar(new Error("La librería QR no está disponible"));
      };
      const alFallar = () => terminar(new Error("No se pudo cargar la librería QR"));

      script.addEventListener("load", alCargar, { once: true });
      script.addEventListener("error", alFallar, { once: true });
      if (!script.hasAttribute("src")) {
        script.async = true;
        script.src = script.dataset.src || QRCODE_URL;
      }
      if (window.QRCode) terminar(null);
    }).catch((error) => {
      promesaQr = null;
      throw error;
    });

    return promesaQr;
  }

  async function actualizarQrJueces(enlace) {
    const panel = document.getElementById("qrJuecesTVPanel");
    const contenedor = document.getElementById("qrJuecesTV");
    const link = document.getElementById("linkJuecesTV");
    if (!panel || !contenedor || !link) return;

    if (typeof enlace !== "string" || !enlace) {
      enlaceQrJuecesActual = null;
      panel.hidden = true;
      contenedor.replaceChildren();
      link.removeAttribute("href");
      return;
    }

    if (enlace === enlaceQrJuecesActual && !panel.hidden) return;
    enlaceQrJuecesActual = enlace;
    panel.hidden = false;
    link.href = enlace;
    contenedor.replaceChildren();

    try {
      const QRCodeConstructor = await obtenerQRCode();
      if (enlaceQrJuecesActual !== enlace) return;
      new QRCodeConstructor(contenedor, {
        text: enlace,
        width: 192,
        height: 192,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCodeConstructor.CorrectLevel.M,
      });
    } catch (error) {
      if (enlaceQrJuecesActual !== enlace) return;
      console.error("No se pudo generar el QR de jueces en el monitor.", error);
      contenedor.textContent = "No se pudo generar el código QR.";
    }
  }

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

    if (comando.accion === "QR_JUECES") {
      actualizarQrJueces(comando.enlace);
      return;
    }

    if (comando.accion === "NOTAS_REVELADAS") {
      mostrarNotasEnTV(comando);
      return;
    }

    if (comando.accion === "ESTADO") actualizarQrJueces(comando.enlaceQrJueces);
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
