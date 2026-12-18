// ═══════════════════════════════════════════════════════
//  SERVIDOR DE SALAS — Cloudflare Worker + Durable Object
//  Cada sala es un Durable Object que guarda la partida y
//  le manda a cada teléfono solo lo que le corresponde ver.
//  Las reglas son las mismas del modo local (js/engine.js).
// ═══════════════════════════════════════════════════════
import { DurableObject } from 'cloudflare:workers';
import '../../js/avatares.js';
import '../../js/roles.js';
import '../../js/textos.js';
import '../../js/engine.js';

const E = globalThis.VMEngine;
const MAX_JUGADORES = 12;
const SALA_VENCE_MS = 12 * 3600 * 1000;   // una sala inactiva se puede reutilizar
const BORRAR_MS = 24 * 3600 * 1000;       // y se borra a las 24 h sin uso
const CODE_RE = /^[A-Z0-9]{4,6}$/;

// ── Worker: enruta /sala/CODIGO al Durable Object de esa sala ──
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/sala\/([A-Za-z0-9]{4,6})(\/debug)?\/?$/);
    if (!m) return new Response('El Asesino de Villa Matanza — servidor de salas', { status: 200 });
    const code = m[1].toUpperCase();
    const stub = env.SALAS.get(env.SALAS.idFromName(code));
    if (m[2]) {
      if (env.DEBUG !== '1') return new Response('Not found', { status: 404 });
      return stub.fetch(request);
    }
    if (request.method !== 'GET' || request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Se esperaba una conexión WebSocket', { status: 426 });
    }
    return stub.fetch(request);
  },
};

const send = (ws, msg) => { try { ws.send(JSON.stringify(msg)); } catch (e) { /* socket cerrado */ } };
const cleanName = n => String(n ?? '').replace(/\s+/g, ' ').trim().slice(0, 20);
const randomId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 10);

