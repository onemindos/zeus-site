import net from 'node:net';
import {readFileSync} from 'node:fs';
export function runtime(folder){return JSON.parse(readFileSync(`${folder}/runtime.json`,'utf8'));}
export function command(socket,request){
 return new Promise((resolve,reject)=>{
  const connection=net.createConnection(socket);let output='';
  connection.setTimeout(30000,()=>connection.destroy(new Error('Private editor timed out')));
  connection.on('connect',()=>connection.write(JSON.stringify(request)+'\n'));
  connection.on('data',chunk=>{output+=chunk;});connection.on('error',reject);
  connection.on('end',()=>{try{const value=JSON.parse(output);if(value.error)throw new Error(value.error);resolve(value.result);}catch(error){reject(error);}});
 });
}
