// ═══════════════════════════════════════════════════════
//  MODO SALA (varios teléfonos)
//  Cada teléfono se conecta al servidor de salas y muestra
//  solo lo que el servidor le manda. Las reglas viven en el servidor.
// ═══════════════════════════════════════════════════════

const SALA_KEY = 'vm_sala';             // { code, token } de la sala actual
const SALA_NOMBRE_KEY = 'vm_sala_nombre';
const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SALA_NIGHT_SECONDS = 10;

const sala = {
  code: null, token: null, ws: null, view: null,
  intentional: false, retryMs: 1000, retryTimer: null, pingTimer: null,
  entry: null, createTries: 0, clockOffset: 0,
  nightKey: null, nightReadyAt: 0, debateSentFor: null, tick: null, sentConfirm: false,
};

// ── servidor ──
function salaServer() {
  // Para pruebas locales: ?server=ws://localhost:8787 (solo localhost)
  const override = new URLSearchParams(location.search).get('server') || '';
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(override)) return override;
  return (typeof SALA_SERVER === 'string' && SALA_SERVER) ? SALA_SERVER.replace(/\/$/, '') : '';
}

function loadSalaSaved() {
  try { return JSON.parse(localStorage.getItem(SALA_KEY) || 'null'); } catch (e) { return null; }
}
function saveSala() {
  try { localStorage.setItem(SALA_KEY, JSON.stringify({ code: sala.code, token: sala.token })); } catch (e) {}
}
function clearSala() {
  try { localStorage.removeItem(SALA_KEY); } catch (e) {}
  sala.code = null; sala.token = null; sala.view = null;
}
const newCode = () => Array.from({ length: 4 }, () => CODE_ALPHA[Math.floor(Math.random() * CODE_ALPHA.length)]).join('');
const salaLink = code => `${location.origin}${location.pathname}?sala=${encodeURIComponent(code)}`;

// ── inicio: ¿abrieron un link de sala? ──
function initSala() {
  const code = (new URLSearchParams(location.search).get('sala') || '').toUpperCase();
  const saved = loadSalaSaved();
  if (/^[A-Z0-9]{4,6}$/.test(code)) {
    if (saved && saved.code === code && saved.token) { resumeSala(saved); return true; }
    showEntry('join', code);
    return true;
  }
  updateVolverBtn();
  return false;
}

function updateVolverBtn() {
  const btn = document.getElementById('salaVolverBtn');
  if (!btn) return;
  const saved = loadSalaSaved();
  btn.style.display = saved && saved.token ? 'block' : 'none';
  if (saved) btn.textContent = `VOLVER A LA SALA ${saved.code}`;
}

function salaVolver() {
  const saved = loadSalaSaved();
  if (saved && saved.token) resumeSala(saved);
}

function salaSalirAlMenu(aviso) {
  sala.intentional = true;
  closeSocket();
  clearSala();
  history.replaceState(null, '', location.pathname);
  updateVolverBtn();
  const n = document.getElementById('modeNotice');
  if (n) n.textContent = aviso || '';
  showScreen('screen-mode');
}

// ── pantalla de entrada (crear / unirse) ──
function salaCrear() { showEntry('create'); }
function salaUnirse() { showEntry('join', ''); }

function showEntry(kind, code = '', error = '') {
  sala.entry = kind;
  document.getElementById('salaEntryTitle').textContent = kind === 'create' ? 'CREAR SALA' : 'UNIRSE A UNA SALA';
  const codeRow = document.getElementById('salaCodeRow');
  codeRow.style.display = kind === 'join' ? 'block' : 'none';
  document.getElementById('salaCodeInput').value = code;
  const nameIn = document.getElementById('salaNameInput');
  if (!nameIn.value) { try { nameIn.value = localStorage.getItem(SALA_NOMBRE_KEY) || ''; } catch (e) {} }
  document.getElementById('salaEntryBtn').textContent = kind === 'create' ? 'CREAR' : 'ENTRAR';
  const server = salaServer();
  setEntryError(error || (server ? '' : 'El modo sala todavía no está configurado (falta la dirección del servidor en js/config.js).'));
  document.getElementById('salaEntryBtn').disabled = !server;
  showScreen('screen-sala-entrar');
}

