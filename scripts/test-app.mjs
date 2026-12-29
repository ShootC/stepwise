#!/usr/bin/env node
/* Data-safety and right-result tests. Runs the real app in a headless Edge or Chrome with made-up data: real IndexedDB, real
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
    T.away(6); await T.wait(300); // locked now; a lesson's question can still be answered
    Stepwise.journal.write({}); const ta = T.q('#j-text'); ta.value = 'Do not lose me'; ta.dispatchEvent(new Event('input', { bubbles: true })); await T.tap('#j-ok');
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
    T.away(6); await T.sheetPass('pass-1'); await T.tap('#j-ok'); await T.wait(400);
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

/* ---------- right results (v29) ---------- */
// Stops the app's clock at a set time and lets it run from there. T.skew and T.away still move it.
const at = (p, iso) => p.before(`{ const R = Date, off = ${new Date(iso).getTime()} - R.now(); window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } }; }`);
const plus = (k, n) => { const d = new Date(k + 'T12:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const WED = '2026-06-17T12:00'; // a Wednesday
async function appAt(iso, s, j, opts) { const p = await open(opts); await at(p, iso); await p.seed(Object.assign({ v: 2, setupDone: true, news: 2, resetHour: 4 }, s), j || journal()); await p.load(); return p; }
const build = (o = {}) => Object.assign({ id: 'read', tpl: 'buildOther', kind: 'build', type: 'min', name: 'Reading', unit: 'min', units: 'min', quick: 10, created: '2026-01-05', days: {},
  plans: [{ start: '2026-01-05', from: 20, to: 20, step: 0, every: 14, perWeek: 2, grow: 'goal', goal: 20 }] }, o);
const plan = (start, dows, o = {}) => Object.assign({ on: true, start, auto: false, tpl: [{ from: start, slots: dows.map(d => ({ id: 's' + d, h: 'read', dow: d, part: 'eve' })), spots: [] }], weeks: {}, opt: { read: { ask: false } }, synced: start }, o);
const streakOf = p => p.run(() => Stepwise.calc.buildStreak(Stepwise.H('read')));
const confirm = p => p.run(async () => { await T.tap('#cm-ok'); await T.wait(300); });

test('streaks: turning the week plan off and on again changes no streak', async use => {
  const h = build(), pl = plan('2026-04-06', [0, 3]);
  // Ten weeks: the full version on Mondays, the short one on Thursdays, and in one week Thursday was let go.
  for (let i = 0; i < 10; i++) { const m = plus('2026-04-06', 7 * i); h.days[m] = 20; if (i !== 4) h.days[plus(m, 3)] = 5; else pl.weeks[m] = { gone: ['s3'], short: [], mv: {}, part: {} }; }
  h.days['2026-06-15'] = 20;
  const p = await use(appAt(WED, { habits: [h], planner: pl })), was = await streakOf(p);
  assert.deepEqual(was, { n: 10, unit: 'week' });
  await p.run(() => Stepwise.run('plOff')); await confirm(p);
  assert.deepEqual(await streakOf(p), was, 'after turning it off');
  await p.load();
  assert.deepEqual(await streakOf(p), was, 'after opening the app again');
  // Three weeks without a plan: a short day is only a short day then. Turning the plan back on doesn't rewrite them.
  const off = await p.run(async () => { T.skew += 21 * 864e5; const h = Stepwise.H('read'); ['2026-06-18', '2026-06-22', '2026-06-25', '2026-06-29', '2026-07-02'].forEach((k, i) => { h.days[k] = i === 2 ? 5 : 20; }); Stepwise.save(); return Stepwise.calc.buildStreak(h); });
  await p.run(async () => { Stepwise.run('plEdit', { from: 'today' }); Stepwise.run('plSave'); await T.wait(200); });
  assert.equal((await p.run(() => Stepwise.S.planner.on)), true);
  assert.deepEqual(await streakOf(p), off, 'after turning it on again');
});

test('streaks: taking a habit out of the week plan keeps its streak', async use => {
  const h = build(), pl = plan('2026-04-06', [0, 3]);
  for (let i = 0; i < 10; i++) { const m = plus('2026-04-06', 7 * i); h.days[m] = 20; h.days[plus(m, 3)] = 5; }
  pl.tpl.push({ from: '2026-06-16', slots: [{ id: 'x', h: 'walk', dow: 1, part: 'am' }], spots: [] });
  const p = await use(appAt(WED, { habits: [h, build({ id: 'walk', name: 'Walk' })], planner: pl }));
  assert.deepEqual(await streakOf(p), { n: 10, unit: 'week' });
});

test('streaks: days let go on a daily habit neither add nor break', async use => {
  const h = build({ plans: [{ start: '2026-05-04', from: 20, to: 20, step: 0, every: 14, perWeek: 7, grow: 'goal', goal: 20 }] });
  const pl = plan('2026-05-04', [0, 1, 2, 3, 4, 5, 6], { weeks: { '2026-06-08': { gone: ['s3', 's4', 's5'], short: [], mv: {}, part: {} } } });
  for (let k = '2026-06-01'; k < '2026-06-17'; k = plus(k, 1)) if (!['2026-06-11', '2026-06-12', '2026-06-13'].includes(k)) h.days[k] = 20;
  const p = await use(appAt(WED, { habits: [h], planner: pl }));
  assert.deepEqual(await streakOf(p), { n: 13, unit: 'day' });
  // Two days missed without letting them go still end it.
  await p.run(() => { delete Stepwise.H('read').days['2026-06-09']; delete Stepwise.H('read').days['2026-06-10']; Stepwise.save(); });
  assert.deepEqual(await streakOf(p), { n: 3, unit: 'day' });
});

test('streaks: a week plan streak goes on past 12 weeks', async use => {
  const h = build(), pl = plan('2026-01-05', [0, 3]);
  // Every week: Monday's block moved to Tuesday and done as a short version, Thursday let go.
  for (let i = 0; i < 23; i++) { const m = plus('2026-01-05', 7 * i); h.days[plus(m, 1)] = 5; pl.weeks[m] = { gone: ['s3'], short: ['s0'], mv: { s0: { day: plus(m, 1), part: 'eve', n: 1, at: m, from: m, seen: true, did: false } }, part: {} }; }
  const p = await use(appAt(WED, { habits: [h], planner: pl }));
  await p.run(async () => { Stepwise.go('today'); Stepwise.save(); await T.wait(300); });
  await p.load();
  assert.deepEqual(await streakOf(p), { n: 23, unit: 'week' });
});

// The real worker code, run in the page on the app's own database. Taps a notification's button, or shows one.
const WORKER = `window.W = (async () => {
  const on = {}, sent = [], shown = [], opened = [];
  const self = { addEventListener: (k, f) => { on[k] = f; }, location, registration: { scope: location.origin + '/', showNotification: async (t, o) => { shown.push({ t, ...o }); } }, clients: { matchAll: async () => [], openWindow: async u => { opened.push(u); } }, skipWaiting() {} };
  const net = async (u, o) => { if (!/127.0.0.1:9\\//.test(u)) return fetch(u, o); sent.push({ to: u.split('/').pop(), ...JSON.parse(o.body) }); return new Response('{}'); };
  new Function('self', 'fetch', await (await fetch('/sw.js')).text())(self, net);
  const fire = async (k, e) => { let w; on[k]({ waitUntil: p => { w = p; }, ...e }); await w; await T.wait(100); };
  return { sent, shown, opened, tap: (r, at, action) => fire('notificationclick', { action, notification: { close() {}, data: { r, at, url: './' } } }), push: (r, at) => fire('push', { data: { json: () => ({ r, at }) } }) };
})();`;
const PUSH = rems => ({ id: 'dev', token: 'tok', server: 'http://127.0.0.1:9', goals: { read: 20 }, sent: JSON.stringify([rems, {}, 'UTC', 4, 'https://push.example']), endpoint: 'https://push.example', at: 0, err: null });
async function notes(iso, s, push) {
  const p = await appAt(iso, s);
  await p.run(async pu => { await Stepwise.db.set('push', pu); }, push);
  await p.load();
  // The app passes on what finishes each habit's week when it opens (a version before v29 doesn't).
  await p.run(async () => { for (let i = 0; i < 120 && !((await T.disk('push')) || {}).weeks; i++) await T.wait(25); });
  await p.run(`async () => { ${WORKER} await window.W; }`);
  return p;
}
const ms = iso => new Date(iso).getTime();

test('reminders: Done on yesterday\'s reminder logs yesterday', async use => {
  const p = await use(notes('2026-06-17T08:00', { habits: [build({ type: 'check', days: {} }), build({ id: 'walk', name: 'Walk', days: { '2026-06-16': 5 } })] }, PUSH([])));
  const r = await p.run(async (late, now) => { const w = await window.W; await w.tap('h:read', late, 'done'); await w.tap('h:walk', late, 'add'); const a = (await T.disk('state')).habits.map(h => h.days); await w.tap('h:read@420', now, 'done'); return [a, (await T.disk('state')).habits[0].days]; }, ms('2026-06-16T21:00'), ms('2026-06-17T07:00'));
  assert.deepEqual(r, [[{ '2026-06-16': 1 }, { '2026-06-16': 15 }], { '2026-06-16': 1, '2026-06-17': 1 }]);
});

test('reminders: a reminder that arrives the next day says which day it is about', async use => {
  const p = await use(notes('2026-06-17T08:00', { habits: [build({ days: { '2026-06-17': 20 }, remind: { t: '21:00', days: [0, 1, 2, 3, 4, 5, 6] } })] }, PUSH([])));
  const r = await p.run(async (late, now) => { const w = await window.W; await w.push('h:read', late); await w.push('h:read', now); return w.shown.map(n => [n.body, n.actions.length]); }, ms('2026-06-16T21:00'), ms('2026-06-17T07:30'));
  assert.match(r[0][0], /Tuesday/); assert.doesNotMatch(r[0][0], /today/i); assert.equal(r[0][1], 2);
  assert.match(r[1][0], /Done for today/);
});

test('reminders: clocking out from yesterday\'s reminder doesn\'t clock out today', async use => {
  const h = { id: 'work', tpl: 'work', kind: 'clock', name: 'Work', created: '2026-01-05', workdays: [1, 2, 3, 4, 5], days: {}, plans: [{ start: '2026-01-05', from: 1080, to: 1080, step: 0, every: 7 }] };
  const p = await use(notes('2026-06-17T08:00', { habits: [h] }, PUSH([])));
  const r = await p.run(async (late, now) => { const w = await window.W; await w.tap('c:work', late, 'clockout'); const a = Object.keys((await T.disk('state')).habits[0].days); const o = w.opened.length; await w.tap('c:work', now, 'clockout'); return [a, o, Object.keys((await T.disk('state')).habits[0].days)]; }, ms('2026-06-16T17:30'), ms('2026-06-17T07:30'));
  assert.deepEqual(r, [[], 1, ['2026-06-17']]);
});

test('reminders: Done from a reminder that meets the weekly goal stops the rest of that week', async use => {
  const rems = [{ r: 'ci', t: 1260, d: 127 }, { r: 'h:read@600', t: 600, d: 127 }, { r: 'h:read@1200', t: 1200, d: 127 }];
  const go = async days => {
    const p = await use(notes(WED, { habits: [build({ quick: 20, days, remind: { t: '10:00', times: ['10:00', '20:00'], days: [0, 1, 2, 3, 4, 5, 6] } })] }, PUSH(rems)));
    return p.run(async now => { const w = await window.W; await w.tap('h:read@600', now, 'add'); const s = w.sent.filter(x => x.to === 'sync').pop(); T.skew += 864e5; await w.push('h:read@600', Date.now()); return { rems: s && s.rems.length, done: s && s.done, body: w.shown.pop().body }; }, ms('2026-06-17T11:00'));
  };
  const met = await go({ '2026-06-15': 20 });
  assert.deepEqual(met.done, { 'h:read@600': '2026-06-21', 'h:read@1200': '2026-06-21' });
  assert.equal(met.rems, 3); assert.match(met.body, /goal.*week|week.*goal/i);
  const not = await go({});
  assert.deepEqual(not.done, { 'h:read@600': '2026-06-17', 'h:read@1200': '2026-06-17' }, 'only today is done');
  assert.doesNotMatch(not.body, /week/i);
});

test('weekly review: after midnight on Monday it is still about the week that just ended', async use => {
  for (const [now, week] of [['2026-06-22T01:00', 'Jun 15'], ['2026-06-22T09:00', 'Jun 15'], ['2026-06-19T01:00', 'Jun 8'], ['2026-06-19T09:00', 'Jun 15']]) {
    const p = await use(appAt(now, { habits: [build()] }));
    const r = await p.run(async () => { Stepwise.run('reviewStart'); return T.q('#view .eyebrow').innerText; });
    assert.match(r, new RegExp(week, 'i'), `${now}: ${r}`);
  }
});

const cut = o => Object.assign({ id: 'soda', tpl: 'cutOther', kind: 'cut', name: 'Soda', unit: 'soda', units: 'sodas', created: '2026-06-01', baseline: 5, phase: 'plan', money: { kind: 'each', price: 2, tax: 0 }, ts: [], plans: [{ start: '2026-06-01', level: 5, target: 0, mode: 'date', quitDate: '2026-06-01', holds: [] }] }, o);
test('archived: time in the archive is not success, money saved or time free', async use => {
  const spend = { id: 'out', tpl: 'eatout', kind: 'spend', name: 'Eating out', created: '2026-06-01', baseline: 70, plans: [{ start: '2026-06-01', from: 70, to: 70, step: 0, every: 14 }], ents: [] };
  const p = await use(appAt(WED, { habits: [cut(), spend] }));
  const nums = () => p.run(() => { const C = Stepwise.calc, h = Stepwise.H('soda'), t = Stepwise.today(); return { saved: C.savings(h).money, days: C.cutStreak(h).total, streak: C.cutStreak(h).cur, spend: Math.round(C.spendSavings(Stepwise.H('out'))), month: Math.round(Stepwise.progress.savedByDay('2026-06-01', t).reduce((s, x) => s + x[1], 0)) }; });
  const was = await nums();
  assert.deepEqual(was, { saved: 160, days: 16, streak: 16, spend: 160, month: 320 });
  for (const id of ['soda', 'out']) { await p.run(h => Stepwise.run('archive', { h }), id); await confirm(p); }
  await p.run(() => { T.skew += 60 * 864e5; Stepwise.run('unarchive', { h: 'soda' }); Stepwise.run('unarchive', { h: 'out' }); });
  assert.deepEqual(await nums(), was, 'restored 60 days later');
  const free = await p.run(() => (Date.now() - Stepwise.calc.quitSince(Stepwise.H('soda'))) / 864e5);
  assert.ok(free < 1.1, `free for ${free} days`);
  await p.load(); await p.run(() => { T.skew += 62 * 864e5; });
  const later = await nums();
  assert.deepEqual([later.saved, later.days, later.streak], [180, 18, 18], 'and it counts again from then on');
  const ms = await p.run(() => Stepwise.progress.reachedIn('2026-06-01', '2026-12-31').map(m => m.x).filter(x => /free/i.test(x)));
  assert.ok(!ms.some(x => /month|30 days/i.test(x)), String(ms));
});

test('journal: an open entry closes when the journal locks itself', async use => {
  const p = await use(app());
  const r = await p.run(async k => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); const out = [];
    const see = async f => { f(); await T.wait(60); const a = /My secret/.test(T.q('#modal-root').innerHTML); T.away(6); await T.wait(400); const b = /My secret/.test(document.body.innerHTML); await T.unlock('pass-1'); out.push([a, b]); };
    await see(() => Stepwise.run('jOpen', { id: 'j1' }));
    await see(() => Stepwise.run('dayOpen', { k }));
    // A quick look at another app doesn't close anything.
    Stepwise.run('jOpen', { id: 'j1' }); T.away(2); await T.wait(300); out.push(/My secret/.test(T.sheet()));
    // Deleting with the question still open: asks for the passcode, and only then deletes.
    T.q('#jv-del').click(); await T.wait(50); T.away(6); await T.wait(300);
    const ok = T.q('#cm-ok'); if (ok) { ok.click(); await T.wait(300); } if (T.q('#jp-in')) await T.sheetPass('pass-1'); else await T.unlock('pass-1');
    await T.wait(300); Stepwise.go('journal'); out.push(T.texts().includes('Second entry')); return out;
  }, keyOf(Date.now() - 1000));
  assert.deepEqual(r, [[true, false], [true, false], true, true]);
});

