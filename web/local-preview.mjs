// Retained local SQLite proof. Never points at another process or an existing DB.
import { mkdirSync, existsSync, writeFileSync, appendFileSync, chmodSync, realpathSync } from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { fork, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createSite } from './server.mjs';
import { pages } from './content.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
export async function selectPort(){
 const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(0,'127.0.0.1',resolve);});
 const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));return port;
}
export function ownsListener(pid,port){
 const result=spawnSync('lsof',['-nP','-a','-p',String(pid),`-iTCP:${port}`,'-sTCP:LISTEN','-Fn'],{encoding:'utf8'});
 if(result.error) throw new Error('lsof required for owned readiness');
 return result.status===0 && result.stdout.split('\n').includes(`n127.0.0.1:${port}`);
}
export function generateSecrets(){
 const keys=['APP_KEYS','API_TOKEN_SALT','ADMIN_JWT_SECRET','TRANSFER_TOKEN_SALT','JWT_SECRET','ENCRYPTION_KEY','WEBSITE_PREVIEW_KEY'];
 const values=Object.fromEntries(keys.map(key=>[key,randomBytes(32).toString('hex')]));
 values.APP_KEYS+=','+randomBytes(32).toString('hex');
 return values;
}
async function main(){
 const folder=path.resolve(process.argv[2]||'');
 const cms=realpathSync(process.argv[3]||'');
 if(!process.argv[2] || existsSync(folder) || folder.startsWith(here+path.sep)) throw new Error('Provide a NEW retained runtime folder outside Git, then the existing CMS source path');
 if(!existsSync(path.join(cms,'src/api/page/content-types/page/schema.json'))) throw new Error('Existing baseline Strapi app required');
 mkdirSync(folder,{recursive:true,mode:0o700});chmodSync(folder,0o700);
 const port=await selectPort(),sitePort=await selectPort();
 const siteUrl=`http://127.0.0.1:${sitePort}`,cmsUrl=`http://127.0.0.1:${port}`;
 const env={...process.env,NODE_ENV:'development',CONTENT_LOCAL_SMOKE:'1',DATABASE_CLIENT:'sqlite',DATABASE_FILENAME:path.join(folder,'content.db'),HOST:'127.0.0.1',PORT:String(port),PUBLIC_URL:cmsUrl,WEBSITE_URL:siteUrl,CMS_SOURCE:cms,STRAPI_TELEMETRY_DISABLED:'true'};
 const privateKeys=generateSecrets();Object.assign(env,privateKeys);
 const secrets=Object.values(privateKeys).flatMap(value=>[value,...value.split(',')]);
 writeFileSync(path.join(folder,'cms-private.json'),JSON.stringify(Object.fromEntries(Object.entries(env).filter(([k])=>['APP_KEYS','API_TOKEN_SALT','ADMIN_JWT_SECRET','TRANSFER_TOKEN_SALT','JWT_SECRET','ENCRYPTION_KEY','WEBSITE_PREVIEW_KEY'].includes(k)))),{mode:0o600});
 const child=fork(path.join(here,'cms-child.cjs'),[],{env,cwd:cms,stdio:['ignore','pipe','pipe','ipc']});
 const redact=chunk=>{let text=String(chunk);for(const secret of secrets) text=text.split(secret).join('[REDACTED]');return text;};
 for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>appendFileSync(path.join(folder,'strapi-redacted.log'),redact(chunk),{mode:0o600}));
 let ended=false,stopping=false,site,control;
 let readyResolve;
 const ready=new Promise(resolve=>readyResolve=resolve);
 const pending=new Map();let sequence=0;
 child.on('message',message=>{if(message.ready)readyResolve();else if(pending.has(message.id)){const {resolve,reject}=pending.get(message.id);pending.delete(message.id);message.error?reject(new Error(message.error)):resolve(message.result);}});
 const exited=new Promise(resolve=>child.once('exit',(code)=>{ended=true;for(const p of pending.values())p.reject(new Error('CMS exited'));pending.clear();resolve(code);if(!stopping){console.error('Owned CMS exited unexpectedly');process.exitCode=1;site?.close();control?.close();}}));
 function command(op,slug,data){return new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CMS command timed out'));},30000);pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});child.send({id,op,slug,data});});}
 async function stop(){if(stopping)return;stopping=true;site?.close();control?.close();if(!ended)child.kill('SIGTERM');await Promise.race([exited,delay(10000)]);if(!ended){child.kill('SIGKILL');await exited;}}
 process.once('SIGTERM',stop);process.once('SIGINT',stop);
 try{
  await Promise.race([ready,exited.then(()=>{throw new Error('CMS failed startup; inspect retained redacted log');}),delay(90000).then(()=>{throw new Error('CMS readiness timed out');})]);
  if(!ownsListener(child.pid,port) || (await fetch(`${cmsUrl}/_health`)).status!==204)throw new Error('CMS owned readiness failed');
  const initialized=await command('initialize',undefined,pages);secrets.push(initialized.apiToken);
  const config={siteUrl,cmsUrl,apiToken:initialized.apiToken,previewKey:env.WEBSITE_PREVIEW_KEY};
  writeFileSync(path.join(folder,'web-private.json'),JSON.stringify(config),{mode:0o600});
  site=createSite(config);await new Promise((resolve,reject)=>{site.once('error',reject);site.listen(sitePort,'127.0.0.1',resolve);});
  if(!ownsListener(process.pid,sitePort))throw new Error('Frontend owned readiness failed');
  // A filesystem-private local socket, NOT a browser/admin API. No owner account created.
  const socket=path.join(folder,'edit.sock');
  if(Buffer.byteLength(socket)>100)throw new Error('Runtime path too long for a private Unix socket (choose a shorter retained path)');
  control=net.createServer(connection=>{
   let text='';connection.on('error',()=>{});connection.on('data',chunk=>{
    text+=chunk;if(text.length>1000000){connection.destroy();return;}
    if(!text.includes('\n'))return;
    connection.pause();
    (async()=>{try{const request=JSON.parse(text);if(!['read','update','publish','preview','seed'].includes(request.op))throw new Error('Invalid command');
     const result=await command(request.op,request.slug,request.op==='seed'?pages:request.data);
     connection.end(JSON.stringify({result})+'\n');
    }catch{connection.end(JSON.stringify({error:'Local CMS command failed'})+'\n');}})();
   });
  });
  await new Promise((resolve,reject)=>{control.once('error',reject);control.listen(socket,()=>{chmodSync(socket,0o600);resolve();});});
  writeFileSync(path.join(folder,'runtime.json'),JSON.stringify({label:'LOCAL SQLITE ONLY — not PostgreSQL or cloud acceptance',cmsPid:child.pid,webPid:process.pid,cmsUrl,siteUrl,socket,created:initialized.created,node:process.version},null,2),{mode:0o600});
  console.log(`LOCAL SQLITE WEBSITE: ${siteUrl}\nOWNED CMS: ${cmsUrl}/admin\nRetained runtime: ${folder}\nSix authored pages are drafts until explicitly published. No admin account was created.`);
 }catch(error){await stop();throw error;}
}
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
