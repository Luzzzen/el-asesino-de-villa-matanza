// Simulador headless: juega partidas completas tocando el DOM real del juego
// y verifica que las reglas se cumplan en cada paso.
// Uso: node test/sim.js <carpeta-del-juego> <partidas> [probRecarga]
// Requiere: npm i jsdom
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const dir = path.resolve(process.argv[2] || '.');
const GAMES = parseInt(process.argv[3] || '100', 10);
const RELOAD_P = parseFloat(process.argv[4] || '0.04');

const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
  .replace(/<script[^>]*src=[^>]*><\/script>/g, '')
  .replace(/<link[^>]*>/g, '');
const scripts = ['js/avatares.js', 'js/roles.js', 'js/textos.js', 'js/engine.js', 'js/ui.js', 'js/game.js']
  .map(f => fs.readFileSync(path.join(dir, f), 'utf8'));

// Reloj falso: los timers avanzan solo cuando el simulador lo pide
const TIMERS = `
(function(){
  let now = 0, id = 0; const q = new Map();
  const base = window.__clockBase || Date.now(); Date.now = () => base + now;
  window.setTimeout = (fn, ms=0) => { const i=++id; q.set(i,{fn,at:now+ms,every:0}); return i; };
  window.setInterval = (fn, ms) => { const i=++id; q.set(i,{fn,at:now+ms,every:ms}); return i; };
  window.clearTimeout = window.clearInterval = i => q.delete(i);
  window.__advance = ms => {
    const end = now + ms;
    for (;;) {
      let best=null, bi=null;
      for (const [i,t] of q) if (t.at<=end && (!best || t.at<best.at)) { best=t; bi=i; }
      if (!best) break;
      now = best.at;
      if (best.every) best.at += best.every; else q.delete(bi);
      best.fn();
    }
    now = end;
  };
  window.confirm = () => true;
  window.scrollTo = () => {};
})();`;

const rnd = n => Math.floor(Math.random() * n);
const pick = a => a[rnd(a.length)];
const NAMES = ['Ana', 'Bruno', 'Caro', 'Dani', 'Eze', 'Flor', 'Gonza', 'Hernán', 'Iña', 'Juli', 'Kevin', 'Lu',
  "O'Neil", 'Ñandú', 'Zoe', 'Xavi', 'Pía', '<img src=x onerror="window.__xss=1">', '"><b>x</b>', 'Yami'];

let storage = {};
let errors = [];
let dom, win, doc;

function boot() {
  if (win) { try { win.close(); } catch (e) {} }
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail ? e.detail.stack || e.detail : e.message)));
  dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', virtualConsole: vc });
  win = dom.window; doc = win.document;
  for (const [k, v] of Object.entries(storage)) win.localStorage.setItem(k, v);
  win.__clockBase = clockBase;
  win.eval(TIMERS);
  win.addEventListener('error', e => errors.push('error: ' + (e.error && e.error.stack || e.message)));
  for (const code of scripts) { const sc = doc.createElement('script'); sc.textContent = code; doc.body.appendChild(sc); }
  doc.dispatchEvent(new win.Event('DOMContentLoaded'));
  win.__advance(400);
}
let clockBase = 0;
function syncStorage() {
  clockBase = win.Date.now();
  storage = {};
  for (let i = 0; i < win.localStorage.length; i++) {
    const k = win.localStorage.key(i); storage[k] = win.localStorage.getItem(k);
  }
}
const S = () => JSON.parse(JSON.stringify(win.eval('state')));
const PD = () => JSON.parse(JSON.stringify(win.eval('playerData')));
const activeScreen = () => [...doc.querySelectorAll('.screen')].filter(s => s.style.display === 'block').map(s => s.id);
const shown = el => el && el.style.display !== 'none';
function click(el) { el.click(); win.__advance(400); }
function setVal(el, v, ev) { el.value = v; el.dispatchEvent(new win.Event(ev, { bubbles: true })); }
const sorted = a => JSON.stringify([...a].sort());

class Fail extends Error {}
const must = (cond, msg) => { if (!cond) throw new Fail(msg); };

