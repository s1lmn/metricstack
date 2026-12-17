import http from 'node:http';
import fs from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

const docs=path.resolve(fileURLToPath(new URL('../docs/',import.meta.url)));
const types={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.md':'text/plain; charset=utf-8','.json':'application/json','.webp':'image/webp','.png':'image/png'};
export function listen(port=4173,{directory=docs}={}) {
  const webRoot=path.resolve(directory);
  return new Promise((resolve,reject)=>{
    const app=http.createServer(async(req,res)=>{
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Referrer-Policy','no-referrer');
      if(!['GET','HEAD'].includes(req.method)) {res.writeHead(405,{'Allow':'GET, HEAD'}).end();return}
      try {
        const {pathname}=new URL(req.url,'http://127.0.0.1');
        const requested=decodeURIComponent(pathname);
        const file=path.resolve(webRoot,'.'+(requested.endsWith('/')?requested+'index.html':requested));
        if(!file.startsWith(webRoot+path.sep) || !Object.hasOwn(types,path.extname(file))) {res.writeHead(404).end();return;}
        const bytes=await fs.readFile(file);
        res.writeHead(200,{'Content-Type':types[path.extname(file)]}).end(req.method==='HEAD'?undefined:bytes);
      }catch{res.writeHead(404).end();}
    });
    app.once('error',reject); app.listen(port,'127.0.0.1',()=>resolve(app));
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const directory=process.argv.includes('--staging')?path.resolve(docs,'..','staging-build'):docs;
  await fs.access(path.join(directory,'index.html'));
  const app=await listen(Number(process.env.PORT??4173),{directory});
  console.log(`MetricStack: http://127.0.0.1:${app.address().port}`);
}
