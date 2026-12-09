import { createHmac, timingSafeEqual } from 'node:crypto';

// The six pages. Slugs match the Strapi Page records; labels are the navigation text.
export const routes = [['home','Home'],['about','About'],['learn','Learn / writing'],['work-with-me','Work with me'],['building-onemind','Building OneMind'],['contact','Contact']];
export const pagePath = slug => slug === 'home' ? '/' : `/${slug}`;
export const routeSlug = pathname => routes.find(([slug]) => pagePath(slug) === pathname)?.[0] ?? null;
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ---- Preview authorization and link safety (unchanged by the redesign) ----
export function authorize(token, key, slug) {
 try {
  if (!key || key.length < 32 || typeof token !== 'string' || token.length > 2000) return null;
  const [body, signature, extra] = token.split('.');
  if (extra || !body || !signature) return null;
  const actual = Buffer.from(signature, 'base64url');
  const expected = createHmac('sha256',key).update(body).digest();
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  const payload = JSON.parse(Buffer.from(body,'base64url').toString());
  const now = Math.floor(Date.now()/1000);
  if (!routes.some(([s])=>s===slug) || payload.slug!==slug || !['draft','published'].includes(payload.status) || !Number.isInteger(payload.exp) || payload.exp<=now || payload.exp>now+900) return null;
  return payload.status;
 } catch { return null; }
}
export function safeLink(value) {
 if (typeof value !== 'string' || /[\s\\\u0000-\u001f]/.test(value)) return null;
 if (routeSlug(value)) return value;
 try { const url = new URL(value); return ['https:','mailto:'].includes(url.protocol) && !url.username && !url.password ? value : null; } catch { return null; }
}

// ---- Strapi "blocks" rich text to HTML ----
function inline(nodes=[]) {
 return nodes.map(n=>{
  if (n.type==='link') { const href = safeLink(n.url); const text=inline(n.children); return href?`<a href="${escape(href)}">${text}</a>`:text; }
  let text=escape(n.text); for (const [flag,tag] of [['bold','strong'],['italic','em'],['code','code'],['underline','u'],['strikethrough','s']]) if(n[flag]) text=`<${tag}>${text}</${tag}>`; return text;
 }).join('');
}
// A paragraph that holds one safe link and nothing else is shown as a call to action.
function soleLink(block) {
 const kids = (block.children ?? []).filter(n => n.type === 'link' || String(n.text ?? '').trim() !== '');
 if (kids.length !== 1 || kids[0].type !== 'link') return null;
 const href = safeLink(kids[0].url);
 return href ? { href, node: kids[0] } : null;
}
function paragraph(block) {
 const link = soleLink(block);
 if (!link) return `<p>${inline(block.children)}</p>`;
 const plain = (link.node.children ?? []).map(n => n.text ?? '').join('');
 // An email address written out as its own link gets the large display treatment.
 if (link.href === `mailto:${plain}`) return `<p class="email"><a href="${escape(link.href)}">${escape(plain)}</a></p>`;
 const label = inline(link.node.children).replace(/\s*→$/, '');
 return `<p class="cta"><a href="${escape(link.href)}">${label} <span class="arrow" aria-hidden="true">→</span></a></p>`;
}
export function renderBlocks(blocks=[]) {
 if (!Array.isArray(blocks)) return '';
 return blocks.map(b=>{
  const text=inline(b.children);
  if(b.type==='heading') { const level = [2,3,4,5,6].includes(b.level)?b.level:2; return `<h${level}>${text}</h${level}>`; }
  if(b.type==='quote') return `<blockquote>${text}</blockquote>`;
  if(b.type==='code') return `<pre><code>${text}</code></pre>`;
  if(b.type==='list') { const tag=b.format==='ordered'?'ol':'ul'; return `<${tag}>${(b.children??[]).map(n=>n.type==='list'?renderBlocks([n]):`<li>${inline(n.children)}</li>`).join('')}</${tag}>`; }
  return b.type==='paragraph'?paragraph(b):'';
 }).join('');
}
// Every "Heading 2" in the page body starts a new numbered section.
export function splitSections(blocks=[]) {
 const lead = [], sections = [];
 for (const b of Array.isArray(blocks) ? blocks : []) {
  if (b.type === 'heading' && b.level === 2) sections.push({ heading: b, blocks: [] });
  else (sections.at(-1)?.blocks ?? lead).push(b);
 }
 return { lead, sections };
}

