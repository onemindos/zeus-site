// Retained local SQLite preview. A new folder starts a new database; a folder this launcher
// created earlier is restarted with the same database, keys and addresses. It never points at
// another process's database.
import { mkdirSync, existsSync, readFileSync, rmSync, writeFileSync, appendFileSync, chmodSync, realpathSync } from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { fork, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createSite } from './server.mjs';
import { pages } from './content.mjs';
const here=path.dirname(fileURLToPath(import.meta.url));
// A free loopback port. A restart asks for its previous port first so saved addresses keep working.
export async function selectPort(preferred=0){
 const probe=net.createServer();
 try{await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(preferred,'127.0.0.1',resolve);});}
 catch(error){if(preferred)return selectPort();throw error;}
 const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));return port;
}
// Reads back a runtime folder made by this launcher, or explains why it cannot be restarted.
export function previousRuntime(folder){
 for(const name of ['runtime.json','cms-private.json','content.db'])if(!existsSync(path.join(folder,name)))throw new Error('That folder exists but is not a runtime made by this launcher. Choose a new folder.');
 const state=JSON.parse(readFileSync(path.join(folder,'runtime.json'),'utf8'));
 if(!Array.isArray(state.createdIds))throw new Error('That runtime was made by an older launcher and cannot be restarted. Choose a new folder.');
 return state;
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
 if(!process.argv[2] || folder.startsWith(here+path.sep)) throw new Error('Provide a retained runtime folder outside Git, then the existing CMS source path');
 if(!existsSync(path.join(cms,'src/api/page/content-types/page/schema.json'))) throw new Error('Existing baseline Strapi app required');
 const previous=existsSync(folder)?previousRuntime(folder):null;
 if(previous){
  const portOf=value=>Number(new URL(value).port);
  if(ownsListener(previous.cmsPid,portOf(previous.cmsUrl)) || ownsListener(previous.webPid,portOf(previous.siteUrl))) throw new Error(`This runtime is already running: ${previous.siteUrl}`);
 } else { mkdirSync(folder,{recursive:true,mode:0o700}); }
 chmodSync(folder,0o700);
 const port=await selectPort(previous?Number(new URL(previous.cmsUrl).port):0),sitePort=await selectPort(previous?Number(new URL(previous.siteUrl).port):0);
 const siteUrl=`http://127.0.0.1:${sitePort}`,cmsUrl=`http://127.0.0.1:${port}`;
 const env={...process.env,NODE_ENV:'development',CONTENT_LOCAL_SMOKE:'1',DATABASE_CLIENT:'sqlite',DATABASE_FILENAME:path.join(folder,'content.db'),HOST:'127.0.0.1',PORT:String(port),PUBLIC_URL:cmsUrl,WEBSITE_URL:siteUrl,CMS_SOURCE:cms,STRAPI_TELEMETRY_DISABLED:'true'};
 // A restart must keep the same keys, or saved logins and tokens in the database stop working.
 const privateKeys=previous?JSON.parse(readFileSync(path.join(folder,'cms-private.json'),'utf8')):generateSecrets();Object.assign(env,privateKeys);
 const secrets=Object.values(privateKeys).flatMap(value=>[value,...value.split(',')]);
 if(!previous)writeFileSync(path.join(folder,'cms-private.json'),JSON.stringify(Object.fromEntries(Object.entries(env).filter(([k])=>['APP_KEYS','API_TOKEN_SALT','ADMIN_JWT_SECRET','TRANSFER_TOKEN_SALT','JWT_SECRET','ENCRYPTION_KEY','WEBSITE_PREVIEW_KEY'].includes(k)))),{mode:0o600});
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
  // Keep the stored read-only token while the CMS still accepts it; otherwise ask for a new one.
  let apiToken=null;
  if(previous&&existsSync(path.join(folder,'web-private.json'))){
   const stored=JSON.parse(readFileSync(path.join(folder,'web-private.json'),'utf8')).apiToken;
   if(stored){secrets.push(stored);if((await fetch(`${cmsUrl}/api/pages?pagination[pageSize]=1`,{headers:{Authorization:`Bearer ${stored}`}})).ok)apiToken=stored;}
  }
  const initialized=await command('initialize',undefined,{pages,createdIds:previous?.createdIds??[],mint:!apiToken});
  if(initialized.apiToken){secrets.push(initialized.apiToken);apiToken=initialized.apiToken;}
  const config={siteUrl,cmsUrl,apiToken,previewKey:env.WEBSITE_PREVIEW_KEY};
  const saveRuntime=createdIds=>writeFileSync(path.join(folder,'runtime.json'),JSON.stringify({label:'LOCAL SQLITE ONLY — not PostgreSQL or cloud acceptance',cmsPid:child.pid,webPid:process.pid,cmsUrl,siteUrl,socket:path.join(folder,'edit.sock'),created:createdIds.length,createdIds,node:process.version},null,2),{mode:0o600});
  writeFileSync(path.join(folder,'web-private.json'),JSON.stringify(config),{mode:0o600});
  site=createSite(config);await new Promise((resolve,reject)=>{site.once('error',reject);site.listen(sitePort,'127.0.0.1',resolve);});
  if(!ownsListener(process.pid,sitePort))throw new Error('Frontend owned readiness failed');
  // A filesystem-private local socket, NOT a browser/admin API. No owner account created.
  const socket=path.join(folder,'edit.sock');
  if(Buffer.byteLength(socket)>100)throw new Error('Runtime path too long for a private Unix socket (choose a shorter retained path)');
  rmSync(socket,{force:true});
  control=net.createServer(connection=>{
   let text='';connection.on('error',()=>{});connection.on('data',chunk=>{
    text+=chunk;if(text.length>1000000){connection.destroy();return;}
    if(!text.includes('\n'))return;
    connection.pause();
    (async()=>{try{const request=JSON.parse(text);if(!['read','update','publish','preview','seed'].includes(request.op))throw new Error('Invalid command');
     const result=await command(request.op,request.slug,request.op==='seed'?pages:request.data);
     if(request.op==='seed'&&result.created>0)saveRuntime(await command('ids'));
     connection.end(JSON.stringify({result})+'\n');
    }catch{connection.end(JSON.stringify({error:'Local CMS command failed'})+'\n');}})();
   });
  });
  await new Promise((resolve,reject)=>{control.once('error',reject);control.listen(socket,()=>{chmodSync(socket,0o600);resolve();});});
  saveRuntime(initialized.createdIds);
  console.log(`LOCAL SQLITE WEBSITE: ${siteUrl}\nOWNED CMS: ${cmsUrl}/admin\nRetained runtime: ${folder}\n${previous?'Restarted with the same database, keys and saved content.':'Six authored pages are drafts until explicitly published. No admin account was created.'}`);
 }catch(error){await stop();throw error;}
}
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});
