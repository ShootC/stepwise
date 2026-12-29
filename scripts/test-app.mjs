#!/usr/bin/env node
/* Data-safety tests. Runs the real app in a headless Edge or Chrome with made-up data: real IndexedDB, real
   service worker, no packages to install. Every test gets its own server and its own empty browser profile, and
   they all run at the same time.
   Usage: node scripts/test-app.mjs [folder of the app to test] [part of a test name]
   Set BROWSER to the browser's path if it isn't found. */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const ONLY = process.argv[3] || '';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- browser ---------- */
const BROWSER = [process.env.BROWSER, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
if (!BROWSER) { console.error('No Edge or Chrome found. Set BROWSER to its path.'); process.exit(2); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stepwise-test-'));
const browser = spawn(BROWSER, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((res, rej) => {
  let buf = '';
  browser.stderr.on('data', d => { buf += d; const m = /DevTools listening on (ws:\S+)/.exec(buf); if (m) res(m[1]); });
  browser.on('exit', () => rej(new Error('The browser closed early')));
  setTimeout(() => rej(new Error('The browser did not start')), 20000).unref();
});
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let seq = 0;
const waiting = new Map();
ws.onmessage = m => {
  const d = JSON.parse(m.data), w = d.id && waiting.get(d.id);
  if (!w) return;
  waiting.delete(d.id);
  if (d.error) w.rej(new Error(d.error.message)); else w.res(d.result);
};
const cdp = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

/* ---------- one app, one server, one profile ---------- */
// Runs in the page before the app. Clock and visibility can be moved; long waits are cut short.
const PRE = `(() => {
  const real = Date.now.bind(Date), later = window.setTimeout.bind(window);
  window.T = { skew: 0, hidden: false };
  Date.now = () => real() + T.skew;
  window.setTimeout = (f, ms, ...a) => later(f, ms >= 5000 ? 400 : ms, ...a);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => T.hidden });
  T.wait = ms => new Promise(r => later(r, ms));
  T.until = async (f, what) => { for (let i = 0; i < 200; i++) { const v = await f(); if (v) return v; await T.wait(25); } throw new Error('Waited too long for ' + (what || f)); };
  // Leaves the app for some minutes and comes back.
  T.away = min => { T.hidden = true; document.dispatchEvent(new Event('visibilitychange')); T.skew += min * 60000; T.hidden = false; document.dispatchEvent(new Event('visibilitychange')); };
  T.q = s => document.querySelector(s);
  T.sheet = () => (Stepwise.modalOpen() ? T.q('#modal-root .sheet').innerText : '');
  T.tap = async s => { (await T.until(() => T.q(s), s)).click(); await T.wait(30); };
  T.disk = k => new Promise((res, rej) => { const r = indexedDB.open('stepwise'); r.onerror = () => rej(r.error); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { r.result.close(); res(g.result); }; }; });
  // Changes saved data the way the service worker does when a notification button is tapped.
  T.fromWorker = (k, fn) => new Promise((res, rej) => { const r = indexedDB.open('stepwise'); r.onerror = () => rej(r.error); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'), st = t.objectStore('kv'), g = st.get(k); g.onsuccess = () => { fn(g.result); st.put(g.result, k); }; t.oncomplete = () => { r.result.close(); const c = new BroadcastChannel('stepwise-store'); c.postMessage({ k }); c.close(); later(res, 150); }; }; });
  T.setPass = async p => { Stepwise.go('journal'); Stepwise.run('jPassSet'); await T.newPass(p); };
  T.newPass = async p => { T.q('#ps-1').value = p; T.q('#ps-2').value = p; await T.tap('#ps-ok'); };
  T.sheetPass = async p => { (await T.until(() => T.q('#jp-in'), 'the unlock sheet')).value = p; await T.tap('#jp-ok'); await T.until(() => !T.q('#jp-ok') || !T.q('#jp-ok').disabled, 'unlock'); };
  T.unlock = async p => { Stepwise.closeModal(); await T.wait(260); Stepwise.go('journal'); T.q('#jl-in').value = p; T.q('#toast').innerHTML = ''; await T.tap('[data-act=jUnlock]'); await T.until(() => !Stepwise.journal.isLocked() || /not right/.test(T.q('#toast').innerText), 'unlock'); return !Stepwise.journal.isLocked(); };
  T.texts = () => [...document.querySelectorAll('#view .jpre')].map(x => x.innerText.trim());
})();`;

async function open(opts = {}) {
  const srv = { release: 0, down: [], gone: false };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (srv.gone) { req.socket.destroy(); return; } // no connection
    const file = path.join(ROOT, p);
    if (srv.down.includes(p)) { res.writeHead(503); res.end(); return; }
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    let body = fs.readFileSync(file);
    if (srv.release) {
      if (p === '/sw.js') body = String(body).replace(/stepwise-v\d+/, `stepwise-r${srv.release}`);
      if (p === '/app.js' || p === '/planner.js') body = `// release ${srv.release}\n${body}`;
    }
    // Like GitHub Pages: the browser may reuse a file for 10 minutes without asking.
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'text/plain', 'Cache-Control': opts.worker ? 'max-age=600' : 'no-store' });
    res.end(body);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const { browserContextId } = await cdp('Target.createBrowserContext');
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  await cdp('Page.enable', {}, sessionId);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: PRE }, sessionId);
  // Without a worker under test, leave it out: it would only add a second copy of every file.
  if (!opts.worker) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "delete Navigator.prototype.serviceWorker;" }, sessionId);
  const page = {
    srv, base,
    async run(fn, ...args) {
      const r = await cdp('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
      return r.result.value;
    },
    async before(source) { await cdp('Page.addScriptToEvaluateOnNewDocument', { source }, sessionId); },
    async load(url = base) {
      await cdp('Page.navigate', { url }, sessionId);
      for (let i = 0; i < 400; i++) {
        await sleep(25);
        const ok = await page.run(`() => document.readyState === 'complete' && !!document.querySelector('#view') && !!document.querySelector('#view').innerText.trim()`).catch(() => false);
        if (ok) return;
      }
      throw new Error('The page did not load');
    },
    // Puts data in the app's database, then opens the app on it.
    async seed(state, journal, ls = {}) {
      await cdp('Page.navigate', { url: base + 'manifest.webmanifest' }, sessionId); // same origin, without the app
      for (let i = 0; i < 100 && !(await page.run(u => location.href === u && document.readyState === 'complete', base + 'manifest.webmanifest').catch(() => false)); i++) await sleep(20);
      await page.run(async (s, j, l) => {
        await new Promise((res, rej) => {
          const r = indexedDB.open('stepwise', 1);
          r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('snaps', { keyPath: 'id' }); };
          r.onerror = () => rej(r.error);
          r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(s, 'state'); if (j) t.objectStore('kv').put(j, 'journal'); t.oncomplete = () => { r.result.close(); res(); }; };
        });
        Object.entries(l).forEach(([k, v]) => localStorage.setItem(k, v));
      }, state, journal, ls);
    },
    async close() { await cdp('Target.disposeBrowserContext', { browserContextId }).catch(() => {}); server.closeAllConnections(); server.close(); }
  };
  return page;
}

