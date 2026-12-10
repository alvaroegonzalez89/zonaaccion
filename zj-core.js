/* =====================================================================
   zj-core.js — Planeta Acción & Zona Jumping
   Lo comparten index.html (público) y admin.html (dueño).

   1) CONFIG    → valores iniciales. TODO lo marcado "editable" lo cambia el
                  dueño desde el panel y la web lo toma en vivo.
   2) REGLAS    → fechas, feriados, horarios, cupos, bloqueo de turnos, precios.
   3) DATOS     → Firebase (si pegaste la config) o MODO DEMO (en el navegador).
   ===================================================================== */
/* global module, require */
(function (root) {
  'use strict';

  /* =================================================================
     1) CONFIGURACIÓN
     ================================================================= */
  const CONFIG = {
    NEGOCIO: {
      nombre: 'Planeta Acción & Zona Jumping',
      direccion: 'Cubillos 500',
      instagramPA: 'planetaaccionpelotero',
      instagramZJ: 'zonajumpingsr'
    },

    // WhatsApp del negocio (formato internacional: 54 + 9 + código de área + número, sin + ni espacios).
    // El dueño lo puede cambiar desde el panel (Ajustes → General) cuando el sistema esté conectado a Firebase.
    WHATSAPP_DUENO: '5492604670866',

    // —— editable desde el panel ——
    RESERVAS_HASTA: '2027-02-28',         // hasta qué fecha se toman reservas de eventos (el dueño la va corriendo)
    PRECIOS_VIGENTES_HASTA: '2026-12-31', // los precios se actualizan el día 1 de cada mes
    TEXTO_AGENDA: 'La agenda se va abriendo cada quincena: los eventos del 01/03/27 al 15/03/27 se pueden reservar desde el 16/12/26; los del 16/03/27 al 31/03/27, desde el 02/01/27; y los del 01/04/27 al 15/04/27, desde el 16/01/27.',
    FERIADOS: ['2026-12-08', '2026-12-25', '2027-01-01', '2027-02-08', '2027-02-09'],
    // Turnos por día de la semana (0 domingo … 6 sábado). Un día sin horas = cerrado.
    HORARIOS: {
      pa: { 1: [13, 17], 2: [13, 17], 3: [13, 17], 4: [13, 17], 5: [13, 17] },
      zj: { 1: [13, 14, 15, 16, 17, 18, 19], 2: [13, 14, 15, 16, 17, 18, 19], 3: [13, 14, 15, 16, 17, 18, 19], 4: [13, 14, 15, 16, 17, 18, 19], 5: [13, 14, 15, 16, 17, 18, 19] }
    },
    // Excepciones por fecha: { '2026-12-24': { pa: [], zj: [13, 14] } }  ([] = cerrado ese día)
    EXCEPCIONES: {},

    // —— reglas fijas del sistema ——
    HOLD_HORAS: 24,             // cuánto queda bloqueado un turno "pendiente" si el dueño no responde
    MIN_HORAS_ANTICIPACION: 0,  // 0 = se puede pedir cualquier turno que todavía no empezó
    VENTANA_DIAS_RESPALDO: 75,  // si no hay fecha límite cargada
    DIAS_FINDE: [5, 6, 0],      // la tarifa "viernes a domingo" (más los feriados)

    SERVICIOS: {
      pa: {
        id: 'pa', nombre: 'Planeta Acción', duracion: 3, previoMin: 30, posteriorMin: 30,
        exclusivo: true, capacidad: 1, capacidadBase: 60, edadMax: 10,
        precios: { semana: { efectivo: 300000, transferencia: 330000 }, finde: { efectivo: 370000, transferencia: 410000 } },
        recargoPersonas: [{ hasta: 60, pct: 0 }, { hasta: 75, pct: 25 }, { hasta: 90, pct: 50 }],
        recargoCumpleaneroExtraPct: 30, recargoHoraExtraPct: 25, senaPct: 50,
        ajusteMensual: { semana: 10000, finde: 15000 }
      },
      zj: {
        id: 'zj', nombre: 'Zona Jumping', duracion: 1, exclusivo: false, capacidad: 15,
        precioPersona: 12000,
        extraEnPA: { hora: { precio: 150000 }, medias: { precio: 250000 } },
        cumple: {
          precios: { semana: { efectivo: 250000, transferencia: 275000 }, finde: { efectivo: 310000, transferencia: 340000 } },
          capacidadMax: 20, ajusteMensual: 10000
        }
      }
    }
  };
  const ZJ_EXTRA = {
    hora: { etiqueta: '1 hora de salto (un grupo de hasta 15 personas)' },
    medias: { etiqueta: '2 turnos de media hora (2 grupos de hasta 15 personas)' }
  };

  // ⚠️ Se completa cuando exista el proyecto de Firebase del cliente.
  // Mientras diga REEMPLAZAR, todo funciona en MODO DEMO (datos solo en este navegador).
  const FIREBASE_CONFIG = {
    apiKey: 'REEMPLAZAR',
    authDomain: 'REEMPLAZAR.firebaseapp.com',
    projectId: 'REEMPLAZAR',
    appId: 'REEMPLAZAR'
  };

  /* =================================================================
     2) REGLAS DE NEGOCIO (funciones puras, sin tocar el DOM)
     ================================================================= */
  const DIAS_CORTO = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const DIAS_LARGO = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const MESES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const ORDEN_SEMANA = [1, 2, 3, 4, 5, 6, 0];
  const numAsc = function (a, b) { return a - b; };

  const pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  // Fecha como texto AAAA-MM-DD en hora LOCAL (toISOString usa UTC y de noche en Argentina daría el día siguiente).
  function fechaStr(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseFecha(s) { // → Date local al mediodía, o null si no es una fecha válida
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3], 12, 0, 0);
    return fechaStr(d) === s ? d : null;
  }
  function sumarDias(s, n) { const d = parseFecha(s); d.setDate(d.getDate() + n); return fechaStr(d); }
  function diaSemana(s) { return parseFecha(s).getDay(); }

  function fechaLarga(s) { const d = parseFecha(s); return DIAS_CORTO[d.getDay()] + ' ' + d.getDate() + ' de ' + MESES[d.getMonth()]; }
  function fechaCorta(s) { const d = parseFecha(s); return DIAS_CORTO[d.getDay()] + ' ' + d.getDate() + ' ' + MESES_CORTO[d.getMonth()]; }
  function fechaDMA(s) { const d = parseFecha(s); return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + String(d.getFullYear()).slice(2); }
  function fmtPesos(n) { return '$' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }

  /* ---- Horarios ---- */
  function horasDelDia(svc, fecha) {
    const ex = CONFIG.EXCEPCIONES[fecha];
    if (ex && Array.isArray(ex[svc])) return ex[svc].slice().sort(numAsc);
    const h = (CONFIG.HORARIOS[svc] || {})[diaSemana(fecha)];
    return Array.isArray(h) ? h.slice().sort(numAsc) : [];
  }
  function esHabil(fecha, svc) { // ¿hay turnos ese día?
    if (!parseFecha(fecha)) return false;
    return (svc ? [svc] : ['pa', 'zj']).some(function (s) { return horasDelDia(s, fecha).length > 0; });
  }
  function diasConHorario(svc) { // días de la semana que tienen turnos (para dibujar el calendario)
    const set = {};
    Object.keys(CONFIG.HORARIOS[svc] || {}).forEach(function (d) { if ((CONFIG.HORARIOS[svc][d] || []).length) set[d] = true; });
    Object.keys(CONFIG.EXCEPCIONES).forEach(function (f) { const e = CONFIG.EXCEPCIONES[f]; if (parseFecha(f) && e[svc] && e[svc].length) set[diaSemana(f)] = true; });
    return ORDEN_SEMANA.filter(function (d) { return set[d]; });
  }
  function listaHoras(h) { // [13,17] → "13:00 y 17:00" · [13..19] → "13:00 a 19:00"
    const hs = h.map(function (x) { return x + ':00'; });
    if (hs.length === 1) return hs[0];
    const seguidas = h.every(function (x, i) { return i === 0 || x === h[i - 1] + 1; });
    if (hs.length > 2 && seguidas) return hs[0] + ' a ' + hs[hs.length - 1];
    return hs.slice(0, -1).join(', ') + ' y ' + hs[hs.length - 1];
  }
  function textoHorarios(svc) { // "Lunes a viernes: 13:00 y 17:00"
    const porDia = CONFIG.HORARIOS[svc] || {};
    const grupos = [];
    ORDEN_SEMANA.forEach(function (d, i) {
      const h = (porDia[d] || []).slice().sort(numAsc);
      if (!h.length) return;
      const clave = h.join(','), ult = grupos[grupos.length - 1];
      if (ult && ult.clave === clave && ult.idx === i - 1) { ult.hasta = d; ult.idx = i; }
      else grupos.push({ clave: clave, horas: h, desde: d, hasta: d, idx: i });
    });
    return grupos.map(function (g) {
      const dias = g.desde === g.hasta ? DIAS_LARGO[g.desde] : DIAS_LARGO[g.desde] + ' a ' + DIAS_LARGO[g.hasta].toLowerCase();
      return dias + ': ' + listaHoras(g.horas);
    }).join(' · ') || 'Sin turnos cargados';
  }

  /* ---- Ventana de reservas (hasta la fecha que abre el dueño) ---- */
  function ventana(ahora) {
    const desde = fechaStr(ahora || new Date());
    let hasta = CONFIG.RESERVAS_HASTA;
    if (!parseFecha(hasta) || hasta < desde) hasta = sumarDias(desde, CONFIG.VENTANA_DIAS_RESPALDO);
    return { desde: desde, hasta: hasta };
  }
  function dentroDeVentana(s, ahora) { const v = ventana(ahora); return s >= v.desde && s <= v.hasta; }

  function inicioSlot(fecha, hora) { const d = parseFecha(fecha); d.setHours(hora, 0, 0, 0); return d; }
  function slotEnTiempo(fecha, hora, ahora) {
    return inicioSlot(fecha, hora).getTime() > (ahora || new Date()).getTime() + CONFIG.MIN_HORAS_ANTICIPACION * 3600000;
  }
  function horaLabel(svc, hora) { return hora + ':00 a ' + (hora + CONFIG.SERVICIOS[svc].duracion) + ':00'; }
  function ingresoRetiroPA(hora) { // "ingreso 12:30 · retiro hasta 16:30"
    const s = CONFIG.SERVICIOS.pa;
    const f = function (min) { return Math.floor(min / 60) + ':' + pad2(min % 60); };
    return 'ingreso ' + f(hora * 60 - s.previoMin) + ' · retiro hasta ' + f((hora + s.duracion) * 60 + s.posteriorMin);
  }

  function nuevoId() { // código largo e imposible de adivinar: es la "llave" del link de estado
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(20);
    (root.crypto || require('node:crypto').webcrypto).getRandomValues(bytes);
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += abc[bytes[i] % abc.length];
    return s;
  }

  /* ---- Teléfono argentino → formato WhatsApp (549 + área + número, sin 0 ni 15) ---- */
  function normalizarTelefonoAR(t) {
    let d = String(t || '').replace(/\D/g, '');
    if (!d) return null;
    if (d.indexOf('54') === 0) { d = d.slice(2); if (d.charAt(0) === '9') d = d.slice(1); }
    d = d.replace(/^0+/, '');
    if (d.length === 12) {
      for (let i = 2; i <= 4; i++) { if (d.substr(i, 2) === '15') { d = d.slice(0, i) + d.slice(i + 2); break; } }
    }
    if (d.length !== 10) return null;
    return '549' + d;
  }
  function waLink(tel, texto) { return 'https://wa.me/' + tel + '?text=' + encodeURIComponent(texto); }

  /* ---- Precios ----
     Planeta Acción: tarifa según el día (lunes a jueves / viernes a domingo y feriados) y la forma de pago
     (efectivo / transferencia o billetera). Recargos en % sobre la tarifa base (60 personas):
     por cantidad de personas, por cumpleañero extra y por hora extra. Zona Jumping como extra: monto fijo. */
  function grupoDia(fecha) {
    return (CONFIG.FERIADOS.indexOf(fecha) !== -1 || CONFIG.DIAS_FINDE.indexOf(diaSemana(fecha)) !== -1) ? 'finde' : 'semana';
  }
  const NOMBRE_GRUPO = { semana: 'Lunes a jueves', finde: 'Viernes a domingo y feriados' };

  function tramoPersonas(personas) {
    const t = CONFIG.SERVICIOS.pa.recargoPersonas.slice().sort(function (a, b) { return a.hasta - b.hasta; });
    return t.find(function (x) { return personas <= x.hasta; }) || null;
  }
  function maxInvitados() { return CONFIG.SERVICIOS.pa.recargoPersonas.reduce(function (m, x) { return Math.max(m, x.hasta); }, 0); }

  function cotizarPA(r) {
    const s = CONFIG.SERVICIOS.pa, g = grupoDia(r.fecha), base = s.precios[g];
    const personas = (parseInt(r.chicos, 10) || 0) + (parseInt(r.adultos, 10) || 0);
    const tramo = tramoPersonas(personas);
    const cumples = Math.max(1, parseInt(r.cumpleaneros, 10) || 1);
    const pctPersonas = tramo ? tramo.pct : 0;
    const pctCumples = (cumples - 1) * s.recargoCumpleaneroExtraPct;
    const pctHora = r.horaExtra ? s.recargoHoraExtraPct : 0;
    const zjPrecio = r.zjTipo && CONFIG.SERVICIOS.zj.extraEnPA[r.zjTipo] ? CONFIG.SERVICIOS.zj.extraEnPA[r.zjTipo].precio : 0;
    const linea = function (txt, pct) {
      return { txt: txt, efectivo: Math.round(base.efectivo * pct / 100), transferencia: Math.round(base.transferencia * pct / 100) };
    };
    const lineas = [{ txt: 'Tarifa base (' + NOMBRE_GRUPO[g].toLowerCase() + ', hasta ' + s.capacidadBase + ' personas)', efectivo: base.efectivo, transferencia: base.transferencia }];
    if (pctPersonas) lineas.push(linea('Recargo por ' + personas + ' personas (+' + pctPersonas + '%)', pctPersonas));
    if (pctCumples) lineas.push(linea((cumples - 1) + ' cumpleañero(s) extra (+' + pctCumples + '%)', pctCumples));
    if (pctHora) lineas.push(linea('Hora extra (+' + pctHora + '%, sujeta a disponibilidad)', pctHora));
    if (zjPrecio) lineas.push({ txt: 'Zona Jumping: ' + ZJ_EXTRA[r.zjTipo].etiqueta, efectivo: zjPrecio, transferencia: zjPrecio });
    const sumar = function (k) { return lineas.reduce(function (a, l) { return a + l[k]; }, 0); };
    const efectivo = sumar('efectivo'), transferencia = sumar('transferencia');
    return {
      grupo: g, personas: personas, fueraDeRango: !tramo, lineas: lineas, efectivo: efectivo, transferencia: transferencia,
      senaEfectivo: Math.round(efectivo * s.senaPct / 100), senaTransferencia: Math.round(transferencia * s.senaPct / 100)
    };
  }
  function cotizar(r) { // → { efectivo, transferencia, lineas, ... } para cualquier servicio
    if (r.servicio === 'pa') return cotizarPA(r);
    const p = parseInt(r.personas, 10) || 0, t = p * CONFIG.SERVICIOS.zj.precioPersona;
    return { grupo: null, lineas: [{ txt: p + ' persona(s) × ' + fmtPesos(CONFIG.SERVICIOS.zj.precioPersona), efectivo: t, transferencia: t }], efectivo: t, transferencia: t };
  }
  function calcularTotal(r) { return r.servicio ? cotizar(r).efectivo : 0; }       // en efectivo
  function calcularTotalTransf(r) { return r.servicio ? cotizar(r).transferencia : 0; }

  /* ---- Ocupación ----
     "entradas" = {servicio, fecha, hora, personas, estado, creadaEnMs}. Ocupa lugar si está confirmada,
     o si está pendiente y todavía no pasó el bloqueo de HOLD_HORAS. */
  function ocupaLugar(e, ahoraMs) {
    if (e.estado === 'confirmada') return true;
    if (e.estado === 'pendiente') {
      if (e.creadaEnMs == null) return true;
      return ahoraMs - e.creadaEnMs < CONFIG.HOLD_HORAS * 3600000;
    }
    return false;
  }
  function estadoSlot(entradas, svc, fecha, hora, ahoraMs) {
    const s = CONFIG.SERVICIOS[svc];
    const activas = entradas.filter(function (e) { return e.servicio === svc && e.fecha === fecha && e.hora === hora && ocupaLugar(e, ahoraMs); });
    if (s.exclusivo) { const o = activas.length > 0; return { ocupados: o ? 1 : 0, libres: o ? 0 : 1, capacidad: 1, lleno: o }; }
    const ocupados = activas.reduce(function (a, e) { return a + (parseInt(e.personas, 10) || 0); }, 0);
    const libres = Math.max(0, s.capacidad - ocupados);
    return { ocupados: ocupados, libres: libres, capacidad: s.capacidad, lleno: libres === 0 };
  }
  function slotsDelDia(entradas, svc, fecha, ahora) {
    const ahoraDate = ahora || new Date();
    return horasDelDia(svc, fecha).map(function (h) {
      const st = estadoSlot(entradas, svc, fecha, h, ahoraDate.getTime());
      const pasado = !slotEnTiempo(fecha, h, ahoraDate);
      return Object.assign({ hora: h, label: horaLabel(svc, h), pasado: pasado, disponible: !pasado && !st.lleno }, st);
    });
  }
  function estadoDia(entradas, svc, fecha, ahora) { // 'cerrado' | 'completo' | 'parcial' | 'libre'
    if (!dentroDeVentana(fecha, ahora) || !horasDelDia(svc, fecha).length) return 'cerrado';
    const slots = slotsDelDia(entradas, svc, fecha, ahora);
    const vivos = slots.filter(function (s) { return !s.pasado; });
    if (!vivos.length) return 'cerrado';
    if (!vivos.some(function (s) { return s.disponible; })) return 'completo';
    return vivos.some(function (s) { return s.ocupados > 0; }) ? 'parcial' : 'libre';
  }

  /* ---- Zona Jumping como extra de un cumple: horas libres dentro de la fiesta ---- */
  function horasZjParaExtra(entradas, fecha, paHora, ahora) {
    const ahoraDate = ahora || new Date();
    const abiertas = horasDelDia('zj', fecha);
    const enFiesta = [];
    for (let i = 0; i < CONFIG.SERVICIOS.pa.duracion; i++) enFiesta.push(paHora + i);
    return enFiesta.filter(function (h) {
      return abiertas.indexOf(h) !== -1 && slotEnTiempo(fecha, h, ahoraDate) &&
        estadoSlot(entradas, 'zj', fecha, h, ahoraDate.getTime()).ocupados === 0;
    });
  }

  /* ---- Validación de una solicitud (las reglas de Firestore repiten lo esencial) ---- */
  function validarReserva(r, entradas, ahora) {
    const e = [], ahoraDate = ahora || new Date();
    const s = CONFIG.SERVICIOS[r.servicio];
    if (!s) { e.push('Elegí un servicio.'); return e; }
    if (!parseFecha(r.fecha)) { e.push('Elegí una fecha.'); return e; }
    if (!dentroDeVentana(r.fecha, ahoraDate)) e.push('Todavía no tomamos reservas para esa fecha (hasta el ' + fechaDMA(ventana(ahoraDate).hasta) + ').');
    if (horasDelDia(r.servicio, r.fecha).indexOf(r.hora) === -1) { e.push('Elegí un turno.'); return e; }
    if (!slotEnTiempo(r.fecha, r.hora, ahoraDate)) e.push('Ese turno ya empezó o pasó.');
    const st = estadoSlot(entradas, r.servicio, r.fecha, r.hora, ahoraDate.getTime());
    if (r.servicio === 'zj') {
      const p = parseInt(r.personas, 10);
      if (!(p >= 1)) e.push('Indicá cuántas personas van a saltar.');
      else if (p > s.capacidad) e.push('El máximo por turno es de ' + s.capacidad + ' personas.');
      else if (p > st.libres) e.push(st.libres === 0 ? 'Ese turno se completó.' : 'Solo quedan ' + st.libres + ' lugares en ese turno.');
    } else {
      if (st.lleno) e.push('Ese turno ya está reservado o en espera.');
      const chicos = parseInt(r.chicos, 10), adultos = parseInt(r.adultos, 10) || 0;
      if (!(chicos >= 1)) e.push('Indicá cuántos chicos van a asistir.');
      if (adultos < 0) e.push('La cantidad de adultos no es válida.');
      if ((chicos || 0) + adultos > maxInvitados()) e.push('Para más de ' + maxInvitados() + ' personas escribinos por WhatsApp y lo cotizamos.');
      const cumples = parseInt(r.cumpleaneros, 10);
      if (!(cumples >= 1 && cumples <= 6)) e.push('Indicá cuántos cumpleañeros son (entre 1 y 6).');
      const edad = parseInt(r.edad, 10);
      if (edad > s.edadMax) e.push('Los juegos de Planeta Acción están habilitados hasta los ' + s.edadMax + ' años. Para cumples desde los ' + (s.edadMax + 1) + ', escribinos por WhatsApp.');
      if (r.zjTipo) {
        if (!CONFIG.SERVICIOS.zj.extraEnPA[r.zjTipo]) e.push('Elegí una opción de Zona Jumping válida.');
        else if (horasZjParaExtra(entradas, r.fecha, r.hora, ahoraDate).indexOf(parseInt(r.zjHora, 10)) === -1) e.push('Elegí un horario libre de Zona Jumping dentro de tu fiesta.');
      }
    }
    const nombre = String(r.nombre || '').trim();
    if (nombre.length < 2 || nombre.length > 80) e.push('Escribí tu nombre.');
    if (!normalizarTelefonoAR(r.telefono)) e.push('Revisá el teléfono (con código de área, sin 0 ni 15).');
    if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email).trim())) e.push('El email no parece válido.');
    if (r.aceptoFaq !== true) e.push('Tenés que marcar que leíste toda la información.');
    return e;
  }

  /* ---- Preguntas frecuentes y condiciones (datos reales del dueño; se arman con los valores vigentes) ---- */
  function faq() {
    const pa = CONFIG.SERVICIOS.pa, zj = CONFIG.SERVICIOS.zj, H = CONFIG.HOLD_HORAS;
    const t = pa.recargoPersonas.slice().sort(function (a, b) { return a.hasta - b.hasta; });
    const tramos = t.map(function (x, i) {
      return i === 0 ? null : 'de ' + (t[i - 1].hasta + 1) + ' a ' + x.hasta + ' personas, ' + x.pct + '% más';
    }).filter(Boolean).join(' y ');
    const ZP = zj.cumple.precios;
    return [
      { grupo: 'Reservas y pagos', pregunta: '¿Cómo reservo y cuándo queda confirmada?',
        respuesta: 'Armás tu presupuesto en esta página, elegís día y turno y enviás la solicitud. El turno queda bloqueado a tu nombre por hasta ' + H + ' hs mientras el dueño la revisa y te avisa por WhatsApp. La reserva se confirma con el pago del ' + pa.senaPct + '% del total. Si pasan ' + H + ' hs sin respuesta, el turno se libera.' },
      { grupo: 'Reservas y pagos', pregunta: '¿Hasta qué fecha puedo reservar?',
        respuesta: 'Hoy tomamos reservas de eventos hasta el ' + fechaDMA(ventana().hasta) + '. ' + CONFIG.TEXTO_AGENDA },
      { grupo: 'Reservas y pagos', pregunta: '¿Cuáles son las formas de pago?',
        respuesta: 'Efectivo en billete (tarifa más baja), transferencia bancaria o billetera virtual, y tarjeta de crédito hasta en 18 cuotas. El presupuesto te muestra el total en efectivo y en transferencia/billetera. Si querés pagar con tarjeta, consultanos el valor por WhatsApp.' },
      { grupo: 'Reservas y pagos', pregunta: '¿Los precios cambian? ¿Qué pasa si no cancelo el saldo a tiempo?',
        respuesta: 'Las tarifas están vigentes hasta el ' + fechaDMA(CONFIG.PRECIOS_VIGENTES_HASTA) + ' y el día 1 de cada mes se actualizan. Si pagás la reserva en efectivo o transferencia y cancelás el saldo antes del último día hábil del mes calendario, el precio no se modifica. Si no, se aplica un ajuste por cada mes calendario hasta la cancelación: ' + fmtPesos(pa.ajusteMensual.semana) + ' para eventos de lunes a jueves y ' + fmtPesos(pa.ajusteMensual.finde) + ' para viernes a domingo y feriados.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Para qué edades es?',
        respuesta: 'Celebramos fiestas infantiles hasta los ' + pa.edadMax + ' años, que es la edad límite para la que están habilitados nuestros juegos. Para cumples desde los ' + (pa.edadMax + 1) + ' años tenemos una propuesta nueva: escribinos por WhatsApp y te contamos.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Cuántas personas pueden venir?',
        respuesta: 'Hasta ' + pa.capacidadBase + ' personas en el turno de ' + pa.duracion + ' horas' + (tramos ? '. Si son más, hay un costo adicional: ' + tramos + ' sobre la tarifa básica (' + pa.capacidadBase + ' personas) vigente al momento del pago' : '') + '. Para más de ' + maxInvitados() + ' personas, escribinos por WhatsApp.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Cuánto dura el festejo y qué horarios hay?',
        respuesta: 'El turno es de ' + pa.duracion + ' horas de celebración. Además tenés ' + pa.previoMin + ' minutos antes para organizar y ' + pa.posteriorMin + ' minutos al finalizar para retirar tus pertenencias. Turnos: ' + textoHorarios('pa') + '.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Puede haber más de un festejo en el mismo turno?',
        respuesta: 'Solo una familia anfitriona por turno. Si se suma otro cumpleañero al festejo, se cobra un adicional del ' + pa.recargoCumpleaneroExtraPct + '% por cada cumpleañero que se agregue.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Qué incluye la tarifa?',
        respuesta: 'El alquiler del salón de juegos más el trabajo de las coordinadoras, que te ayudan en la cocina, atienden las mesas y cuidan a los chicos en los juegos.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Incluye catering?',
        respuesta: 'No. Si querés contratar catering, te recomendamos un servicio provisto por terceros, que te arma un presupuesto según la cantidad de invitados que tengas.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Puedo pedir una hora extra?',
        respuesta: 'Sí, tiene un costo adicional del ' + pa.recargoHoraExtraPct + '% sobre la tarifa básica. Hay que consultar antes la disponibilidad.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿El salón está climatizado? ¿Y si hay granizo?',
        respuesta: 'Sí, el salón comedor está climatizado para que tus invitados disfruten cómodos. En caso de granizo, disponemos de un espacio donde refugiar los vehículos.' },
      { grupo: 'Cumpleaños en Planeta Acción', pregunta: '¿Hacen otro tipo de festejos?',
        respuesta: 'Si no es un cumpleaños infantil, contanos qué necesitás y lo cotizamos si está dentro de nuestras posibilidades. También alquilamos el salón a escuelas, sindicatos, clubes y organizaciones: consultá por WhatsApp.' },
      { grupo: 'Zona Jumping', pregunta: '¿Puedo sumar Zona Jumping al cumple?',
        respuesta: 'Sí, para los chicos menores de 10 años que estén celebrando en Planeta Acción. Hay dos opciones: un turno de 1 hora de salto para un grupo de hasta 15 personas (' + fmtPesos(zj.extraEnPA.hora.precio) + ') o dos turnos de media hora para dos grupos de hasta 15 personas cada uno (' + fmtPesos(zj.extraEnPA.medias.precio) + '). Incluye las medias antideslizantes "Zona Jumping", de uso obligatorio. Si hay invitados de más de 10 años que quieran saltar, consultá por WhatsApp para evaluarlo y cotizarlo.' },
      { grupo: 'Zona Jumping', pregunta: '¿Cuánto cuesta saltar en Zona Jumping?',
        respuesta: fmtPesos(zj.precioPersona) + ' por persona por hora, con las medias antideslizantes incluidas. Es un parque de camas elásticas para hasta ' + zj.capacidad + ' personas en simultáneo y para todas las edades.' },
      { grupo: 'Zona Jumping', pregunta: '¿Puedo ir a saltar con amigos?',
        respuesta: 'Sí. Podés reservar tu turno de salto desde el calendario de esta página (ahí figuran los días y horarios habilitados) o seguirnos en Instagram (@' + CONFIG.NEGOCIO.instagramZJ + ') para ver los días que anunciamos.' },
      { grupo: 'Zona Jumping', pregunta: '¿Hacen cumpleaños en Zona Jumping?',
        respuesta: 'Sí, para todas las edades, con el parque de camas elásticas (hasta ' + zj.capacidad + ' personas saltando) y una cancha de fútbol sobre césped. El turno es de 2 horas y media: lunes a jueves ' + fmtPesos(ZP.semana.efectivo) + ' en efectivo o ' + fmtPesos(ZP.semana.transferencia) + ' por transferencia/billetera; viernes a domingo y feriados ' + fmtPesos(ZP.finde.efectivo) + ' o ' + fmtPesos(ZP.finde.transferencia) + '. No tiene cocina: podés traer comida fría o precalentada, o te pasamos contactos de catering. La capacidad máxima es de ' + zj.cumple.capacidadMax + ' personas (si saltan ' + zj.capacidad + ', pueden ser máximo ' + (zj.cumple.capacidadMax - zj.capacidad) + ' acompañantes) e incluye hasta ' + zj.capacidad + ' pares de medias. Se confirma con el 50%. Para este servicio escribinos por WhatsApp.' }
    ];
  }

  /* ---- Mensajes de WhatsApp ---- */
  function resumenLinea(r) {
    const s = CONFIG.SERVICIOS[r.servicio];
    const txt = s.nombre + ' · ' + fechaLarga(r.fecha) + ' · ' + horaLabel(r.servicio, r.hora) + ' · ';
    if (r.servicio === 'zj') return txt + r.personas + ' persona(s)';
    let pa = txt + r.chicos + ' chico(s)' + (parseInt(r.adultos, 10) ? ' + ' + r.adultos + ' adulto(s)' : '');
    if (r.zjTipo) pa += ' · + Zona Jumping ' + r.zjHora + ':00 (' + (r.zjTipo === 'hora' ? '1 hora' : '2 medias horas') + ')';
    return pa;
  }
  function totalesTxt(r) { // usa el total que se le mostró a la persona al enviar (si existe) y no uno recalculado con precios nuevos
    const e = typeof r.total === 'number' ? r.total : calcularTotal(r);
    const t = typeof r.totalTransf === 'number' ? r.totalTransf : calcularTotalTransf(r);
    return e === t ? fmtPesos(e) : fmtPesos(e) + ' en efectivo · ' + fmtPesos(t) + ' por transferencia/billetera';
  }
  function mensajeNuevaAlDueno(r, linkEstado) {
    return 'Nueva solicitud de reserva 🎉\n' + resumenLinea(r) + '\nNombre: ' + r.nombre + '\nTel: ' + r.telefono +
      '\nTotal estimado: ' + totalesTxt(r) + '\nCódigo: ' + r.id + (linkEstado ? '\n' + linkEstado : '');
  }
  function mensajeAceptada(r, linkEstado) {
    return 'Hola ' + r.nombre + '! Te confirmamos tu reserva ✅\n' + resumenLinea(r) + '\nTotal: ' + totalesTxt(r) +
      '\nPara dejarla confirmada, el pago de la seña es del ' + CONFIG.SERVICIOS.pa.senaPct + '%. Cualquier duda, respondé este mensaje.' +
      (linkEstado ? '\nEstado de tu reserva: ' + linkEstado : '');
  }
  function mensajeRechazada(r) {
    return 'Hola ' + r.nombre + '! No pudimos confirmar tu solicitud:\n' + resumenLinea(r) + '\nEscribinos y buscamos otra fecha u horario que te sirva 🙌';
  }
  function mensajeCancelada(r) {
    return 'Hola ' + r.nombre + '! Tuvimos que cancelar tu reserva:\n' + resumenLinea(r) + '\nEscribinos y buscamos otra fecha u horario que te sirva 🙌';
  }

  /* =================================================================
     CONFIGURACIÓN EDITABLE (la guarda el dueño desde el panel)
     ================================================================= */
  const esNum = function (n) { return typeof n === 'number' && isFinite(n) && n >= 0; };
  const esFechaOk = function (s) { return typeof s === 'string' && !!parseFecha(s); };
  function limpiarHoras(arr) {
    if (!Array.isArray(arr)) return null;
    const out = [];
    arr.forEach(function (x) { const h = Number(x); if (Number.isInteger(h) && h >= 7 && h <= 23 && out.indexOf(h) === -1) out.push(h); });
    return out.sort(numAsc);
  }
  const clonar = function (o) { return JSON.parse(JSON.stringify(o)); };

  function extraerEditables() {
    const pa = CONFIG.SERVICIOS.pa, zj = CONFIG.SERVICIOS.zj;
    return clonar({
      RESERVAS_HASTA: CONFIG.RESERVAS_HASTA, PRECIOS_VIGENTES_HASTA: CONFIG.PRECIOS_VIGENTES_HASTA,
      TEXTO_AGENDA: CONFIG.TEXTO_AGENDA, FERIADOS: CONFIG.FERIADOS, WHATSAPP_DUENO: CONFIG.WHATSAPP_DUENO,
      HORARIOS: CONFIG.HORARIOS, EXCEPCIONES: CONFIG.EXCEPCIONES,
      PA: { precios: pa.precios, recargoPersonas: pa.recargoPersonas, recargoCumpleaneroExtraPct: pa.recargoCumpleaneroExtraPct, recargoHoraExtraPct: pa.recargoHoraExtraPct, senaPct: pa.senaPct, ajusteMensual: pa.ajusteMensual },
      ZJ: { precioPersona: zj.precioPersona, capacidad: zj.capacidad, extraEnPA: zj.extraEnPA, cumple: zj.cumple }
    });
  }

  // Valida y aplica lo que llega (de Firestore o del formulario del panel). Ignora lo que no sea válido.
  function aplicarEditables(d) {
    if (!d || typeof d !== 'object') return false;
    if (esFechaOk(d.RESERVAS_HASTA)) CONFIG.RESERVAS_HASTA = d.RESERVAS_HASTA;
    if (esFechaOk(d.PRECIOS_VIGENTES_HASTA)) CONFIG.PRECIOS_VIGENTES_HASTA = d.PRECIOS_VIGENTES_HASTA;
    if (typeof d.TEXTO_AGENDA === 'string') CONFIG.TEXTO_AGENDA = d.TEXTO_AGENDA.slice(0, 600);
    if (Array.isArray(d.FERIADOS)) CONFIG.FERIADOS = d.FERIADOS.filter(esFechaOk).filter(function (f, i, a) { return a.indexOf(f) === i; }).sort();
    if (typeof d.WHATSAPP_DUENO === 'string' && /^\d{10,15}$/.test(d.WHATSAPP_DUENO)) CONFIG.WHATSAPP_DUENO = d.WHATSAPP_DUENO;
    if (d.HORARIOS && typeof d.HORARIOS === 'object') {
      const nuevo = { pa: {}, zj: {} };
      ['pa', 'zj'].forEach(function (svc) {
        const h = d.HORARIOS[svc] || {};
        Object.keys(h).forEach(function (dia) { if (/^[0-6]$/.test(dia)) { const l = limpiarHoras(h[dia]); if (l && l.length) nuevo[svc][dia] = l; } });
      });
      CONFIG.HORARIOS = nuevo;
    }
    if (d.EXCEPCIONES && typeof d.EXCEPCIONES === 'object') {
      const nuevo = {};
      Object.keys(d.EXCEPCIONES).forEach(function (f) {
        if (!esFechaOk(f) || !d.EXCEPCIONES[f]) return;
        const e = {};
        ['pa', 'zj'].forEach(function (svc) { const l = limpiarHoras(d.EXCEPCIONES[f][svc]); if (l) e[svc] = l; });
        if (Object.keys(e).length) nuevo[f] = e;
      });
      CONFIG.EXCEPCIONES = nuevo;
    }
    const pa = d.PA, spa = CONFIG.SERVICIOS.pa;
    if (pa && typeof pa === 'object') {
      ['semana', 'finde'].forEach(function (g) {
        ['efectivo', 'transferencia'].forEach(function (k) { const v = pa.precios && pa.precios[g] && pa.precios[g][k]; if (esNum(v)) spa.precios[g][k] = v; });
        const aj = pa.ajusteMensual && pa.ajusteMensual[g]; if (esNum(aj)) spa.ajusteMensual[g] = aj;
      });
      if (Array.isArray(pa.recargoPersonas)) {
        const t = pa.recargoPersonas.filter(function (x) { return x && esNum(x.hasta) && esNum(x.pct); })
          .map(function (x) { return { hasta: Math.round(x.hasta), pct: x.pct }; }).sort(function (a, b) { return a.hasta - b.hasta; });
        if (t.length) spa.recargoPersonas = t;
      }
      ['recargoCumpleaneroExtraPct', 'recargoHoraExtraPct', 'senaPct'].forEach(function (k) { if (esNum(pa[k])) spa[k] = pa[k]; });
    }
    const zj = d.ZJ, szj = CONFIG.SERVICIOS.zj;
    if (zj && typeof zj === 'object') {
      if (esNum(zj.precioPersona)) szj.precioPersona = zj.precioPersona;
      if (esNum(zj.capacidad) && zj.capacidad >= 1 && zj.capacidad <= 50) szj.capacidad = Math.round(zj.capacidad);
      ['hora', 'medias'].forEach(function (k) { const v = zj.extraEnPA && zj.extraEnPA[k] && zj.extraEnPA[k].precio; if (esNum(v)) szj.extraEnPA[k].precio = v; });
      const c = zj.cumple;
      if (c && typeof c === 'object') {
        ['semana', 'finde'].forEach(function (g) { ['efectivo', 'transferencia'].forEach(function (k) { const v = c.precios && c.precios[g] && c.precios[g][k]; if (esNum(v)) szj.cumple.precios[g][k] = v; }); });
        if (esNum(c.capacidadMax)) szj.cumple.capacidadMax = Math.round(c.capacidadMax);
        if (esNum(c.ajusteMensual)) szj.cumple.ajusteMensual = c.ajusteMensual;
      }
    }
    return true;
  }

  /* =================================================================
     3) DATOS
     ================================================================= */
  const modoDemo = String(FIREBASE_CONFIG.apiKey).indexOf('REEMPLAZAR') === 0;
  const tsMs = function (t) { return t == null ? null : (typeof t === 'number' ? t : (t.toMillis ? t.toMillis() : null)); };

  // Arma el documento de reserva igual para demo y Firebase (mismos campos que exigen las reglas).
  function armarReserva(d) {
    const zj = d.servicio === 'zj';
    const q = zj ? null : cotizarPA(d);
    return {
      servicio: d.servicio, fecha: d.fecha, hora: d.hora,
      personas: zj ? parseInt(d.personas, 10) : 0,
      chicos: zj ? 0 : parseInt(d.chicos, 10),
      adultos: zj ? 0 : (parseInt(d.adultos, 10) || 0),
      cumpleaneros: zj ? 0 : Math.max(1, parseInt(d.cumpleaneros, 10) || 1),
      horaExtra: zj ? false : !!d.horaExtra,
      zjTipo: zj ? '' : (d.zjTipo || ''),
      zjHora: zj || !d.zjTipo ? 0 : parseInt(d.zjHora, 10),
      ocupacionZjId: '', // lo completa el adaptador si hay Zona Jumping como extra
      nombre: String(d.nombre).trim(),
      telefono: String(d.telefono).trim(),
      email: String(d.email || '').trim(),
      cumpleanero: String(d.cumpleanero || '').trim().slice(0, 60),
      edad: parseInt(d.edad, 10) || 0,
      notas: String(d.notas || '').trim().slice(0, 500),
      total: zj ? calcularTotal(d) : q.efectivo,
      totalTransf: zj ? calcularTotalTransf(d) : q.transferencia,
      estado: 'pendiente',
      aceptoFaq: true
    };
  }

  /* ---------------- MODO DEMO (localStorage) ---------------- */
  const DEMO_KEY = 'zj_demo_v2', DEMO_CFG = 'zj_demo_cfg_v2';
  const demoListeners = [], demoAuthListeners = [];
  const vacio = function () { return { reservas: {}, ocupacion: {} }; };
  function demoLeer() { try { return JSON.parse(root.localStorage.getItem(DEMO_KEY)) || vacio(); } catch { return vacio(); } }
  function demoGuardar(db) { root.localStorage.setItem(DEMO_KEY, JSON.stringify(db)); demoListeners.forEach(function (f) { f(); }); }
  function demoLista(db) {
    return Object.keys(db.reservas).map(function (id) { return Object.assign({ id: id }, db.reservas[id]); })
      .sort(function (a, b) { return (a.fecha + pad2(a.hora)).localeCompare(b.fecha + pad2(b.hora)); });
  }
  function demoUsuario() { const e = root.sessionStorage.getItem('zj_demo_auth'); return e ? { email: e } : null; }
  function demoAvisarAuth() { const u = demoUsuario(); demoAuthListeners.forEach(function (f) { f(u); }); }

  const demo = {
    modo: 'demo',
    cargarConfig: function () { try { return Promise.resolve(JSON.parse(root.localStorage.getItem(DEMO_CFG))); } catch { return Promise.resolve(null); } },
    guardarConfig: function (datos) { root.localStorage.setItem(DEMO_CFG, JSON.stringify(datos)); return Promise.resolve(); },
    cargarOcupacion: function () {
      const v = ventana(); const db = demoLeer();
      return Promise.resolve(Object.keys(db.ocupacion).map(function (id) { return Object.assign({ id: id }, db.ocupacion[id]); })
        .filter(function (e) { return e.fecha >= v.desde && e.fecha <= sumarDias(v.hasta, 1); }));
    },
    crearReserva: function (datos) {
      const id = nuevoId(), db = demoLeer(), ahora = Date.now();
      const r = armarReserva(datos), idZ = r.zjTipo ? nuevoId() : '';
      r.ocupacionZjId = idZ;
      db.reservas[id] = Object.assign({}, r, { creadaEnMs: ahora, aceptoFaqEnMs: ahora });
      db.ocupacion[id] = { servicio: r.servicio, fecha: r.fecha, hora: r.hora, personas: r.personas, estado: 'pendiente', creadaEnMs: ahora, reservaId: id };
      if (idZ) db.ocupacion[idZ] = { servicio: 'zj', fecha: r.fecha, hora: r.zjHora, personas: CONFIG.SERVICIOS.zj.capacidad, estado: 'pendiente', creadaEnMs: ahora, reservaId: id };
      demoGuardar(db);
      return Promise.resolve({ id: id });
    },
    leerReserva: function (id) { const r = demoLeer().reservas[id]; return Promise.resolve(r ? Object.assign({ id: id }, r) : null); },
    login: function (email) { root.sessionStorage.setItem('zj_demo_auth', email || 'demo@local'); demoAvisarAuth(); return Promise.resolve(); },
    logout: function () { root.sessionStorage.removeItem('zj_demo_auth'); demoAvisarAuth(); return Promise.resolve(); },
    onAuth: function (cb) { demoAuthListeners.push(cb); cb(demoUsuario()); },
    suscribirReservas: function (cb) {
      const f = function () { cb(demoLista(demoLeer())); };
      demoListeners.push(f); f();
      const onStorage = function (e) { if (e.key === DEMO_KEY) f(); };
      if (root.addEventListener) root.addEventListener('storage', onStorage);
      return function () {
        const i = demoListeners.indexOf(f); if (i > -1) demoListeners.splice(i, 1);
        if (root.removeEventListener) root.removeEventListener('storage', onStorage);
      };
    },
    cambiarEstado: function (r, estado) { // r = la reserva (necesita id y ocupacionZjId)
      const db = demoLeer();
      if (!db.reservas[r.id]) return Promise.reject(new Error('La reserva no existe'));
      db.reservas[r.id].estado = estado; db.reservas[r.id].resueltaEnMs = Date.now();
      [r.id, db.reservas[r.id].ocupacionZjId].forEach(function (oid) { if (oid && db.ocupacion[oid]) db.ocupacion[oid].estado = estado; });
      demoGuardar(db);
      return Promise.resolve();
    }
  };

  /* ---------------- FIREBASE (compat SDK) ----------------
     El SDK se carga recién acá (y solo si hay config real), para que la landing
     en modo demo no descargue cientos de KB de Firebase al pedo.
     conAuth=true → además carga el módulo de login (solo lo usa admin.html). */
  const SDK_BASE = 'https://www.gstatic.com/firebasejs/10.12.2/';
  const _scripts = {};
  function cargarScript(nombre) {
    if (!_scripts[nombre]) {
      _scripts[nombre] = new Promise(function (ok, mal) {
        const s = root.document.createElement('script');
        s.src = SDK_BASE + nombre; s.onload = ok;
        s.onerror = function () { mal(new Error('No se pudo cargar ' + nombre + '. Revisá la conexión.')); };
        root.document.head.appendChild(s);
      });
    }
    return _scripts[nombre];
  }
  let _db = null, _auth = null;
  function listo(conAuth) {
    const base = (root.firebase && root.firebase.firestore)
      ? Promise.resolve()
      : cargarScript('firebase-app-compat.js').then(function () { return cargarScript('firebase-firestore-compat.js'); });
    return base.then(function () {
      return conAuth && !(root.firebase.auth) ? cargarScript('firebase-auth-compat.js') : null;
    }).then(function () {
      if (!root.firebase.apps.length) root.firebase.initializeApp(FIREBASE_CONFIG);
      if (!_db) _db = root.firebase.firestore();
      if (conAuth && !_auth) _auth = root.firebase.auth();
      return _db;
    });
  }
  const normalizarDoc = function (doc) {
    const d = doc.data();
    return Object.assign({ id: doc.id }, d, { creadaEnMs: tsMs(d.creadaEn), resueltaEnMs: tsMs(d.resueltaEn) });
  };

  const firebaseDB = {
    modo: 'firebase',
    cargarConfig: function () {
      return listo(false).then(function (db) { return db.collection('zj_config').doc('general').get(); })
        .then(function (doc) { return doc.exists ? (doc.data().datos || null) : null; });
    },
    guardarConfig: function (datos) {
      return listo(false).then(function (db) {
        const F = root.firebase.firestore, h = parseFecha(datos.RESERVAS_HASTA);
        h.setHours(23, 59, 0, 0);
        return db.collection('zj_config').doc('general').set({ datos: datos, reservasHastaTs: F.Timestamp.fromDate(h), actualizadoEn: F.FieldValue.serverTimestamp() });
      });
    },
    cargarOcupacion: function () {
      const v = ventana();
      return listo(false).then(function (db) {
        return db.collection('zj_ocupacion').where('fecha', '>=', v.desde).where('fecha', '<=', sumarDias(v.hasta, 1)).get();
      }).then(function (snap) { return snap.docs.map(normalizarDoc); });
    },
    crearReserva: function (datos) {
      return listo(false).then(function (db) {
        const F = root.firebase.firestore;
        const id = nuevoId(), r = armarReserva(datos), idZ = r.zjTipo ? nuevoId() : '';
        r.ocupacionZjId = idZ;
        const ts = F.FieldValue.serverTimestamp();
        const fechaTs = F.Timestamp.fromDate(parseFecha(r.fecha));
        const batch = db.batch();
        batch.set(db.collection('zj_reservas').doc(id), Object.assign({}, r, { fechaTs: fechaTs, aceptoFaqEn: ts, creadaEn: ts }));
        batch.set(db.collection('zj_ocupacion').doc(id), { servicio: r.servicio, fecha: r.fecha, fechaTs: fechaTs, hora: r.hora, personas: r.personas, estado: 'pendiente', creadaEn: ts, reservaId: id });
        if (idZ) batch.set(db.collection('zj_ocupacion').doc(idZ), { servicio: 'zj', fecha: r.fecha, fechaTs: fechaTs, hora: r.zjHora, personas: CONFIG.SERVICIOS.zj.capacidad, estado: 'pendiente', creadaEn: ts, reservaId: id });
        return batch.commit().then(function () { return { id: id }; });
      });
    },
    leerReserva: function (id) {
      return listo(false).then(function (db) { return db.collection('zj_reservas').doc(id).get(); })
        .then(function (doc) { return doc.exists ? normalizarDoc(doc) : null; });
    },
    login: function (email, pass) { return listo(true).then(function () { return _auth.signInWithEmailAndPassword(email, pass); }); },
    logout: function () { return listo(true).then(function () { return _auth.signOut(); }); },
    onAuth: function (cb) {
      listo(true).then(function () { _auth.onAuthStateChanged(function (u) { cb(u ? { email: u.email, uid: u.uid } : null); }); })
        .catch(function (e) { console.error(e); cb(null); });
    },
    suscribirReservas: function (cb, onError) {
      let off = null, cancelado = false;
      listo(true).then(function (db) {
        if (cancelado) return;
        const F = root.firebase.firestore;
        const desde = new Date(); desde.setDate(desde.getDate() - 7);
        off = db.collection('zj_reservas').where('fechaTs', '>=', F.Timestamp.fromDate(desde)).orderBy('fechaTs')
          .onSnapshot(function (snap) { cb(snap.docs.map(normalizarDoc)); }, onError || function (e) { console.error(e); });
      }).catch(onError || function (e) { console.error(e); });
      return function () { cancelado = true; if (off) off(); };
    },
    cambiarEstado: function (r, estado) { // r = la reserva (necesita id y ocupacionZjId)
      return listo(false).then(function (db) {
        const F = root.firebase.firestore, batch = db.batch();
        batch.set(db.collection('zj_reservas').doc(r.id), { estado: estado, resueltaEn: F.FieldValue.serverTimestamp() }, { merge: true });
        batch.set(db.collection('zj_ocupacion').doc(r.id), { estado: estado }, { merge: true });
        if (r.ocupacionZjId) batch.set(db.collection('zj_ocupacion').doc(r.ocupacionZjId), { estado: estado }, { merge: true });
        return batch.commit();
      });
    }
  };

  const DB = modoDemo ? demo : firebaseDB;
  // Carga la config que guardó el dueño y la aplica sobre los valores iniciales. Nunca rompe la página si falla.
  function iniciar() {
    return DB.cargarConfig().then(function (d) { if (d) aplicarEditables(d); return !!d; }).catch(function (e) { console.error(e); return false; });
  }

  const ZJ = {
    CONFIG: CONFIG, ZJ_EXTRA: ZJ_EXTRA, FIREBASE_CONFIG: FIREBASE_CONFIG, NOMBRE_GRUPO: NOMBRE_GRUPO, DIAS_LARGO: DIAS_LARGO, ORDEN_SEMANA: ORDEN_SEMANA,
    db: DB, iniciar: iniciar, faq: faq, extraerEditables: extraerEditables, aplicarEditables: aplicarEditables,
    fechaStr: fechaStr, parseFecha: parseFecha, sumarDias: sumarDias, diaSemana: diaSemana, esHabil: esHabil, ventana: ventana,
    dentroDeVentana: dentroDeVentana, slotEnTiempo: slotEnTiempo, fechaLarga: fechaLarga, fechaCorta: fechaCorta, fechaDMA: fechaDMA,
    horaLabel: horaLabel, ingresoRetiroPA: ingresoRetiroPA, fmtPesos: fmtPesos, nuevoId: nuevoId,
    normalizarTelefonoAR: normalizarTelefonoAR, waLink: waLink,
    horasDelDia: horasDelDia, diasConHorario: diasConHorario, textoHorarios: textoHorarios,
    grupoDia: grupoDia, tramoPersonas: tramoPersonas, maxInvitados: maxInvitados,
    cotizar: cotizar, calcularTotal: calcularTotal, calcularTotalTransf: calcularTotalTransf,
    ocupaLugar: ocupaLugar, estadoSlot: estadoSlot, slotsDelDia: slotsDelDia, estadoDia: estadoDia, horasZjParaExtra: horasZjParaExtra,
    validarReserva: validarReserva, resumenLinea: resumenLinea, totalesTxt: totalesTxt,
    mensajeNuevaAlDueno: mensajeNuevaAlDueno, mensajeAceptada: mensajeAceptada, mensajeRechazada: mensajeRechazada, mensajeCancelada: mensajeCancelada,
    armarReserva: armarReserva
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ZJ;
  else root.ZJ = ZJ;
})(typeof window !== 'undefined' ? window : globalThis);