// ---- Pictures from the Strapi Media Library ----
// The CMS stays private, so the website serves uploaded pictures itself under the same path
// (/uploads/<file>, see server.mjs). Only plain raster file names are accepted: no folders,
// no SVG (it can carry script), no outside address.
export const UPLOAD_PATH = /^\/uploads\/[A-Za-z0-9][A-Za-z0-9_.-]{0,200}\.(png|jpe?g|webp|avif|gif)$/i;
export const uploadPath = value => typeof value === 'string' && UPLOAD_PATH.test(value) && !value.includes('..') ? value : null;
// One <img> with responsive copies (Strapi makes small/medium/large/xlarge on upload).
export function picture(media, { sizes = '100vw', cls = '', eager = false } = {}) {
 const src = uploadPath(media?.url);
 if (!src) return '';
 const copies = Object.values(media.formats ?? {}).filter(f => uploadPath(f?.url) && Number.isInteger(f.width)).sort((a, b) => a.width - b.width);
 if (Number.isInteger(media.width)) copies.push({ url: src, width: media.width });
 const srcset = copies.length > 1 ? ` srcset="${copies.map(f => `${escape(f.url)} ${f.width}w`).join(', ')}" sizes="${escape(sizes)}"` : '';
 const box = Number.isInteger(media.width) && Number.isInteger(media.height) ? ` width="${media.width}" height="${media.height}"` : '';
 // The alternative text is set per picture in the Media Library; without one the picture is decorative.
 return `<img${cls ? ` class="${cls}"` : ''} src="${escape(src)}"${srcset}${box} alt="${escape(media.alternativeText ?? '')}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
}

// A place kept for a real photograph from Zeus. It says so plainly; it is never filled with a
// stock or generated photo. Adding a Cover picture to the page in Strapi replaces it.
export function photoSlot(label, shape = 'portrait') {
 return `<figure class="slot slot-${shape}" data-photo-slot><div class="slot-art" aria-hidden="true"><svg viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice"><g class="slot-lines">${Array.from({ length: 14 }, (_, i) => `<circle cx="200" cy="230" r="${30 + i * 26}"/>`).join('')}</g><path class="slot-frame" d="M24 24h56M24 24v56M376 24h-56M376 24v56M24 476h56M24 476v-56M376 476h-56M376 476v-56"/></svg></div><figcaption><span class="slot-tag">Photo to come</span><span class="slot-label">${escape(label)}</span></figcaption></figure>`;
}

// ---- Generated graphics (drawn in code, not photographs) ----
// A small seeded random source, so a page always draws the same picture.
function seeded(text) { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }
const round = n => Math.round(n * 10) / 10;
// Contour lines like a trail map: the backdrop of every page opening.
export function contours(slug) {
 const rand = seeded(slug || 'zeus');
 const lines = [];
 for (let i = 0; i < 26; i++) {
  const base = 40 + i * 34, a = 18 + rand() * 30, f = 0.002 + rand() * 0.003, p = rand() * 6.3, b = 8 + rand() * 14, g = 0.006 + rand() * 0.004, q = rand() * 6.3;
  const pts = [];
  for (let x = -40; x <= 1480; x += 40) pts.push(`${x},${round(base + a * Math.sin(x * f + p) + b * Math.sin(x * g + q) - x * 0.12)}`);
  lines.push(`<polyline class="${i % 5 === 0 ? 'c-major' : 'c-minor'}" points="${pts.join(' ')}"/>`);
 }
 return `<svg class="contours" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${lines.join('')}</svg>`;
}
// Simple line glyphs for numbered chapters.
const glyphs = [
 '<circle cx="60" cy="60" r="44"/><circle cx="60" cy="60" r="28"/><circle cx="60" cy="60" r="10" class="g-fill"/><path d="M60 4v20M60 96v20M4 60h20M96 60h20"/>',
 '<rect x="22" y="70" width="76" height="22" rx="4"/><rect x="30" y="46" width="60" height="22" rx="4"/><rect x="38" y="22" width="44" height="22" rx="4" class="g-fill"/>',
 '<circle cx="60" cy="36" r="16" class="g-fill"/><path d="M24 104c0-22 16-38 36-38s36 16 36 38"/><path d="M8 60h14M98 60h14"/>',
 '<path d="M14 96 46 50l20 26 16-20 24 40z"/><circle cx="88" cy="28" r="10" class="g-fill"/>',
 '<path d="M20 60h80M60 20v80"/><circle cx="60" cy="60" r="40"/><circle cx="60" cy="60" r="6" class="g-fill"/>',
 '<path d="M16 80c16-40 72-40 88 0"/><path d="M30 80c10-24 50-24 60 0"/><circle cx="60" cy="80" r="8" class="g-fill"/>',
];
const glyph = i => `<svg class="glyph" viewBox="0 0 120 120" aria-hidden="true" focusable="false">${glyphs[i % glyphs.length]}</svg>`;

