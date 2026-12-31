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
