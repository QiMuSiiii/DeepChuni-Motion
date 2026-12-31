import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildMuniReplay} from '../labeler/core/muni-replay.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {setHand,mark,syncFirst} from '../labeler/core/note-edits.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';
import {dt,HZ,IR,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';

async function run(hand,tick,bpm){
  const strip=(i,width=4)=>hand==='R'?i+'-'+(i+width-1):(16-i-width)+'-'+(15-i);
  const m=await prefill({chartText:[
    'bpm 0 '+bpm,'beat 0 4/4',
    'hold '+(tick-96)+'..'+(tick+12)+' '+strip(5,3),
    'hold '+(tick-96)+'..'+(tick+24)+' '+strip(8,3),
    'tap '+(tick-48)+' '+strip(0),
    ...[0,1,2,3].map(i=>'flick '+(tick+i*12)+' '+strip(4*i)),
    'tap '+(tick+120)+' '+strip(8)
  ].join('\n')});
  for(const n of m.doc.notes){
    const h=n.kind==='hold'?(hand==='R'?'L':'R'):hand;
    setHand(n,h);
    chooseTechnique(n,n.kind==='flick'?'sweep':'join');
    n.fingers=[h+'2',h+'3'];syncFirst(n);mark(n);
  }
  return m;
}

test('a fast four-strip sweep stays on the deck through the last FLICK beside two held keys',async()=>{
  for(const hand of ['L','R'])for(const [tick,bpm] of [[192,202],[193,202],[194,200],[195,200],[192,225],[193,220]]){
    const m=await run(hand,tick,bpm);
    const notes=m.doc.notes.filter(n=>n.kind==='flick'),before=structuredClone(m.doc);
    for(const mode of ['annotations_only','hybrid']){
      const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
      const from=Math.round(notes[0].ms/dt),to=Math.round(notes.at(-1).ms/dt)+5;
      const pads=new Set(),dir=hand==='R'?1:-1;
      let prev;
      for(let k=from;k<=to;k++){
        const pose=s.evalPoseAt(k*dt),h=pose[hand];
        const down=h.fingers.filter(onDeck);
        assert.deepEqual(down.map(f=>f.id),notes[0].fingers);
        for(const f of down){
          pads.add(Math.floor(f.tip.x));
          if(prev){
            const dx=dir*(f.tip.x-prev.fingers.find(g=>g.id===f.id).tip.x);
            assert.ok(dx>=-.001&&dx*IR.pitch*HZ<=limits.tip+.01);
          }
        }
        if(prev)assert.ok(Math.abs(h.wrist.x-prev.wrist.x)*IR.pitch*HZ<=limits.x+.01);
        prev=h;
      }
      for(const n of notes)assert.ok([...pads].filter(x=>x>=n.l&&x<=n.r).length>=2);
      assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,s).filter(e=>e.severity!=='info'),[]);
      assert.ok(createJudgment(m.pc,s,m.doc).events.every(e=>e.tier===0));
      assert.deepEqual(m.doc,before);
    }
  }
});

const sdk=process.env.MUNI_SDK_DIR;
test('MuniPlay grades each of four contiguous sweep strips on both hands',
  {skip:!sdk&&'set MUNI_SDK_DIR to the local SDK chunks directory'},async()=>{
    const files=readdirSync(sdk);
    const load=name=>import(pathToFileURL(join(sdk,files.find(f=>f.startsWith(name+'-')&&f.endsWith('.js')))).href);
    const {p:parse}=await load('arbiter'),{S:Simulation}=await load('engine');
    for(const hand of ['L','R'])for(const bpm of [202,225,625]){
      // With 1 ms ticks the last, narrower strip needs its local exit.
      const mixed=bpm===625;
      const m=mixed?await prefill({chartText:[
        'bpm 0 625','beat 0 4/4',
        ...[[500,0,3],[533,4,6],[572,7,10],[605,11,13]].map(([t,l,r])=>
          'flick '+t+' '+(hand==='L'?l+'-'+r:(15-r)+'-'+(15-l)))
      ].join('\n')}):await run(hand,192,bpm);
      if(mixed)for(const n of m.doc.notes){
        setHand(n,hand);chooseTechnique(n,'sweep');mark(n);
      }
      m.synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
      // Isolate the four FLICK judgments but retain all simultaneous
      // contacts from the two-hand simulation, including the HOLD tails.
      const chart=parse(['VERSION\t1.00.00','MUSIC\t0','DIFFICULT\t3',
        ['BPM_DEF',bpm,bpm,bpm,bpm].join('\t'),'BPM\t0\t0\t'+bpm,
        ...m.doc.notes.filter(n=>n.kind==='flick').map(n=>['FLK',Math.floor(n.tick/384),n.tick%384,n.l,n.r-n.l+1].join('\t'))].join('\n'));
      const sim=new Simulation(chart,{mode:'play',playOptions:{inputRateHz:120,trackSkip:'OFF'}});
      const {judgment,replay}=buildMuniReplay({getBaseChart:()=>chart,getSimulationEngine:()=>sim,
        getPlayOptions:()=>sim.getOptions()},m);
      assert.deepEqual(judgment.final.counts,[4,0,0,0],hand+' '+bpm);
      assert.equal(sim.verifyReplay(replay).valid,true);
    }
  });