test('journal: a half-written entry is hidden by the auto-lock and comes back after unlocking', async use => {
  const p = await use(app());
  const r = await p.run(async () => {
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode');
    const type = v => { const ta = T.q('#j-text'); ta.value = v; ta.dispatchEvent(new Event('input', { bubbles: true })); }, seen = v => document.body.innerHTML.includes(v) || [...document.querySelectorAll('textarea')].some(x => x.value.includes(v));
    Stepwise.run('jFree'); type('Half a thought'); T.away(6); await T.wait(400); const hidden = !seen('Half a thought');
    const asked = !!T.q('#jp-in'); Stepwise.closeModal(); await T.wait(300); const note = /not finished|unfinished/i.test(T.q('#view').innerText);
    await T.unlock('pass-1'); await T.until(() => T.q('#j-text'), 'the editor'); const back = T.q('#j-text').value;
    type('Half a thought, finished'); await T.tap('#j-ok'); await T.wait(300);
    return { hidden, asked, note, back, texts: T.texts(), plain: JSON.stringify([await T.disk('journal'), { ...localStorage }]).includes('Half a') };
  });
  assert.deepEqual([r.hidden, r.asked, r.note, r.back, r.plain], [true, true, true, 'Half a thought', false]);
  assert.equal(r.texts.filter(t => t === 'Half a thought, finished').length, 1);
});

