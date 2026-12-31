import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTapFeedback} from '../labeler/ui/tap-feedback.mjs';

function device(){
  return {
    currentTime:4,state:'running',sampleRate:48000,started:[],gains:[],destination:{},resumes:0,
    resume(){this.resumes++;return Promise.resolve()},
    createGain(){
      const node={gain:{value:1},connect(to){this.to=to},disconnect(){this.to=null}};
      this.gains.push(node);return node;
    },
    createBuffer(channels,size,rate){
      const samples=new Float32Array(size);
      return {duration:size/rate,getChannelData:()=>samples};
    },
    createBufferSource(){
      const ctx=this;
      return {
        connect(node){this.bus=node},disconnect(){this.bus=null},
        start(time){this.at=time;ctx.started.push(this)},
        stop(){this.stopped=true}
      };
    }
  };
}
function fixture(events,mode='judgments'){
  const ctx=device(),s={playing:true,now:1000,view:{volume:.7,sound:mode},doc:{},
    judgment:{events},audio:{context:()=>ctx,sourceUrl:()=>null}};
  return {s,ctx,...createTapFeedback(s)};
}
const tap=(ms,extra={})=>({ms,tier:0,role:'head',kind:'tap',...extra});
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,x+' vs '+y);
const silent=src=>assert(src.stopped&&!src.bus);

test('silent practice uses chart time, coalesces stacked contacts and skips sustain ticks',()=>{
  const events=[tap(4040),tap(4040,{kind:'slide'}),tap(4040,{kind:'air',sensor:'ir'}),
    tap(4050,{kind:'slide',role:'tick'}),tap(4050,{kind:'mine'})];
  const initial=structuredClone(events),{ctx,s,update}=fixture(events,'all');
  s.now=4000;
  update({seconds:0,audioTime:0,playing:true});
  ctx.currentTime+=.01;s.now+=10;update({seconds:0,audioTime:0});
  assert.deepEqual(events,initial);
  assert.equal(ctx.started.length,2);
  assert.notEqual(ctx.started[0].buffer,ctx.started[1].buffer);
  for(const source of ctx.started){
    near(source.at,4.04);
    const samples=source.buffer.getChannelData(0);
    assert(samples.some(v=>Math.abs(v)>.015));
    assert(samples.every(v=>Number.isFinite(v)&&Math.abs(v)<1));
    assert.equal(samples.at(-1),0);
    assert(source.buffer.duration<.1);
  }
});

test('guide follows note time, judgment follows the sensor frame, both account for output latency',()=>{
  for(const [mode,when] of [['guides',4.04],['judgments',4.015]]){
    const {ctx,update}=fixture([tap(1100,{q:126})],mode);
    update({seconds:1,rate:2,outputLatency:.01});
    assert.equal(ctx.started.length,1);
    near(ctx.started[0].at,when);
  }
});

test('rate changes and short loop wraps replace pending work, large jumps do not burst skipped notes',()=>{
  const {ctx,update}=fixture([tap(1060),tap(1430),tap(2400),tap(5050)]);
  update({seconds:1,rate:1});near(ctx.started[0].at,4.06);
  ctx.currentTime+=.02;
  update({seconds:1.02,rate:.5});silent(ctx.started[0]);near(ctx.started[1].at,4.1);
  ctx.currentTime+=.02;
  update({seconds:1.025,rate:.5,seek:true});silent(ctx.started[1]);near(ctx.started[2].at,4.11);
  ctx.currentTime+=.01;
  update({seconds:5,rate:1});silent(ctx.started[2]);
  assert.equal(ctx.started.length,4);near(ctx.started[3].at,4.10);
  ctx.currentTime+=.01;update({seconds:1,rate:1});silent(ctx.started[3]);
  assert.equal(ctx.started.length,5);near(ctx.started[4].at,4.12);
});

test('mute, volume, sound mode, pause, chart replacement and disposal cannot leak sounds',()=>{
  const {s,ctx,update,dispose}=fixture([tap(1080)]);
  update({seconds:1});assert.equal(ctx.gains[0].gain.value,.7);
  s.view.volume=.33;update({seconds:1});assert.equal(ctx.gains[0].gain.value,.33);
  assert.equal(ctx.started.length,1);
  s.view.sound='guides';update({seconds:1});silent(ctx.started[0]);
  s.view.muted=true;update({seconds:1});silent(ctx.started[1]);
  s.view.muted=false;s.view.sound='';update({seconds:1});assert.equal(ctx.started.length,2);
  s.view.sound='judgments';update({seconds:1});
  update({playing:false});silent(ctx.started[2]);
  update({seconds:1});s.doc={};s.judgment={events:[tap(1005,{kind:'flick'})]};
  update({seconds:1});silent(ctx.started[3]);near(ctx.started[4].at,4.005);
  s.judgment.events=[tap(1050)];update({seconds:1});silent(ctx.started[4]);
  update({volume:0});silent(ctx.started[5]);update({seconds:1});
  dispose();dispose();silent(ctx.started[6]);assert.equal(ctx.gains[0].to,null);
  update({seconds:1});assert.equal(ctx.started.length,7);
});

