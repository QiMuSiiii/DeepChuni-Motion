import {splitFlicks,sideOf} from './split-flicks.mjs';
// Bimanual gestures. Recognition uses onset time, extents and visible
// neighbours only. Playback replaces motor targets before physical limits.
import {spanAt} from './group-planner.mjs';
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x)),mix=(x,y,u)=>x+u*(y-x);
const smooth=u=>{u=clamp(u,0,1);return u*u*(3-2*u)};
const time=k=>k*1000/120,frame=t=>Math.floor(t*.12+.000001),other=h=>h==='L'?'R':'L';
const hands=['L','R'],sign=h=>h==='L'?-1:1,center=n=>(n.l+n.r+1)/2,width=j=>j.n.r+1-j.n.l;
const life=j=>j.n.kind==='slide'||j.n.kind==='hold';
const style={join:'并',palm:'掌',spread:'掌',rub:'搓',glide:'随',brush:'折',red:'滑',flick:'滑'};
const assigned=(j,h,kind,rank,row,unit=j.n.id+1)=>{
 if(!j.duet)j.duet={kind,rank,row,unit};
 j.h=j.entry.hand=j.owner=j.fixed=h;
};
function label(j,h,mode,ds,row,unit=j.duet?.unit??j.n.id+1){
 const e=j.entry,ids=ds.map(i=>h+(i+1)),tag=h+style[mode];
 Object.assign(e,{hand:h,primaryFinger:ids[0],fingers:ids,strikes:ids,
  isMultiFinger:ds.length>1,coordinated:true,control:mode,badgeText:tag,shortBadge:tag,
  actionId:unit,actionType:mode==='rub'?4:mode==='palm'||mode==='spread'?2:mode==='brush'||mode==='red'?3:1,
  gestureId:'g'+unit,gestures:[{id:'g'+unit,role:e.role,hand:h,control:mode}]});
 j.row=row;j.control=mode;j.digit=ds[0];j.owner=j.h=h;
}
function clear(tr,k){
 for(let i=0;i<5;i++)tr.pads[i][k]=undefined;
 tr.ground[k]=0;
}
function motor(tr,k,j,mode,x,row=0,shape=null){
 // A pad group has one motor command and one row. MCP separation is
 // maintained while neighbouring pads travel in the same direction.
 const z=tr.s,unit=j.duet?.unit??j.n.id+1;
 const grip=shape??{ds:[1,2],xs:[x-z*.245,x+z*.245]};
 const {ds,xs}=grip;
 clear(tr,k);
 tr.rock??=new Float32Array(tr.n);
 tr.rock[k]=grip.rock??(row?.117:-.018);
 tr.x[k]=clamp(grip.wrist??x+z*.68,.44,15.56);
 tr.z[k]=0;tr.ground[k]=1;
 for(let p=0;p<ds.length;p++){
   const d=ds[p],v=grip.vs?.[p]??(row?.638:d===0?.67:d===4?.456:.375);
   tr.pads[d][k]={j:grip.jobs?.[p]??j,x:xs[p],v,row:+(v>.5),control:mode,unit};
 }
 tr.forms[k]={mode,unit,ds,dots:xs,rigid:true,deck:row?.638:.375};
}
function prepareAir(a,rows,stats){
 const tracks=[];
 // Each sustained air window may contain sparse taps which borrow the
 // flying hand for one contact while the support stays on the ribbon.
 for(const air of a.airs){
  if(!air.sustain||!['airslide','airhold'].includes(air.n.kind)||air.read<190)continue;
  const list=[];
  let owner=air.h;
  for(const row of rows){
   if(row.t<air.t+180)continue;
   if(row.t>air.n.endMs-153)break;
   if(row.g.length!==1||row.g[0].n.kind!=='tap'||row.g[0].n.isEx||row.g[0].duet)continue;
   if(row.before<166||row.after<166||row.rails.length<1||row.rails.length>2)continue;
   const j=row.g[0],l=j.n.l,r=j.n.r+1,t=row.t;
   if(width(j)>4||row.rails.some(q=>q.n.endMs<t+106))continue;
   const strips=row.rails.map(q=>({j:q,span:spanAt(q.n,t,t+j.read)})).sort((u,v)=>u.span[0]-v.span[0]);
   if(strips.length===2){
    if(Math.abs(strips[0].span[1]-l)>.4||Math.abs(strips[1].span[0]-r)>.4||r-l>3.6)continue;
    if(!list.length&&t-air.t+166<=air.read)air.h=air.entry.hand=air.fixed=owner=air.x<=8?'L':'R';
   }else{
    const [u,v]=strips[0].span;
    if(r>u+.05&&l<v-.05)continue;
    if(Math.abs(j.x-air.x)>5.6||Math.min(Math.abs(r-u),Math.abs(l-v))<.1)continue;
    if(!list.length&&t-air.t+166<=air.read)air.h=air.entry.hand=air.fixed=owner=j.x<(u+v)*.5?'L':'R';
   }
   if(a.airs.some(q=>q!==air&&Math.abs(q.t-t)<123))continue;
   assigned(j,owner,'airDip',list.length,0);
   list.push({j,strips,air});
   stats.dips++;
  }
  if(list.length)tracks.push({air,list});
 }
 return tracks;
}
function enactAir(group,tr,stats,lead){
 const {air,list}=group,arm=tr[air.h],base=tr[other(air.h)];
 for(const [idx,dip] of list.entries()){
  const {j,strips}=dip;
  const k0=frame(j.t),start=Math.max(k0-Math.min(lead,18),0),end=Math.min(k0+17,arm.n-1);
  const x=clamp(j.x+.68*arm.s,.57,15.43);
  label(j,arm.h,'join',[1,2],0);
  const lo=k0-9,hi=k0+11;
  for(let k=start;k<=end;k++){
    const dt=k-k0;
    const w=dt< -3?smooth((k-start)/(k0-3-start)):dt>4?smooth((end-k)/(end-k0-4)):1;
    arm.x[k]=mix(arm.x[k],x,w);
    if(k<lo||k>hi)continue;
    if(dt>=0&&dt<2){motor(arm,k,j,'join',j.x);continue}
    clear(arm,k);
    const u=dt<0?-dt/9:(dt-1)/10;
    arm.z[k]=Math.min(arm.z[k]+2.5,Math.min(4.32,Math.max(0,u*4.55)));
    arm.dir[k]=dt<0?'down':'up';
  }
  if(strips.length===2){
    // Two wide sheets leave a temporary hole for a tap. Keep the tips on
    // opposite sides of the hole, including during the early judge window.
    const [a,b]=strips,h=base.h,z=base.s;
    const from=Math.max(k0-Math.min(lead,18),idx?Math.floor((k0+frame(list[idx-1].j.t))*.5):0);
    const next=list[idx+1]?.j;
    const until=Math.min(end,next&&next.t-j.t<=j.read?Math.floor((k0+frame(next.t))*.5)-1:end);
    for(let k=from;k<=until;k++){
      const t=time(k),left=spanAt(a.j.n,t,t+j.read),right=spanAt(b.j.n,t,t+j.read);
      const L=Math.min(j.n.l-.28,left[1]-.24),R=Math.max(j.n.r+1+.28,right[0]+.24);
      const mid=(L+R)/2,w=Math.min(2.255,(R-L)/2);
      const ds=[0,4],xs=[mid-z*w,mid+z*w],jobs=z>0?[a.j,b.j]:[b.j,a.j];
      motor(base,k,a.j,'spread',mid,1,{ds,xs,jobs,wrist:mid+z*.42,rock:.05,vs:[.78,.64]});
    }
  }else{
   const hold=strips[0].j;
   for(let k=start;k<=end;k++){
    const t=time(k),[l,r]=spanAt(hold.n,t,t+j.read);
    motor(base,k,hold,'glide',clamp(base.x[k]-base.s*.68,l+.45,r-.45),1);
   }
  }
 }
}
export function describeDuet(a,info){
 const stats=info.duet={dips:0,inverted:0,weaveTurns:0},rows=[],rails=[];
 let row;
 for(const j of a.jobs){
  if(!row||Math.abs(j.t-row.t)>.01){
   for(let i=rails.length-1;i>=0;i--)if(rails[i].n.endMs<=j.t+.01)rails.splice(i,1);
   const before=row?j.t-row.t:Infinity;
   if(row)row.after=before;
   row={t:j.t,g:[],rails:[...rails],before,after:Infinity,read:j.read,index:rows.length};
   rows.push(row);
  }
  row.g.push(j);if(life(j))rails.push(j);
 }
 const airAt=new Set(a.airs.map(j=>frame(j.t)));
 let ix=0,lock=-1;
 for(const r of rows){
   while(ix<a.airs.length&&a.airs[ix].t<=r.t+.1){const u=a.airs[ix++];if(u.sustain)lock=Math.max(lock,u.n.endMs)}
   r.air=airAt.has(frame(r.t))||lock>r.t+.01;
 }
 const twins=twinFlicks(a,rows,stats);
 const sheets=broadSheets(rows,a.airs,stats);
 const sky=prepareAir(a,rows,stats);
 const sweeps=traversals(rows,a.airs,stats);
 const rub=scrubs(rows,stats);
 const rush=rushing(rows,stats);
 const strikes=pulses(rows,stats);
 strikes.push(...bothAvailable(rows,stats));strikes.sort((a,b)=>a.k-b.k);
 return {sky,rows,stats,sweeps,rub,strikes,rush,sheets,twins};
}
export function performDuet(d,tr,a,lead){
 if(!d)return;
 drawBeats(d.strikes,tr,lead);
 for(const s of d.rush){driveRush(s,tr,lead);prepareRush(s,tr,lead,a.jobs,d.stats)}
 for(const p of d.rub)drawScrub(p,tr,lead);
 for(const v of d.sweeps)drawTraverse(v,tr,lead);
 coupleFlicks(tr,a.jobs,lead,d.stats);
 for(const v of d.sheets)driveSheets(v,tr,lead);
 for(const v of d.twins)driveTwin(v,tr,lead);
 for(const v of d.sky)enactAir(v,tr,d.stats,lead);
}