const snapsOf = `new Promise(res => { const r = indexedDB.open('stepwise'); r.onsuccess = () => { const g = r.result.transaction('snaps').objectStore('snaps').getAll(); g.onsuccess = () => { r.result.close(); res(g.result); }; }; })`;
test('journal: setting a passcode also locks the journal in the copies on this phone', async use => {
  const p = await use(app());
  const r = await p.run(`async () => {
    const all = () => ${snapsOf}; await T.until(async () => (await all()).length >= 1, 'a daily copy');
    const plain = async () => (await all()).filter(s => JSON.stringify(s).includes('My secret')).length, before = await plain(), n = (await all()).length;
    await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); await T.until(async () => !(await plain()), 'the copies to be locked');
    const after = (await all()).length, id = (await all())[0].id;
    // Going back to that copy still works, with the same passcode.
    Stepwise.run('snapPick', { id }); await T.wait(300); const ok = T.q('#cm-ok'); if (ok) ok.click(); await T.wait(900);
    const opened = await T.unlock('pass-1'); return { before, n, after, opened, texts: T.texts() };
  }`);
  assert.ok(r.before >= 1); assert.equal(r.after, r.n, 'no copy is deleted'); assert.ok(r.opened);
  assert.deepEqual(r.texts, TEXTS);
});

test('journal: copies left open by an earlier version are locked at the next unlock', async use => {
  const p = await use(app());
  await p.run(async () => { await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); await T.wait(500); });
  await p.run(`async () => { await new Promise(res => { const r = indexedDB.open('stepwise'); r.onsuccess = () => { const t = r.result.transaction(['snaps', 'kv'], 'readwrite'), g = t.objectStore('kv').get('snapIndex'); g.onsuccess = () => { t.objectStore('kv').put([...(g.result || []), { id: 'reset:5', kind: 'reset', day: '2026-01-01', t: 5, info: {} }], 'snapIndex'); t.objectStore('snaps').put({ id: 'reset:5', data: { v: 2, setupDone: true, habits: [], extras: { journal: { v: 1, enc: false, entries: [{ id: 'o', t: 5, text: 'Old secret' }] } } } }); }; t.oncomplete = () => { r.result.close(); res(); }; }; }); }`);
  await p.load();
  const r = await p.run(`async () => { const all = () => ${snapsOf}; const has = async () => JSON.stringify(await all()).includes('Old secret'); const was = await has(); await T.unlock('pass-1'); await T.until(async () => !(await has()), 'the old copy to be locked'); return [was, (await all()).some(s => s.id === 'reset:5' && s.data.setupDone && s.data.extras.journal.enc)]; }`);
  assert.deepEqual(r, [true, true]);
});

const typeIn = (p, sel, v) => p.run(async (s, x) => { const el = T.q(s); el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); await T.wait(60); }, sel, v);
test('reviews: weekly answers are still there after leaving or closing the app', async use => {
  const p = await use(appAt('2026-06-21T12:00', { habits: [build()] }));
  await p.run(async () => { Stepwise.run('reviewStart'); await T.tap('[data-act=rvNext]'); });
  await typeIn(p, '[data-rv=well]', 'Walked every day');
  const left = await p.run(async () => { Stepwise.go('today'); Stepwise.run('reviewStart'); return (T.q('[data-rv=well]') || {}).value; });
  assert.equal(left, 'Walked every day', 'after going to another screen');
  await p.load();
  const back = await p.run(async () => { Stepwise.run('reviewStart'); const v = (T.q('[data-rv=well]') || {}).value; for (let i = 0; i < 8 && !/Review done/.test(T.q('#view').innerText); i++) { await T.tap('[data-act=rvNext]'); await T.wait(100); }
    await T.wait(200); const kept = (await T.disk('journal')).entries.some(e => JSON.stringify(e).includes('Walked every day')); Stepwise.run('rvExit'); Stepwise.run('reviewStart'); return { v, kept, fresh: /Your week/.test(T.q('#view').innerText), drafts: JSON.stringify(await T.disk('drafts') || '').includes('Walked') }; });
  assert.deepEqual(back, { v: 'Walked every day', kept: true, fresh: true, drafts: false });
});

test('reviews: with a journal passcode, unfinished answers are never saved unlocked', async use => {
  const p = await use(appAt('2026-06-21T12:00', { habits: [build()] }));
  const disk = () => p.run(`async () => JSON.stringify([await T.disk('drafts') || null, await T.disk('state'), { ...localStorage }, await ${snapsOf}])`);
  await p.run(async () => { Stepwise.run('reviewStart'); await T.tap('[data-act=rvNext]'); });
  await typeIn(p, '[data-rv=well]', 'Private thing');
  await p.run(async () => { await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); await T.wait(300); });
  assert.ok(!(await disk()).includes('Private thing'), 'after setting a passcode');
  await p.run(async () => { Stepwise.run('reviewStart'); });
  await typeIn(p, '[data-rv=hard]', 'Another private thing');
  assert.ok(!/rivate thing/.test(await disk()));
  const v = await p.run(async () => { Stepwise.go('today'); Stepwise.run('reviewStart'); return [T.q('[data-rv=well]').value, T.q('[data-rv=hard]').value]; });
  assert.deepEqual(v, ['Private thing', 'Another private thing']);
});

test('reviews: monthly answers are still there after leaving or closing the app', async use => {
  const p = await use(appAt('2026-06-03T12:00', { habits: [build()] }));
  const toText = () => p.run(async () => { Stepwise.run('mrStart'); for (let i = 0; i < 8 && !T.q('[data-mr=proud]'); i++) { if (T.q('[data-act=mrWbSkip]')) await T.tap('[data-act=mrWbSkip]'); else await T.tap('[data-act=mrNext]'); } return T.q('[data-mr=proud]').value; });
  assert.equal(await toText(), '');
  await typeIn(p, '[data-mr=proud]', 'Kept going');
  await p.run(() => Stepwise.go('today'));
  assert.equal(await p.run(() => { Stepwise.run('mrStart'); return (T.q('[data-mr=proud]') || {}).value; }), 'Kept going');
  await p.load();
  assert.equal(await p.run(() => { Stepwise.run('mrStart'); return (T.q('[data-mr=proud]') || {}).value; }), 'Kept going');
});

