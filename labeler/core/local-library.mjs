// Hot load a published Full cache for a labeler session that already serves
// static modules but predates the Hybrid API. Never overlay a saved chart.
import {HYBRID} from './hybrid.mjs';

let index;
export async function bindLocalLibrary(data){
  if(location.port!=='4401'||data.version===HYBRID||!data.studioCatalog||data.hybridEnabled===false)return;
  try{
    index=(await import('../local-v4/index.mjs')).default;
  }catch{return}
  for(const track of data.tracks)
    track.hybrid=!track.savedChartKey&&!!index.files[track.chartKey];
}

export async function attachLocal(source,track,request){
  if(!index||!track?.hybrid||source.hybridPrefill||track.savedChartKey)return source;
  const key=source.chartKey;
  if(key!==track.chartKey||!/^\d{1,6}-[234]$/.test(key)||!index.files[key])return source;
  const {items}=await request('/api/labels');
  if(items.some(t=>t.chartKey===key||t.songId===track.id&&t.diff===track.d))return source;
  const chunk=(await import('../local-v4/'+index.weights+'/'+(track.id%128)+'.mjs')).default;
  const bytes=Uint8Array.from(atob(chunk[key]),c=>c.charCodeAt(0));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(hash!==index.files[key])throw Error('V4-R1 预填缓存校验失败');
  const packet=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  if(packet.weights!==index.weights||packet.model!==HYBRID||packet.chartKey!==key||
     packet.geometrySha256!==source.geometrySha256||packet.chartTextSha256!==source.chartTextSha256)
    throw Error('V4-R1 预填与当前谱面版本不一致');
  return {...source,solverVersion:source.modelVersion??'neutral-raw',modelVersion:HYBRID,hybridPrefill:packet};
}