// One hand owns the curving sustain. The free hand reaches around it,
// and can return via a directional AIR while the owner flicks back.
function traversals(rows,airs,stats){
 const moves=[];
 for(const [i,row]of rows.entries()){
  if(row.rails.length||row.g.length>2||row.read<175)continue;
  const j=row.g.find(t=>!t.duet&&t.n.kind==='slide'&&width(t)<=6.01);
  if(!j||row.g.some(t=>t!==j&&(!tap(t)||t.duet)))continue;
  const n=j.n,span=Math.min(n.endMs-row.t,row.read),dir=Math.sign(8-j.x);
  if(span<138||span>2500||!dir||Math.abs(j.x-8)<1.85)continue;
  const cut=row.t+row.read;
  const tests=(n.nodes??[]).filter(q=>q.ms<=cut);
  if(!tests.some(q=>(center(q)-j.x)*dir>=5.5&&dir*(center(q)-8)>=1.3))continue;
  const h=dir===1?'L':'R',free=other(h),side=[],exit=[];
  let valid=true,cross=false,back=false;
  for(let x=i;rows[x]&&rows[x].t<=n.endMs+.1;x++){
   const r=rows[x],t=r.t;
   const [l,u]=spanAt(n,t,cut),w=(l+u)*.5;
   if(t>cut)break;
   for(const v of r.g){
    if(v===j)continue;
    if(v.duet){valid=false;break}
    if(v.n.kind==='flick'&&Math.abs(t-n.endMs)<1.8&&v.n.r+1>=l-1&&v.n.l<=u+1){
      exit.push(v);back=true;continue;
    }
    if(!tap(v)||Math.abs(v.x-w)<2.85){valid=false;break}
    if((w-v.x)*dir>2.8)cross=true;
    side.push(v);
   }
  }
  if(!valid||!cross||side.length<1||exit.length>1)continue;
  if(side.some((u,i)=>i&&u.t-side[i-1].t<103))continue;
  const at=airs.filter(q=>q.t<=cut&&Math.abs(q.t-n.endMs)<1.2&&
   side.some(v=>v.n.id===q.n.parentId||Math.abs(q.x-v.x)<1.2&&Math.abs(v.t-q.t)<1.2));
  if(at.length&&at.some(q=>q.n.airDir?.startsWith('up')&&((dir>0&&q.n.airDir.endsWith('left'))||(dir<0&&q.n.airDir.endsWith('right')))))continue;
  assigned(j,h,'traverse',0,0);
  for(const [r,v] of side.entries())lockShot(v,free,'assist',r,1,v.n.id+1);
  for(const q of at)q.fixed=q.entry.hand=q.h=free;
  if(exit.length){
   const z=exit[0];assigned(z,h,'return',0,0);
   z.slash=-dir;z.precision=false;
  }
  stats.traverse=(stats.traverse??0)+1;stats.returns=(stats.returns??0)+ +back;
  moves.push({j,h,dir,side,exit,at,cut});
 }
 return moves;
}
function drawTraverse(v,tr,lead){
 const {j,h,dir,side,at,exit,cut}=v,arm=tr[h],free=tr[other(h)],n=j.n,start=frame(j.t);
 const stop=Math.min(frame(n.endMs),arm.n-1);
 label(j,h,'glide',[1,2],0);
 const wx=j.x+dir*Math.min(1.85,width(j)*.32)+arm.s*.62;
 let first=start;
 while(first>0&&first>start-Math.min(lead,23)&&!arm.ground[first-1])first--;
 for(let p=first;p<start;p++)arm.x[p]=mix(arm.x[p],wx,smooth((p-first+1)/(start-first+1)));
 // Only sample the rest of the strip when a separate figure has not
 // appeared in the visible part. Keep any other hold on its real hand.
 const toward=k=>spanAt(n,time(k),time(k)+j.read);
 const endx=exit[0]?.x??0;
 for(let k=start;k<=stop;k++){
   if(time(k)>cut&&tr.L.slots[k].concat(tr.R.slots[k]).some(c=>c.j!==j&&c.j.duet?.kind!=='assist'))break;
   const [l,r]=toward(k),x0=(l+r)*.5;
   let x=x0;
   if(k<=start+9&&r-l>3.7)x+=dir*Math.min(1.85,(r-l)*.32)*(1-(k-start)/10);
   if(exit.length&&k>=stop-7)x=clamp(mix(x,endx+dir*1.01,smooth(1-(stop-k)/8)),l+.28,r-.28);
   motor(arm,k,j,'glide',x,0,{ds:[1,2],xs:[x-arm.s*.24,x+arm.s*.24],wrist:x+arm.s*.62,rock:-.105,vs:[.342,.342]});
   if(k>start+2&&k<stop-1&&!free.pads.some(p=>p[k]&&p[k].j!==j))clear(free,k);
 }
 const events=side.map((job,i)=>({r:{g:[job],rails:[],t:job.t,before:job.t-j.t||175,index:i},rank:i,kind:'assist',row:1,palm:false,h:free.h,x:job.x,k:frame(job.t)}));
 drawBeats(events,tr,lead);
 if(exit.length){
   const f=exit[0],k0=frame(f.t),sx=f.x+dir*.96;
   label(f,h,'flick',[1,2],0);
   const count=Math.min(7,arm.n-k0-1);
   for(let m=0;m<=count;m++)motor(arm,k0+m,f,'flick',sx-dir*m*.327,0);
   if(at.length){
    const dx=clamp((dir>0?11.2:4.8)-free.x[k0+2],-7.3,7.3);
    const origin=free.x[k0+2];
    for(let b=3;b<=23&&k0+b<arm.n;b++){
      const k=k0+b;
      if(free.pads.some(p=>p[k]&&p[k].j!==f&&p[k].j!==j))break;
      clear(free,k);
      free.dir[k]=at[0].n.airDir;
      free.x[k]=origin+dx*smooth((b-2)/21);
      free.z[k]=Math.max(free.z[k],4.45*Math.sin(Math.PI*(b-2)/22));
    }
   }
 }
}