test('streaks: what was done or let go today still counts after changing the plan today', async use => {
  const mk = () => { const h = build(), pl = plan('2026-04-06', [0, 2]); for (let i = 0; i < 10; i++) { const m = plus('2026-04-06', 7 * i); h.days[m] = 20; h.days[plus(m, 2)] = 20; } h.days['2026-06-15'] = 20; h.days['2026-06-17'] = 5; return { habits: [h, build({ id: 'walk', name: 'Walk' })], planner: pl }; };
  const next = p => p.run(() => { T.skew += 7 * 864e5; Stepwise.save(); return Stepwise.calc.buildStreak(Stepwise.H('read')).n; });
  const a = await use(appAt(WED, mk()));
  assert.equal((await streakOf(a)).n, 11);
  await a.run(() => Stepwise.run('plOff')); await confirm(a);
  assert.equal((await streakOf(a)).n, 11, 'turned off'); assert.equal(await next(a), 11, 'a week after turning it off');
  const b = await use(appAt(WED, mk()));
  await b.run(async () => { // out of every day in the editor, with Walk in its place
    Stepwise.run('plEdit', { from: 'today' });
    for (const d of [0, 2]) { Stepwise.run('plCell', { d, p: 'eve' }); await T.wait(40); for (const h of ['read', 'walk']) { await T.tap(`[data-act=plCellH][data-h=${h}]`); } await T.tap('[data-act=plCellDone]'); await T.wait(260); }
    Stepwise.run('plSave'); await T.wait(200);
  });
  assert.deepEqual(await b.run(() => Stepwise.S.planner.tpl.at(-1).slots.map(s => s.h)), ['walk', 'walk']);
  assert.equal((await streakOf(b)).n, 11, 'taken out'); assert.equal(await next(b), 11, 'a week after taking it out');
});

test('reminders: "Going to bed" the next morning opens the app instead', async use => {
  const h = { id: 'sl', tpl: 'sleep', kind: 'sleep', name: 'Sleep', created: '2026-06-01', plans: [], days: {} };
  const p = await use(notes('2026-06-17T08:00', { habits: [h] }, PUSH([])));
  const r = await p.run(async late => { const w = await window.W; await w.tap('h:sl', late, 'bed'); const a = Object.keys((await T.disk('state')).habits[0].days).length; T.skew -= 9 * 36e5; await w.tap('h:sl', late, 'bed'); return [a, w.opened.length, Object.keys((await T.disk('state')).habits[0].days)]; }, ms('2026-06-16T22:30'));
  assert.deepEqual(r, [0, 1, ['2026-06-16']]);
});

test('journal: a half-written lesson answer needs the passcode, and is saved once', async use => {
  const p = await use(app());
  for (const closed of [false, true]) {
    const r = await p.run(async closed => {
      if (!Stepwise.journal.hasPass()) { await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); } await T.wait(300);
      const o = { prompt: 'What now?', ref: 'l' + closed, kind: 'lesson', title: 'Lesson' }, text = 'Half secret ' + closed;
      Stepwise.journal.write(o); const ta = T.q('#j-text'); ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true }));
      if (closed) { Stepwise.closeModal(); await T.wait(260); } T.away(6); await T.wait(300); Stepwise.closeModal(); await T.wait(300);
      Stepwise.journal.write(o); await T.wait(100); const seen = !!T.q('#j-text'), asked = !!T.q('#jp-in');
      if (!asked) return { seen, asked };
      await T.sheetPass('pass-1'); const back = (await T.until(() => T.q('#j-text'), 'the editor')).value; await T.tap('#j-ok'); await T.wait(300);
      Stepwise.run('jLock'); await T.unlock('pass-1'); await T.wait(300);
      return { seen, asked, back: back === text, n: T.texts().filter(t => t.includes(text)).length, open: Stepwise.modalOpen() };
    }, closed);
    assert.deepEqual(r, { seen: false, asked: true, back: true, n: 1, open: false }, `closed first: ${closed}`);
  }
});

test('reviews: unfinished answers need the passcode once the journal has locked', async use => {
  const p = await use(appAt('2026-06-21T12:00', { habits: [build()] }));
  await p.run(async () => { await T.setPass('pass-1'); await T.until(async () => (await T.disk('journal')).enc, 'the passcode'); Stepwise.run('reviewStart'); await T.tap('[data-act=rvNext]'); });
  await typeIn(p, '[data-rv=well]', 'Private thing');
  const r = await p.run(async () => { Stepwise.go('today'); T.away(6); Stepwise.run('reviewStart'); await T.wait(100); const seen = !!T.q('[data-rv=well]'), asked = !!T.q('#jp-in'); if (asked) await T.sheetPass('pass-1'); await T.wait(300); return [seen, asked, (T.q('[data-rv=well]') || {}).value]; });
  assert.deepEqual(r, [false, true, 'Private thing']);
});

test('archived: good habits and budgets pick up where they were', async use => {
  const daily = build({ id: 'd', created: '2026-06-01', plans: [{ start: '2026-06-01', from: 20, to: 20, step: 0, every: 14, perWeek: 7 }] }), weekly = build({ id: 'w', created: '2026-06-01', plans: [{ start: '2026-06-01', from: 20, to: 20, step: 0, every: 14, perWeek: 5 }] });
  const out = { id: 'out', tpl: 'eatout', kind: 'spend', name: 'Eating out', created: '2026-06-01', baseline: 70, plans: [{ start: '2026-06-01', from: 70, to: 70, step: 0, every: 14 }], ents: [{ t: ms('2026-06-15T13:00'), amt: 50 }] };
  for (let k = '2026-06-01'; k < '2026-06-17'; k = plus(k, 1)) { daily.days[k] = 20; weekly.days[k] = 20; }
  const p = await use(appAt(WED, { habits: [daily, weekly, out] }));
  for (const id of ['d', 'w', 'out']) { await p.run(h => Stepwise.run('archive', { h }), id); await confirm(p); }
  const r = await p.run(() => { const C = Stepwise.calc; T.skew += 10 * 864e5; ['d', 'w', 'out'].forEach(h => Stepwise.run('unarchive', { h })); Stepwise.H('d').days['2026-06-27'] = 20; ['2026-06-27', '2026-06-28'].forEach(k => { Stepwise.H('w').days[k] = 20; }); Stepwise.save(); T.skew += 2 * 864e5;
    return { daily: C.buildStreak(Stepwise.H('d')).n, weekly: C.buildStreak(Stepwise.H('w')).n, week: C.spendWeek(Stepwise.H('out'), '2026-06-15').budget }; });
  // Monday 29 June. Two days of the week of 15 June and two of the week of 22 June weren't in the archive.
  assert.deepEqual(r, { daily: 17, weekly: 4, week: 20 });
});

/* ---------- limits that adapt (v30) ---------- */
// Vape: 21 a day from 1 June, 14 from 15 June. counts: { day: how many }.
const logs = counts => Object.entries(counts).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => ms(k + 'T12:00') + i * 1000));
const span = (from, cs) => Object.fromEntries(cs.map((c, i) => [plus(from, i), c]));
const vape = (counts, o = {}) => Object.assign({ id: 'vape', tpl: 'vape', kind: 'cut', name: 'Vape', created: '2026-06-01', baseline: 40, plans: [{ start: '2026-06-01', level: 28, target: 0, mode: 'amount', amount: 7, every: 14, holds: [] }], ts: logs(counts) }, o);
const drinks = (counts, o = {}) => Object.assign({ id: 'drinks', tpl: 'drinks', kind: 'cut', name: 'Drinks', created: '2026-06-01', baseline: 0, plans: [{ start: '2026-06-01', mode: 'days', level: 3, target: 0, every: 7, holds: [] }], ts: logs(counts) }, o);
const lim = (p, k, h = 'vape') => p.run((h, k) => Stepwise.limitFor(Stepwise.H(h), k || Stepwise.today()), h, k || '');
const text = (p, s = '#view') => p.run(s => T.q(s).innerText.replace(/\s+/g, ' '), s);
const nextDays = (p, n) => p.run(n => { T.skew += n * 864e5; Stepwise.render(); }, n);
// Adds n logs a day for some days, moves the clock past them, and has the app count again.
const puffs = (p, n, days = 1, skip = 0) => p.run((n, days, skip) => { const h = Stepwise.H('vape'); for (let d = 0; d < days; d++) for (let i = 0; i < n; i++) h.ts.push(Date.now() - 6e4 + d * 864e5 + i); T.skew += skip * 864e5 + 1000; Stepwise.run('log', { h: 'vape' }); Stepwise.run('undoCut', { h: 'vape' }); }, n, days, skip);
const TUE = '2026-06-23T12:00';