/* ---------- made-up data ---------- */
const keyOf = t => { const d = new Date(t - 4 * 36e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = n => keyOf(Date.now() - n * 864e5);
const state = () => ({
  v: 2, setupDone: true, news: 2, resetHour: 4,
  habits: [
    { id: 'eatout', tpl: 'eatout', kind: 'spend', name: 'Eating out', created: day(20), baseline: 100, plans: [{ start: day(20), from: 100, to: 100, step: 0, every: 14 }], ents: [] },
    { id: 'vape', tpl: 'vape', kind: 'cut', name: 'Vape', created: day(20), baseline: 50, plans: [{ start: day(20), level: 50, target: 0, mode: 'percent', percent: 20, every: 7 }], ts: [] },
    { id: 'journal', tpl: 'journal', kind: 'build', type: 'check', name: 'Journal', created: day(20), plans: [{ start: day(20), grow: 'days', from: 3, to: 3, step: 0, every: 14, perWeek: 7 }], days: {} }
  ]
});
const TEXTS = ['My secret: stress and less sleep', 'Second entry'];
const journal = () => ({ v: 1, enc: false, entries: [{ id: 'j1', t: Date.now() - 1000, kind: 'free', text: TEXTS[0] }, { id: 'j2', t: Date.now() - 2000, kind: 'free', text: TEXTS[1] }] });
async function app(opts) { const p = await open(opts); await p.seed(state(), journal()); await p.load(); return p; }

/* ---------- tests ---------- */
const tests = [];
const test = (name, fn) => { if (name.toLowerCase().includes(ONLY.toLowerCase())) tests.push({ name, fn }); };

test('journal: removing the passcode after 5 minutes away keeps every entry', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode');
    Stepwise.run('jPassRemove'); T.away(6); await T.tap('#cm-ok'); await T.wait(300);
    const asked = !!T.q('#jp-in'), before = await T.disk('journal');
    if (asked) { await T.sheetPass('pass-1'); await T.until(async () => !(await T.disk('journal')).enc, 'the passcode to go'); }
    return { asked, before, after: await T.disk('journal') };
  });
  assert.ok(r.before.enc && r.before.data, 'the locked journal is untouched until the passcode is typed');
  assert.ok(r.asked, 'asks for the passcode again');
  assert.deepEqual(r.after.entries.map(e => e.text), TEXTS);
});

