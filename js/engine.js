// ═══════════════════════════════════════════════════════
//  MOTOR DE REGLAS
//  Lógica pura del juego, sin pantallas. La usan:
//   - el modo "un solo teléfono" (js/game.js)
//   - el servidor de salas en Cloudflare (server/src/index.js)
//  Depende de ROLES, ROLES_FALSOS (roles.js) y TEXTOS_MUERTE, t (textos.js).
// ═══════════════════════════════════════════════════════

const VMEngine = (() => {
  const LIMITES = {
    solo:     { min: 5, max: 6 },
    complice: { min: 7, max: 12 },
  };
  // Probabilidad de que aparezca cada rol especial en una ronda
  const PROB_ROLES = { testigo: 0.6, cobarde: 0.5, sacrificio: 0.5, medium: 0.4, vengador: 0.35 };
  const DEBATE_OPCIONES = [0, 30, 60, 90]; // 0 = sin límite

  // ── utilidades ──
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
  const asesinoName = s => s.fixedVillains[0];
  const secuazName = s => s.fixedVillains[1] || null;
  const isVillain = (s, name) => s.fixedVillains.includes(name);
  const secuazVivo = s => !!secuazName(s) && s.alive.includes(secuazName(s));
  const assignmentOf = (s, name) => s.assignments.find(a => a.name === name);
  const roleOf = (s, name) => (assignmentOf(s, name) || {}).role || 'extra';
  const rolPublico = (s, name) => { const a = assignmentOf(s, name); return a ? ROLES[a.role].nombre : ''; };
  const avatarOf = (s, name) => (s.avatars && s.avatars[name]) || null;

  function validateNames(mode, names) {
    const lim = LIMITES[mode];
    if (!lim) return 'Modo inválido.';
    if (names.some(n => !n || !n.trim())) return 'Completá el nombre de cada jugador.';
    const low = names.map(n => n.trim().toLowerCase());
    if (new Set(low).size !== low.length) return 'Hay nombres repetidos.';
    if (names.length < lim.min) return `Necesitás al menos ${lim.min} jugadores.`;
    if (names.length > lim.max) return `Este modo admite hasta ${lim.max} jugadores.`;
    return null;
  }

  // ── estado ──
  function emptyState() {
    return {
      mode: null, rolesFalsos: false, debateSeconds: 0,
      players: [], alive: [], dead: [], assignments: [],
      round: 0, phase: 'setup', currentRoleIndex: 0, fixedVillains: [],
      cobardeActive: null, testigoActive: null, sacrificioActive: null, mediumActive: null, vengadorActive: null,
      nightOrder: [], nightIndex: 0, nightConfirmed: [],
      nightVictim: null, nightProtected: null, secuazSuggestion: null,
      secuazReveal: null, secuazVistos: [], testigoTarget: null, mediumInvoca: null, cobardeBlocked: null,
      debateEndsAt: null,
      voteRound: 1, voteCandidates: [], voteOrder: [], voteIndex: 0, ballots: {}, mediumPlayer: null,
      lastNight: null, lastVote: null, result: null,
      avatars: {},
    };
  }

  function newGame({ mode, rolesFalsos, debateSeconds, names, avatars }) {
    const s = emptyState();
    s.mode = mode;
    s.rolesFalsos = !!rolesFalsos;
    s.debateSeconds = DEBATE_OPCIONES.includes(debateSeconds) ? debateSeconds : 0;
    s.players = names.map(n => n.trim());
    s.alive = [...s.players];
    s.avatars = {};
    s.players.forEach((n, i) => {
      const a = avatars && avatars[i];
      if (a && typeof isAvatarId === 'function' && isAvatarId(a)) s.avatars[n] = a;
    });
    s.round = 1;
    s.assignments = assignRoles(s, s.alive);
    trackActiveRoles(s);
    s.phase = 'roles';
    return s;
  }

  // ── roles ──
  function rolesDisponibles(s, conSecuazVivo) {
    const r = ['testigo', 'cobarde', 'sacrificio'];
    if (s.round > 1) r.push('medium');
    if (s.mode === 'complice' && conSecuazVivo) r.push('vengador');
    return r;
  }

  function getRolFalso(s, rolReal, conSecuazVivo) {
    const disp = rolesDisponibles(s, conSecuazVivo);
    return pickRandom(ROLES_FALSOS.filter(r => r !== rolReal && (r === 'extra' || disp.includes(r))));
  }

  function assignRoles(s, alivePlayers) {
    if (!s.fixedVillains.length) {
      const sh = shuffle(alivePlayers);
      s.fixedVillains = s.mode === 'solo' ? [sh[0]] : [sh[0], sh[1]];
    }
    const [asesino, secuaz] = s.fixedVillains;
    const hayAsesino = alivePlayers.includes(asesino);
    const haySecuaz = !!secuaz && alivePlayers.includes(secuaz);
    const result = [];
    if (hayAsesino) result.push({ name: asesino, role: 'asesino', rolFalso: getRolFalso(s, 'asesino', haySecuaz), complice: haySecuaz ? secuaz : null });
    if (haySecuaz) result.push({ name: secuaz, role: 'secuaz', rolFalso: getRolFalso(s, 'secuaz', haySecuaz), complice: hayAsesino ? asesino : null });

    const inocentes = alivePlayers.filter(p => !s.fixedVillains.includes(p));
    let pool = shuffle(rolesDisponibles(s, haySecuaz).filter(r => Math.random() < PROB_ROLES[r])).slice(0, inocentes.length);
    while (pool.length < inocentes.length) pool.push('extra');
    pool = shuffle(pool);
    inocentes.forEach((name, i) => result.push({ name, role: pool[i] }));
    return shuffle(result);
  }

  function trackActiveRoles(s) {
    ['cobarde', 'testigo', 'sacrificio', 'medium', 'vengador'].forEach(r => { s[r + 'Active'] = null; });
    s.assignments.forEach(a => { if ((a.role + 'Active') in s) s[a.role + 'Active'] = a.name; });
  }

  // Lo que ve un jugador al recibir su rol
  function roleCard(s, name) {
    const a = assignmentOf(s, name);
    if (!a) return null;
    const rol = ROLES[a.role];
    return { role: a.role, nombre: rol.nombre, desc: rol.desc, complice: rol.villano ? a.complice : null, compliceAvatar: rol.villano && a.complice ? avatarOf(s, a.complice) : null, avatar: avatarOf(s, name), name };
  }

  // ── noche ──
  function startNight(s) {
    s.phase = 'night';
    s.nightOrder = shuffle(s.alive);
    s.nightIndex = 0;
    s.nightConfirmed = [];
    s.nightVictim = null;
    s.nightProtected = null;
    s.secuazSuggestion = null;
    s.secuazReveal = null;
    s.testigoTarget = null;
    s.mediumInvoca = null;
    s.lastVote = null;
  }

  const asesinoConfirmo = s => s.nightConfirmed.includes(asesinoName(s));

  // El Secuaz ve el rol de un jugador al azar (ni él ni el Asesino), sin repetir hasta ver a todos
  function getSecuazReveal(s, secuaz) {
    if (s.secuazReveal) return s.secuazReveal;
    const elegibles = s.assignments.filter(a => a.name !== secuaz && a.role !== 'asesino');
    if (!elegibles.length) return null;
    let pool = elegibles.filter(a => !s.secuazVistos.includes(a.name));
    if (!pool.length) { s.secuazVistos = []; pool = elegibles; }
    const visto = pickRandom(pool);
    s.secuazVistos.push(visto.name);
    s.secuazReveal = { name: visto.name, role: visto.role };
    return s.secuazReveal;
  }

  function nightOptions(s, name) {
    const a = assignmentOf(s, name);
    const role = a ? a.role : 'extra';
    if (role === 'asesino') return s.alive.filter(p => p !== name && p !== a.complice);
    if (role === 'secuaz') return asesinoConfirmo(s) ? [] : s.alive.filter(p => p !== name && p !== a.complice);
    if (role === 'testigo' || role === 'sacrificio') return s.alive.filter(p => p !== name);
    if (role === 'medium') return [...s.dead];
    return [];
  }

  // Todo lo que ve un jugador en su acción nocturna (puede fijar el rol que ve el Secuaz)
  function nightView(s, name) {
    const a = assignmentOf(s, name);
    const role = a ? a.role : 'extra';
    const v = { role, roleName: ROLES[role].nombre, title: '', desc: '', picker: null, result: '', rolFalso: '', mustPick: false };
    const options = nightOptions(s, name);

    if (role === 'asesino') {
      v.title = t('asesinoTitulo');
      v.desc = a.complice
        ? (s.secuazSuggestion ? t('asesinoSugerencia', { nombre: s.secuazSuggestion }) : t('asesinoSinSugerencia'))
        : t('asesinoDesc');
      v.picker = { options, selected: s.nightVictim, locked: false };
      v.mustPick = true;
    } else if (role === 'secuaz') {
      const visto = getSecuazReveal(s, name);
      const vistoTxt = visto ? t('secuazVio', { nombre: visto.name, rol: ROLES[visto.role].nombre }) : '';
      if (asesinoConfirmo(s)) {
        v.title = t('secuazTituloYaActuo');
        v.desc = `${vistoTxt}\n\n${t('secuazEligio', { nombre: s.nightVictim })}`;
      } else {
        v.title = t('secuazTitulo');
        v.desc = vistoTxt + (s.nightVictim ? `\n\n${t('secuazPensando', { nombre: s.nightVictim })}` : '') + `\n\n${t('secuazSugerir')}`;
        v.picker = { options, selected: s.secuazSuggestion, locked: false };
      }
    } else if (role === 'testigo') {
      v.title = t('testigoTitulo');
      v.desc = t('testigoDesc');
      v.picker = { options, selected: s.testigoTarget, locked: !!s.testigoTarget };
      if (s.testigoTarget) v.result = testigoResultado(s, s.testigoTarget);
    } else if (role === 'cobarde') {
      v.title = t('cobardeTitulo');
      v.desc = t('cobardeDesc');
    } else if (role === 'sacrificio') {
      v.title = t('sacrificioTitulo');
      v.desc = t('sacrificioDesc');
      v.picker = { options, selected: s.nightProtected, locked: false };
    } else if (role === 'medium') {
      v.title = t('mediumTitulo');
      if (s.dead.length) {
        v.desc = t('mediumDesc');
        v.picker = { options, selected: s.mediumInvoca, locked: false };
      } else {
        v.desc = t('mediumSinMuertos');
      }
    } else if (role === 'vengador') {
      v.title = t('vengadorTitulo');
      v.desc = t('vengadorDesc');
    } else {
      v.title = t('extraTitulo');
      v.desc = t('extraDesc');
    }
    if (s.rolesFalsos && isVillainRole(role) && a.rolFalso) v.rolFalso = t('rolFalso', { rol: ROLES[a.rolFalso].nombre });
    return v;
  }

  function testigoResultado(s, target) {
    return isVillain(s, target) ? t('testigoVillano', { nombre: target }) : t('testigoInocente', { nombre: target });
  }

  // Aplica la elección nocturna de un jugador. Devuelve un error o null.
  function nightAct(s, name, target) {
    if (s.phase !== 'night') return 'No es de noche.';
    if (!s.alive.includes(name)) return 'Estás muerto.';
    if (s.nightConfirmed.includes(name)) return 'Ya terminaste tu turno.';
    const role = roleOf(s, name);
    if (!nightOptions(s, name).includes(target)) return 'Opción inválida.';
    if (role === 'asesino') s.nightVictim = target;
    else if (role === 'secuaz') s.secuazSuggestion = target;
    else if (role === 'testigo') { if (s.testigoTarget) return 'Ya espiaste esta noche.'; s.testigoTarget = target; }
    else if (role === 'sacrificio') s.nightProtected = target;
    else if (role === 'medium') s.mediumInvoca = target;
    else return 'Tu rol no tiene acción.';
    return null;
  }

  function nightConfirm(s, name) {
    if (s.phase !== 'night') return 'No es de noche.';
    if (!s.alive.includes(name)) return 'Estás muerto.';
    if (s.nightConfirmed.includes(name)) return null;
    if (roleOf(s, name) === 'asesino' && !s.nightVictim) return t('asesinoSinElegir');
    s.nightConfirmed.push(name);
    return null;
  }

  const nightDone = s => s.alive.every(p => s.nightConfirmed.includes(p));

  // Mata a un jugador y aplica el Vengador. Devuelve las muertes.
  function killPlayer(s, name, cause) {
    const deaths = [];
    const die = (n, c) => {
      if (!s.alive.includes(n)) return;
      s.alive = s.alive.filter(p => p !== n);
      s.dead.push(n);
      deaths.push({ name: n, cause: c, text: pickRandom(TEXTOS_MUERTE[c]), rol: rolPublico(s, n), role: roleOf(s, n), avatar: avatarOf(s, n) });
    };
    die(name, cause);
    if (name === s.vengadorActive && secuazVivo(s)) die(secuazName(s), 'vengador');
    return deaths;
  }

  function resolveNight(s) {
    let victim = s.nightVictim;
    let cause = 'asesino';
    if (victim && victim === s.cobardeActive) victim = null;                      // el Cobarde no muere
    if (victim && s.sacrificioActive && s.nightProtected === victim &&
        s.alive.includes(s.sacrificioActive) && victim !== s.sacrificioActive) {  // el Sacrificio muere en su lugar
      victim = s.sacrificioActive;
      cause = 'sacrificio';
    }
    const deaths = victim ? killPlayer(s, victim, cause) : [];
    s.cobardeBlocked = s.cobardeActive;
    s.lastNight = { deaths };
    s.phase = 'day';
    return evaluateWin(s);
  }

  // ── día ──
  function startDebate(s, now = Date.now()) {
    s.phase = 'debate';
    s.debateEndsAt = s.debateSeconds ? now + s.debateSeconds * 1000 : null;
  }

  // ── votación ──
  function beginVoteRound(s, round, candidates) {
    s.phase = 'vote';
    s.voteRound = round;
    s.voteCandidates = [...candidates];
    s.ballots = {};
    // El voto invocado solo cuenta si el Médium sigue vivo
    s.mediumPlayer = (s.mediumInvoca && s.mediumActive && s.alive.includes(s.mediumActive) && s.dead.includes(s.mediumInvoca))
      ? s.mediumInvoca : null;
    s.voteOrder = shuffle(s.alive);   // orden de paso del teléfono (incluye al Cobarde)
    s.voteIndex = 0;
  }

  const requiredVoters = s => [
    ...s.alive.filter(p => p !== s.cobardeBlocked),
    ...(s.mediumPlayer ? [s.mediumPlayer] : []),
  ];
  const voteOptions = (s, voter) => s.voteCandidates.filter(p => p !== voter);

  function castVote(s, voter, target) {
    if (s.phase !== 'vote') return 'No es momento de votar.';
    if (!requiredVoters(s).includes(voter)) return 'No podés votar.';
    if (voter in s.ballots) return 'Ya votaste.';
    if (!voteOptions(s, voter).includes(target)) return 'Opción inválida.';
    s.ballots[voter] = target;
    return null;
  }

  const votingDone = s => requiredVoters(s).every(v => v in s.ballots);

  function tally(s) {
    const counts = {};
    s.voteCandidates.forEach(c => { counts[c] = 0; });
    Object.values(s.ballots).forEach(v => { counts[v] = (counts[v] || 0) + 1; });
    return counts;
  }

  function resolveVote(s) {
    const counts = tally(s);
    const max = Math.max(0, ...Object.values(counts));
    const top = Object.keys(counts).filter(n => counts[n] === max && max > 0);
    if (top.length > 1 && s.voteRound === 1) {
      s.phase = 'tie';
      s.lastVote = { deaths: [], tie: true, tied: top };
      return false;
    }
    s.lastVote = top.length === 1
      ? { deaths: killPlayer(s, top[0], 'voto'), tie: false, tied: [] }
      : { deaths: [], tie: true, tied: top };
    s.phase = 'voteResult';
    return evaluateWin(s);
  }

  function nextRound(s) {
    s.round++;
    s.assignments = assignRoles(s, s.alive);
    s.cobardeBlocked = null;
    trackActiveRoles(s);
    startNight(s);
  }

  // ── victoria ──
  // El Secuaz no cuenta para la paridad: los villanos ganan cuando queda un solo inocente.
  function evaluateWin(s) {
    let result = null;
    if (!s.alive.includes(asesinoName(s))) result = 'survivors';
    else if (s.alive.filter(p => !isVillain(s, p)).length <= 1) result = 'villains';
    if (result) { s.result = result; s.phase = 'gameover'; }
    return !!result;
  }

  function gameOverInfo(s) {
    const win = s.result === 'survivors';
    const asesino = asesinoName(s);
    const secuaz = secuazName(s);
    return {
      win,
      title: win ? t('ganaPuebloTitulo') : t(secuaz ? 'ganaVillanosTitulo' : 'ganaAsesinoTitulo'),
      desc: win ? t('ganaPuebloDesc', { nombre: asesino }) : t('ganaVillanosDesc'),
      villains: [[asesino, 'asesino'], [secuaz, 'secuaz']].filter(([n]) => n).map(([n, r]) => ({ name: n, rol: ROLES[r].nombre, role: r, avatar: avatarOf(s, n) })),
    };
  }

  return {
    LIMITES, PROB_ROLES, DEBATE_OPCIONES,
    shuffle, isVillain, asesinoName, secuazName, assignmentOf, roleOf, rolPublico, avatarOf, validateNames,
    emptyState, newGame, roleCard,
    startNight, nightOptions, nightView, nightAct, nightConfirm, nightDone, resolveNight,
    startDebate, beginVoteRound, requiredVoters, voteOptions, castVote, votingDone, tally, resolveVote,
    nextRound, evaluateWin, gameOverInfo,
  };
})();

globalThis.VMEngine = VMEngine;
