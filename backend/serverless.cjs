require('reflect-metadata');
const path=require('node:path'),fs=require('node:fs/promises');
const {NestFactory}=require('@nestjs/core');
let ready;
async function createApp(){
 const {PGlite}=await import('@electric-sql/pglite');
 const {PGLiteSocketServer}=await import('@electric-sql/pglite-socket');
 const {pg_trgm}=await import('@electric-sql/pglite/contrib/pg_trgm');
 const db=await PGlite.create({extensions:{pg_trgm}});
 const migrations=path.join(__dirname,'prisma','migrations');
 for(const file of (await fs.readdir(migrations,{withFileTypes:true})).filter(d=>d.isDirectory()).sort((a,b)=>a.name.localeCompare(b.name))){
  await db.exec(await fs.readFile(path.join(migrations,file.name,'migration.sql'),'utf8'));
 }
 const port=16789;
 const server=new PGLiteSocketServer({db,port,host:'127.0.0.1',maxConnections:1});
 await server.start();
 process.env.DATABASE_URL='postgresql://postgres@127.0.0.1:'+port+'/postgres?connection_limit=1&sslmode=disable';
 process.env.CORS_ORIGINS='https://laboratory-management-system-seven.vercel.app';
 await require('./sample.cjs').prepare();
 const {AppModule}=require('./dist/app.module.js');
 const {configureApp}=require('./dist/app.factory.js');
 const {getAppConfig}=require('./dist/config/env.validation.js');
 const app=await NestFactory.create(AppModule,{logger:['error','warn']});
 configureApp(app,getAppConfig());await app.init();return app.getHttpAdapter().getInstance();
}
module.exports=async(req,res)=>{
 try{
  ready??=createApp();
  const express=await ready;
  const url=new URL(req.url,'http://localhost');
  const route=url.searchParams.get('route');
  if(url.pathname==='/api/index'||url.pathname==='/api/index.js'){
   url.pathname='/api/v1/'+(route||'health');
  }
  // Vercel forwards its rewrite captures alongside the visitor's own query.
  for(const key of ['route','path']){
   url.searchParams.delete(key);
   if(req.query) delete req.query[key];
  }
  req.url=url.pathname+url.search;
  return express(req,res);
 }catch(err){console.error('Demo initialization failed',err.message);res.statusCode=503;return res.end('Demo temporarily unavailable');}
};
