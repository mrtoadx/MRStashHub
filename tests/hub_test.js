// jsdom tests for MRStashHub.js: the registry and menu on their own, then the real MRStash
// plugins loaded next to it (with the hub before them, after them, and absent).
// Run: NODE_PATH=~/dev/cloudcli/node_modules node tests/hub_test.js
//      (needs jsdom, react and react-dom 17/18; every line should print PASS)
// The plugin checkouts are read from ../<Name>/<Name>.js next to this repo; missing ones are skipped.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const reactDir = path.dirname(require.resolve('react/package.json'));
const reactDomDir = path.dirname(require.resolve('react-dom/package.json'));

const HUB = fs.readFileSync(path.join(__dirname, '..', 'MRStashHub.js'), 'utf8');
const DEV = path.resolve(__dirname, '..', '..');
const PLUGINS = [
  { name: 'MRStashSanitize', id: 'sanitize', nav: 'ss-nav-btn' },
  { name: 'MRStashTranscode', id: 'transcode', nav: 'st-nav-btn' },
  { name: 'MRStashVRTagger', id: 'vrtagger', nav: 'vra-nav-btn' },
  { name: 'MRStashDupManager', id: 'dupmanager', nav: 'dm-nav-btn' },
  { name: 'MRStashSourcerer', id: 'sourcerer', nav: 'src-nav-btn' },
  { name: 'MRStashDeviceAuth', id: 'deviceauth', nav: 'sda-nav-icon' },
  { name: 'MRStashColdStorage', id: 'coldstorage', nav: 'mcs-nav-btn' },
].filter(p => fs.existsSync(path.join(DEV, p.name, p.name + '.js')));

let failures = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) { failures++; process.exitCode = 1; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (fn()) return true; await sleep(25); }
  return false;
}

function makeDom() {
  const dom = new JSDOM('<head></head><body><nav class="navbar"><div class="navbar-buttons"><a>Settings</a></div></nav></body>',
    { url: 'http://stash.test/scenes', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.console.error = () => {};
  w.console.log = () => {};
  w.console.warn = () => {};
  w.fetch = async (url) => {
    const u = new URL(url, 'http://stash.test');
    if (u.pathname === '/plugin/MRStashVRTagger/assets/audit.json') {
      return { ok: true, json: async () => ({ generated_at: 1, tag_name: 'Virtual Reality',
        needs_add: [{ id: '1', action: 'add' }, { id: '2', action: 'add' }], needs_remove: [{ id: '3', action: 'remove' }] }) };
    }
    if (u.pathname === '/graphql') return { ok: true, json: async () => ({ errors: [{ message: 'not faked' }] }) };
    return { ok: false, status: 404, json: async () => null, text: async () => '' };
  };
  for (const f of [path.join(reactDir, 'umd/react.development.js'), path.join(reactDomDir, 'umd/react-dom.development.js')]) {
    w.eval(fs.readFileSync(f, 'utf8'));
  }
  const events = {};
  w.PluginApi = { React: w.React, ReactDOM: w.ReactDOM,
    Event: { addEventListener: (n, f) => { (events[n] = events[n] || []).push(f); } } };
  return { w, d: w.document, events };
}

const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const key = (w, el, k) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true }));
const visible = (w, el) => !!el && el.isConnected && w.getComputedStyle(el).display !== 'none';
const loadPlugin = (w, p) => w.eval(fs.readFileSync(path.join(DEV, p.name, p.name + '.js'), 'utf8'));

