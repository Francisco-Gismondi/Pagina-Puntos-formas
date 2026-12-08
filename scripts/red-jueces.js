(function () {
  const PEERJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js";
  const QRCODE_URL = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
  const jueces = [1, 2, 3, 4, 5];
  const conexiones = new Map();
  const juecesPorConexion = new WeakMap();
  const votos = new Map();

  let peer = null;
  let contextoActivo = null;
  let votacionHabilitada = false;
  let notasReveladas = false;
  let controles = null;
  let promesaPeer = null;
  let promesaQr = null;
  let inicioEnCurso = false;

  function obtenerCodigoSala() {
    const mesa = new URLSearchParams(window.location.search).get("mesa") || window.location.pathname;
    const clave = `torneo-red-sala-${mesa}`;
    let codigo = "";

    try {
      codigo = localStorage.getItem(clave) || "";
    } catch (error) {
      try {
        codigo = sessionStorage.getItem(clave) || "";
      } catch (errorSesion) {
        codigo = "";
      }
    }

    if (codigo) return codigo;

    const caracteres = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const aleatorio = new Uint32Array(6);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(aleatorio);
    } else {
      for (let indice = 0; indice < aleatorio.length; indice++) {
        aleatorio[indice] = Math.floor(Math.random() * 0xffffffff);
      }
    }
    codigo = `TKD-${Array.from(aleatorio, (valor) => caracteres[valor % caracteres.length]).join("")}`;

    try {
      localStorage.setItem(clave, codigo);
    } catch (error) {
      try {
        sessionStorage.setItem(clave, codigo);
      } catch (errorSesion) {
        // El código permanece válido mientras esta pestaña siga abierta.
      }
    }

    return codigo;
  }

  function establecerEstado(mensaje) {
    if (controles?.estado) controles.estado.textContent = mensaje;
  }

  function obtenerEnlaceJuez() {
    const enlace = new URL("./pages/juez.html", window.location.href);
    enlace.searchParams.set("sala", controles.sala.value);
    const linkVista = document.getElementById("linkVistaJuez");
    const linkQr = document.getElementById("linkQrJueces");
    if (linkVista) linkVista.href = enlace.href;
    if (linkQr) linkQr.href = enlace.href;
    return enlace.href;
  }

  function obtenerNombreCompetidor(id) {
    return document.getElementById(`nombre_${id}`)?.value.trim() || `Competidor ${id}`;
  }

  function actualizarSelectoresCompetidor() {
    if (!controles?.competidor || !window.appTorneo?.listarCompetidores) return;

    const valorAnterior = controles.competidor.value;
    const competidores = window.appTorneo.listarCompetidores();
    controles.competidor.replaceChildren();

    competidores.forEach((competidor) => {
      const opcion = document.createElement("option");
      opcion.value = String(competidor.id);
      opcion.textContent = `${competidor.id} - ${competidor.nombre || `Competidor ${competidor.id}`}`;
      controles.competidor.append(opcion);
    });

    if (competidores.some((competidor) => String(competidor.id) === valorAnterior)) {
      controles.competidor.value = valorAnterior;
    }
  }

  function obtenerContextoSeleccionado() {
    const id = Number(controles?.competidor?.value);
    const ronda = Number(controles?.ronda?.value);
    if (!Number.isInteger(id) || id < 1 || ![1, 2, 3].includes(ronda)) return null;

    const forma = document.getElementById(`forma_${id}_${ronda}`)?.value || "";
    return { id, ronda, nombre: obtenerNombreCompetidor(id), forma };
  }

  function tieneNotaCargada(juez, contexto) {
    if (votos.has(juez)) return true;
    const nota = document.getElementById(`j${juez}_${contexto.id}_${contexto.ronda}`)?.value.trim();
    return nota !== undefined && /^-?\d+$/.test(nota) && Number.isFinite(Number(nota));
  }

  function hayNotasCompletas(contexto) {
    if (!contexto) return false;
    const juecesActivos = window.appTorneo?.obtenerJuecesActivos?.() || jueces;
    return juecesActivos.length > 0 && juecesActivos.every((juez) => tieneNotaCargada(juez, contexto));
  }

  function hayNotasParaRevelar(contexto) {
    if (!contexto) return false;
    if (contexto.ronda === 3 && document.getElementById(`fila_3_${contexto.id}`)?.dataset.activo !== "true") {
      return false;
    }
    return hayNotasCompletas(contexto);
  }

  function actualizarContextoSeleccionado(sincronizarCronometro = false) {
    const nuevoContexto = obtenerContextoSeleccionado();
    const cambioContexto =
      contextoActivo?.id !== nuevoContexto?.id || contextoActivo?.ronda !== nuevoContexto?.ronda || contextoActivo?.forma !== nuevoContexto?.forma;

    if (cambioContexto && votos.size > 0 && !notasReveladas) {
      establecerEstado("Revelá las notas recibidas antes de cambiar la ronda activa.");
      return false;
    }

    contextoActivo = nuevoContexto;

    if (cambioContexto) {
      votos.clear();
      notasReveladas = false;
      difundirEstado();
    }

    actualizarIndicadores();
    if (sincronizarCronometro && cambioContexto) {
      window.TorneoCronometro?.reiniciar(
        contextoActivo?.forma || null,
        contextoActivo?.nombre,
        contextoActivo?.id,
      );
    }
    return cambioContexto;
  }

  function seleccionarForma(id, ronda) {
    if (!controles?.competidor || !controles?.ronda) return;
    actualizarSelectoresCompetidor();
    controles.competidor.value = String(id);
    controles.ronda.value = String(ronda);
    actualizarContextoSeleccionado();
  }

  function manejarEntradaManual(evento) {
    const coincidencia = /^j[1-5]_(\d+)_([1-3])$/.exec(evento.target?.id || "");
    if (!coincidencia || votacionHabilitada) return;
    if (votos.size > 0 && !notasReveladas) {
      establecerEstado("Revelá las notas recibidas antes de modificar otra puntuación.");
      return;
    }

    const id = Number(coincidencia[1]);
    const ronda = Number(coincidencia[2]);
    const contextoAnterior = contextoActivo;
    actualizarSelectoresCompetidor();
    controles.competidor.value = String(id);
    controles.ronda.value = String(ronda);
    contextoActivo = obtenerContextoSeleccionado();
    const cambioContexto =
      contextoAnterior?.id !== contextoActivo?.id ||
      contextoAnterior?.ronda !== contextoActivo?.ronda ||
      contextoAnterior?.forma !== contextoActivo?.forma;
    votos.clear();
    notasReveladas = false;
    if (cambioContexto) difundirEstado();
    actualizarIndicadores();
  }

  function actualizarIndicadores() {
    const contexto = contextoActivo || obtenerContextoSeleccionado();
    if (controles?.forma) {
      controles.forma.textContent = `Forma activa: ${contexto?.forma || "—"}`;
    }

    jueces.forEach((juez) => {
      const indicador = document.getElementById(`redJuez${juez}`);
      if (!indicador) return;

      const conectado = conexiones.has(juez);
      const votoRecibido = votos.has(juez);
      indicador.dataset.estado = votoRecibido ? "voto" : conectado ? "conectado" : "desconectado";
      const botonDesconectar = document.querySelector(`[data-desconectar-juez="${juez}"]`);
      if (botonDesconectar) {
        botonDesconectar.hidden = !conectado;
        botonDesconectar.disabled = !conectado;
      }
      indicador.setAttribute(
        "aria-label",
        `Juez ${juez}: ${votoRecibido ? "voto recibido" : conectado ? "conectado, esperando voto" : "desconectado"}`,
      );
      indicador.title = indicador.getAttribute("aria-label");
    });

    if (controles?.revelar) {
      controles.revelar.disabled = notasReveladas || !hayNotasParaRevelar(contextoActivo);
    }
  }

  function actualizarControlesMesa() {
    const conectada = Boolean(peer && peer.open && !peer.destroyed);
    const conectando = inicioEnCurso || Boolean(peer && !conectada);
    if (controles?.conectar) {
      controles.conectar.disabled = conectando || conectada;
      controles.conectar.textContent = conectando ? "Conectando..." : conectada ? "Mesa conectada" : "Conectar Mesa";
    }
    if (controles?.votacion) {
      controles.votacion.disabled = !conectada && !votacionHabilitada;
      controles.votacion.textContent = votacionHabilitada ? "Deshabilitar Votación" : "Habilitar Votación";
      controles.votacion.setAttribute("aria-pressed", String(votacionHabilitada));
    }
  }

  function enviarAConexion(conexion, mensaje) {
    if (!conexion || !conexion.open) return;
    try {
      conexion.send(mensaje);
    } catch (error) {
      console.warn("No se pudo enviar el estado de votación al juez.");
    }
  }

  function estadoParaJuez() {
    return {
      tipo: "ESTADO",
      habilitada: votacionHabilitada,
      reveladas: notasReveladas,
      votoRecibido: Array.from(votos.keys()),
      contexto: contextoActivo,
    };
  }

  function difundirEstado() {
    const estado = estadoParaJuez();
    conexiones.forEach((conexion) => enviarAConexion(conexion, estado));
  }

  function cerrarConexionDeJuez(juez, conexion) {
    if (conexiones.get(juez) !== conexion) return;
    conexiones.delete(juez);
    actualizarIndicadores();
    establecerEstado(`Juez ${juez} desconectado.`);
  }

  function desconectarJuez(juez) {
    const conexion = conexiones.get(juez);
    if (!conexion) return;

    enviarAConexion(conexion, {
      tipo: "DESCONECTAR",
      mensaje: "La mesa te desconectó. Podés volver a conectarte.",
    });
    conexiones.delete(juez);
    actualizarIndicadores();
    difundirEstado();
    establecerEstado(`Juez ${juez} desconectado.`);
    window.setTimeout(() => conexion.close(), 300);
  }

  function revelarNotas() {
    if (!contextoActivo || notasReveladas) return false;
    const contextoRevelado = contextoActivo;

    if (!hayNotasCompletas(contextoRevelado)) {
      establecerEstado("Cargá las notas de todos los jueces activos antes de revelar.");
      actualizarIndicadores();
      return false;
    }

    if (contextoRevelado.ronda === 3 && document.getElementById(`fila_3_${contextoRevelado.id}`)?.dataset.activo !== "true") {
      establecerEstado("Activá el desempate del competidor antes de revelar esa ronda.");
      return false;
    }

    for (const juez of votos.keys()) {
      if (!document.getElementById(`j${juez}_${contextoRevelado.id}_${contextoRevelado.ronda}`)) {
        establecerEstado("No se encontraron las celdas de puntuación de la ronda activa.");
        return false;
      }
    }

    votos.forEach((nota, juez) => {
      const input = document.getElementById(`j${juez}_${contextoRevelado.id}_${contextoRevelado.ronda}`);
      input.value = String(nota);
    });

    if (typeof window.appTorneo?.procesarNotas !== "function") {
      establecerEstado("La planilla todavía no está lista para procesar las notas.");
      return false;
    }

    window.appTorneo.procesarNotas(contextoRevelado.id, contextoRevelado.ronda);
    const notasTV = window.appTorneo.obtenerJuecesActivos().map((juez) => {
      const valor = document.getElementById(`j${juez}_${contextoRevelado.id}_${contextoRevelado.ronda}`)?.value.trim();
      return { juez, nota: valor === "" || valor === undefined ? null : Number(valor) };
    });
    if (!notasTV.some((dato) => dato.nota !== null)) {
      establecerEstado("No hay puntuaciones válidas para revelar en esta ronda.");
      actualizarIndicadores();
      return false;
    }

    window.TorneoCronometro?.mostrarNotasEnTV?.({
      nombreCompetidor: contextoRevelado.nombre,
      nombreForma: contextoRevelado.forma,
      ronda: contextoRevelado.ronda,
      notas: notasTV,
    });
    notasReveladas = true;
    votacionHabilitada = false;
    const contextoSeleccionado = obtenerContextoSeleccionado();
    const cambioContexto =
      contextoRevelado.id !== contextoSeleccionado?.id ||
      contextoRevelado.ronda !== contextoSeleccionado?.ronda ||
      contextoRevelado.forma !== contextoSeleccionado?.forma;
    if (cambioContexto) {
      contextoActivo = contextoSeleccionado;
      votos.clear();
      notasReveladas = false;
    }
    actualizarIndicadores();
    actualizarControlesMesa();
    difundirEstado();
    establecerEstado(`Notas reveladas para ${contextoRevelado.nombre}, ronda ${contextoRevelado.ronda}.`);
    return true;
  }

  function registrarConexion(conexion) {
    conexion.on("data", (mensaje) => {
      if (!mensaje || typeof mensaje !== "object") return;

      if (mensaje.tipo === "REGISTRO") {
        const juez = Number(mensaje.juez);
        if (!jueces.includes(juez)) {
          conexion.close();
          return;
        }

        const conexionAnterior = conexiones.get(juez);
        if (conexionAnterior && conexionAnterior !== conexion) {
          enviarAConexion(conexion, {
            tipo: "REGISTRO_RECHAZADO",
            mensaje: `El Juez ${juez} ya está conectado a esta mesa.`,
          });
          window.setTimeout(() => conexion.close(), 200);
          return;
        }

        juecesPorConexion.set(conexion, juez);
        conexiones.set(juez, conexion);
        enviarAConexion(conexion, estadoParaJuez());
        actualizarIndicadores();
        establecerEstado(`Juez ${juez} conectado.`);
        return;
      }

      const juez = juecesPorConexion.get(conexion);
      if (
        mensaje.tipo !== "VOTO" ||
        !juez ||
        Number(mensaje.juez) !== juez ||
        conexiones.get(juez) !== conexion ||
        !votacionHabilitada ||
        notasReveladas ||
        !contextoActivo ||
        votos.has(juez)
      ) {
        return;
      }

      const nota = Number(mensaje.nota);
      if (!Number.isInteger(nota) || nota < 0 || nota > 100) return;

      votos.set(juez, nota);
      enviarAConexion(conexion, { tipo: "ACK", estado: "recibida" });
      actualizarIndicadores();
      difundirEstado();

      if (conexiones.size === 5 && votos.size === 5) revelarNotas();
    });

    conexion.on("close", () => {
      const juez = juecesPorConexion.get(conexion);
      if (juez) cerrarConexionDeJuez(juez, conexion);
    });

    conexion.on("error", () => {
      const juez = juecesPorConexion.get(conexion);
      if (juez) cerrarConexionDeJuez(juez, conexion);
    });
  }

  function obtenerPeerJS() {
    if (window.Peer) return Promise.resolve(window.Peer);
    if (promesaPeer) return promesaPeer;

    promesaPeer = new Promise((resolve, reject) => {
      let script = document.querySelector("script[data-peerjs]");
      if (!script) {
        script = document.createElement("script");
        script.dataset.peerjs = "true";
        document.head.append(script);
      }
      const necesitaCarga = !script.hasAttribute("src");

      let finalizado = false;
      const verificar = () => {
        if (window.Peer) terminar(null, window.Peer);
      };
      const intervalo = window.setInterval(verificar, 100);
      const timeout = window.setTimeout(() => terminar(new Error("Tiempo de espera agotado")), 12000);
      const terminar = (error, PeerConstructor) => {
        if (finalizado) return;
        finalizado = true;
        window.clearInterval(intervalo);
        window.clearTimeout(timeout);
        script.removeEventListener("error", alFallar);
        if (error) reject(error);
        else resolve(PeerConstructor);
      };
      const alFallar = () => terminar(new Error("No se pudo cargar PeerJS"));

      script.addEventListener("error", alFallar, { once: true });
      if (necesitaCarga) {
        script.async = true;
        script.src = script.dataset.src || PEERJS_URL;
      }
      verificar();
    }).catch((error) => {
      promesaPeer = null;
      throw error;
    });

    return promesaPeer;
  }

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
      const necesitaCarga = !script.hasAttribute("src");

      let finalizado = false;
      const verificar = () => {
        if (window.QRCode) terminar(null, window.QRCode);
      };
      const intervalo = window.setInterval(verificar, 100);
      const timeout = window.setTimeout(() => terminar(new Error("Tiempo de espera agotado")), 10000);
      const terminar = (error, QRCodeConstructor) => {
        if (finalizado) return;
        finalizado = true;
        window.clearInterval(intervalo);
        window.clearTimeout(timeout);
        script.removeEventListener("error", alFallar);
        if (error) reject(error);
        else resolve(QRCodeConstructor);
      };
      const alFallar = () => terminar(new Error("No se pudo cargar la librería QR"));

      script.addEventListener("error", alFallar, { once: true });
      if (necesitaCarga) {
        script.async = true;
        script.src = script.dataset.src || QRCODE_URL;
      }
      verificar();
    }).catch((error) => {
      promesaQr = null;
      throw error;
    });

    return promesaQr;
  }

  async function alternarQR() {
    if (!controles?.qr || !controles.qrBoton) return;

    if (!controles.qr.hidden) {
      controles.qr.hidden = true;
      controles.qrBoton.textContent = "Mostrar QR";
      controles.qrBoton.setAttribute("aria-expanded", "false");
      window.TorneoCronometro?.actualizarQrJueces?.(null);
      return;
    }

    controles.qr.hidden = false;
    controles.qrBoton.disabled = true;
    controles.qrBoton.textContent = "Generando QR...";
    controles.qrBoton.setAttribute("aria-expanded", "true");
    const destino = obtenerEnlaceJuez();
    const contenedorQr = document.getElementById("redQr");

    try {
      const QRCodeConstructor = await obtenerQRCode();
      contenedorQr.replaceChildren();
      new QRCodeConstructor(contenedorQr, {
        text: destino,
        width: 192,
        height: 192,
        colorDark: "#000000",
        colorLight: "#ffffff",
        correctLevel: QRCodeConstructor.CorrectLevel.M,
      });
      window.TorneoCronometro?.actualizarQrJueces?.(destino);
      establecerEstado("QR listo para escanear desde el celular.");
    } catch (error) {
      contenedorQr.replaceChildren();
      window.TorneoCronometro?.actualizarQrJueces?.(null);
      establecerEstado("No se pudo generar el QR. Podés usar o copiar el enlace de juez.");
    } finally {
      controles.qrBoton.disabled = false;
      controles.qrBoton.textContent = "Ocultar QR";
    }
  }

  async function iniciar() {
    if (peer || inicioEnCurso) return;

    inicioEnCurso = true;
    establecerEstado("Conectando con el servicio de señalización...");
    try {
      const PeerConstructor = await obtenerPeerJS();
      const peerSala = new PeerConstructor(controles.sala.value);
      peer = peerSala;
      actualizarControlesMesa();
      peerSala.on("open", () => {
        actualizarControlesMesa();
        establecerEstado("Sala lista. Esperando jueces.");
      });
      peerSala.on("connection", registrarConexion);
      peerSala.on("disconnected", () => {
        actualizarControlesMesa();
        establecerEstado("Señalización desconectada; intentando reconectar...");
        if (peerSala.destroyed) return;
        try {
          peerSala.reconnect();
        } catch (error) {
          establecerEstado("No se pudo restablecer la señalización. La carga manual sigue disponible.");
        }
      });
      peerSala.on("error", (error) => {
        if (peer === peerSala) peer = null;
        if (!peerSala.destroyed) peerSala.destroy();
        actualizarControlesMesa();
        establecerEstado(`Red de jueces no disponible (${error.type || "error"}). La carga manual sigue disponible.`);
      });
    } catch (error) {
      peer = null;
      actualizarControlesMesa();
      establecerEstado("PeerJS no está disponible. La carga manual sigue funcionando.");
    } finally {
      inicioEnCurso = false;
      actualizarControlesMesa();
    }
  }

  function alternarVotacion() {
    if (votacionHabilitada) {
      votacionHabilitada = false;
      actualizarControlesMesa();
      difundirEstado();
      establecerEstado(
        votos.size > 0 ? "Votación deshabilitada. Revelá las notas recibidas antes de iniciar otra ronda." : "Votación deshabilitada.",
      );
      return;
    }

    if (!peer || !peer.open || peer.destroyed) {
      establecerEstado("Conectá la mesa antes de habilitar la votación.");
      return;
    }

    actualizarSelectoresCompetidor();
    const contexto = obtenerContextoSeleccionado();
    if (!contexto) {
      establecerEstado("Agregá un competidor para habilitar la votación.");
      return;
    }

    if (votos.size > 0 && !notasReveladas) {
      establecerEstado("Revelá las notas recibidas antes de iniciar otra votación.");
      return;
    }

    if (contexto.ronda === 3 && document.getElementById(`fila_3_${contexto.id}`)?.dataset.activo !== "true") {
      establecerEstado("Activá el desempate del competidor antes de habilitar esa ronda.");
      return;
    }

    contextoActivo = contexto;
    votos.clear();
    votacionHabilitada = true;
    notasReveladas = false;
    actualizarIndicadores();
    actualizarControlesMesa();
    difundirEstado();
    establecerEstado(`Votación habilitada: ${contexto.nombre}, ronda ${contexto.ronda}.`);
  }

  async function copiarEnlace() {
    const enlace = obtenerEnlaceJuez();
    try {
      await navigator.clipboard.writeText(enlace);
      establecerEstado("Enlace de jueces copiado.");
    } catch (error) {
      let copiado = false;
      let temporal = null;
      try {
        temporal = document.createElement("textarea");
        temporal.value = enlace;
        temporal.setAttribute("readonly", "");
        temporal.style.position = "fixed";
        temporal.style.opacity = "0";
        document.body.append(temporal);
        temporal.select();
        copiado = document.execCommand("copy");
      } catch (errorFallback) {
        copiado = false;
      } finally {
        temporal?.remove();
      }
      establecerEstado(copiado ? "Enlace de jueces copiado." : `Enlace para compartir: ${enlace}`);
    }
  }

  function inicializar() {
    controles = {
      sala: document.getElementById("redCodigoSala"),
      estado: document.getElementById("redEstado"),
      conectar: document.getElementById("btnConectarMesa"),
      votacion: document.getElementById("btnHabilitarVotacion"),
      competidor: document.getElementById("redCompetidor"),
      ronda: document.getElementById("redRonda"),
      revelar: document.getElementById("btnRevelarNotas"),
      qr: document.getElementById("redQrPanel"),
      qrBoton: document.getElementById("btnMostrarQrJueces"),
      forma: document.getElementById("redFormaActiva"),
    };
    if (!controles.sala || !controles.estado) return;

    controles.sala.value = obtenerCodigoSala();
    obtenerEnlaceJuez();
    controles.conectar?.addEventListener("click", iniciar);
    document.querySelector(".indicadores-jueces")?.addEventListener("click", (evento) => {
      const boton = evento.target.closest("[data-desconectar-juez]");
      if (boton) desconectarJuez(Number(boton.dataset.desconectarJuez));
    });
    controles.votacion?.addEventListener("click", alternarVotacion);
    controles.revelar?.addEventListener("click", revelarNotas);
    document.getElementById("btnCopiarEnlaceJueces")?.addEventListener("click", copiarEnlace);
    controles.qrBoton?.addEventListener("click", alternarQR);
    controles.competidor?.addEventListener("focus", actualizarSelectoresCompetidor);
    controles.competidor?.addEventListener("change", () => actualizarContextoSeleccionado(true));
    controles.ronda?.addEventListener("change", () => actualizarContextoSeleccionado(true));
    document.getElementById("tablaCompetidores")?.addEventListener("input", manejarEntradaManual);
    actualizarSelectoresCompetidor();
    actualizarIndicadores();
    actualizarControlesMesa();
    establecerEstado("Podés habilitar jueces remotos o revelar notas manuales.");
    window.addEventListener(
      "load",
      () => {
        actualizarSelectoresCompetidor();
        actualizarContextoSeleccionado();
      },
      { once: true },
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", inicializar, { once: true });
  } else {
    inicializar();
  }

  window.TorneoRedJueces = {
    revelarNotas,
    habilitarVotacion: alternarVotacion,
    seleccionarForma,
  };
})();
