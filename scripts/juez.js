(function () {
  const PEERJS_URL = "https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js";
  const estado = {
    juez: null,
    peer: null,
    conexion: null,
    sala: "",
    habilitada: false,
    votoRecibido: false,
    wakeLock: null,
    temporizadorConexion: 0,
    temporizadorRegistro: 0,
    intentos: 0,
    promesaPeer: null,
    claveContexto: null,
    registroConfirmado: false,
    conectando: false,
    modo: "oficial",
    tecnica: 80,
    poder: 20,
    confirmandoCero: false,
    temporizadorCero: 0,
  };

  const elementos = {
    sala: document.getElementById("juezSala"),
    estadoConexion: document.getElementById("juezEstadoConexion"),
    pantallaConexion: document.getElementById("juezConexion"),
    pantallaPuntuacion: document.getElementById("juezPuntuacion"),
    puestoActivo: document.getElementById("juezPuestoActivo"),
    competidor: document.getElementById("juezCompetidor"),
    nota: document.getElementById("juezNota"),
    enviar: document.getElementById("btnJuezEnviar"),
    estadoVoto: document.getElementById("juezEstadoVoto"),
    // Nuevos elementos modo oficial
    tabOficial: document.getElementById("tabModoOficial"),
    tabDirecto: document.getElementById("tabModoDirecto"),
    panelOficial: document.getElementById("panelModoOficial"),
    panelDirecto: document.getElementById("panelModoDirecto"),
    valTecnica: document.getElementById("juezValTecnica"),
    valPoder: document.getElementById("juezValPoder"),
    totalDisplay: document.getElementById("juezTotalDisplay"),
    btnCeroSecuencia: document.getElementById("btnJuezCeroSecuencia"),
  };

  function mostrarEstadoConexion(mensaje) {
    elementos.estadoConexion.textContent = mensaje;
  }

  function normalizarNota() {
    const valor = Number(elementos.nota.value);
    if (!Number.isFinite(valor)) return 0;
    return Math.max(0, Math.min(100, Math.trunc(valor)));
  }

  function sincronizarPuntaje() {
    let total = 0;
    if (estado.modo === "oficial") {
      total = Math.max(0, Math.min(100, estado.tecnica + estado.poder));
      elementos.nota.value = String(total);
    } else {
      total = normalizarNota();
    }
    if (elementos.valTecnica) elementos.valTecnica.textContent = String(estado.tecnica);
    if (elementos.valPoder) elementos.valPoder.textContent = String(estado.poder);
    if (elementos.totalDisplay) elementos.totalDisplay.textContent = String(total);
  }

  function reiniciarPuntajeRonda() {
    estado.tecnica = 80;
    estado.poder = 20;
    elementos.nota.value = "100";
    cancelarConfirmacionCero();
    sincronizarPuntaje();
  }

  function cancelarConfirmacionCero() {
    estado.confirmandoCero = false;
    if (estado.temporizadorCero) window.clearTimeout(estado.temporizadorCero);
    estado.temporizadorCero = 0;
    if (elementos.btnCeroSecuencia) {
      elementos.btnCeroSecuencia.classList.remove("confirmar");
      elementos.btnCeroSecuencia.textContent = "Salto / Agregado de Movimiento (0 pts)";
    }
  }

  function cambiarModo(nuevoModo) {
    estado.modo = nuevoModo;
    const esOficial = nuevoModo === "oficial";
    elementos.tabOficial.classList.toggle("activo", esOficial);
    elementos.tabOficial.setAttribute("aria-selected", String(esOficial));
    elementos.tabDirecto.classList.toggle("activo", !esOficial);
    elementos.tabDirecto.setAttribute("aria-selected", String(!esOficial));
    elementos.panelOficial.hidden = !esOficial;
    elementos.panelDirecto.hidden = esOficial;
    sincronizarPuntaje();
  }

  function actualizarBotonEnviar() {
    elementos.enviar.disabled = !estado.habilitada || estado.votoRecibido || !estado.conexion?.open;
  }

  function actualizarEstado(mensaje) {
    if (mensaje.tipo === "DESCONECTAR") {
      fallarConexion(mensaje.mensaje || "La mesa te desconectó. Podés volver a conectarte.");
      return;
    }

    if (mensaje.tipo === "REGISTRO_RECHAZADO") {
      fallarConexion(mensaje.mensaje || `El Juez ${estado.juez} ya está conectado a esta mesa.`);
      return;
    }

    if (mensaje.tipo === "ESTADO") {
      confirmarRegistro();
      const claveContexto = mensaje.contexto ? `${mensaje.contexto.id}|${mensaje.contexto.ronda}|${mensaje.contexto.forma || ""}` : null;
      if (claveContexto !== estado.claveContexto) {
        estado.claveContexto = claveContexto;
        estado.votoRecibido = false;
        reiniciarPuntajeRonda();
      }

      estado.habilitada = mensaje.habilitada === true && mensaje.reveladas !== true;
      estado.votoRecibido = Array.isArray(mensaje.votoRecibido) && mensaje.votoRecibido.includes(estado.juez);
      if (mensaje.contexto) {
        const forma = mensaje.contexto.forma ? ` · ${mensaje.contexto.forma}` : "";
        elementos.competidor.textContent = `${mensaje.contexto.nombre} · Ronda ${mensaje.contexto.ronda}${forma}`;
      } else {
        elementos.competidor.textContent = "Esperando que la mesa habilite una ronda";
      }

      if (mensaje.reveladas) {
        elementos.estadoVoto.textContent = "La mesa reveló las puntuaciones.";
      } else if (estado.votoRecibido) {
        elementos.estadoVoto.textContent = "Nota recibida. Esperando la siguiente ronda.";
      } else {
        elementos.estadoVoto.textContent = estado.habilitada ? "Votación habilitada" : "Esperando votación";
      }
      actualizarBotonEnviar();
      return;
    }

    if (mensaje.tipo === "ACK" && mensaje.estado === "recibida") {
      estado.votoRecibido = true;
      estado.habilitada = false;
      elementos.estadoVoto.textContent = "Nota recibida. Esperando la siguiente ronda.";
      actualizarBotonEnviar();
    }
  }

  function confirmarRegistro() {
    if (estado.registroConfirmado) return;
    estado.registroConfirmado = true;
    if (estado.temporizadorRegistro) window.clearTimeout(estado.temporizadorRegistro);
    estado.temporizadorRegistro = 0;
    mostrarEstadoConexion(`Conectado a Mesa ${estado.sala}`);
    elementos.pantallaConexion.hidden = true;
    elementos.pantallaPuntuacion.hidden = false;
    elementos.puestoActivo.textContent = `Juez ${estado.juez} · Mesa ${estado.sala}`;
    solicitarWakeLock();
  }

  function limpiarConexion() {
    if (estado.temporizadorConexion) window.clearTimeout(estado.temporizadorConexion);
    if (estado.temporizadorRegistro) window.clearTimeout(estado.temporizadorRegistro);
    estado.temporizadorConexion = 0;
    estado.temporizadorRegistro = 0;
    estado.registroConfirmado = false;
    const conexion = estado.conexion;
    const peer = estado.peer;
    estado.conexion = null;
    estado.peer = null;
    conexion?.close();
    peer?.destroy();
  }

  function fallarConexion(mensaje) {
    limpiarConexion();
    estado.habilitada = false;
    estado.votoRecibido = false;
    elementos.pantallaPuntuacion.hidden = true;
    elementos.pantallaConexion.hidden = false;
    mostrarEstadoConexion(mensaje);
    if (estado.wakeLock) estado.wakeLock.release().catch(() => {});
  }

  function conectarSala() {
    if (!estado.peer || estado.peer.destroyed) return;

    const conexionAnterior = estado.conexion;
    estado.conexion = null;
    if (conexionAnterior && !conexionAnterior.open) {
      conexionAnterior.close();
    }

    mostrarEstadoConexion("Conectando...");
    try {
      estado.conexion = estado.peer.connect(estado.sala, { reliable: true });
    } catch (error) {
      programarReconectar();
      return;
    }

    const conexion = estado.conexion;

    conexion.on("open", () => {
      estado.intentos = 0;
      conexion.send({ tipo: "REGISTRO", juez: estado.juez });
      estado.temporizadorRegistro = window.setTimeout(() => {
        fallarConexion("No se encontró la mesa o no respondió. Verificá el código e intentá nuevamente.");
      }, 8000);
    });
    conexion.on("data", actualizarEstado);
    conexion.on("close", () => {
      if (estado.conexion === conexion) programarReconectar();
    });
    conexion.on("error", (error) => {
      if (error?.type === "peer-unavailable") {
        fallarConexion("No existe una mesa con ese código. Verificá el código e intentá nuevamente.");
        return;
      }
      if (estado.conexion === conexion) programarReconectar();
    });
  }

  function programarReconectar() {
    if (!estado.peer || estado.temporizadorConexion || estado.conexion?.open) return;
    mostrarEstadoConexion("Conexión interrumpida. Reintentando...");
    const demora = Math.min(1000 * 2 ** estado.intentos, 10000);
    estado.intentos++;
    estado.temporizadorConexion = window.setTimeout(() => {
      estado.temporizadorConexion = 0;
      conectarSala();
    }, demora);
  }

  function reconectarSenalizacion() {
    if (!estado.peer || estado.peer.destroyed || !estado.peer.disconnected) return;
    try {
      estado.peer.reconnect();
    } catch (error) {
      programarReconectar();
    }
  }

  function obtenerPeerJS() {
    if (window.Peer) return Promise.resolve(window.Peer);
    if (estado.promesaPeer) return estado.promesaPeer;

    estado.promesaPeer = new Promise((resolve, reject) => {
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
      estado.promesaPeer = null;
      throw error;
    });

    return estado.promesaPeer;
  }

  async function solicitarWakeLock() {
    if (!("wakeLock" in navigator)) return;
    try {
      estado.wakeLock = await navigator.wakeLock.request("screen");
      estado.wakeLock.addEventListener("release", () => {
        estado.wakeLock = null;
      });
    } catch (error) {
      estado.wakeLock = null;
    }
  }

  async function conectar() {
    if (estado.conectando || estado.peer) return;
    const sala = elementos.sala.value.trim().toUpperCase();
    if (!/^[A-Z0-9-]{5,24}$/.test(sala) || !estado.juez) {
      mostrarEstadoConexion("Ingresá un código válido y seleccioná tu puesto.");
      return;
    }

    estado.conectando = true;
    estado.sala = sala;
    mostrarEstadoConexion("Conectando...");
    try {
      const PeerConstructor = await obtenerPeerJS();
      estado.peer = new PeerConstructor();
      estado.peer.on("open", conectarSala);
      estado.peer.on("disconnected", () => {
        mostrarEstadoConexion("Señal interrumpida. Reconectando...");
        reconectarSenalizacion();
      });
      estado.peer.on("error", (error) => {
        if (error.type === "peer-unavailable") {
          fallarConexion("No existe una mesa con ese código. Verificá el código e intentá nuevamente.");
          return;
        }
        mostrarEstadoConexion(`No se pudo conectar (${error.type || "error"}).`);
        programarReconectar();
      });
    } catch (error) {
      mostrarEstadoConexion("No se pudo cargar PeerJS. Revisá la conexión e intentá nuevamente.");
    } finally {
      estado.conectando = false;
    }
  }

  function enviarVoto() {
    if (!estado.habilitada || estado.votoRecibido || !estado.conexion?.open) return;
    sincronizarPuntaje();
    const nota = normalizarNota();
    elementos.nota.value = String(nota);
    try {
      estado.conexion.send({ tipo: "VOTO", juez: estado.juez, nota });
      estado.votoRecibido = true;
    } catch (error) {
      elementos.estadoVoto.textContent = "No se pudo enviar. Revisá la conexión e intentá nuevamente.";
      actualizarBotonEnviar();
      return;
    }
    elementos.estadoVoto.textContent = "Enviando puntuación...";
    actualizarBotonEnviar();
  }

  function desconectar() {
    limpiarConexion();
    estado.habilitada = false;
    estado.votoRecibido = false;
    elementos.pantallaPuntuacion.hidden = true;
    elementos.pantallaConexion.hidden = false;
    mostrarEstadoConexion("Desconectado");
    if (estado.wakeLock) estado.wakeLock.release().catch(() => {});
  }

  const salaURL = new URLSearchParams(window.location.search).get("sala");
  if (salaURL) elementos.sala.value = salaURL.toUpperCase();

  document.querySelectorAll("[data-juez]").forEach((boton) => {
    boton.addEventListener("click", () => {
      estado.juez = Number(boton.dataset.juez);
      document.querySelectorAll("[data-juez]").forEach((otro) => {
        otro.setAttribute("aria-pressed", String(otro === boton));
      });
      elementos.puestoActivo.textContent = `Juez ${estado.juez}`;
    });
  });

  // Eventos pestañas
  elementos.tabOficial?.addEventListener("click", () => cambiarModo("oficial"));
  elementos.tabDirecto?.addEventListener("click", () => cambiarModo("directo"));

  // Eventos Bloque 1: Técnicas (0..80)
  document.getElementById("btnTecnicaMenos1")?.addEventListener("click", () => {
    estado.tecnica = Math.max(0, estado.tecnica - 1);
    sincronizarPuntaje();
  });
  document.getElementById("btnTecnicaMas1")?.addEventListener("click", () => {
    estado.tecnica = Math.min(80, estado.tecnica + 1);
    sincronizarPuntaje();
  });
  document.getElementById("btnTecnicaReset")?.addEventListener("click", () => {
    estado.tecnica = 80;
    sincronizarPuntaje();
  });

  // Eventos Bloque 2: Poder / Energía (0..20)
  document.querySelectorAll("[data-poder]").forEach((boton) => {
    boton.addEventListener("click", () => {
      const delta = Number(boton.dataset.poder);
      estado.poder = Math.max(0, Math.min(20, estado.poder + delta));
      sincronizarPuntaje();
    });
  });
  document.getElementById("btnPoderMas1")?.addEventListener("click", () => {
    estado.poder = Math.min(20, estado.poder + 1);
    sincronizarPuntaje();
  });

  // Evento Anulación 0 pts (Art. 8.6.6)
  elementos.btnCeroSecuencia?.addEventListener("click", () => {
    if (!estado.confirmandoCero) {
      estado.confirmandoCero = true;
      elementos.btnCeroSecuencia.classList.add("confirmar");
      elementos.btnCeroSecuencia.textContent = "Tocá de nuevo para confirmar 0 PTS";
      estado.temporizadorCero = window.setTimeout(cancelarConfirmacionCero, 3500);
    } else {
      cancelarConfirmacionCero();
      estado.tecnica = 0;
      estado.poder = 0;
      sincronizarPuntaje();
    }
  });

  // Eventos Modo Directo
  document.querySelectorAll("[data-ajuste]").forEach((boton) => {
    boton.addEventListener("click", () => {
      const ajuste = Number(boton.dataset.ajuste);
      elementos.nota.value = String(Math.max(0, Math.min(100, normalizarNota() + ajuste)));
      sincronizarPuntaje();
    });
  });

  elementos.nota.addEventListener("change", () => {
    elementos.nota.value = String(normalizarNota());
    sincronizarPuntaje();
  });

  elementos.enviar.addEventListener("click", enviarVoto);
  document.getElementById("btnJuezConectar").addEventListener("click", conectar);
  document.getElementById("btnJuezDesconectar").addEventListener("click", desconectar);
  window.addEventListener("pagehide", desconectar);
  window.addEventListener("online", () => {
    reconectarSenalizacion();
    programarReconectar();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && estado.peer) {
      if (estado.peer.disconnected) reconectarSenalizacion();
      else if (!estado.conexion?.open) programarReconectar();
      solicitarWakeLock();
    }
  });

  sincronizarPuntaje();
})();