// ── invariantes sobre el estado ──
function checkInvariants(s) {
  if (!s.mode || s.phase === 'setup') return;
  Object.entries(s.avatars || {}).forEach(([n, a]) => must(s.players.includes(n) && typeof a === 'string', 'avatar inválido'));
  const players = s.players;
  must(new Set([...s.alive, ...s.dead]).size === players.length && s.alive.length + s.dead.length === players.length,
    'alive/dead no particionan a los jugadores');
  const [asesino, secuaz] = s.fixedVillains;
  must(players.includes(asesino), 'asesino inválido');
  must(s.mode === 'solo' ? !secuaz : players.includes(secuaz) && secuaz !== asesino, 'secuaz inválido');
  const inocentes = s.alive.filter(p => p !== asesino && p !== secuaz).length;
  if (s.phase !== 'gameover') {
    must(s.alive.includes(asesino), 'partida sigue con el asesino muerto');
    must(inocentes >= 2, `partida sigue con ${inocentes} inocentes`);
  } else {
    const exp = !s.alive.includes(asesino) ? 'survivors' : 'villains';
    must(s.result === exp, `resultado ${s.result} esperado ${exp}`);
  }
  const roles = s.assignments.map(a => a.role);
  const secuazVivoInicio = s.assignments.some(a => a.role === 'secuaz');
  must(roles.filter(r => r === 'asesino').length === 1, 'no hay exactamente un asesino asignado');
  ['testigo', 'cobarde', 'sacrificio', 'medium', 'vengador', 'secuaz'].forEach(r =>
    must(roles.filter(x => x === r).length <= 1, 'rol duplicado ' + r));
  if (s.round <= 1) must(!roles.includes('medium'), 'médium en ronda 1');
  if (roles.includes('vengador')) must(s.mode === 'complice' && secuazVivoInicio, 'vengador sin secuaz');
  s.assignments.forEach(a => {
    if (a.role === 'asesino') must(a.name === asesino, 'asesino cambió');
    if (a.role === 'secuaz') must(a.name === secuaz, 'secuaz cambió');
    if (a.rolFalso) {
      must(a.rolFalso !== a.role && !['asesino', 'secuaz'].includes(a.rolFalso), 'rol falso inválido');
      if (s.round <= 1) must(a.rolFalso !== 'medium', 'rol falso Médium en ronda 1');
      if (a.rolFalso === 'vengador') must(s.mode === 'complice' && secuazVivoInicio, 'rol falso Vengador sin secuaz');
    }
  });
  if (['roles', 'night'].includes(s.phase)) {
    must(sorted(s.assignments.map(a => a.name)) === sorted(s.alive), 'asignaciones != vivos');
  }
  if (s.phase === 'night') must(sorted(s.nightOrder) === sorted(s.alive), 'orden nocturno != vivos');
  if (s.phase === 'vote') {
    must(sorted(s.voteOrder) === sorted(s.alive), 'el teléfono no pasa por todos los vivos en la votación');
    s.voteCandidates.forEach(c => must(s.alive.includes(c), 'candidato muerto'));
  }
}

// Muertes esperadas a partir de una víctima (incluye Vengador)
function expectedDeaths(p, victim) {
  if (!victim) return [];
  const d = [victim];
  const sec = p.fixedVillains[1];
  if (victim === p.vengadorActive && sec && p.alive.includes(sec)) d.push(sec);
  return d;
}

const stats = { games: 0, ok: 0, survivors: 0, villains: 0, reloads: 0, rounds: 0, fails: {},
  cobardeSalva: 0, sacrificios: 0, vengador: 0, mediumVotos: 0, desempates: 0, empateDoble: 0,
  testigoVillano: 0, testigoInocente: 0, secuazReinicios: 0, cobardeTurnos: 0, revanchas: 0 };