test('suspended device unlocks on play, stale resumes schedule nothing, unavailable audio is safe',async()=>{
  const {s,ctx,update}=fixture([]);
  ctx.state='suspended';
  update({playing:false});assert.equal(ctx.resumes,0);
  update({seconds:1,seek:true});update({seconds:1});assert.equal(ctx.resumes,1);
  s.judgment.events=[tap(1000)];update(null);
  ctx.state='running';await Promise.resolve();
  assert.equal(ctx.started.length,0);
  update({seconds:1});assert.equal(ctx.started.length,1);
  s.audio.context=()=>null;update({seconds:1});silent(ctx.started[0]);
  s.audio.context=()=>{throw new Error('No device')};
  assert.doesNotThrow(()=>update({seconds:1}));
});

test('switching Web Audio contexts discards the old graph and releases ended voices',()=>{
  const {ctx,s,update,dispose}=fixture([tap(1000)]);
  update({seconds:1});
  const fresh=device();
  s.audio.context=()=>fresh;update({seconds:1});silent(ctx.started[0]);
  assert.equal(ctx.gains[0].to,null);
  assert.equal(fresh.started.length,1);
  fresh.started[0].onended();
  assert.equal(fresh.started[0].bus,null);
  dispose();assert.equal(fresh.started[0].stopped,undefined);
});

test('tap, gold, flick, AIR and long heads have distinct finite transients at both device rates',()=>{
  for(const rate of [44100,48000]){
    const sounds=[{}, {isEx:true}, {kind:'flick'}, {kind:'air',sensor:'ir'}, {kind:'hold'}];
    const {ctx,update}=fixture(sounds.map((kind,i)=>tap(1000+i*15,kind)));
    ctx.sampleRate=rate;update({seconds:1});
    assert.equal(ctx.started.length,5);
    const sizes=new Set();
    for(const [i,source] of ctx.started.entries()){
      near(source.at,4+i*.015);
      const data=source.buffer.getChannelData(0);
      assert(data.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
      assert(data.some(x=>Math.abs(x)>.05));
      assert.equal(data.at(-1),0);
      assert(source.buffer.duration<.1);
      sizes.add(data.length);
    }
    assert.equal(sizes.size,5);
  }
});

test('long feedback is subdued, marks only one break per loss and excludes body ticks from guides',()=>{
  const held={kind:'slide',noteId:18};
  const events=[tap(1000,held),...[1050,1120,1140,1240,1320,1440,1580].map(ms=>
    tap(ms,{...held,role:'tick',tier:[1240,1320].includes(ms)?3:0}))];
  for(const mode of ['guides','judgments']){
    const {ctx,update}=fixture(events,mode);
    for(let i=0;i<=30;i++){
      ctx.currentTime=4+i*.02;update({seconds:1+i*.02});
    }
    if(mode==='guides'){assert.equal(ctx.started.length,1);continue}
    const [head,rub,loss,recovered,release]=ctx.started;
    assert.deepEqual(ctx.started.map(n=>Math.round((n.at-4)*1000)),[0,120,240,440,580]);
    assert.equal(rub.buffer,recovered.buffer);
    assert.equal(new Set([head,rub,loss,release].map(n=>n.buffer)).size,4);
    const peak=src=>Math.max(...src.buffer.getChannelData(0).map(Math.abs));
    for(const src of [rub,loss,release])assert(peak(src)>0&&peak(src)<peak(head)*.5);
  }
});

test('dense strikes use a symmetric soft knee with no scheduling delay and detach it on disposal',()=>{
  const {ctx,update,dispose}=fixture(Array.from({length:100},(_,i)=>tap(1000+i*.5)),'all');
  const limiter={connect(node){this.to=node},disconnect(){this.to=null}};
  ctx.createWaveShaper=()=>limiter;
  update({seconds:1,rate:2});
  assert.equal(ctx.gains[0].to,limiter);assert.equal(limiter.to,ctx.destination);
  assert.equal(ctx.started[0].at,4);
  const {curve}=limiter,mid=(curve.length-1)/2;
  assert.equal(curve[mid],0);assert.equal(curve[mid+mid/2],.5);
  assert(curve.at(-1)<.9&&curve.at(-1)>.6);
  for(let i=1;i<curve.length;i++){
    assert(curve[i]>=curve[i-1]);near(curve[i],-curve[curve.length-1-i]);
  }
  dispose();assert.equal(limiter.to,null);
});