// A scrub is one continuous wrist action. Re-arming comes from the real
// moving fingers crossing pads. No tick or touch is injected.
function scrubs(rows,stats){
 const out=[];
 const take=(jobs,h,kind,dir)=>{
  const unit=jobs[0].n.id+1;
  for(const [p,j]of jobs.entries())lockShot(j,h,kind,p,0,unit);
  out.push({jobs,h,kind,dir});
  stats[kind]=(stats[kind]??0)+jobs.length;
 };
 // A yellow anchor and expanding red jack on the same flank. The
 // opposite anchor can occur on exactly the final red pulse.
 for(const [i,a]of rows.entries()){
  if(a.rails.length||a.read<163||a.g.length>2)continue;
  const head=a.g.find(j=>!j.duet&&tap(j)&&j.n.isEx&&width(j)<=6);
  if(!head)continue;
  const dir=head.n.l===0?1:head.n.r===15?-1:0;
  if(!dir)continue;
  const part=[head];
  let dt=0;
  for(let m=i+1;m<rows.length;m++){
   const r=rows[m],last=part.at(-1);
   if(!dt)dt=r.before;
   if(r.before<25||r.before>65.9||Math.abs(dt-r.before)>2.5||r.rails.length||r.g.length>2)break;
   const j=r.g.find(u=>!u.duet&&tap(u)&&!u.n.isEx&&(dir>0?u.n.l===0:u.n.r===15));
   if(!j||width(j)<width(last)+.5||width(j)>width(last)+4.5)break;
   if(r.g.length===2&&r.g.some(q=>q!==j&&(!q.n.isEx||dir*(q.x-j.x)<=0)))break;
   part.push(j);
  }
  if(part.length>=4&&part[3].t-a.t<=a.read)take(part,dir===1?'L':'R','rake',dir);
 }
 // Pure EX runs. Accept slow as well as dense pulses when the same
 // usable lane interval remains, and stop at the first non-yellow group.
 const ex=r=>fresh(r)&&!r.air&&r.g.length<=2&&r.g.every(j=>j.n.isEx&&width(j)>=2.9);
 for(let i=0;i<rows.length;i++){
  const r=rows[i];if(!ex(r)||r.read<143)continue;
  const groups={L:[],R:[]};let end=i;
  for(;end<rows.length&&ex(rows[end]);end++){
   const a=rows[end];
   if(end>i&&a.before>160)break;
   const later=a.g.map(j=>j.x<8?'L':'R');
   if(later.length===2&&later[0]===later[1])break;
   const aligned=a.g.every((j,t)=>{
    const prior=groups[later[t]].at(-1);
    if(!prior)return true;
    return j.t-prior.t<=172&&Math.min(prior.n.r,j.n.r)+1-Math.max(prior.n.l,j.n.l)>=2.8&&Math.abs(prior.x-j.x)<=3.25;
   });
   if(!aligned)break;
   for(const [z,j]of a.g.entries())groups[later[z]].push(j);
  }
  if(end<=i)continue;
  for(const h of hands){
   const a=groups[h];if(a.length<4||a[3].t-a[0].t>r.read)continue;
   take(a,h,'exRub',h==='L'?1:-1);
  }
  i=end-1;
 }
 return out;
}
function drawScrub(p,tr,lead){
 const {h,dir,jobs,kind}=p,arm=tr[h],start=frame(jobs[0].t),end=frame(jobs.at(-1).t);
 const isRed=kind==='rake';
 const first=jobs[0],unit=first.n.id+1;
 let idx=0;
 const init=j=>clamp(j.x,j.n.l+1.2,j.n.r+1-1.2);
 for(const j of jobs)label(j,h,'rub',[1,2],0,unit);
 const through=isRed?1:3;
 for(let k=start;k<=Math.min(end+through,arm.n-1);k++){
  if(k>end&&arm.pads.some(v=>v[k]&&v[k].j.t>jobs.at(-1).t+.01))break;
  while(idx+1<jobs.length&&frame(jobs[idx+1].t)<=k)idx++;
  const j=jobs[idx],b=jobs[idx+1],age=k-start;
  const phase=b?clamp((k-frame(j.t))/(frame(b.t)-frame(j.t)),0,1):0;
  // An expanding span can be played with one comfortable glide across
  // the interior. Each new column is crossed near its red pulse.
  let x;
  if(isRed){
    const distance=2.797+idx+phase+(b?0:(k-frame(j.t))*.167);
    x=dir>0?distance:16-distance;
  }else{
    const w=Math.min(1.14,(width(j)-1.1)*.37);
    const cx=mix(init(j),b?init(b):init(j),smooth(phase));
    x=cx-dir*w*Math.cos(Math.PI*(age+1)/8.75);
  }
  motor(arm,k,j,'rub',x,0,{ds:[1,2],xs:[x-arm.s*.236,x+arm.s*.236],wrist:x+arm.s*.68,rock:-.012,vs:[.38,.38]});
 }
 // Withdraw at the boundary. Remaining contacts on this same hand are
 // not extended into the judgement window of the next red head.
 for(let k=end+through+1;k<Math.min(arm.n,end+8);k++){
   if(arm.pads.some(v=>v[k]&&v[k].j.duet?.unit!==unit))break;
   if(arm.pads.some(v=>v[k]))clear(arm,k);
 }
}


