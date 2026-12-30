import {surface,line,dot,colors} from './chart-canvas.mjs';
import {onDeck} from '../../air-physics/air-sensor-refined.mjs';
export function handPreview(el,s){
  const status=document.querySelectorAll('#poses span');
  for(const node of status)node.replaceChildren(document.createTextNode(''),...Array.from({length:6},()=>document.createElement('i')));
  return ()=>{
    const {c,w,h}=surface(el);if(!s.synth||!h)return;
    const p=s.synth.evalPoseAt(s.now),unit=(w-24)/16,depth=h*.53;
    const X=x=>12+x*unit,Y=v=>5+v*depth;
    const warning=s.issues.some(i=>i.ms-5<=s.now&&s.now<=i.endMs+5&&['HAND_COLLISION','MINE_HIT'].includes(i.code));
    for(let x=0;x<16;x++)for(let j=0;j<2;j++){
      c.fillStyle=x%8<4?'#1e3453':'#182d4b';c.fillRect(X(x),Y(j/2),unit-1,depth/2-1);
      c.fillStyle='#7690b5';c.textAlign='center';c.fillText(x+1,X(x+.5),Y(.25+j*.5));
    }
    for(const m of s.mines)if(Math.abs(m.ms-s.now)<=72){
      c.fillStyle='#ff4a5a70';c.fillRect(X(m.l),Y(0),unit*m.w,depth);
    }
    c.lineCap='round';c.lineJoin='round';
    for(const [j,side] of ['L','R'].entries()){
      const a=p[side],color=colors[side],project=q=>[X(q.x),Y(q.deckV)-Math.min(h*.22,q.z*2)];
      const palm=project(a.palm),wrist=project(a.wrist);
      if(a.palmSpan){
        const [l,r]=a.palmSpan;
        c.fillStyle=color+'40';c.fillRect(X(l),Y(0),unit*(r-l),depth);
        line(c,X(l),Y(.5),X(r),Y(.5),color,2);
      }
      line(c,...palm,...wrist,color+'70',unit*.83);
      dot(c,...wrist,4,color);dot(c,...palm,6,color);
      for(const f of a.fingers){
        const down=onDeck(f),tip=project(f.tip);
        if(down){
          c.fillStyle=color+'85';c.fillRect(X(Math.floor(f.tip.x)),Y(f.tip.deckV<.5?0:.5),unit-1,depth/2-1);
        }
        let last=palm;
        for(const q of [f.mcp,f.pip,f.dip,f.tip]){
          const next=project(q);
          line(c,...last,...next,'#071326',5);line(c,...last,...next,color+(down?'ff':'ad'),3);
          dot(c,...next,2.5,color);last=next;
        }
        if(down&&warning){c.beginPath();c.arc(...tip,10,0,2*Math.PI);c.strokeStyle='#ff6172';c.stroke()}
        dot(c,...tip,6,down?color:'#14263f');c.fillStyle=down?'#071326':color;c.fillText(f.num,...tip);
      }
      status[j].firstChild.nodeValue=side+' '+a.wrist.x.toFixed(1)+'格 '+a.palmHeightCm.toFixed(1)+'cm '+a.activeSummaryCn.replace(/^[左右]手/,'');
      status[j].title=a.activeSummaryCn+' · IR '+a.irMask.toString(2).padStart(6,'0');
      for(let i=0;i<6;i++)status[j].children[i].classList.toggle('lit',!!(a.irMask&(1<<i)));
    }
    document.querySelector('#cross').textContent=warning?'⚠ 触板冲突':p.wristCrossed?'腕序交叉':'';
  };
}