// ---- Page shell ----
const two = n => String(n).padStart(2,'0');
const labelOf = slug => routes.find(([s]) => s === slug)?.[1] ?? '';
const indexOf = slug => routes.findIndex(([s]) => s === slug);
// When a title has two or more sentences, the last one is set in italics.
function titleHtml(title) {
 const m = /^(.+[.!?])\s+([^.!?]+[.!?])$/s.exec(String(title ?? '').trim());
 return m ? `${escape(m[1])} <em>${escape(m[2])}</em>` : escape(title);
}
// The three names, kept apart on purpose. Wording mirrors the published page copy.
const identity = [
 ['person', 'Person', 'Zeus Delacruz', 'Technology founder and father of four.', '/about'],
 ['business', 'Business and method', 'OneMind', 'Education is its cornerstone.', '/building-onemind'],
 ['software', 'Software, in progress', 'ONEMINDOS', 'Unfinished. Not a finished product you can buy here.', '/building-onemind'],
];
const identityCard = () => `<aside class="identity" aria-label="Zeus Delacruz, OneMind and ONEMINDOS"><p class="identity-cap">Three names, three things</p><ol>${identity.map(([kind,tag,name,note,href]) => `<li class="who who-${kind}"><span class="sigil" aria-hidden="true"></span><span class="tag">${tag}</span><a class="name" href="${href}">${name}</a><span class="note">${note}</span></li>`).join('')}</ol></aside>`;
const wordmark = `<a class="wordmark" href="/"><span class="mark" aria-hidden="true">ZD</span><span class="word">Zeus Delacruz</span></a>`;

