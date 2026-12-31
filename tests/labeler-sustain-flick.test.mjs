import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {dt,IR,HZ} from '../air-physics/air-sensor-refined.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {buildMuniReplay} from '../labeler/core/muni-replay.mjs';

async function scenario(lines,hand,bpm=190,rub=false){
  const m=await prefill({chartText:['bpm 0 '+bpm,'beat 0 4/4',...lines].join('\n')});
  for(const n of m.doc.notes){
    const both=hand==='BOTH';
    Object.assign(n,{hand,row:'auto',fingers:both?['L2','L3','R2','R3']:[hand+'2',hand+'3'],
      source:'human_edited',verified:true,contactX:null});
    if(n.kind==='flick')Object.assign(n,both||rub?{primitive:'LOCKED_RUB',subPrimitive:'rub_protect'}:
      {primitive:'SWEEP_BLADE',subPrimitive:'flick'});
    if(n.kind==='hold')Object.assign(n,{primitive:'PALM_JOIN',subPrimitive:'join'});
  }
  const original=structuredClone(m.doc);
  const synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
  assert.deepEqual(m.doc,original);
  assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,synth).filter(e=>e.severity==='error'),[]);
  assert.equal(createJudgment(m.pc,synth,m.doc).final.score,1010000);
  return {...m,synth};
}
const frame=n=>Math.round(n.ms/dt);
const down=hand=>hand.fingers.filter(f=>f.pressed);
const centroid=hand=>{
  const lanes=[...new Set(down(hand).map(f=>Math.floor(f.tip.x)))];
  return lanes.reduce((sum,x)=>sum+x+.5,0)/lanes.length;
};
const streak=[96,112,128,144];

test('broad bilateral rub keeps four contiguous pads on each row without changing the stored fingers',async()=>{
  const {synth,doc,pc,activeNotes}=await scenario(streak.map(t=>'flick '+t+' 0-15'),'BOTH');
  assert.deepEqual(diagnose(pc,activeNotes,doc,synth).filter(e=>e.code==='RAPID_REV'),[]);
  for(const n of doc.notes){
    assert.deepEqual(n.fingers,['L2','L3','R2','R3']);
    const start=frame(n);
    for(const h of ['L','R']){
      const a=synth.evalPoseAt(start*dt)[h],b=synth.evalPoseAt((start+5)*dt)[h];
      assert(Math.abs(centroid(a)-centroid(b))>=1.5);
    }
  }
  for(let q=frame(doc.notes[0]);q<=frame(doc.notes.at(-1))+5;q++){
    const pose=synth.evalPoseAt(q*dt);
    for(const h of ['L','R']){
      const pressed=down(pose[h]);
      assert.deepEqual(pressed.map(f=>f.id),[2,3,4,5].map(i=>h+i));
      assert(pressed.every(f=>(f.tip.deckV<.5)===(h==='L')));
      const xs=pressed.map(f=>Math.floor(f.tip.x));
      assert.equal(new Set(xs).size,4);
      assert.equal(Math.max(...xs)-Math.min(...xs),3);
      const a=synth.sample(h,(q-1)*dt),b=synth.sample(h,q*dt);
      const dx=(b.x-a.x)*HZ*IR.pitch,dy=(b.deckV-a.deckV)*HZ*IR.depth,dz=(b.zCm-a.zCm)*HZ;
      assert(Math.abs(dx)<=limits.x&&Math.hypot(dx,dy,dz)<=limits.arm);
      const before=synth.sample(h,(q-2)*dt);
      assert(Math.abs(dx-(a.x-before.x)*HZ*IR.pitch)<=limits.armDxChange);
    }
  }
});

