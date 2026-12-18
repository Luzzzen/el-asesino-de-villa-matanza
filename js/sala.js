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
const titleHtml = txt => `<h2 class="nombre-jugador" style="color:#e8e8e8;font-size:28px;margin-bottom:0.5rem">${esc(txt)}</h2>`;
const btnHtml = (act, label, extra = '') => `<button class="btn-primary" type="button" data-act="${act}" ${extra}>${esc(label)}</button>`;

function pickerHtml(options, selected, locked, kind) {
  return `<div class="picker-list">${options.map((name, i) =>
    `<button class="picker-btn${name === selected ? ' selected' : ''}" type="button" data-pick="${i}" data-kind="${kind}" ${locked ? 'disabled' : ''}>${esc(name)}</button>`
  ).join('')}</div>`;
}

function salaDeathsHtml(deaths) {
  if (!deaths || !deaths.length) return titleHtml(t('nadieMurioTitulo')) + `<p class="rol-desc">${esc(t('nadieMurioDesc'))}</p>`;
  return deathsHtml(deaths);
}

function hostOrWait(v, act, label) {
  return v.isHost ? btnHtml(act, label, 'style="margin-top:2rem"')
                  : `<p class="instruccion" style="margin-top:2rem">Esperando a ${esc(v.hostName)}…</p>`;
}

function renderOnline() {
  const v = sala.view;
  if (!v) return;
  const root = document.getElementById('onlineRoot');
  const d = v.data || {};
  let html = `<p class="label" style="opacity:0.6">Sala ${esc(v.code)} · ${esc(v.you.name)}${v.round ? ` · Ronda ${v.round}` : ''}${v.round && v.alive === false ? ' · Muerto' : ''}</p>`;
  if (!v.hostOnline && !v.isHost) {
    html += `<div class="villain-extra" style="display:block;margin-bottom:1rem"><p class="rol-desc">${esc(v.hostName)} (anfitrión) se desconectó.</p>${btnHtml('takeHost', 'TOMAR EL CONTROL')}</div>`;
  }

  switch (v.screen) {
    case 'lobby': html += lobbyHtml(v); break;
    case 'role':
      html += `<p class="label">Tu rol</p><h2 class="rol-nombre">${esc(d.nombre.toUpperCase())}</h2><div class="bloodline"></div><p class="rol-desc">${esc(d.desc)}</p>`;
      if (d.complice) html += `<div class="villain-extra" style="display:block"><p class="label" style="margin-top:1.5rem">Tu cómplice</p><p class="complice-nombre">${esc(d.complice.toUpperCase())}</p></div>`;
      html += btnHtml('ackRole', 'ENTENDIDO', 'style="margin-top:2rem"');
      break;
    case 'night': html += nightHtml(v); break;
    case 'wait':
      html += `<p class="label">${esc(d.title || '')}</p><div class="bloodline"></div><p class="instruccion">${esc(d.msg || '')}</p>`;
      if (d.pending) html += `<p class="rol-desc">Faltan ${d.pending}.</p>`;
      if (v.isHost && d.offline) html += btnHtml('force', `SEGUIR SIN LOS DESCONECTADOS (${d.offline})`, 'style="margin-top:2rem"');
      break;
    case 'day':
      html += `<p class="label">Amaneció en Villa Matanza</p><div class="bloodline"></div>${salaDeathsHtml(d.deaths)}${hostOrWait(v, 'advance', 'INICIAR DEBATE')}`;
      break;
    case 'debate':
      html += `<p class="label">Debate</p>${titleHtml('Discutan entre ustedes')}<div class="bloodline"></div>`;
      html += `<p class="timer-text" id="salaDebateTimer" style="font-size:32px"></p>`;
      html += `<div class="alive-list">${v.players.filter(p => p.alive).map(p => `<span class="alive-chip">${esc(p.name)}</span>`).join('')}</div>`;
      html += hostOrWait(v, 'advance', 'INICIAR VOTACIÓN');
      break;
    case 'vote':
      html += `<p class="label">${esc(d.medium ? t('votoInvocadoLabel', { nombre: v.you.name }) : t('votarPregunta'))}</p><div class="bloodline"></div>`;
      if (d.medium) html += `<p class="rol-desc">${esc(t('votoInvocadoInstr'))}</p>`;
      if (d.desempate) html += `<p class="rol-desc">${esc(t('votarDesempate'))}</p>`;
      html += pickerHtml(d.options, null, false, 'vote');
      break;
    case 'tie':
      html += `<p class="label">El pueblo decidió</p><div class="bloodline"></div>${titleHtml(t('empateTitulo'))}<p class="rol-desc">${esc(t('empateDesc', { nombres: d.tied.join(', ') }))}</p>${hostOrWait(v, 'advance', 'DESEMPATE')}`;
      break;
    case 'voteResult':
      html += `<p class="label">El pueblo decidió</p><div class="bloodline"></div>`;
      html += d.deaths.length ? deathsHtml(d.deaths) : titleHtml(t('empateDobleTitulo')) + `<p class="rol-desc">${esc(t('empateDobleDesc'))}</p>`;
      html += hostOrWait(v, 'advance', 'SIGUIENTE RONDA');
      break;
    case 'gameover':
      if (d.last && d.last.length) html += deathsHtml(d.last) + '<div class="bloodline"></div>';
      html += `<h1 class="titulo" style="color:${d.win ? '#e8e8e8' : '#8b0000'}">${esc(d.title)}</h1><div class="bloodline"></div><p class="rol-desc">${esc(d.desc)}</p>`;
      html += `<div class="gameover-roles">${d.villains.map(x => `<div class="gameover-role-row"><span>${esc(x.name)}</span><span class="villain-tag">${esc(x.rol)}</span></div>`).join('')}</div>`;
      html += v.isHost ? btnHtml('advance', 'VOLVER A LA SALA', 'style="margin-top:2rem"') : `<p class="instruccion" style="margin-top:2rem">Esperando a ${esc(v.hostName)}…</p>`;
      html += btnHtml('leave', 'SALIR', 'style="margin-top:1rem"');
      break;
  }
  root.innerHTML = html;
  const scr = document.getElementById('screen-online');
  if (scr.style.display !== 'block') showScreen('screen-online');
  startSalaTick();
}

