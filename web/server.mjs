import http from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authorize, pagePath, renderMessage, renderPage, routes, routeSlug, sectionKinds, uploadPath } from './lib.mjs';

export function readConfig(filename) {
 if (!filename || (statSync(filename).mode & 0o077)) throw new Error('Private mode-0600 configuration required');
 const config = JSON.parse(readFileSync(filename,'utf8'));
 const site = new URL(config.siteUrl), cms = new URL(config.cmsUrl);
 for (const url of [site,cms]) if (url.username || url.password || url.pathname!=='/' || url.search || url.hash || !(url.protocol==='https:' || (url.protocol==='http:' && url.hostname==='127.0.0.1'))) throw new Error('HTTPS or explicit loopback origin required');
 if (!config.apiToken || !config.previewKey || config.previewKey.length < 32) throw new Error('Scoped CMS token and preview signing key required');
 return config;
}

// Static files are a fixed list read once at startup. No path from a request ever reaches the disk.
const file = name => readFileSync(new URL(`./${name}`, import.meta.url));
function staticFiles() {
 const font = name => [`/fonts/${name}`, { body: file(`fonts/${name}`), type: 'font/woff2', cache: 'public, max-age=604800' }];
 return new Map([
  ['/style.css', { body: file('style.css'), type: 'text/css; charset=utf-8', cache: 'no-cache' }],
  ['/favicon.svg', { body: file('favicon.svg'), type: 'image/svg+xml', cache: 'public, max-age=604800' }],
  ...['zeus-portrait-560.webp', 'zeus-portrait-960.webp'].map(name => [`/photos/${name}`, { body: file(`photos/${name}`), type: 'image/webp', cache: 'public, max-age=604800' }]),
  font('fraunces.woff2'), font('fraunces-italic.woff2'), font('inter.woff2'), font('jetbrains-mono.woff2'),
 ]);
}

// The structured content model: one populate fragment per section kind (the documented Strapi 5
// way to fill a dynamic zone), plus the cover picture and the search and sharing fields.
export const structuredQuery = () => {
 const q = { 'populate[cover]': 'true', 'populate[seo][populate]': '*' };
 for (const kind of sectionKinds) q[`populate[sections][on][${kind}][populate]`] = '*';
 return q;
};
const imageTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif' };