function playGame(rematch) {
  errors = [];
  const mode = rematch ? rematch.mode : pick(['solo', 'complice']);
  const lim = mode === 'solo' ? [5, 6] : [7, 12];
  const n = lim[0] + rnd(lim[1] - lim[0] + 1);
  let steps = 0, nightSnap = null, voteSnap = null, secuazVistos = [], secuazUltimaRonda = 0;

  if (!rematch) {
    storage = {};
    win = null;
    clockBase = 0;
    boot();
    must(activeScreen()[0] === 'screen-mode', 'no arranca en el menú');
    click([...doc.querySelectorAll('.mode-btn')][mode === 'solo' ? 0 : 1]);
    must(activeScreen()[0] === 'screen-setup', 'no pasa al setup');
    if (Math.random() < 0.5) { const t = doc.getElementById('toggleRolesFalsos'); t.checked = true; t.dispatchEvent(new win.Event('change')); }
    setVal(doc.getElementById('debateSelect'), pick(['0', '30', '60', '90']), 'change');
    const names = [...NAMES].sort(() => Math.random() - 0.5).slice(0, n);
    while (doc.querySelectorAll('.player-row').length < n) click(doc.getElementById('addBtn'));
    must(doc.querySelectorAll('.player-row').length === n, 'no se pudieron agregar jugadores');
    names.forEach((nm, i) => setVal(doc.querySelectorAll('.player-row')[i].querySelector('input'), nm, 'input'));
    // elegir caras al azar desde el modal (deben quedar sin repetir)
    for (let i = 0; i < n; i++) {
      if (Math.random() < 0.7) {
        click(doc.querySelectorAll('.player-row')[i].querySelector('.avatar-pick'));
        must(doc.getElementById('avatarModal').style.display === 'flex', 'no abre el selector de cara');
        const libres = [...doc.querySelectorAll('#avatarGrid .avatar-opcion')].filter(b => !b.disabled);
        if (libres.length) click(pick(libres)); else click(doc.querySelector('#avatarModal .btn-instrucciones'));
      }
    }
    const usados = PD().map(p => p.avatar).filter(Boolean);
    must(new Set(usados).size === usados.length, 'dos jugadores con la misma cara');
    must(!doc.getElementById('startBtn').disabled, 'COMENZAR deshabilitado con datos válidos: ' + doc.getElementById('warning').textContent);
  } else {
    must(activeScreen()[0] === 'screen-setup', 'nueva partida no vuelve al setup');
    must(S().mode === rematch.mode, 'nueva partida cambió el modo');
    must(!doc.getElementById('startBtn').disabled, 'nueva partida: COMENZAR deshabilitado');
  }
  click(doc.getElementById('startBtn'));

  for (;;) {
    if (++steps > 4000) throw new Fail('partida trabada (sin fin)');
    if (errors.length) throw new Fail(errors[0]);
    const s = S();
    checkInvariants(s);

    // recarga aleatoria de la página
    if (Math.random() < RELOAD_P && s.phase !== 'gameover') {
      syncStorage();
      boot();
      stats.reloads++;
      if (errors.length) throw new Fail('al recargar: ' + errors[0]);
      const scr = activeScreen()[0];
      must(scr && scr !== 'screen-mode', `recarga en fase "${s.phase}" manda al menú`);
      const after = S();
      must(after.phase === s.phase, `recarga cambió la fase ${s.phase} → ${after.phase}`);
      must(JSON.stringify(after.alive) === JSON.stringify(s.alive), 'recarga cambió los vivos');
      if (scr === 'screen-day-announce') must(doc.getElementById('announceContent').textContent.trim(), 'recarga: anuncio vacío');
      if (scr === 'screen-vote-result') must(doc.getElementById('voteResultContent').textContent.trim(), 'recarga: resultado vacío');
      continue;
    }

    const scr = activeScreen();
    must(scr.length === 1, 'pantallas activas: ' + scr.join(','));
    const id = scr[0];
    const btn = sel => doc.querySelector(`#${id} ${sel}`);

    switch (id) {
      case 'screen-transition': win.__advance(1600); break;

      case 'screen-roles':
        must(doc.getElementById('rolePlayerName').textContent === s.assignments[s.currentRoleIndex].name.toUpperCase(), 'rol para otro jugador');
        click(btn('.btn-primary')); break;

      case 'screen-reveal': {
        const a = s.assignments[s.currentRoleIndex];
        const ve = doc.getElementById('villainExtra');
        if (a.role === 'asesino' && a.complice) must(ve.style.display === 'block', 'asesino no ve a su cómplice');
        if (!['asesino', 'secuaz'].includes(a.role)) must(ve.style.display === 'none', 'inocente ve cómplice');
        click(btn('.btn-primary')); break;
      }

      case 'screen-night-pass': click(btn('.btn-primary')); break;

      case 'screen-night-action': {
        const me = s.nightOrder[s.nightIndex];
        const a = s.assignments.find(x => x.name === me);
        const picker = doc.getElementById('nightPlayerPicker');
        const opts = () => [...doc.querySelectorAll('#nightPickerList .picker-btn')];
        const names = opts().map(o => o.textContent);
        const desc = doc.getElementById('nightActionDesc').textContent;

        if (a.role === 'asesino') {
          must(!names.includes(me), 'asesino puede elegirse a sí mismo');
          if (a.complice) must(!names.includes(a.complice), 'asesino puede matar a su secuaz');
          must(names.length > 0, 'asesino sin opciones');
        }
        if (a.role === 'secuaz') {
          const r = S().secuazReveal;
          if (r) {
            must(r.name !== me && r.name !== s.fixedVillains[0], 'secuaz ve a un villano');
            must(r.role === s.assignments.find(x => x.name === r.name).role, 'secuaz ve un rol equivocado');
            must(desc.includes(r.name), 'secuaz no ve el texto del rol');
            const elegibles = s.assignments.filter(x => x.name !== me && x.role !== 'asesino').map(x => x.name);
            if (secuazUltimaRonda !== s.round) {
              secuazUltimaRonda = s.round;
              if (secuazVistos.includes(r.name)) {
                must(elegibles.every(e => secuazVistos.includes(e)), `secuaz repite a ${r.name} sin haber visto a todos`);
                secuazVistos = []; stats.secuazReinicios++;
              }
              secuazVistos.push(r.name);
            }
            // cada noche ve a uno solo
            const otros = s.assignments.filter(x => x.name !== me && x.name !== r.name && x.role !== 'asesino');
            otros.forEach(x => must(!desc.includes(`${x.name} es `), 'secuaz ve más de un rol'));
          }
        }
        if (a.role === 'medium') must(sorted(names) === sorted(s.dead), 'médium no ve exactamente a los muertos');
        if (a.role === 'testigo') {
          must(!names.includes(me), 'testigo puede espiarse a sí mismo');
          must(sorted(names) === sorted(s.alive.filter(x => x !== me)), 'testigo: opciones incorrectas');
        }

        const lazy = a.role === 'asesino' && Math.random() < 0.1; // asesino que intenta no elegir
        if (shown(picker) && opts().length && !lazy && Math.random() < 0.9) {
          const o = pick(opts().filter(b => !b.disabled).length ? opts() : []);
          if (o && !o.disabled) click(o);
        }
        if (a.role === 'testigo') {
          const t = S().testigoTarget;
          const res = doc.getElementById('nightResult');
          if (t) {
            const villano = S().fixedVillains.includes(t);
            must(shown(res) && res.textContent.includes(villano ? 'Es un villano' : 'No es un villano'), 'testigo: resultado incorrecto');
            must(opts().every(b => b.disabled), 'testigo puede cambiar de objetivo');
            villano ? stats.testigoVillano++ : stats.testigoInocente++;
          }
        }
        win.__advance(10500);
        let cont = doc.getElementById('nightContinueBtn');
        if (cont.style.display === 'none') {
          must(a.role === 'asesino' && !S().nightVictim, 'botón CONTINUAR no aparece');
          click(pick(opts()));
          must(cont.style.display === 'block', 'CONTINUAR no aparece tras elegir víctima');
        }
        if (s.nightIndex === s.nightOrder.length - 1) nightSnap = S();
        cont.click(); if (Math.random() < 0.3) cont.click(); // doble toque
        win.__advance(400);
        break;
      }

      case 'screen-day-announce':
      case 'screen-gameover':
      case 'screen-vote-result': {
        if (nightSnap) {
          const p = nightSnap; nightSnap = null;
          let v = p.nightVictim;
          must(v, 'noche terminó sin víctima elegida');
          if (v === p.cobardeActive) { v = null; stats.cobardeSalva++; }
          if (v && p.sacrificioActive && p.nightProtected === v && v !== p.sacrificioActive) { v = p.sacrificioActive; stats.sacrificios++; }
          const exp = expectedDeaths(p, v);
          if (exp.length === 2) stats.vengador++;
          const died = p.alive.filter(x => !s.alive.includes(x));
          must(sorted(died) === sorted(exp), `noche: murió [${died}] esperado [${exp}]`);
          if (id === 'screen-day-announce') {
            const txt = doc.getElementById('announceContent').textContent;
            exp.forEach(d => must(txt.includes(d.toUpperCase()), 'anuncio no nombra a ' + d));
            if (!exp.length) must(/Nadie murió/.test(txt), 'anuncio sin muertes incorrecto');
          }
        }
        if (voteSnap && id !== 'screen-day-announce') {
          const p = voteSnap; voteSnap = null;
          const tallyNow = win.eval('VMEngine.tally(state)');
          const counts = Object.values(tallyNow);
          const total = counts.reduce((x, y) => x + y, 0);
          const votantes = p.voteOrder.filter(v => v !== p.cobardeBlocked).length + (p.mediumPlayer ? 1 : 0);
          must(total === votantes, `votos ${total} != votantes ${votantes}`);
          if (p.mediumPlayer) stats.mediumVotos++;
          Object.values(s.ballots).forEach(k => must(p.voteCandidates.includes(k), 'voto a un no-candidato'));
          const max = Math.max(...counts);
          const top = Object.keys(tallyNow).filter(k => tallyNow[k] === max);
          const died = p.alive.filter(x => !s.alive.includes(x));
          if (top.length > 1) {
            must(died.length === 0, 'empate pero murió alguien');
            if (p.voteRound === 1) {
              stats.desempates++;
              must(s.phase === 'tie', 'primer empate sin desempate');
              must(sorted(s.lastVote.tied) === sorted(top), 'desempate con candidatos equivocados');
            } else { stats.empateDoble++; must(s.phase !== 'tie', 'segundo empate pide otro desempate'); }
          } else {
            must(sorted(died) === sorted(expectedDeaths(p, top[0])), `votación: murió [${died}] esperado ${top[0]}`);
            if (expectedDeaths(p, top[0]).length === 2) stats.vengador++;
          }
        }
        if (id === 'screen-day-announce') { click(btn('.btn-secundario')); break; }
        if (id === 'screen-vote-result') { click(doc.getElementById('voteResultBtn')); break; }
        must(s.phase === 'gameover', 'pantalla gameover con fase ' + s.phase);
        must(doc.getElementById('gameoverTitle').textContent.trim(), 'gameover sin título');
        must(!win.__xss && !doc.querySelector('.screen img[src="x"], [onerror]'), 'XSS');
        stats.rounds += s.round;
        stats[s.result]++;
        return s;
      }

      case 'screen-debate':
        if (s.debateEndsAt && Math.random() < 0.5) {
          win.__advance(s.debateSeconds * 1000 + 500);
          must(activeScreen()[0] === 'screen-vote-pass', 'el debate no pasó a votación al terminar el tiempo');
          stats.debateAuto = (stats.debateAuto || 0) + 1;
        } else click(btn('.btn-primary'));
        break;
      case 'screen-vote-pass': click(btn('.btn-primary')); break;

      case 'screen-vote-action': {
        const turn = s.voteIndex < s.voteOrder.length ? s.voteOrder[s.voteIndex] : s.mediumPlayer;
        const isMedium = s.voteIndex >= s.voteOrder.length;
        const isLast = s.voteIndex === s.voteOrder.length - (s.mediumPlayer ? 0 : 1);
        const opts = [...doc.querySelectorAll('#votePickerList .picker-btn')];
        if (isLast) voteSnap = S();
        if (!isMedium && turn === s.cobardeBlocked) {
          stats.cobardeTurnos++;
          must(opts.length === 0, 'el cobarde puede votar');
          const skip = doc.getElementById('voteSkipBtn');
          must(skip.style.display === 'none', 'cobarde puede saltear sin esperar');
          win.__advance(5500);
          must(skip.style.display === 'block', 'cobarde: no aparece CONTINUAR');
          skip.click(); if (Math.random() < 0.3) skip.click();
          win.__advance(400);
          break;
        }
        const names = opts.map(o => o.textContent);
        must(!names.includes(turn), 'se puede votar a sí mismo');
        must(sorted(names) === sorted(s.voteCandidates.filter(c => c !== turn)), 'opciones de voto != candidatos');
        const o = pick(opts);
        o.click(); if (Math.random() < 0.3) o.click(); // doble toque
        win.__advance(400);
        break;
      }

      case 'screen-mode': throw new Fail(`cayó al menú en fase ${s.phase}`);
      default: throw new Fail('pantalla inesperada ' + id);
    }
    if (win.__xss || doc.querySelector('.screen img[src="x"], [onerror]') ||
        doc.querySelector('#announceContent b, #voteResultContent b, #debateAlivePlayers b'))
      throw new Fail('XSS: HTML de un nombre inyectado en la página');
  }
}

for (let g = 0; g < GAMES; g++) {
  stats.games++;
  try {
    const end = playGame(null);
    stats.ok++;
    if (Math.random() < 0.3) { // revancha con los mismos jugadores
      stats.games++;
      click([...doc.querySelectorAll('#screen-gameover .btn-primary')][0]);
      playGame({ mode: end.mode });
      stats.ok++; stats.revanchas++;
    }
  } catch (e) {
    const key = (e instanceof Fail ? e.message : 'EXCEPCIÓN ' + e.message).split('\n')[0].slice(0, 160);
    stats.fails[key] = (stats.fails[key] || 0) + 1;
  }
}
console.log(JSON.stringify(stats, null, 2));