test('journal: removing the passcode straight away still works', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode');
    Stepwise.run('jPassRemove'); await T.tap('#cm-ok'); await T.until(async () => !(await T.disk('journal')).enc, 'the passcode to go');
    return { after: await T.disk('journal'), seen: T.texts() };
  });
  assert.deepEqual(r.after.entries.map(e => e.text), TEXTS);
  assert.deepEqual(r.seen, TEXTS);
});

test('journal: changing the passcode after 5 minutes away never locks you out', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode');
    // Once cancelled at the unlock step: the old passcode still works.
    Stepwise.run('jPassChange'); T.away(6); await T.newPass('pass-2'); await T.wait(700);
    const asked = !!T.q('#jp-in'); Stepwise.closeModal();
    const old = await T.unlock('pass-1');
    // Then for real.
    if (!old) return { asked, old };
    Stepwise.run('jPassChange'); T.away(6); await T.newPass('pass-2'); await T.sheetPass('pass-1');
    await T.until(() => /locked with your passcode/.test(T.q('#toast').innerText), 'the new passcode');
    Stepwise.run('jLock');
    const oldNow = await T.unlock('pass-1'), now = await T.unlock('pass-2');
    return { asked, old, oldNow, now, seen: T.texts() };
  });
  assert.deepEqual(r, { asked: true, old: true, oldNow: false, now: true, seen: TEXTS });
});

test('journal: a backup taken while a passcode is being set still holds the journal', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    Stepwise.go('journal'); Stepwise.run('jPassSet'); T.q('#ps-1').value = T.q('#ps-2').value = 'pass-1'; T.q('#ps-ok').click();
    let bad = 0; const end = performance.now() + 15000;
    while (performance.now() < end && !/locked with/.test(T.q('#toast').innerText)) { const j = Stepwise.backupData().extras.journal; if (j.enc ? !j.data : !j.entries.length) bad++; await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }); }
    return { bad, enc: (await T.disk('journal')).enc };
  });
  assert.deepEqual(r, { bad: 0, enc: true });
});

test('journal: an entry saved right before locking is kept', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode');
    Stepwise.journal.add({ text: 'Just in time' }); Stepwise.run('jLock');
    return { ok: await T.unlock('pass-1'), seen: T.texts() };
  });
  assert.ok(r.ok);
  assert.ok(r.seen.includes('Just in time'), String(r.seen));
});

