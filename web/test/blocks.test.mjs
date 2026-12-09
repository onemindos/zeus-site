// The structured Strapi model (Sections dynamic zone, Cover, Search and sharing, Site) and the
// older model (title, description, body) must both render. All values here are test fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { renderPage, renderSection, picture, uploadPath, photoSlot } from '../lib.mjs';
import { createSite, structuredQuery } from '../server.mjs';
import { selectPort } from '../local-preview.mjs';

const media = { url: '/uploads/pic_1.png', width: 1600, height: 900, alternativeText: 'Fixture <alt>', formats: { small: { url: '/uploads/small_pic_1.png', width: 500 }, large: { url: '/uploads/large_pic_1.png', width: 1280 } } };
const link = (label, url, style = 'primary') => ({ label, url, style });

test('only plain uploaded raster files are accepted as pictures', () => {
 for (const ok of ['/uploads/a.png', '/uploads/large_x_9f.JPG', '/uploads/b.webp']) assert.equal(uploadPath(ok), ok);
 for (const bad of ['/uploads/../server.mjs', '/uploads/a.svg', '/uploads/sub/a.png', 'https://evil.example/a.png', '//evil.example/uploads/a.png', '/uploads/.png', '/uploads/a.png?x=1', null, 7]) assert.equal(uploadPath(bad), null);
 const img = picture(media);
 assert.ok(img.includes('src="/uploads/pic_1.png"') && img.includes('/uploads/small_pic_1.png 500w') && img.includes('/uploads/pic_1.png 1600w'));
 assert.ok(img.includes('alt="Fixture &lt;alt&gt;"') && img.includes('width="1600" height="900"') && img.includes('loading="lazy"'));
 assert.equal(picture({ url: 'https://cdn.example/a.png' }), '');
 assert.equal(picture(null), '');
});

test('each section kind renders, escapes its text and drops unsafe links', () => {
 const hero = renderSection({ __component: 'sections.hero', eyebrow: 'Eye', heading: 'One. Two <b>.', lede: 'Lede', links: [link('Go', '/about'), link('Bad', 'javascript:alert(1)'), link('Third', '/learn')] });
 assert.ok(hero.includes('blk-hero') && hero.includes('&lt;b&gt;') && hero.includes('href="/about"') && !hero.includes('javascript') && !hero.includes('Third'));
 const text = renderSection({ __component: 'sections.rich-text', heading: 'H', body: [{ type: 'paragraph', children: [{ type: 'text', text: '<i>x</i>' }] }] });
 assert.ok(text.includes('<h2>H</h2>') && text.includes('&lt;i&gt;x&lt;/i&gt;'));
 for (const layout of ['inset', 'wide', 'full']) assert.ok(renderSection({ __component: 'sections.image', image: media, caption: 'Cap', layout }).includes(`blk-image-${layout}`));
 assert.equal(renderSection({ __component: 'sections.image', image: { url: '/etc/passwd' } }), '');
 const list = renderSection({ __component: 'sections.feature-list', heading: 'F', items: [{ title: 'A', text: 'a' }, { title: 'B' }, { text: 'no title' }] });
 assert.equal(list.split('<li>').length - 1, 2);
 assert.equal(renderSection({ __component: 'sections.feature-list', items: [] }), '');
 const quote = renderSection({ __component: 'sections.quote', quote: '"Q" & <q>', attribution: 'Who' });
 assert.ok(quote.includes('&quot;Q&quot; &amp; &lt;q&gt;') && quote.includes('<figcaption>Who</figcaption>'));
 assert.ok(renderSection({ __component: 'sections.call-to-action', heading: 'Act.', links: [link('Mail', 'mailto:a@b.example')] }).includes('href="mailto:a@b.example"'));
 assert.equal(renderSection({ __component: 'sections.unknown', heading: 'x' }), '');
 assert.equal(renderSection(null), '');
});

test('a first Hero section takes over the opening; Cover and Search fields are used', () => {
 const page = { slug: 'about', title: 'Page title.', description: 'Page description', body: null, cover: media,
  seo: { metaTitle: 'Meta title', metaDescription: 'Meta description', shareImage: { url: '/uploads/share.jpg' } },
  sections: [{ __component: 'sections.hero', eyebrow: 'Hero eye', heading: 'Hero heading.', lede: 'Hero lede', links: [link('Read', '/learn')] }, { __component: 'sections.quote', quote: 'Fixture quote' }] };
 const html = renderPage(page, false, [], { origin: 'https://zeusdelacruz.example' });
 assert.ok(html.includes('<h1>Hero heading.</h1>') && html.includes('Hero lede') && html.includes('Hero eye'));
 assert.ok(!html.includes('<h1>Page title.</h1>'));
 assert.ok(html.includes('<title>Meta title · Zeus Delacruz</title>') && html.includes('content="Meta description"'));
 assert.ok(html.includes('<meta property="og:image" content="https://zeusdelacruz.example/uploads/share.jpg">'));
 assert.ok(html.includes('class="hero-img"') && html.includes('/uploads/pic_1.png'));
 assert.equal(html.split('blk-hero').length - 1, 0); // the lead hero is not repeated as a block
 assert.ok(html.includes('blk-quote'));
});

