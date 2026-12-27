// One-time export of the original browser game's origin storage into the
// native importer's bundle format. The origin is only read, never modified.
//
// Usage:
//   node scripts/reference/export-origin-bundle.mjs --url http://127.0.0.1:4175 --out artifacts/original-origin-bundle.json
//   node scripts/reference/export-origin-bundle.mjs --local-storage saved-local-storage.json --out bundle.json
//
// The bundle keeps the browser storage keys:
//   lastline/save/v1, lastline/prefs/v1, lastline/best/v1, lastline/deployed/v1
// Import it with: LastLine.exe --import <bundle.json> <save.json>
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const KEYS = ['lastline/save/v1', 'lastline/prefs/v1', 'lastline/best/v1', 'lastline/deployed/v1'];

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : fallback;
}

function normalizeStorage(storage) {
  const bundle = {};
  for (const key of KEYS) {
    const value = storage[key];
    if (value === undefined || value === null) continue;
    bundle[key] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  return bundle;
}

async function fromUrl(url, profile) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launchPersistentContext(profile ?? '', { headless: true });
  try {
    const page = browser.pages()[0] ?? await browser.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (!page.url().startsWith(new URL(url).origin)) {
      throw new Error(`Refusing to read storage of ${page.url()}: not the requested origin`);
    }
    for (const key of KEYS) {
      const present = await page.evaluate((name) => window.localStorage.getItem(name) !== null, key);
      if (!present) console.warn(`note: ${key} is not present in this origin`);
    }
    return await page.evaluate((keys) => {
      const out = {};
      for (const key of keys) {
        const value = window.localStorage.getItem(key);
        if (value !== null) out[key] = value;
      }
      return out;
    }, KEYS);
  } finally {
    await browser.close();
  }
}

const url = arg('url');
const local = arg('local-storage');
const out = arg('out', 'artifacts/original-origin-bundle.json');
const profile = arg('profile');

if (!url && !local) {
  console.error('usage: export-origin-bundle.mjs (--url <game origin> | --local-storage <dump.json>) --out <bundle.json>');
  process.exit(2);
}

const storage = local
  ? JSON.parse(await readFile(local, 'utf8'))
  : await fromUrl(url, profile);
const bundle = normalizeStorage(storage);
if (Object.keys(bundle).length === 0) {
  console.error('no Last Line records found; start the original game in that origin first');
  process.exit(1);
}
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(bundle, null, 2));
console.log(`wrote ${out}: ${Object.keys(bundle).join(', ')}`);
console.log('Import with: LastLine.exe --import <bundle.json> <save.json>');
