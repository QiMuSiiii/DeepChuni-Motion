import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {IR,dt,HZ} from '../air-physics/air-sensor-refined.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';

// Exercise the real diagnostics against wrist samples with no note claims.
// Each step is a signed velocity (cm/s) over a single 120 Hz interval.
function inspect(steps,{hand='R',float=false}={}){
  const track=()=>({tips:Array.from({length:5},()=>({note:[]}))});
  const at=x=>({x,zCm:4,deckV:.5});
  const sign=hand==='R'?1:-1,rest=at(sign>0?0:16);
  const start=at(sign>0?2:14),points=[start];
  let {x,zCm,deckV}=start;
  for(const step of steps){
    const [vx,vy=0,vz=0]=Array.isArray(step)?step:[step];
    x+=sign*vx/(IR.pitch*HZ);
    zCm+=vz/HZ;
    deckV+=vy/(IR.depth*HZ);
    points.push({x:float?Math.fround(x):x,zCm,deckV});
  }
  const synth={count:points.length,tracks:{L:track(),R:track()},solver:{},
    mask:new Float32Array(points.length).fill(1),sample:(h,ms,k)=>h===hand?points[k]:rest};
  return diagnose({notes:[]},[],{notes:[]},synth);
}
const speed=issues=>issues.filter(i=>i.code.startsWith('OVERSPEED'));
const turns=issues=>issues.filter(i=>i.code==='RAPID_REV');
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' vs '+expected);

test('an eased direction change and a brief pad adjustment are not high-speed reversals',()=>{
  for(const hand of ['L','R']){
    const smooth=[0,-56,-112,-145,-122,-76,-15,42,96,125,143,125,76,12,0];
    assert.deepEqual(inspect(smooth,{hand}),[]);
    assert.deepEqual(inspect([0,0,97,11,-6,-6,0],{hand}),[]);
    // Old thresholds could fire on Float32 round-off at exactly 87.
    assert.deepEqual(inspect([0,87,174,261,174,87,0],{hand,float:true}),[]);
  }
});

test('single sharp stops, direction flips and repeated jitter still produce warnings',()=>{
  for(const hand of ['L','R'])for(const v of [
    [0,75,150,225,0], [0,-60,-120,-173,262,197], [0,95,192], [0,70,-70,70,-70],
    [0,60,120,170,170,170,4]
  ]){
    const issues=inspect(v,{hand});
    assert.ok(turns(issues).some(t=>t.hand===hand&&t.severity==='warn'));
    assert.deepEqual(speed(issues),[]);
  }
});

test('sustained fast opposing runs use elapsed time and net movement on each side',()=>{
  const a=[0,83,166,245,245,245,170,90,10],b=[-70,-150,-230,-245,-245,-245];
  assert.equal(turns(inspect(a.concat(b))).length,1);
  assert.deepEqual(turns(inspect(a.concat(Array(12).fill(0),b))),[]);
});

test('the cruise allowance is 125 ms and the warning covers the entire run',()=>{
  assert.deepEqual(speed(inspect(Array(15).fill(250))),[]);
  assert.deepEqual(speed(inspect(Array(16).fill(238))),[]);
  const sustained=speed(inspect([0,...Array(16).fill(250),0]));
  assert.equal(sustained.length,1);
  assert.equal(sustained[0].code,'OVERSPEED_X');
  assert.equal(sustained[0].severity,'warn');
  close(sustained[0].ms,dt);
  close(sustained[0].endMs-sustained[0].ms,16*dt);
});

test('even a single out-of-bounds sample is a hard error, including combined and vertical motion',()=>{
  for(const [step,code] of [
    [limits.x+.01,'OVERSPEED_X'], [[0,0,IR.up+.01],'OVERSPEED_ARM'],
    [[0,0,-IR.down-.01],'OVERSPEED_ARM'], [[260,0,230],'OVERSPEED_ARM'],
  ]){
    const errors=speed(inspect([0,step,0,step]));
    assert.equal(errors.length,2);
    for(const [i,err] of errors.entries()){
      assert.equal(err.code,code);assert.equal(err.severity,'error');
      close(err.ms,(2*i+1)*dt);
      close(err.endMs-err.ms,dt);
    }
  }
  assert.deepEqual(speed(inspect([limits.x,-limits.x,[0,0,IR.up],[0,0,-IR.down]])),[]);
  assert.deepEqual(speed(inspect([900])).map(i=>i.code),['OVERSPEED_X','OVERSPEED_ARM']);
});