function setEntryError(msg) {
  document.getElementById('salaEntryError').textContent = msg || '';
}

function submitEntry() {
  const name = document.getElementById('salaNameInput').value.replace(/\s+/g, ' ').trim();
  if (!name) return setEntryError('Poné tu nombre.');
  try { localStorage.setItem(SALA_NOMBRE_KEY, name); } catch (e) {}
  clearSala();
  document.getElementById('salaEntryBtn').disabled = true;
  setEntryError('Conectando…');
  if (sala.entry === 'create') {
    sala.createTries = 0;
    connectSala(newCode(), { t: 'create', name });
  } else {
    const code = document.getElementById('salaCodeInput').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,6}$/.test(code)) {
      document.getElementById('salaEntryBtn').disabled = false;
      return setEntryError('El código tiene 4 letras o números.');
    }
    connectSala(code, { t: 'join', name });
  }
}

function resumeSala(saved) {
  sala.code = saved.code;
  sala.token = saved.token;
  document.getElementById('onlineRoot').innerHTML = '';
  showScreen('screen-online');
  showConnecting(true);
  connectSala(saved.code, { t: 'resume', token: saved.token });
}

// ── conexión ──
function closeSocket() {
  clearTimeout(sala.retryTimer);
  clearInterval(sala.pingTimer);
  if (sala.ws) { try { sala.ws.close(); } catch (e) {} }
  sala.ws = null;
}

function connectSala(code, first) {
  const server = salaServer();
  if (!server) return;
  closeSocket();
  sala.intentional = false;
  const ws = new WebSocket(`${server}/sala/${code}`);
  sala.ws = ws;
  ws.onopen = () => {
    sala.retryMs = 1000;
    ws.send(JSON.stringify(first));
    sala.pingTimer = setInterval(() => salaSend({ t: 'ping' }), 30000);
  };
  ws.onmessage = ev => {
    let m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    handleSalaMessage(m, code, first);
  };
  ws.onclose = () => {
    if (sala.ws !== ws) return;
    clearInterval(sala.pingTimer);
    if (sala.intentional) return;
    if (sala.token) {
      // Se cortó: reintentar con el token
      showConnecting(true);
      sala.retryTimer = setTimeout(() => connectSala(sala.code, { t: 'resume', token: sala.token }), sala.retryMs);
      sala.retryMs = Math.min(sala.retryMs * 2, 8000);
    } else {
      setEntryError('No se pudo conectar con el servidor.');
      document.getElementById('salaEntryBtn').disabled = false;
    }
  };
}

function salaSend(msg) {
  if (sala.ws && sala.ws.readyState === 1) sala.ws.send(JSON.stringify(msg));
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && sala.token && !sala.intentional &&
      (!sala.ws || sala.ws.readyState > 1)) {
    connectSala(sala.code, { t: 'resume', token: sala.token });
  }
});

function handleSalaMessage(m, code, first) {
  switch (m.t) {
    case 'welcome':
      sala.code = m.code;
      sala.token = m.token;
      saveSala();
      history.replaceState(null, '', `${location.pathname}?sala=${encodeURIComponent(m.code)}${location.search.includes('server=') ? '&server=' + encodeURIComponent(new URLSearchParams(location.search).get('server')) : ''}`);
      break;
    case 'view':
      sala.view = m.view;
      sala.clockOffset = m.view.serverNow - Date.now();
      showConnecting(false);
      renderOnline();
      break;
    case 'error':
      if (m.code === 'token') {
        // El token ya no sirve (la sala se borró o te sacaron)
        const c = sala.code;
        sala.intentional = true;
        closeSocket();
        clearSala();
        showEntry('join', c, m.msg);
        return;
      }
      if (!sala.token) {
        // Error al crear o entrar
        if (m.code === 'ocupada' && first.t === 'create' && sala.createTries++ < 5) {
          connectSala(newCode(), first);
          return;
        }
        sala.intentional = true;
        closeSocket();
        setEntryError(m.msg);
        document.getElementById('salaEntryBtn').disabled = false;
        return;
      }
      sala.sentConfirm = false;
      showSalaToast(m.msg);
      renderOnline();
      break;
    case 'expulsado': salaSalirAlMenu('El anfitrión te sacó de la sala.'); break;
    case 'salio': salaSalirAlMenu(''); break;
    case 'cerrada': salaSalirAlMenu('La sala se cerró por inactividad.'); break;
  }
}

