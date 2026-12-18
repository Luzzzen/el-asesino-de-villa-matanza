// ═══════════════════════════════════════════════════════
//  MODO "UN SOLO TELÉFONO"
//  Pantallas y paso del teléfono. Las reglas están en engine.js.
// ═══════════════════════════════════════════════════════

const E = VMEngine;
const NIGHT_SECONDS = 10;      // espera en cada acción nocturna
const COBARDE_SECONDS = 5;     // espera del Cobarde en la votación
const TRANSITION_MS = 1500;
const STORAGE_STATE = 'vm_state';
const STORAGE_PLAYERS = 'vm_playerData';

let state = E.emptyState();
let playerData = [];
let timerInterval = null;
let debateInterval = null;
let nightTimerDone = false;

// ── UTILIDADES ────────────────────────────────────────
const blankPlayer = () => ({ name: '', avatar: null });
const avatarDe = name => E.avatarOf(state, name);
const limites = () => E.LIMITES[state.mode] || E.LIMITES.solo;

// ── PANTALLAS ─────────────────────────────────────────
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => {
    s.classList.remove('active');
    s.style.display = 'none';
  });
  const el = document.getElementById(id);
  if (el) {
    el.style.display = 'block';
    // Evita que un doble toque "atraviese" a la pantalla siguiente
    el.style.pointerEvents = 'none';
    setTimeout(() => {
      el.classList.add('active');
      el.style.pointerEvents = '';
    }, 350);
  }
  window.scrollTo(0, 0);
}

function showTransition(text, callback) {
  document.getElementById('transitionText').textContent = text;
  showScreen('screen-transition');
  setTimeout(callback, TRANSITION_MS);
}

// Lista de botones para elegir jugador. onSelect null = solo muestra
function renderPicker(listEl, options, selected, onSelect) {
  listEl.innerHTML = '';
  options.forEach(name => {
    const btn = crearBotonJugador(name, avatarDe(name), name === selected);
    btn.disabled = !onSelect;
    if (onSelect) btn.onclick = () => onSelect(name, btn);
    listEl.appendChild(btn);
  });
}

const deathsHtml = muertesHtml;
const noDeathsHtml = nadieMurioHtml;

// ── MODO DE JUEGO ─────────────────────────────────────
function selectMode(mode) {
  const keep = { rolesFalsos: state.rolesFalsos, debateSeconds: state.debateSeconds };
  state = E.emptyState();
  Object.assign(state, keep, { mode, phase: 'setup' });
  if (!playerData.length) playerData = [blankPlayer()];
  saveState();
  renderPlayers();
  showScreen('screen-setup');
}

// ── SETUP ─────────────────────────────────────────────
function renderPlayers() {
  const list = document.getElementById('playerList');
  if (!list) return;
  list.innerHTML = '';

  playerData.forEach((player, i) => {
    const row = document.createElement('div');
    row.className = 'player-row';
    row.innerHTML = `
      <button class="avatar-pick" type="button" aria-label="Elegir cara del jugador ${i + 1}">${avatarHtml(player.avatar)}</button>
      <div class="player-fields">
        <span class="player-num">Jugador ${String(i + 1).padStart(2, '0')}</span>
        <input class="vm-input" type="text" placeholder="Nombre..." maxlength="20" />
      </div>
      ${playerData.length > 1 ? `<button class="btn-remove" type="button" aria-label="Quitar jugador ${i + 1}">✕</button>` : ''}`;
    row.querySelector('.avatar-pick').addEventListener('click', () => openAvatarPicker(i));
    const nameIn = row.querySelector('input');
    nameIn.value = player.name || '';
    nameIn.addEventListener('input', () => updatePlayerName(i, nameIn.value));
    const rm = row.querySelector('.btn-remove');
    if (rm) rm.addEventListener('click', () => removePlayer(i));
    list.appendChild(row);
  });

  const toggle = document.getElementById('toggleRolesFalsos');
  if (toggle) toggle.checked = !!state.rolesFalsos;
  const debate = document.getElementById('debateSelect');
  if (debate) debate.value = String(state.debateSeconds || 0);
  updateCounter();
}

function updatePlayerName(index, value) {
  if (!playerData[index]) return;
  playerData[index].name = value;
  updateCounter();
  saveState();
}

const setupError = () => E.validateNames(state.mode, playerData.map(p => p.name || ''));

