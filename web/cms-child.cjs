// Local-only bridge to the existing Strapi app. No HTTP write endpoint or admin user.
'use strict';
const path=require('node:path');
const {createRequire}=require('node:module');
let app;
let created=[];
async function main(){
 const cms=process.env.CMS_SOURCE;
 process.chdir(cms);
 const requireCms=createRequire(path.join(cms,'package.json'));
 app=await requireCms('@strapi/strapi').createStrapi({appDir:cms,distDir:cms}).load();
 const pages=app.documents('api::page.page');
 process.on('message',async message=>{
  const {id,op,slug,data}=message;
  try {
   if(op==='ids'){process.send({id,result:created});return;}
   if(op==='initialize'||op==='seed'){
    let inserted=0;
    // A restart hands back the pages this runtime created earlier, so they stay editable here.
    if(op==='initialize')created=Array.isArray(data.createdIds)?data.createdIds.filter(value=>typeof value==='string'):[];
    for(const page of op==='seed'?data:data.pages){
     if(await pages.findFirst({filters:{slug:page.slug},status:'draft'})) continue;
     const doc=await pages.create({data:page,status:'draft'}); created.push(doc.documentId);inserted++;
    }
    if(op==='seed'){process.send({id,result:{created:inserted}});return;}
    let apiToken;
    if(data.mint){
     const token=await app.admin.services['api-token'].create({name:`local-website-${Date.now()}`,description:'Local website Page reads only',type:'custom',lifespan:7*24*60*60*1000,permissions:['api::page.page.find','api::page.page.findOne']});
     apiToken=token.accessKey;
    }
    // These are private child IPC messages, never console output.
    process.send({id,result:{apiToken,createdIds:created}});
   } else {
    const allowed=['home','about','learn','work-with-me','building-onemind','contact'];
    if(!allowed.includes(slug)) throw new Error('Unknown page');
    const doc=await pages.findFirst({filters:{slug},status:'draft'});
    if(!doc) throw new Error('Page missing');
    let result;
    if(op==='read') result=doc;
    else if(op==='preview') result=await app.config.get('admin.preview.config.handler')('api::page.page',{documentId:doc.documentId,status:'draft'});
    else {
     if(!created.includes(doc.documentId)) throw new Error('Bridge writes only pages created in this isolated run; use the owner CMS for existing content');
     if(op==='update'){
      if(!data || Object.keys(data).some(k=>!['title','description','body'].includes(k))) throw new Error('Only Page copy fields can be edited');
      result=await pages.update({documentId:doc.documentId,data,status:'draft'});
     } else if(op==='publish') result=await pages.publish({documentId:doc.documentId});
     else throw new Error('Unsupported command');
    }
    process.send({id,result});
   }
  }catch {process.send({id,error:'CMS command failed; inspect private runtime and allowed operation'});}
 });
 await app.start();
 process.send({ready:true});
}
process.once('SIGTERM',async()=>{if(app) await app.destroy();process.exit(0);});
main().catch(error=>{console.error(error.stack);process.exit(1);});
