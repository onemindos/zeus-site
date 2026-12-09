// Local filesystem-private editor. Never prints preview credentials.
import {readFileSync,writeFileSync,chmodSync} from 'node:fs';
import {runtime,command} from './control.mjs';
import {routes} from './lib.mjs';
const [folder,op,slug,input]=process.argv.slice(2);
if(!folder||!['read','update','publish','preview','seed'].includes(op)|| (op!=='seed'&&!routes.some(([s])=>s===slug)))throw new Error('Usage: node web/edit.mjs RUNTIME read|update|publish|preview SLUG [JSON_FILE]; or RUNTIME seed');
const state=runtime(folder);
const result=await command(state.socket,{op,slug,data:op==='update'?JSON.parse(readFileSync(input,'utf8')):undefined});
if(op==='preview'){
 const url=new URL(result);if(url.origin!==state.siteUrl||url.pathname!=='/preview')throw new Error('Unexpected preview destination');
 const filename=`${folder}/preview-link.txt`;
 writeFileSync(filename,result,{mode:0o600});chmodSync(filename,0o600);
 console.log('Private preview link saved in runtime preview-link.txt (15 minute expiry). No browser was opened. Do not share or log its contents.');
}else if(op==='read')console.log(JSON.stringify({title:result.title,description:result.description,body:result.body},null,2));
else console.log(op==='seed'?`Missing pages created: ${result.created}`:`${op}: ${slug} saved in the real local CMS`);