// ── Durable Object: una sala ──
export class Sala extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.room = undefined; // se carga perezosamente (sobrevive a la hibernación vía storage)
  }

  async load() {
    if (this.room === undefined) this.room = (await this.ctx.storage.get('room')) || null;
    return this.room;
  }

  async save() {
    if (!this.room) return;
    this.room.updatedAt = Date.now();
    await this.ctx.storage.put('room', this.room);
    await this.ctx.storage.setAlarm(Date.now() + BORRAR_MS);
  }

  async alarm() {
    await this.load();
    if (this.room && Date.now() - this.room.updatedAt < BORRAR_MS - 60000) return;
    for (const ws of this.ctx.getWebSockets()) { send(ws, { t: 'cerrada' }); try { ws.close(1000, 'sala cerrada'); } catch (e) {} }
    await this.ctx.storage.deleteAll();
    this.room = null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = url.pathname.split('/')[2].toUpperCase();
    if (url.pathname.replace(/\/$/, '').endsWith('/debug')) {
      await this.load();
      return Response.json(this.room);
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ code, playerId: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 2000) return;
    let msg;
    try { msg = JSON.parse(raw); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;
    await this.load();
    const att = ws.deserializeAttachment() || {};
    try {
      await this.handle(ws, att, msg);
    } catch (e) {
      console.error(e);
      send(ws, { t: 'error', code: 'interno', msg: 'Algo falló en el servidor.' });
    }
  }

  async webSocketClose(ws, code, reason) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, reason); } catch (e) {}
    await this.load();
    const att = ws.deserializeAttachment() || {};
    if (this.room && att.playerId) await this.broadcast(ws);
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws, 1011, 'error');
  }

  // ── conexiones ──
  sockets(exclude) {
    return this.ctx.getWebSockets().filter(w => w !== exclude && w.readyState === 1);
  }
  onlineIds(exclude) {
    return new Set(this.sockets(exclude).map(w => (w.deserializeAttachment() || {}).playerId).filter(Boolean));
  }
  player(id) { return this.room && this.room.players.find(p => p.id === id); }

  attach(ws, att, player) {
    ws.serializeAttachment({ ...att, playerId: player.id });
    send(ws, { t: 'welcome', id: player.id, token: player.token, code: this.room.code });
  }

  // ── mensajes ──
  async handle(ws, att, msg) {
    const err = (code, text) => send(ws, { t: 'error', code, msg: text });

    // 1) Sin identificar: crear, unirse o retomar
    if (!att.playerId) {
      if (msg.t === 'create') {
        const name = cleanName(msg.name);
        if (!name) return err('nombre', 'Poné tu nombre.');
        if (this.room && this.room.players.length && Date.now() - this.room.updatedAt < SALA_VENCE_MS) {
          return err('ocupada', 'Ese código ya está en uso.');
        }
        const host = { id: randomId(), token: crypto.randomUUID(), name, avatar: null };
        this.room = {
          code: att.code, createdAt: Date.now(), updatedAt: Date.now(),
          hostId: host.id, players: [host],
          settings: { mode: 'solo', rolesFalsos: false, debateSeconds: 0 },
          game: null, rolesAck: [],
        };
        await this.save();
        this.attach(ws, att, host);
        return await this.broadcast();
      }
      if (msg.t === 'join') {
        const name = cleanName(msg.name);
        if (!this.room || !this.room.players.length) return err('noexiste', 'Esa sala no existe.');
        if (!name) return err('nombre', 'Poné tu nombre.');
        if (this.room.game) return err('empezada', 'La partida ya empezó.');
        if (this.room.players.length >= MAX_JUGADORES) return err('llena', 'La sala está llena.');
        if (this.room.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return err('nombre', 'Ya hay alguien con ese nombre.');
        const p = { id: randomId(), token: crypto.randomUUID(), name, avatar: null };
        this.room.players.push(p);
        await this.save();
        this.attach(ws, att, p);
        return await this.broadcast();
      }
      if (msg.t === 'resume') {
        const p = this.room && this.room.players.find(x => x.token === msg.token);
        if (!p) return err('token', 'Ya no estás en esa sala.');
        this.attach(ws, att, p);
        return await this.broadcast();
      }
      return err('identificar', 'Primero tenés que entrar a la sala.');
    }

    // 2) Jugador identificado
    const room = this.room;
    const me = this.player(att.playerId);
    if (!room || !me) { send(ws, { t: 'expulsado' }); try { ws.close(1000, 'fuera'); } catch (e) {} return; }
    const isHost = room.hostId === me.id;
    const g = room.game;
    let error = null;

    switch (msg.t) {
      case 'ping': return send(ws, { t: 'pong' });

      case 'leave': {
        if (g && g.phase !== 'gameover') return err('enjuego', 'No podés salir en medio de la partida.');
        this.removePlayer(me.id, 'salio');
        break;
      }
      case 'kick': {
        if (!isHost) return;
        if (g) return err('enjuego', 'Solo se puede sacar gente en la sala de espera.');
        if (msg.id === me.id || !this.player(msg.id)) return;
        this.removePlayer(msg.id, 'expulsado');
        break;
      }
      case 'avatar': {
        if (g) return err('enjuego', 'La cara se elige en la sala de espera.');
        const id = msg.id === null ? null : String(msg.id || '');
        if (id !== null && !isAvatarId(id)) return err('avatar', 'Esa cara no existe.');
        if (id !== null && room.players.some(p => p.id !== me.id && p.avatar === id)) return err('avatar', 'Esa cara ya la eligió otra persona.');
        me.avatar = id;
        break;
      }
      case 'takeHost': {
        if (this.onlineIds().has(room.hostId)) return err('host', 'El anfitrión sigue conectado.');
        room.hostId = me.id;
        break;
      }
      case 'settings': {
        if (!isHost || g) return;
        const s = room.settings;
        if (msg.mode === 'solo' || msg.mode === 'complice') s.mode = msg.mode;
        if (typeof msg.rolesFalsos === 'boolean') s.rolesFalsos = msg.rolesFalsos;
        if (E.DEBATE_OPCIONES.includes(msg.debateSeconds)) s.debateSeconds = msg.debateSeconds;
        break;
      }
      case 'start': {
        if (!isHost || g) return;
        const names = room.players.map(p => p.name);
        error = E.validateNames(room.settings.mode, names);
        if (error) return err('inicio', error);
        room.game = E.newGame({ ...room.settings, names, avatars: room.players.map(p => p.avatar || null) });
        room.rolesAck = [];
        break;
      }
      case 'ackRole': {
        if (!g || g.phase !== 'roles') return;
        if (!room.rolesAck.includes(me.name)) room.rolesAck.push(me.name);
        if (g.alive.every(n => room.rolesAck.includes(n))) E.startNight(g);
        break;
      }
      case 'nightAct': {
        if (!g) return;
        error = E.nightAct(g, me.name, msg.target);
        break;
      }
      case 'nightConfirm': {
        if (!g) return;
        error = E.nightConfirm(g, me.name);
        if (!error && g.phase === 'night' && E.nightDone(g)) E.resolveNight(g);
        break;
      }
      case 'vote': {
        if (!g) return;
        error = E.castVote(g, me.name, msg.target);
        if (!error && E.votingDone(g)) E.resolveVote(g);
        break;
      }
      case 'debateTimeout': {
        if (!g || g.phase !== 'debate' || !g.debateEndsAt || Date.now() < g.debateEndsAt - 1000) return;
        E.beginVoteRound(g, 1, g.alive);
        break;
      }
      case 'advance': {
        if (!isHost) return;
        error = this.advance();
        break;
      }
      case 'force': {
        if (!isHost) return;
        error = this.forceOffline();
        break;
      }
      default: return;
    }
    if (error) return err('accion', error);
    await this.saveAndBroadcast();
  }

  // El anfitrión pasa a la fase siguiente
  advance() {
    const room = this.room;
    const g = room.game;
    if (!g) return null;
    switch (g.phase) {
      case 'day': E.startDebate(g); return null;
      case 'debate': E.beginVoteRound(g, 1, g.alive); return null;
      case 'tie': E.beginVoteRound(g, 2, g.lastVote.tied); return null;
      case 'voteResult': E.nextRound(g); return null;
      case 'gameover': room.game = null; room.rolesAck = []; return null;  // vuelve a la sala de espera
      default: return 'Todavía no se puede avanzar.';
    }
  }

  // El anfitrión sigue sin los jugadores desconectados
  forceOffline() {
    const g = this.room.game;
    if (!g) return null;
    const online = this.onlineIds();
    const nameOnline = n => { const p = this.room.players.find(x => x.name === n); return p && online.has(p.id); };
    if (g.phase === 'roles') {
      g.alive.filter(n => !nameOnline(n)).forEach(n => { if (!this.room.rolesAck.includes(n)) this.room.rolesAck.push(n); });
      if (g.alive.every(n => this.room.rolesAck.includes(n))) E.startNight(g);
      return null;
    }
    if (g.phase === 'night') {
      for (const n of g.alive) {
        if (g.nightConfirmed.includes(n) || nameOnline(n)) continue;
        if (E.roleOf(g, n) === 'asesino' && !g.nightVictim) {
          const opts = E.nightOptions(g, n);
          g.nightVictim = opts[Math.floor(Math.random() * opts.length)];
        }
        E.nightConfirm(g, n);
      }
      if (E.nightDone(g)) E.resolveNight(g);
      return null;
    }
    if (g.phase === 'vote') {
      const faltan = E.requiredVoters(g).filter(v => !(v in g.ballots));
      if (faltan.some(n => nameOnline(n))) return 'Todavía hay jugadores conectados sin votar.';
      E.resolveVote(g);
      return null;
    }
    return null;
  }

  removePlayer(id, motivo) {
    const room = this.room;
    room.players = room.players.filter(p => p.id !== id);
    for (const w of this.ctx.getWebSockets()) {
      if ((w.deserializeAttachment() || {}).playerId === id) {
        send(w, { t: motivo });
        w.serializeAttachment({ ...(w.deserializeAttachment() || {}), playerId: null });
        try { w.close(1000, motivo); } catch (e) {}
      }
    }
    if (room.hostId === id && room.players.length) {
      const online = this.onlineIds();
      room.hostId = (room.players.find(p => online.has(p.id)) || room.players[0]).id;
    }
  }

  async saveAndBroadcast() {
    if (this.room && !this.room.players.length) {
      await this.ctx.storage.deleteAll();
      this.room = null;
      return;
    }
    const views = this.buildViews();   // puede fijar el rol que ve el Secuaz: se guarda después
    await this.save();
    this.sendViews(views);
  }

  // Reenvía la vista a todos (p. ej. cambió quién está conectado)
  async broadcast(exclude) {
    if (!this.room) return;
    const before = JSON.stringify(this.room.game);
    const views = this.buildViews(exclude);
    if (JSON.stringify(this.room.game) !== before) await this.save();
    this.sendViews(views, exclude);
  }

  buildViews(exclude) {
    const online = this.onlineIds(exclude);
    const views = new Map();
    for (const p of this.room.players) views.set(p.id, this.viewFor(p, online));
    return views;
  }

  sendViews(views, exclude) {
    for (const w of this.sockets(exclude)) {
      const id = (w.deserializeAttachment() || {}).playerId;
      if (id && views.has(id)) send(w, { t: 'view', view: views.get(id) });
    }
  }

  // ── Lo que ve cada jugador ──
  viewFor(p, online) {
    const room = this.room;
    const g = room.game;
    const host = this.player(room.hostId);
    const v = {
      code: room.code,
      you: { id: p.id, name: p.name },
      isHost: room.hostId === p.id,
      hostName: host ? host.name : '',
      hostOnline: online.has(room.hostId),
      players: room.players.map(x => ({ id: x.id, name: x.name, avatar: x.avatar || null, online: online.has(x.id), alive: g ? g.alive.includes(x.name) : true })),
      settings: room.settings,
      serverNow: Date.now(),
      screen: 'lobby',
      data: {},
    };
    if (!g) {
      v.data.startError = E.validateNames(room.settings.mode, room.players.map(x => x.name));
      return v;
    }
    const name = p.name;
    const vivo = g.alive.includes(name);
    const offlinePendientes = names => names.filter(n => {
      const x = room.players.find(pp => pp.name === n);
      return !x || !online.has(x.id);
    }).length;
    v.round = g.round;
    v.alive = vivo;

    switch (g.phase) {
      case 'roles': {
        const pend = g.alive.filter(n => !room.rolesAck.includes(n));
        if (vivo && !room.rolesAck.includes(name)) { v.screen = 'role'; v.data = E.roleCard(g, name); }
        else { v.screen = 'wait'; v.data = { title: 'Esperando', msg: 'Esperando a que todos vean su rol.', pending: pend.length, offline: offlinePendientes(pend) }; }
        break;
      }
      case 'night': {
        const pend = g.alive.filter(n => !g.nightConfirmed.includes(n));
        if (!vivo) { v.screen = 'wait'; v.data = { title: 'Noche', msg: 'Villa Matanza duerme sin vos.', pending: pend.length, offline: offlinePendientes(pend) }; }
        else if (g.nightConfirmed.includes(name)) { v.screen = 'wait'; v.data = { title: 'Noche', msg: 'Villa Matanza duerme. Esperá al amanecer.', pending: pend.length, offline: offlinePendientes(pend) }; }
        else { v.screen = 'night'; v.data = { ...E.nightView(g, name), key: `night-${g.round}` }; }
        break;
      }
      case 'day':
        v.screen = 'day';
        v.data = { deaths: (g.lastNight && g.lastNight.deaths) || [] };
        break;
      case 'debate':
        v.screen = 'debate';
        v.data = { alive: g.alive, endsAt: g.debateEndsAt };
        break;
      case 'vote': {
        const req = E.requiredVoters(g);
        const pend = req.filter(n => !(n in g.ballots));
        const base = { pending: pend.length, offline: offlinePendientes(pend), desempate: g.voteRound === 2 };
        if (req.includes(name) && !(name in g.ballots)) {
          const medium = !vivo;
          v.screen = 'vote';
          v.data = { ...base, options: E.voteOptions(g, name), medium, key: `vote-${g.round}-${g.voteRound}` };
        } else if (vivo && name === g.cobardeBlocked) {
          v.screen = 'wait';
          v.data = { ...base, title: t('cobardeNoVota'), msg: t('cobardeNoVotaDesc') };
        } else {
          v.screen = 'wait';
          v.data = { ...base, title: 'Votación', msg: (name in g.ballots) ? 'Votaste. Esperando al resto…' : 'Los vivos están votando.' };
        }
        break;
      }
      case 'tie':
        v.screen = 'tie';
        v.data = { tied: g.lastVote.tied };
        break;
      case 'voteResult':
        v.screen = 'voteResult';
        v.data = { deaths: g.lastVote.deaths };
        break;
      case 'gameover':
        v.screen = 'gameover';
        v.data = { ...E.gameOverInfo(g), last: (g.lastVote && g.lastVote.deaths.length ? g.lastVote.deaths : (g.lastNight && g.lastNight.deaths) || []) };
        break;
    }
    return v;
  }
}
