import {runInNewContext} from 'node:vm';
import {openHybridLibrary,protectSaved} from './labeler-hybrid.mjs';
import {openOfflineCharts} from './offline-charts.mjs';
import {localPreview} from './labeler-preview.mjs';
import {embeddedAssetSlice,extractStudioModulesFromHtml,extractEmbeddedAssetFromHtml,studioModules,requiredStudioModules} from '../labeler/core/lxns-extract.mjs';
import {Readable} from 'node:stream';
import {extractStudioCatalogFromHtml,mergeCatalog} from '../labeler/core/catalog-filter.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {createHash,randomUUID} from 'node:crypto';
import {parseChart,solve} from '../labeler/core/prefill.mjs';
import {validateLabelDocument,exportJSONL,statistics,sections} from '../labeler/core/schema.mjs';
import {playbackDocument} from '../labeler/ui/site.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const file=name=>fs.readFileSync(path.join(root,name),'utf8').replace(/\r\n/g,'\n');
const raw=file('data/catalog.js').trim();
export const catalog=JSON.parse(raw.slice(raw.indexOf('=')+1,-1));
const tracks=new Map(catalog.tracks.map(t=>[t.id+'-'+t.d,t]));
const sha=b=>createHash('sha256').update(b).digest('hex');
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const keyPattern=/^[a-zA-Z0-9_-]{1,80}$/;
const inside=(folder,p)=>p===folder||p.startsWith(folder+path.sep);
const cache=new Map();
export async function loadCatalog(key){
  const t=tracks.get(key);
  if(!t)fail('目录中没有这张谱面',404);
  const {id,d,n}=t;
  const line=file('data/'+key+'.js');
  const m=/^window\.acceptMotionData\("(\d+:[234])","([A-Za-z0-9+/]+=*)"\);\n$/.exec(line);
  if(!m||m[1]!==id+':'+d||sha(line)!==t.file)fail('谱面文件校验失败');
  const b=gunzipSync(Buffer.from(m[2],'base64'),{maxOutputLength:8388608});
  const end=20+b.readUInt32LE(16);
  if(sha(b)!==t.sha||b.toString('ascii',0,4)!=='DCM1'||b.readUInt32LE(4)!==id||
    b.readUInt32LE(8)!==d||b.readUInt32LE(12)!==n||b.length!==end+60*n)fail('DCM1 校验失败');
  const chartText=new TextDecoder('utf-8',{fatal:true}).decode(b.subarray(20,end));
  const parsed=await parseChart(chartText);
  if(parsed.geometrySha256!==t.geometry||parsed.notes.length!==n)fail('几何特征不匹配');
  function decode(offset){
    return parsed.activeNotes.map(({id:noteId,ms},i)=>{
      const v=Array.from({length:7},(_,j)=>b.readFloatLE(offset+i*28+j*4));
      const h=v[0],j=offset+n*28+i*2,finger=b[j];
      if(!v.every(Number.isFinite)||h<0||h>1||finger>5)fail('预测数据损坏');
      return {noteId,ms,hand:h>.5?'R':'L',handProbs:[1-h,h],row:+(v[1]>.5),
        traj:v.slice(2,5),crown:v.slice(5),finger,modeBits:b[j+1]};
    });
  }
  const input={id,d,chartKey:key,title:t.title,lv:t.lv,total:t.total,n,geometrySha256:t.geometry,chartText,
    chartTextSha256:parsed.chartTextSha256,modelVersion:catalog.version,modelHashes:{full:catalog.full,lookahead:catalog.lookahead},
    predictions:{full:decode(end),lookahead:decode(end+30*n)}};
  return {input,parsed};
}
export async function parseRaw(data){
  const text=String(data.chartText??data.text??data.raw??'').replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const chunks=text.split(/^&([a-zA-Z0-9_]+)=/m),fields=new Map();
  for(let i=1;i<chunks.length;i+=2)fields.set(chunks[i],chunks[i+1].trim());
  const diff=Number(data.diff??data.d??[3,2,4].find(d=>fields.has('chart_'+d))??3);
  if(![2,3,4].includes(diff))fail('请选择 EXP / MAS / ULT');
  const chartText=(fields.size?fields.get('chart_'+diff)??'':text).trim().replace(/^lxchu\/1[ \t]*\n/,'');
  if(!chartText||/(?:^&|https?:\/\/|data:|file:|[a-z]:\\|^#\s*(?:music|wav))/im.test(chartText))fail('缺少该难度或含非谱面内容');
  const {geometrySha256,chartTextSha256,notes,durationMs}=await parseChart(chartText);
  const songId=data.songId==null?null:Number(data.songId);
  if(songId!=null&&(!Number.isSafeInteger(songId)||songId<0||songId>999999))fail('曲号无效');
  const chartKey='raw-'+(songId==null?'':songId+'-')+diff+'-'+chartTextSha256.slice(0,16);
  return {chartKey,songId,diff,title:String(data.title||fields.get('title')||'自定义谱面'),chartText,
    stage:fields.has('stage')&&/^\d+$/.test(fields.get('stage'))?Number(fields.get('stage')):null,
    lv:fields.get('lv_'+diff)??'',artist:fields.get('artist')??'',weOrigin:+fields.get('we_origin')||null,
    base:Number(fields.get('base_'+diff))||null,chartTextSha256,geometrySha256,count:notes.length,durationMs,sourceKind:data.sourceKind==='studio'?'studio':'raw'};
}
export async function verify(doc,key){
  if(!doc?.chart||doc.chart.chartKey!==key)fail('文件名与 chartKey 不一致');
  let input,parsed;
  if(tracks.has(key)){
    ({input,parsed}=await loadCatalog(key));
    if(doc.chart.sourceKind!=='catalog_dcm1'||doc.chart.songId!==input.id||doc.chart.diff!==input.d)fail('目录身份不匹配');
  }else{
    if(doc.chart.sourceKind==='catalog_dcm1'||typeof doc.chartText!=='string'||Buffer.byteLength(doc.chartText)>4194304)fail('缺少原始谱面');
    parsed=await parseChart(doc.chartText);input={chartText:doc.chartText};
  }
  validateLabelDocument(doc,parsed);
  if(doc.chart.durationMs!==parsed.durationMs||doc.chart.totalCombo!==parsed.pc.totalCombo)fail('谱面时长或物量不匹配');
  doc.stats=statistics(doc);doc.sections=sections(parsed.pc,doc.notes);
  return {input,parsed};
}
async function training(doc,key,verifiedOnly){
  const {input,parsed}=await verify(doc,key);
  const id=parsed.chartTextSha256+':'+doc.prefill.mode+':'+key;
  if(!cache.has(id)){
    cache.clear();
    cache.set(id,solve(input,parsed,doc.prefill.mode).timeline);
  }
  const synth=createPoseSynth(parsed.pc,parsed.activeNotes,cache.get(id),playbackDocument(doc));
  const text=exportJSONL(doc,synth,{verifiedOnly});
  const s=doc.stats;
  return {text,lines:text.split('\n').length-1,totalNotes:s.totalNotes,verifiedNotes:s.verifiedCount,
    maskedNotes:verifiedOnly?0:s.totalNotes-s.verifiedCount,wristAnchors:verifiedOnly?
    [...doc.wristAnchors.L,...doc.wristAnchors.R].filter(a=>a.verified).length:s.wristAnchorCount};
}
function options(){
  const args=process.argv.slice(2),opt={port:process.env.LABELER_PORT??4401,
    'studio-origin':'http://127.0.0.1:4399',
    'lxns-cdn-origin':process.env.LXNS_CDN_ORIGIN??'https://assets2.lxns.net'};
  let enabled=true,preview=true;
  for(let i=0;i<args.length;i++){
    if(args[i]==='--no-studio-proxy'){enabled=false;continue}
    if(args[i]==='--offline'){preview=false;enabled=false;continue}
    const m=/^--(port|out-dir|studio-origin|lxns-cache-dir|lxns-cdn-origin)(?:=(.*))?$/.exec(args[i]);
    if(!m)fail('未知参数 '+args[i]);
    const value=m[2]??args[++i];
    if(!value)fail('缺少参数值');
    opt[m[1]]=value;
  }
  const port=Number(opt.port);
  if(port===4399)fail('禁止使用端口 4399，此端口保留给 DeepChuni Studio');
  if(!/^\d+$/.test(opt.port)||port>65535)fail('端口无效');
  const origin=new URL(opt['studio-origin']);
  if(!['127.0.0.1','localhost','[::1]'].includes(origin.hostname)||origin.protocol!=='http:')fail('只允许本地 Studio');
  const cdn=new URL(opt['lxns-cdn-origin']);
  if(!['http:','https:'].includes(cdn.protocol)||cdn.username||cdn.password||cdn.search||cdn.hash)fail('LXNS CDN 地址无效');
  const outDir=path.resolve(opt['out-dir']??path.join(root,'output/labels'));
  const cacheDir=path.resolve(opt['lxns-cache-dir']??(opt['out-dir']?path.join(outDir,'.lxns-cache'):path.join(root,'output/lxns-cache')));
  const guard=p=>{
    if(inside(path.resolve(root,'data').toLowerCase(),p.toLowerCase()))fail('禁止写入 data');
  };
  for(const dir of [outDir,cacheDir]){
    guard(dir);
    for(let p=dir;path.dirname(p)!==p;p=path.dirname(p)){
      if(fs.lstatSync(p,{throwIfNoEntry:false})?.isSymbolicLink())fail('拒绝符号链接目录');
    }
  }
  fs.mkdirSync(outDir,{recursive:true});guard(fs.realpathSync(outDir));
  fs.mkdirSync(cacheDir,{recursive:true});guard(fs.realpathSync(cacheDir));
  return {port,outDir,cacheDir,origin:origin.origin,cdnOrigin:cdn.origin,enabled,preview};
}
async function body(req,max=64*1024*1024,allowText=false){
  const parts=[];let bytes=0;
  for await(const chunk of req){
    if((bytes+=chunk.length)>max)fail('请求体过大',413);
    parts.push(chunk);
  }
  const text=Buffer.concat(parts).toString('utf8');
  if(allowText&&!text.trimStart().startsWith('{'))return {chartText:text};
  return text?JSON.parse(text):null;
}
function start({port,outDir,cacheDir,origin,cdnOrigin,enabled,preview}){
  const kit=localPreview({enabled:preview});
  const musicDir=process.env.DEEPCHUNI_MUSIC_DIR&&path.resolve(process.env.DEEPCHUNI_MUSIC_DIR);
  function track(id){
    const local=cached(cdnRel('music',id));
    if(local||!musicDir)return local;
    const pathName=path.join(musicDir,id+'.mp3');
    return fs.lstatSync(pathName,{throwIfNoEntry:false})?.isFile()?fs.readFileSync(pathName):null;
  }
  const offline=outDir===path.resolve(root,'output/labels')?openOfflineCharts(path.join(root,'output/v4_charts')):null;
  const library=outDir===path.resolve(root,'output/labels')&&process.env.LABELER_DISABLE_HYBRID!=='1'?
    openHybridLibrary(path.join(root,'output/v4_library')):null;
  const release=library?.model??catalog.version;
  let index,expires=0,loading;
  const probes=new Map();
  const studio=(url,timeout,method='GET',headers={})=>fetch(origin+url,{
    signal:AbortSignal.timeout(timeout),method,headers,redirect:'error'
  });
  const moduleNames=[...studioModules,'handUi'],prefix='/api/studio/lxns/';
  const license={enginePackage:'@lxns-network/chunithm-chart-engine',copyright:'Copyright (c) 2026 Lxns-Network',
    licenses:['PolyForm-Noncommercial-1.0.0','MIT'],noticeUrl:'https://polyformproject.org/licenses/noncommercial/1.0.0'};
  let bundle,bootHtml,online=false,stagesAvailable=false;
  function cacheFile(rel,write=false){
    const parts=rel.split('/');
    if(parts.some(v=>!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(v)||v.endsWith('.')||
      /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(v)))fail('非法缓存路径',403);
    let file=cacheDir;
    for(const part of parts){
      const st=fs.lstatSync(file,{throwIfNoEntry:false});
      if(st&&!st.isDirectory())fail('缓存目录不可用',403);
      if(!st&&write)fs.mkdirSync(file);
      file=path.join(file,part);
    }
    const st=fs.lstatSync(file,{throwIfNoEntry:false});
    if(st&&!st.isFile())fail('非法缓存文件',403);
    return file;
  }
  function cached(rel){
    const p=cacheFile(rel);
    return fs.existsSync(p)?fs.readFileSync(p):null;
  }
  const put=(rel,data)=>atomic(cacheFile(rel,true),data);
  function prepareModules(raw,source){
    if(!requiredStudioModules.every(k=>raw[k]?.length))return null;
    const bytes={},modules={};
    for(const k of moduleNames){
      if(!raw[k])continue;
      const b=bytes[k]=Buffer.from(raw[k]);
      modules[k]={url:prefix+'module/'+k+'.mjs',sha256:sha(b),bytes:b.length};
    }
    const hand=modules.handRenderer,original=bytes.handRenderer;
    hand.rawSha256=hand.sha256;
    // The Studio patch only needs the source string. Give it no Node APIs or host objects.
    if(bytes.handUi)try{
      const patch=bytes.handUi.toString().replace(/\bexport\s+(?=function |const )/g,'');
      const result=runInNewContext('"use strict";\n'+patch+'\nstudioHandSource(rawSource)',
        {__proto__:null,rawSource:original.toString()},{timeout:300,microtaskMode:'afterEvaluate',contextCodeGeneration:{strings:false,wasm:false}});
      if(typeof result==='string'&&result.length)bytes.handRenderer=Buffer.from(result);
    }catch{/* Keep the original renderer on a Studio version mismatch. */}
    hand.patchedSha256=hand.sha256=sha(bytes.handRenderer);
    return {source,modules,bytes,original};
  }
  async function loadStudio(){
    const r=await studio('/',15000);
    if(!r.ok){await r.body?.cancel();throw Error('offline')}
    const html=await r.text();
    online=true;
    index=extractStudioCatalogFromHtml(html);
    expires=Date.now()+300000;
    bootHtml=embeddedAssetSlice(html);
    const sources=extractStudioModulesFromHtml(html);
    if(!sources)return index;
    try{
      const ui=await studio('/studio-v2/hand-ui.mjs',5000);
      if(ui.ok)sources.handUi=Buffer.from(await ui.arrayBuffer());
      else await ui.body?.cancel();
    }catch{/* The raw hands also work without the badge patch. */}
    bundle=prepareModules(sources,'studio');
    try{
      for(const [k,value] of Object.entries(sources))put('modules/'+k+'.mjs',value);
    }catch{/* A read-only cache must not block catalog access. */}
    try{
      const r=await studio('/lxns-assets/stages/stages.json',3000,'HEAD');
      stagesAvailable=r.ok;
    }catch{stagesAvailable=false}
    return index;
  }
  async function readIndex(){
    try{
      if(index&&Date.now()<expires){
        await studio('/api/health',800,'HEAD');
        online=true;
        return index;
      }
      return await loadStudio();
    }catch{online=false;return null}
  }
  function studioIndex(){
    if(!enabled)return null;
    return loading??=readIndex().finally(()=>{loading=null});
  }
  async function manifest(){
    try{
      if(enabled&&(loading||Date.now()>=expires))await studioIndex();
      if(!bundle){
        const raw=Object.fromEntries(moduleNames.map(k=>[k,cached('modules/'+k+'.mjs')]));
        bundle=prepareModules(raw,'cache');
      }
      if(bundle){
        const source=online?bundle.source:'cache';
        return {available:true,source,assetsBase:prefix+'assets/',license,modules:bundle.modules,
          stagesAvailable:(online&&stagesAvailable)||fs.existsSync(cacheFile('assets/stages/stages.json'))};
      }
    }catch{/* Always provide an availability result, including for an unsafe cache. */}
    return {available:false,source:'none',reason:!enabled?'disabled':online?'missing_modules':'offline'};
  }
  async function asset(rel,method,res){
    const file='assets/'+rel;
    let data=cached(file),size=data?.length,source='cache';
    if(!data&&enabled){
      try{
        const r=await studio('/lxns-assets/'+rel,15000,method,{'Accept-Encoding':'identity'});
        if(r.status===200){
          if(method==='GET')data=Buffer.from(await r.arrayBuffer());
          else size=r.headers.get('content-length');
          source='studio';
        }else await r.body?.cancel();
      }catch{/* Try the embedded core pack. */}
      if(source!=='studio'&&/^(?:effects\/resources\.json|(?:chunithm(?:-hud)?|judge-timing)\.bin|(?:textures\/notes\.rgba8\.|effects\/bundles\/)[\w.-]+\.bin)$/.test(rel)){
        if(!bootHtml)await studioIndex();
        data=bootHtml&&extractEmbeddedAssetFromHtml(bootHtml.toString(),rel)?.buffer;
        if(data)source='studio';
      }
      if(data)put(file,data);
    }
    if(!data&&source!=='studio')fail('落雪资源不可用',enabled?404:503);
    const type=rel.endsWith('.json')?'application/json; charset=utf-8':rel.endsWith('.png')?'image/png':'application/octet-stream';
    if(data||size!=null)res.setHeader('Content-Length',data?.length??size);
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'public, max-age=86400','X-LXNS-Source':source});
    res.end(method==='HEAD'?undefined:data);
  }
  const cdnPath=(kind,id)=>'/chunithm/'+(kind==='music'?'music/'+id+'.mp3':'jacket/'+id+'.png');
  const cdnRel=(kind,id)=>'cdn/'+kind+'/'+id+(kind==='music'?'.mp3':'.png');
  async function cdnHead(kind,id){
    try{
      const r=await fetch(cdnOrigin+cdnPath(kind,id),{method:'HEAD',signal:AbortSignal.timeout(4000),redirect:'error'});
      return r.status===200?r:null;
    }catch{return null}
  }
  async function cdnBytes(kind,id){
    const rel=cdnRel(kind,id),hit=cached(rel);
    if(hit)return hit;
    const r=await fetch(cdnOrigin+cdnPath(kind,id),{signal:AbortSignal.timeout(20000),redirect:'error',headers:{'Accept-Encoding':'identity'}});
    if(r.status!==200){await r.body?.cancel();return null}
    const data=Buffer.from(await r.arrayBuffer());
    try{put(rel,data)}catch{/* A read-only cache must not block playback. */}
    return data;
  }
  function sendMedia(req,res,data,type,source){
    const range=req.headers.range,total=data.length;
    res.setHeader('Accept-Ranges','bytes');
    res.setHeader('Content-Type',type);
    res.setHeader('X-LXNS-Source',source);
    res.setHeader('Cache-Control',source==='local'?'private, no-store':'public, max-age=86400');
    if(range){
      const m=/^bytes=(\d*)-(\d*)$/.exec(range);
      if(!m)fail('无效 Range',416);
      let start=m[1]?+m[1]:0,end=m[2]?+m[2]:total-1;
      if(!m[1]&&m[2]){start=Math.max(0,total-+m[2]);end=total-1}
      if(!(start>=0&&end>=start&&start<total)){
        res.writeHead(416,{'Content-Range':'bytes */'+total});
        return res.end();
      }
      end=Math.min(end,total-1);
      const slice=data.subarray(start,end+1);
      res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+total);
      res.setHeader('Content-Length',slice.length);
      res.writeHead(206);
      return res.end(req.method==='HEAD'?undefined:slice);
    }
    res.setHeader('Content-Length',total);
    res.writeHead(200);
    res.end(req.method==='HEAD'?undefined:data);
  }
  async function musicInfo(id){
    const missing=reason=>({available:false,id,reason,jacketAvailable:false,jacketUrl:null});
    if(!enabled)return missing('disabled');
    const cachedProbe=probes.get(id);
    if(cachedProbe?.until>Date.now())return cachedProbe.value;
    let value,studioJacket=false,studioState='offline';
    try{
      const [music,jacket]=await Promise.all([
        studio('/api/music/'+id,1000,'HEAD'),
        studio('/api/jacket/'+id,1000,'HEAD').then(r=>r.status===200,()=>false)
      ]);
      studioJacket=jacket;
      if(music.status===200){
        value={available:true,id,url:'/api/studio/music/'+id,source:'studio',
          contentType:music.headers.get('content-type')||'audio/mpeg',contentLength:+music.headers.get('content-length')||null};
      }else studioState=music.status===404?'not_found':'offline';
    }catch{studioState='offline'}
    if(!value){
      const remote=cached(cdnRel('music',id))||await cdnHead('music',id);
      value=remote?{available:true,id,url:'/api/studio/music/'+id,source:'lxns',
        contentType:'audio/mpeg',contentLength:remote.length??(+remote.headers?.get('content-length')||null)}:
        missing(studioState);
    }
    const jacket=studioJacket||!!cached(cdnRel('jacket',id))||!!await cdnHead('jacket',id);
    value.jacketAvailable=jacket;
    value.jacketUrl=jacket?'/api/studio/jacket/'+id:null;
    probes.set(id,{value,until:Date.now()+60000});
    return value;
  }
  async function studioChart(id,d){
    // A published chart pack is tied to the exact version of the predictions.
    // Still allow the local studio to provide newer, additional charts.
    const local=offline?.input(id,d);
    if(local)return local;
    if(!enabled)fail('Studio 代理已关闭',503);
    let text;
    try{
      const r=await studio('/api/raw/'+id,3000);
      if(!r.ok){await r.body?.cancel();fail('Studio 谱面不可用',r.status===404?404:503)}
      text=await r.text();
    }catch(e){fail(e.status?e.message:'Studio 暂时不可用',e.status??503)}
    const parsed=await parseRaw({chartText:text,songId:id,diff:d,sourceKind:'studio'});
    const meta=(await studioIndex())?.find(t=>t.id===id&&t.d===d);
    // A built-in key must still pass the original DCM1 identity checks on save.
    const chartKey=id+'-'+d;
    let predictions;
    if(tracks.has(chartKey)){
      const {input}=await loadCatalog(chartKey);
      if(input.chartTextSha256===parsed.chartTextSha256){
        predictions={predictions:input.predictions,modelVersion:input.modelVersion,modelHashes:input.modelHashes};
      }
    }
    return {...parsed,...predictions,id,d,chartKey,title:meta?.title||parsed.title,
      artist:parsed.artist||meta?.artist||'',lv:meta?.lv||parsed.lv,base:meta?.base??parsed.base,
      weOrigin:parsed.weOrigin??meta?.weOrigin??null};
  }
  const filename=key=>path.join(outDir,key+'.label.json');
  const read=key=>{
    const p=filename(key);
    if(!fs.existsSync(p))fail('尚未保存该工程',404);
    if(fs.lstatSync(p).isSymbolicLink())fail('拒绝读取符号链接',403);
    return JSON.parse(fs.readFileSync(p,'utf8'));
  };
  const keys=()=>fs.readdirSync(outDir).filter(f=>/^[a-zA-Z0-9_-]{1,80}\.label\.json$/.test(f)).map(f=>f.slice(0,-11)).sort();
  function atomic(p,text){
    const tmp=p+'.'+randomUUID()+'.tmp';
    try{fs.writeFileSync(tmp,text,{flag:'wx'});fs.renameSync(tmp,p)}
    finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
  }
  const knownSaves=new Map();
  function chartResponse(input){
    if(!library)return input;
    const protectedSet=new Set();
    for(const key of keys()){
      protectedSet.add(key);
      const stat=fs.lstatSync(filename(key));
      const rev=stat.mtimeMs+':'+stat.size+':'+stat.ino;
      if(knownSaves.get(key)?.rev!==rev){
        try{knownSaves.set(key,{rev,chart:read(key).chart})}
        catch{continue}
      }
      const chart=knownSaves.get(key)?.chart;
      if(chart)protectSaved(protectedSet,chart);
    }
    return library.attach(input,protectedSet);
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' data: blob:; style-src 'self'; script-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'");
    function send(data,type='application/json; charset=utf-8',status=200){
      res.writeHead(status,{'Content-Type':type});
      res.end(typeof data==='string'||Buffer.isBuffer(data)?data:JSON.stringify(data));
    }
    try{
      const host=req.headers.host,port=server.address().port;
      if(!['127.0.0.1:'+port,'localhost:'+port].includes(host)||req.headers.origin&&req.headers.origin!=='http://'+host)fail('仅限本机同源请求',403);
      const method=req.method,get=method==='GET',post=method==='POST';
      const p=decodeURIComponent(req.url.split('?')[0]);
      if(p.includes('..')||/[\\:\0%]/.test(p)||!p.startsWith('/'))fail('非法路径',403);
      const query=new URL(req.url,'http://'+host).searchParams,only=query.get('verifiedOnly')==='1';
      const jacket=/^\/jacket\/(\d{1,4})$/.exec(p);
      if(get&&jacket){
        const image=cached(cdnRel('jacket',+jacket[1]));
        if(!image)return send('','image/png',204);
        return sendMedia(req,res,image,'image/png','local');
      }
      if(p==='/api/motion-labels/preview'||p.startsWith('/chart-kit/')||p==='/api/chart-key'){
        if(req.headers['sec-fetch-site']==='cross-site')fail('仅限本机同源请求',403);
        const music=/^\/chart-kit\/music\/(\d{4})\.mp3$/.exec(p);
        if(!get&&!(music&&method==='HEAD'))fail('不支持此操作',405);
        if(p==='/api/motion-labels/preview')return send({ok:true,version:await kit.version()});
        if(music){
          const bytes=track(+music[1]);
          if(!bytes)fail('本机没有该曲音频',404);
          return sendMedia(req,res,bytes,'audio/mpeg','local');
        }
        return await kit.serve(p,query,res);
      }
      if(p.startsWith(prefix)&&(get||method==='HEAD')){
        if(req.headers['sec-fetch-site']==='cross-site')fail('仅限本机同源请求',403);
        const route=p.slice(prefix.length);
        if(route==='manifest')return send(await manifest());
        if(route.startsWith('assets/'))return await asset(route.slice(7),method,res);
        const name=/^module\/(\w+)\.mjs$/.exec(route)?.[1];
        if(!moduleNames.includes(name))fail('未知落雪模块',404);
        const info=await manifest();
        if(!info.available||!bundle.bytes[name])fail('落雪模块不可用',503);
        const raw=name==='handRenderer'&&query.get('raw')==='1';
        const data=raw?bundle.original:bundle.bytes[name];
        res.setHeader('X-LXNS-Source',info.source);
        res.setHeader('X-LXNS-Sha256',raw?info.modules[name].rawSha256:info.modules[name].sha256);
        res.setHeader('Content-Length',data.length);
        return send(data,'text/javascript; charset=utf-8');
      }
      if(get&&p==='/api/health'){
        let reachable=false;
        if(enabled)try{
          const r=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(800),redirect:'error'});
          reachable=r.ok;await r.body?.cancel();
        }catch{}
        return send({ok:true,service:'deepchuni-labeler',port,outDir,catalogCount:tracks.size,release,
          baseRelease:catalog.version,hybrid:library?{indexed:library.ready,weights:library.weights}:null,
          studioProxy:{enabled,origin,reachable}});
      }
      if(get&&(p==='/api/catalog'||p==='/api/labels'||p==='/api/motion-labels/progress')){
        const items=[],protectedSet=new Set();
        for(const key of keys()){
          protectedSet.add(key);
          try{
            const doc=read(key),{chartKey,songId,diff,title}=doc.chart;
            protectSaved(protectedSet,doc.chart);
            items.push({chartKey,songId,diff,title,geometrySha256:doc.chart.geometrySha256,lv:doc.chart.lv,stats:statistics(doc),updatedAt:doc.updatedAt});
          }catch{/* A damaged project must not block the catalog. Direct GET reports the error. */}
        }
        if(p==='/api/labels')return send({items});
        if(p==='/api/motion-labels/progress')return send({ok:true,items:items.map(({chartKey,geometrySha256,stats})=>
          ({chartKey,geometrySha256,reviewed:stats.verifiedCount,total:stats.totalNotes}))});
        const remote=await studioIndex();
        const available=offline?[...(remote??[]),...offline.tracks]:remote;
        const all=mergeCatalog(catalog.tracks,available,items);
        if(library)for(const t of all)t.hybrid=!t.savedChartKey&&library.available(t.chartKey,protectedSet);
        return send({version:release,hybridEnabled:!!library,tracks:all,studioCatalog:{available:!!available,
          offlineCount:offline?.tracks.length??0,count:remote?.length??0,builtinCount:tracks.size,totalTracks:all.length}});
      }
      let m=/^\/api\/chart\/studio\/(\d{1,6})\/([234])$/.exec(p);
      if(get&&m)return send(chartResponse(await studioChart(+m[1],+m[2])));
      m=/^\/api\/studio\/music-info\/(\d{1,6})$/.exec(p);
      if(get&&m)return send(await musicInfo(+m[1]));
      m=/^\/api\/chart\/catalog\/(\d+)\/([234])$/.exec(p);
      if(get&&m)return send(chartResponse((await loadCatalog(m[1]+'-'+m[2])).input));
      if(post&&p==='/api/chart/parse-raw')return send(await parseRaw(await body(req,4194304,true)));
      if(post&&p==='/api/labels/export-dataset'){
        const dest=path.join(outDir,'dataset.train.jsonl'),tmp=dest+'.'+randomUUID()+'.tmp';
        const summary={ok:true,path:dest,charts:0,totalNotes:0,verifiedNotes:0,maskedNotes:0,wristAnchors:0};
        try{
          fs.writeFileSync(tmp,'',{flag:'wx'});
          for(const key of keys()){
            const item=await training(read(key),key,only);
            fs.appendFileSync(tmp,item.text);summary.charts++;
            for(const k of ['totalNotes','verifiedNotes','maskedNotes','wristAnchors'])summary[k]+=item[k];
          }
          fs.renameSync(tmp,dest);
        }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
        return send(summary);
      }
      m=/^\/api\/labels\/([^/]+)(\/export-jsonl)?$/.exec(p);
      if(m){
        const key=m[1];
        if(!keyPattern.test(key))fail('chartKey 无效');
        if(m[2]&&(get||post)){
          const doc=(post&&await body(req))||read(key);
          const {text,...counts}=await training(doc,key,only);
          if(get){
            res.setHeader('Content-Disposition','attachment; filename="'+key+'.train.jsonl"');
            return send(text,'application/x-ndjson; charset=utf-8');
          }
          const dest=path.join(outDir,key+'.train.jsonl');
          atomic(dest,text);return send({ok:true,path:dest,...counts});
        }
        if(!m[2]&&get){const doc=read(key);await verify(doc,key);return send(doc)}
        if(!m[2]&&method==='PUT'){
          const doc=await body(req);await verify(doc,key);
          const text=JSON.stringify(doc);
          atomic(filename(key),text);
          return send({ok:true,chartKey:key,path:filename(key),bytes:Buffer.byteLength(text),stats:doc.stats});
        }
      }
      m=/^\/api\/studio\/(raw|music|jacket)\/(\d{1,6})$/.exec(p);
      if(m&&(get||method==='HEAD')){
        if(!enabled)fail('Studio 代理已关闭',503);
        const kind=m[1],id=+m[2];
        if(kind!=='raw'){
          try{
            const headers=kind==='music'&&req.headers.range?{Range:req.headers.range}:{};
            const r=await studio('/api/'+kind+'/'+id,5000,method,{'Accept-Encoding':'identity',...headers});
            if(r.status===200||r.status===206||r.status===416){
              for(const h of ['content-type','content-range','accept-ranges','content-length']){
                if(r.headers.has(h))res.setHeader(h,r.headers.get(h));
              }
              res.writeHead(r.status);
              if(method==='HEAD'||!r.body)return res.end();
              const stream=Readable.fromWeb(r.body);
              res.once('close',()=>stream.destroy());
              stream.once('error',()=>res.destroy());
              return stream.pipe(res);
            }
            await r.body?.cancel();
          }catch{/* Fall through to the LXNS CDN cache. */}
          const data=await cdnBytes(kind,id).catch(()=>null);
          if(!data)fail(kind==='music'?'音频不可用':'曲绘不可用',404);
          return sendMedia(req,res,data,kind==='music'?'audio/mpeg':'image/png','lxns');
        }
        try{
          const r=await studio('/api/raw/'+id,5000,method,{'Accept-Encoding':'identity'});
          for(const h of ['content-type','content-range','accept-ranges','content-length']){
            if(r.headers.has(h))res.setHeader(h,r.headers.get(h));
          }
          res.writeHead(r.status);
          if(method==='HEAD'||!r.body)return res.end();
          const stream=Readable.fromWeb(r.body);
          res.once('close',()=>stream.destroy());
          stream.once('error',()=>res.destroy());
          return stream.pipe(res);
        }catch{fail('Studio 暂时不可用，可使用本地谱面',503)}
      }
      const rel=p==='/'||p==='/index.html'?'labeler/index.html':p.slice(1);
      if(get&&/^(?:labeler\/[\w/-]+\.(?:mjs|css|html)|(?:web|runtime|air-physics|lookahead)\/[\w/-]+\.mjs)$/.test(rel)){
        const dest=path.resolve(root,rel),prefix=path.resolve(root,rel.split('/')[0]);
        if(!inside(prefix,dest)||!fs.existsSync(dest)||!inside(prefix,fs.realpathSync(dest)))fail('资源不存在',404);
        return send(fs.readFileSync(dest),({'.html':'text/html','.mjs':'text/javascript','.css':'text/css'})[path.extname(dest)]+'; charset=utf-8');
      }
      fail('资源不存在',404);
    }catch(e){send({ok:false,error:e.message},undefined,e.status??400)}
  });
  server.listen(port,'127.0.0.1',()=>{
    const port=server.address().port;
    console.log('DeepChuni Labeler http://127.0.0.1:'+port+'/');
    process.send?.({port});
  });
  function close(){
    server.close(()=>{if(process.connected)process.disconnect()});
    server.closeIdleConnections();
  }
  process.once('SIGINT',close);process.once('SIGTERM',close);
  process.on('message',m=>{if(m==='close')close()});
  process.once('disconnect',()=>{if(server.listening)close()});
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))start(options());
