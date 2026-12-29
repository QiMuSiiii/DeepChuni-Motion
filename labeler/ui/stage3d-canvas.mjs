import {createStage3DGeometry,hiSpeedToApproachMs,stageScene,P_MIN,P_MAX} from '../core/perspective-3d.mjs';
import {verified} from '../core/schema.mjs';
import {clamp} from '../core/interp.mjs';
import {spanAt} from '../../runtime/v2/group-planner.mjs';
import {onDeck} from '../../air-physics/air-sensor-refined.mjs';
import {surface,line,dot,colors,handInk,badge} from './chart-canvas.mjs';

const palette={tap:'#fa4246',ex:'#ffc129',flick:'#2cd8fe',hold:'#ffac31',slide:'#359aff',
  air:'#56ec81',airhold:'#ab86ff',airslide:'#bb7fff',crush:'#fb59c4',mine:'#e6334c'};
const font=size=>'bold '+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
function gradient(c,x,y,u,v,...stops){
  const g=c.createLinearGradient(x,y,u,v);
  stops.forEach((color,i)=>g.addColorStop(i/(stops.length-1),color));
  return g;
}
function polygon(c,points,ink,edge,width=1){
  c.beginPath();
  for(const [x,y] of points)c.lineTo(x,y);
  c.closePath();c.fillStyle=ink;c.fill();
  if(edge){c.strokeStyle=edge;c.lineWidth=width;c.stroke()}
}
function rect(c,x,y,w,h,r,color){
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=color;c.fill();
}
function highway(c,scene,pc){
  const {g,nowMs,approachMs}=scene,{centerX:X,width:w,topY,judgeY,screenBottomY:h,project}=g;
  c.fillStyle=gradient(c,0,0,0,h,'#101547','#121d50','#050b1c');c.fillRect(0,0,w,h);
  for(const sign of [-1,1]){
    for(let j=0;j<10;j++){
      const x=X+sign*w*(.15+j*.055);
      polygon(c,[[X,0],[x,0],[X+(x-X)*2,h]],j%2?'#3552f012':'#06081935');
    }
    const lane=8+sign*8;
    for(let j=0;j<8;j++){
      const q=project(lane,.04+j*.095),u=g.laneW*q.scale;
      const x=q.x+sign*(u*(1+j%3*.65)),y=q.y-u*(.55+(j*7%5)*.45),r=u*.55;
      const color=['#08c0ff','#6e5af8',sign<0?'#60efd9':'#ee42c5'][j%3];
      c.fillStyle=gradient(c,x-r,0,x+r,0,'#06091c','#151e41','#050717');
      c.fillRect(x-r,y,2*r,h-y);
      line(c,x-r,y,x-r,h,color+'85');line(c,x+r,y,x+r,h,color+'60');
      c.shadowBlur=9;c.shadowColor=color;
      polygon(c,[[x-r,y],[x-r*.62,y-r*.22],[x+r*.62,y-r*.22],[x+r,y],[x+r*.62,y+r*.22],[x-r*.62,y+r*.22]],'#070e26',color,1.3);
      c.shadowBlur=0;
    }
  }
  const pt=(lane,p)=>{const q=project(lane,p);return [q.x,q.y]};
  for(let i=0;i<16;i++){
    polygon(c,[pt(i,1),pt(i+1,1),pt(i+1,P_MIN),pt(i,P_MIN)],i%8<4?'#0a1220':'#0d1728');
  }
  for(let i=0;i<=16;i++)line(c,...pt(i,1),...pt(i,P_MIN),i%4?'#172435':'#275070',i%4?.65:1.25);
  for(const lane of [0,16]){
    const edge=lane?16.42:-.42;
    polygon(c,[pt(lane,1),pt(edge,1),pt(edge,P_MIN),pt(lane,P_MIN)],'#103649');
    c.shadowColor='#1cdcea';c.shadowBlur=6;
    for(let i=-2;i<33;i++){
      const p=i/32;
      polygon(c,[pt(lane,p),pt(edge,p),pt(edge,p+.013),pt(lane,p+.013)],i%4?'#23adb8':'#76fff9');
    }
    line(c,...pt(lane,1),...pt(lane,P_MIN),'#62f4ed',1.3);c.shadowBlur=0;
  }
  c.font=font(10);c.textAlign='left';
  for(const [index,m] of pc.measures.entries()){
    if(m.endMs<nowMs+P_MIN*approachMs||m.startMs>nowMs+P_MAX*approachMs)continue;
    for(let k=0;k<m.num;k++){
      const p=((k?pc.tickToMs(m.startTick+m.lengthTicks*k/m.num):m.startMs)-nowMs)/approachMs;
      if(p<P_MIN||p>P_MAX)continue;
      const r=project(16,p);
      line(c,X-r.halfW,r.y,r.x,r.y,k?'#29405a':'#4a7298',k?.8:1.3);
      if(!k){c.fillStyle='#a8c5eb';c.fillText('M'+(index+1),r.x+12+r.scale*15,r.y)}
    }
  }
  line(c,...pt(0,1),...pt(16,1),'#5483aa');
  c.fillStyle=gradient(c,0,0,0,topY+12,'#070d24','#070d2400');c.fillRect(0,0,w,topY+12);
  c.shadowBlur=15;c.shadowColor='#ffc222';
  line(c,...pt(0,0),...pt(16,0),'#e69b19',7);line(c,...pt(0,0),...pt(16,0),'#fff8c5',3);
  c.shadowBlur=0;c.fillStyle='#ffdf7c';c.textAlign='right';c.fillText('NOW',X-g.botHalfW-24,judgeY);
}
function connector(c,x,y,end){
  c.setLineDash([3,3]);line(c,x,y,x,end,'#8ef8d588',1.3);c.setLineDash([]);
  dot(c,x,end,2,'#80fad6');
}
function ribbon(c,q,selected){
  const {points,n,p,z}=q,ink=palette[p.kind]??palette.slide;
  polygon(c,[...points.map(a=>[a.xL,a.y]),...points.map(a=>[a.xR,a.y]).reverse()],
    ink+(selected?'88':'51'),selected?'#ffffff':ink,selected?2.4:1);
  for(let j=1;j<points.length;j++){
    const a=points[j-1],b=points[j],hand=n.slideRelays.find(r=>a.ms<r.endMs)?.hand??n.hand;
    const color=handInk(c,hand,a.xL,a.xR);
    for(const x of ['xL','xR']){
      const shift=x==='xL'?1.7:-1.7;
      line(c,a[x]+shift,a.y,b[x]+shift,b.y,color,2);
    }
    if(z&&j%5===0)connector(c,(b.xL+b.xR)/2,b.y,b.groundY);
  }
}
function head(c,q,selected){
  const {p,n,xL:x,xR:r,top:y,bottom,scale,z}=q,w=r-x,h=bottom-y,mid=(x+r)/2;
  if(!n){
    c.save();c.beginPath();c.rect(x,y,w,h);c.clip();c.fillStyle='#55172a';c.fillRect(x,y,w,h);
    for(let a=x-h;a<r;a+=6)line(c,a,bottom,a+h,y,'#ff5166',2);
    c.restore();return;
  }
  if(z)connector(c,mid,q.y,q.groundY);
  const ok=verified(n),ink=handInk(c,n.hand,x,r),color=n.ambiguous?'#73839a':palette[p.isEx&&p.kind==='tap'?'ex':p.kind]??palette.tap;
  const radius=Math.min(h*.34,w/3);
  if(selected){c.shadowColor='#aeffff';c.shadowBlur=12;rect(c,x-2,y-2,w+4,h+4,radius+2,'#fff');c.shadowBlur=0}
  rect(c,x,y,w,h,radius,'#0d1727');
  c.globalAlpha=ok?.95:.58;
  rect(c,x,y,w,h,radius,gradient(c,0,y,0,bottom,'#fff7e9',color,color,'#1a2137'));
  c.globalAlpha=1;
  c.strokeStyle=ink;c.lineWidth=1.4;if(!ok)c.setLineDash([4,2]);c.stroke();c.setLineDash([]);
  line(c,x+1,bottom-1,r-1,bottom-1,ink,clamp(3.2*scale,1.8,4));
  line(c,x+w*.12,y+h*.25,r-w*.12,y+h*.25,'#ffffffad',1);
  const dir=n.airAction?.dir??p.airDir??'up';
  if(z){
    const down=dir.startsWith('down'),dx=dir.endsWith('left')?-1:dir.endsWith('right')?1:0;
    const a=Math.min(w*.44,22*scale),b=down?bottom:y,d=down?1:-1;
    polygon(c,[[mid-a,b],[mid+dx*a*.55,b+d*h*.65],[mid+a,b],[mid+dx*a*.55,b+d*h*.2]],color,'#caffde');
  }
  if(w>=24&&scale>=.34){
    const arrow=z?({up:'↑',down:'↓',upleft:'↖',upright:'↗',downleft:'↙',downright:'↘'}[dir]??'↑'):p.kind==='flick'?'↔':'';
    const text=arrow+badge(n),size=clamp(13*scale,9,13),bw=Math.min(w-3,text.length*size+6);
    c.font=font(size);c.textAlign='center';
    rect(c,mid-bw/2,q.y-size*.54-1,bw,size*1.08,4,'#071125e8');
    c.fillStyle='#fff';c.fillText(text,mid,q.y-.5,bw-2);
  }
  if(ok||n.ambiguous){
    const tint=ok?'#56ffac':'#dae5fa';
    if(scale<.45||w<22)dot(c,r-2,y+1,2.4,tint);
    else{
      dot(c,r-5,y+3,6,'#071728');c.fillStyle=tint;c.font=font(10);c.textAlign='center';
      c.fillText(ok?'✓':'?',r-5,y+3);
    }
  }
}
function cut(c,q,selected){
  line(c,q.xL,q.y,q.xR,q.y,'#ffdf7c',2.5);dot(c,q.xL,q.y,4,'#ffdf7c');
  if(!selected&&q.scale<.55)return;
  c.font=font(10);c.textAlign='center';
  const w=q.text.length*7+6,x=q.xL-w-6;
  rect(c,x,q.y-7,w,14,4,'#ffdf7c');c.fillStyle='#152135';c.fillText(q.text,x+w/2,q.y,w-3);
}