const tap=j=>j.n.kind==='tap';
const fresh=(row)=>row&&!row.rails.length&&row.g.length&&row.g.every(j=>!j.duet&&tap(j));
const mainTap=r=>r.g.find(j=>!j.n.isEx)??r.g[0];
const same=(a,b)=>Math.abs(a-b)<.01;
function beat(r){
 if(r.g.length===1)return r.g[0].x;
 const a=r.g[0],b=r.g.at(-1);
 return (a.n.r+1+b.n.l)*.5;
}
function simple(r){
 if(!fresh(r)||r.g.length>3)return false;
 const gap=r.g.at(-1).n.l-r.g[0].n.r-1;
 return gap<=2.85&&r.g.every(j=>width(j)>=1.75);
}
function lockShot(j,h,kind,rank,row,unit){
 assigned(j,h,kind,rank,row,unit);
 j.follow=null;j.sweep=null;j.stroke=null;j.run=null;j.coast=0;j.rail=null;j.step=0;
 j.runIn=j.runOut=j.releaseAt=j.brick=j.slash=0;
 j.role=j.entry.role=kind==='rake'||kind==='exRub'?'TAP_SLIDE':kind==='jack'||kind==='cluster'?'PALM':'TAP';
 j.beat=kind==='jack'||kind==='cluster'?'palm':'join';
}
function pulses(g,stats){
 const out=[];
 const push=(r,h,kind,rank,x,palm,row=+(h==='L'))=>{
  const unit=r.g[0].n.id+1;
  for(const j of r.g)lockShot(j,h,kind,rank,row,unit);
  const item={r,h,kind,rank,x,palm,row,k:frame(r.t)};
  out.push(item);stats[kind]=(stats[kind]??0)+1;
 };
 // A stationary red pulse is the clock. Adjacent yellow decorations can
 // share its open hand. At most one motor stroke per beat.
 for(let i=0;i<g.length;i++){
  const a=g[i];if(!simple(a)||a.air||a.read<163)continue;
  const m=mainTap(a);if(m.n.isEx||width(m)>8)continue;
  const v=r=>simple(r)&&!r.air&&r.g.length<3&&
    r.g.some(j=>!j.n.isEx&&Math.abs(j.x-m.x)<.42)&&
    r.g.every(j=>!j.n.isEx?Math.abs(j.x-m.x)<.42:Math.min(m.n.l-j.n.r-1,j.n.l-m.n.r-1)<1&&Math.abs(m.x-j.x)<6);
  let b=i+1;const gap=g[b]?.t-a.t;
  if(!(gap>=49&&gap<=101&&gap*3<=a.read))continue;
  for(;b<g.length&&Math.abs(g[b].before-gap)<2.7&&v(g[b]);b++);
  if(b-i<4)continue;
  const start=m.x<8?'L':'R';
  for(let t=i;t<b;t++){
   const r=g[t],h=(t-i)%2?other(start):start;
   const y=r.g.find(j=>j.n.isEx),near=m.x>=8?-1:1;
   const x=m.x+(y?Math.sign(y.x-m.x):near)*Math.min(width(m)*.5-.41,1.30);
   push(r,h,'jack',t-i,x,true);
  }
  i=b-1;
 }
 // Constant-tempo alternating trajectories. A pair or compact triple has
 // one centre and one clock. No division at the centre line or an overlap.
 for(let i=0;i+3<g.length;i++){
  const a=g[i];if(!simple(a)||a.air)continue;
  const gap=g[i+1].t-a.t;
  if(!(gap>=46&&gap<=130&&3*gap<=a.read))continue;
  const ok=(q,b=0)=>simple(q)&&!q.air&&(b||Math.abs(q.before-gap)<2.4);
  const pair=r=>r.g.length>1;
  if(!ok(g[i+1])||!ok(g[i+2])||!ok(g[i+3]))continue;
  const anchor=beat(a),reply=beat(g[i+1]);
  const sync=Math.abs(anchor-reply);
  const two=pair(a)!==pair(g[i+1]);
  if(two&&(pair(a)!==pair(g[i+2])||pair(g[i+1])!==pair(g[i+3])))continue;
  const groupType=two?'cluster':'duplex';
  const rowOK=(t)=>{
    const q=g[t],prev=g[t-2];
    if(!ok(q))return false;
    const d=Math.abs(beat(q)-beat(prev));
    const adj=beat(q)-beat(g[t-1]),last=beat(g[t-1])-beat(prev);
    if(two&&pair(prev)!==pair(q))return false;
    if(!two&&pair(prev)!==pair(q)){
      if(q.g.some(j=>!j.n.isEx)||q.g.length>2)return false;
    }
    // Protect a rapid tap sweep or a wide reset into a fresh phrase.
    const crosses=t>=i+3&&(beat(g[t-2])-beat(g[t-3]))*(beat(g[t])-beat(g[t-1]))<=0;
    if(d>Math.max(4.18,gap*.052)||!crosses&&!two&&Math.abs(adj)>1.25&&Math.abs(last)>1.25&&adj*last>0&&d>3.48)return false;
    return true;
  };
  if(!rowOK(i+2)||!rowOK(i+3))continue;
  if(sync<.6&&Math.abs(beat(g[i+2])-beat(g[i+3]))<1&&!two)continue;
  // The phase is selected from geometry, the learned prior and the two
  // most recent strike centres, without looking up an ID or chart level.
  const first=g.slice(i,i+4);
  if(first.every(r=>r.g.every(j=>j.n.isEx)))continue;
  if(gap<67&&!two&&first.some(r=>r.g.some(j=>j.n.kind==='tap'&&j.stroke?.mode==='rub')))continue;
  if(gap>108&&!two&&(i+5>=g.length||5*gap>a.read||!rowOK(i+4)||!rowOK(i+5)))continue;
  let score=(reply-anchor)*.78+(beat(g[i+3])-beat(g[i+2]))*.26;
  for(let z=0;z<4;z++){
   for(const j of first[z].g){
    const prob=j.p?.handProbs?.[1];
    if(z===0&&Number.isFinite(prob))score+=(.5-prob)*1.03/first[z].g.length;
   }
  }
  // An outgoing ribbon can strand its owner on the other side. The
  // assisting hand is free to enter the figure and keep that phase.
  const ending=i?g[i-1].g.concat(g[i-1].rails).find(j=>life(j)&&j.n.endMs<=a.t+.1&&j.n.endMs>a.t-109):null;
  if(ending){
    const [ll,rr]=spanAt(ending.n,ending.n.endMs,a.t);
    const h=ending.h,x=(ll+rr)*.5;
    if(Math.abs(x-anchor)>5.6&&Math.abs(x-reply)+2<Math.abs(x-anchor))score=h==='L'?-5:5;
  }
  const start=score>=0?'L':'R';
  let b=i+2;
  while(b<g.length&&rowOK(b))b++;
  if(b-i<4)continue;
  let phase=0;
  for(let t=i;t<b;t++){
   const r=g[t],h=(t-i)%2?other(start):start;
   const x=beat(r);
   if(t>i){
    const order=(h==='L'?-1:1)*(x-beat(g[t-1]));
    if(order<-1.6)stats.inverted++;
    if(Math.abs(order)>1.6&&phase&&Math.sign(order)!==phase)stats.weaveTurns++;
    if(Math.abs(order)>1.6)phase=Math.sign(order);
   }
   push(r,h,groupType,t-i,x,pair(r));
  }
  i=b-1;
 }
 // Reachable single-arm eighth notes interleaved with a separate edge
 // pulse. Keep the same coupled contact throughout the repeated run.
 for(let i=0;i<g.length;i++){
  const a=g[i];if(!simple(a)||a.air||a.g.length>1||width(a.g[0])<7||a.read<190)continue;
  const m=a.g[0],h=m.n.l>=3?'R':m.n.r<13?'L':null;if(!h)continue;
  const v=g[i+1],b=g[i+2];
  if(!simple(v)||!simple(b)||v.air||b.air||b.t-a.t>143||b.t-a.t<95||b.t-a.t>a.read||
    v.g.length!==1||b.g.length!==1||!inside(m,b.g[0])||inside(m,v.g[0])||width(b.g[0])>6)continue;
  if(v.g[0].n.l<m.n.r+1&&v.g[0].n.r+1>m.n.l)continue;
  const x=b.g[0].x;
  push(a,h,'eighth',0,x,false);
  push(v,other(h),'eighth',0,v.g[0].x,false);
  push(b,h,'eighth',1,x,false);
  i+=2;
 }
 return out.sort((a,b)=>a.k-b.k);
}
function inside(a,b){return b.n.l>=a.n.l&&b.n.r<=a.n.r}
function palmShape(r,h,x,row,wide){
 const z=sign(h),s=r.g.length>1;
 const gap=r.g.at(-1).n.l-r.g[0].n.r-1;
 const d=Math.max(wide?1.25:1.05,s?gap*.5+.29:0);
 const ds=[1,2,3,4],xs=ds.map((_,p)=>x+z*d*(2*p/3-1));
 const jobs=xs.map(v=>r.g.find(j=>v>=j.n.l&&v<=j.n.r+1)??mainTap(r));
 return {ds,xs,wrist:x,jobs,rock:row?.195:-.184,vs:ds.map((_,i)=>row?.70:i===3?.438:.32)};
}
function drawBeats(group,tracks,lead){
 const last={L:null,R:null};
 for(const a of group){
  const {r,h,x,k,palm,row,kind}=a,z=sign(h),arm=tracks[h],j=mainTap(r),mode=palm?'palm':'join';
  let shape=palm?palmShape(r,h,x,row,kind==='jack'):
   {ds:[1,2],xs:[x-z*.256,x+z*.256],wrist:x+z*.6,rock:row?.16:-.138,vs:row?[.676,.676]:[.328,.328]};
  const p=last[h],wx=clamp(shape.wrist,.44,15.56);
  a.stop=Math.min(k+2,arm.n-1);a.wx=wx;a.rock=shape.rock;
  const rooted=p&&p.kind===kind&&a.k-p.k<=Math.min(lead+4,31)&&!r.rails.length&&p.r.index>=r.index-3&&a.rank>p.rank;
  for(const item of r.g)label(item,h,mode,shape.ds,row);
  // Release the whole unit, move the forearm during the empty beat and
  // return with the same motor. The unused hand never snaps back to rest.
  if(rooted){
   for(let b=p.stop+1;b<k;b++){
    const u=(b-p.stop)/(k-p.stop);
    clear(arm,b);arm.x[b]=mix(p.wx,wx,smooth(u));
    arm.rock[b]=mix(p.rock,shape.rock,smooth(u));
    arm.z[b]=(.24+.245*+(kind==='jack'||kind==='cluster'))*Math.sin(Math.PI*u);
   }
  }else{
   const n=Math.min(k,lead,22);
   let start=k-n;for(let b=k-1;b>=k-n;b--)if(arm.ground[b]){start=b+1;break}
   for(let b=k-1;b>=start;b--){
    if(arm.ground[b])break;
    const u=smooth(1-(k-b)/(k-start+1));
    arm.x[b]=mix(arm.x[b],wx,u);
    arm.rock??=new Float32Array(arm.n);arm.rock[b]=mix(arm.rock[b],shape.rock,u);
   }
  }
  for(let b=k;b<=a.stop;b++)motor(arm,b,j,mode,x,row,shape);
  last[h]=a;
 }
}