function showConnecting(on) {
  const el = document.getElementById('salaConnecting');
  if (el) el.style.display = on ? 'block' : 'none';
}

let toastTimer = null;
function showSalaToast(msg) {
  const el = document.getElementById('salaToast');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3000);
}

// ── render de la vista que manda el servidor ──
const esc = s => escapeHtml(s);
const btnHtml = (act, label, extra = '', cls = 'btn-primary') => `<button class="${cls}" type="button" data-act="${act}" ${extra}>${esc(label)}</button>`;
const bloqueHtml = (titulo, texto) => `<div class="muerte"><h2 class="muerte-nombre">${esc(titulo)}</h2><p class="narrativa">${esc(texto)}</p></div>`;

// Avatar de un jugador según la lista que manda el servidor
const avatarDeSala = name => {
  const p = sala.view && sala.view.players.find(x => x.name === name);
  return p ? p.avatar : null;
};

function pickerHtml(options, selected, locked, kind) {
  return `<div class="picker-list">${options.map((name, i) =>
    `<button class="picker-btn${name === selected ? ' selected' : ''}" type="button" data-pick="${i}" data-kind="${kind}" ${locked ? 'disabled' : ''}>${avatarHtml(avatarDeSala(name), 'picker-img')}<span>${esc(name)}</span></button>`
  ).join('')}</div>`;
}

function hostOrWait(v, act, label, cls) {
  return v.isHost ? btnHtml(act, label, 'style="margin-top:auto"', cls)
                  : `<p class="instruccion" style="margin-top:auto;text-align:center">Esperando a ${esc(v.hostName)}…</p>`;
}

