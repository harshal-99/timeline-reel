// npm run e2e: builds nothing, serves dist/ and drives the whole app in the installed Chrome, once at
// desktop size and once as a phone. FILE=/path/Timeline.json adds a run with a real export.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 5197, strictPort: true } });
const URL_ = 'http://127.0.0.1:5197/', dir = mkdtempSync(join(tmpdir(), 'reel-e2e-')), shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, protocolTimeout: 600000, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, passed = 0;

for (const view of [{ name: 'desktop', width: 1400, height: 900 }, { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true }]) {
  if (process.env.ONLY && process.env.ONLY !== view.name) continue;
  const page = await browser.newPage(), noise = [];
  await page.setViewport(view);
  page.on('pageerror', (e) => noise.push(e.message));
  page.on('console', (m) => { if (['error', 'warn'].includes(m.type()) && !/Failed to load resource/.test(m.text())) noise.push(m.text().slice(0, 200)); });

  const step = async (name, fn) => {
    const before = noise.length;
    try { await fn(); if (noise.length > before) throw new Error(`console: ${noise.slice(before).join(' / ')}`); passed++; console.log(`  ok   ${view.name}: ${name}`); }
    catch (e) { failed++; console.log(`  FAIL ${view.name}: ${name}\n         ${e.message.split('\n')[0]}`); await page.screenshot({ path: join(shots ?? dir, `fail-${view.name}-${failed}.png`) }); await page.keyboard.press('Escape'); await wait(300); }
  };
  const is = (got, want, what = '') => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a !== b) throw new Error(`${what} expected ${b}, got ${a}`); };
  const ok = (v, what) => { if (!v) throw new Error(what); };
  /** Clicks the way a person would: only if the element is really on top at that point. */
  const press = async (el, what = 'element') => {
    ok(el, `${what} not found`);
    await el.evaluate((x) => x.scrollIntoView({ block: 'center', behavior: 'instant' })); await wait(120);
    const top = await el.evaluate((x) => { const r = x.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return x === t || x.contains(t) || !!t?.contains(x); });
    ok(top, `${what} is covered by something else`);
    if (view.hasTouch) await el.tap(); else await el.click();
    await wait(350);
  };
  const css = async (s) => page.waitForSelector(s, { visible: true, timeout: 5000 }).catch(() => null);
  const tap = async (s) => press(await css(s), s);
  const button = async (text, root = 'body') => (await page.evaluateHandle((t, r) => [...document.querySelector(r).querySelectorAll('button, a')].find((b) => b.offsetParent && b.textContent.trim() === t), text, root)).asElement();
  const trips = () => page.$$eval('main li button[aria-expanded] span.font-semibold', (x) => x.map((e) => e.textContent));
  const trip = async (i) => { const b = (await page.$$('main li button[aria-expanded]'))[i]; if ((await b.evaluate((x) => x.ariaExpanded)) !== 'true') await press(b, `trip ${i}`); };
  const legs = () => page.$$eval('ol[aria-label="Stops on this trip"] > li', (x) => x.map((e) => [...e.querySelectorAll('[aria-label^="Stop "], [aria-label^="How you left"], [aria-label^="Dates shown"]')].map((b) => b.textContent.trim()).join(' | ')));
  const stopNames = async () => (await legs()).map((l) => l.split(' | ')[0]);
  const search = async (text) => { await css('[cmdk-input]'); await page.type('[cmdk-input]', text, { delay: 15 }); await wait(300); };
  const results = () => page.$$eval('[cmdk-item]', (x) => x.map((e) => e.textContent));
  const choose = async (i = 0) => { await press((await page.$$('[cmdk-item]:not([data-disabled=true])'))[i], 'search result'); await wait(450); };
  const loaded = () => page.waitForFunction(() => !/Loading satellite/.test(document.querySelector('aside').textContent), { timeout: 300000, polling: 400 });
  const time = () => page.$eval('aside .tabular-nums', (e) => e.textContent);

  console.log(view.name);
  await page.goto(URL_, { waitUntil: 'networkidle0' }); await wait(800);

  // ---- landing page
  await step('landing page: headline, privacy promise, nothing wider than the screen', async () => {
    is(await page.$eval('h1', (e) => e.textContent), 'Your year, on a globe');
    ok(await page.evaluate(() => document.body.innerText.includes('It is never uploaded')), 'privacy line missing');
    is(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'sideways scroll');
  });
  await step('landing page: Android steps', async () => { await press(await page.evaluateHandle(() => [...document.querySelectorAll('[role=tab]')].find((t) => t.textContent === 'Android')), 'Android tab'); ok(await page.evaluate(() => [...document.querySelectorAll('[role=tabpanel]')].some((p) => p.offsetParent && /Location services/.test(p.textContent))), 'steps did not change'); });
  await step('landing page: demo trip switches off', async () => { await tap('#demo-0'); is(await page.$eval('#demo-0', (e) => e.ariaChecked), 'false'); });
  await step('landing page: pause the animation', async () => { await tap('[aria-label="Pause animation"]'); ok(await css('[aria-label="Play animation"]'), 'did not pause'); });
  const upload = async (name, text) => { writeFileSync(join(dir, name), text); await (await page.$('input[type=file]')).uploadFile(join(dir, name)); await page.waitForSelector('[role=alert]', { timeout: 8000 }); return page.$eval('[role=alert]', (e) => e.textContent); };
  await step('a file that is not JSON is explained', async () => ok(/isn’t valid JSON/.test(await upload('a.json', 'hello')), 'wrong message'));
  await step('a file that is not a timeline is explained', async () => ok(/doesn’t look like/.test(await upload('b.json', '{"a":1}')), 'wrong message'));

  // ---- review screen
  await step('open the sample', async () => { await page.evaluate(() => scrollTo(0, 0)); await press(await button('Try a sample'), 'Try a sample'); await page.waitForSelector('[data-make]:not([disabled])', { timeout: 20000 }); await wait(700); is(await trips(), ['Lisbon → Porto → Lisbon', 'Lisbon → Évora → Lisbon', 'Lisbon → Madrid → Barcelona → Lisbon', 'Lisbon → Lagos → Sevilla → Lisbon']); });

  await step('add a stop: one press opens the search', async () => { await trip(2); await press(await button('Add a stop'), 'Add a stop'); ok(await css('[cmdk-input]'), 'search did not open'); is(await page.evaluate(() => document.activeElement?.hasAttribute('cmdk-input')), true, 'typing goes to the search'); });
  await step('add a stop: suggestions leave out places already on the trip', async () => { const r = await results(); ok(r.length && !r.some((x) => /^(Lisbon|Madrid|Barcelona)/.test(x)), `suggested ${r}`); });
  await step('add a stop: nearest match first', async () => { await search('valencia'); ok(/Spain/.test((await results())[0]), `first was ${(await results())[0]}`); if (shots) await page.screenshot({ path: join(shots, `${view.name}-search.png`) }); });
  await step('add a stop: lands before the journey home, by road, and the preview goes there', async () => {
    const was = await time(); await choose(); await wait(500);
    is(await stopNames(), ['Lisbon', 'Madrid', 'Barcelona', 'Valencia', 'Lisbon']); ok(!(await page.$('[cmdk-input]')), 'search stayed open'); ok((await time()) !== was, 'preview did not move'); ok(/Road/.test((await legs())[2]), `Barcelona to Valencia was ${(await legs())[2]}`);
    ok(/^Lisbon → Madrid → Barcelona → Valencia → Lisbon$/.test((await trips())[2]), 'list not updated'); if (shots) await page.screenshot({ path: join(shots, `${view.name}-added.png`) });
  });
  await step('add a stop between two others', async () => { await tap('[aria-label="Add a stop between Lisbon and Madrid"]'); await search('toledo'); ok(/Spain/.test((await results())[0]), `first was ${(await results())[0]}`); await choose(); is(await stopNames(), ['Lisbon', 'Toledo', 'Madrid', 'Barcelona', 'Valencia', 'Lisbon']); ok(/Road/.test((await legs())[1]), `Toledo to Madrid was ${(await legs())[1]}`); });
  await step('add a stop: the neighbouring stop cannot be picked again', async () => { await tap('[aria-label="Add a stop between Madrid and Barcelona"]'); await search('madrid'); ok(await page.$eval('[cmdk-item]', (e) => e.dataset.disabled === 'true' && /Already/.test(e.textContent)), 'Madrid could be picked'); });
  await step('add a stop: a name that does not exist', async () => { await page.click('[cmdk-input]', { count: 3 }); await search('qqxxzz'); ok(await page.evaluate(() => /No town by that name/.test(document.body.innerText)), 'no message'); });
  await step('add a stop: Escape gives up cleanly', async () => { await page.keyboard.press('Escape'); await wait(400); ok(!(await page.$('[cmdk-input]')), 'still open'); is((await stopNames()).length, 6); ok(!(await page.$('[aria-label^="New stop"]')), 'empty picker left behind'); });
  await step('remove a stop', async () => { await tap('[aria-label="Remove Toledo from this trip"]'); is(await stopNames(), ['Lisbon', 'Madrid', 'Barcelona', 'Valencia', 'Lisbon']); });
  await step('move a stop up and down', async () => { await tap('[aria-label="Move Valencia up"]'); is(await stopNames(), ['Lisbon', 'Madrid', 'Valencia', 'Barcelona', 'Lisbon']); await tap('[aria-label="Move Valencia down"]'); is(await stopNames(), ['Lisbon', 'Madrid', 'Barcelona', 'Valencia', 'Lisbon']); });
  await step('change a stop to another place', async () => { await tap('[aria-label^="Stop 4:"]'); await search('zaragoza'); await choose(); is((await stopNames())[3], 'Zaragoza'); });
  await step('rename a place', async () => { await tap('[aria-label^="Stop 4:"]'); await page.click('#shown-name', { count: 3 }); await page.type('#shown-name', 'Grandma’s'); await page.keyboard.press('Enter'); await wait(400); is((await stopNames())[3], 'Grandma’s'); ok((await trips())[2].includes('Grandma’s'), 'list not renamed'); });
  await step('change transport to on foot', async () => { await tap('[aria-label="How you left Barcelona"]'); await press((await page.evaluateHandle(() => [...document.querySelectorAll('[role=option]')].find((o) => o.textContent === 'On foot'))).asElement(), 'On foot'); ok(/On foot/.test((await legs())[2]), (await legs())[2]); });
  await step('change the dates of a leg', async () => { const b = (await page.$$('[aria-label^="Dates shown"]'))[1]; await press(b, 'dates'); const days = async (n) => (await page.evaluateHandle((n) => [...document.querySelectorAll('[data-slot=calendar] td:not([data-outside]) button, [data-slot=calendar] [role=gridcell]:not([data-outside=true]) button')].find((x) => x.textContent.trim() === n), String(n))).asElement(); await press(await days(9), 'day 9'); await press(await days(10), 'day 10'); ok(/9–10 Jun 2026/.test((await legs())[1]), (await legs())[1]); });
  await step('hide a place everywhere, then show it', async () => { await tap('[aria-label="Hide Madrid in every trip"]'); ok(!(await trips())[2].includes('Madrid'), 'still listed'); await tap('[aria-label="Show Madrid again"]'); ok((await trips())[2].includes('Madrid'), 'did not come back'); });
  await step('undo all changes to a trip', async () => { await press(await button('Undo changes'), 'Undo changes'); is(await stopNames(), ['Lisbon', 'Madrid', 'Barcelona', 'Lisbon']); });
  await step('the only stop of a trip cannot be removed', async () => { await trip(0); is(await page.$eval('[aria-label="Remove Porto from this trip"]', (e) => e.disabled), true); });

  await step('add a whole trip', async () => {
    await press(await button('Add a trip'), 'Add a trip'); ok(await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent === 'Add trip').disabled), 'could add an empty trip');
    await tap('[aria-label^="Destination"]'); await search('coimbra'); await choose(); await tap('[aria-label^="Trip dates"]');
    const day = async (n) => press((await page.evaluateHandle((n) => [...document.querySelectorAll('[data-slot=calendar] button')].filter((x) => !x.closest('[data-outside=true]')).find((x) => x.textContent.trim() === n), String(n))).asElement(), `day ${n}`);
    await day(3); await day(5); await press(await button('Add trip', '[role=dialog]'), 'Add trip'); await wait(500); ok((await trips()).includes('Lisbon → Coimbra → Lisbon'), `trips are ${await trips()}`);
  });
  await step('a new trip can get stops too, then be deleted', async () => { await press(await button('Add a stop'), 'Add a stop'); await search('aveiro'); await choose(); ok((await trips()).includes('Lisbon → Coimbra → Aveiro → Lisbon'), `trips are ${await trips()}`); await press(await button('Delete trip'), 'Delete trip'); is((await trips()).length, 4); });

  await step('leave a trip out and put it back', async () => { const c = (await page.$$('main li [role=checkbox]'))[1]; await press(c); ok(/3 of 4/.test(await page.$eval('main h2 span', (e) => e.textContent)), 'count'); await press((await page.$$('main li [role=checkbox]'))[1]); ok(/4 of 4/.test(await page.$eval('main h2 span', (e) => e.textContent)), 'count'); });
  await step('pick a date range, then the whole year', async () => {
    await tap('[aria-label^="Dates in the video"]'); const cal = async (n) => press((await page.evaluateHandle((n) => [...document.querySelectorAll('[data-slot=calendar] button:not([disabled])')].filter((x) => !x.closest('[data-outside=true]')).find((x) => x.textContent.trim() === n), String(n))).asElement(), `day ${n}`);
    await cal(1); await cal(25); is((await trips()).length, 1, 'trips in February'); await tap('[aria-label^="Dates in the video"]'); await press(await button('2026'), '2026'); is((await trips()).length, 4); is(await page.$$eval('#title-1, #title-1 + input', (x) => x.map((e) => e.value)), ['Everywhere I went in', '2026']);
  });
  await step('edit the title', async () => { await page.click('#title-1', { count: 3 }); await page.type('#title-1', 'Two of us in'); is(await page.$eval('#title-1', (e) => e.value), 'Two of us in'); });
  await step('raise the trip distance with the keyboard', async () => { const s = await page.$('main [role=slider]'); await s.evaluate((e) => e.scrollIntoView({ block: 'center' })); await s.focus(); for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowRight'); await wait(500); is((await trips()).length, 3, 'trips over 150 km'); for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowLeft'); await wait(500); is((await trips()).length, 4); });
  await step('change home and back', async () => { await tap('[aria-label^="Home"]'); await search('porto'); await choose(); ok((await trips()).some((t) => t.startsWith('Porto →')), `trips are ${await trips()}`); await tap('[aria-label^="Home"]'); await search('lisbon'); await choose(); is((await trips()).length, 4); });
  await step('nothing wider than the screen', async () => is(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0));

  // ---- preview and export
  await step('play and pause', async () => { await tap('[aria-label="Play"]'); await wait(1500); await tap('[aria-label="Pause"]'); const a = await time(); await wait(600); is(await time(), a, 'kept moving'); });
  await step('the screen stays awake only while a video is made', async () => {
    await page.evaluate(() => { window.__awake = []; navigator.wakeLock.request = async () => { __awake.push('on'); return { released: false, release: async function () { this.released = true; __awake.push('off'); } }; }; });
    await loaded(); await tap('[data-make]'); is(await page.evaluate(() => __awake), ['on']);
    await press(await button('Cancel'), 'Cancel'); await wait(300); is(await page.evaluate(() => __awake), ['on', 'off']);
  });
  await step('making a video looks like making, not playing', async () => {
    await loaded(); await tap('[data-make]');
    const pct = () => page.$eval('[data-making] [role=progressbar]', (e) => Number(e.getAttribute('aria-valuenow')));
    await page.waitForFunction(() => Number(document.querySelector('[data-making] [role=progressbar]')?.getAttribute('aria-valuenow')) > 2, { timeout: 60000 });
    const a = await pct(); await wait(1500); ok(await pct() > a, 'percentage is not moving');
    ok(!(await page.$('[aria-label="Play"], [aria-label="Pause"], [aria-label="Position in video"]')), 'player controls still showing');
    ok(/Making your video/.test(await page.$eval('[data-preview]', (e) => e.innerText)), 'no label'); if (shots) await page.screenshot({ path: join(shots, `making-${view.name}.png`) });
    await press(await button('Cancel'), 'Cancel'); await wait(300); ok(!(await page.$('[data-making]')), 'overlay stuck');
  });
  for (const [when, ms] of [['while the music is made', 150], ['partway through', 3500]]) await step(`cancel making a video ${when}`, async () => { await loaded(); await tap('[data-make]'); await wait(ms); await press(await button('Cancel'), 'Cancel'); await wait(300); is(await page.$eval('main', (e) => e.inert), false, 'panel stuck'); is(await page.$eval('[data-make]', (e) => e.disabled), false, 'cannot start again'); });
  await step('make and download the video', async () => {
    const cdp = await page.createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir });
    await tap('[data-make]'); await page.waitForSelector('[data-download]', { timeout: 400000 }); await tap('[data-download]'); await wait(2500);
    const f = readdirSync(dir).find((x) => x.endsWith('.mp4')); ok(f, 'no file'); ok(statSync(join(dir, f)).size > 5e6, 'file too small'); is(readFileSync(join(dir, f)).subarray(4, 8).toString(), 'ftyp');
  });
  await step('the browser’s Back button returns to the start', async () => { await page.goBack(); await wait(700); is(await page.$eval('h1', (e) => e.textContent), 'Your year, on a globe'); });

  if (process.env.FILE) await step('a real export: open, add a stop, undo', async () => {
    await (await page.$('input[type=file]')).uploadFile(process.env.FILE); await page.waitForSelector('[data-make]:not([disabled])', { timeout: 60000 }); await wait(900);
    const first = await page.$$eval('main li', (x) => x.findIndex((l) => l.querySelector('[role=checkbox]')?.ariaChecked === 'true')); await trip(first); const n = (await stopNames()).length;
    await press(await button('Add a stop'), 'Add a stop'); await search('alibaug'); await choose(); is((await stopNames()).length, n + 1); await press(await button('Undo changes'), 'Undo'); is((await stopNames()).length, n);
  });
  await page.close();
}
await browser.close(); await server.close();
console.log(`${passed} passed, ${failed} failed${failed ? `; screenshots in ${shots ?? dir}` : ''}`);
process.exit(failed ? 1 : 0);
