// ── CONFIG ────────────────────────────────────────────
const LIMITES = {
  solo:     { min: 5, max: 6 },
  complice: { min: 7, max: 12 },
};
const NIGHT_SECONDS = 10;      // espera en cada acción nocturna
const COBARDE_SECONDS = 5;     // espera del Cobarde en la votación
const TRANSITION_MS = 1500;
const STORAGE_STATE = 'vm_state';
const STORAGE_PLAYERS = 'vm_playerData';

// Probabilidad de que aparezca cada rol especial en una ronda
const PROB_ROLES = { testigo: 0.6, cobarde: 0.5, sacrificio: 0.5, medium: 0.4, vengador: 0.35 };

// ── ESTADO INICIAL ────────────────────────────────────
// Fases: setup → roles → night → day → debate → vote → (tie → vote) → voteResult → night | gameover
const initialState = {
  mode: null,
  rolesFalsos: false,
  players: [],
  alive: [],
  dead: [],
  assignments: [],
  round: 0,
  phase: 'setup',
  currentRoleIndex: 0,
  fixedVillains: [],
  // roles activos en la ronda
  cobardeActive: null,
  testigoActive: null,
  sacrificioActive: null,
  mediumActive: null,
  vengadorActive: null,
  // noche
  nightOrder: [],
  nightIndex: 0,
  nightVictim: null,
  nightProtected: null,
  secuazSuggestion: null,
  secuazReveal: null,     // { name, role } visto esta noche
  secuazVistos: [],       // jugadores ya mostrados al Secuaz en la partida
  testigoTarget: null,
  mediumInvoca: null,
  cobardeBlocked: null,
  // votación
  voteRound: 1,           // 1 = votación normal, 2 = desempate
  voteCandidates: [],
  voteOrder: [],
  voteIndex: 0,
  votes: {},
  mediumPlayer: null,
  // resultados
  lastNight: null,        // { deaths: [{name, cause, text}] }
  lastVote: null,         // { deaths, tie, tied }
  result: null,           // 'survivors' | 'villains'
};

const freshState = () => JSON.parse(JSON.stringify(initialState));
const blankPlayer = () => ({ name: '' });

let state = freshState();
let playerData = [];
let timerInterval = null;
let nightTimerDone = false;

// ── UTILIDADES ────────────────────────────────────────
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// Fisher–Yates: mezcla uniforme
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const pickRandom = arr => arr[Math.floor(Math.random() * arr.length)];

const isVillainRole = role => role === 'asesino' || role === 'secuaz';
const limites = () => LIMITES[state.mode] || LIMITES.solo;
const assignmentOf = name => state.assignments.find(a => a.name === name);
const asesinoName = () => state.fixedVillains[0];
const secuazName = () => state.fixedVillains[1] || null;
const secuazVivo = () => !!secuazName() && state.alive.includes(secuazName());
const isVillain = name => state.fixedVillains.includes(name);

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

