// Screenshots of all six pages for design review, in a headless browser (no window opens).
//   node web/shots.mjs http://127.0.0.1:PORT /absolute/output-folder [light|dark]
// Writes <page>-desktop.png (1440 wide) and <page>-mobile.png (390 wide), full page.
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { routes, pagePath } from './lib.mjs';
const [base, out, scheme = 'light'] = process.argv.slice(2);
if (!base || !out || !['light', 'dark'].includes(scheme)) throw new Error('Usage: node web/shots.mjs http://127.0.0.1:PORT /absolute/output-folder [light|dark]');
const origin = new URL(base);
if (origin.hostname !== '127.0.0.1') throw new Error('Local loopback address only');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const problems = [];
for (const [name, viewport] of [['desktop', { width: 1440, height: 1000 }], ['mobile', { width: 390, height: 844 }]]) {
 const context = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: name === 'mobile' ? 2 : 1 });
 const page = await context.newPage();
 page.on('console', message => { if (message.type() === 'error') problems.push(`${name}: ${message.text()}`); });
 page.on('requestfailed', request => problems.push(`${name}: failed ${new URL(request.url()).pathname}`));
 for (const [slug] of routes) {
  const response = await page.goto(origin.origin + pagePath(slug), { waitUntil: 'networkidle' });
  if (response.status() !== 200) problems.push(`${name}: ${slug} returned ${response.status()}`);
  await page.evaluate(() => document.fonts.ready);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) problems.push(`${name}: ${slug} scrolls sideways`);
  await page.screenshot({ path: path.join(out, `${slug}-${name}.png`), fullPage: true });
 }
 await context.close();
}
await browser.close();
console.log(problems.length ? `Problems:\n${problems.join('\n')}` : `12 screenshots saved, no console errors, no sideways scrolling (${scheme}).`);
process.exitCode = problems.length ? 1 : 0;
