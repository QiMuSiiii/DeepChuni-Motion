const RELEASE="v3_h20";
import {compileChart} from './lexer.mjs';
import {extractNoteFeatures} from '../runtime/feature-extractor.mjs';
import {buildContactTimeline} from '../runtime/v2/contacts.mjs';
const meta = window.DeepChuniData;
function requireValue(valid, message) { if (!valid) throw Error(message); }
requireValue(meta?.schema===1 && meta.version===RELEASE && /^[a-f0-9]{64}$/.test(meta.full)
    && /^[a-f0-9]{64}$/.test(meta.lookahead) && meta.full!==meta.lookahead, '模型与目录版本不匹配');
requireValue(Array.isArray(meta.tracks) && meta.tracks.length>0 && meta.tracks.length<=3641,'未读取到谱面目录');
const db=new Map();
for (const row of meta.tracks) {
  const key=row.id+':'+row.d;
  requireValue(Number.isSafeInteger(row.id) && row.id>=0 && [2,3,4].includes(row.d) &&
      Number.isSafeInteger(row.n) && row.n>0 && row.n<1e5 && !db.has(key) &&
      typeof row.title==='string' && typeof row.lv==='string' &&
      [row.file,row.sha,row.geometry].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)),'曲目索引损坏');
  db.set(key,Object.freeze(row));
}
const pending = new Map();
window.acceptMotionData = (key,b64) => {
  const job=pending.get(key);
  if(job && job.script===document.currentScript)job.accept(b64);
};
function fetchLocal(item) {
  const key=item.id+':'+item.d;
  return new Promise((resolve,reject)=>{
    if(pending.has(key))return reject(Error('已有读取请求'));
    const script=document.createElement('script');
    let done=false;
    const finish=(error,b64)=>{
      if(done)return;
      done=true;
      pending.delete(key);
      clearTimeout(timer);
      script.remove();
      if(error)reject(error); else resolve(b64);
    };
    const timer=setTimeout(()=>finish(Error('读取超时，请完整解压目录')),18000);
    pending.set(key,{script,accept:b64=>finish(null,b64)});
    script.onerror=()=>finish(Error('找不到对应谱面数据，请完整解压目录'));
    script.onload=()=>finish(Error('数据文件编号与目录不一致'));
    script.src='data/'+item.id+'-'+item.d+'.js';
    document.head.append(script);
  });
}
async function hash(buffer){
  const key=await crypto.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(key),x=>x.toString(16).padStart(2,'0')).join('');
}
async function unpack(b64,limit) {
  requireValue(typeof b64==='string'&&b64.length<limit*2,'压缩包损坏');
  const raw=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));
  const reader=new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks=[];let size=0;
  for (;;) {
    const {value,done}=await reader.read(); if(done)break;
    if((size+=value.length)>limit){await reader.cancel();throw Error('单谱容量超限');}
    chunks.push(value);
  }
  return new Blob(chunks).arrayBuffer();
}
async function load(id,d,mode) {
  requireValue(mode==='full'||mode==='lookahead','请选择规划模式');
  const item=db.get(id+':'+d);
  requireValue(item&&item.id===id&&item.d===d,'目录中没有这张谱面');
  requireValue(window.crypto?.subtle&&window.DecompressionStream,'请用新版 Chrome 或 Edge 离线打开');
  const buf=await unpack(await fetchLocal(item),8*1024*1024);
  requireValue(await hash(buf)===item.sha,'动作文件校验失败');
  requireValue(buf.byteLength>=20,'动作文件过短');
  const view=new DataView(buf),u=i=>view.getUint32(i,true),n=u(12),size=u(16);
  requireValue(u(0)===0x314d4344&&u(4)===id&&u(8)===d&&n===item.n&&size+20+60*n===buf.byteLength,'谱面和模型索引不匹配');
  const body=new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(buf,20,size));
  const pc=compileChart(body,{blindId:'ANIM_LIVE'});
  const x=extractNoteFeatures(pc);
  requireValue(x.count===n&&x.notes.length===n,'特征长度异常');
  const tensors=await new Blob([x.eventMs,x.feats]).arrayBuffer();
  requireValue(await hash(tensors)===item.geometry,'当前谱面与预计算缓存的特征不同');
  const offset=20+size+(mode==='full'?0:30*n);
  const predictions=x.notes.map((note,i)=>{
    const v=j=>view.getFloat32(offset+28*i+j*4,true);
    const h=v(0),finger=view.getUint8(offset+28*n+2*i),modeBits=view.getUint8(offset+28*n+2*i+1);
    requireValue([h,v(1),v(2),v(3),v(4),v(5),v(6)].every(Number.isFinite)&&h>=0&&h<=1&&finger<=5,'无效的模型预测');
    return {noteId:note.id,ms:note.ms,hand:h>.5?'R':'L',handProbs:[1-h,h],row:+(v(1)>.5),
      traj:[v(2),v(3),v(4)],crown:[v(5),v(6)],finger,modeBits};
  });
  const durationMs=Math.max(pc.durationMs??0,x.notes.reduce((t,q)=>Math.max(t,q.endMs??q.ms),0));
  requireValue(Number.isFinite(durationMs)&&durationMs>0&&durationMs<3600000,'时间轴长度异常');
  const timeline=buildContactTimeline(pc,x.notes,{
    predictions,mode,lookaheadMs:mode==='full'?null:650,modelVersion:RELEASE,modelReady:true,
    sha256:meta[mode],count:n,windows:0
  });
  return {durationMs,notes:x.notes,evalPoseAt:timeline.evalPoseAt,
    model:'V3 · '+RELEASE.slice(3).toUpperCase(),mode,
    noteFingerMap:timeline.noteFingerMap,modelHash:meta[mode]};
}
window.Motion=Object.freeze({catalog:Object.freeze([...db.values()]),load,release:RELEASE});