// Ascending and descending rails of short red notes and FLICKs. Clear a
// stroke once, glide through the far edge, and let the other arm prepare
// the independent chord or the next rail.
function rushing(rows,stats){
 const moves=[];let prev;
 for(let i=0;i<rows.length;i++){
  const a=rows[i],candidate=r=>r&&!r.rails.length&&r.g.length===1&&!r.g[0].duet&&
   (tap(r.g[0])||r.g[0].n.kind==='flick');
  if(!candidate(a)||a.read<90||!candidate(rows[i+1])||a.after>67.1)continue;
  const j=a.g[0],dir=Math.sign(rows[i+1].g[0].x-j.x);
  if(!dir||Math.abs(rows[i+1].g[0].x-j.x)>4.2)continue;
  const chain=[j];
  for(let z=i+1;z<rows.length;z++){
   const r=rows[z];if(!candidate(r)||r.before<7||r.before>67.2||r.before>a.after*1.57)break;
   const v=r.g[0],p=chain.at(-1),dx=(v.x-p.x)*dir;
   if(dx<.7||dx>4.72||Math.max(v.n.l-p.n.r,p.n.l-v.n.r)>2.02)break;
   if(v.n.isEx&&width(v)>width(p)+3)break;
   if(r.t>j.t+a.read)break;
   chain.push(v);
  }
  if(chain.length<3||chain[2].t-j.t>a.read)continue;
  if(a.air&&a.g[0].n.kind!=='tap'||a.rails.length)continue;
  const end=chain.at(-1),reach=(end.x-j.x)*dir;
  const flick=chain.some(u=>u.n.kind==='flick');
  if(!flick&&chain.length>=3&&chain.length<=4&&j.stroke?.mode==='red'&&width(j)<2.5)continue;
  if(reach<5.6||!flick&&reach<7.7&&chain.length<5||
    chain.some(j=>j.stroke?.mode==='rub'||j.duet))continue;
  const past=prev&&prev.end.t+219>=j.t?prev:null;
  let h=j.x<8?'L':'R';
  if(past&&Math.abs(past.end.x-j.x)>6.2&&j.t-past.end.t<205)h=other(past.h);
  else if(past&&Math.abs(past.end.x-j.x)<3.3&&past.release)h=past.h;
  else if(j.stroke?.mode==='red'||j.flow==='outward')h=j.h;
  const next=rows[i+chain.length];
  // Do not cut a physically easy reversal or a simultaneous ribbon.
  if(next&&next.t<=j.t+a.read&&next.t-end.t<61&&next.g.length===1&&Math.abs(next.g[0].x-end.x)<=4.5&&
     (next.g[0].x-end.x)*dir<0&&next.g[0].stroke?.id&&next.g[0].stroke?.id===end.stroke?.id)continue;
  const reset=next&&next.t<=j.t+a.read&&simple(next)&&!next.air&&next.t-end.t>=43&&next.t-end.t<111&&Math.abs(beat(next)-end.x)>6;
  const unit=j.n.id+1;
  for(const [p,u]of chain.entries()){
   lockShot(u,h,'rush',p,+(h==='L'),unit);
   u.entry.role=u.role=u.n.kind==='flick'?'FLICK':'TAP_SLIDE';
   u.beat=false;
  }
  const v={h,j,end,chain,dir,unit,flick};
  if(reset){
   v.release=next;
   const f=other(h);
   for(const u of next.g)lockShot(u,f,'receive',0,+(f==='L'),next.g[0].n.id+1);
  }
  stats.rush=(stats.rush??0)+1;
  moves.push(v);prev=v;i+=chain.length-1;
 }
 return moves;
}
function driveRush(s,tr,lead){
 const {h,j,end,chain,dir,unit,flick}=s,arm=tr[h],z=arm.s,start=frame(j.t),stop=frame(end.t);
 const deck=+(h==='L'),mode=flick?'flick':'red',y=deck?.647:.347;
 const sens=clamp((end.x-j.x)*dir/(stop-start),.08,.583);
 const reach=(end.x-j.x)*dir;
 const d1=Math.min(1.08,width(j)*.32,Math.max(0,(reach-sens*(stop-start))*.34));
 const first=j.x+dir*d1,ds=[2,3];
 let firstMove=start;
 while(firstMove>0&&start-firstMove<Math.min(lead,22)&&!arm.ground[firstMove-1])firstMove--;
 const approach=firstMove<start?arm.x[firstMove]:first;
 for(let k=firstMove;k<start;k++){
  arm.x[k]=mix(approach,first-dir*.45,smooth((k-firstMove)/(start-firstMove)));
  arm.rock??=new Float32Array(arm.n);arm.rock[k]=mix(arm.rock[k],deck?.137:-.12,smooth((k-firstMove)/(start-firstMove)));
 }
 let idx=0;
 for(const q of chain)label(q,h,q.n.kind==='flick'?'flick':'red',ds,deck,unit);
 const tail=Math.min(6,Math.max(2,Math.ceil((reach-d1-sens*(stop-start)+.4)/sens)));
 for(let k=start;k<=Math.min(stop+tail,arm.n-1);k++){
   while(idx+1<chain.length&&k>=frame(chain[idx+1].t))idx++;
   const q=chain[idx];
   if(k>stop&&arm.pads.some(a=>a[k]&&a[k].j.t>end.t+.1))break;
   const x=clamp(first+dir*Math.min(reach-d1+Math.min(width(end)*.36,.95),sens*(k-start)),.43,15.57);
   motor(arm,k,q,q.n.kind==='flick'?'flick':'red',x,deck,
    {ds,xs:[x-z*.229,x+z*.229],wrist:x,vs:[y,y],rock:deck?.137:-.12});
 }
 if(s.release){
  const r=s.release,b=other(h);
  drawBeats([{r,h:b,kind:'receive',rank:0,row:+(b==='L'),x:beat(r),palm:r.g.length>1,k:frame(r.t)}],tr,lead);
 }
}