export function createSite(config) {
 const origin = new URL(config.siteUrl), cms = new URL(config.cmsUrl);
 const assets = staticFiles();
 const api = query => fetch(`${cms.origin}/api/pages?${query}`,{headers:{Authorization:`Bearer ${config.apiToken}`},redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'});
 // Published titles of all pages, for the "other pages" list. Optional: the page still renders without it.
 async function publishedIndex() {
  try {
   const response = await api(new URLSearchParams({'fields[0]':'title','fields[1]':'slug','fields[2]':'description',status:'published','pagination[pageSize]':'25'}));
   if (!response.ok) return [];
   const { data } = await response.json();
   return (Array.isArray(data) ? data : []).filter(p => typeof p?.title==='string' && routes.some(([s]) => s===p?.slug)).map(p => ({ slug:p.slug, title:p.title, description: typeof p.description==='string' ? p.description : '' }));
  } catch { return []; }
 }
 // A CMS still on the older model answers 400 to the structured populate; then the plain query is used.
 // It is checked again after a minute, so switching the CMS model needs no website restart.
 let olderModelUntil = 0;
 async function findPage(slug, status) {
  const base = {'filters[slug][$eq]':slug,status,'pagination[pageSize]':'1'};
  if (Date.now() >= olderModelUntil) {
   const response = await api(new URLSearchParams({...base, ...structuredQuery()}));
   if (response.status !== 400) return response;
   olderModelUntil = Date.now() + 60000;
  }
  return api(new URLSearchParams(base));
 }
 // Uploaded pictures are fetched from the private CMS and served from this site's own address.
 async function upload(pathname) {
  const response = await fetch(`${cms.origin}${pathname}`,{redirect:'error',signal:AbortSignal.timeout(10000)});
  const type = imageTypes[pathname.split('.').pop().toLowerCase()];
  const size = Number(response.headers.get('content-length') ?? 0);
  if (!response.ok || size > 26214400) return null;
  const body = Buffer.from(await response.arrayBuffer());
  return body.length > 26214400 ? null : { body, type };
 }
 return http.createServer(async(req,res)=>{
  const headers = {'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':`default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${cms.origin}; object-src 'none'`,'Content-Type':'text/html; charset=utf-8','Vary':'Cookie'};
  const head = req.method==='HEAD';
  const send=(status,body,extra={})=>{res.writeHead(status,{...headers,...extra});res.end(head?'':body);};
  const cookie=(value,age)=>`zeus_preview=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${origin.protocol==='https:'?'; Secure':''}`;
  try {
   if (req.headers.host!==origin.host) return send(421,'Unexpected host');
   if (!['GET','HEAD'].includes(req.method)) return send(405,'Method not allowed',{'Allow':'GET, HEAD'});
   const url = new URL(req.url,origin);
   // Exact raw paths prevent normalization turning traversal into an allowed route.
   const rawPath = req.url.split('?')[0];
   if (rawPath!==url.pathname) return send(404,renderMessage('Page not found','That address is not part of this site.'));
   const asset = assets.get(url.pathname);
   if (asset) return send(200,asset.body,{'Content-Type':asset.type,'Cache-Control':asset.cache});
   if (uploadPath(url.pathname)) {
    const picture = await upload(url.pathname);
    return picture ? send(200,picture.body,{'Content-Type':picture.type,'Cache-Control':'public, max-age=86400'}) : send(404,renderMessage('Page not found','That address is not part of this site.'));
   }
   if (url.pathname==='/preview/exit') return send(303,'',{'Location':'/','Set-Cookie':cookie('',0)});
   if (url.pathname==='/preview') {
    const slug=url.searchParams.get('slug'), token=url.searchParams.get('token');
    const status=authorize(token,config.previewKey,slug);
    if(!status) return send(401,renderMessage('Preview link expired','Preview links last 15 minutes. Open Preview again in Strapi.'));
    return send(303,'',{'Location':pagePath(slug),'Set-Cookie':cookie(status==='draft'?token:'',status==='draft'?900:0)});
   }
   const slug=routeSlug(url.pathname);
   if(!slug) return send(404,renderMessage('Page not found','That address is not part of this site.'));
   const token=(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith('zeus_preview='))?.slice('zeus_preview='.length);
   // A preview cookie only authorizes its signed page. Other routes stay published.
   const draft = Boolean(token && authorize(token,config.previewKey,slug)==='draft');
   const [response,index] = await Promise.all([findPage(slug,draft?'draft':'published'),publishedIndex()]);
   if(!response.ok) throw new Error('CMS unavailable');
   const {data}=await response.json();
   const page=data?.[0];
   // A page whose Site is "onemind" belongs to the OneMind site; an empty Site means this site.
   if(!page || page.site==='onemind') return send(404,renderMessage('Not published yet','This page has not been published.'));
   if(page.slug!==slug || typeof page.title!=='string' || !(Array.isArray(page.body) || Array.isArray(page.sections))) throw new Error('Invalid CMS content');
   return send(200,renderPage(page,draft,index,{origin:origin.origin}),draft?{'X-Robots-Tag':'noindex, nofollow'}:{});
  } catch { send(503,renderMessage('Content is temporarily unavailable','Please try again shortly.')); }
 });
}

if(process.argv[1]===fileURLToPath(import.meta.url)) {
 const config=readConfig(process.env.WEBSITE_CONFIG_FILE);
 const server=createSite(config);
 const origin=new URL(config.siteUrl);
 server.listen(Number(origin.port || (origin.protocol==='https:'?443:80)),'127.0.0.1',()=>console.log(`Website listening on loopback for ${origin.origin}`));
}
