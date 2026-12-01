import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, createHmac } from 'node:crypto';
import { authorize, safeLink, renderBlocks, routeSlug } from '../lib.mjs';
const key = randomBytes(32).toString('hex');
const token = (payload) => { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); return `${body}.${createHmac('sha256', key).update(body).digest('base64url')}`; };
test('draft authorization fails closed and is limited to route and expiry', () => {
 const now = Math.floor(Date.now()/1000);
 const valid = token({slug:'about',status:'draft',exp:now+60});
 assert.equal(authorize(valid,key,'about'), 'draft');
 for (const value of [undefined,'',valid+'x',token({slug:'about',status:'draft',exp:now-1}),token({slug:'about',status:'draft',exp:now+99999}),token({slug:'about',status:'other',exp:now+60})]) assert.equal(authorize(value,key,'about'),null);
 assert.equal(authorize(valid,key,'home'),null);
 assert.equal(authorize(valid,'','about'),null);
});
test('only six literal page paths and safe link protocols are accepted', () => {
 assert.equal(routeSlug('/'),'home'); assert.equal(routeSlug('/building-onemind'),'building-onemind');
 for (const path of ['/api/pages','//evil.example','/about/../contact','/unknown']) assert.equal(routeSlug(path),null);
 for (const link of ['javascript:alert(1)','data:text/html,test','//evil.example','/not-a-route']) assert.equal(safeLink(link),null);
 assert.equal(safeLink('mailto:zeus@zeusdelacruz.com'),'mailto:zeus@zeusdelacruz.com');
});
test('real blocks are escaped and preserve readable semantic structure', () => {
 const html = renderBlocks([{type:'heading',level:2,children:[{type:'text',text:'<script>unsafe</script>'}]},{type:'paragraph',children:[{type:'link',url:'javascript:alert(1)',children:[{type:'text',text:'Read'}]}]}]);
 assert.ok(html.includes('<h2>&lt;script&gt;unsafe&lt;/script&gt;</h2>')); assert.ok(!html.includes('href=')); assert.ok(html.includes('Read'));
});
