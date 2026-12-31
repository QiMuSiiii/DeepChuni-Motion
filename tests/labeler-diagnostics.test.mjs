import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {verify} from '../tools/labeler-server.mjs';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {airHandLinks,normalizeAirHands} from '../labeler/core/note-edits.mjs';
import {segment} from '../labeler/core/schema.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {ABD_CAP,U_ROOT} from '../runtime/v2/digit-ik.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {dt,HZ,IR,onDeck} from '../air-physics/air-sensor-refined.mjs';

const modes=['hybrid','annotations_only'];
const errors=(m,t)=>diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.severity==='error');
const synth=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);

function checkTrajectory(t){
  for(const h of ['L','R']){
    const tr=t.tracks[h],dir=h==='L'?-1:1;
    let prev=t.sample(h,0);
    for(let k=1;k<t.count;k++){
      const w=t.sample(h,k*dt,k);
      const vx=(w.x-prev.x)*HZ*IR.pitch,vy=(w.deckV-prev.deckV)*HZ*IR.depth,vz=(w.zCm-prev.zCm)*HZ;
      assert.ok(Math.abs(vx)<=limits.x&&Math.hypot(vx,vy,vz)<=limits.arm&&vz<=IR.up&&-vz<=IR.down);
      prev=w;
      if(t.masks[h][k]!==1)continue;
      for(let i=0;i<5;i++){
        const p=tr.tips[i];
        if(!p.note[k]||!tr.press[i][k]||p.note[k].contactX!=null)continue;
        assert.ok(Math.abs(p.x[k]-w.x-dir*U_ROOT[i])<=ABD_CAP[i]+1e-6,h+' digit '+i+' frame '+k);
      }
    }
  }
}

// Saved projects live outside Git. Read them in place without saving the
// normalized copy. Include the extended AIR-HOLD linking used by the audit.
for(const [key,minimum] of [
  ['3-2',[1010000,1010000]],
  ['710-3',[1008881,1003930]],
  ['317-3',[1010000,1009989]]
]){
  const file=new URL('../output/labels/'+key+'.label.json',import.meta.url);
  test(key+' saved gestures keep their scores and have no physics errors',
    {skip:!existsSync(file)&&'local label project unavailable'},async()=>{
      const doc=JSON.parse(readFileSync(file,'utf8'));
      const {input}=await verify(doc,key);
      const chart=doc.chart.sourceKind==='catalog_dcm1'?input:{...doc.chart,chartText:doc.chartText};
      const m=await prefill(chart,doc.prefill.mode);
      loadLabelDocument(m,doc);
      const linked=structuredClone(doc);
      const changed=normalizeAirHands(linked.notes,airHandLinks(linked.notes,{includeSameTimeHolds:true}));
      for(const [i,mode] of modes.entries()){
        for(const source of changed?[doc,linked]:[doc]){
          m.doc=source;
          const t=synth(m,mode);
          assert.deepEqual(errors(m,t),[],mode);
          checkTrajectory(t);
          const {final,events}=createJudgment(m.pc,t,source);
          assert.equal(events.length,doc.chart.totalCombo);
          const floor=key==='710-3'&&source===doc?[1009983,1005032][i]:minimum[i];
          assert.ok(final.score>=floor,mode+' '+final.score+' < '+floor);
          if(key==='317-3'){
            const swipes=events.filter(e=>e.kind==='flick'&&e.ms>=130000&&e.ms<142000);
            assert.ok(swipes.length>=12);
            assert.ok(swipes.every(e=>e.tier===0&&Number.isInteger(e.slideQ)));
          }
          if(key==='710-3'&&mode==='annotations_only'){
            // Check the actual overlap, not just diagnostic silence.
            for(const ms of [52058,118950,153600,154700,155300,155900]){
              const {L,R}=t.evalPoseAt(ms);
              assert.ok(R.wrist.x-L.wrist.x>=1.5,'wrist overlap at '+ms);
              const left=L.fingers.filter(onDeck),right=R.fingers.filter(onDeck);
              assert.ok(left.length&&right.length,'lost contact at '+ms);
              for(const a of left)for(const b of right)
                assert.ok(Math.abs(a.tip.x-b.tip.x)>=.35||Math.abs(a.tip.deckV-b.tip.deckV)>=.25);
            }
          }
        }
      }
    });
}

const fixture=body=>prefill({chartText:'bpm 0 200\nbeat 0 4/4\n'+body});
function assign(n,h,sub='press'){
  Object.assign(n,{hand:h,verified:true,source:'human_edited',slideRelays:[],gestureGroupId:null,
    primitive:sub==='press'?'INDEP_PRESS':'PALM_JOIN',subPrimitive:sub,
    fingers:sub==='press'?[h+'3']:[h+'2',h+'3',h+'4',h+'5']});
}
const anchor=(ms,x,zCm=.885)=>({id:'a'+ms,ms,x,zCm,deckV:.62,groupId:null,interp:'linear',verified:true,comment:''});

