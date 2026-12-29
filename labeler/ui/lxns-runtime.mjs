import {hiSpeedToSpeedRow} from '../core/perspective-3d.mjs';

let loading;
async function loadRuntime(){
  // Older running servers serve new static files immediately but lack the LXNS routes.
  const health=await fetch('/api/health');
  if(!health.headers.get('content-security-policy')?.includes('worker-src'))
    return {ok:false,reason:'当前打标台服务尚未加载落雪代理，请使用新版服务'};
  const manifest=await (await fetch('/api/studio/lxns/manifest')).json();
  if(!manifest.available)return {ok:false,reason:manifest.reason};
  const {modules}=manifest,base=new URL(manifest.assetsBase,location.href).href;
  const [core,preview,stage,hands]=await Promise.all([
    import(modules.lxnsEngine.url),import(modules.lxnsPreview.url),
    import(modules.lxnsStage.url),import(modules.handRenderer.url)
  ]);
  const fetchImpl=window.fetch.bind(window);
  const engine=core.createEngine({fetch:fetchImpl,createWorker(){
    try{return core.createWorker()}catch{return core.createInlineWorker()}
  }});
  const [pack,stagesIndex]=await Promise.all([engine.readNotePack(base),
    manifest.stagesAvailable?fetch(base+'stages/stages.json').then(r=>r.ok?r.json():null).catch(()=>null):null]);
  const evaluateCamera=engine.createFieldCamera(engine.readFieldPack(pack));
  return {ok:true,preview,engine,api:{...stage,...hands},fetchImpl,base,stagesIndex,evaluateCamera,manifest};
}
export function ensureLxnsRuntime(){
  return loading??=loadRuntime().catch(error=>({ok:false,reason:error.message})).then(runtime=>{
    if(!runtime.ok)loading=null;
    return runtime;
  });
}
const oneLine=v=>String(v??'').replace(/[\r\n]/g,' ');
export function buildLxchuContainer(doc,input,stagesIndex){
  const {diff,songId=999999,title,lv}=doc.chart,id=songId??999999;
  const stage=input?.stage??stagesIndex?.music?.[id]??1;
  const lines=['&format=lxchu/1','&id='+id,'&title='+oneLine(title),'&artist='+oneLine(input?.artist),'&stage='+stage];
  if(input?.weOrigin)lines.push('&we_origin='+input.weOrigin);
  lines.push('&lv_'+diff+'='+oneLine(lv||'14'),'&chart_'+diff+'=',doc.chartText||input.chartText);
  return lines.join('\n')+'\n';
}
async function jacket(id,signal){
  if(!Number.isInteger(id)||id===999999)return null;
  try{
    const info=await (await fetch('/api/studio/music-info/'+id,{signal})).json();
    return info.jacketAvailable?info.jacketUrl:null;
  }catch{return null}
}

export function cabinetController({canvas,deck,status,s,poseAt,draw,rate}){
  let key,seq=0,life,cabinet,runtime,lastSynth,lastMs,frame,lost=false,failed=false;
  const sim={};
  const visible=()=>s.view.viewMode==='stage3d';
  function show(text){
    status.hidden=!text;status.textContent=text;
  }
  function dispose(){
    seq++;life?.abort();life=null;
    cabinet?.dispose();cabinet=null;key=null;lastSynth=null;lastMs=undefined;
    cancelAnimationFrame(frame);frame=null;
  }
  function failure(reason){
    dispose();failed=true;
    show('落雪 3D 暂不可用 · '+reason+'\n请确认浏览器已启用 WebGL2，并启动本机 4399 以加载资源，或切换到多列座学 / 单列精修。');
  }
  function invalidate(){
    if(!frame&&visible())frame=requestAnimationFrame(()=>{frame=null;if(visible())draw()});
  }
  const identity=()=>s.doc.chart.chartKey+':'+s.doc.chart.chartTextSha256;
  function onChartChanged(){
    failed=false;
    if(key&&key!==identity())dispose();
  }
  async function mount(){
    key=identity();
    const id=++seq,{signal}=life=new AbortController(),{doc,input}=s;
    show('正在载入落雪 3D 舞台与双手…');
    try{
      const [rt,jacketUrl]=await Promise.all([ensureLxnsRuntime(),jacket(input?.weOrigin??doc.chart.songId,signal)]);
      if(id!==seq)return;
      if(!rt.ok){
        const messages={disabled:'Studio 代理已关闭且没有缓存',offline:'4399 未连接且没有缓存',missing_modules:'未找到完整的落雪模块'};
        return failure(messages[rt.reason]??rt.reason??'请使用新版打标台服务');
      }
      runtime=rt;
      const {preview,api,engine,base,fetchImpl,manifest,stagesIndex}=rt;
      const next=await preview.mountCabinet({canvas,deck,api,engine,base,fetchImpl,poseAt,signal,invalidate,
        raw:buildLxchuContainer(doc,input,stagesIndex),difficulty:doc.chart.diff,musicId:doc.chart.songId??999999,
        fallbackMeta:doc.chart,jacketUrl,durationSeconds:doc.chart.durationMs/1000,speedRow:hiSpeedToSpeedRow(s.view.hiSpeed),
        enableStages:!!manifest.stagesAvailable,forceSoftwareStage:true,maxUnits:120,stageTimeoutMs:12000});
      if(id!==seq){next.dispose();return}
      cabinet=next;
      show('');
      if(visible())draw();
    }catch(error){if(id===seq)failure(error.message)}
  }
  function render(dragging){
    if(lost||failed)return null;
    if(!key)void mount();
    if(!cabinet)return null;
    try{
      const row=hiSpeedToSpeedRow(s.view.hiSpeed);
      const force=lastSynth!==s.synth||!!s.anchor||row!==cabinet.host.speedRow;
      if(row!==cabinet.host.speedRow)cabinet.host.setSpeed(row);
      cabinet.render(sim,s.now,{playing:s.playing,dragging,rate:rate(),force,
        scrubbed:!s.playing&&lastMs!==undefined&&lastMs!==s.now,sound:'',opacity:.92,showFingerLabels:true});
      lastSynth=s.synth;lastMs=s.now;
      return runtime.evaluateCamera(canvas.width,canvas.height).viewProjection;
    }catch(error){failure(error.message);return null}
  }
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();lost=true;dispose();show('WebGL2 上下文已丢失，正在等待恢复…');
  });
  canvas.addEventListener('webglcontextrestored',()=>{lost=failed=false;invalidate()});
  window.addEventListener('pagehide',dispose);
  window.addEventListener('pageshow',e=>{if(e.persisted)invalidate()});
  return {render,onChartChanged,retry(){failed=false}};
}