function updateCounter() {
  const { min, max } = limites();
  const countEl = document.getElementById('count');
  const addBtn = document.getElementById('addBtn');
  const startBtn = document.getElementById('startBtn');
  const rangeEl = document.getElementById('playerRangeText');
  const warnEl = document.getElementById('warning');
  const err = setupError();

  if (countEl) countEl.textContent = playerData.filter(p => p.name && p.name.trim()).length;
  if (addBtn) addBtn.style.display = playerData.length >= max ? 'none' : 'block';
  if (startBtn) startBtn.disabled = !!err;
  if (rangeEl) rangeEl.textContent = `Mín. ${min} — Máx. ${max}`;
  if (warnEl) warnEl.textContent = err || '';
}

function toggleRolesFalsos() {
  state.rolesFalsos = document.getElementById('toggleRolesFalsos').checked;
  saveState();
}

function setDebateSeconds(value) {
  state.debateSeconds = Number(value) || 0;
  saveState();
}

function addPlayer() {
  if (playerData.length < limites().max) {
    playerData.push(blankPlayer());
    saveState();
    renderPlayers();
  }
}

function removePlayer(i) {
  if (playerData.length > 1) {
    playerData.splice(i, 1);
    saveState();
    renderPlayers();
  }
}

// ── ELEGIR CARA (setup) ───────────────────────────────
let avatarPickIndex = null;

function openAvatarPicker(i) {
  avatarPickIndex = i;
  const grid = document.getElementById('avatarGrid');
  const usados = new Map();
  playerData.forEach((p, j) => { if (j !== i && p.avatar) usados.set(p.avatar, p.name || `Jugador ${j + 1}`); });
  grid.innerHTML = '';
  AVATARES.forEach(a => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'avatar-opcion' + (playerData[i].avatar === a.id ? ' elegido' : '');
    const quien = usados.get(a.id);
    btn.disabled = !!quien;
    btn.innerHTML = avatarHtml(a.id) + `<span>${escapeHtml(quien ? `Lo tiene ${quien}` : a.nombre)}</span>`;
    btn.addEventListener('click', () => chooseAvatar(a.id));
    grid.appendChild(btn);
  });
  document.getElementById('avatarModal').style.display = 'flex';
}

function chooseAvatar(id) {
  if (avatarPickIndex === null || !playerData[avatarPickIndex]) return;
  playerData[avatarPickIndex].avatar = id;
  // Si el nombre está vacío, sugiere el del avatar
  if (id && !playerData[avatarPickIndex].name) {
    const a = AVATARES.find(x => x.id === id);
    if (a) playerData[avatarPickIndex].name = a.nombre;
  }
  closeAvatarPicker();
  saveState();
  renderPlayers();
}

function closeAvatarPicker() {
  avatarPickIndex = null;
  document.getElementById('avatarModal').style.display = 'none';
}

// ── ROLES ─────────────────────────────────────────────
function goToRoles() {
  if (setupError()) { updateCounter(); return; }
  state = E.newGame({
    mode: state.mode,
    rolesFalsos: state.rolesFalsos,
    debateSeconds: state.debateSeconds,
    names: playerData.map(p => p.name),
    avatars: playerData.map(p => p.avatar || null),
  });
  state.currentRoleIndex = 0;
  saveState();
  showNextRoleScreen();
}

function showNextRoleScreen() {
  const current = state.assignments[state.currentRoleIndex];
  if (!current) { startNight(); return; }
  document.getElementById('rolePlayerName').textContent = current.name.toUpperCase();
  document.getElementById('rolePlayerAvatar').innerHTML = avatarHtml(avatarDe(current.name), 'llamada-img');
  showScreen('screen-roles');
}

function revealRole() {
  const current = state.assignments[state.currentRoleIndex];
  if (!current) return;
  const card = E.roleCard(state, current.name);
  document.getElementById('revealCard').innerHTML = cartaHtml({ name: card.name, avatar: card.avatar, role: card.role, nombreRol: card.nombre, desc: card.desc });
  const ve = document.getElementById('villainExtra');
  if (card.complice) {
    ve.style.display = 'block';
    document.getElementById('compliceNombre').innerHTML = chipHtml(card.complice, card.compliceAvatar);
  } else {
    ve.style.display = 'none';
  }
  showScreen('screen-reveal');
}

function nextRolePlayer() {
  if (state.phase !== 'roles') return;
  state.currentRoleIndex++;
  saveState();
  if (state.currentRoleIndex >= state.assignments.length) { startNight(); return; }
  showNextRoleScreen();
}

// ── NOCHE ─────────────────────────────────────────────
function startNight() {
  E.startNight(state);
  saveState();
  showTransition('NOCHE', showNightPass);
}