function head({ title, description, draft, image }) {
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · Zeus Delacruz</title><meta name="description" content="${escape(description)}"><meta property="og:type" content="website"><meta property="og:site_name" content="Zeus Delacruz"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">${image ? `<meta property="og:image" content="${escape(image)}"><meta name="twitter:card" content="summary_large_image">` : ''}<meta name="theme-color" content="#0d0b09"><meta name="color-scheme" content="light dark">${draft?'<meta name="robots" content="noindex,nofollow">':''}<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="preload" href="/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/style.css"></head>`;
}
function header(slug) {
 const nav = routes.map(([s,label])=>`<a href="${pagePath(s)}"${slug===s?' aria-current="page"':''}>${label}</a>`).join('');
 return `<header class="site-header"><div class="wrap">${wordmark}<nav aria-label="Main">${nav}</nav><details class="mobile-menu"><summary>Menu</summary><nav aria-label="Mobile">${nav}</nav></details></div></header>`;
}
function footer() {
 return `<footer class="site-footer"><div class="wrap"><div class="foot-brand">${wordmark}<p>Personal notes on learning and building sovereign systems.</p></div><ul class="legend" aria-label="Who is who">${identity.map(([kind,tag,name]) => `<li class="who-${kind}"><strong>${name}</strong><span>${tag}</span></li>`).join('')}</ul><a class="foot-contact" href="/contact">Contact Zeus <span aria-hidden="true">→</span></a></div></footer>`;
}
// The six pages drawn as stops on one trail. Each page marks where the visitor is.
function trail(slug) {
 const at = indexOf(slug), n = routes.length, W = 1200, H = 120;
 const ys = [78, 44, 70, 34, 62, 30];
 const pts = routes.map((_, i) => [round((i + 0.5) * W / n), ys[i]]);
 const curve = list => list.map(([x, y], i) => { if (!i) return `M${x} ${y}`; const [px, py] = list[i - 1]; const mx = round((px + x) / 2); return `C${mx} ${py} ${mx} ${y} ${x} ${y}`; }).join('');
 const walked = at > 0 ? `<path class="t-walked" d="${curve(pts.slice(0, at + 1))}"/>` : '';
 const dots = pts.map(([x, y], i) => `<circle class="${i < at ? 't-past' : i === at ? 't-here' : 't-next'}" cx="${x}" cy="${y}" r="${i === at ? 9 : 6}"/>${i === at ? `<circle class="t-ring" cx="${x}" cy="${y}" r="9"/>` : ''}`).join('');
 const stops = routes.map(([s, label], i) => `<li${i === at ? ' class="here"' : ''}><a href="${pagePath(s)}"${i === at ? ' aria-current="page"' : ''}><span class="t-num">${two(i + 1)}</span><span class="t-label">${escape(label)}</span></a></li>`).join('');
 return `<nav class="trail" aria-label="The six pages of this site"><div class="wrap"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false"><path class="t-route" d="${curve(pts)}"/>${walked}${dots}</svg><ol>${stops}</ol></div></nav>`;
}
// Closing band: the contact page's own title and description, then the other pages by their real titles.
function closing(slug, index) {
 const contact = index.find(p => p.slug === 'contact');
 // The contact page is already the invitation on the left, so it is not repeated in the list.
 const others = routes.filter(([s]) => s !== slug && (s !== 'contact' || slug === 'contact') && (!index.length || index.some(p => p.slug === s)));
 const rows = others.map(([s,label]) => { const title = index.find(p => p.slug === s)?.title; return `<a href="${pagePath(s)}"><span class="label"><b>${two(indexOf(s) + 1)}</b> ${escape(label)}</span><span class="title">${escape(title ?? label)}</span><span class="arrow" aria-hidden="true">→</span></a>`; }).join('');
 const invite = slug !== 'contact' ? `<div class="invite"><p class="eyebrow">Contact</p>${contact ? `<h2>${titleHtml(contact.title)}</h2><p>${escape(contact.description)}</p>` : ''}<a class="btn btn-light" href="/contact">Get in touch <span class="arrow" aria-hidden="true">→</span></a></div>` : `<div class="invite"><p class="eyebrow">Keep reading</p><a class="btn btn-light" href="/learn">Explore the writing <span class="arrow" aria-hidden="true">→</span></a></div>`;
 return `<section class="closing" aria-label="Explore the site">${contours(`closing-${slug}`)}<div class="wrap">${invite}<div class="index">${rows}</div></div></section>`;
}
// The older page layout: the Body field, split into numbered chapters at each Heading 2.
function body(page) {
 const { lead, sections } = splitSections(page.body);
 if (!lead.length && !sections.length) return '';
 const leadHtml = lead.length ? `<div class="prose lead">${renderBlocks(lead)}</div>` : '';
 const home = page.slug === 'home';
 const items = sections.map((s,i) => `<section class="sec"><header class="sec-head">${home ? glyph(i) : ''}<span class="num" aria-hidden="true">${two(i+1)}</span><h2>${inline(s.heading.children)}</h2></header><div class="prose">${renderBlocks(s.blocks)}</div></section>`).join('');
 return `<div class="reading"><div class="wrap">${leadHtml}<div class="secs ${home?'secs-grid':'secs-rows'}">${items}</div></div></div>`;
}
// A band of large moving words between the opening and the reading. Words come from the home eyebrow.
const marquee = () => { const run = '<span>Learn</span><i>✦</i><span>Build</span><i>✦</i><span>Own</span><i>✦</i>'; return `<div class="marquee" aria-hidden="true"><div class="marquee-track">${run.repeat(6)}</div></div>`; };
// Photographs Zeus has been asked for. Each one is a labelled empty place until he sends it.
const journeySlots = () => `<section class="journey" aria-labelledby="journey-h"><div class="wrap"><div class="journey-head"><p class="eyebrow"><span>✦</span> The journey, in pictures</p><h2 id="journey-h">Real photographs <em>are on their way.</em></h2><p>These places are kept for Zeus's own photos of the work. Nothing here is a stock image.</p></div><div class="journey-grid">${photoSlot('The machines running OneMind at home', 'wide')}${photoSlot('The OneMind phone app, in hand', 'portrait')}${photoSlot('Zeus at work', 'portrait')}</div></div></section>`;

