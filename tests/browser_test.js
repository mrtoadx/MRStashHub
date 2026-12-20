// Real-browser check of where the MRStash menu opens, against a running Stash with MRStashHub
// (and any MRStash plugins) installed. jsdom has no layout, so hub_test.js can only check the
// placement maths with stubbed rects; this one uses Stash's real navbar in headless Chromium.
//
// Run: NODE_PATH=<dir with playwright-core>/node_modules node tests/browser_test.js [stash url]
//      (default url http://localhost:29999; every line should print PASS)
//
// A throwaway Stash with these checkouts (not your real one):
//   mkdir -p /tmp/hubtest/config/plugins /tmp/hubtest/media
//   for r in MRStashHub MRStashDeviceAuth ...; do cp -r ~/dev/$r /tmp/hubtest/config/plugins/; done
//   docker run -d --name hubtest -p 29999:9999 -v /tmp/hubtest/config:/root/.stash \
//     -v /tmp/hubtest/media:/data stash-demo:local
//   then the GraphQL `setup` mutation with stashes [{path:"/data"}] and `reloadPlugins`.
//
// Sizes: phones in portrait (< 576px wide) get Stash's navbar at the bottom of the screen and the
// menu must open upwards; landscape and desktop keep the navbar at the top and open downwards.
// Either way the whole menu must be inside the viewport.
const { chromium } = require('playwright-core');

const BASE = process.argv[2] || 'http://localhost:29999';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const SIZES = [
  { name: 'phone 390x844', w: 390, h: 844, mobile: true, expect: 'above' },
  { name: 'small phone 320x480', w: 320, h: 480, mobile: true, expect: 'above' },
  { name: 'phone landscape 844x390', w: 844, h: 390, mobile: true, expect: 'below' },
  { name: 'desktop 1280x800', w: 1280, h: 800, mobile: false, expect: 'below' },
];

let failures = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) { failures++; process.exitCode = 1; } };

async function check(browser, s) {
  const ctx = await browser.newContext({
    viewport: { width: s.w, height: s.h }, isMobile: s.mobile, hasTouch: s.mobile,
    userAgent: s.mobile ? MOBILE_UA : undefined,
  });
  const page = await ctx.newPage();
  await page.goto(BASE + '/scenes', { waitUntil: 'networkidle' });
  await page.waitForSelector('#mrs-hub-btn', { timeout: 15000 });
  // Stash's own first-run / changelog dialogs would sit over the navbar.
  for (let i = 0; i < 3 && await page.$('.ModalComponent.show'); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
  if (s.mobile) await page.tap('#mrs-hub-btn'); else await page.click('#mrs-hub-btn');
  await page.waitForSelector('#mrs-hub-menu');
  const r = await page.evaluate(() => {
    const m = document.getElementById('mrs-hub-menu');
    const mr = m.getBoundingClientRect();
    const br = document.getElementById('mrs-hub-btn').getBoundingClientRect();
    const last = [...m.querySelectorAll('.mrs-hub-item')].pop();
    if (last) last.scrollIntoView({ block: 'nearest' });
    const lr = last ? last.getBoundingClientRect() : null;
    // The element actually under the middle of the last entry: the menu, not something on top.
    const hit = lr && document.elementFromPoint((lr.left + lr.right) / 2, (lr.top + lr.bottom) / 2);
    return {
      placement: m.dataset.placement, vw: innerWidth, vh: innerHeight,
      menu: { top: mr.top, bottom: mr.bottom, left: mr.left, right: mr.right },
      btn: { top: br.top, bottom: br.bottom },
      items: m.querySelectorAll('.mrs-hub-item').length,
      lastReachable: !!(hit && m.contains(hit)),
    };
  });
  const label = `${s.name}:`;
  ok(r.items > 0, `${label} menu lists ${r.items} entries`);
  ok(r.placement === s.expect, `${label} opens ${s.expect} the logo (got ${r.placement})`);
  ok(r.menu.top >= 0 && r.menu.bottom <= r.vh && r.menu.left >= 0 && r.menu.right <= r.vw,
    `${label} menu inside the viewport ${JSON.stringify(r.menu)} in ${r.vw}x${r.vh}`);
  ok(s.expect === 'above' ? r.menu.bottom <= r.btn.top : r.menu.top >= r.btn.bottom,
    `${label} menu doesn't cover the logo`);
  ok(r.lastReachable, `${label} last entry can be scrolled to and tapped`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    for (const s of SIZES) await check(browser, s);
  } finally {
    await browser.close();
  }
  if (failures) console.log(`${failures} failed`);
})().catch((e) => { console.error(e); process.exit(1); });