function lobbyHtml(v) {
  const s = v.settings;
  let html = `<p class="label">Código de la sala</p><h1 class="titulo" style="letter-spacing:0.2em">${esc(v.code)}</h1>`;
  if (v.isHost) {
    html += `<div id="salaQr" style="background:#fff;padding:12px;width:max-content;margin:1rem auto">${qrSvg(salaLink(v.code))}</div>`;
    html += `<p class="instruccion" style="text-align:center">Escaneen el QR o entren con el código.</p>`;
  }
  html += `<div class="bloodline"></div><p class="label">Jugadores (${v.players.length})</p><div class="player-list">`;
  html += v.players.map(p => `
    <div class="player-row" style="display:flex;justify-content:space-between;align-items:center">
      <span>${p.online ? '●' : '○'} ${esc(p.name)}${p.id === v.you.id ? ' (vos)' : ''}${p.name === v.hostName ? ' · anfitrión' : ''}</span>
      ${v.isHost && p.id !== v.you.id ? `<button class="btn-remove" type="button" data-kick="${esc(p.id)}">✕</button>` : ''}
    </div>`).join('');
  html += `</div>`;

  const modoTxt = s.mode === 'solo' ? 'Asesino Solo (5 a 6)' : 'Asesino + Cómplice (7 a 12)';
  const debateTxt = s.debateSeconds ? `${s.debateSeconds} seg` : 'Sin límite';
  if (v.isHost) {
    html += `
      <div class="toggle-row"><span class="toggle-label">MODO</span>
        <select class="vm-select" style="width:auto" data-setting="mode">
          <option value="solo" ${s.mode === 'solo' ? 'selected' : ''}>Asesino Solo (5 a 6)</option>
          <option value="complice" ${s.mode === 'complice' ? 'selected' : ''}>Asesino + Cómplice (7 a 12)</option>
        </select></div>
      <div class="toggle-row"><span class="toggle-label">ROLES FALSOS PARA VILLANOS</span>
        <label class="switch"><input type="checkbox" data-setting="rolesFalsos" ${s.rolesFalsos ? 'checked' : ''}><span class="slider"></span></label></div>
      <div class="toggle-row"><span class="toggle-label">TIEMPO DE DEBATE</span>
        <select class="vm-select" style="width:auto" data-setting="debateSeconds">
          ${[0, 30, 60, 90].map(n => `<option value="${n}" ${s.debateSeconds === n ? 'selected' : ''}>${n ? n + ' seg' : 'Sin límite'}</option>`).join('')}
        </select></div>`;
    html += btnHtml('start', 'COMENZAR', v.data.startError ? 'disabled' : '');
    html += `<p class="warning" style="font-size:11px;color:#8b0000;text-align:center;margin-top:10px">${esc(v.data.startError || '')}</p>`;
  } else {
    html += `<p class="rol-desc">Modo: ${esc(modoTxt)}<br>Roles falsos: ${s.rolesFalsos ? 'sí' : 'no'}<br>Debate: ${esc(debateTxt)}</p>`;
    html += `<p class="instruccion" style="margin-top:1.5rem">Esperando a que ${esc(v.hostName)} empiece la partida.</p>`;
  }
  html += btnHtml('leave', 'SALIR DE LA SALA', 'style="margin-top:1.5rem"');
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
  let html = `<p class="label">Noche · Tu rol: ${esc(d.roleName)}</p><h2 class="rol-nombre">${esc(d.title)}</h2><div class="bloodline"></div>`;
  html += `<p class="rol-desc">${esc(d.desc)}</p>`;
  if (d.rolFalso) html += `<p class="rol-falso-hint">${esc(d.rolFalso)}</p>`;
  if (d.result) html += `<p class="rol-desc" style="color:#e8e8e8;margin-top:1rem">${esc(d.result)}</p>`;
  if (d.picker) html += pickerHtml(d.picker.options, d.picker.selected, d.picker.locked, 'night');
  html += `<div class="timer-wrap"><div class="timer-bar-bg"><div class="timer-bar" id="salaNightBar" style="width:100%"></div></div><p class="timer-text" id="salaNightText"></p></div>`;
  html += `<p class="warning" id="salaNightHint" style="font-size:12px;color:#8b0000;text-align:center;margin-top:10px"></p>`;
  html += btnHtml('nightConfirm', 'CONTINUAR', 'id="salaNightContinue" style="display:none"');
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