// Resolve residual FLICK and sustained glissando contacts as coupled
// fingers even when the earlier grip pass had a one-finger fallback.
const root=[-1.52,-1.02,-.34,.34,1.02];
const reach=[1.22,.88,.88,.88,.88];
function coupleFlicks(tracks,jobs,lead,stats){
 const seen=new Set();
 for(const h of hands){
  const tr=tracks[h],z=tr.s,arr=tr.pads;
  tr.rock??=new Float32Array(tr.n);
  for(let k=0;k<tr.n;k++){
   let tag=false;
   for(let p=0;p<5&&!tag;p++)tag=arr[p][k]?.j.n.kind==='flick';
   if(!tag)continue;
   let chosen=[],other=[],ids=[],x=0;
   for(let p=0;p<5;p++){
    const a=arr[p][k];if(!a)continue;
    if(a.j.n.kind!=='flick'){other.push(p);continue}
    if(!ids.includes(a.j))ids.push(a.j);
    x+=a.x;chosen.push(p);
   }
   if(ids.every(j=>j.duet?.kind==='return'||j.duet?.kind==='rush'))continue;
   const base=ids[0],a=arr[chosen[0]][k],f=tr.forms[k];
   const current=tr.x[k],split=ids.length>1&&Math.max(...ids.map(j=>j.x))-Math.min(...ids.map(j=>j.x))>1.42;
   x=clamp(x/chosen.length,.46,15.54);
   // Keep a physically moving coupled blade. Lock it throughout its
   // series, including the touch at each new key.
   const key=base.stroke??base,prior=key.f18;
   let ds,tipXs,wx;
   let unit=prior?.unit??a.unit??base.n.id+1;
   const deck=prior?.deck??+(a.v>.5),row=deck?.632:.38;
   if(split){
     const cells=ids.slice().sort((a,b)=>a.x-b.x);
     const l=Math.min(...chosen.map(d=>arr[d][k].x)),r=Math.max(...chosen.map(d=>arr[d][k].x));
     const span=clamp((r-l)*.5,1.02,1.74);ds=[1,2,3,4];
     tipXs=ds.map((d,i)=>x+z*span*(i*2/3-1));wx=x;
   }else{
    let low=Infinity;
    for(const p of [1,2,3]){
     const tail=p+1;
     const rest=(root[p]+root[tail])*.5;
     const wx0=clamp(x-z*rest,.42,15.58);
     let loss=(other.includes(p)?35:0)+(other.includes(tail)?35:0)+
       Math.abs(current-wx0)+(p===3?.18:0)+
       (prior&&prior.ds[0]!==p?12:0)-(chosen.includes(p)?1:0)-(chosen.includes(tail)?1:0);
     if(loss<low){low=loss;ds=[p,tail];wx=wx0}
    }
    tipXs=[x-z*.245,x+z*.245];
   }
   // Reserve the other sustain when it can reach from this wrist.
   let l=.42,r=15.58;
   for(const i of other){
    const u=arr[i][k].x-z*root[i];
    l=Math.max(l,u-reach[i]);r=Math.min(r,u+reach[i]);
   }
   if(l<=r)wx=clamp(wx,l,r);
   if(other.length&&l>r)wx=mix(current,wx,.39);
   if(!prior){
    const n=Math.min(k,lead,8);
    for(let q=k-1;q>=k-n;q--){
     if(tr.ground[q])break;
     tr.x[q]=mix(tr.x[q],wx,smooth(1-(k-q)/(n+1)));
    }
   }
   for(const p of chosen)arr[p][k]=undefined;
   for(const [idx,i]of ds.entries()){
     const m=tipXs[idx],j=ids.reduce((a,b)=>Math.abs(a.x-m)<=Math.abs(b.x-m)?a:b);
     arr[i][k]={j,x:m,v:i===4&&!deck?.455:row,row:deck,control:split?'palm':'flick',unit};
   }
   if(!other.length)tr.rock[k]=deck?.093:-.04;
   tr.x[k]=wx;tr.ground[k]=1;
   tr.forms[k]={mode:split?'palm':'flick',unit,ds,dots:tipXs,rigid:true,deck:row};
   for(const j of ids){
    if(!seen.has(j)){
     label(j,h,split?'palm':'flick',ds,deck,unit);seen.add(j);
    }
    j.precision=false;
   }
   key.f18={ds,unit,deck};
   stats.flickFrames=(stats.flickFrames??0)+1;
  }
 }
 stats.flicks=seen.size;
}