test('a single palm owns both chord heads and plans reachable targets before IK',async()=>{
  const m=await fixture('tap 96 5-7\ntap 96 9-11');
  for(const n of m.doc.notes)assign(n,'R','palm');
  for(const mode of modes){
    const t=synth(m,mode),k=Math.round(m.doc.notes[0].ms/dt),tr=t.tracks.R;
    assert.deepEqual(errors(m,t),[]);
    assert.deepEqual(createJudgment(m.pc,t,m.doc).final.counts,[2,0,0,0]);
    const owners=new Set();
    for(const [i,p] of tr.tips.entries())if(p.note[k]){
      owners.add(p.note[k].noteId);
      assert.ok(Math.abs(p.x[k]-tr.x[k]-U_ROOT[i])<=ABD_CAP[i]+1e-6);
    }
    assert.deepEqual(owners,new Set(m.doc.notes.map(n=>n.noteId)));
  }
});

test('same-hand strikes cover both adjacent TAPs even when their widths differ',async()=>{
  for(const side of ['L','R'])for(const [sub,digits] of [['beat','234'],['join','23'],['palm','2345']]){
    const ranges=side==='L'?['0-3','4-11']:['4-11','12-15'];
    const m=await fixture('tap 96 '+ranges[0]+' ex up\ntap 96 '+ranges[1]+' ex up');
    for(const n of m.doc.notes){
      assign(n,side,sub);
      n.fingers=[...digits].map(d=>side+d);
    }
    for(const mode of modes){
      const t=synth(m,mode),k=Math.round(m.doc.notes[0].ms/dt);
      const tips=t.tracks[side].tips.filter(tip=>tip.note[k]);
      assert.equal(tips.length,digits.length);
      assert.deepEqual(createJudgment(m.pc,t,m.doc).final.counts,[2,0,0,0],side+' '+sub+' '+mode);
      for(const n of m.doc.notes)
        assert.ok(tips.some(p=>p.note[k]===n&&p.x[k]>=n.l&&p.x[k]<n.r+1));
      assert.deepEqual(errors(m,t),[]);
    }
  }
});

test('an open key does not force a four-finger palm to splay',async()=>{
  const m=await fixture('tap 96 6-9\ntap 288 0-15');
  for(const n of m.doc.notes)assign(n,'R','palm');
  const t=synth(m,'annotations_only');
  const widths=m.doc.notes.map(n=>{
    const xs=t.evalPoseAt(n.ms).R.fingers.filter(onDeck).map(f=>f.tip.x);
    assert.equal(xs.length,4);
    return Math.max(...xs)-Math.min(...xs);
  });
  assert.ok(Math.abs(widths[0]-widths[1])<1e-5);
  assert.deepEqual(errors(m,t),[]);
});

test('alternating flicks across shifted keys keep their swipe and wrist speed',async()=>{
  const m=await fixture('flick 96 0-3\nflick 150 3-6\nflick 204 1-4\nflick 258 3-6');
  for(const n of m.doc.notes)Object.assign(n,{hand:'L',primitive:'SWEEP_BLADE',subPrimitive:'flick',
    verified:true,source:'human_edited',fingers:['L3','L4'],gestureGroupId:null});
  for(const mode of modes){
    const t=synth(m,mode);
    checkTrajectory(t);
    assert.deepEqual(errors(m,t),[]);
    const j=createJudgment(m.pc,t,m.doc);
    assert.deepEqual(j.final.counts,[4,0,0,0]);
    assert.ok(j.events.every(e=>Number.isInteger(e.slideQ)));
  }
});

test('a wrist pinned beyond the reach of a single palm is still an error',async()=>{
  const m=await fixture('tap 96 0-3');
  const [n]=m.doc.notes;
  assign(n,'L','palm');
  m.doc.wristAnchors.L=[anchor(n.ms,14)];
  for(const mode of modes)
    assert.ok(errors(m,synth(m,mode)).some(i=>i.code==='FINGER_SPAN_OVERFLOW'&&i.noteIds.includes(n.noteId)));
});

test('impossible grips, pinned collisions, teleports, broken relays and mines remain errors',async()=>{
  const m=await fixture('tap 96 0-1\ntap 96 14-15\ntap 192 6-9\ntap 192 6-9\nmine 192 7-8\nslide 384 2-5 -> 480 6-9');
  const [a,b,l,r,slide]=m.doc.notes;
  assign(a,'L','palm');assign(b,'L','palm');
  assign(l,'L');assign(r,'R');l.contactX=r.contactX=8;
  assign(slide,'R');slide.slideRelays=[{...segment(slide),endMs:slide.endMs-1}];
  m.doc.wristAnchors.L=[anchor(100,1),anchor(100+dt,15),anchor(l.ms,8)];
  m.doc.wristAnchors.R=[anchor(r.ms,8)];
  for(const mode of modes){
    const bad=errors(m,synth(m,mode));
    for(const code of ['OVERSPEED_X','OVERSPEED_ARM','SLIDE_RELAY_INVALID','MINE_HIT','HAND_COLLISION'])
      assert.ok(bad.some(i=>i.code===code),mode+' missing '+code);
    assert.ok(bad.some(i=>i.code==='FINGER_SPAN_OVERFLOW'&&i.noteIds.includes(a.noteId)&&i.noteIds.includes(b.noteId)));
    m.doc.wristAnchors.R[0].zCm=18;
    assert.ok(!errors(m,synth(m,mode)).some(i=>i.code==='HAND_COLLISION'&&i.ms<=r.ms&&i.endMs>=r.ms));
    m.doc.wristAnchors.R[0].zCm=.885;
  }
});