test('older-model pages still render, with honest photo and video places', () => {
 const home = renderPage({ slug: 'home', title: 'A. B.', description: 'D', body: [{ type: 'heading', level: 2, children: [{ type: 'text', text: 'One' }] }] });
 assert.ok(home.includes('Zeus, a current portrait') && !home.includes('/photos/') && !home.includes('<img'));
 assert.ok(home.includes('data-video-slot') && home.includes('Video to come'));
 assert.ok(renderPage({ slug: 'about', title: 'T', description: 'D', body: [] }).includes('Zeus, a current portrait'));
 assert.ok(home.includes('data-photo-slot') && home.includes('Photo to come'));
 assert.ok(home.includes('class="trail"') && home.includes('aria-current="page"'));
 const building = renderPage({ slug: 'building-onemind', title: 'T', description: 'D', body: [] });
 assert.ok(building.includes('The machines running OneMind') && building.includes('data-photo-slot'));
 const learn = renderPage({ slug: 'learn', title: 'T', description: 'D', body: [] });
 assert.ok(!learn.includes('data-photo-slot') && learn.includes('hero-numeral'));
 // A Cover picture set in Strapi replaces the opening slot.
 assert.ok(!renderPage({ slug: 'home', title: 'T', description: 'D', body: [], cover: media }).includes('Zeus, a current portrait'));
 assert.ok(photoSlot('A <b>').includes('A &lt;b&gt;'));
});

test('the server asks for sections, falls back for the older model, hides OneMind pages and serves uploads', async () => {
 let structured = true;
 const seen = [];
 const pages = { home: { slug: 'home', title: 'Home.', description: 'D', body: [], sections: [{ __component: 'sections.quote', quote: 'Fixture quote' }] }, about: { slug: 'about', title: 'About.', description: 'D', site: 'onemind', body: [] } };
 const cms = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname.startsWith('/uploads/')) { if (url.pathname === '/uploads/pic.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end('PNGDATA'); } res.writeHead(404); return res.end(); }
  if (req.headers.authorization !== 'Bearer t') { res.writeHead(401); return res.end(); }
  const hasPopulate = [...url.searchParams.keys()].some(k => k.startsWith('populate['));
  seen.push(hasPopulate);
  if (hasPopulate && !structured) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"Invalid key sections"}}'); }
  const slug = url.searchParams.get('filters[slug][$eq]');
  res.writeHead(200, { 'Content-Type': 'application/json' });
  const page = pages[slug];
  res.end(JSON.stringify({ data: slug ? (page ? [structured ? page : { ...page, sections: undefined }] : []) : [] }));
 });
 await new Promise(r => cms.listen(0, '127.0.0.1', r));
 const port = await selectPort(); const origin = `http://127.0.0.1:${port}`;
 const site = createSite({ siteUrl: origin, cmsUrl: `http://127.0.0.1:${cms.address().port}`, apiToken: 't', previewKey: 'k'.repeat(64) });
 await new Promise(r => site.listen(port, '127.0.0.1', r));
 try {
  assert.ok(Object.keys(structuredQuery()).includes('populate[sections][on][sections.hero][populate]'));
  const home = await fetch(origin + '/');
  assert.equal(home.status, 200);
  assert.ok((await home.text()).includes('Fixture quote'));
  assert.equal((await fetch(origin + '/about')).status, 404); // Site = onemind belongs to the other site
  structured = false; pages.home.body = [{ type: 'paragraph', children: [{ type: 'text', text: 'Older body' }] }];
  const older = await fetch(origin + '/');
  assert.equal(older.status, 200);
  assert.ok((await older.text()).includes('Older body'));
  const pic = await fetch(origin + '/uploads/pic.png');
  assert.equal(pic.status, 200); assert.equal(pic.headers.get('content-type'), 'image/png'); assert.equal(await pic.text(), 'PNGDATA');
  for (const bad of ['/uploads/missing.png', '/uploads/a.svg', '/uploads/pic.png.svg', '/uploads/%2e%2e/pic.png']) assert.equal((await fetch(origin + bad)).status, 404);
  assert.equal((await fetch(origin + '/photos/zeus-portrait-560.webp')).status, 404);
 } finally { site.close(); cms.close(); }
});