test('journal: an entry written before the auto-lock survives cancelling the unlock', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode');
    Stepwise.run('jFree'); const ta = T.q('#j-text'); ta.value = 'Do not lose me'; ta.dispatchEvent(new Event('input', { bubbles: true }));
    T.away(6); await T.tap('#j-ok');
    const asked = !!T.q('#jp-in'); await T.tap('#modal-root .ghost[data-act=closeModal]'); await T.wait(300);
    const screen = T.q('#view').innerText;
    const plain = JSON.stringify([await T.disk('journal'), await T.disk('state'), { ...localStorage }]).includes('Do not lose me');
    const ok = await T.unlock('pass-1'); await T.wait(300);
    const seen = T.texts(); Stepwise.run('jLock'); await T.unlock('pass-1');
    return { asked, screen, plain, ok, seen, again: T.texts(), done: Object.keys((await T.disk('state')).habits[2].days).length };
  });
  assert.ok(r.asked && r.ok);
  assert.match(r.screen, /1 entry is waiting/i);
  assert.equal(r.plain, false, 'the waiting entry is never written to disk unencrypted');
  assert.equal(r.seen.filter(t => t === 'Do not lose me').length, 1, String(r.seen));
  assert.deepEqual(r.again, r.seen, 'and it is really saved');
  assert.equal(r.done, 1, 'the Journal habit is checked off');
});

test('journal: review and exercise answers survive cancelling the unlock, once', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); T.away(6);
    let told = 0; const e = { kind: 'tool', title: 'Weekly review', ref: 'weekly-review', answers: [{ q: 'What went well', a: 'Walked daily' }] };
    // Tapped, cancelled, and tapped again: that is still one entry.
    Stepwise.journal.add(e).then(() => told++); Stepwise.closeModal(); await T.wait(260);
    Stepwise.journal.add(JSON.parse(JSON.stringify(e))).then(() => told++); await T.sheetPass('pass-1'); await T.wait(300);
    return { told, n: T.texts().filter(t => /Walked daily/.test(t)).length };
  });
  assert.deepEqual(r, { told: 2, n: 1 });
});

test('journal: a late unlock leaves the exercise or review you are in now alone', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); T.away(6);
    const errs = []; addEventListener('unhandledrejection', e => errs.push(String(e.reason)));
    const openTool = async id => { Stepwise.run('growTool', { tool: id, from: 'journal' }); await T.until(() => Stepwise.view === 'tool' && /step 1 of/.test(T.q('#view').innerText), id); };
    const fill = v => document.querySelectorAll('#view textarea, #view [data-li]').forEach(x => { x.value = v; x.dispatchEvent(new Event('input', { bubbles: true })); });
    await openTool('three-good-things');
    for (let i = 0; i < 12 && !T.q('#jp-in'); i++) { fill('Good thing'); await T.tap('[data-act=toolNext]'); }
    const asked = !!T.q('#jp-in'); Stepwise.closeModal(); await T.wait(260);
    await openTool('evening-review'); await T.tap('[data-act=toolNext]'); fill('Half done');
    await T.unlock('pass-1'); await T.wait(300);
    const saved = T.texts().filter(t => /Good thing/.test(t)).length;
    Stepwise.go('tool'); return { asked, saved, still: /step 2 of/.test(T.q('#view').innerText), errs };
  });
  assert.deepEqual(r, { asked: true, saved: 1, still: true, errs: [] });
});

test('journal: answers changed before unlocking are saved once, as changed', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); T.away(6);
    const run = {}, e = a => ({ kind: 'tool', title: 'Weekly review', ref: 'weekly-review', answers: [{ q: 'What went well', a }] });
    Stepwise.journal.add(e('First try'), run); Stepwise.closeModal(); await T.wait(260);
    Stepwise.journal.add(e('Changed'), run); Stepwise.closeModal(); await T.wait(260);
    Stepwise.journal.add(e('Another time'), {}); await T.sheetPass('pass-1'); await T.wait(300);
    return T.texts().filter(t => /First try|Changed|Another/.test(t)).sort();
  });
  assert.deepEqual(r, ['Another time', 'Changed']);
});