function drawHand(c,g,a,side){
  const project=q=>g.projectDeck(q.x,q.deckV,q.z),p=project(a.palm),w=project(a.wrist),e=project(a.elbow);
  const u=p.laneW,unit=Math.min(u,g.sliderRowH*1.02),ink=colors[side],outline='#744d45';
  const skin=gradient(c,p.x-u*1.55,0,p.x+u*1.55,0,'#ad7564','#e7b89a','#cb937a');
  c.save();c.lineCap='round';c.lineJoin='round';c.textAlign='center';
  const lift=Math.max(0,a.palmHeightCm-3);
  c.fillStyle='rgba(0,0,0,'+(.5/(1+lift*.08))+')';
  c.beginPath();c.ellipse(p.groundX,p.groundY,u*(1.7+lift*.03),g.sliderRowH*.93,0,0,Math.PI*2);c.fill();
  polygon(c,[[w.x-u*.78,w.y-2],[e.x-u,e.y],[e.x+u,e.y],[w.x+u*.78,w.y-2]],skin,outline,1.5);
  line(c,w.x,w.y,e.x,e.y,'#ffdbbd42',unit*.34);
  line(c,w.x-u*.77,w.y+1,w.x+u*.77,w.y+1,ink,2);
  const y=p.y-g.sliderRowH*.36;
  c.beginPath();c.moveTo(w.x-u*.78,w.y);
  c.bezierCurveTo(p.x-u*1.35,w.y-unit*.26,p.x-u*1.68,p.y,p.x-u*1.17,y);
  c.quadraticCurveTo(p.x,y-unit*.38,p.x+u*1.17,y);
  c.bezierCurveTo(p.x+u*1.65,p.y,p.x+u*1.37,w.y-unit*.26,w.x+u*.78,w.y);
  c.closePath();c.fillStyle=skin;c.fill();c.strokeStyle=outline;c.lineWidth=1.4;c.stroke();
  const markY=p.y+(w.y-p.y)*.57,r=clamp(unit*.23,6,11);
  dot(c,p.x,markY,r+1,ink);dot(c,p.x,markY,r,'#1a2a40');c.fillStyle='#fff';c.font=font(r+1);
  c.fillText(side,p.x,markY);
  const fingers=a.fingers.map(f=>({f,down:onDeck(f),chain:[f.mcp,f.pip,f.dip,f.tip].map(project)}));
  for(const {f,down,chain} of fingers.sort((a,b)=>a.down-b.down)){
    const width=unit*.46*[1.15,.96,1,.93,.82][f.num-1];
    const [root,pip,dip,tip]=chain;
    line(c,p.x+(root.x-p.x)*.69,p.y,root.x,root.y,'#d7a286',width*1.08);
    for(let i=1;i<4;i++){
      const a=chain[i-1],b=chain[i],size=width*(1.11-.065*i);
      line(c,a.x,a.y,b.x,b.y,'#86594e',size+1.5);
      line(c,a.x,a.y,b.x,b.y,i===1?'#d7a488':'#dfac8f',size);
      line(c,a.x-size*.09,a.y,b.x-size*.09,b.y,'#ffe6cd50',size*.52);
      if(i<3)line(c,b.x-size*.3,b.y,b.x+size*.3,b.y,'#96645685',1);
    }
    dot(c,tip.x,tip.y,width*.26,'#ffe4d2c9');
    if(down){
      for(const radius of [.63,.9]){
        c.beginPath();c.arc(tip.x,tip.y,width*radius,0,Math.PI*2);c.strokeStyle=ink;c.lineWidth=1.3;c.stroke();
      }
    }
    const cx=(pip.x+dip.x)/2,cy=(pip.y+dip.y)/2;
    const size=clamp(unit*.2,8,10);
    if(down){
      rect(c,cx-size*1.04,cy-size*.65,size*2.08,size*1.3,4,'#092038');
      c.fillStyle=ink;c.font=font(size);c.fillText(f.num+'拇食中无小'[f.num-1],cx,cy);
    }else{
      dot(c,cx,cy,size*.56,'#553c3788');c.fillStyle='#fff2de';c.font=font(size-.5);c.fillText(f.num,cx,cy);
    }
  }
  c.restore();
}
function deck(c,g,s){
  const {width,height,centerX:X,botHalfW:B,screenBottomY,deckTopY,sliderTopY:y,sliderRowH:r,sliderBotY:bottom,laneW:u}=g;
  const pose=s.synth.evalPoseAt(s.now),sides=['L','R'],mode={hybrid:'混合',annotations_only:'纯标注',solver_only:'原求解器'}[s.synth.mode];
  c.fillStyle=gradient(c,0,screenBottomY,0,deckTopY,'#456584','#111d32','#050a13');c.fillRect(0,screenBottomY,width,g.bezelH);
  c.fillStyle=gradient(c,0,deckTopY,0,height,'#0c1528','#040811');c.fillRect(0,deckTopY,width,height-deckTopY);
  c.textAlign='left';c.font=font(10);c.fillStyle='#94aaca';c.fillText('●  GROUND SLIDER  ·  32 格触控手元',12,(deckTopY+y)/2);
  c.textAlign='right';c.fillText(mode+'   /   120 Hz     L '+pose.L.palmHeightCm.toFixed(1)+' cm   ·   R '+pose.R.palmHeightCm.toFixed(1)+' cm',width-12,(deckTopY+y)/2);
  c.save();c.beginPath();c.rect(0,y-1,width,height-y+1);c.clip();c.textAlign='center';
  const cells=new Uint8Array(32);
  for(const [j,h] of sides.entries()){
    for(const f of pose[h].fingers)if(onDeck(f)){
      const i=clamp(Math.floor(f.tip.x),0,15)+(f.tip.deckV<.5?0:16);
      cells[i]|=1<<j;
    }
    const x=X+(j?B+12:-B-12),step=r/3;
    for(let k=0;k<6;k++){
      const lit=pose[h].irMask&(1<<k);
      c.shadowColor='#53ffd6';c.shadowBlur=lit?9:0;
      rect(c,x-5,bottom-step*(k+1)+1,10,step-2,1,lit?'#67ffdb':'#17434d');c.shadowBlur=0;
    }
    c.fillStyle='#59bbae';c.fillText('AIR',x,bottom+8);
  }
  for(let i=0;i<16;i++){
    const x=X-B+u*i;
    c.font=font(10);c.fillStyle=i%4===0?'#efce83':'#879bb8';c.fillText(i+1,x+u/2,bottom+8);
    for(let j=0;j<2;j++){
      const top=y+j*r,mask=cells[i+16*j];
      rect(c,x+1,top+1,u-2,r-2,2,gradient(c,0,top,0,top+r,'#1b304d','#0c172b'));
      if(mask){
        const ink=mask===1?colors.L:mask===2?colors.R:gradient(c,x,0,x+u,0,colors.L,colors.L,colors.R,colors.R);
        c.shadowBlur=12;c.shadowColor=mask===2?colors.R:colors.L;
        c.globalAlpha=.64;rect(c,x+2,top+2,u-4,r-4,3,ink);c.globalAlpha=1;c.shadowBlur=0;
        c.strokeStyle=ink;c.lineWidth=2;c.stroke();
      }
    }
    if(i%4===0)line(c,x,y,x,bottom,'#917543');
  }
  line(c,X+B,y,X+B,bottom,'#917543');line(c,X-B,y,X+B,y,'#b19a5e');
  for(const m of s.mines??[])if(Math.abs(m.ms-s.now)<=72){
    c.fillStyle='#ff415caa';c.fillRect(X-B+m.l*u,y,(m.r+1-m.l)*u,2*r);
  }
  const collision=s.issues?.some(i=>i.code==='MINE_HIT'&&i.ms-5<=s.now&&s.now<=i.endMs+5);
  if(collision){c.strokeStyle='#ff495d';c.lineWidth=4;c.strokeRect(X-B,y,B*2,2*r)}
  for(const h of sides.sort((a,b)=>pose[a].palmHeightCm-pose[b].palmHeightCm))drawHand(c,g,pose[h],h);
  c.restore();
  for(let j=0;j<=16;j++)line(c,X-B+j*u,screenBottomY,X-B+j*u,deckTopY-1,j%4?'#456080':'#ffd27a');
}
export function drawStage3D(el,s,view,hover,drag){
  const {c,w,h}=surface(el),g=createStage3DGeometry(w,h),approach=hiSpeedToApproachMs(view.hiSpeed);
  const scene=stageScene(g,s.now,approach,s.activeNotes,s.doc.notes,s.mines);
  c.save();c.save();c.beginPath();c.rect(0,0,w,g.screenBottomY);c.clip();
  highway(c,scene,s.pc);
  for(const layer of ['ground','air']){
    for(const q of scene.bodies)if(q.layer===layer)ribbon(c,q,s.selected.has(q.i));
    if(layer==='ground')for(const q of scene.hazards)head(c,q,false);
    for(const q of scene.heads)if(q.layer===layer)head(c,q,s.selected.has(q.i));
    for(const q of scene.cuts)if(q.layer===layer)cut(c,q,s.selected.has(q.i));
  }
  if(hover&&!drag&&!s.playing){
    const [a,b]=spanAt(s.activeNotes[hover.i],hover.ms),p=(hover.ms-s.now)/approach;
    const l=g.project(a,p,hover.z),r=g.project(b,p,hover.z);
    c.setLineDash([4,3]);line(c,l.x,l.y,r.x,r.y,'#fff',2);c.setLineDash([]);
  }
  if(drag?.box){
    const {x,y,u,v}=drag;
    c.fillStyle='#53e3d42c';c.fillRect(x,y,u-x,v-y);c.strokeStyle=colors.L;c.strokeRect(x,y,u-x,v-y);
  }
  c.restore();
  if(s.synth)deck(c,g,s);
  c.restore();return scene;
}
