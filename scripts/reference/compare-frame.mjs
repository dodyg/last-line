import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 && index + 1 < args.length ? args[index + 1] : fallback;
};
const seed = Number(option('seed', '245855'));
const country = option('country', 'italy');
const runMode = option('mode', 'campaign');
const out = option('out', 'artifacts/compare/threejs-italy-deployment.png');
const port = Number(option('port', '4174'));

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  server: { port, host: '127.0.0.1', strictPort: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
await server.listen();
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('lastline/prefs/v1', JSON.stringify({ muted: true }));
  });
  await page.goto('http://127.0.0.1:' + port + '/?e2e');
  await page.waitForFunction(() => window.__lastlineTest !== undefined, undefined, { timeout: 30000 });
  await page.evaluate(({ seed, country, runMode }) => window.__lastlineTest.startRun(seed, country, runMode), { seed, country, runMode });
  await page.waitForFunction(() => window.__lastlineTest.rendererReady() === true, undefined, { timeout: 30000 });
  // Native ITALY_PREP_FRAMES advances 90 ticks before capturing 27 s of preparation.
  // Stop the real-time loop first so the screenshot keeps that exact tick.
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(100);
  await page.evaluate(() => {
    const hook = window.__lastlineTest;
    const state = hook.getState();
    const need = state && state.scheduler ? state.scheduler.prepTicksLeft - 810 : 90;
    if (need > 0) hook.step(need);
  });
  await page.waitForTimeout(100);
  mkdirSync(out.replace(/[\\/][^\\/]+$/, ''), { recursive: true });
  await page.screenshot({ path: out });
  const diagnostics = await page.evaluate(() => window.__lastlineTest.rendererDiagnostics());
  if (errors.length > 0) throw new Error('Page errors: ' + errors.join('; '));
  console.log('Captured ' + out + ' seed=' + seed + ' country=' + country + ' mode=' + runMode + ' diagnostics=' + JSON.stringify(diagnostics));
} finally {
  await browser.close();
  await server.close();
}