// A place kept for a founder video from Zeus. Marked plainly; nothing plays until he supplies one.
export function videoSlot(label) {
 return `<figure class="slot slot-video" data-video-slot><div class="slot-art" aria-hidden="true"><svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><g class="slot-lines">${Array.from({ length: 18 }, (_, i) => `<circle cx="800" cy="450" r="${60 + i * 48}"/>`).join('')}</g><circle class="slot-play-ring" cx="800" cy="450" r="74"/><path class="slot-play" d="M776 410v80l66-40z"/></svg></div><figcaption><span class="slot-tag">Video to come</span><span class="slot-label">${escape(label)}</span></figcaption></figure>`;
}
const founderVideo = () => `<section class="film" aria-labelledby="film-h"><div class="wrap"><div class="film-head"><p class="eyebrow"><span>✦</span> In his own words</p><h2 id="film-h">A short video from Zeus <em>is on its way.</em></h2></div>${videoSlot('A founder video from Zeus')}</div></section>`;

// ---- Structured sections (the Strapi "Sections" dynamic zone) ----
const linkButtons = (links, light = false) => {
 const items = (Array.isArray(links) ? links : []).slice(0, 2).map(l => { const href = safeLink(l?.url); if (!href || typeof l?.label !== 'string') return ''; const primary = l.style !== 'secondary'; return `<a class="btn ${primary ? (light ? 'btn-light' : 'btn-primary') : 'btn-ghost'}" href="${escape(href)}">${escape(l.label)}${primary ? ' <span class="arrow" aria-hidden="true">→</span>' : ''}</a>`; }).join('');
 return items ? `<div class="actions">${items}</div>` : '';
};
const blockHead = (heading, lede) => (heading || lede) ? `<header class="blk-head">${heading ? `<h2>${escape(heading)}</h2>` : ''}${lede ? `<p class="blk-lede">${escape(lede)}</p>` : ''}</header>` : '';
export const sectionKinds = ['sections.hero', 'sections.rich-text', 'sections.image', 'sections.feature-list', 'sections.quote', 'sections.call-to-action'];
export function renderSection(s) {
 switch (s?.__component) {
  case 'sections.hero': return typeof s.heading === 'string' ? `<section class="blk blk-hero">${contours(s.heading)}<div class="wrap"><div>${s.eyebrow ? `<p class="eyebrow">${escape(s.eyebrow)}</p>` : ''}<h2>${titleHtml(s.heading)}</h2>${s.lede ? `<p class="intro">${escape(s.lede)}</p>` : ''}${linkButtons(s.links, true)}</div>${s.image ? `<div class="blk-hero-media">${picture(s.image, { sizes: '(min-width: 1020px) 40vw, 100vw' })}</div>` : ''}</div></section>` : '';
  case 'sections.rich-text': return Array.isArray(s.body) ? `<section class="blk blk-text"><div class="wrap">${s.heading ? `<header class="blk-head"><h2>${escape(s.heading)}</h2></header>` : ''}<div class="prose">${renderBlocks(s.body)}</div></div></section>` : '';
  case 'sections.image': { const img = picture(s.image, { sizes: s.layout === 'inset' ? '(min-width: 900px) 720px, 100vw' : '100vw' }); const layout = ['inset', 'wide', 'full'].includes(s.layout) ? s.layout : 'wide'; return img ? `<figure class="blk blk-image blk-image-${layout}">${layout === 'full' ? img : `<div class="wrap">${img}</div>`}${s.caption ? `<figcaption class="wrap">${escape(s.caption)}</figcaption>` : ''}</figure>` : ''; }
  case 'sections.feature-list': { const items = (Array.isArray(s.items) ? s.items : []).filter(f => typeof f?.title === 'string'); return items.length ? `<section class="blk blk-features"><div class="wrap">${blockHead(s.heading, s.lede)}<ol class="features">${items.map((f, i) => `<li>${glyph(i)}<span class="num">${two(i + 1)}</span><h3>${escape(f.title)}</h3>${f.text ? `<p>${escape(f.text)}</p>` : ''}</li>`).join('')}</ol></div></section>` : ''; }
  case 'sections.quote': return typeof s.quote === 'string' ? `<section class="blk blk-quote"><div class="wrap"><figure><blockquote><p>${escape(s.quote)}</p></blockquote>${s.attribution ? `<figcaption>${escape(s.attribution)}</figcaption>` : ''}</figure></div></section>` : '';
  case 'sections.call-to-action': return typeof s.heading === 'string' ? `<section class="blk blk-cta"><div class="wrap"><div><h2>${titleHtml(s.heading)}</h2>${s.lede ? `<p>${escape(s.lede)}</p>` : ''}</div>${linkButtons(s.links, true)}</div></section>` : '';
  default: return '';
 }
}