function renderOnline() {
  const v = sala.view;
  if (!v) return;
  const root = document.getElementById('onlineRoot');
  const d = v.data || {};
  let html = `<div class="sala-cabecera"><span>Sala ${esc(v.code)}${v.round ? ` · Ronda ${v.round}` : ''}${v.round && v.alive === false ? ' · Muerto' : ''}</span><span>Jugás como <b>${esc(v.you.name)}</b></span></div>`;
  if (!v.hostOnline && !v.isHost) {
    html += `<div class="aviso-host"><p class="narrativa">${esc(v.hostName)} (anfitrión) se desconectó.</p>${btnHtml('takeHost', 'Tomar el control', 'style="margin:10px 0 0"', 'btn-secundario')}</div>`;
  }

  switch (v.screen) {
    case 'lobby': html += lobbyHtml(v); break;
    case 'role':
      html += `<p class="label">Tu rol esta ronda</p>`;
      html += cartaHtml({ name: v.you.name, avatar: d.avatar, role: d.role, nombreRol: d.nombre, desc: d.desc });
      if (d.complice) html += `<div class="villain-extra"><p class="label">Tu cómplice</p>${chipHtml(d.complice, d.compliceAvatar)}</div>`;
      html += `<p class="instruccion" style="margin-top:1.25rem">Tu cara es la misma toda la partida. El símbolo es tu rol de esta ronda.</p>`;
      html += btnHtml('ackRole', 'Entendido', 'style="margin-top:auto"');
      break;
    case 'night': html += nightHtml(v); break;
    case 'wait':
      html += `<p class="label">${esc(d.title || '')}</p><p class="narrativa" style="font-size:18px;margin:1rem 0">${esc(d.msg || '')}</p>`;
      if (d.pending) html += `<p class="instruccion">Faltan ${d.pending}.</p>`;
      if (v.isHost && d.offline) html += btnHtml('force', `Seguir sin los desconectados (${d.offline})`, 'style="margin-top:auto"', 'btn-secundario');
      break;
    case 'day':
      html += `<p class="label">Amaneció en Villa Matanza</p>${d.deaths && d.deaths.length ? muertesHtml(d.deaths) : nadieMurioHtml()}${hostOrWait(v, 'advance', 'Iniciar debate', 'btn-secundario')}`;
      break;
    case 'debate':
      html += `<p class="label">Debate</p><h2 class="nombre-jugador" style="font-size:48px">Discutan entre ustedes</h2>`;
      html += `<p class="timer-text" id="salaDebateTimer" style="font-size:40px"></p>`;
      html += `<p class="label" style="margin-top:1rem">Siguen con vida</p><div class="alive-list">${v.players.filter(p => p.alive).map(p => chipHtml(p.name, p.avatar)).join('')}</div>`;
      html += hostOrWait(v, 'advance', 'Iniciar votación');
      break;
    case 'vote':
      html += `<p class="label">Votación</p><h2 class="rol-nombre">${esc(d.medium ? t('votoInvocadoLabel', { nombre: v.you.name }) : t('votarPregunta'))}</h2>`;
      if (d.medium) html += `<p class="rol-desc">${esc(t('votoInvocadoInstr'))}</p>`;
      if (d.desempate) html += `<p class="rol-desc">${esc(t('votarDesempate'))}</p>`;
      html += pickerHtml(d.options, null, false, 'vote');
      break;
    case 'tie':
      html += `<p class="label">El pueblo decidió</p>${bloqueHtml(t('empateTitulo'), t('empateDesc', { nombres: d.tied.join(', ') }))}${hostOrWait(v, 'advance', 'Desempate')}`;
      break;
    case 'voteResult':
      html += `<p class="label">El pueblo decidió</p>`;
      html += d.deaths.length ? muertesHtml(d.deaths) : bloqueHtml(t('empateDobleTitulo'), t('empateDobleDesc'));
      html += hostOrWait(v, 'advance', 'Siguiente ronda');
      break;
    case 'gameover':
      if (d.last && d.last.length) html += muertesHtml(d.last) + '<div class="sep"></div>';
      html += `<p class="label">Fin de la partida</p><h1 class="titulo" style="color:${d.win ? 'var(--papel)' : 'var(--sangre)'}">${esc(d.title)}</h1><p class="narrativa">${esc(d.desc)}</p>`;
      html += `<p class="label" style="margin-top:1.5rem">Los villanos eran</p><div class="gameover-roles">${villanosHtml(d.villains)}</div>`;
      html += v.isHost ? btnHtml('advance', 'Volver a la sala', 'style="margin-top:2rem"') : `<p class="instruccion" style="margin-top:2rem;text-align:center">Esperando a ${esc(v.hostName)}…</p>`;
      html += btnHtml('leave', 'Salir', '', 'btn-secundario');
      break;
  }
  root.innerHTML = html;
  const scr = document.getElementById('screen-online');
  if (scr.style.display !== 'block') showScreen('screen-online');
  startSalaTick();
}