test('journal: tapping Unlock twice keeps the waiting entry', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); T.away(6);
    Stepwise.journal.add({ text: 'Waiting' }); Stepwise.closeModal(); await T.wait(260); Stepwise.go('journal');
    const enc = crypto.subtle.encrypt.bind(crypto.subtle); crypto.subtle.encrypt = async (...a) => { await T.wait(200); return enc(...a); };
    T.q('#jl-in').value = 'pass-1'; const b = T.q('[data-act=jUnlock]'); b.click(); b.click(); await T.wait(1500);
    Stepwise.journal.add({ text: 'Next one' }); await T.wait(500); Stepwise.run('jLock'); await T.unlock('pass-1');
    return T.texts().filter(t => /Waiting|Next/.test(t)).sort();
  });
  assert.deepEqual(r, ['Next one', 'Waiting']);
});

test('journal: a waiting entry is saved when another tab removes the passcode', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); T.away(6);
    Stepwise.journal.add({ text: 'Waiting' }); Stepwise.closeModal(); await T.wait(260);
    await T.fromWorker('journal', j => { ['iv', 'data', 'salt', 'it'].forEach(k => delete j[k]); j.enc = false; j.entries = [{ id: 'j9', t: 1e12, kind: 'free', text: 'From the other tab' }]; });
    await T.wait(300); return (await T.disk('journal')).entries.map(e => e.text);
  });
  assert.deepEqual(r, ['From the other tab', 'Waiting']);
});

test('journal: an edit made before the auto-lock is saved after unlocking', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode');
    Stepwise.run('jOpen', { id: 'j2' }); await T.tap('#jv-edit'); const ta = T.q('#j-text'); ta.value = 'Second, edited'; ta.dispatchEvent(new Event('input', { bubbles: true }));
    T.away(6); await T.tap('#j-ok'); await T.sheetPass('pass-1'); await T.wait(400);
    Stepwise.run('jLock'); await T.unlock('pass-1'); return T.texts();
  });
  assert.deepEqual(r, [TEXTS[0], 'Second, edited']);
});

test('journal: the day sheet shows the text as written', async use => {
  const p = await use(app());
  const r = await p.run(k => { Stepwise.run('dayOpen', { k }); return T.sheet(); }, keyOf(Date.now() - 1000));
  assert.ok(r.includes(TEXTS[0]), r);
});