// A long series of broad flicks drawn across a pair of sustained ribbons
// is played by the moving ribbon grips. There is no additional strike.
function broadSheets(rows,airs,stats){
 const out=[];
 for(let i=0;i<rows.length;i++){
   const a=rows[i],start=a.g.filter(j=>j.n.kind==='slide'&&width(j)>=6);
   if(start.length!==2||a.rails.length||a.read<170||a.g.some(j=>j.duet||j.n.kind!=='slide'&&!j.n.isEx))continue;
   const [l,r]=start,end=Math.min(l.n.endMs,r.n.endMs);
   if(end-a.t<180)continue;
   const bands=[],sides=[];
   for(let m=i+1;m<rows.length;m++){
    const u=rows[m];if(u.t>end+.01)break;
    if(u.g.some(j=>j.duet||width(j)<10||!(j.n.kind==='flick'||tap(j)&&j.n.isEx)))break;
    if(u.g.length!==1)break;
    const j=u.g[0];bands.push(j);
    if(j.n.kind==='flick')sides.push(j);
   }
   if(sides.length<3||sides[2].t-sides[0].t>261)continue;
   const startAt=Math.max(a.t,sides[2].t-Math.min(540,a.read)+8);
   const close=bands.at(-1).t;
   if(end-close>180||width(sides[0])<12)continue;
   const finish=Math.min(end,close+60);
   const at=airs.filter(q=>Math.abs(q.t-end)<1&&q.n.airDir?.startsWith('up'));
   const lead=spanAt(l.n,startAt+Math.min(181,a.read),startAt+a.read);
   const leadR=spanAt(r.n,startAt+Math.min(181,a.read),startAt+a.read);
   const support=lead[0]+lead[1]<=leadR[0]+leadR[1]?[l,r]:[r,l];
   const pair=support.map(q=>1+q.n.id);
   for(const [z,j]of bands.entries()){
     const h=z%2?'L':'R',id=+(h==='R');
     assigned(j,h,'sheets',z,id,pair[id]);
     j.precision=false;
   }
   if(startAt===a.t)for(const [idx,u]of support.entries())assigned(u,hands[idx],'sheetsBase',0,idx,pair[idx]);
   for(const q of at)q.h=q.entry.hand=q.fixed=q.x<8?'L':'R';
   out.push({a,startAt,finish,bands,support,pair,at});
   stats.sheetFlicks=(stats.sheetFlicks??0)+sides.length;
 }
 return out;
}
function driveSheets(v,tr,lead){
 const {a,startAt,finish,bands,support,pair,at}=v;
 const start=frame(startAt),end=frame(finish),ds=[1,2];
 const ctrl='rub';
 for(const j of bands)label(j,j.h,ctrl,ds,+(j.h==='R'));
 for(const [i,j] of support.entries())if(startAt===a.t)label(j,hands[i],ctrl,ds,i,pair[i]);
 for(const h of hands){
   const arm=tr[h],s=arm.s,d=+(h==='R'),base=support[d],unit=pair[d];
   let ptr=-1;
   for(let k=start;k<=end;k++){
    const t=time(k),cut=t+a.read;
    const bands0=spanAt(support[0].n,t,cut),bands1=spanAt(support[1].n,t,cut);
    const low=bands0[0]+bands0[1]<=bands1[0]+bands1[1];
    const [left,right]=(low!==!!d)?bands0:bands1;
    const width=right-left;
    const spread=clamp((width-.95)/2,.22,1.14);
    const cx=clamp(8+s*5.32,left+spread+.37,right-spread-.37);
    const age=k-start;
    const x=clamp(cx+spread*Math.sin(age*Math.PI/8.6+d*Math.PI*.5),left+.30,right-.30);
    while(ptr+1<bands.length&&frame(bands[ptr+1].t)<=k)ptr++;
    const now=ptr>=0&&bands[ptr].h===h?bands[ptr]:base;
    motor(arm,k,now,ctrl,x,d,{ds,xs:[x-s*.248,x+s*.248],wrist:x+s*.57,rock:d?.082:-.036,vs:d?[.637,.637]:[.38,.38]});
    for(const i of ds)arm.pads[i][k].unit=unit;
    if(k===start)for(let p=1;p<Math.min(lead,14)&&p<=k;p++){
     if(arm.ground[k-p])break;
     arm.x[k-p]=mix(arm.x[k-p],arm.x[k],smooth(1-p/14));
    }
   }
   if(at.length&&end+21<arm.n)for(let b=1;b<=21;b++){
    const k=end+b;if(arm.ground[k]&&arm.pads.some(p=>p[k]&&p[k].j.t>finish+.1))break;
    clear(arm,k);
    arm.dir[k]=s<0?'upleft':'upright';
    arm.x[k]=clamp(arm.x[end]+s*1.8*smooth(b/16),.62,15.38);
    arm.z[k]=Math.max(arm.z[k],4.55*Math.sin(Math.PI*b/22));
   }
 }
}
// A pair of outgoing sheets may collapse at the opposite end of the
// next rush. Bring down the free airborne hand before the last support
// tick and let the striking arm travel towards the new head in the air.
function prepareRush(s,tr,lead,all,stats){
 const {j,h}=s,arm=tr[h],base=tr[other(h)],k=frame(j.t);
 if(k<30||lead<22||j.read<165||!s.flick||width(j)>5)return;
 const bars=all.filter(v=>v.n.kind==='slide'&&v.t<j.t-160&&Math.abs(v.n.endMs-j.t)<2);
 if(!bars.length||bars.length>2)return;
 if(!bars.some(b=>Math.abs(b.n.ms-j.t)>500))return;
 const x=j.x;
 if(bars.some(b=>{
  const [l,r]=spanAt(b.n,j.t,j.t+1);return Math.abs((l+r)*.5-x)<5}))return;
 if(all.some(q=>q!==j&&(q.t<j.t&&q.t>j.t-163||q.t<j.t&&life(q)&&!bars.includes(q)&&q.n.endMs>j.t-141)))return;
 stats.sweepPreparation=(stats.sweepPreparation??0)+1;
 const start=k-18,from=arm.x[start],target=clamp(j.x-.14*s.dir,.6,15.4);
 for(let b=start;b<k;b++){
   const u=b-start,t=time(b);
   const spans=bars.map(o=>({j:o,p:spanAt(o.n,t,t+j.read)})).sort((a,b)=>a.p[0]-b.p[0]);
   const lo=spans[0],hi=spans.at(-1),join=(lo.p[1]+hi.p[0])*.5;
   let left=clamp(join-.44,lo.p[0]+.32,lo.p[1]-.32),right=clamp(join+.44,hi.p[0]+.32,hi.p[1]-.32);
   if(left>right)[left,right]=[right,left];
   const cx=(left+right)*.5;
   const shape={ds:[1,2],xs:base.s>0?[left,right]:[right,left],jobs:base.s>0?[lo.j,hi.j]:[hi.j,lo.j],wrist:cx+base.s*.65,vs:[.42,.42]};
   motor(base,b,lo.j,'glide',cx,0,shape);
   clear(arm,b);
   arm.x[b]=mix(from,target,smooth(u/15));
   arm.z[b]=Math.max(0,4.05*Math.sin(Math.PI*u/18));arm.dir[b]=arm.s<0?'upleft':'upright';
 }
}


