// Varios "teléfonos" (jsdom) con la página real jugando en sala contra wrangler dev.
// Uso: node sala_ui.js <carpeta-del-juego> <partidas>
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const dir = path.resolve(process.argv[2]);
const GAMES = parseInt(process.argv[3] || '5', 10);
const SERVER = 'ws://localhost:8787';
const HTTP = 'http://localhost:8787';

const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
  .replace(/<script[^>]*src=[^>]*><\/script>/g, '').replace(/<link[^>]*>/g, '');
const scripts = ['js/config.js', 'js/vendor/qrcode.js', 'js/avatares.js', 'js/roles.js', 'js/textos.js', 'js/engine.js', 'js/ui.js', 'js/game.js', 'js/sala.js']
  .map(f => fs.readFileSync(path.join(dir, f), 'utf8'));
// Reloj falso solo para timers de UI; la red es real
const TIMERS = `(function(){
  let now = 0, id = 0; const q = new Map(); const realNow = Date.now.bind(Date); const base = realNow();
  Date.now = () => base + now + (realNow() - base);
  window.setTimeout = (fn, ms=0) => { const i=++id; q.set(i,{fn,at:now+ms,every:0}); return i; };
  window.setInterval = (fn, ms) => { const i=++id; q.set(i,{fn,at:now+ms,every:ms}); return i; };
  window.clearTimeout = window.clearInterval = i => q.delete(i);
  window.__advance = ms => { const end = now + ms; for (;;) { let b=null, bi=null;
    for (const [i,t] of q) if (t.at<=end && (!b || t.at<b.at)) { b=t; bi=i; }
    if (!b) break; now = b.at; if (b.every) b.at += b.every; else q.delete(bi); b.fn(); } now = end; };
  window.scrollTo = () => {}; window.confirm = () => true;
})();`;

const rnd = n => Math.floor(Math.random() * n);
const pick = a => a[rnd(a.length)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const NAMES = ['Ana', 'Bruno', 'Caro', 'Dani', 'Eze', 'Flor', 'Gonza', 'Hernán', 'Iña', 'Juli', 'Kevin', 'Lu', '<img src=x onerror="window.__xss=1">', '"><b>x</b>'];
class Fail extends Error {}
const must = (c, m) => { if (!c) throw new Fail(m); };

function phone(query) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(String(e.detail && e.detail.stack || e.message)));
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: `http://localhost/${query}`, virtualConsole: vc });
  const w = dom.window;
  w.eval(TIMERS);
  w.addEventListener('error', e => errors.push(String(e.error && e.error.stack || e.message)));
  for (const c of scripts) { const sc = w.document.createElement('script'); sc.textContent = c; w.document.body.appendChild(sc); }
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  w.__advance(400);
  return { w, d: w.document, errors, view: () => w.eval('sala.view'), screen: () => [...w.document.querySelectorAll('.screen')].find(s => s.style.display === 'block')?.id };
}
const click = (p, el) => { el.click(); p.w.__advance(400); };
async function until(fn, msg, ms = 5000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return; await sleep(20); }
  throw new Fail('timeout: ' + msg);
}

const stats = { games: 0, ok: 0, survivors: 0, villains: 0, rounds: 0, reloads: 0, fails: {} };

