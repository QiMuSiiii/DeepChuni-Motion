import {sides,sortFingers} from './schema.mjs';

// Geometry is immutable, but undo replaces label objects. Keep event indices,
// resolving chart note IDs separately (mines can leave gaps in those IDs).
export function airHandLinks(notes){
  const parents=new Map(),links=new Map();
  for(const n of notes)if(['tap','flick','hold','slide'].includes(n.kind))parents.set(n.noteId,n.eventIndex);
  for(const n of notes){
    if(n.kind!=='air'||n.parentId==null)continue;
    const i=parents.get(n.parentId);
    if(i==null)continue;
    const group=links.get(i)??[i];
    group.push(n.eventIndex);
    links.set(i,group);links.set(n.eventIndex,group);
  }
  return links;
}

export function setHand(n,h){
  const old=n.fingers;
  n.hand=h;
  n.fingers=sortFingers(sides(h).flatMap(side=>{
    const own=old.filter(f=>f[0]===side);
    return own.length?own:old.map(f=>side+f[1]);
  }));
  delete n.primaryFinger;
}
export function syncFirst(n){
  if(n.slideRelays.length)for(const k of ['hand','fingers','row','primitive','subPrimitive'])n.slideRelays[0][k]=structuredClone(n[k]);
}

// Loading or restoring a label is not a human gesture. Leave the solver
// baseline, verification flags and AIR motion untouched.
export function normalizeAirHands(notes,links=airHandLinks(notes),record){
  let changed=0;
  for(const [i,group] of links){
    if(i===group[0])continue;
    const hand=notes[group[0]].hand;
    if((hand==='L'||hand==='R')&&notes[i].hand!==hand){
      record?.(i);
      setHand(notes[i],hand);
      changed++;
    }
  }
  return changed;
}

// History can contain independent edits made before linking was enabled.
// Capture any extra repairs in case the user disables linking before redo.
export function restoreNotes(s,snapshot,inverse){
  const notes=s.doc.notes;
  for(const n of snapshot.notes)notes[n.eventIndex]=n;
  if(s.view?.tapAirSameHand===false)return 0;
  const included=new Set(snapshot.ids);
  return normalizeAirHands(notes,s.airLinks,i=>{
    if(included.has(i))return;
    inverse.ids.push(i);
    inverse.notes.push(structuredClone(notes[i]));
  });
}

// A brush stroke can visit a linked note again as a direct target. Snapshot
// it only once, but still allow the full preset to be applied on that visit.
export function noteTransaction(s,api){
  const notes=s.doc.notes,recorded=new Set();
  const links=s.view?.tapAirSameHand===false?null:s.airLinks??airHandLinks(notes);
  let before;
  function record(i){
    if(recorded.has(i))return;
    recorded.add(i);
    if(!before)before=api.snapshot([i]);
    else{before.ids.push(i);before.notes.push(structuredClone(notes[i]))}
  }
  return {
    apply(fn,auto=true,ids=[...s.selected],{assignHand=false}={}){
      const changes=new Map();
      for(const i of ids){
        const n=notes[i],old=n.hand;
        record(i);
        if(fn(n)===false)continue;
        if(auto)api.mark(n);
        syncFirst(n);
        const group=links?.get(i);
        // Only an explicit hand assignment may drive the parent from AIR.
        if(group&&(assignHand||old!==n.hand)&&['L','R'].includes(n.hand)){
          // Defer propagation so a multi-selection flip runs only once.
          if(i===group[0]||!changes.has(group))changes.set(group,n.hand);
        }
      }
      for(const [group,hand] of changes){
        if(notes[group[0]].hand==='BOTH')continue;
        for(const i of group){
          const n=notes[i];
          if(n.hand===hand)continue;
          record(i);setHand(n,hand);syncFirst(n);api.mark(n);
        }
      }
      // BOTH on an attached AIR cannot override a single-hand parent.
      // Passive repairs keep their verification state, even during a stroke.
      if(links)normalizeAirHands(notes,links,record);
    },
    finish(){
      if(before){api.commit(before);before=null}
    }
  };
}
