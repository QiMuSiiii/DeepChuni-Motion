import test from 'node:test';
import assert from 'node:assert/strict';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {setHand,mark,syncFirst} from '../labeler/core/note-edits.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';
import {onDeck,dt,IR,HZ} from '../air-physics/air-sensor-refined.mjs';
async function fan(t=186,slideHand='R') {
  const end=t+102;
  const lines=['bpm 0 175','beat 0 4/4','slide '+(t-90)+' 7-8 -> '+t+' 7-8','  airhold -> '+end];
  for(let i=1;i<=3;i++)for(const l of [7-2*i,7+2*i]){
    lines.push('flick '+(t+2*i)+' '+l+'-'+(l+1),'  airhold -> '+end);
  }
  for(let l=0;l<16;l+=2)lines.push('tap '+end+' '+l+'-'+(l+1)+' ex down','  air down');
  const m=await prefill({chartText:lines.join('\n')});
  for(const n of m.doc.notes){
    const h=n.l<7?'L':n.l>7?'R':slideHand;
    setHand(n,h);mark(n);
    chooseTechnique(n,({slide:'join',tap:'palm',flick:'sweep',airhold:h==='L'?'air_hold':'join',air:'air_wave'})[n.kind]);
    if(n.kind==='airhold'&&n.l>1&&n.l<13||n.kind==='air'&&n.l>0&&n.l<14)n.ignoreAirMotion=true;
    syncFirst(n);
  }
  return m;
}
const play=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);

for(const mode of ['hybrid','annotations_only']){
  test(mode+': finish a narrow outward FLICK sweep before lifting, including rounded sample ties',async()=>{
    for(const hand of ['L','R'])for(const tick of [186,187,188,191]){
      const m=await fan(tick,hand),before=structuredClone(m.doc.notes),s=play(m,mode);
      const start=Math.round(m.doc.notes[2].ms/dt);
      const j=createJudgment(m.pc,s,m.doc);
      assert.ok(j.events.every(e=>e.tier===0));
      assert.equal(j.events.filter(e=>e.kind==='flick').length,6);
      assert.equal(j.events.filter(e=>e.kind==='tap').length,8);
      assert.ok(!diagnose(m.pc,m.activeNotes,m.doc,s).length);
      for(const side of ['L','R']){
        let prev;
        const dx=side==='L'?-1:1,visited=new Set();
        for(let q=start-3;q<=start+8;q++){
          const p=s.evalPoseAt(q*dt)[side];
          if(prev){
            assert.ok(Math.abs(p.wrist.x-prev.wrist.x)*IR.pitch*HZ<=limits.x+.01);
            for(const id of [1,2]){
              const f=p.fingers[id],g=prev.fingers[id];
              if(!onDeck(g)||!onDeck(f))continue;
              const step=dx*(f.tip.x-g.tip.x);
              assert.ok(step>=-.01&&step*IR.pitch*HZ<=limits.tip+.01);
            }
          }
          if(q>=start){
            const tips=p.fingers.filter(onDeck);
            assert.deepEqual(tips.map(f=>f.id),[side+'2',side+'3']);
            for(const f of tips)visited.add(f.noteId);
          }
          prev=p;
        }
        for(const n of m.doc.notes.filter(n=>n.kind==='flick'&&n.hand===side))assert.ok(visited.has(n.noteId));
        const raised=s.evalPoseAt((start+16)*dt)[side];
        assert.ok(raised.isAir&&dx*(raised.wrist.x-8)>5);
      }
      assert.deepEqual(m.doc.notes,before);
    }
  });
}

test('individual finger assignments are never replaced by a palm to rescue a chord',async()=>{
  const m=await fan(187);
  const taps=m.doc.notes.filter(n=>n.kind==='tap');
  const press=digits=>taps.forEach((n,i)=>{
    chooseTechnique(n,'press');n.fingers=[n.hand+digits[i]];
  });
  const heads=()=>createJudgment(m.pc,play(m,'hybrid'),m.doc).events.filter(e=>e.kind==='tap');
  press('44211244');
  assert.ok(heads().some(e=>e.tier===3));
  press('54211245');
  assert.ok(heads().every(e=>e.tier===0));
});