async function registryTests() {
  const { w, d } = makeDom();
  const opened = [];
  // Registered before the hub loads (queue array), with a plugin icon already drawn.
  const early = d.createElement('button');
  early.id = 'early-nav';
  d.querySelector('.navbar-buttons').appendChild(early);
  w.MRStashHubQueue = [{ id: 'b', label: 'Bravo', open: () => opened.push('b'), navButtonId: 'early-nav', order: 20, badge: 2 }];
  w.eval(HUB);
  ok(w.MRStashHub && w.MRStashHub.version, 'hub exposes window.MRStashHub');
  ok(!visible(w, early), 'queued entry\'s own navbar icon is hidden by CSS');
  // Registered after the hub loads, through the same push() call plugins use.
  w.MRStashHubQueue.push({ id: 'a', label: 'Alpha', description: 'first', open: () => opened.push('a'), order: 10, status: { color: 'rgb(1, 2, 3)', text: 'up' } });
  ok(!w.MRStashHub.register({ id: 'x' }), 'registration without open() is refused');
  w.eval(HUB);
  ok(w.MRStashHub.entries().length === 2, 'loading the hub twice keeps one registry');

  ok(await until(() => d.getElementById('mrs-hub-btn')), 'logo button injected');
  const btn = d.getElementById('mrs-hub-btn');
  ok(btn.parentElement.className === 'navbar-buttons' && btn.querySelector('svg'), 'logo button sits in the navbar with the logo');
  ok(btn.querySelector('.mrs-hub-badge').textContent === '2', 'logo badge sums entry badges');

  click(w, btn);
  const menu = d.getElementById('mrs-hub-menu');
  ok(menu && btn.getAttribute('aria-expanded') === 'true', 'click opens the menu');
  const labels = [...menu.querySelectorAll('.mrs-hub-label')].map(e => e.textContent);
  ok(labels.join(',') === 'Alpha,Bravo', 'entries sorted by order');
  ok(menu.querySelector('.mrs-hub-desc').textContent === 'first', 'description shown');
  ok(menu.querySelector('.mrs-hub-dot').style.background === 'rgb(1, 2, 3)', 'status dot drawn');
  ok(d.activeElement === menu.querySelectorAll('.mrs-hub-item')[0], 'first item focused');
  key(w, d.activeElement, 'ArrowDown');
  ok(d.activeElement.dataset.id === 'b', 'ArrowDown moves focus');
  key(w, d.activeElement, 'Enter'); // native button: Enter fires click in browsers, not jsdom
  click(w, d.activeElement);
  ok(opened.join() === 'b' && !d.getElementById('mrs-hub-menu'), 'choosing an entry opens it and closes the menu');

  click(w, btn);
  key(w, d.activeElement, 'Escape');
  ok(!d.getElementById('mrs-hub-menu') && d.activeElement === btn, 'Escape closes and refocuses the logo');
  click(w, btn);
  d.body.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true }));
  ok(!d.getElementById('mrs-hub-menu'), 'click outside closes');

  w.MRStashHub.update('b', { badge: 0 });
  ok(!btn.querySelector('.mrs-hub-badge'), 'badge goes when counts reach 0');
  w.MRStashHub.update('a', { badge: 120 });
  ok(btn.querySelector('.mrs-hub-badge').textContent === '99+', 'large counts capped');
  click(w, btn);
  w.MRStashHub.update('a', { label: 'Alpha 2' });
  ok(d.getElementById('mrs-hub-menu').querySelector('.mrs-hub-label').textContent === 'Alpha 2', 'open menu follows updates');
  w.MRStashHub.closeMenu();

  w.MRStashHub.register({ id: 'c', label: 'Charlie', open: () => { throw new Error('boom'); } });
  w.MRStashHub.open('c');
  ok(true, 'an entry whose open() throws does not break the hub');
  w.MRStashHub.unregister('b');
  ok(visible(w, early), 'unregistering shows the plugin\'s own icon again');

  // Adapter for a plugin that only exposes window.<Global>.open (Sourcerer today).
  let srcOpened = 0;
  w.MRStashSourcerer = { open: () => srcOpened++ };
  click(w, btn);
  const src = d.querySelector('.mrs-hub-item[data-id="sourcerer"]');
  ok(src, 'Sourcerer listed through its window.MRStashSourcerer global');
  click(w, src);
  ok(srcOpened === 1, 'Sourcerer adapter opens it');
  w.MRStashHub.register({ id: 'sourcerer', label: 'Sourcerer (own)', open: () => {} });
  ok(w.MRStashHub.entries().find(e => e.id === 'sourcerer').label === 'Sourcerer (own)', 'a real registration replaces the adapter');

  // The logo comes back when Stash rebuilds the navbar.
  d.querySelector('nav').remove();
  const nav = d.createElement('nav');
  nav.className = 'navbar';
  nav.innerHTML = '<div class="navbar-buttons"></div>';
  d.body.appendChild(nav);
  ok(await until(() => nav.querySelector('#mrs-hub-btn')), 'logo re-injected after the navbar is replaced');
}