function lobbyHtml(v) {
  const s = v.settings;
  const yo = v.players.find(p => p.id === v.you.id) || {};
  let html = `<div class="sala-codigo">`;
  if (v.isHost) html += `<div class="sala-qr" id="salaQr" role="img" aria-label="Código QR de la sala">${qrSvg(salaLink(v.code))}</div>`;
  html += `<div><p class="label" style="margin:0">Código</p><h1 class="titulo">${esc(v.code)}</h1><p class="narrativa" style="font-size:13px">${v.isHost ? 'Escaneen el QR o entren con el código.' : 'Compartí este código para que entren más.'}</p></div></div>`;

  // Elegir mi cara
  const tomadas = new Map(v.players.filter(p => p.avatar && p.id !== v.you.id).map(p => [p.avatar, p.name]));
  html += `<p class="label" style="margin-top:1.75rem">Elegí tu cara</p><div class="avatar-grid">`;
  html += AVATARES.map(a => {
    const quien = tomadas.get(a.id);
    return `<button class="avatar-opcion${yo.avatar === a.id ? ' elegido' : ''}" type="button" data-avatar="${esc(a.id)}" ${quien ? 'disabled' : ''}>${avatarHtml(a.id)}<span>${esc(quien ? `Lo eligió ${quien}` : (yo.avatar === a.id ? 'Vos' : a.nombre))}</span></button>`;
  }).join('');
  html += `</div>`;

  html += `<div style="display:flex;justify-content:space-between;align-items:baseline"><p class="label">Alrededor de la fogata</p><p class="label">${v.players.length} de 12</p></div><div class="lista-sala">`;
  html += v.players.map(p => `
    <div class="fila-sala${p.online ? '' : ' offline'}">
      ${avatarHtml(p.avatar, 'chip-img')}
      <span class="quien">${esc(p.name)}${p.id === v.you.id ? ' <small>· vos</small>' : ''}${p.name === v.hostName ? ' <small>· anfitrión</small>' : ''}${p.online ? '' : ' <small>· desconectado</small>'}</span>
      ${v.isHost && p.id !== v.you.id ? `<button class="btn-remove" type="button" data-kick="${esc(p.id)}" aria-label="Sacar a ${esc(p.name)} de la sala">✕</button>` : ''}
    </div>`).join('');
  html += `</div>`;

  const modoTxt = s.mode === 'solo' ? 'Asesino solo' : 'Asesino + cómplice';
  const debateTxt = s.debateSeconds ? `Debate: ${s.debateSeconds} s` : 'Debate sin límite';
  if (v.isHost) {
    html += `
      <div class="toggle-row" style="margin-top:1rem"><span class="toggle-label">Modo</span>
        <select class="vm-select" style="width:auto" data-setting="mode" aria-label="Modo">
          <option value="solo" ${s.mode === 'solo' ? 'selected' : ''}>Asesino solo (5 a 6)</option>
          <option value="complice" ${s.mode === 'complice' ? 'selected' : ''}>Asesino + cómplice (7 a 12)</option>
        </select></div>
      <div class="toggle-row"><span class="toggle-label">Roles falsos para villanos</span>
        <label class="switch"><input type="checkbox" data-setting="rolesFalsos" aria-label="Roles falsos para villanos" ${s.rolesFalsos ? 'checked' : ''}><span class="slider"></span></label></div>
      <div class="toggle-row"><span class="toggle-label">Tiempo de debate</span>
        <select class="vm-select" style="width:auto" data-setting="debateSeconds" aria-label="Tiempo de debate">
          ${[0, 30, 60, 90].map(n => `<option value="${n}" ${s.debateSeconds === n ? 'selected' : ''}>${n ? n + ' seg' : 'Sin límite'}</option>`).join('')}
        </select></div>`;
    html += btnHtml('start', 'Comenzar', v.data.startError ? 'disabled' : '');
    html += `<p class="warning">${esc(v.data.startError || '')}</p>`;
  } else {
    html += `<div class="ajustes-sala"><span>${esc(modoTxt)}</span><span>Roles falsos: ${s.rolesFalsos ? 'sí' : 'no'}</span><span>${esc(debateTxt)}</span></div>`;
    html += `<p class="instruccion" style="text-align:center">Esperando a que ${esc(v.hostName)} empiece la partida.</p>`;
  }
  html += btnHtml('leave', 'Salir de la sala', '', 'btn-instrucciones');
  return html;
}

function nightHtml(v) {
  const d = v.data;
  if (sala.nightKey !== d.key) {
    // Nueva noche: arranca la espera de 10 segundos
    sala.nightKey = d.key;
    sala.nightReadyAt = Date.now() + SALA_NIGHT_SECONDS * 1000;
    sala.sentConfirm = false;
  }
  let html = `<div class="rol-header">${rolBadgeHtml(d.role, 'rol-badge-sm')}<p class="label">Noche · Tu rol: ${esc(d.roleName)}</p></div>`;
  html += `<h2 class="rol-nombre">${esc(d.title)}</h2><div class="bloodline"></div><p class="rol-desc">${esc(d.desc)}</p>`;
  if (d.rolFalso) html += `<p class="rol-falso-hint">${esc(d.rolFalso)}</p>`;
  if (d.result) html += `<p class="resultado">${esc(d.result)}</p>`;
  if (d.picker) html += pickerHtml(d.picker.options, d.picker.selected, d.picker.locked, 'night');
  html += `<div class="timer-wrap"><div class="timer-bar-bg"><div class="timer-bar" id="salaNightBar" style="width:100%"></div></div><p class="timer-text" id="salaNightText"></p></div>`;
  html += `<p class="warning" id="salaNightHint"></p>`;
  html += btnHtml('nightConfirm', 'Continuar', 'id="salaNightContinue" style="display:none"');
  return html;
}

