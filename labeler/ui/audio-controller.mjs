import {clamp} from '../core/interp.mjs';
import {saveViewState} from './view-state.mjs';

export function stepAudioClock({currentMs,durationMs},{elapsedMs,rate=1,offsetMs=0,hasSource,muted,audio}){
  const elapsed=Math.max(0,elapsedMs),predicted=currentMs+elapsed*rate;
  let next=predicted;
  if(hasSource&&!muted&&!audio.paused&&!audio.seeking&&audio.readyState>=2&&Number.isFinite(audio.currentTime)&&
     currentMs+offsetMs>=0&&(!Number.isFinite(audio.duration)||currentMs+offsetMs<audio.duration*1000)){
    const measured=audio.currentTime*1000-offsetMs,error=predicted-measured;
    const smoothed=measured+clamp(error*Math.exp(-elapsed/48),-12,12);
    next=Math.abs(error)>45||measured<currentMs-12?measured:Math.max(currentMs,smoothed);
  }
  return clamp(next,0,durationMs);
}

export function audioController(s,request){
  const audio=new Audio(),$=id=>document.getElementById(id),view=s.view;
  let generation=0,blob,hasSource=false,rate=1,blocked=false;
  function status(key,text){
    $('audioStatus').dataset.state=key;
    $('audioStatus').textContent=$('audioStatus').title=text;
    $('loadAudio').title=text+' · 选择本地音频';
  }
  function clear(){
    generation++;hasSource=blocked=false;
    audio.pause();audio.removeAttribute('src');audio.load();
    if(blob)URL.revokeObjectURL(blob);
    blob=null;status('none','无音频');
  }
  function setRate(){
    rate=parseFloat($('rate').value);
    audio.preservesPitch=true;
    if('webkitPreservesPitch' in audio)audio.webkitPreservesPitch=true;
    audio.playbackRate=rate;
  }
  function align(ms,force){
    if(!hasSource||audio.readyState===0||!Number.isFinite(audio.duration))return;
    const t=(ms+view.audioOffsetMs)/1000;
    const play=s.playing&&!view.muted&&t>=0&&t<audio.duration-.05;
    if(!play&&!audio.paused)audio.pause();
    const resume=play&&audio.paused&&!audio.seeking&&!blocked;
    if(force||resume)audio.currentTime=clamp(t,0,audio.duration);
    if(resume){
      const token=generation;
      audio.play().catch(e=>{
        if(token===generation&&e.name!=='AbortError')blocked=true;
      });
    }
  }
  const seek=ms=>{blocked=false;align(ms,true)};
  audio.onloadedmetadata=()=>{setRate();seek(s.now)};
  audio.onerror=()=>{if(hasSource&&audio.error)clear()};
  function use(url,key,text){
    hasSource=true;audio.preload='auto';audio.src=url;audio.load();setRate();status(key,text);
  }
  async function load(origin,songId){
    clear();
    const token=generation;
    for(const id of new Set([origin,songId])){
      if(!Number.isInteger(id)||id<1||id>999999)continue;
      status('loading','探测音频…');
      const info=await request('/api/studio/music-info/'+id).catch(()=>null);
      if(token!==generation)return;
      if(info?.available)return use(info.url,'ready','4399 音频');
    }
    status('none','无音频');
  }
  $('loadAudio').onclick=()=>$('audioFile').click();
  $('audioFile').onchange=e=>{
    const file=e.target.files[0];if(!file)return;
    clear();blob=URL.createObjectURL(file);use(blob,'local',file.name);e.target.value='';
  };
  function controls(){
    $('volume').value=audio.volume=view.volume;
    $('audioOffset').value=view.audioOffsetMs;
    audio.muted=view.muted;
    $('mute').textContent=view.muted?'🔇':'🔊';
    $('mute').setAttribute('aria-pressed',view.muted);
  }
  controls();setRate();status('none','无音频');
  $('mute').onclick=()=>{view.muted=!view.muted;controls();seek(s.now);saveViewState(view)};
  $('volume').oninput=e=>{audio.volume=view.volume=+e.target.value;saveViewState(view,true)};
  $('audioOffset').onchange=e=>{
    view.audioOffsetMs=clamp(Math.round(+e.target.value/5)*5,-500,500);
    controls();seek(s.now);saveViewState(view);e.target.blur();
  };
  $('rate').onchange=setRate;
  return {load,seek,pause:()=>audio.pause(),step(elapsedMs){
    const next=stepAudioClock({currentMs:s.now,durationMs:s.doc.chart.durationMs},
      {audio,hasSource,muted:view.muted,offsetMs:view.audioOffsetMs,rate,elapsedMs});
    align(next,false);
    return next;
  }};
}
