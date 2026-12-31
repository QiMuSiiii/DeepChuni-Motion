import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {dt,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {createLxnsStageGeometry,DEPTH_ORIGIN,stageScene} from '../labeler/core/perspective-3d.mjs';
import {createHandDeckGeometry,drawLocalStage} from '../labeler/ui/local-stage.mjs';

function surface(width,height){
  const calls=[];
  const c=new Proxy({
    measureText:text=>({width:String(text).length*7}),
    createLinearGradient:(...args)=>{
      calls.push(['gradient',...args]);
      return {addColorStop(){}};
    }
  },{get:(o,k)=>o[k]??((...args)=>calls.push([k,...args]))});
  return {width:1920,height:480,clientWidth:width,clientHeight:height,getContext:()=>c,calls};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
async function fixture(){
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 96 0-3\ntap 96 12-15\nflick 192 6-8\nslide 480 2-5 -> 720 9-12'});
  const synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc);
  return {...m,synth,judgment:createJudgment(m.pc,synth,m.doc),now:m.doc.notes[0].ms,issues:[],mines:[]};
}
function frame(s,deck,w=640){
  const g=createLxnsStageGeometry(w,w*9/16),el=surface(w,g.height);
  const scene=stageScene(g,s.now,600,s.activeNotes,s.doc.notes);
  drawLocalStage(el.getContext(),scene,s,deck,false);
  return el.calls;
}

test('all 32 touch cells are registered with the highway through viewport changes',()=>{
  for(const w of [320,640,1180]){
    const g=createLxnsStageGeometry(w,w*9/16),b=createHandDeckGeometry(g);
    for(let i=0;i<=16;i++)for(const depth of [.25,.75]){
      const p=b.projectDeck(i,depth,.012);
      close(p.x/b.width,g.projectLane(i,DEPTH_ORIGIN).nx);
      close(p.y,b.top+b.rowH*depth*2);
    }
  }
  const b=createHandDeckGeometry({judgeLine:()=>({left:.175,right:.78})});
  close(b.projectDeck(0,0).x/b.width,.175);
  close(b.projectDeck(16,1).x/b.width,.78);
});

test('offline articulated hand contact dots match live pose even when the deck is resized or hidden',async()=>{
  const s=await fixture(),pose=s.synth.evalPoseAt(s.now),copy=structuredClone(pose);
  const deck=surface(640,160),g=createLxnsStageGeometry(640,360),b=createHandDeckGeometry(g);
  s.synth={evalPoseAt:()=>pose};
  for(const width of [640,320,1180,0,640]){
    deck.clientWidth=width;deck.clientHeight=width/4;deck.calls.length=0;
    frame(s,deck,width||640);
    assert.equal(deck.width,1920);assert.equal(deck.height,480);
    if(!width){assert.equal(deck.calls.length,0);continue}
    const calls=deck.calls;
    assert.ok(calls.filter(q=>q[0]==='gradient').length>=10,'ten individually shaded fingers');
    assert.ok(calls.filter(q=>q[0]==='arc').length>=60,'articulated finger capsules');
    const overlay=calls.slice(calls.findLastIndex(q=>q[0]==='setTransform'));
    for(const side of ['L','R']){
      const down=pose[side].fingers.filter(onDeck);
      assert.ok(down.length>0);
      assert.ok(overlay.some(q=>q[0]==='fillText'&&q[1]==='指 '+down.map(f=>f.num).join(' ')));
      for(const f of down){
        const tip=b.projectDeck(f.tip.x,f.tip.deckV);
        assert.ok(overlay.some(([method,x,y])=>method==='arc'&&
          Math.abs(tip.x/b.width*width-x)<1e-7&&Math.abs(tip.y/b.height*width/4-y)<1e-7));
      }
    }
    for(const call of calls)for(const x of call)if(typeof x==='number')assert.ok(Number.isFinite(x));
  }
  frame(s,null);
  assert.deepEqual(pose,copy);
});

test('hit flashes use the measured frame, survive backwards seeking and follow the active judgment revision',async()=>{
  const s=await fixture(),deck=surface(640,160);
  const event=s.judgment.events[0];
  const flashes=()=>frame(s,deck).filter(([method,text])=>method==='fillText'&&['JC','J','ATTACK','MISS'].includes(text)).map(e=>e[1]);
  s.now=event.q*dt;
  assert.deepEqual(flashes(),['JC','JC']);
  const start=s.now;
  s.judgment={events:[{...event,slideQ:event.q+3,tier:2}]};
  assert.deepEqual(flashes(),[]);
  s.now+=3*dt;
  assert.deepEqual(flashes(),['ATTACK']);
  s.now+=300;assert.deepEqual(flashes(),[]);
  s.now=start;assert.deepEqual(flashes(),[]);
  s.judgment={events:[{...event,q:null,tier:3}]};
  assert.deepEqual(flashes(),['MISS']);
});

test('local rig and stage draw with Canvas primitives only',()=>{
  for(const file of ['local-stage','articulated-hands']){
    const src=readFileSync(new URL('../labeler/ui/'+file+'.mjs',import.meta.url),'utf8');
    assert.doesNotMatch(src,/https?:|fetch\s*\(|drawImage\s*\(|new (Image|Audio)\b|lxns-runtime|\bimport\s*\(/);
  }
});