for(const h of ['L','R']){
  const wide=h==='L'?'0-7':'8-15',narrow=h==='L'?'0-1':'14-15';
  test(h+' solo rub opens four fingers only on an unobstructed broad passage',async()=>{
    const lines=streak.map(t=>'flick '+t+' '+wide);
    const {doc,synth}=await scenario(lines,h,190,true);
    const first=frame(doc.notes[0]),last=frame(doc.notes.at(-1))+5;
    const x=[];
    for(let k=first;k<=last;k++){
      const p=synth.evalPoseAt(k*dt)[h];
      assert.equal(new Set(down(p).map(f=>Math.floor(f.tip.x))).size,4);
      x.push(centroid(p));
    }
    assert.ok(Math.max(...x)-Math.min(...x)>=2);
    const guarded=await scenario([...lines,'tap 180 '+wide],h,190,true);
    assert.equal(down(guarded.synth.evalPoseAt(first*dt)[h]).length,2);
  });
  test(h+' wide flick brakes before takeoff and still travels two lanes',async()=>{
    const {synth,doc}=await scenario(['flick 96 '+wide,'  air up'],h);
    const q=frame(doc.notes[0]),pose=i=>synth.evalPoseAt((q+i)*dt)[h];
    assert(Math.abs(centroid(pose(0))-centroid(pose(5)))>=2);
    for(let j=0;j<=5;j++)assert.deepEqual(down(pose(j)).map(f=>f.id),[h+'2',h+'3']);
    assert(pose(10).irMask);
  });
  test(h+' overhanging FLICKs use only the playable part of the strip',async()=>{
    const edge=h==='L'?'-12-3':'12-27';
    const m=await scenario([96,128,160,192].map(t=>'flick '+t+' '+edge),h,150,true);
    const q=frame(m.doc.notes[0]);
    const trace=Array.from({length:9},(_,j)=>centroid(m.synth.evalPoseAt((q+j)*dt)[h]));
    assert.ok(trace.every(v=>h==='L'?v>=0&&v<=4:v>=12&&v<=16));
    assert.ok(Math.abs(trace[8]-trace[0])>=2);
  });
  test(h+' bezel flick uses open travel, hold release continues into the broad stroke',async()=>{
    for(const lines of [['flick 96 '+narrow],['hold 96..192 '+(h==='L'?'4-7':'8-11'),'flick 192 '+wide]]){
      const {synth,doc}=await scenario(lines,h);
      const q=frame(doc.notes.at(-1));
      const x=Array.from({length:6},(_,j)=>centroid(synth.evalPoseAt((q+j)*dt)[h]));
      assert(x.every(v=>v>=0&&v<=16));
      const sign=(h==='L'?1:-1)*(lines.length===1?1:-1);
      assert(sign*(x.at(-1)-x[0])>=2);
      assert(x.every((v,i)=>!i||sign*(v-x[i-1])>=0));
    }
  });
}

const sdk=process.env.MUNI_SDK_DIR;
test('local MuniPlay SDK confirms broad consecutive swipes without loading media',
  {skip:!sdk&&'set MUNI_SDK_DIR to the local SDK chunks directory'},async()=>{
    const names=readdirSync(sdk);
    const load=name=>import(pathToFileURL(join(sdk,names.find(f=>f.startsWith(name+'-')&&f.endsWith('.js')))).href);
    const {p:parse}=await load('arbiter'),{S:Simulation}=await load('engine');
    for(const [hand,width,step,rub] of [['BOTH',16,16,true],['L',8,16,false],['L',8,16,true],['R',8,48,true],['BOTH',15,24,true]]){
      const steps=streak.map((_,i)=>96+i*step);
      const m=await scenario(steps.map(t=>'flick '+t+' 0-'+(width-1)),hand,190,rub);
      const chart=parse(['VERSION\t1.00.00','MUSIC\t0','DIFFICULT\t3','BPM_DEF\t190\t190\t190\t190',
        'BPM\t0\t0\t190',...steps.map(t=>'FLK\t0\t'+t+'\t0\t'+width)].join('\n'));
      const sim=new Simulation(chart,{mode:'autoplay'});
      const {judgment,replay}=buildMuniReplay({getBaseChart:()=>chart,getSimulationEngine:()=>sim,
        getPlayOptions:()=>sim.getOptions()},m);
      assert.deepEqual(judgment.final.counts,[4,0,0,0],hand);
      assert.equal(sim.verifyReplay(replay).valid,true);
    }
  });
