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

// ---- Page shell ----
const two = n => String(n).padStart(2,'0');
const labelOf = slug => routes.find(([s]) => s === slug)?.[1] ?? '';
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
const identityCard = () => `<aside class="identity" aria-label="Zeus Delacruz, OneMind and ONEMINDOS"><p class="identity-cap">Three names, three things</p><ol>${identity.map(([kind,tag,name,note,href]) => `<li class="who who-${kind}"><span class="tag">${tag}</span><a class="name" href="${href}">${name}</a><span class="note">${note}</span></li>`).join('')}</ol></aside>`;
const wordmark = `<a class="wordmark" href="/"><span class="mark" aria-hidden="true">ZD</span><span class="word">Zeus Delacruz</span></a>`;

function head({ title, description, draft }) {
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} · Zeus Delacruz</title><meta name="description" content="${escape(description)}"><meta property="og:type" content="website"><meta property="og:site_name" content="Zeus Delacruz"><meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta name="color-scheme" content="light dark">${draft?'<meta name="robots" content="noindex,nofollow">':''}<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="preload" href="/fonts/fraunces.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/inter.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/style.css"></head>`;
}
function header(slug) {
 const nav = routes.map(([s,label])=>`<a href="${pagePath(s)}"${slug===s?' aria-current="page"':''}>${label}</a>`).join('');
 return `<header class="site-header"><div class="wrap">${wordmark}<nav aria-label="Main">${nav}</nav><details class="mobile-menu"><summary>Menu</summary><nav aria-label="Mobile">${nav}</nav></details></div></header>`;
}
function footer() {
 return `<footer class="site-footer"><div class="wrap"><div class="foot-brand">${wordmark}<p>Personal notes on learning and building sovereign systems.</p></div><ul class="legend" aria-label="Who is who">${identity.map(([kind,tag,name]) => `<li class="who-${kind}"><strong>${name}</strong><span>${tag}</span></li>`).join('')}</ul><a class="foot-contact" href="/contact">Contact Zeus <span aria-hidden="true">→</span></a></div></footer>`;
}
// Closing band: the contact page's own title and description, then the other pages by their real titles.
function closing(slug, index) {
 const contact = index.find(p => p.slug === 'contact');
 // The contact page is already the invitation on the left, so it is not repeated in the list.
 const others = routes.filter(([s]) => s !== slug && (s !== 'contact' || slug === 'contact') && (!index.length || index.some(p => p.slug === s)));
 const rows = others.map(([s,label]) => { const title = index.find(p => p.slug === s)?.title; return `<a href="${pagePath(s)}"><span class="label">${escape(label)}</span><span class="title">${escape(title ?? label)}</span><span class="arrow" aria-hidden="true">→</span></a>`; }).join('');
 const invite = slug !== 'contact' ? `<div class="invite"><p class="eyebrow">Contact</p>${contact ? `<h2>${titleHtml(contact.title)}</h2><p>${escape(contact.description)}</p>` : ''}<a class="btn btn-light" href="/contact">Get in touch <span class="arrow" aria-hidden="true">→</span></a></div>` : `<div class="invite"><p class="eyebrow">Keep reading</p><a class="btn btn-light" href="/learn">Explore the writing <span class="arrow" aria-hidden="true">→</span></a></div>`;
 return `<section class="closing" aria-label="Explore the site"><div class="wrap">${invite}<div class="index">${rows}</div></div></section>`;
}
function body(page) {
 const { lead, sections } = splitSections(page.body);
 const leadHtml = lead.length ? `<div class="prose lead">${renderBlocks(lead)}</div>` : '';
 const items = sections.map((s,i) => `<section class="sec"><header class="sec-head"><span class="num" aria-hidden="true">${two(i+1)}</span><h2>${inline(s.heading.children)}</h2></header><div class="prose">${renderBlocks(s.blocks)}</div></section>`).join('');
 return `<div class="reading"><div class="wrap">${leadHtml}<div class="secs ${page.slug==='home'?'secs-grid':'secs-rows'}">${items}</div></div></div>`;
}
const previewBar = `<aside class="preview"><div class="wrap"><strong>Draft preview</strong><span>Not published yet. Only this page is in draft mode; press Publish in Strapi to make it live.</span><a href="/preview/exit">Return to published site</a></div></aside>`;

export function renderPage(page, draft=false, index=[]) {
 const home = page.slug === 'home';
 const showIdentity = home || page.slug === 'building-onemind';
 const actions = home ? `<div class="actions"><a class="btn btn-primary" href="/learn">Read the notes <span class="arrow" aria-hidden="true">→</span></a><a class="btn btn-ghost" href="/contact">Get in touch</a></div>` : '';
 const eyebrow = home ? 'Learn. Build. Own.' : `<span>${two(routes.findIndex(([s])=>s===page.slug)+1)}</span> ${escape(labelOf(page.slug))}`;
 const hero = `<section class="hero${showIdentity?' hero-split':''}"><div class="wrap"><div class="hero-copy"><p class="eyebrow">${eyebrow}</p><h1>${titleHtml(page.title)}</h1><p class="intro">${escape(page.description)}</p>${actions}</div>${showIdentity?identityCard():''}</div></section>`;
 return `${head({title:page.title,description:page.description,draft})}<body><a class="skip" href="#main">Skip to content</a>${draft?previewBar:''}${header(page.slug)}<main id="main" class="page-${escape(page.slug)}">${hero}${body(page)}${closing(page.slug,index)}</main>${footer()}</body></html>`;
}
// Plain message page (not found, not published, CMS down) in the same shell.
export function renderMessage(title, text) {
 return `${head({title,description:text,draft:true})}<body><a class="skip" href="#main">Skip to content</a>${header(null)}<main id="main" class="page-message"><section class="hero"><div class="wrap"><div class="hero-copy"><h1>${escape(title)}</h1><p class="intro">${escape(text)}</p><div class="actions"><a class="btn btn-primary" href="/">Return home <span class="arrow" aria-hidden="true">→</span></a></div></div></div></section></main>${footer()}</body></html>`;
}