function showNightPass() {
  clearTimer();
  if (state.nightIndex >= state.nightOrder.length) { resolveNight(); return; }
  document.getElementById('nightPlayerName').textContent = state.nightOrder[state.nightIndex].toUpperCase();
  document.getElementById('nightPlayerAvatar').innerHTML = avatarHtml(avatarDe(state.nightOrder[state.nightIndex]), 'llamada-img');
  document.getElementById('nightRoundNum').textContent = state.round;
  showScreen('screen-night-pass');
}

const currentNightPlayer = () => state.nightOrder[state.nightIndex];

function renderNightAction() {
  const name = currentNightPlayer();
  const v = E.nightView(state, name);
  document.getElementById('nightActionLabel').textContent = `Tu rol: ${v.roleName}`;
  document.getElementById('nightRoleBadge').innerHTML = rolBadgeHtml(v.role, 'rol-badge-sm');
  document.getElementById('nightActionTitle').textContent = v.title;
  document.getElementById('nightActionDesc').textContent = v.desc;

  const rf = document.getElementById('nightRolFalso');
  rf.style.display = v.rolFalso ? 'block' : 'none';
  rf.textContent = v.rolFalso;

  const res = document.getElementById('nightResult');
  res.style.display = v.result ? 'block' : 'none';
  res.textContent = v.result;

  const wrap = document.getElementById('nightPlayerPicker');
  const list = document.getElementById('nightPickerList');
  if (v.picker) {
    wrap.style.display = 'block';
    renderPicker(list, v.picker.options, v.picker.selected, v.picker.locked ? null : chosen => {
      if (E.nightAct(state, name, chosen)) return;
      saveState();
      renderNightAction();
      updateNightContinue();
    });
  } else {
    wrap.style.display = 'none';
    list.innerHTML = '';
  }
}

function revealNightAction() {
  nightTimerDone = false;
  document.getElementById('nightContinueBtn').style.display = 'none';
  setNightHint('');
  renderNightAction();
  saveState(); // la vista puede fijar el rol que ve el Secuaz
  showScreen('screen-night-action');
  // Todos esperan lo mismo, así el tiempo no delata a nadie
  startTimer('timerWrap', NIGHT_SECONDS, () => { nightTimerDone = true; updateNightContinue(); });
}

function setNightHint(text) {
  const el = document.getElementById('nightHint');
  if (el) el.textContent = text;
}

function updateNightContinue() {
  if (!nightTimerDone) return;
  const btn = document.getElementById('nightContinueBtn');
  const falta = E.roleOf(state, currentNightPlayer()) === 'asesino' && !state.nightVictim;
  btn.style.display = falta ? 'none' : 'block';
  setNightHint(falta ? t('asesinoSinElegir') : '');
}

function nextNightPlayer() {
  if (state.phase !== 'night') return;
  if (E.nightConfirm(state, currentNightPlayer())) { updateNightContinue(); return; }
  clearTimer();
  document.getElementById('nightContinueBtn').style.display = 'none';
  state.nightIndex++;
  saveState();
  showNightPass();
}

function resolveNight() {
  if (state.phase !== 'night') return;
  const ended = E.resolveNight(state);
  saveState();
  showTransition('AMANECE', () => ended ? renderGameOver() : renderDayAnnounce());
}

// ── DÍA ───────────────────────────────────────────────
function renderDayAnnounce() {
  const deaths = (state.lastNight && state.lastNight.deaths) || [];
  document.getElementById('announceContent').innerHTML = deaths.length ? deathsHtml(deaths) : noDeathsHtml();
  showScreen('screen-day-announce');
}

function startDebate() {
  if (state.phase !== 'day') return;
  E.startDebate(state);
  saveState();
  renderDebate();
}

function renderDebate() {
  document.getElementById('debateRoundNum').textContent = state.round;
  document.getElementById('debateAlivePlayers').innerHTML =
    state.alive.map(p => chipHtml(p, avatarDe(p))).join('');
  startDebateTimer();
  showScreen('screen-debate');
}

// Temporizador de debate: al llegar a cero arranca la votación sola
function startDebateTimer() {
  clearInterval(debateInterval);
  const el = document.getElementById('debateTimer');
  if (!state.debateEndsAt) { el.textContent = ''; return; }
  const tick = () => {
    const left = Math.max(0, Math.ceil((state.debateEndsAt - Date.now()) / 1000));
    el.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (left <= 0) { clearInterval(debateInterval); startVoting(); }
  };
  tick();
  debateInterval = setInterval(tick, 250);
}