test('vape: eases off after a hard week, says why, and Undo brings the limit back', async use => {
  const p = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [20, 20, 20, 20, 14, 14, 14]))] }));
  assert.equal(await lim(p), 17);
  assert.deepEqual([await lim(p, '2026-06-14'), await lim(p, '2026-06-22')], [21, 14], 'past days keep their limits');
  assert.match(await text(p), /limit went up to 17.*4 of the last 7 days/i);
  assert.equal((await p.run(() => T.disk('state'))).habits[0].plans.length, 2);
  await p.run(() => T.tap('[data-act=limUndo]'));
  assert.equal(await lim(p), 14); assert.doesNotMatch(await text(p), /went up to/);
  await nextDays(p, 1); assert.equal(await lim(p), 14, 'left alone for a week after Undo');
});
test('vape: drops a little after a good week, once a week at most, and only for logged days', async use => {
  const good = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [14, 13, 14, 12, 14, 30, 14]))] }));
  assert.equal(await lim(good), 13);
  await puffs(good, 5, 6, 6);
  assert.equal(await lim(good), 13); await nextDays(good, 1); assert.equal(await lim(good), 12);
  const mixed = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [14, 14, 14, 14, 20, 20, 20]))] }));
  assert.equal(await lim(mixed), 14);
  const silent = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [14, 14, 14, 14]))] }));
  assert.equal(await lim(silent), 14, 'three days with nothing logged');
  await silent.run(() => T.tap('[data-act=limNone]')); // yesterday: none
  assert.equal(await lim(silent), 13, 'a fifth good day');
});
test('vape: good days at the old limit do not lower the new one', async use => {
  const p = await use(appAt(WED, { habits: [vape(span('2026-06-10', [21, 21, 21, 21, 21, 14, 14]))] }));
  assert.equal(await lim(p), 14);
});
test('vape: stopping by the second line pauses the streak, and past days are not judged again', async use => {
  const p = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [16, 14, 14, 14, 14, 20, 14]))] }));
  const st = () => p.run(() => { const s = Stepwise.calc.cutStreak(Stepwise.H('vape')); return [s.cur, s.best]; });
  assert.equal(await lim(p), 13); assert.equal((await st())[0], 1);
  const add = n => puffs(p, n);
  await add(14); assert.match(await text(p), /1 over\. Stop by 16 and your streak is safe/);
  await nextDays(p, 1); assert.equal((await st())[0], 1, 'paused'); assert.match(await text(p), /caught it/i);
  await add(17); assert.match(await text(p), /stopping now still helps/i);
  assert.equal(await p.run(() => document.querySelectorAll('#view .hc.over, #view .hc .badc').length), 0, 'no red');
  await nextDays(p, 1); assert.equal((await st())[0], 0, 'ended');
});
test('vape: eased off twice in a row suggests help; at 3 it asks for a quit day', async use => {
  const p = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [16, 16, 16, 16, 16, 16, 16]))] }));
  assert.equal(await lim(p), 16); assert.doesNotMatch(await text(p), /QUIT-NOW/);
  await puffs(p, 20, 7, 7);
  assert.equal(await lim(p), 20); assert.match(await text(p), /patches or gum.*1-800-QUIT-NOW/);
  const q = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [3, 3, 3, 3, 3, 3, 3]), { plans: [{ start: '2026-06-10', mode: 'adapt', level: 3, target: 0, every: 7, percent: 10, holds: [], next: '2026-06-17', line: true, quitDate: '' }] })] }));
  assert.equal(await lim(q), 3); assert.match(await text(q), /pick your quit day/i);
  await q.run(async () => { await T.tap('[data-act=limQuit]'); T.q('#lq-in').value = '2026-06-30'; await T.tap('#lq-ok'); });
  assert.deepEqual([await lim(q, '2026-06-29'), await lim(q, '2026-06-30')], [3, 0]);
  await nextDays(q, 7); assert.match(await text(q), /Nicotine-free/);
});
test('vape: a schedule picked by hand stays a schedule, and others only adapt when asked', async use => {
  const caf = vape(span('2026-06-16', [20, 20, 20, 20, 20, 20, 20]), { id: 'caffeine', tpl: 'caffeine', name: 'Caffeine' });
  const p = await use(appAt(TUE, { habits: [caf, vape(span('2026-06-16', [14, 14, 14, 14, 20, 20, 20]))] }));
  assert.equal(await lim(p, '', 'caffeine'), 14);
  await p.run(async () => { Stepwise.run('editPlan', { h: 'vape' }); await T.tap('[data-act=dset][data-f=mode][data-v=date]'); await T.tap('[data-act=savePlan]'); Stepwise.render(); });
  assert.equal(await p.run(() => Stepwise.H('vape').plans.at(-1).mode), 'date');
  await p.run(async () => { await T.wait(300); Stepwise.run('editPlan', { h: 'caffeine' }); await T.tap('[data-act=dset][data-f=mode][data-v=adapt]'); await T.tap('[data-act=savePlan]'); });
  assert.deepEqual(await p.run(() => { const x = Stepwise.H('caffeine').plans.at(-1); return [x.mode, x.level]; }), ['adapt', 14]);
});
test('drinks: sober weekdays, up to 3 on Friday and Saturday, and 4 AM ends the night', async use => {
  const p = await use(appAt('2026-06-19T19:00', { habits: [drinks(span('2026-06-12', [3, 2]))] }));
  assert.deepEqual(await p.run(() => ['15', '16', '17', '18', '19', '20', '21'].map(d => Stepwise.limitFor(Stepwise.H('drinks'), '2026-06-' + d))), [0, 0, 0, 0, 3, 3, 0]);
  assert.match(await text(p), /up to 3/i); assert.doesNotMatch(await text(p), /Free since|Quit/);
  assert.equal(await p.run(() => Stepwise.calc.cutStreak(Stepwise.H('drinks')).cur), 18);
  for (let i = 0; i < 3; i++) await p.run(async () => { T.skew += 1000; await T.tap('.plus[data-h=drinks]'); });
  assert.match(await text(p), /That's your 3\. Done for tonight/);
  await p.run(() => { T.skew += 7 * 36e5; Stepwise.render(); }); // 2 AM: still Friday night
  assert.match(await text(p), /Done for tonight/);
});
test('drinks: a drink on a sober day is a slip, not the end of quitting', async use => {
  const p = await use(appAt(WED, { habits: [drinks({ '2026-06-12': 3 })] }));
  assert.match(await text(p), /Sober day/);
  await p.run(async () => { await T.tap('[data-act=slip]'); await T.wait(100); });
  const t = await text(p); assert.match(t, /sober day/i); assert.match(t, /stop at one/i); assert.doesNotMatch(t, /quit/i);
  await p.run(() => { Stepwise.go('habits'); }); assert.doesNotMatch(await text(p), /Free since/);
});
test('drinks: Sunday can replace a sober Friday or Saturday, chosen by noon', async use => {
  const at = async (iso, counts) => { const p = await use(appAt(iso, { habits: [drinks(counts)] })); return [p, await p.run(() => !!T.q('[data-act=limSunday]'))]; };
  assert.equal((await at('2026-06-21T10:00', { '2026-06-19': 2, '2026-06-20': 1 }))[1], false, 'both used');
  assert.equal((await at('2026-06-21T12:30', { '2026-06-19': 2 }))[1], false, 'after noon');
  const [p, can] = await at('2026-06-21T10:00', { '2026-06-19': 2 });
  assert.equal(can, true); assert.equal(await lim(p, '', 'drinks'), 0);
  await p.run(() => T.tap('[data-act=limSunday]')); assert.equal(await lim(p, '', 'drinks'), 3);
  await p.run(async () => { Stepwise.run('fixDay', { h: 'drinks', k: '2026-06-20' }); T.q('#modal-root input').value = '1'; await T.tap('#modal-root .primary'); });
  assert.equal(await lim(p, '', 'drinks'), 0, 'never three drinking days');
  assert.equal(await lim(p, '2026-06-28', 'drinks'), 0, 'next Sunday is sober again');
});
test('drinks: setup asks first, puts the doctor before a risky plan, and saves no answers', async use => {
  const old = drinks({}, { baseline: 4, plans: [{ start: '2026-06-01', level: 4, target: 1, mode: 'amount', amount: 1, every: 7, holds: [] }] });
  const p = await use(appAt(WED, { habits: [old] }));
  const pick = (f, v) => p.run((f, v) => T.tap(`#modal-root [data-act=dset][data-f=${f}][data-v="${v}"]`), f, v);
  await p.run(() => T.tap('[data-act=limDrinks]'));
  await p.run(() => T.tap('[data-act=savePlan]')); assert.equal(await p.run(() => Stepwise.H('drinks').plans.length), 1, 'not without answers');
  await pick('dqOften', 5); await pick('dqMost', 1); await pick('dqIll', 'no');
  assert.match(await p.run(() => T.sheet()), /doctor/i); assert.match(await p.run(() => T.sheet()), /seizure/i);
  await p.run(() => T.tap('[data-act=savePlan]')); assert.equal(await p.run(() => Stepwise.H('drinks').plans.length), 1, 'not while it is risky');
  assert.ok(await p.run(() => !!T.q('#modal-root [data-act=dset][data-f=mode][data-v=amount]')), 'stepping down is offered');
  await pick('dqOften', 0); await p.run(async () => { await T.tap('[data-act=savePlan]'); await T.wait(300); });
  assert.deepEqual([await lim(p, '2026-06-18', 'drinks'), await lim(p, '2026-06-19', 'drinks')], [0, 3]);
  assert.doesNotMatch(JSON.stringify(await p.run(() => T.disk('state'))), /dq|Often|Ill/);
});
test('limits: every screen opens with adapting limits and drinking days', async use => {
  for (const iso of [TUE, '2026-06-19T19:00', '2026-06-21T10:00']) {
    const p = await use(appAt(iso, { habits: [vape(span('2026-06-12', [16, 14, 0, 14, 20, 20, 20, 20, 14, 14, 14])), drinks({ '2026-06-12': 3, '2026-06-16': 1 })] }));
    const bad = await p.run(async () => {
      const out = [], errs = []; window.addEventListener('error', e => errs.push(e.message)); const ce = console.error; console.error = (...a) => { errs.push(a.join(' ')); ce(...a); };
      const look = n => { const t = document.body.innerText; if (/undefined|NaN|\[object|Invalid Date|null/.test(t)) out.push([n, t.match(/.{0,40}(undefined|NaN|\[object|Invalid Date|null).{0,20}/)[0]]); };
      for (const v of ['today', 'habits', 'progress', 'insights', 'review', 'sos', 'more']) { Stepwise.go(v); await T.wait(40); look(v); }
      for (const h of ['vape', 'drinks']) { Stepwise.run('openHabit', { h }); await T.wait(40); look(h); if (h === 'drinks' && /quit day was|free since|days to go/i.test(T.q('#view').innerText)) out.push('drinks reads as quit');
        for (const k of ['2026-06-16', '2026-06-12']) { Stepwise.run('habitDay', { h, k }); await T.wait(40); look(h + k); Stepwise.closeModal(); await T.wait(260); }
        Stepwise.run('editPlan', { h }); await T.wait(40); look('edit ' + h); Stepwise.closeModal(); await T.wait(260); }
      return out.concat(errs);
    });
    assert.deepEqual(bad, [], iso);
  }
});

test('fix30: a quit day stays put, and nothing changes the limit before it', async use => {
  const at3 = { plans: [{ start: '2026-06-10', mode: 'adapt', level: 3, was: 4, why: 'drop', good: 6, target: 0, every: 7, percent: 10, holds: [], next: '2026-06-24', line: true, quitDate: '2026-07-07' }] };
  const p = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [3, 3, 3, 3, 3, 3, 3]), at3)] }));
  assert.equal(await p.run(() => !!T.q('[data-act=limUndo]')), false);
  await puffs(p, 6, 6, 6);
  assert.deepEqual([await lim(p), await lim(p, '2026-07-07')], [3, 0]);
});
test('fix30: a risky drinker steps down from what they really drink, with the doctor card in view', async use => {
  const p = await use(appAt(WED, { habits: [drinks({}, { baseline: 4, plans: [{ start: '2026-06-01', level: 4, target: 1, mode: 'amount', amount: 1, every: 7, holds: [] }] })] }));
  await p.run(async () => { await T.tap('[data-act=limDrinks]'); for (const [f, v] of [['dqOften', 5], ['dqMost', 6], ['dqIll', 'yes']]) await T.tap(`#modal-root [data-act=dset][data-f=${f}][data-v="${v}"]`); });
  for (const m of ['adapt', 'amount']) {
    await p.run(m => T.tap(`#modal-root [data-act=dset][data-f=mode][data-v=${m}]`), m);
    assert.match(await p.run(() => T.sheet()), /Talk to a doctor/i, m);
    assert.equal(await p.run(() => T.q('#modal-root [data-plan=level]').value), '', m + ' asks for the real number');
    await p.run(() => T.tap('[data-act=savePlan]')); assert.equal(await p.run(() => Stepwise.H('drinks').plans.length), 1, m);
  }
  await typeIn(p, '#modal-root [data-plan=level]', '8'); await p.run(async () => { await T.tap('[data-act=savePlan]'); await T.wait(300); });
  assert.deepEqual([await lim(p, '', 'drinks'), await lim(p, '2026-06-24', 'drinks')], [8, 7]);
  assert.equal(await p.run(() => !!T.q('[data-act=limDrinks]')), false, 'sober days are not offered again');
});
test('fix30: drinks that follow you go on to 2 and 1, without the vape quit prompt', async use => {
  const p = await use(appAt(TUE, { habits: [drinks(span('2026-06-16', [3, 3, 3, 3, 3, 3, 3]), { baseline: 5, soberSeen: true, plans: [{ start: '2026-06-10', mode: 'adapt', level: 3, last: 1, target: 0, every: 7, percent: 10, holds: [], next: '2026-06-17', quitDate: '' }] })] }));
  assert.equal(await lim(p, '', 'drinks'), 2); assert.doesNotMatch(await text(p), /pick your quit day/i);
});
test('fix30: a measured amount is kept when sober days are chosen', async use => {
  const p = await use(appAt(WED, { habits: [drinks(span('2026-06-14', [4, 4, 4]), { phase: 'measure', measureStart: '2026-06-14', plans: [] })] }));
  await p.run(async () => { Stepwise.run('buildFromBaseline', { h: 'drinks' }); await T.tap('#modal-root [data-f=mode][data-v=days]'); for (const [f, v] of [['dqOften', 0], ['dqMost', 1], ['dqIll', 'no']]) await T.tap(`#modal-root [data-f=${f}][data-v="${v}"]`); await T.tap('[data-act=savePlan]'); });
  assert.deepEqual(await p.run(() => [Stepwise.H('drinks').baseline, Stepwise.H('drinks').plans.at(-1).mode]), [4, 'days']);
});
test('fix30: a drop never puts today over the limit', async use => {
  const p = await use(appAt(TUE, { habits: [vape(Object.assign(span('2026-06-16', [14, 14, 14, 14]), { '2026-06-23': 14 }))] }));
  await p.run(() => T.tap('[data-act=limNone]')); assert.equal(await lim(p), 14);
  await nextDays(p, 1); assert.equal(await lim(p), 13);
});
test('fix30: the words fit the plan', async use => {
  const a = await use(appAt(TUE, { habits: [vape(span('2026-06-16', [15, 15, 15, 15, 2, 2, 2]))] }));
  assert.equal(await lim(a), 15); assert.doesNotMatch(await text(a), /about 9 a day/);
  const b = await use(appAt('2026-06-21T12:00', { habits: [drinks({ '2026-06-15': 1, '2026-06-16': 1, '2026-06-17': 1 })] }));
  const tip = await b.run(() => { const r = Stepwise.suggestFor && Stepwise.suggestFor(Stepwise.H('drinks'), '2026-06-15'); return r ? r.text : (Stepwise.run('reviewStart'), T.q('#view').innerText); });
  assert.doesNotMatch(tip, /holding this step/);
  const q = vape({}, { plans: [{ start: '2026-06-10', mode: 'adapt', level: 3, target: 0, every: 7, percent: 10, holds: [], next: '2026-06-17', line: true, quitDate: '2026-06-15' }] });
  const c = await use(appAt(TUE, { habits: [q] })); await c.run(() => Stepwise.run('openHabit', { h: 'vape' })); assert.doesNotMatch(await text(c), /hold it once/);
  const d = await use(appAt(TUE, { habits: [vape({}, { plans: [{ start: '2026-06-01', level: 4, target: 0, mode: 'amount', amount: 1, every: 60, holds: [] }] })] }));
  assert.equal(await lim(d), 3); assert.doesNotMatch(await text(d), /it drops a little/); assert.match(await text(d), /pick your quit day/i);
});
test('fix30: a Sunday that has passed keeps the plan it had', async use => {
  const p = await use(appAt('2026-06-22T12:00', { habits: [drinks({ '2026-06-19': 2, '2026-06-20': 1, '2026-06-21': 2 }, { swaps: { '2026-06-21': true } })] }));
  assert.equal(await lim(p, '2026-06-21', 'drinks'), 3);
});