async function play() {
  const mode = pick(['solo', 'complice']);
  const n = mode === 'solo' ? 5 + rnd(2) : 7 + rnd(4);
  const names = [...NAMES].sort(() => Math.random() - 0.5).slice(0, n);
  const phones = [];
  try {
    // anfitrión crea la sala desde el menú
    const host = phone(`?server=${encodeURIComponent(SERVER)}`);
    phones.push(host);
    must(host.screen() === 'screen-mode', 'no arranca en el menú');
    click(host, [...host.d.querySelectorAll('.mode-btn')].find(b => /Crear sala/.test(b.textContent)));
    host.d.getElementById('salaNameInput').value = names[0];
    click(host, host.d.getElementById('salaEntryBtn'));
    await until(() => host.view() && host.view().screen === 'lobby', 'lobby del anfitrión');
    const code = host.view().code;
    must(host.d.querySelector('#salaQr svg'), 'no hay QR');
    must(host.w.location.search.includes('sala=' + code), 'la URL no tiene la sala');

    // los demás entran por el link del QR
    for (const nm of names.slice(1)) {
      const p = phone(`?sala=${code}&server=${encodeURIComponent(SERVER)}`);
      phones.push(p);
      must(p.screen() === 'screen-sala-entrar', 'el link no abre la pantalla de entrada');
      must(p.d.getElementById('salaCodeInput').value === code, 'código no precargado');
      p.d.getElementById('salaNameInput').value = nm;
      click(p, p.d.getElementById('salaEntryBtn'));
    }
    await until(() => phones.every(p => p.view() && p.view().players.length === n), 'todos en la sala');

    // cada teléfono elige su cara tocando la grilla
    for (const p of phones) {
      const libres = [...p.d.querySelectorAll('[data-avatar]')].filter(b => !b.disabled);
      if (libres.length && Math.random() < 0.85) { click(p, pick(libres)); await sleep(60); }
    }
    await sleep(300);
    const caras = host.view().players.map(x => x.avatar).filter(Boolean);
    must(caras.length > 0 && new Set(caras).size === caras.length, 'caras repetidas o ninguna');
    for (const p of phones) {
      const yo = p.view().players.find(x => x.id === p.view().you.id);
      if (yo.avatar) must(p.d.querySelector(`[data-avatar="${yo.avatar}"]`).classList.contains('elegido'), 'mi cara no aparece marcada');
      const ajenas = p.view().players.filter(x => x.avatar && x.id !== yo.id);
      must(ajenas.every(x => p.d.querySelector(`[data-avatar="${x.avatar}"]`).disabled), 'cara ajena no bloqueada');
    }
    // configuración del anfitrión desde los selects
    const sel = host.d.querySelector('[data-setting="mode"]');
    sel.value = mode; sel.dispatchEvent(new host.w.Event('change', { bubbles: true }));
    await until(() => phones.every(p => p.view().settings.mode === mode), 'modo sincronizado');
    must(!host.d.querySelector('[data-act="start"]').disabled, 'COMENZAR deshabilitado');
    click(host, host.d.querySelector('[data-act="start"]'));

    const t0 = Date.now();
    for (;;) {
      if (Date.now() - t0 > 90000) throw new Fail('partida trabada');
      await sleep(40);
      for (const p of phones) if (p.errors.length) throw new Fail('error JS: ' + p.errors[0].split('\n')[0]);
      for (const p of phones) {
        const root = p.d.getElementById('onlineRoot');
        must(!root.querySelector('img[src="x"], [onerror]') && ![...root.querySelectorAll('b')].some(b => b.textContent === 'x') && !p.w.__xss, 'XSS en la pantalla de sala');
      }
      const room = await (await fetch(`${HTTP}/sala/${code}/debug`)).json();
      const g = room.game;
      if (g && g.phase === 'gameover') {
        await until(() => phones.every(p => p.view().screen === 'gameover'), 'todos ven el final');
        stats[g.result]++; stats.rounds += g.round;
        const hostNow = phones.find(p => p.view().isHost);
        click(hostNow, hostNow.d.querySelector('[data-act="advance"]'));
        await until(() => phones.every(p => p.view().screen === 'lobby'), 'vuelven todos a la sala');
        // todos salen: la sala se borra
        for (const p of phones) click(p, p.d.querySelector('[data-act="leave"]'));
        await until(() => phones.every(p => p.screen() === 'screen-mode'), 'salir vuelve al menú');
        return;
      }

      // recarga aleatoria de un teléfono (cerrar y abrir el link)
      if (Math.random() < 0.02) {
        const i = rnd(phones.length);
        const old = phones[i];
        const store = {};
        for (let k = 0; k < old.w.localStorage.length; k++) { const key = old.w.localStorage.key(k); store[key] = old.w.localStorage.getItem(key); }
        old.w.eval('sala.intentional = true; sala.ws && sala.ws.close()');
        old.w.close();
        const p = phone(`?server=${encodeURIComponent(SERVER)}`);
        // mismo teléfono: mismo localStorage → botón "Volver a la sala"
        for (const [k, v] of Object.entries(store)) p.w.localStorage.setItem(k, v);
        p.w.eval('updateVolverBtn()');
        const volver = p.d.getElementById('salaVolverBtn');
        must(volver.style.display === 'block', 'no aparece VOLVER A LA SALA');
        click(p, volver);
        phones[i] = p;
        await until(() => p.view(), 'retomar la sala');
        stats.reloads++;
        continue;
      }

      for (const p of phones) {
        const v = p.view();
        if (!v || p.screen() !== 'screen-online') continue;
        const q = s => p.d.querySelector(`#onlineRoot ${s}`);
        switch (v.screen) {
          case 'role': click(p, q('[data-act="ackRole"]')); break;
          case 'night': {
            const opts = [...p.d.querySelectorAll('#onlineRoot [data-pick]:not([disabled])')];
            if (opts.length && (v.data.mustPick && !v.data.picker.selected || Math.random() < 0.3)) click(p, pick(opts));
            p.w.__advance(10500);
            const c = q('#salaNightContinue');
            if (c && c.style.display === 'block') click(p, c);
            break;
          }
          case 'vote': {
            const opts = [...p.d.querySelectorAll('#onlineRoot [data-pick]:not([disabled])')];
            if (opts.length) click(p, pick(opts));
            break;
          }
          case 'day': case 'debate': case 'tie': case 'voteResult': {
            const b = q('[data-act="advance"]');
            if (b && !b.disabled) click(p, b);
            break;
          }
        }
      }
    }
  } finally {
    phones.forEach(p => { try { p.w.eval('sala.intentional = true; sala.ws && sala.ws.close()'); p.w.close(); } catch (e) {} });
  }
}

(async () => {
  for (let i = 0; i < GAMES; i++) {
    stats.games++;
    try { await play(); stats.ok++; }
    catch (e) { const k = (e instanceof Fail ? e.message : 'EXC ' + (e.stack || e)).split('\n')[0].slice(0, 160); stats.fails[k] = (stats.fails[k] || 0) + 1; }
  }
  console.log(JSON.stringify(stats, null, 2));
  process.exit(0);
})();