function twinFlicks(a,rows,stats){
 const byId=new Map(a.jobs.map(j=>[j.n.id,j])),hits=[];
 for(const run of splitFlicks(a.rows.flatMap(r=>r.g.concat(r.a)))){
   const list=run.map(n=>byId.get(n.id));
   if(list[0].read<run[3].ms-run[0].ms||list.some(j=>!j||j.duet))continue;
   const group={};
   for(const h of hands){
    const z=list.filter(j=>sideOf(j.n)===h),unit=z[0].n.id+1;
    for(const [idx,j]of z.entries()){
      lockShot(j,h,'twin',idx,+(h==='R'),unit);
      j.role=j.entry.role='FLICK';j.precision=false;
    }
    group[h]=z;
   }
   hits.push(group);stats.twinFlicks=(stats.twinFlicks??0)+list.length;
 }
 return hits;
}
function driveTwin(pair,tr,lead){
 for(const h of hands){
  const jobs=pair[h],a=tr[h],j=jobs[0],unit=j.duet.unit;
  const start=frame(j.t),end=frame(jobs.at(-1).t),ds=[1,2],row=+(h==='R'),s=a.s;
  const half=clamp((jobs[1].t-j.t)*.12,9.6,15.2);
  let pos=0;
  for(const q of jobs)label(q,h,'rub',ds,row,unit);
  for(let k=start;k<=Math.min(a.n-1,end+4);k++){
    if(k>end&&a.pads.some(p=>p[k]?.j.t>jobs.at(-1).t+.1))break;
    while(pos+1<jobs.length&&frame(jobs[pos+1].t)<=k)pos++;
    const q=jobs[pos],nx=jobs[pos+1];
    const mid=nx?mix(q.x,nx.x,smooth((k-frame(q.t))/(frame(nx.t)-frame(q.t)))):q.x;
    const radius=Math.min(1.32,(width(q)-1.07)*.40);
    const x=clamp(mid+s*radius*Math.sin((k-start)*Math.PI/half-.72),q.n.l+.36,q.n.r+.64);
    motor(a,k,q,'rub',x,row,{ds,xs:[x-s*.248,x+s*.248],wrist:x+s*.57,rock:row?.073:-.052,vs:row?[.637,.637]:[.37,.37]});
    if(k===start){
      const n=Math.min(k,lead,14),target=a.x[k]-s*.38;
      for(let u=1;u<=n&&!a.ground[k-u];u++)a.x[k-u]=mix(a.x[k-u],target,smooth(1-u/(n+1)));
    }
  }
 }
}


// Repeated wide brick rows need two hands. Keep adjacent pairs together
// and move each whole contact with its arm. Never reassign a held strip.
function bothAvailable(g,stats){
 const out=[];
 for(let i=0;i<g.length;i++){
   const a=g[i];if(!fresh(a)||a.air||a.g.length<2||a.g.length>4||a.read<145)continue;
   const x=a.g[0].n.l,y=a.g.at(-1).n.r+1;
   if(y-x<8.5||a.g.some(q=>width(q)<1.95))continue;
   if(a.g.length===2&&a.g[1].n.l-a.g[0].n.r-1<2.5)continue;
   const v=r=>r&&r.g.length>=2&&r.g.length<=4&&r.g.every(j=>tap(j))&&!r.air&&!r.rails.length;
   if(!((a.before<=183&&v(g[i-1]))||(a.after<=Math.min(183,a.read)&&v(g[i+1]))))continue;
   let cost=1e3,L,R;
   for(let m=1;m<a.g.length;m++){
    const b=a.g.slice(0,m),c=a.g.slice(m);
    if([b,c].some(p=>p.length>3||p.at(-1).n.l-p[0].n.r-1>2.8))continue;
    const u=beat({g:b}),w=beat({g:c});
    if(w-u<2.7)continue;
    const s=Math.abs((u+w)*.5-8)+.12*(Math.abs(u-4)+Math.abs(w-12))+.048*(c.length-b.length)**2;
    if(s<cost){cost=s;L=b;R=c}
   }
   if(!L)continue;
   for(const [id,p] of [L,R].entries()){
     const h=hands[id],unit=p[0].n.id+1,r={...a,g:p};
     for(const j of p)lockShot(j,h,'balanced',i,id,unit);
     out.push({r,h,kind:'balanced',rank:i,x:beat(r),palm:p.length>1,row:id,k:frame(r.t)});
   }
   stats.balanced=(stats.balanced??0)+1;
 }
 return out;
}
