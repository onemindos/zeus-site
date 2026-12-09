import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderBlocks, renderPage, renderMessage, splitSections } from '../lib.mjs';
import { createSite } from '../server.mjs';
import { previousRuntime, selectPort } from '../local-preview.mjs';

const text = value => [{ type: 'text', text: value }];
const heading = value => ({ type: 'heading', level: 2, children: text(value) });
const para = value => ({ type: 'paragraph', children: text(value) });
const linkPara = (label, url) => ({ type: 'paragraph', children: [{ type: 'text', text: '' }, { type: 'link', url, children: text(label) }, { type: 'text', text: '' }] });
const page = { slug: 'home', title: 'Understand your tools. Own what you build.', description: 'Intro <b>text</b>', body: [heading('First'), para('One.'), linkPara('Read more →', '/learn'), heading('Second'), para('Two.')] };

test('each Heading 2 starts a numbered section and earlier blocks stay as a lead', () => {
 const { lead, sections } = splitSections([para('Lead'), heading('A'), para('a1'), para('a2'), heading('B')]);
 assert.equal(lead.length, 1);
 assert.deepEqual(sections.map(s => s.blocks.length), [2, 0]);
 assert.deepEqual(splitSections(null), { lead: [], sections: [] });
});

test('a paragraph holding only a safe link becomes a call to action; unsafe links never get an href', () => {
 assert.match(renderBlocks([linkPara('Read more →', '/learn')]), /^<p class="cta"><a href="\/learn">Read more <span class="arrow" aria-hidden="true">→<\/span><\/a><\/p>$/);
 assert.equal(renderBlocks([linkPara('zeus@zeusdelacruz.com', 'mailto:zeus@zeusdelacruz.com')]), '<p class="email"><a href="mailto:zeus@zeusdelacruz.com">zeus@zeusdelacruz.com</a></p>');
 const unsafe = renderBlocks([linkPara('Read', 'javascript:alert(1)')]);
 assert.ok(!unsafe.includes('href=') && !unsafe.includes('class="cta"') && unsafe.includes('Read'));
 // A link inside a sentence stays an ordinary link.
 assert.ok(!renderBlocks([{ type: 'paragraph', children: [{ type: 'text', text: 'See ' }, { type: 'link', url: '/about', children: text('about') }] }]).includes('class='));
});

test('the page shell escapes CMS text, keeps six menu links and marks draft previews', () => {
 const html = renderPage(page, false, [{ slug: 'about', title: 'About <script>', description: '' }, { slug: 'contact', title: 'Write to me directly.', description: 'Email first.' }]);
 assert.ok(html.includes('<h1>Understand your tools. <em>Own what you build.</em></h1>'));
 assert.ok(html.includes('<p class="intro">Intro &lt;b&gt;text&lt;/b&gt;</p>'));
 assert.ok(html.includes('About &lt;script&gt;') && !html.includes('<script'));
 assert.ok(html.includes('Email first.'));
 assert.equal(html.split('<nav aria-label="Mobile">')[1].split('</nav>')[0].split('<a ').length - 1, 6);
 for (const name of ['Zeus Delacruz', 'OneMind', 'ONEMINDOS']) assert.ok(html.includes(`>${name}</a>`));
 assert.ok(!html.includes('class="preview"') && !html.includes('noindex'));
 const draft = renderPage(page, true);
 assert.ok(draft.includes('class="preview"') && draft.includes('noindex,nofollow') && draft.includes('/preview/exit'));
 // Pages that are not published are left out of the closing list when the published list is known.
 const closing = html.split('class="index"')[1];
 assert.ok(closing.includes('href="/about"') && !closing.includes('href="/learn"'));
 assert.ok(renderMessage('Not <found>', 'Gone').includes('<h1>Not &lt;found&gt;</h1>'));
});

test('the site serves only its fixed static files and reads pages from the CMS', async () => {
 const published = [{ slug: 'home', title: 'Home title.', description: 'Home intro', body: [heading('First'), para('One.')] }, { slug: 'about', title: 'About title.', description: 'About intro', body: [para('x')] }];
 const cms = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (req.headers.authorization !== 'Bearer test-token') { res.writeHead(401); return res.end(); }
  const slug = url.searchParams.get('filters[slug][$eq]');
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ data: slug ? published.filter(p => p.slug === slug) : published }));
 });
 await new Promise(resolve => cms.listen(0, '127.0.0.1', resolve));
 const sitePort = await selectPort();
 const origin = `http://127.0.0.1:${sitePort}`;
 const site = createSite({ siteUrl: origin, cmsUrl: `http://127.0.0.1:${cms.address().port}`, apiToken: 'test-token', previewKey: 'k'.repeat(64) });
 await new Promise(resolve => site.listen(sitePort, '127.0.0.1', resolve));
 try {
  const home = await fetch(origin + '/');
  assert.equal(home.status, 200);
  assert.ok(home.headers.get('content-security-policy').includes("font-src 'self'"));
  const html = await home.text();
  assert.ok(html.includes('Home title.') && html.includes('About title.'));
  const font = await fetch(origin + '/fonts/fraunces.woff2');
  assert.equal(font.status, 200); assert.equal(font.headers.get('content-type'), 'font/woff2');
  assert.equal((await fetch(origin + '/favicon.svg')).headers.get('content-type'), 'image/svg+xml');
  assert.equal((await fetch(origin + '/style.css')).status, 200);
  for (const missing of ['/fonts/server.mjs', '/fonts/', '/server.mjs', '/web-private.json', '/fonts/LICENSE-inter.txt']) assert.equal((await fetch(origin + missing)).status, 404);
  // Raw traversal is rejected before any lookup.
  const raw = await new Promise(resolve => { const socket = net.connect(sitePort, '127.0.0.1', () => socket.write(`GET /fonts/../server.mjs HTTP/1.1\r\nHost: 127.0.0.1:${sitePort}\r\nConnection: close\r\n\r\n`)); let data = ''; socket.on('data', chunk => { data += chunk; }); socket.on('end', () => resolve(data)); });
  assert.ok(raw.startsWith('HTTP/1.1 404'));
  assert.equal((await fetch(origin + '/learn')).status, 404); // in the route list, not published
  assert.equal((await fetch(origin + '/preview?slug=home&token=bad')).status, 401);
  assert.equal((await fetch(origin + '/', { method: 'POST' })).status, 405);
 } finally { site.close(); cms.close(); }
});

test('a restart is offered only for a folder this launcher made, and reuses its port when free', async () => {
 const folder = mkdtempSync(path.join(tmpdir(), 'zeus-runtime-test-'));
 try {
  assert.throws(() => previousRuntime(folder), /not a runtime made by this launcher/);
  for (const name of ['cms-private.json', 'content.db']) writeFileSync(path.join(folder, name), '{}');
  writeFileSync(path.join(folder, 'runtime.json'), JSON.stringify({ created: 6 }));
  assert.throws(() => previousRuntime(folder), /older launcher/);
  writeFileSync(path.join(folder, 'runtime.json'), JSON.stringify({ createdIds: ['a'] }));
  assert.deepEqual(previousRuntime(folder).createdIds, ['a']);
 } finally { rmSync(folder, { recursive: true, force: true }); }
 const free = await selectPort();
 assert.equal(await selectPort(free), free);
 const busy = net.createServer(); await new Promise(resolve => busy.listen(free, '127.0.0.1', resolve));
 try { assert.notEqual(await selectPort(free), free); } finally { busy.close(); }
});