// ── VOTACIÓN ──────────────────────────────────────────
function startVoting() {
  if (state.phase !== 'debate') return;
  clearInterval(debateInterval);
  E.beginVoteRound(state, 1, state.alive);
  saveState();
  showVotePass();
}

// Turno actual: votante (quizás el Cobarde bloqueado), voto invocado, o null
function currentVoter() {
  if (state.voteIndex < state.voteOrder.length) {
    const name = state.voteOrder[state.voteIndex];
    return { name, medium: false, blocked: name === state.cobardeBlocked };
  }
  if (state.mediumPlayer && state.voteIndex === state.voteOrder.length) {
    return { name: state.mediumPlayer, medium: true, blocked: false };
  }
  return null;
}

function showVotePass() {
  clearTimer();
  const turn = currentVoter();
  if (!turn) { resolveVote(); return; }
  document.getElementById('votePlayerName').textContent = turn.name.toUpperCase();
  document.getElementById('votePlayerAvatar').innerHTML = avatarHtml(avatarDe(turn.name), 'llamada-img');
  document.getElementById('voteRoundNum').textContent = state.round + (state.voteRound === 2 ? ' — Desempate' : '');
  const instr = document.querySelector('#screen-vote-pass .instruccion');
  if (instr) instr.textContent = turn.medium ? t('votoInvocadoInstr') : 'Votá en privado.\nNo muestres tu pantalla.';
  showScreen('screen-vote-pass');
}

function advanceVoter(indexAtRender) {
  if (state.phase !== 'vote' || state.voteIndex !== indexAtRender) return false; // anti doble toque
  state.voteIndex++;
  saveState();
  showVotePass();
  return true;
}

function revealVote() {
  const turn = currentVoter();
  if (!turn) return;
  const label = document.getElementById('voteActionLabel');
  const desc = document.getElementById('voteActionDesc');
  const list = document.getElementById('votePickerList');
  const skip = document.getElementById('voteSkipBtn');
  const timer = document.getElementById('voteTimerWrap');
  list.innerHTML = '';
  skip.style.display = 'none';
  timer.innerHTML = '';
  const indexAtRender = state.voteIndex;

  if (turn.blocked) {
    label.textContent = t('cobardeNoVota');
    desc.textContent = t('cobardeNoVotaDesc');
    desc.style.display = 'block';
    showScreen('screen-vote-action');
    startTimer('voteTimerWrap', COBARDE_SECONDS, () => {
      timer.innerHTML = '';
      skip.style.display = 'block';
      skip.onclick = () => advanceVoter(indexAtRender);
    });
    return;
  }

  label.textContent = turn.medium ? t('votoInvocadoLabel', { nombre: turn.name }) : t('votarPregunta');
  desc.textContent = state.voteRound === 2 ? t('votarDesempate') : '';
  desc.style.display = state.voteRound === 2 ? 'block' : 'none';
  renderPicker(list, E.voteOptions(state, turn.name), null, target => {
    if (state.voteIndex !== indexAtRender) return;
    if (E.castVote(state, turn.name, target)) return;
    advanceVoter(indexAtRender);
  });
  showScreen('screen-vote-action');
}

function resolveVote() {
  if (state.phase !== 'vote') return;
  E.resolveVote(state);
  saveState();
  renderVoteResult();
}

function renderVoteResult() {
  const lv = state.lastVote || { deaths: [], tied: [] };
  const content = document.getElementById('voteResultContent');
  const btn = document.getElementById('voteResultBtn');
  const bloque = (titulo, texto) => `<div class="muerte"><h2 class="muerte-nombre">${escapeHtml(titulo)}</h2><p class="narrativa">${escapeHtml(texto)}</p></div>`;

  if (state.phase === 'tie') {
    content.innerHTML = bloque(t('empateTitulo'), t('empateDesc', { nombres: lv.tied.join(', ') }));
    btn.textContent = 'Desempate';
  } else if (!lv.deaths.length) {
    content.innerHTML = bloque(t('empateDobleTitulo'), t('empateDobleDesc'));
    btn.textContent = 'Siguiente ronda';
  } else {
    content.innerHTML = deathsHtml(lv.deaths);
    btn.textContent = state.phase === 'gameover' ? 'Ver resultado' : 'Siguiente ronda';
  }
  showScreen('screen-vote-result');
}

function afterVoteResult() {
  if (state.phase === 'gameover') { renderGameOver(); return; }
  if (state.phase === 'tie') {
    E.beginVoteRound(state, 2, state.lastVote.tied);
    saveState();
    showVotePass();
    return;
  }
  if (state.phase !== 'voteResult') return;
  E.nextRound(state);
  saveState();
  showTransition('NOCHE', showNightPass);
}

