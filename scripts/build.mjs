import fs from 'node:fs';
import path from 'node:path';
const assets = {};
const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.webp':'image/webp','.woff':'font/woff'};
for(const entry of fs.readdirSync('public',{recursive:true,withFileTypes:true})){
  if(!entry.isFile())continue;
  const file=path.join(entry.parentPath,entry.name);
  assets['/'+path.relative('public',file)]=[types[path.extname(file)],fs.readFileSync(file).toString('base64')];
}
const modules=fs.readdirSync('vendor/QRCode').map(file=>{
  const id='./'+path.basename(file,'.js');
  return JSON.stringify(id)+':function(module,require){\n'+fs.readFileSync('vendor/QRCode/'+file,'utf8')+'\n}';
});
const vendor='const factories={'+modules.join(',')+'};const cache={};function loadQR(id){if(!cache[id]){const m={exports:{}};factories[id](m,loadQR);cache[id]=m.exports}return cache[id]}const QRCode=loadQR("./index");';
fs.mkdirSync('dist/server',{recursive:true});fs.mkdirSync('dist/.openai',{recursive:true});
fs.cpSync('drizzle','dist/drizzle',{recursive:true});
fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');

fs.writeFileSync('dist/server/index.js',vendor+'\nconst assets='+JSON.stringify(assets)+';\n'+fs.readFileSync('server/worker.mjs','utf8'));