// Regression (task #493): on phones in portrait Stash fixes its navbar to the bottom of the
// screen, and the menu used to open below the logo, i.e. entirely off-screen. jsdom has no
// layout, so the logo's rect and the menu's height are faked.
async function placementTests() {
  const { w, d } = makeDom();
  w.MRStashHubQueue = [1, 2, 3, 4, 5].map(i => ({ id: 'p' + i, label: 'Plugin ' + i, open: () => {} }));
  w.eval(HUB);
  ok(await until(() => d.getElementById('mrs-hub-btn')), 'placement: logo button injected');
  const btn = d.getElementById('mrs-hub-btn');
  const MENU_H = 280;
  Object.defineProperty(w.HTMLElement.prototype, 'scrollHeight', { configurable: true,
    get() { return this.id === 'mrs-hub-menu' ? MENU_H : 0; } });
  const place = (vw, vh, top, bottom) => {
    w.innerWidth = vw; w.innerHeight = vh;
    btn.getBoundingClientRect = () => ({ top, bottom, left: vw - 60, right: vw - 20, width: 40, height: bottom - top });
    click(w, btn);
    const m = d.getElementById('mrs-hub-menu');
    const r = { placement: m.dataset.placement, top: m.style.top, bottom: m.style.bottom, maxHeight: parseInt(m.style.maxHeight, 10) };
    w.MRStashHub.closeMenu();
    return r;
  };

  const desk = place(1280, 800, 10, 40);
  ok(desk.placement === 'below' && desk.top === '46px' && desk.bottom === 'auto', 'placement: desktop top navbar opens below the logo');
  ok(desk.maxHeight === 800 - 40 - 6 - 8, 'placement: below, capped to the room under the logo');

  const phone = place(390, 760, 715, 755);   // bottom navbar
  ok(phone.placement === 'above', 'placement: phone bottom navbar opens above the logo');
  ok(phone.bottom === `${760 - 715 + 6}px` && phone.top === 'auto', 'placement: anchored just above the logo, on screen');
  ok(phone.maxHeight === 715 - 6 - 8, 'placement: above, capped to the room over the logo');

  const short = place(760, 390, 10, 40);      // landscape phone: top navbar, little height
  ok(short.placement === 'below' && short.maxHeight === 390 - 40 - 6 - 8, 'placement: short screen with a top navbar stays below and scrolls');
}

async function pluginTests(hubWhen) {
  const { w, d, events } = makeDom();
  if (hubWhen === 'first') w.eval(HUB);
  for (const p of PLUGINS) loadPlugin(w, p);
  if (hubWhen === 'last') w.eval(HUB);
  if (hubWhen === 'late') {
    await until(() => PLUGINS.filter(p => p.id !== 'vrtagger').every(p => d.getElementById(p.nav)), 3000);
    w.eval(HUB);
  }
  await sleep(1500);

  if (hubWhen === 'none') {
    for (const p of PLUGINS) ok(visible(w, d.getElementById(p.nav)), `no hub: ${p.name} keeps its own navbar icon`);
    ok(!d.getElementById('mrs-hub-btn'), 'no hub: no logo button');
    return;
  }
  const tag = `hub loaded ${hubWhen}`;
  ok(d.querySelectorAll('#mrs-hub-btn').length === 1, `${tag}: one logo button`);
  for (const p of PLUGINS) ok(!visible(w, d.getElementById(p.nav)), `${tag}: ${p.name} has no visible icon of its own`);
  const ids = w.MRStashHub.entries().map(e => e.id);
  for (const p of PLUGINS) ok(ids.includes(p.id), `${tag}: ${p.name} listed in the menu`);

  if (PLUGINS.some(p => p.id === 'vrtagger')) {
    ok(await until(() => (w.MRStashHub.entries().find(e => e.id === 'vrtagger') || {}).badge === 3),
      `${tag}: VR Tag Audit badge shows the audit count`);
  }
  if (PLUGINS.some(p => p.id === 'deviceauth')) {
    const da = w.MRStashHub.entries().find(e => e.id === 'deviceauth');
    ok(da && da.status && da.status.color, `${tag}: Device Auth shows a sidecar status dot`);
  }

  if (hubWhen !== 'last') return;
  // Each entry opens its plugin's own modal.
  const modals = { sanitize: 'ss-modal-root', transcode: null, vrtagger: 'vra-modal-root', dupmanager: 'dm-modal-root',
    sourcerer: 'src-modal-root', deviceauth: 'sda-modal-root', coldstorage: null };
  for (const p of PLUGINS) {
    const before = d.body.children.length;
    click(w, d.getElementById('mrs-hub-btn'));
    const item = d.querySelector(`.mrs-hub-item[data-id="${p.id}"]`);
    click(w, item);
    const root = modals[p.id];
    const opened = root
      ? await until(() => { const r = d.getElementById(root); return r && r.children.length > 0; })
      : await until(() => d.body.children.length > before);
    ok(opened, `menu entry opens ${p.name}'s modal`);
    if (root && d.getElementById(root)) w.ReactDOM.unmountComponentAtNode(d.getElementById(root));
  }
  // Navigating does not bring the plugin icons back.
  for (const f of events['stash:location'] || []) f();
  await sleep(800);
  ok(PLUGINS.every(p => !visible(w, d.getElementById(p.nav))) && d.querySelectorAll('#mrs-hub-btn').length === 1,
    `${tag}: after navigation still one logo and no plugin icons`);
}

(async () => {
  await registryTests();
  await placementTests();
  if (!PLUGINS.length) console.log('SKIP plugin tests (no plugin checkouts next to this repo)');
  for (const when of ['none', 'first', 'last', 'late']) await pluginTests(when);
  console.log(failures ? `${failures} FAILED` : 'ALL PASS');
  process.exit(failures ? 1 : 0);
})();