/* ---------- points (v31) ---------- */
const pts = p => p.run(() => { const x = Stepwise.points; return x ? { bal: x.balance(), today: x.day(Stepwise.today()) } : null; });
const setDay = (p, h, k, v) => p.run((h, k, v) => { const d = Stepwise.H(h).days; if (v) d[k] = v; else delete d[k]; Stepwise.save(); Stepwise.render(); }, h, k, v);
const goals = (n, o = {}) => Array.from({ length: n }, (_, i) => build(Object.assign({ id: 'g' + i, name: 'Goal ' + i }, o)));

test('points: a goal earns 10, half again beyond it 5 more, and good habits stop at 40 a day', async use => {
  const p = await use(appAt(WED, { habits: goals(5) }));
  assert.deepEqual(await pts(p), { bal: 0, today: 0 }, 'days before v31 earn nothing');
  const seen = [];
  for (const v of [19, 20, 29, 30]) { await setDay(p, 'g0', '2026-06-17', v); seen.push((await pts(p)).today); }
  assert.deepEqual(seen, [0, 10, 10, 15]);
  for (const h of ['g1', 'g2', 'g3', 'g4']) await setDay(p, h, '2026-06-17', 60);
  assert.deepEqual(await pts(p), { bal: 40, today: 40 });
  await nextDays(p, 1); assert.deepEqual(await pts(p), { bal: 40, today: 0 }, 'points stay');
});
test('points: a short version on the week plan earns the full 10', async use => {
  const p = await use(appAt(WED, { habits: [build({ days: { '2026-06-17': 5 } })], planner: plan('2026-06-15', [2]) }));
  assert.equal(await p.run(() => Stepwise.hitOn(Stepwise.H('read'), '2026-06-17')), true); assert.equal((await pts(p)).today, 10);
});
test('points: vaping earns once the day is over: 10 within, 5 caught, 0 past the line or not logged', async use => {
  const v = vape(span('2026-06-16', [14, 14, 14, 20, 20, 20, 14]));
  const p = await use(appAt(TUE, { habits: [v] }));
  assert.equal(await lim(p), 14);
  await puffs(p, 14); assert.equal((await pts(p)).bal, 0, 'not before the day ends');
  await nextDays(p, 1); assert.equal((await pts(p)).bal, 10);
  await puffs(p, 16); await nextDays(p, 1); assert.equal((await pts(p)).bal, 15);
  await puffs(p, 40); await nextDays(p, 1); assert.equal((await pts(p)).bal, 15);
  await nextDays(p, 1); assert.equal((await pts(p)).bal, 15, 'nothing logged');
  await p.run(() => T.tap('[data-act=limNone]')); assert.equal((await pts(p)).bal, 25, 'said none');
});
test('points: sober days and planned drinking days earn 10', async use => {
  const p = await use(appAt('2026-06-18T12:00', { habits: [drinks({})] }));
  await nextDays(p, 1); assert.equal((await pts(p)).bal, 10, 'sober Thursday');
  const drink = n => p.run(async n => { for (let i = 0; i < n; i++) { T.skew += 1000; Stepwise.run('log', { h: 'drinks' }); } }, n);
  await drink(3); await nextDays(p, 1); assert.equal((await pts(p)).bal, 20, 'Friday within the number');
  await drink(4); await nextDays(p, 1); assert.equal((await pts(p)).bal, 20, 'Saturday over it');
});
test('points: a corrected log moves only that day, and nothing else takes points away', async use => {
  const p = await use(appAt(WED, { habits: goals(3) }));
  for (const h of ['g0', 'g1', 'g2']) await setDay(p, h, '2026-06-17', 20);
  await nextDays(p, 1); assert.equal((await pts(p)).bal, 30);
  await setDay(p, 'g0', '2026-06-17', 5); assert.equal((await pts(p)).bal, 20);
  await p.run(() => { Stepwise.H('g1').archived = true; Stepwise.H('g1').archivedAt = '2026-06-17'; Stepwise.S.habits = Stepwise.S.habits.filter(h => h.id !== 'g2'); Stepwise.save(); Stepwise.render(); });
  assert.equal((await pts(p)).bal, 20, 'archived and deleted habits keep theirs');
  const q = await use(appAt(WED, { habits: goals(1) })); await setDay(q, 'g0', '2026-06-17', 20);
  await q.run(() => { Stepwise.setGoal('g0', 40); Stepwise.render(); }); assert.equal(await q.run(() => Stepwise.goalFor(Stepwise.H('g0'), Stepwise.today()).goal), 40);
  assert.equal((await pts(q)).today, 10, 'a harder goal does not take back what was earned');
  await nextDays(q, 60); assert.equal((await pts(q)).bal, 10, 'never expire');
});
const rich31 = n => ({ start: '2026-01-01', days: Object.fromEntries(Array.from({ length: n / 40 }, (_, i) => [plus('2026-01-01', i), { 'g:x': [40, 1] }])), rewards: [], got: [] });
test('points: rewards are added, cost what their size says, and can be undone', async use => {
  const p = await use(appAt(WED, { habits: goals(1), points: rich31(120), rewardName: 'New headphones' }));
  assert.equal((await pts(p)).bal, 120);
  await p.run(() => T.tap('[data-act=ptOpen]'));
  const add = async (size, name) => { await p.run(size => T.tap(`#view [data-act=ptAdd][data-s="${size}"]`), size); await typeIn(p, '#pt-name', name); await p.run(async () => { await T.tap('#pt-ok'); await T.wait(300); }); return p.run(() => Stepwise.S.points.rewards.length); };
  assert.equal(await add('small', 'A new vape'), 0); assert.match(await p.run(() => T.q('#toast').innerText), /vapes or drinks/i); await p.run(async () => { Stepwise.closeModal(); await T.wait(300); });
  assert.equal(await add('small', 'Bottle of wine'), 0); await p.run(async () => { Stepwise.closeModal(); await T.wait(300); });
  assert.equal(await add('small', 'Movie <b>night'), 1); assert.equal(await add('medium', 'Nice dinner'), 2);
  assert.match(await text(p), /Movie <b>night/); assert.match(await text(p), /380 to go/);
  const get = p.run(() => document.querySelectorAll('#view [data-act=ptGet]').length); assert.equal(await get, 1, 'only what you can afford');
  await p.run(() => T.tap('[data-act=ptGet]')); await confirm(p); assert.equal((await pts(p)).bal, 20); assert.match(await text(p), /Movie <b>night.*100/);
  await p.run(() => T.tap('#toast button')); assert.equal((await pts(p)).bal, 120);
  await p.run(() => T.tap('[data-act=ptGet]')); await confirm(p); await p.run(() => Stepwise.db.flush());
  assert.equal((await p.run(() => T.disk('state'))).points.got[0].cost, 100);
  await p.run(async () => { await T.tap('[data-act=ptEdit]'); await T.tap('#pt-del'); await T.wait(300); }); assert.equal((await pts(p)).bal, 20, 'removing a reward changes no points');
});
test('points: spending never shows below zero after a correction', async use => {
  const p = await use(appAt(WED, { habits: goals(1, { days: { '2026-06-16': 20 } }), points: { start: '2026-06-16', days: { '2026-06-10': { 'g:x': [40, 1] }, '2026-06-11': { 'g:x': [40, 1] }, '2026-06-12': { 'g:x': [10, 1] }, '2026-06-16': { 'g:g0': [10, 20] } }, rewards: [], got: [{ id: 'a', t: 1, name: 'Film', cost: 100 }] } }));
  assert.equal((await pts(p)).bal, 0); await setDay(p, 'g0', '2026-06-16', 0); assert.equal((await pts(p)).bal, 0);
});
test('points: the screen shows what is left to earn today, and odd data does no harm', async use => {
  const p = await use(appAt(TUE, { habits: [build(), vape(span('2026-06-16', [14, 14, 14, 20, 20, 20, 14])), drinks({})], points: { days: { bad: 5, '2026-06-22': null, '2026-06-21': { 'g:x': 'no' } }, rewards: [null, { id: 'r' }], got: 'x' } }));
  await p.run(() => T.tap('[data-act=ptOpen]')); const t = await text(p);
  assert.match(t, /Reading.*20 min/); assert.match(t, /Vape.*14/); assert.match(t, /Drinks.*sober/i); assert.doesNotMatch(t, /undefined|NaN|null/);
  assert.equal((await pts(p)).bal, 0);
});