// Actualiza temporizadores sin volver a dibujar la pantalla
function startSalaTick() {
  clearInterval(sala.tick);
  const step = () => {
    const v = sala.view;
    if (!v) return;
    if (v.screen === 'night') {
      const left = Math.max(0, Math.ceil((sala.nightReadyAt - Date.now()) / 1000));
      const bar = document.getElementById('salaNightBar');
      const txt = document.getElementById('salaNightText');
      const btn = document.getElementById('salaNightContinue');
      const hint = document.getElementById('salaNightHint');
      if (bar) bar.style.width = `${(left / SALA_NIGHT_SECONDS) * 100}%`;
      if (txt) txt.textContent = left || '';
      const falta = v.data.mustPick && !(v.data.picker && v.data.picker.selected);
      if (btn) btn.style.display = !left && !falta && !sala.sentConfirm ? 'block' : 'none';
      if (hint) hint.textContent = !left && falta ? t('asesinoSinElegir') : '';
    } else if (v.screen === 'debate' && v.data.endsAt) {
      const el = document.getElementById('salaDebateTimer');
      const left = Math.max(0, Math.ceil((v.data.endsAt - (Date.now() + sala.clockOffset)) / 1000));
      if (el) el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      if (!left && sala.debateSentFor !== v.data.endsAt) {
        sala.debateSentFor = v.data.endsAt;
        salaSend({ t: 'debateTimeout' });
      }
    } else {
      clearInterval(sala.tick);
    }
  };
  step();
  sala.tick = setInterval(step, 250);
}

// QR en SVG (librería qrcode-generator, en js/vendor)
function qrSvg(text) {
  if (typeof qrcode !== 'function') return '';
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 5, margin: 0 });
}

// ── acciones (un solo listener para toda la pantalla de sala) ──
document.addEventListener('click', e => {
  const root = document.getElementById('onlineRoot');
  if (!root || !root.contains(e.target)) return;
  const v = sala.view;
  if (!v) return;
  const pickBtn = e.target.closest('[data-pick]');
  if (pickBtn && !pickBtn.disabled) {
    const i = Number(pickBtn.dataset.pick);
    if (pickBtn.dataset.kind === 'night' && v.data.picker) {
      salaSend({ t: 'nightAct', target: v.data.picker.options[i] });
    } else if (pickBtn.dataset.kind === 'vote' && v.data.options) {
      root.querySelectorAll('[data-pick]').forEach(b => { b.disabled = true; });
      salaSend({ t: 'vote', target: v.data.options[i] });
    }
    return;
  }
  const kick = e.target.closest('[data-kick]');
  if (kick) { salaSend({ t: 'kick', id: kick.dataset.kick }); return; }
  const av = e.target.closest('[data-avatar]');
  if (av && !av.disabled) {
    const yo = v.players.find(p => p.id === v.you.id) || {};
    salaSend({ t: 'avatar', id: yo.avatar === av.dataset.avatar ? null : av.dataset.avatar }); // tocar de nuevo la desmarca
    return;
  }
  const act = e.target.closest('[data-act]');
  if (!act || act.disabled) return;
  const a = act.dataset.act;
  if (a === 'nightConfirm') { sala.sentConfirm = true; act.style.display = 'none'; }
  if (a === 'leave') { salaSend({ t: 'leave' }); return; }
  act.disabled = true; // anti doble toque: la vista nueva lo reemplaza
  salaSend({ t: a });
});

document.addEventListener('change', e => {
  const el = e.target.closest('[data-setting]');
  if (!el || !sala.view || !sala.view.isHost) return;
  const s = { ...sala.view.settings };
  if (el.dataset.setting === 'mode') s.mode = el.value;
  if (el.dataset.setting === 'rolesFalsos') s.rolesFalsos = el.checked;
  if (el.dataset.setting === 'debateSeconds') s.debateSeconds = Number(el.value);
  salaSend({ t: 'settings', ...s });
});
