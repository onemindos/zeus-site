// Real retained SQLite CMS integration + browser proof; no mocked HTTP responses.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from '@playwright/test';
import {runtime,command} from './control.mjs';
import {routes,pagePath} from './lib.mjs';
import {ownsListener} from './local-preview.mjs';
const folder=process.argv[2], out=process.argv[3];
assert.ok(folder&&out,'runtime folder and new evidence folder required');
mkdirSync(out,{recursive:true});
const state=runtime(folder),edit=request=>command(state.socket,request);
assert.ok(ownsListener(state.cmsPid,Number(new URL(state.cmsUrl).port)));
assert.ok(ownsListener(state.webPid,Number(new URL(state.siteUrl).port)));
const results=[];
function pass(name){results.push(name);console.log(`PASS ${name}`);}
for(const [slug] of routes)await edit({op:'publish',slug});
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
const page=await context.newPage();const errors=[];
page.on('pageerror',()=>errors.push('browser page error'));
const privateValues=Object.values(JSON.parse(readFileSync(`${folder}/web-private.json`))).filter(v=>typeof v==='string'&&!v.startsWith('http'));
for(const [slug]of routes){
 const response=await page.goto(state.siteUrl+pagePath(slug));assert.equal(response.status(),200);
 assert.ok(await page.locator('h1').innerText());
 const html=await page.content();for(const value of privateValues)assert.ok(!html.includes(value));
 const links=await page.locator('a').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('href')));
 for(const href of new Set(links)){
  assert.ok(href&&href!=='#');
  if(href.startsWith('/')&&!href.startsWith('//'))assert.equal((await fetch(state.siteUrl+href)).status,200);
  else assert.ok(href==='#main'||href==='mailto:zeus@zeusdelacruz.com');
 }
 await page.screenshot({path:`${out}/${slug}-desktop.png`,fullPage:true});
}
pass('six published CMS-fed routes, reachable internal links, no browser token exposure');
await page.setViewportSize({width:390,height:844});
for(const [slug]of routes){
 await page.goto(state.siteUrl+pagePath(slug));
 assert.ok(await page.locator('.mobile-menu').isVisible());
 await page.locator('.mobile-menu summary').click();
 assert.equal(await page.locator('.mobile-menu nav a').count(),6);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 await page.locator('.mobile-menu summary').click();
 await page.screenshot({path:`${out}/${slug}-mobile.png`,fullPage:true});
}
pass('six mobile routes, functioning menu, no horizontal overflow at 390x844');
const original=await edit({op:'read',slug:'home'});
const changed=original.description+' I want the writing here to make that work easier to understand.';
await edit({op:'update',slug:'home',data:{description:changed}});
assert.deepEqual(await edit({op:'seed'}),{created:0});
assert.equal((await edit({op:'read',slug:'home'})).description,changed);
pass('real idempotent seed preserves existing edited CMS content');
await page.goto(state.siteUrl);
assert.equal(await page.locator('.intro').innerText(),original.description);
pass('saved real CMS draft does not change published frontend');
const previewUrl=await edit({op:'preview',slug:'home'}); // official CMS preview handler
const cliOutput=execFileSync(process.execPath,['web/edit.mjs',folder,'preview','home'],{encoding:'utf8'});
assert.ok(!cliOutput.includes('token='));
assert.equal(statSync(`${folder}/preview-link.txt`).mode&0o077,0);
assert.ok(new URL(readFileSync(`${folder}/preview-link.txt`,'utf8')).pathname==='/preview');
pass('preview CLI saves a private link without printing credentials or opening OS browser');
const draft=await browser.newContext({viewport:{width:1440,height:1000}});
const draftPage=await draft.newPage();
await draftPage.goto(previewUrl);
assert.equal(await draftPage.locator('.intro').innerText(),changed);
assert.ok(await draftPage.locator('.preview').isVisible());
await draftPage.screenshot({path:`${out}/edit-draft-desktop.png`,fullPage:true});
pass('official Strapi signed preview renders edited draft in real browser');
const anonymous=await fetch(state.siteUrl+'/preview?slug=home&token=invalid');assert.equal(anonymous.status,401);
const cross=await fetch(previewUrl.replace('slug=home','slug=about'));assert.equal(cross.status,401);
assert.equal((await fetch(state.cmsUrl+'/api/pages?status=draft')).status,403);
assert.equal((await fetch(state.siteUrl+'/?status=draft')).status,200);
await page.goto(state.siteUrl+'/?status=draft');
assert.equal(await page.locator('.intro').innerText(),original.description);
const config=JSON.parse(readFileSync(`${folder}/web-private.json`));
assert.equal((await fetch(state.cmsUrl+'/api/articles',{headers:{Authorization:`Bearer ${config.apiToken}`}})).status,403);
assert.equal((await fetch(state.cmsUrl+'/api/pages',{method:'POST',headers:{Authorization:`Bearer ${config.apiToken}`,'Content-Type':'application/json'},body:JSON.stringify({data:{title:'forbidden'}})})).status,403);
pass('invalid and cross-route preview denied; anonymous drafts denied; scoped token cannot write or read Articles');
await edit({op:'publish',slug:'home'});
await page.goto(state.siteUrl);
assert.equal(await page.locator('.intro').innerText(),changed);
await page.screenshot({path:`${out}/edit-published-mobile.png`,fullPage:true});
pass('publish refreshes public frontend without rebuild or restart');
// Restore the original authored text through the same CMS operation; preserve final owner-ready copy.
await edit({op:'update',slug:'home',data:{description:original.description}});
await edit({op:'publish',slug:'home'});
await page.goto(state.siteUrl);
assert.equal(await page.locator('.intro').innerText(),original.description);
assert.equal(errors.length,0);
await browser.close();
const source={head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),status:execFileSync('git',['status','--porcelain'],{encoding:'utf8'}),cmsHead:process.argv[4]?execFileSync('git',['-C',process.argv[4],'rev-parse','HEAD'],{encoding:'utf8'}).trim():null,cmsStatus:process.argv[4]?execFileSync('git',['-C',process.argv[4],'status','--porcelain'],{encoding:'utf8'}):null};
assert.ok(ownsListener(state.cmsPid,Number(new URL(state.cmsUrl).port)));
assert.ok(ownsListener(state.webPid,Number(new URL(state.siteUrl).port)));
writeFileSync(`${out}/proof.json`,JSON.stringify({label:'LOCAL SQLITE ONLY; not PostgreSQL, cloud or owner admin UI acceptance',state,source,viewports:[{width:1440,height:1000},{width:390,height:844}],results,descriptionBefore:original.description,descriptionDuring:changed,restored:true},null,2));
console.log('Browser screenshots and real edit-cycle evidence retained.');
