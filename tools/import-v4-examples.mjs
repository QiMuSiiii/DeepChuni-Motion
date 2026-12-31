// Import only the three published snapshots, never replace a user's work.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {verify} from './labeler-server.mjs';

const folder=fileURLToPath(new URL('../output/',import.meta.url));
const names={
  '3-2':'8896fe0fdb1ca20d281bf9f5e452074cd60d94489da84019b311057912fc3739',
  '710-3':'f194222c2541b013bb1ccd63855d4cc2c1c58c8afb234e044ff1c7db5ac3e010',
  '317-3':'4a9a6d62441b894273976c30432b29c29c2b609190ceabd220b5bc786b328ae8'
};
const args=process.argv.slice(2);
if(args.some(k=>!Object.hasOwn(names,k)))throw Error('只支持 3-2、710-3、317-3。留空导入三份。');
const dest=path.join(folder,'labels');
for(const p of [folder,path.join(folder,'v4_examples'),dest]){
  if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('不向链接目录导入');
}
const queue=[];
for(const key of new Set(args.length?args:Object.keys(names))){
  const filename=key+'.label.json';
  const bytes=fs.readFileSync(path.join(folder,'v4_examples',filename));
  if(createHash('sha256').update(bytes).digest('hex')!==names[key])throw Error('示例校验失败 '+key);
  const doc=JSON.parse(bytes);
  await verify(doc,key);
  queue.push({filename,bytes,chart:doc.chart});
}
fs.mkdirSync(dest,{recursive:true});
const existing=[];
for(const file of fs.readdirSync(dest)){
  if(!file.endsWith('.label.json'))continue;
  const p=path.join(dest,file);
  if(!fs.lstatSync(p).isFile())throw Error('已有标注路径异常，未导入 '+file);
  const saved=JSON.parse(fs.readFileSync(p,'utf8'));
  if(!saved?.chart?.chartKey)throw Error('无法确认已有标注身份，未导入 '+file);
  existing.push(saved.chart);
}
for(const {filename,bytes,chart} of queue){
  const target=path.join(dest,filename);
  const match=existing.some(s=>s.chartKey===chart.chartKey||s.geometrySha256===chart.geometrySha256||
    (s.songId===chart.songId&&s.diff===chart.diff)||
    (s.chartTextSha256===chart.chartTextSha256&&s.diff===chart.diff));
  if(match||fs.existsSync(target)){console.log('保留已有标注',chart.chartKey);continue}
  try{
    fs.writeFileSync(target,bytes,{flag:'wx'});
    console.log('已导入',chart.chartKey);
  }catch(e){
    if(e.code!=='EEXIST')throw e;
    console.log('保留已有标注',chart.chartKey);
  }
}
