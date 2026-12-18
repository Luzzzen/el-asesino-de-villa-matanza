// Bots que juegan partidas completas contra el servidor de salas.
// Uso: (con `npx wrangler dev --var DEBUG:1` corriendo)
//   node test/bots.mjs [partidas] [url]
const GAMES = parseInt(process.argv[2] || '20', 10);
const BASE = process.argv[3] || 'http://localhost:8787';
const WS = BASE.replace(/^http/, 'ws');

const rnd = n => Math.floor(Math.random() * n);
const pick = a => a[rnd(a.length)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const NAMES = ['Ana', 'Bruno', 'Caro', 'Dani', 'Eze', 'Flor', 'Gonza', 'Hernán', 'Iña', 'Juli', 'Kevin', 'Lu',
  "O'Neil", 'Ñandú', 'Zoe', '<img src=x>', '"><b>x</b>'];
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 4 }, () => pick(ALPHA)).join('');

class Fail extends Error {}
const must = (c, m) => { if (!c) throw new Fail(m); };
const sorted = a => JSON.stringify([...a].sort());
const debug = async code => (await fetch(`${BASE}/sala/${code}/debug`)).json();

class Bot {
  constructor(code, name) { this.code = code; this.name = name; this.view = null; this.errors = []; this.views = 0; this.closed = true; }
  connect(first) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS}/sala/${this.code}`);
      this.ws = ws;
      ws.onopen = () => { this.closed = false; ws.send(JSON.stringify(first)); };
      ws.onmessage = ev => {
        const m = JSON.parse(ev.data);
        if (m.t === 'welcome') { this.token = m.token; this.id = m.id; resolve(); }
        else if (m.t === 'view') { this.view = m.view; this.views++; this.checkLeak(ev.data); }
        else if (m.t === 'error') { this.errors.push(m); if (!this.token) reject(new Fail(`${this.name}: ${m.code} ${m.msg}`)); }
      };
      ws.onclose = () => { this.closed = true; };
      ws.onerror = () => {};
    });
  }
  send(m) { if (!this.closed) this.ws.send(JSON.stringify(m)); }
  close() { try { this.ws.close(); } catch (e) {} this.closed = true; }
  async reconnect() { this.close(); await sleep(50); await this.connect({ t: 'resume', token: this.token }); }
  checkLeak(raw) {
    for (const k of ['fixedVillains', 'assignments', 'ballots', 'nightVictim', '"token"', 'secuazVistos', 'nightProtected'])
      must(!raw.includes(k), `la vista de ${this.name} filtra "${k}"`);
  }
}

function checkRoom(room) {
  const g = room.game;
  if (!g) return;
  const [asesino, secuaz] = g.fixedVillains;
  must(new Set([...g.alive, ...g.dead]).size === g.players.length && g.alive.length + g.dead.length === g.players.length, 'vivos/muertos inconsistentes');
  const inocentes = g.alive.filter(p => p !== asesino && p !== secuaz).length;
  if (g.phase !== 'gameover') {
    must(g.alive.includes(asesino), 'sigue con el asesino muerto');
    must(inocentes >= 2, 'sigue con menos de 2 inocentes');
  } else must(g.result === (g.alive.includes(asesino) ? 'villains' : 'survivors'), 'resultado incorrecto');
  if (['roles', 'night'].includes(g.phase)) must(sorted(g.assignments.map(a => a.name)) === sorted(g.alive), 'asignaciones != vivos');
}

const stats = { games: 0, ok: 0, survivors: 0, villains: 0, rounds: 0, reconnects: 0, forces: 0, debateTimeouts: 0, rematches: 0, views: 0, fails: {} };

async function playGame(opts = {}) {
  const code = newCode();
  const mode = opts.mode || pick(['solo', 'complice']);
  const n = mode === 'solo' ? 5 + rnd(2) : 7 + rnd(6);
  const names = [...NAMES].sort(() => Math.random() - 0.5).slice(0, n);
  const bots = names.map(nm => new Bot(code, nm));
  const host = bots[0];
  try {
    await host.connect({ t: 'create', name: host.name });
    // un segundo "create" con el mismo código tiene que fallar
    const intruso = new Bot(code, 'Intruso');
    await intruso.connect({ t: 'create', name: 'Intruso' }).then(() => { throw new Fail('se pudo crear una sala ocupada'); }, e => { if (!(e instanceof Fail) || !/ocupada/.test(e.message)) throw e; });
    intruso.close();
    for (const b of bots.slice(1)) await b.connect({ t: 'join', name: b.name });
    // nombre repetido rechazado
    const dup = new Bot(code, names[1].toUpperCase());
    if (n < 12) await dup.connect({ t: 'join', name: names[1].toUpperCase() }).then(() => { throw new Fail('se aceptó un nombre repetido'); }, e => { if (!/nombre/.test(e.message)) throw e; });
    dup.close();

    // caras: cada bot pide una al azar; dos no pueden tener la misma
    const IDS = ['ailen','felipe','florencia','giuliana','leonel','malena','maria','mauro','maximiliano','nazareno','neri'];
    for (const b of bots) if (Math.random() < 0.8) b.send({ t: 'avatar', id: pick(IDS) });
    host.send({ t: 'avatar', id: '../hack' });
    await sleep(150);
    const caras = host.view.players.map(p => p.avatar).filter(Boolean);
    must(new Set(caras).size === caras.length, 'dos jugadores con la misma cara');
    must(caras.every(c => IDS.includes(c)), 'cara inválida aceptada');
    const caraDe = Object.fromEntries(host.view.players.map(p => [p.name, p.avatar]));
    opts.caraDe = caraDe;
    must(host.errors.some(e => e.code === 'avatar'), 'no rechazó la cara falsa');
    bots.forEach(b => { b.errors = b.errors.filter(e => e.code !== 'avatar'); });
    const debateSeconds = opts.debate ? 30 : 0;
    host.send({ t: 'settings', mode, rolesFalsos: Math.random() < 0.5, debateSeconds });
    await sleep(100);
    must(host.view.screen === 'lobby' && !host.view.data.startError, 'lobby con error: ' + host.view.data.startError);
    must(bots.every(b => b.view && b.view.players.length === n), 'no todos ven a todos en la sala');
    host.send({ t: 'start' });

    const t0 = Date.now();
    let lastSig = '', sameCount = 0, debateWaited = false;
    for (;;) {
      await sleep(30);
      if (Date.now() - t0 > (opts.debate ? 120000 : 60000)) throw new Fail('partida trabada');
      const room = await debug(code);
      checkRoom(room);
      const g = room.game;
      if (!g) throw new Fail('la partida desapareció');
      for (const b of bots) {
        const bad = b.errors.find(e => !['accion'].includes(e.code));
        if (bad) throw new Fail(`${b.name} recibió error: ${bad.code} ${bad.msg}`);
      }
      if (g.phase === 'gameover') {
        await sleep(100);
        must(bots.filter(b => !b.closed).every(b => b.view.screen === 'gameover'), 'no todos ven el final');
        stats[g.result]++; stats.rounds += g.round;
        // revancha: volver a la sala de espera con los mismos jugadores
        if (opts.rematch) {
          await Promise.all(bots.filter(b => b.closed).map(b => b.reconnect()));
          host.send({ t: 'advance' });
          await sleep(150);
          must(bots.every(b => b.view.screen === 'lobby' && b.view.players.length === n), 'la revancha no vuelve a la sala con todos');
          stats.rematches++;
        }
        bots.forEach(b => b.close());
        return;
      }

      // desconexión aleatoria de un bot
      if (Math.random() < 0.03) {
        const b = pick(bots.filter(x => !x.closed && x !== host));
        if (b) {
          b.close(); await sleep(80);
          if (Math.random() < 0.7) { await b.reconnect(); stats.reconnects++; }
        }
      }
      // los que siguen desconectados: el anfitrión fuerza el avance
      const offline = bots.filter(b => b.closed);
      if (offline.length && Math.random() < 0.2) {
        const curHost = bots.find(b => !b.closed && b.view && b.view.isHost);
        if (curHost && Math.random() < 0.5) { curHost.send({ t: 'force' }); stats.forces++; }
        else { for (const b of offline) { await b.reconnect(); stats.reconnects++; } }
      }

      for (const b of bots) {
        if (b.closed || !b.view) continue;
        const v = b.view;
        const me = b.name;
        switch (v.screen) {
          case 'role':
            must(v.data.role === g.assignments.find(a => a.name === me).role, 'rol mostrado incorrecto');
            must((v.data.avatar || null) === (opts.caraDe[me] || null), 'cara incorrecta en la carta');
            b.send({ t: 'ackRole' }); break;
          case 'night': {
            const d = v.data;
            const real = g.assignments.find(a => a.name === me).role;
            must(d.role === real, `${me} ve rol ${d.role} y es ${real}`);
            if (d.result) {
              const vill = g.fixedVillains.includes(g.testigoTarget);
              must(d.result.includes(vill ? 'Es un villano' : 'No es un villano'), 'testigo: resultado incorrecto');
            }
            if (d.picker && !d.picker.locked && d.picker.options.length && (d.mustPick || Math.random() < 0.7)) {
              if (d.role === 'asesino') must(!d.picker.options.includes(g.fixedVillains[1]) && !d.picker.options.includes(me), 'asesino con opciones inválidas');
              b.send({ t: 'nightAct', target: pick(d.picker.options) });
            }
            if (Math.random() < 0.5) b.send({ t: 'nightConfirm' });
            break;
          }
          case 'vote':
            must(sorted(v.data.options) === sorted(g.voteCandidates.filter(c => c !== me)), 'opciones de voto incorrectas');
            if (Math.random() < 0.6) b.send({ t: 'vote', target: pick(v.data.options) });
            break;
          case 'day': case 'tie': case 'voteResult':
            if (v.isHost && Math.random() < 0.5) b.send({ t: 'advance' });
            break;
          case 'debate':
            if (v.data.endsAt && !debateWaited) {
              const espera = v.data.endsAt - v.serverNow;
              await sleep(Math.max(0, espera) + 200);
              b.send({ t: 'debateTimeout' }); debateWaited = true; stats.debateTimeouts++;
            } else if (v.isHost && Math.random() < 0.5) b.send({ t: 'advance' });
            break;
        }
      }
      // un solo anfitrión, y cualquiera puede tomar el control si el anfitrión se cae
      if (host.closed && Math.random() < 0.3) {
        const b = bots.find(x => !x.closed);
        if (b) { b.send({ t: 'takeHost' }); await sleep(80); must(b.view.isHost, 'no pudo tomar el control'); await host.reconnect(); }
      }
      const sig = JSON.stringify([g.phase, g.round, g.nightConfirmed, g.ballots, g.alive, room.rolesAck]);
      sameCount = sig === lastSig ? sameCount + 1 : 0; lastSig = sig;
    }
  } finally {
    bots.forEach(b => { stats.views += b.views; b.close(); });
  }
}

for (let i = 0; i < GAMES; i++) {
  stats.games++;
  try {
    await playGame({ rematch: Math.random() < 0.3, debate: i === 0 && !process.env.NODEBATE });
    stats.ok++;
  } catch (e) {
    const k = (e instanceof Fail ? e.message : 'EXCEPCIÓN ' + (e.stack || e)).split('\n')[0].slice(0, 160);
    stats.fails[k] = (stats.fails[k] || 0) + 1;
  }
}
console.log(JSON.stringify(stats, null, 2));
