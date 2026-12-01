import { createHmac, timingSafeEqual } from 'node:crypto';
export const routes = [['home','Home'],['about','About'],['learn','Learn / writing'],['work-with-me','Work with me'],['building-onemind','Building OneMind'],['contact','Contact']];
export const pagePath = slug => slug === 'home' ? '/' : `/${slug}`;
export const routeSlug = pathname => routes.find(([slug]) => pagePath(slug) === pathname)?.[0] ?? null;
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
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
function inline(nodes=[]) {
 return nodes.map(n=>{
  if (n.type==='link') { const href = safeLink(n.url); const text=inline(n.children); return href?`<a href="${escape(href)}">${text}</a>`:text; }
  let text=escape(n.text); for (const [flag,tag] of [['bold','strong'],['italic','em'],['code','code'],['underline','u'],['strikethrough','s']]) if(n[flag]) text=`<${tag}>${text}</${tag}>`; return text;
 }).join('');
}
export function renderBlocks(blocks=[]) {
 if (!Array.isArray(blocks)) return '';
 return blocks.map(b=>{
  const text=inline(b.children);
  if(b.type==='heading') { const level = [2,3,4,5,6].includes(b.level)?b.level:2; return `<h${level}>${text}</h${level}>`; }
  if(b.type==='quote') return `<blockquote>${text}</blockquote>`;
  if(b.type==='code') return `<pre><code>${text}</code></pre>`;
  if(b.type==='list') { const tag=b.format==='ordered'?'ol':'ul'; return `<${tag}>${(b.children??[]).map(n=>n.type==='list'?renderBlocks([n]):`<li>${inline(n.children)}</li>`).join('')}</${tag}>`; }
  return b.type==='paragraph'?`<p>${text}</p>`:'';
 }).join('');
}
export function renderPage(page, draft=false) {
 const nav = routes.map(([s,label])=>`<a href="${pagePath(s)}"${page.slug===s?' aria-current="page"':''}>${label}</a>`).join('');
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(page.title)} · Zeus Delacruz</title><meta name="description" content="${escape(page.description)}">${draft?'<meta name="robots" content="noindex,nofollow">':''}<link rel="stylesheet" href="/style.css"></head><body><a class="skip" href="#main">Skip to content</a>${draft?'<aside class="preview">Private draft preview · Only this page is in draft mode. <a href="/preview/exit">Return to published site</a></aside>':''}<header><a class="wordmark" href="/">ZEUS<span>DELACRUZ</span><i aria-hidden="true">.</i></a><nav aria-label="Main">${nav}</nav><details class="mobile-menu"><summary>Menu</summary><nav aria-label="Mobile">${nav}</nav></details></header><main id="main" class="page-${escape(page.slug)}"><section class="hero"><div class="eyebrow">ZEUS DELACRUZ <span aria-hidden="true">/</span> ${escape(routes.find(([s])=>s===page.slug)?.[1])}</div><h1>${escape(page.title)}</h1><p class="intro">${escape(page.description)}</p><a class="primary" href="${page.slug==='contact'?'/learn':'/contact'}">${page.slug==='contact'?'Explore the writing':'Get in touch'} <span aria-hidden="true">↗</span></a><div class="hero-rule" aria-hidden="true"><span>ZD</span><span>LEARN. BUILD. OWN.</span></div></section><section class="reading"><div class="margin-note"><span aria-hidden="true">${String(routes.findIndex(([s])=>s===page.slug)+1).padStart(2,'0')}</span><p>${escape(routes.find(([s])=>s===page.slug)?.[1])}</p></div><article>${renderBlocks(page.body)}</article></section><section class="explore" aria-label="Explore the site">${routes.filter(([s])=>s!==page.slug).map(([s,label])=>`<a href="${pagePath(s)}"><span>${escape(label)}</span><span aria-hidden="true">↗</span></a>`).join('')}</section></main><footer><a class="wordmark" href="/">ZEUS DELACRUZ.</a><p>Personal notes on learning and building sovereign systems.</p><a href="/contact">Contact Zeus ↗</a></footer></body></html>`;
}