test('points fix: raising a goal and then doing more never lowers the day', async use => {
  const p = await use(appAt(WED, { habits: goals(1) })), D = '2026-06-17';
  await setDay(p, 'g0', D, 20); await p.run(() => { Stepwise.setGoal('g0', 40); Stepwise.render(); });
  const seen = []; for (const v of [25, 30, 21, 10, 20]) { await setDay(p, 'g0', D, v); seen.push((await pts(p)).today); }
  assert.deepEqual(seen, [10, 15, 10, 0, 10]);
});
test('points fix: deleting a habit and adding it again keeps what it earned', async use => {
  const p = await use(appAt(WED, { habits: goals(1) })); await setDay(p, 'g0', '2026-06-17', 20);
  await p.run(() => { const h = JSON.parse(JSON.stringify(Stepwise.H('g0'))); Stepwise.S.habits = []; Stepwise.save(); Stepwise.render(); h.days = {}; h.created = Stepwise.today(); Stepwise.S.habits = [h]; Stepwise.save(); Stepwise.render(); });
  assert.equal((await pts(p)).bal, 10); await setDay(p, 'g0', '2026-06-17', 20); assert.equal((await pts(p)).bal, 20);
});
test('points fix: moving the day start changes no past points, and a wrong clock does not stop them', async use => {
  const late = vape({}); late.ts = ['2026-06-14', '2026-06-15', '2026-06-16'].flatMap(k => Array.from({ length: 14 }, (_, i) => ms(plus(k, 1) + 'T01:00') + i * 1000)).concat(Array.from({ length: 10 }, (_, i) => ms('2026-06-17T09:00') + i));
  for (const c of [0, 6]) {
    const p = await use(appAt(WED, { habits: [late], points: { start: '2026-06-12', days: {}, rewards: [], got: [] } })), was = (await pts(p)).bal;
    assert.equal(was, 30);
    await p.run(c => { Stepwise.S.resetHour = c; Stepwise.run('log', { h: 'vape' }); Stepwise.run('undoCut', { h: 'vape' }); Stepwise.render(); }, c);
    assert.equal((await pts(p)).bal, was, 'start at ' + c); await nextDays(p, 1); assert.ok((await pts(p)).bal >= was);
  }
  const q = await use(appAt(WED, { habits: goals(1), points: { start: '2027-06-17', days: {}, rewards: [], got: [] } })); await setDay(q, 'g0', '2026-06-17', 20); assert.equal((await pts(q)).bal, 10);
});
test('points fix: after a correction, new points show at once', async use => {
  const p = await use(appAt(WED, { habits: goals(2, { days: { '2026-06-16': 20 } }), points: { start: '2026-06-10', days: { '2026-06-10': { 'g:x': [40, 1] }, '2026-06-11': { 'g:x': [40, 1] } }, rewards: [], got: [{ id: 'a', t: 1, name: 'Film', cost: 100 }] } }));
  assert.equal((await pts(p)).bal, 0); await setDay(p, 'g0', '2026-06-16', 0); await setDay(p, 'g0', '2026-06-17', 30); assert.equal((await pts(p)).bal, 15);
});
test('points fix: reward names for vapes and drinks are refused, others are not', async use => {
  const p = await use(appAt(WED, { habits: goals(1) }));
  const ok = await p.run(names => names.filter(n => Stepwise.points.allowed(n)), ['Bottle of champagne', 'Case of White Claw', 'Gin and tonic', 'Bourbon', 'Margaritas', 'Lagers with Sam', 'Elf Bar', 'Zyn', 'New vaporizer', 'Vape pod', 'A drink', 'Smoke-free dinner out', 'Rum cake', 'Movie night', 'Coffee drink', 'Ginger tea', 'Disposable camera']);
  assert.deepEqual(ok, ['Smoke-free dinner out', 'Rum cake', 'Movie night', 'Coffee drink', 'Ginger tea', 'Disposable camera']);
});
test('points fix: a short version on the day a moved block came from earns 10', async use => {
  const pl = plan('2026-06-15', [2]); pl.weeks = { '2026-06-15': { mv: { s2: { day: '2026-06-19', part: 'eve', n: 1 } } } };
  const p = await use(appAt(WED, { habits: [build()], planner: pl })); assert.equal(await p.run(() => Stepwise.planner.blocks('2026-06-15')[0].day), '2026-06-19');
  await setDay(p, 'read', '2026-06-17', 5); assert.equal((await pts(p)).today, 10);
});
test('points fix: the screen says what counts', async use => {
  const open = async (iso, st) => { const p = await use(appAt(iso, st)); await p.run(() => T.tap('[data-act=ptOpen]')); return [p, await text(p)]; };
  assert.match((await open(WED, { habits: goals(5, { days: { '2026-06-17': 30 } }) }))[1], /reached today's 40/);
  const [m, t] = await open(WED, { habits: [vape({}, { phase: 'measure', measureStart: '2026-06-16', plans: [] })] }); assert.match(t, /start when your limit does/i); assert.match(t, /None today/);
  const v = vape(span('2026-06-10', [5])); v.adapts = true;
  const q = await use(appAt('2026-06-17T19:00', { habits: [v] })); assert.ok(await q.run(() => !!T.q('[data-act=limNone]')), 'a limit on a schedule can say none too');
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
await Promise.all(Array.from({ length: Math.max(4, Math.min(10, os.cpus().length - 2)) }, worker));
for (const t of tests) { const e = done.get(t); console.log(e ? `  FAIL ${t.name}\n       ${String(e.message).split('\n').slice(0, 12).join('\n       ')}` : `  ok   ${t.name} (${t.s} s)`); }
console.log(`\n${tests.length - failed} passed, ${failed} failed (${((Date.now() - t0) / 1000).toFixed(1)} s) in ${ROOT}`);
const gone = new Promise(r => browser.on('exit', r));
await cdp('Browser.close').catch(() => {});
await Promise.race([gone, sleep(5000)]);
await sleep(300);
try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { /* the system clears its temp folder */ }
process.exit(failed ? 1 : 0);