for (const [how, js] of [
  ['hangs', 'indexedDB.open = () => ({});'],
  ['fails', "indexedDB.open = () => { const r = { error: new Error('Internal error') }; setTimeout(() => r.onerror && r.onerror(), 5); return r; };"]
]) {
  test(`storage: when the database ${how}, says so instead of starting over`, async use => {
    const p = await use(open());
    // As v27 left it: no marker yet, only the version it wrote.
    await p.seed(state(), journal(), { 'stepwise:version': '27' });
    await p.before(`if (sessionStorage.broken) { ${js} }`);
    await p.run(() => { sessionStorage.broken = 1; });
    await p.load();
    const bad = await p.run(() => ({ text: T.q('#view').innerText, tabs: T.q('#tabs').hidden, save: !!T.q('#bf-save') }));
    assert.match(bad.text, /couldn't open your data/);
    assert.equal(bad.tabs, true);
    assert.equal(bad.save, false, 'no rescue file when there is nothing to put in it');
    await p.run(() => { delete sessionStorage.broken; });
    await p.load();
    const ok = await p.run(async () => ({ n: Stepwise.S.habits.length, mode: Stepwise.db.mode() }));
    assert.deepEqual(ok, { n: 3, mode: 'idb' });
    // Once v28 has opened the data, it remembers that by itself.
    await p.run(() => { localStorage.removeItem('stepwise:version'); sessionStorage.broken = 1; });
    await p.load();
    assert.match(await p.run(() => T.q('#view').innerText), /couldn't open your data/);
  });
}

test('storage: a new phone without a working database can still use the app', async use => {
  const p = await use(open());
  await p.before('indexedDB.open = () => { throw new Error("blocked"); };');
  await p.load();
  await p.run(s => { Object.assign(Stepwise.S, s); Stepwise.save(); }, { setupDone: true, pledge: 'kept' });
  await p.load();
  assert.deepEqual(await p.run(() => ({ mode: Stepwise.db.mode(), pledge: Stepwise.S.pledge })), { mode: 'ls', pledge: 'kept' });
});

test('storage: v27 opened once without a database, never set up, still gets the welcome screen', async use => {
  const p = await use(open());
  await p.before("indexedDB.open = () => { throw new Error('blocked'); }; localStorage.setItem('stepwise:version', '27');");
  await p.load();
  assert.match(await p.run(() => T.q('#view').innerText), /Pick a few habits/);
});

const cacheState = `async () => { const out = {}; for (const n of await caches.keys()) { const c = await caches.open(n), ks = (await c.keys()).map(r => new URL(r.url).pathname); const a = await c.match('/app.js'), b = await c.match('/planner.js'); out[n] = { n: ks.length, app: a ? (await a.text()).split('\\n')[0] : null, planner: b ? (await b.text()).split('\\n')[0] : null }; } return out; }`;
async function installed(p, name) { for (let i = 0; i < 200; i++) { const active = await p.run(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active && r.active.state === 'activated' && !r.installing && !r.waiting); }); const c = await p.run(cacheState); if (c[name] && active) return c; await sleep(50); } throw new Error('The service worker did not install ' + name); }
const update = p => p.run(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update().catch(() => {}); for (let i = 0; i < 80; i++) { await T.wait(50); if (!r.installing && !r.waiting) break; } await T.wait(300); });

test('updates: an update that fails halfway keeps the old offline copy', async use => {
  const p = await use(open({ worker: true }));
  p.srv.release = 1; await p.load(); const first = (await installed(p, 'stepwise-r1'))['stepwise-r1'];
  p.srv.release = 2; p.srv.down = ['/planner.js']; await update(p);
  const mid = await p.run(cacheState);
  assert.equal(mid['stepwise-r1'] && mid['stepwise-r1'].n, first.n, 'the old copy is still whole: ' + JSON.stringify(mid));
  assert.equal(mid['stepwise-r1'].planner, '// release 1');
  p.srv.down = []; await update(p);
  const after = await installed(p, 'stepwise-r2');
  assert.deepEqual(after, { 'stepwise-r2': { n: first.n, app: '// release 2', planner: '// release 2' } });
});

test('updates: an update never saves files from the version before', async use => {
  const p = await use(open({ worker: true }));
  p.srv.release = 1; await p.load(); await installed(p, 'stepwise-r1');
  p.srv.release = 2; await update(p);
  const c = await installed(p, 'stepwise-r2');
  assert.deepEqual([c['stepwise-r2'].app, c['stepwise-r2'].planner], ['// release 2', '// release 2']);
});

test('updates: opening the app gets the newest files, and it still opens offline', async use => {
  const p = await use(open({ worker: true }));
  p.srv.release = 1; await p.load(); await installed(p, 'stepwise-r1');
  await p.load(); // now the worker answers for the page
  p.srv.release = 2;
  assert.equal(await p.run(async () => (await (await fetch('/app.js')).text()).split('\n')[0]), '// release 2');
  await update(p); await installed(p, 'stepwise-r2');
  p.srv.gone = true;
  await p.load();
  assert.match(await p.run(() => T.q('#view').innerText), /Stepwise/);
  assert.equal(await p.run(() => typeof Stepwise.go), 'function');
});

