import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {dt,HZ,IR,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {setHand,mark,syncFirst} from '../labeler/core/note-edits.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';
import {buildMuniReplay} from '../labeler/core/muni-replay.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
const patterns=[[4,2,3,4],[6,3,3,4]];
async function fixture(widths,hand,action,air,other='',tick=264){
  const lines=['bpm 0 180','beat 0 4/4'];
  let edge=widths.reduce((a,b)=>a+b,0);
  for(const [i,w] of widths.entries()){
    edge-=w;
    const l=hand==='L'?edge:16-edge-w;
    lines.push('flick '+(tick+i*8)+' '+l+'-'+(l+w-1));
  }
  if(air)lines.push('  airhold -> '+(tick+120));
  if(other)lines.push(other);
  const m=await prefill({chartText:lines.join('\n')});
  for(const n of m.doc.notes){
    setHand(n,hand);
    chooseTechnique(n,n.kind==='flick'?action:'air_hold');
    syncFirst(n);mark(n);
  }
  return m;
}
const play=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
const frame=n=>Math.round(n.ms/dt);

// Eight ticks at 180 BPM alternate between three and four sample intervals.
// Measure each key inside its own swipe, not across the whole gesture.
function checkStroke(notes,s,hand,air){
  const start=frame(notes[0]),last=frame(notes.at(-1)),dir=hand==='L'?-1:1;
  const seen=notes.map(()=>new Set());
  let prev;
  for(let q=start;q<=last+5;q++){
    const h=s.evalPoseAt(q*dt)[hand],tips=h.fingers.filter(onDeck);
    assert.deepEqual(tips.map(f=>f.id),[hand+'2',hand+'3']);
    for(const f of tips){
      const x=Math.floor(f.tip.x);
      for(const [i,n] of notes.entries())
        if(q>=frame(n)&&q<=frame(n)+5&&x>=n.l&&x<=n.r)seen[i].add(x);
      if(prev){
        const speed=dir*(f.tip.x-prev.fingers.find(g=>g.id===f.id).tip.x)*IR.pitch*HZ;
        assert.ok(speed>=-.01&&speed<=limits.tip+.01,f.id+' velocity '+speed+' at frame '+q);
      }
    }
    if(prev)assert.ok(Math.abs(h.wrist.x-prev.wrist.x)*IR.pitch*HZ<=limits.x+.01);
    prev=h;
  }
  for(const [i,cells] of seen.entries())assert.ok(cells.size>=2,'FLICK '+i+' touched only '+cells.size+' columns');
  assert.equal(!!s.evalPoseAt((last+14)*dt)[hand].irMask,air);
}

for(const widths of patterns)for(const action of ['sweep','flick']){
  test(action+' '+widths.join('/')+' keeps two fingers on deck until the last strip',async()=>{
    for(const hand of ['L','R'])for(const air of [false,true])for(const tick of [264,265,266]){
      const m=await fixture(widths,hand,action,air,'',tick),original=structuredClone(m.doc);
      const notes=m.doc.notes.filter(n=>n.kind==='flick');
      for(const mode of ['hybrid','annotations_only']){
        const s=play(m,mode);
        checkStroke(notes,s,hand,air);
        assert.deepEqual(createJudgment(m.pc,s,m.doc).final.counts,[air?6:4,0,0,0]);
        assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,s).filter(i=>i.severity!=='info'),[]);
        assert.deepEqual(m.doc,original);
      }
    }
  });
}

test('a reversal starting during the fourth FLICK must leave room for both strokes',async()=>{
  for(const hand of ['L','R']){
    const next=hand==='L'?'flick 296 6-11':'flick 296 4-9';
    const m=await fixture(patterns[0],hand,'flick',false,next);
    assert.deepEqual(createJudgment(m.pc,play(m,'hybrid'),m.doc).final.counts,[5,0,0,0]);
  }
});

test('a mine just beyond the last swipe can still overlap its sensor window',async()=>{
  for(const hand of ['L','R'])for(const action of ['flick','sweep']){
    const mine=hand==='L'?'mine 301 1-1':'mine 301 14-14';
    const m=await fixture(patterns[0],hand,action,false,mine);
    const s=play(m,'hybrid'),j=createJudgment(m.pc,s,m.doc);
    assert.deepEqual(j.final.counts,[5,0,0,0]);
    assert.equal(j.events.find(e=>e.kind==='mine').reason,'avoided');
  }
});

const sdk=process.env.MUNI_SDK_DIR;
test('local MuniPlay replays mixed-width FLICK runs with and without AIR HOLD',
  {skip:!sdk&&'set MUNI_SDK_DIR to the local SDK chunks directory'},async()=>{
    const files=readdirSync(sdk);
    const load=name=>import(pathToFileURL(join(sdk,files.find(f=>f.startsWith(name+'-')&&f.endsWith('.js')))).href);
    const {p:parse}=await load('arbiter'),{S:Simulation}=await load('engine');
    for(const widths of patterns)for(const hand of ['L','R'])for(const air of [false,true])for(const action of ['sweep','flick']){
      const m=await fixture(widths,hand,action,air);
      const lines=['VERSION\t1.00.00','MUSIC\t0','DIFFICULT\t3','BPM_DEF\t180\t180\t180\t180','BPM\t0\t0\t180'];
      for(const n of m.doc.notes){
        const pos=[0,n.tick,n.l,n.r-n.l+1];
        lines.push((n.kind==='flick'?['FLK',...pos]:['AHD',...pos,'FLK',n.endTick-n.tick]).join('\t'));
      }
      const chart=parse(lines.join('\n')),sim=new Simulation(chart,{mode:'play',playOptions:{inputRateHz:120,trackSkip:'OFF'}});
      const player={getBaseChart:()=>chart,getSimulationEngine:()=>sim,getPlayOptions:()=>sim.getOptions()};
      const {judgment,replay}=buildMuniReplay(player,{...m,synth:play(m,'hybrid')});
      assert.deepEqual(judgment.final.counts,[air?6:4,0,0,0],hand+' '+widths+' '+action);
      assert.equal(sim.verifyReplay(replay).valid,true);
    }
  });