const previewBar = `<aside class="preview"><div class="wrap"><strong>Draft preview</strong><span>Not published yet. Only this page is in draft mode; press Publish in Strapi to make it live.</span><a href="/preview/exit">Return to published site</a></div></aside>`;
// Photographs each page keeps a place for until Zeus supplies them (or a Cover is set in Strapi).
const slotFor = { home: ['Zeus, a current portrait', 'portrait'], about: ['Zeus, a current portrait', 'portrait'], 'building-onemind': ['The machines running OneMind', 'wide'] };


// Renders one Page record. Works with both content models: the older one (title, description,
// body) and the structured one (sections, cover, seo, site). `origin` is the site's own address,
// used only to make the sharing picture an absolute link.
export function renderPage(page, draft=false, index=[], { origin } = {}) {
 const slug = page.slug, home = slug === 'home', at = indexOf(slug);
 const sections = (Array.isArray(page.sections) ? page.sections : []).filter(s => sectionKinds.includes(s?.__component));
 // A Hero as the first section takes over the page opening; the title and description stay the fallback.
 const lead = sections[0]?.__component === 'sections.hero' && typeof sections[0].heading === 'string' ? sections.shift() : null;
 const showIdentity = home || slug === 'building-onemind';
 const links = lead ? linkButtons(lead.links) : '';
 const actions = links || (home ? `<div class="actions"><a class="btn btn-primary" href="/learn">Read the notes <span class="arrow" aria-hidden="true">→</span></a><a class="btn btn-ghost" href="/contact">Get in touch</a></div>` : '');
 const eyebrow = lead?.eyebrow ? escape(lead.eyebrow) : home ? '<span>✦</span> Learn. Build. Own.' : `<span>${two(at+1)} / ${two(routes.length)}</span> ${escape(labelOf(slug))}`;
 const heading = lead ? titleHtml(lead.heading) : titleHtml(page.title);
 const intro = lead ? (lead.lede ?? '') : page.description;
 const image = lead?.image ?? page.cover;
 const img = picture(image, { sizes: '(min-width: 1020px) 40vw, 100vw', cls: 'hero-img', eager: true });
 const slot = slotFor[slug];
 const media = img ? `<div class="hero-media has-photo">${img}</div>` : slot ? `<div class="hero-media">${photoSlot(...slot)}</div>` : `<div class="hero-media hero-numeral" aria-hidden="true"><span>${two(at + 1)}</span></div>`;
 const hero = `<section class="hero hero-${escape(slug)}">${contours(slug)}<div class="hero-glow" aria-hidden="true"></div><div class="wrap"><div class="hero-copy"><p class="eyebrow">${eyebrow}</p><h1>${heading}</h1>${intro ? `<p class="intro">${escape(intro)}</p>` : ''}${actions}</div>${media}</div></section>`;
 const names = showIdentity ? `<section class="names" aria-label="Who is who"><div class="wrap">${identityCard()}</div></section>` : '';
 const seo = page.seo && typeof page.seo === 'object' ? page.seo : {};
 const share = uploadPath(seo.shareImage?.url) ?? uploadPath(page.cover?.url);
 const meta = { title: typeof seo.metaTitle === 'string' && seo.metaTitle ? seo.metaTitle : page.title, description: typeof seo.metaDescription === 'string' && seo.metaDescription ? seo.metaDescription : page.description, draft, image: share && origin ? new URL(share, origin).href : null };
 return `${head(meta)}<body><a class="skip" href="#main">Skip to content</a>${draft?previewBar:''}${header(slug)}<main id="main" class="page-${escape(slug)}">${hero}${trail(slug)}${names}${home ? marquee() : ''}${home ? founderVideo() : ''}${body(page)}${sections.map(renderSection).join('')}${home ? journeySlots() : ''}${closing(slug,index)}</main>${footer()}</body></html>`;
}
// Plain message page (not found, not published, CMS down) in the same shell.
export function renderMessage(title, text) {
 return `${head({title,description:text,draft:true})}<body><a class="skip" href="#main">Skip to content</a>${header(null)}<main id="main" class="page-message"><section class="hero">${contours(title)}<div class="hero-glow" aria-hidden="true"></div><div class="wrap"><div class="hero-copy"><h1>${escape(title)}</h1><p class="intro">${escape(text)}</p><div class="actions"><a class="btn btn-primary" href="/">Return home <span class="arrow" aria-hidden="true">→</span></a></div></div></div></section></main>${footer()}</body></html>`;
}