test('spending: deleting an entry deletes that one, and Undo brings it back', async use => {
  const p = await use(app());
  const r = await p.run(async d => {
    const ents = () => Stepwise.S.habits.find(h => h.id === 'eatout').ents.map(e => e.amt);
    const add = async v => { Stepwise.run('spendAdd', { h: 'eatout' }); T.q('#sp-amt').value = v; T.q('#sp-day').value = d; await T.tap('#sp-ok'); await T.wait(260); };
    await add('12'); await add('40'); await add('40'); await add('7'); Stepwise.run('openHabit', { h: 'eatout' });
    const row = n => [...document.querySelectorAll('[data-act=spendDel]')].filter(b => b.parentElement.innerText.includes(n))[0];
    row('$40.00').click(); const a = ents().sort((x, y) => x - y);
    T.q('[data-act=toastAct]').click(); const b = ents().sort((x, y) => x - y);
    row('$7.00').click(); return { a, b, c: ents().sort((x, y) => x - y) };
  }, day(3));
  assert.deepEqual(r, { a: [7, 12, 40], b: [7, 12, 40, 40], c: [12, 40, 40] });
});

test('logging: spending saved after a reminder button was tapped is kept', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    Stepwise.run('spendAdd', { h: 'eatout' }); T.q('#sp-amt').value = '7';
    await T.fromWorker('state', s => { s.habits[2].days['2026-01-05'] = 1; });
    await T.tap('#sp-ok'); await T.wait(300); const saved = await T.disk('state');
    // Undo still finds the entry after one more change from outside.
    await T.fromWorker('state', s => { s.habits[2].days['2026-01-06'] = 1; });
    T.q('[data-act=toastAct]').click(); await T.wait(200); const undone = await T.disk('state');
    return { ents: saved.habits[0].ents.map(e => e.amt), days: Object.keys(undone.habits[2].days).length, undone: undone.habits[0].ents.length };
  });
  assert.deepEqual(r, { ents: [7], days: 2, undone: 0 });
});

test('logging: "Add several" saved after a reminder button was tapped is kept', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    Stepwise.run('openHabit', { h: 'vape' }); const b = T.q('#view [data-act=addMany], #view [data-act=logMany]') || [...document.querySelectorAll('#view button')].find(x => /several/i.test(x.innerText)); b.click();
    T.q('#nm').value = 3; await T.fromWorker('state', s => { s.habits[2].days['2026-01-05'] = 1; });
    await T.tap('#nm-ok'); await T.wait(300); const s = await T.disk('state');
    return { n: s.habits[1].ts.length, day: s.habits[2].days['2026-01-05'] };
  });
  assert.deepEqual(r, { n: 3, day: 1 });
});

/* ---------- run ---------- */
let failed = 0;
const t0 = Date.now(), queue = tests.slice(), done = new Map();
async function worker() {
  for (let t; (t = queue.shift());) {
    const pages = [];
    const use = async x => { const p = await x; pages.push(p); return p; };
    let timer; const at = Date.now();
    try {
      await Promise.race([t.fn(use), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('Took longer than 45 seconds')), 45000); })]);
      done.set(t, null);
    } catch (e) { failed++; done.set(t, e); }
    clearTimeout(timer); t.s = ((Date.now() - at) / 1000).toFixed(1);
    for (const p of pages) await p.close();
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
for (const t of tests) { const e = done.get(t); console.log(e ? `  FAIL ${t.name}\n       ${String(e.message).split('\n').slice(0, 12).join('\n       ')}` : `  ok   ${t.name} (${t.s} s)`); }
console.log(`\n${tests.length - failed} passed, ${failed} failed (${((Date.now() - t0) / 1000).toFixed(1)} s) in ${ROOT}`);
const gone = new Promise(r => browser.on('exit', r));
await cdp('Browser.close').catch(() => {});
await Promise.race([gone, sleep(5000)]);
await sleep(300);
try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* the system clears its temp folder */ }
process.exit(failed ? 1 : 0);