// ── MODO DE JUEGO ─────────────────────────────────────
function selectMode(mode) {
  state = freshState();
  state.mode = mode;
  state.phase = 'setup';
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
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span class="player-num">JUGADOR ${String(i + 1).padStart(2, '0')}</span>
        ${playerData.length > 1 ? '<button class="btn-remove" type="button">✕</button>' : ''}
      </div>
      <div class="player-fields">
        <input class="vm-input" type="text" placeholder="Nombre..." maxlength="20" />
      </div>`;
    const nameIn = row.querySelector('input');
    nameIn.value = player.name || '';
    nameIn.addEventListener('input', () => updatePlayerName(i, nameIn.value));
    const rm = row.querySelector('.btn-remove');
    if (rm) rm.addEventListener('click', () => removePlayer(i));
    list.appendChild(row);
  });

  const toggle = document.getElementById('toggleRolesFalsos');
  if (toggle) toggle.checked = !!state.rolesFalsos;
  updateCounter();
}

function updatePlayerName(index, value) {
  if (!playerData[index]) return;
  playerData[index].name = value;
  updateCounter();
  saveState();
}

const isPlayerComplete = p => !!(p.name && p.name.trim() !== '');

function hasDuplicates() {
  const names = playerData.map(p => (p.name || '').trim().toLowerCase()).filter(Boolean);
  return new Set(names).size !== names.length;
}

function setupIsValid() {
  const { min, max } = limites();
  return playerData.length >= min && playerData.length <= max &&
         playerData.every(isPlayerComplete) && !hasDuplicates();
}

function updateCounter() {
  const { min, max } = limites();
  const countEl = document.getElementById('count');
  const addBtn = document.getElementById('addBtn');
  const startBtn = document.getElementById('startBtn');
  const rangeEl = document.getElementById('playerRangeText');
  const warnEl = document.getElementById('warning');

  if (countEl) countEl.textContent = playerData.filter(isPlayerComplete).length;
  if (addBtn) addBtn.style.display = playerData.length >= max ? 'none' : 'block';
  if (startBtn) startBtn.disabled = !setupIsValid();
  if (rangeEl) rangeEl.textContent = `Mín. ${min} — Máx. ${max}`;

  if (warnEl) {
    let warn = '';
    if (!playerData.every(isPlayerComplete)) warn = 'Completá el nombre de cada jugador.';
    else if (hasDuplicates()) warn = 'Hay nombres repetidos.';
    else if (playerData.length < min) warn = `Necesitás al menos ${min} jugadores.`;
    else if (playerData.length > max) warn = `Este modo admite hasta ${max} jugadores.`;
    warnEl.textContent = warn;
  }
}

function toggleRolesFalsos() {
  state.rolesFalsos = document.getElementById('toggleRolesFalsos').checked;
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

// ── ASIGNACIÓN DE ROLES ───────────────────────────────
// Roles especiales que pueden existir en la ronda actual
function rolesDisponibles(conSecuazVivo) {
  const r = ['testigo', 'cobarde', 'sacrificio'];
  if (state.round > 1) r.push('medium');
  if (state.mode === 'complice' && conSecuazVivo) r.push('vengador');
  return r;
}

function getRolFalso(rolReal, conSecuazVivo) {
  const opciones = ROLES_FALSOS.filter(r =>
    r !== rolReal && (r === 'extra' || rolesDisponibles(conSecuazVivo).includes(r)));
  return pickRandom(opciones);
}

function assignRoles(alivePlayers) {
  // Los villanos se eligen una sola vez y se mantienen toda la partida
  if (!state.fixedVillains || state.fixedVillains.length === 0) {
    const s = shuffle(alivePlayers);
    state.fixedVillains = state.mode === 'solo' ? [s[0]] : [s[0], s[1]];
  }
  const [asesino, secuaz] = state.fixedVillains;
  const hayAsesino = alivePlayers.includes(asesino);
  const haySecuaz = !!secuaz && alivePlayers.includes(secuaz);
  const result = [];

  if (hayAsesino) {
    result.push({ name: asesino, role: 'asesino', rolFalso: getRolFalso('asesino', haySecuaz), complice: haySecuaz ? secuaz : null });
  }
  if (haySecuaz) {
    result.push({ name: secuaz, role: 'secuaz', rolFalso: getRolFalso('secuaz', haySecuaz), complice: hayAsesino ? asesino : null });
  }

  const inocentes = alivePlayers.filter(p => !state.fixedVillains.includes(p));
  let pool = shuffle(rolesDisponibles(haySecuaz).filter(r => Math.random() < PROB_ROLES[r]))
    .slice(0, inocentes.length);
  while (pool.length < inocentes.length) pool.push('extra');
  pool = shuffle(pool);

  inocentes.forEach((name, i) => result.push({ name, role: pool[i] }));
  return shuffle(result);
}

function trackActiveRoles() {
  ['cobarde', 'testigo', 'sacrificio', 'medium', 'vengador'].forEach(r => { state[r + 'Active'] = null; });
  state.assignments.forEach(a => {
    if (state.hasOwnProperty(a.role + 'Active')) state[a.role + 'Active'] = a.name;
  });
}

function goToRoles() {
  if (!setupIsValid()) { updateCounter(); return; }
  const names = playerData.map(p => p.name.trim());
  const { mode, rolesFalsos } = state;
  state = freshState();
  state.mode = mode;
  state.rolesFalsos = rolesFalsos;
  state.players = names;
  state.alive = [...names];
  state.round = 1;
  state.assignments = assignRoles(names);
  state.phase = 'roles';
  state.currentRoleIndex = 0;
  trackActiveRoles();
  saveState();
  showNextRoleScreen();
}

function showNextRoleScreen() {
  const current = state.assignments[state.currentRoleIndex];
  if (!current) { startNight(); return; }
  document.getElementById('rolePlayerName').textContent = current.name.toUpperCase();
  showScreen('screen-roles');
}

function revealRole() {
  const current = state.assignments[state.currentRoleIndex];
  if (!current) return;
  const rol = ROLES[current.role];
  document.getElementById('revealRoleName').textContent = rol.nombre.toUpperCase();
  document.getElementById('revealRoleDesc').textContent = rol.desc;
  const ve = document.getElementById('villainExtra');
  if (rol.villano && current.complice) {
    ve.style.display = 'block';
    document.getElementById('compliceNombre').textContent = current.complice.toUpperCase();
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
  state.phase = 'night';
  state.nightOrder = shuffle(state.alive);
  state.nightIndex = 0;
  state.nightVictim = null;
  state.nightProtected = null;
  state.secuazSuggestion = null;
  state.secuazReveal = null;
  state.testigoTarget = null;
  state.mediumInvoca = null;
  saveState();
  showTransition('NOCHE', showNightPass);
}

function showNightPass() {
  clearTimer();
  if (state.nightIndex >= state.nightOrder.length) { resolveNight(); return; }
  const name = state.nightOrder[state.nightIndex];
  document.getElementById('nightPlayerName').textContent = name.toUpperCase();
  document.getElementById('nightRoundNum').textContent = state.round;
  showScreen('screen-night-pass');
}

function currentNightRole() {
  const name = state.nightOrder[state.nightIndex];
  const a = assignmentOf(name);
  return { name, assignment: a, role: a ? a.role : 'extra' };
}

// El Secuaz ve el rol de un jugador al azar (ni él ni el Asesino), sin repetir jugadores
function getSecuazReveal(secuaz) {
  if (state.secuazReveal) return state.secuazReveal;
  const elegibles = state.assignments.filter(a => a.name !== secuaz && a.role !== 'asesino');
  if (!elegibles.length) return null;
  let pool = elegibles.filter(a => !state.secuazVistos.includes(a.name));
  if (!pool.length) {           // ya vio a todos: se reinicia la lista
    state.secuazVistos = [];
    pool = elegibles;
  }
  const visto = pickRandom(pool);
  state.secuazVistos.push(visto.name);
  state.secuazReveal = { name: visto.name, role: visto.role };
  return state.secuazReveal;
}

function testigoResultado(target) {
  return isVillain(target)
    ? `Viste a ${target} salir de noche.\nEs un villano.`
    : `${target} no salió de su casa.\nNo es un villano.`;
}

function revealNightAction() {
  const { name, assignment, role } = currentNightRole();
  nightTimerDone = false;

  document.getElementById('nightPlayerPicker').style.display = 'none';
  document.getElementById('nightPickerList').innerHTML = '';
  document.getElementById('nightContinueBtn').style.display = 'none';
  setNightResult('');
  setNightHint('');

  let title = '';
  let desc = '';

  if (role === 'asesino') {
    title = 'ELEGÍ TU VÍCTIMA';
    if (assignment.complice) {
      desc = state.secuazSuggestion
        ? `El Secuaz sugiere: ${state.secuazSuggestion}`
        : 'El Secuaz todavía no dejó sugerencia.';
    } else {
      desc = 'Elegí a quién eliminar esta noche.';
    }
    showNightPicker(state.alive.filter(p => p !== name && p !== assignment.complice), state.nightVictim, chosen => {
      state.nightVictim = chosen;
      saveState();
      updateNightContinue();
    });
  } else if (role === 'secuaz') {
    const visto = getSecuazReveal(name);
    const vistoTxt = visto ? `Esta noche descubriste que ${visto.name} es ${ROLES[visto.role].nombre}.` : '';
    if (state.nightVictim) {
      title = 'EL ASESINO YA ACTUÓ';
      desc = `${vistoTxt}\n\nEl Asesino eligió a: ${state.nightVictim}`;
    } else {
      title = 'TU INFORMACIÓN';
      desc = `${vistoTxt}\n\nSi querés, dejale una sugerencia al Asesino:`;
      showNightPicker(state.alive.filter(p => p !== name && p !== assignment.complice), state.secuazSuggestion, chosen => {
        state.secuazSuggestion = chosen;
        saveState();
      });
    }
  } else if (role === 'testigo') {
    title = 'ELEGÍ A QUIÉN ESPIAR';
    desc = 'Vas a descubrir si esa persona es un villano. Solo podés espiar a una.';
    const opciones = state.alive.filter(p => p !== name);
    if (state.testigoTarget) {
      showNightPicker(opciones, state.testigoTarget, null);
      setNightResult(testigoResultado(state.testigoTarget));
    } else {
      showNightPicker(opciones, null, chosen => {
        state.testigoTarget = chosen;
        saveState();
        lockNightPicker();
        setNightResult(testigoResultado(chosen));
      });
    }
  } else if (role === 'cobarde') {
    title = 'HUISTE';
    desc = 'Esta noche estás a salvo: si el Asesino te elige, nadie muere. Pero mañana no podés votar.';
  } else if (role === 'sacrificio') {
    title = 'ELEGÍ A QUIÉN PROTEGER';
    desc = 'Si el Asesino elige a esa persona esta noche, morís vos en su lugar.';
    showNightPicker(state.alive.filter(p => p !== name), state.nightProtected, chosen => {
      state.nightProtected = chosen;
      saveState();
    });
  } else if (role === 'medium') {
    title = 'EL MÉDIUM';
    if (state.dead.length === 0) {
      desc = 'Todavía no hay muertos. Tu poder no tiene efecto esta noche.';
    } else {
      desc = 'Elegí a qué muerto invocar. Mañana, al final de la votación, va a votar.';
      showNightPicker(state.dead, state.mediumInvoca, chosen => {
        state.mediumInvoca = chosen;
        saveState();
      });
    }
  } else if (role === 'vengador') {
    title = 'EL VENGADOR';
    desc = 'Si morís esta ronda, de noche o por votación, te llevás al Secuaz con vos.';
  } else {
    title = 'DESCANSÁS';
    desc = 'Esta noche no tenés acción. Villa Matanza duerme.';
  }

  const rolFalsoEl = document.getElementById('nightRolFalso');
  if (state.rolesFalsos && isVillainRole(role) && assignment.rolFalso) {
    rolFalsoEl.style.display = 'block';
    rolFalsoEl.textContent = `Si te preguntan tu rol, decí: ${ROLES[assignment.rolFalso].nombre}`;
  } else {
    rolFalsoEl.style.display = 'none';
  }

  document.getElementById('nightActionLabel').textContent = `Tu rol: ${ROLES[role].nombre}`;
  document.getElementById('nightActionTitle').textContent = title;
  document.getElementById('nightActionDesc').textContent = desc;
  saveState();
  showScreen('screen-night-action');
  // Todos esperan lo mismo, así el tiempo no delata a nadie
  startTimer('timerWrap', NIGHT_SECONDS, () => { nightTimerDone = true; updateNightContinue(); });
}

function setNightHint(text) {
  const el = document.getElementById('nightHint');
  if (el) el.textContent = text;
}

function setNightResult(text) {
  const el = document.getElementById('nightResult');
  if (!el) return;
  el.textContent = text;
  el.style.display = text ? 'block' : 'none';
}

function updateNightContinue() {
  if (!nightTimerDone) return;
  const { role } = currentNightRole();
  const btn = document.getElementById('nightContinueBtn');
  if (role === 'asesino' && !state.nightVictim) {
    btn.style.display = 'none';
    setNightHint('Tenés que elegir una víctima para continuar.');
  } else {
    btn.style.display = 'block';
    setNightHint('');
  }
}

// onSelect null = lista bloqueada (solo muestra la selección)
function showNightPicker(options, selected, onSelect) {
  const wrap = document.getElementById('nightPlayerPicker');
  const list = document.getElementById('nightPickerList');
  wrap.style.display = 'block';
  list.innerHTML = '';
  options.forEach(name => {
    const btn = document.createElement('button');
    btn.className = 'picker-btn' + (name === selected ? ' selected' : '');
    btn.type = 'button';
    btn.textContent = name;
    btn.disabled = !onSelect;
    if (onSelect) {
      btn.onclick = () => {
        list.querySelectorAll('.picker-btn').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        onSelect(name);
      };
    }
    list.appendChild(btn);
  });
}

function lockNightPicker() {
  document.querySelectorAll('#nightPickerList .picker-btn').forEach(b => { b.disabled = true; b.onclick = null; });
}

function nextNightPlayer() {
  if (state.phase !== 'night') return;
  const { role } = currentNightRole();
  if (role === 'asesino' && !state.nightVictim) { updateNightContinue(); return; }
  clearTimer();
  document.getElementById('nightContinueBtn').style.display = 'none';
  state.nightIndex++;
  saveState();
  showNightPass();
}

// Mata a un jugador y aplica el efecto del Vengador. Devuelve la lista de muertes.
function killPlayer(name, cause) {
  const deaths = [];
  const die = (n, c) => {
    if (!state.alive.includes(n)) return;
    state.alive = state.alive.filter(p => p !== n);
    state.dead.push(n);
    deaths.push({ name: n, cause: c, text: pickRandom(TEXTOS_MUERTE[c]) });
  };
  die(name, cause);
  if (name === state.vengadorActive && secuazVivo()) die(secuazName(), 'vengador');
  return deaths;
}

function resolveNight() {
  if (state.phase !== 'night') return;
  let victim = state.nightVictim;
  let cause = 'asesino';

  // 1. El Cobarde no puede morir: si lo eligieron, nadie muere
  if (victim && victim === state.cobardeActive) victim = null;

  // 2. El Sacrificio muere en lugar de su protegido
  if (victim && state.sacrificioActive && state.nightProtected === victim &&
      state.alive.includes(state.sacrificioActive) && victim !== state.sacrificioActive) {
    victim = state.sacrificioActive;
    cause = 'sacrificio';
  }

  const deaths = victim ? killPlayer(victim, cause) : [];
  state.cobardeBlocked = state.cobardeActive;
  state.lastNight = { deaths };
  state.phase = 'day';
  const ended = evaluateWin();
  saveState();
  showTransition('AMANECE', () => ended ? renderGameOver() : renderDayAnnounce());
}

// ── DÍA ───────────────────────────────────────────────
function deathsHtml(deaths) {
  return deaths.map(d => `
    <div class="death-block" style="margin-bottom:1.5rem">
      <p class="rol-desc" style="margin-bottom:0.5rem">${escapeHtml(d.text)}</p>
      <h2 class="rol-nombre" style="margin-bottom:0.25rem">${escapeHtml(d.name.toUpperCase())}</h2>
      <p class="rol-desc">${escapeHtml(getRolPublico(d.name))}</p>
    </div>`).join('');
}

function renderDayAnnounce() {
  const deaths = (state.lastNight && state.lastNight.deaths) || [];
  const content = document.getElementById('announceContent');
  content.innerHTML = deaths.length
    ? deathsHtml(deaths)
    : `<h2 class="nombre-jugador" style="color:#e8e8e8;font-size:28px;margin-bottom:0.5rem">Nadie murió esta noche</h2><p class="rol-desc">Villa Matanza amaneció en paz.</p>`;
  showScreen('screen-day-announce');
}

function getRolPublico(name) {
  const a = assignmentOf(name);
  return a ? ROLES[a.role].nombre : '';
}

function startDebate() {
  if (state.phase !== 'day' && state.phase !== 'debate') return;
  state.phase = 'debate';
  saveState();
  renderDebate();
}

function renderDebate() {
  document.getElementById('debateRoundNum').textContent = state.round;
  document.getElementById('debateAlivePlayers').innerHTML =
    state.alive.map(p => `<span class="alive-chip">${escapeHtml(p)}</span>`).join('');
  showScreen('screen-debate');
}

// ── VOTACIÓN ──────────────────────────────────────────
function startVoting() {
  if (state.phase !== 'debate') return;
  beginVoteRound(1, [...state.alive]);
}

function beginVoteRound(round, candidates) {
  state.phase = 'vote';
  state.voteRound = round;
  state.voteCandidates = candidates;
  state.votes = {};
  candidates.forEach(p => { state.votes[p] = 0; });
  // El voto invocado solo cuenta si el Médium sigue vivo
  state.mediumPlayer = (state.mediumInvoca && state.mediumActive &&
    state.alive.includes(state.mediumActive) && state.dead.includes(state.mediumInvoca))
    ? state.mediumInvoca : null;
  // El Cobarde recibe el teléfono igual, para no quedar expuesto
  state.voteOrder = shuffle(state.alive);
  state.voteIndex = 0;
  saveState();
  showVotePass();
}

// Turno actual: votante vivo (quizás bloqueado), voto invocado, o null si terminó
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
  document.getElementById('voteRoundNum').textContent =
    state.round + (state.voteRound === 2 ? ' — Desempate' : '');
  const instr = document.querySelector('#screen-vote-pass .instruccion');
  if (instr) instr.textContent = turn.medium
    ? 'El Médium invocó tu voto.\nVotá en nombre de los muertos.'
    : 'Votá en privado.\nNo muestres tu pantalla.';
  showScreen('screen-vote-pass');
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
    label.textContent = 'Esta ronda no podés votar';
    desc.textContent = 'Huiste anoche. Esperá unos segundos y pasá el teléfono.';
    desc.style.display = 'block';
    showScreen('screen-vote-action');
    startTimer('voteTimerWrap', COBARDE_SECONDS, () => {
      timer.innerHTML = '';
      skip.style.display = 'block';
      skip.onclick = () => {
        if (state.phase !== 'vote' || state.voteIndex !== indexAtRender) return;
        state.voteIndex++;
        saveState();
        showVotePass();
      };
    });
    return;
  }

  label.textContent = turn.medium ? `Voto de ${turn.name} (invocado)` : '¿A quién eliminás?';
  if (state.voteRound === 2) {
    desc.textContent = 'Desempate: solo se puede votar entre los empatados.';
    desc.style.display = 'block';
  } else {
    desc.textContent = '';
    desc.style.display = 'none';
  }
  state.voteCandidates.filter(p => p !== turn.name).forEach(name => {
    const btn = document.createElement('button');
    btn.className = 'picker-btn';
    btn.type = 'button';
    btn.textContent = name;
    btn.onclick = () => {
      if (state.phase !== 'vote' || state.voteIndex !== indexAtRender) return; // anti doble toque
      state.votes[name] = (state.votes[name] || 0) + 1;
      state.voteIndex++;
      saveState();
      showVotePass();
    };
    list.appendChild(btn);
  });
  showScreen('screen-vote-action');
}

function resolveVote() {
  if (state.phase !== 'vote') return;
  const max = Math.max(0, ...Object.values(state.votes));
  const top = Object.keys(state.votes).filter(n => state.votes[n] === max && max > 0);

  if (top.length > 1 && state.voteRound === 1) {
    // Primer empate: se vota de nuevo solo entre los empatados
    state.phase = 'tie';
    state.lastVote = { deaths: [], tie: true, tied: top };
    saveState();
    renderVoteResult();
    return;
  }
  if (top.length !== 1) {
    state.lastVote = { deaths: [], tie: true, tied: top };
  } else {
    state.lastVote = { deaths: killPlayer(top[0], 'voto'), tie: false, tied: [] };
  }
  state.phase = 'voteResult';
  evaluateWin();
  saveState();
  renderVoteResult();
}

function renderVoteResult() {
  const lv = state.lastVote || { deaths: [], tied: [] };
  const content = document.getElementById('voteResultContent');
  const btn = document.getElementById('voteResultBtn');
  const empatados = lv.tied.map(escapeHtml).join(', ');

  if (state.phase === 'tie') {
    content.innerHTML = `<h2 class="nombre-jugador" style="color:#e8e8e8;font-size:28px;margin-bottom:0.5rem">Empate</h2><p class="rol-desc">Empataron: ${empatados}.\nSe vota de nuevo, solo entre ellos.</p>`;
    btn.textContent = 'DESEMPATE';
  } else if (!lv.deaths.length) {
    content.innerHTML = `<h2 class="nombre-jugador" style="color:#e8e8e8;font-size:28px;margin-bottom:0.5rem">Empate otra vez</h2><p class="rol-desc">El pueblo no se puso de acuerdo. Nadie fue eliminado.</p>`;
    btn.textContent = 'SIGUIENTE RONDA';
  } else {
    content.innerHTML = deathsHtml(lv.deaths);
    btn.textContent = state.phase === 'gameover' ? 'VER RESULTADO' : 'SIGUIENTE RONDA';
  }
  showScreen('screen-vote-result');
}

function afterVoteResult() {
  if (state.phase === 'gameover') { renderGameOver(); return; }
  if (state.phase === 'tie') { beginVoteRound(2, state.lastVote.tied); return; }
  if (state.phase !== 'voteResult') return;
  state.round++;
  state.assignments = assignRoles(state.alive);
  state.cobardeBlocked = null;
  trackActiveRoles();
  startNight();
}

// ── VICTORIA ──────────────────────────────────────────
// El Secuaz no cuenta para la paridad: los villanos ganan cuando queda
// un solo inocente vivo frente al Asesino.
function evaluateWin() {
  const asesino = asesinoName();
  const inocentesVivos = state.alive.filter(p => !isVillain(p)).length;
  let result = null;
  if (!state.alive.includes(asesino)) result = 'survivors';
  else if (inocentesVivos <= 1) result = 'villains';
  if (result) { state.result = result; state.phase = 'gameover'; }
  return !!result;
}

function renderGameOver() {
  const win = state.result === 'survivors';
  const asesino = asesinoName();
  const secuaz = secuazName();
  const title = document.getElementById('gameoverTitle');
  title.textContent = win ? 'VILLA MATANZA SALVADA' : (secuaz ? 'GANARON LOS VILLANOS' : 'EL ASESINO GANÓ');
  title.style.color = win ? '#e8e8e8' : '#8b0000';
  document.getElementById('gameoverDesc').textContent = win
    ? `El pueblo descubrió a ${asesino}.`
    : 'Ya no queda nadie que pueda detener al Asesino.';
  const filas = [[asesino, 'asesino'], [secuaz, 'secuaz']].filter(([n]) => n);
  document.getElementById('gameoverRoles').innerHTML = filas
    .map(([n, r]) => `<div class="gameover-role-row"><span>${escapeHtml(n)}</span><span class="villain-tag">${ROLES[r].nombre}</span></div>`)
    .join('');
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
  if (fullReset) {
    const hayDatos = state.phase === 'setup' && playerData.some(p => p.name);
    if (hayDatos && !confirm('¿Volver al menú? Se borran los jugadores cargados.')) return;
    try {
      localStorage.removeItem(STORAGE_STATE);
      localStorage.removeItem(STORAGE_PLAYERS);
    } catch (e) {}
    playerData = [blankPlayer()];
    state = freshState();
    showScreen('screen-mode');
  } else {
    // Misma partida, mismos jugadores, mismo modo y opciones
    const { mode, rolesFalsos } = state;
    state = freshState();
    state.mode = mode || 'solo';
    state.rolesFalsos = rolesFalsos;
    state.phase = 'setup';
    saveState();
    renderPlayers();
    showScreen('screen-setup');
  }
}

function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_STATE) || 'null');
    const pd = JSON.parse(localStorage.getItem(STORAGE_PLAYERS) || 'null');
    if (Array.isArray(pd) && pd.length) playerData = pd.map(p => ({ name: String((p && p.name) || '') }));
    if (s && typeof s === 'object') state = Object.assign(freshState(), s);
  } catch (e) {
    state = freshState();
  }
  if (!playerData.length) playerData = [blankPlayer()];
}

// ── INICIO (retoma la partida donde quedó) ────────────
function init() {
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
    // Estado guardado corrupto o de una versión vieja: arrancar limpio sin perder jugadores
    const pd = playerData;
    state = freshState();
    playerData = pd;
    showScreen('screen-mode');
  }
}

document.addEventListener('DOMContentLoaded', init);
