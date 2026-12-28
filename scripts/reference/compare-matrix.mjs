import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const arg = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : fallback;
};
const countries = arg('--countries',
  'france,belgium,italy,germany,luxembourg,netherlands,morocco,algeria,tunisia,libya,egypt').split(',');
const seasons = arg('--seasons', 'spring,summer,autumn,winter').split(',');
const seed = Number(arg('--seed', '2026'));
const outDir = arg('--out', 'artifacts/compare');
const port = Number(arg('--port', '4176'));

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
  await page.waitForFunction(() => window.__lastlineTest.rendererReady() === true, undefined, { timeout: 30000 });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  await page.waitForTimeout(100);
  // First run reveals the battlefield and lets ResizeObserver size the canvas
  // before the captured runs begin.
  await page.evaluate(({ seed, country, season }) => {
    window.__lastlineTest.previewRun(seed, country, season, 'medium');
  }, { seed, country: countries[0], season: seasons[0] });
  await page.waitForTimeout(250);
  mkdirSync(outDir, { recursive: true });
  let count = 0;
  for (const country of countries) {
    for (const season of seasons) {
      await page.evaluate(({ seed, country, season }) => {
        window.__lastlineTest.previewRun(seed, country, season, 'medium');
      }, { seed, country, season });
      await page.waitForTimeout(80);
      await page.screenshot({ path: outDir + '/threejs-' + country + '-' + season + '.png' });
      count++;
    }
    console.log('Captured ' + country + ' across ' + seasons.length + ' seasons');
  }
  if (errors.length > 0) throw new Error('Page errors: ' + errors.join('; '));
  console.log('Captured ' + count + ' Three.js regional frames to ' + outDir);
} finally {
  await browser.close();
  await server.close();
}