// ── FIN ───────────────────────────────────────────────
function renderGameOver() {
  const info = E.gameOverInfo(state);
  const title = document.getElementById('gameoverTitle');
  title.textContent = info.title;
  title.style.color = info.win ? '#e8e8e8' : '#8b0000';
  document.getElementById('gameoverDesc').textContent = info.desc;
  document.getElementById('gameoverRoles').innerHTML = villanosHtml(info.villains);
  showScreen('screen-gameover');
}

// ── TIMER ─────────────────────────────────────────────
function startTimer(wrapId, seconds, onComplete) {
  clearTimer();
  let remaining = seconds;
  const wrap = document.getElementById(wrapId);
  wrap.innerHTML = `<div class="timer-bar-bg"><div class="timer-bar" style="width:100%"></div></div><p class="timer-text">${remaining}</p>`;
  const bar = wrap.querySelector('.timer-bar');
  const txt = wrap.querySelector('.timer-text');
  timerInterval = setInterval(() => {
    remaining--;
    bar.style.width = `${(remaining / seconds) * 100}%`;
    txt.textContent = remaining;
    if (remaining <= 0) { clearTimer(); onComplete(); }
  }, 1000);
}

function clearTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

// ── PERSISTENCIA Y REINICIO ───────────────────────────
function saveState() {
  try {
    localStorage.setItem(STORAGE_STATE, JSON.stringify(state));
    localStorage.setItem(STORAGE_PLAYERS, JSON.stringify(playerData));
  } catch (e) { /* modo privado o storage lleno: el juego sigue en memoria */ }
}

function resetGame(fullReset = true) {
  clearTimer();
  clearInterval(debateInterval);
  if (fullReset) {
    const hayDatos = state.phase === 'setup' && playerData.some(p => p.name);
    if (hayDatos && !confirm('¿Volver al menú? Se borran los jugadores cargados.')) return;
    try {
      localStorage.removeItem(STORAGE_STATE);
      localStorage.removeItem(STORAGE_PLAYERS);
    } catch (e) {}
    playerData = [blankPlayer()];
    state = E.emptyState();
    showScreen('screen-mode');
  } else {
    // Misma partida, mismos jugadores, mismo modo y opciones
    const { mode, rolesFalsos, debateSeconds } = state;
    state = E.emptyState();
    Object.assign(state, { mode: mode || 'solo', rolesFalsos, debateSeconds, phase: 'setup' });
    saveState();
    renderPlayers();
    showScreen('screen-setup');
  }
}

function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_STATE) || 'null');
    const pd = JSON.parse(localStorage.getItem(STORAGE_PLAYERS) || 'null');
    if (Array.isArray(pd) && pd.length) playerData = pd.map(p => ({
      name: String((p && p.name) || ''),
      avatar: p && typeof p.avatar === 'string' && isAvatarId(p.avatar) ? p.avatar : null,
    }));
    if (s && typeof s === 'object') {
      // Partidas de versiones anteriores (sin ballots): se descartan, se conservan los jugadores
      const compatible = s.phase === 'setup' || ('ballots' in s && 'nightConfirmed' in s);
      state = compatible ? Object.assign(E.emptyState(), s)
                         : Object.assign(E.emptyState(), { mode: s.mode, rolesFalsos: !!s.rolesFalsos, phase: 'setup' });
    }
  } catch (e) {
    state = E.emptyState();
  }
  if (!playerData.length) playerData = [blankPlayer()];
}

// ── INICIO (retoma la partida donde quedó) ────────────
function initLocal() {
  loadSaved();
  try {
    if (!state.mode) { showScreen('screen-mode'); return; }
    switch (state.phase) {
      case 'setup':      renderPlayers(); showScreen('screen-setup'); break;
      case 'roles':      showNextRoleScreen(); break;
      case 'night':      showNightPass(); break;
      case 'day':        renderDayAnnounce(); break;
      case 'debate':     renderDebate(); break;
      case 'vote':       showVotePass(); break;
      case 'tie':
      case 'voteResult': renderVoteResult(); break;
      case 'gameover':   renderGameOver(); break;
      default:           showScreen('screen-mode');
    }
  } catch (e) {
    // Estado guardado corrupto: arrancar limpio sin perder jugadores
    state = E.emptyState();
    showScreen('screen-mode');
  }
}

// sala.js decide si arrancar en modo sala; si no, se retoma la partida local
document.addEventListener('DOMContentLoaded', () => {
  if (typeof initSala === 'function' && initSala()) return;
  initLocal();
});
