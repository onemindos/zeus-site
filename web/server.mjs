import http from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authorize, escape, pagePath, renderPage, routeSlug } from './lib.mjs';
export function readConfig(filename) {
 if (!filename || (statSync(filename).mode & 0o077)) throw new Error('Private mode-0600 configuration required');
 const config = JSON.parse(readFileSync(filename,'utf8'));
 const site = new URL(config.siteUrl), cms = new URL(config.cmsUrl);
 for (const url of [site,cms]) if (url.username || url.password || url.pathname!=='/' || url.search || url.hash || !(url.protocol==='https:' || (url.protocol==='http:' && url.hostname==='127.0.0.1'))) throw new Error('HTTPS or explicit loopback origin required');
 if (!config.apiToken || !config.previewKey || config.previewKey.length < 32) throw new Error('Scoped CMS token and preview signing key required');
 return config;
}
export function createSite(config) {
 const origin = new URL(config.siteUrl), cms = new URL(config.cmsUrl);
 const css = readFileSync(new URL('./style.css',import.meta.url));
 return http.createServer(async(req,res)=>{
  const headers = {'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':`default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${cms.origin}; object-src 'none'`,'Content-Type':'text/html; charset=utf-8','Vary':'Cookie'};
  const send=(status,body,extra={})=>{res.writeHead(status,{...headers,...extra});res.end(body);};
  const cookie=(value,age)=>`zeus_preview=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${origin.protocol==='https:'?'; Secure':''}`;
  try {
   if (req.headers.host!==origin.host) return send(421,'Unexpected host');
   if (!['GET','HEAD'].includes(req.method)) return send(405,'Method not allowed',{'Allow':'GET, HEAD'});
   const url = new URL(req.url,origin);
   // Exact raw paths prevent normalization turning traversal into an allowed route.
   const rawPath = req.url.split('?')[0];
   if (rawPath!==url.pathname) return send(404,'Not found');
   if (url.pathname==='/style.css') return send(200,req.method==='HEAD'?'':css,{'Content-Type':'text/css; charset=utf-8'});
   if (url.pathname==='/preview/exit') return send(303,'',{'Location':'/','Set-Cookie':cookie('',0)});
   if (url.pathname==='/preview') {
    const slug=url.searchParams.get('slug'), token=url.searchParams.get('token');
    const status=authorize(token,config.previewKey,slug);
    if(!status) return send(401,'Preview authorization is missing, invalid, or expired. Open Preview again in Strapi.');
    return send(303,'',{'Location':pagePath(slug),'Set-Cookie':cookie(status==='draft'?token:'',status==='draft'?900:0)});
   }
   const slug=routeSlug(url.pathname);
   if(!slug) return send(404,'Page not found. <a href="/">Return home</a>');
   let token=(req.headers.cookie??'').split(';').map(v=>v.trim()).find(v=>v.startsWith('zeus_preview='))?.slice('zeus_preview='.length);
   let draft=false;
   // A preview cookie only authorizes its signed page. Other routes stay published.
   if(token && authorize(token,config.previewKey,slug)==='draft') draft=true;
   const query = new URLSearchParams({'filters[slug][$eq]':slug,status:draft?'draft':'published','pagination[pageSize]':'1'});
   const response=await fetch(`${cms.origin}/api/pages?${query}`,{headers:{Authorization:`Bearer ${config.apiToken}`},redirect:'error',signal:AbortSignal.timeout(5000),cache:'no-store'});
   if(!response.ok) throw new Error('CMS unavailable');
   const {data}=await response.json();
   const page=data?.[0];
   if(!page) return send(404,'This page has not been published. <a href="/">Return home</a>');
   if(page.slug!==slug || typeof page.title!=='string' || !Array.isArray(page.body)) throw new Error('Invalid CMS content');
   return send(200,req.method==='HEAD'?'':renderPage(page,draft),draft?{'X-Robots-Tag':'noindex, nofollow'}:{});
  } catch { send(503,`<h1>Content is temporarily unavailable</h1><p>Please try again shortly.</p><a href="${escape('/contact')}">Contact</a>`); }
 });
}
if(process.argv[1]===fileURLToPath(import.meta.url)) {
 const config=readConfig(process.env.WEBSITE_CONFIG_FILE);
 const server=createSite(config);
 const origin=new URL(config.siteUrl);
 server.listen(Number(origin.port || (origin.protocol==='https:'?443:80)),'127.0.0.1',()=>console.log(`Website listening on loopback for ${origin.origin}`));
}

