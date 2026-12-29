// Standalone file:// viewer. motion.js is the only data provider.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const sides = ['L', 'R'];
  const colors = {L: '#53e3d4', R: '#b9a3ff'};
  const names = {2: 'EXP', 3: 'MAS', 4: 'ULT'};
  const frame = 1000 / 120;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const fmt = ms => {
    const t = Math.round(ms);
    const pad = (v, n = 2) => String(v).padStart(n, '0');
    return pad(Math.floor(t / 60000)) + ':' + pad(Math.floor(t / 1000) % 60) + '.' + pad(t % 1000, 3);
  };
  const motion = window.Motion;
  const catalog = Array.isArray(motion?.catalog) ?
    motion.catalog.filter(c => ['2','3','4'].includes(String(c?.d))) : [];
  let data, current, duration = 0, now = 0, times = [], bins = [];
  let playing = false, lastTick, raf, busy = false, view, selectedFinger = null;
  const history = new Map();

  $('guide').onclick = () => $('help').showModal();
  $('help').onclose = () => $('guide').focus();
  function status(text, error = false) {
    $('status').textContent = text;
    $('status').classList.toggle('error', error);
  }
  function filter() {
    const key = $('query').value.trim().toLowerCase();
    const d = $('diff').value, previous = $('catalog').value;
    const options = document.createDocumentFragment();
    let count = 0;
    catalog.forEach((c, i) => {
      if ((d && String(c.d) !== d) || !(String(c.title).toLowerCase().includes(key) || String(c.id)===key)) return;
      options.append(new Option(c.title + '　·　' + names[c.d] + '  ' + c.lv, i, false, String(i) === previous));
      count++;
    });
    if (!count) options.append(new Option('没有匹配的谱面', ''));
    $('catalog').replaceChildren(options);
    $('count').textContent = count.toLocaleString('zh-CN') + ' / ' + catalog.length.toLocaleString('zh-CN');
    $('load').disabled = busy || !count || typeof motion?.load !== 'function';
  }
  $('query').oninput = $('diff').onchange = filter;
  filter();
  if (!motion || typeof motion.load !== 'function') status('未找到 Motion 接口，请检查同目录下的 motion.js。', true);
  else if (!catalog.length) status('目录中暂无 EXP、MAS 或 ULT 谱面。', true);
  else status('选择规划视野，点击「载入动作」开始分析。');

  $('library').onsubmit = async e => {
    e.preventDefault();
    if ($('load').disabled) return;
    const item = catalog[Number($('catalog').value)];
    const mode = $('mode').value, modeName = $('mode').selectedOptions[0].text;
    const start = current === item ? now : 0;
    pause();
    busy = true;
    for (const el of $('library').elements) el.disabled = true;
    $('analysis').disabled = $('source').disabled = true;
    $('load').textContent = '载入中…';
    $('title').textContent = item.title;
    status('正在读取本地动作数据…');
    data = current = view = null;
    history.clear();
    resetPanels();
    try {
      const result = await motion.load(item.id, item.d, mode);
      if (result.mode !== mode || !(Number.isFinite(result?.durationMs) && result.durationMs > 0) ||
          typeof result.evalPoseAt !== 'function' || !Array.isArray(result.notes)) throw Error('Invalid timeline');
      duration = result.durationMs;
      data = result;
      current = item;
      times = result.notes.map(n => n.ms).filter(t => Number.isFinite(t) && t >= 0 && t <= duration).sort((a,b) => a-b);
      $('duration').textContent = fmt(duration);
      $('seek').max = $('ms').max = duration;
      $('analysis').disabled = $('source').disabled = false;
      const model = typeof result.model === 'string' ? result.model : result.model?.name;
      status([names[item.d] + ' ' + item.lv, '物量 ' + item.total, modeName, model].filter(Boolean).join('　·　'));
      binNotes();
      seek(start);
    } catch (error) {
      fail('载入失败 · ' + String(error?.message || '请检查本地文件'));
    } finally {
      busy = false;
      for (const el of $('library').elements) el.disabled = false;
      $('load').textContent = '载入动作';
    }
  };
  $('source').onclick = () => {
    if (!current) return;
    const url = 'https://maimai.lxns.net/chart?game=chunithm&chart_id=' +
      encodeURIComponent(current.id) + '&difficulty=' + encodeURIComponent(current.d);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  function fail(message) {
    pause();
    data = current = view = null;
    history.clear();
    $('analysis').disabled = $('source').disabled = true;
    status(message, true);
    resetPanels();
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(raf);
    $('play').textContent = '播放';
  }
  function seek(t) {
    if (!data || !Number.isFinite(t)) return;
    now = clamp(t, 0, duration);
    $('seek').value = now;
    $('clock').textContent = fmt(now);
    $('seek').setAttribute('aria-valuetext', fmt(now));
    if (document.activeElement !== $('ms')) $('ms').value = +now.toFixed(3);
    try {
      const pose = data.evalPoseAt(now);
      drawDensity();
      drawTracks(pose);
      drawDeck(pose);
      updateHands(pose);
    } catch {
      fail('无法绘制当前姿态，请核对 evalPoseAt 返回的双手与指尖字段。');
    }
  }
  function tick(t) {
    if (!playing) return;
    seek(now + Math.max(0, t - lastTick) * parseFloat($('speed').value));
    lastTick = t;
    if (now >= duration) pause();
    if (playing) raf = requestAnimationFrame(tick);
  }
  function toggle() {
    if (playing) return pause();
    if (!data) return;
    if (now >= duration) seek(0);
    if (!data) return;
    playing = true;
    $('play').textContent = '暂停';
    lastTick = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function move(t) { pause(); seek(t); }
  function jump() {
    if ($('ms').value === '') return $('ms').focus();
    const t = $('ms').valueAsNumber;
    $('ms').blur();
    move(t);
  }
  $('go').onclick = jump;
  $('ms').onfocus = pause;
  $('ms').onkeydown = e => { if (e.key === 'Enter') jump(); };
  $('prev').onclick = () => move(times.findLast(t => t < now - 1e-5) ?? 0);
  $('next').onclick = () => move(times.find(t => t > now + 1e-5) ?? duration);
  $('back').onclick = () => move(now - frame);
  $('forward').onclick = () => move(now + frame);
  $('play').onclick = toggle;
  $('seek').oninput = e => move(+e.target.value);
  $('span').onchange = () => seek(now);
  $('tips').onchange = () => { selectedFinger = null; seek(now); };
  $('tracks').onclick = e => {
    if (!view) return;
    const x = e.clientX - $('tracks').getBoundingClientRect().left;
    if (x >= view.left && x <= view.right) move(view.start + (x-view.left) / (view.right-view.left) * view.span);
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  document.addEventListener('keydown', e => {
    if (!data || $('help').open || e.altKey || e.ctrlKey || e.metaKey ||
        e.target.matches('input,select,textarea') || (e.code === 'Space' && e.target.matches('button'))) return;
    if (e.code === 'Space') toggle();
    else if (e.key === 'ArrowLeft') move(now - frame);
    else if (e.key === 'ArrowRight') move(now + frame);
    else return;
    e.preventDefault();
  });

  // All coordinates below are CSS pixels, including the click target on the plot.
  function surface(id) {
    const c = $(id), w = c.clientWidth, h = c.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 3);
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
    const g = c.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    g.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
    g.textBaseline = 'middle';
    g.lineJoin = g.lineCap = 'round';
    return {g,w,h};
  }
  function line(g,x,y,a,b,color,width = 1) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath(); g.moveTo(x,y); g.lineTo(a,b); g.stroke();
  }
  function text(g,s,x,y,align = 'left',color = '#9eb5d2') {
    g.fillStyle = color; g.textAlign = align; g.fillText(s,x,y);
  }
  function dot(g,x,y,r,c,filled = true) {
    g.beginPath(); g.arc(x,y,r,0,Math.PI*2);
    g.fillStyle = filled ? c : '#0c1a2e'; g.fill();
    g.lineWidth = 1.6; g.strokeStyle = c; g.stroke();
  }
  function binNotes() {
    const n = Math.max(1, Math.floor($('density').clientWidth / 4));
    bins = Array(n).fill(0);
    for (const t of times) bins[Math.min(n-1, Math.floor(t/duration*n))]++;
  }
  function drawDensity() {
    const {g,w,h} = surface('density');
    const peak = Math.max(1,...bins), step = w / bins.length;
    for (let i=0;i<bins.length;i++) {
      g.fillStyle = i / bins.length < now/duration ? '#729fe3' : '#365477';
      const height = Math.max(1, (h-4)*bins[i]/peak);
      g.fillRect(i*step,h-height-1,Math.max(1,step-1),height);
    }
  }
  // Cache only a moving 120 Hz window. The cursor always uses the exact requested time.
  function samples(start,end,pose) {
    const rows = [];
    for (let k = Math.ceil(start/frame); k <= Math.floor(end/frame); k++) {
      const t = k*frame;
      if (Math.abs(t-now) < 1e-6) continue;
      if (!history.has(k)) history.set(k, data.evalPoseAt(t));
      rows.push({t,p:history.get(k)});
    }
    rows.push({t:now,p:pose});
    rows.sort((a,b) => a.t - b.t);
    for (const k of history.keys()) if (k*frame < start-200 || k*frame > end+200) history.delete(k);
    return rows;
  }
  function drawTracks(pose) {
    const {g,w,h} = surface('tracks');
    const left = 33, right = w-19, top = 25, base = Math.round((h-60)*.53);
    const airTop = base+38, bottom = h-84;
    const span = pose ? Math.min(duration, +$('span').value) : 2000;
    const start = pose ? clamp(now-span/2,0,duration-span) : 0;
    const x = t => left + (right-left)*(t-start)/span;
    const rows = pose ? samples(start,start+span,pose) : [];
    view = pose ? {left,right,span,start} : null;
    let maxHeight = 40;
    for (const {p} of rows) for (const s of sides) maxHeight = Math.max(maxHeight, Math.ceil(p[s].palmHeightCm/10)*10);
    const y = v => base-(base-top)*v/16;
    const z = cm => bottom-(bottom-airTop)*cm/maxHeight;
    text(g,'横向位置  /  格',left,9);
    text(g,'AIR  ·  掌高  /  cm',left,airTop-17);
    for (const [limits,values,project] of [
      [[top,base],[0,4,8,12,16],y], [[airTop,bottom],[0,maxHeight/2,maxHeight],z]
    ]) {
      g.fillStyle = '#0a172c';
      g.fillRect(left,limits[0],right-left,limits[1]-limits[0]);
      for (const v of values) {
        line(g,left,project(v),right,project(v),'#263955');
        text(g,String(v),left-8,project(v),'right');
      }
    }
    const steps = w > 520 ? 6 : 3;
    for (let i=0; i<=steps; i++) {
      const t = start + i*span/steps;
      line(g,x(t),top,x(t),base,'#203550');
      line(g,x(t),airTop,x(t),bottom,'#203550');
      if (pose) text(g,(t/1000).toFixed(2)+'s',x(t),h-8,i===0?'left':i===steps?'right':'center');
    }
    // One horizontal strip per IR beam. Adjacent sample midpoints bound each cell.
    for (const s of sides) {
      const first = bottom + (s === 'L' ? 10 : 38);
      text(g,s,left-9,first+11,'right',colors[s]);
      for (let j=0;j<6;j++) {
        g.fillStyle = '#1b304c';
        g.fillRect(left,first+j*4,right-left,3);
      }
      g.fillStyle = colors[s];
      for (let i=0;i<rows.length;i++) {
        const mask = rows[i].p[s].irMask;
        if (!mask) continue;
        const a = i ? x((rows[i-1].t+rows[i].t)/2) : left;
        const b = i+1<rows.length ? x((rows[i].t+rows[i+1].t)/2) : right;
        for (let j=0;j<6;j++) if (mask & (1<<j)) g.fillRect(a,first+(5-j)*4,b-a,3);
      }
    }
    if (!pose) {
      text(g,'载入后显示动作轨迹',(left+right)/2,(base+top)/2,'center');
      return;
    }
    function trace(side,read,project,width,alpha) {
      g.globalAlpha = alpha; g.strokeStyle = colors[side]; g.lineWidth = width;
      g.beginPath();
      for (const {t,p} of rows) g.lineTo(x(t),project(read(p[side])));
      g.stroke();
      g.globalAlpha = 1;
    }
    g.save();
    g.beginPath(); g.rect(left-2,top-6,right-left+4,base-top+12); g.clip();
    for (const s of sides) {
      if ($('tips').checked) {
        for (let i=0;i<5;i++) {
          if (selectedFinger && selectedFinger !== s+i) continue;
          trace(s,hand => hand.fingers[i].tip.x,y,selectedFinger ? 1.65 : 1.15,selectedFinger ? .92 : .45);
        }
      }
      trace(s,hand => hand.wrist.x,y,2.4,1);
    }
    g.restore();
    for (const s of sides) trace(s,hand => hand.palmHeightCm,z,2.1,1);
    const cursor = x(now);
    line(g,cursor,top-4,cursor,base+4,'#e3efffcc');
    line(g,cursor,airTop-4,cursor,bottom+61,'#e3efffcc');
    text(g,fmt(now),right,9,'right','#d4e6ff');
    for (const s of sides) {
      const hand = pose[s];
      dot(g,cursor,y(clamp(hand.wrist.x,0,16)),3.6,colors[s]);
      dot(g,cursor,z(hand.palmHeightCm),3,colors[s]);
      if ($('tips').checked) for (const [i,f] of hand.fingers.entries()) {
        if (selectedFinger && selectedFinger !== s+i) continue;
        if (f.pressed || selectedFinger) dot(g,cursor,y(clamp(f.tip.x,0,16)),selectedFinger ? 3 : 1.8,colors[s],f.pressed);
      }
    }
  }

  function drawDeck(pose) {
    const {g,w,h} = surface('board');
    const left = 30, pitch = (w-left-10)/16;
    const depth = (h-33)/2.02;
    const x = p => left+p.x*pitch, y = p => 23+p.deckV*depth;
    const cells = new Uint8Array(32);
    if (pose) for (const s of sides) for (const f of pose[s].fingers) {
      if (!f.pressed) continue;
      const column = clamp(Math.floor(f.tip.x),0,15);
      cells[column + (f.tip.deckV < .5 ? 0 : 16)] |= s === 'L' ? 1 : 2;
    }
    $('zones').textContent = (pose ? cells.filter(Boolean).length : '—') + ' / 32 区接触';
    for (let i=0;i<32;i++) {
      const col = i%16, row = i>>4, px = left+col*pitch, py = 23+row*depth/2;
      if (!row) text(g,String(col+1),px+pitch/2,10,'center');
      if (!col) text(g,row?'下':'上',left-11,py+depth/4,'right');
      g.fillStyle = col%4===0 ? '#192f4c' : '#142842';
      g.fillRect(px+1,py+1,pitch-2,depth/2-2);
      if (cells[i]) {
        const width = cells[i]===3 ? (pitch-2)/2 : pitch-2;
        if (cells[i]&1) {
          g.fillStyle = colors.L+'65';
          g.fillRect(px+1,py+1,width,depth/2-2);
        }
        if (cells[i]&2) {
          g.fillStyle = colors.R+'65';
          g.fillRect(px+pitch-1-width,py+1,width,depth/2-2);
        }
      }
    }
    if (!pose) return;
    for (const s of sides) {
      const {wrist,palm,fingers} = pose[s], color = colors[s];
      const bone = (a,b,width) => line(g,x(a),y(a),x(b),y(b),color+'96',width);
      bone(wrist,palm,3);
      for (const f of fingers) {
        bone(palm,f.mcp,1.5); bone(f.mcp,f.pip,2); bone(f.pip,f.dip,2); bone(f.dip,f.tip,2);
        for (const p of [f.mcp,f.pip,f.dip]) dot(g,x(p),y(p),1.2,color);
      }
      g.fillStyle = color;
      g.fillRect(x(wrist)-4,y(wrist)-4,8,8);
      text(g,s,x(wrist),y(wrist)+13,'center',color);
    }
    for (const s of sides) for (const [i,f] of pose[s].fingers.entries()) {
      dot(g,x(f.tip),y(f.tip),f.pressed?5:3.5,colors[s],f.pressed);
      if (selectedFinger === s+i) {
        g.beginPath(); g.arc(x(f.tip),y(f.tip),9,0,Math.PI*2);
        g.strokeStyle = '#fff'; g.stroke();
      }
    }
  }

  const cards = {};
  function node(parent,tag,cls,label='') {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = label;
    parent.append(el);
    return el;
  }
  for (const s of sides) {
    const card = node($('hands'),'div','hand '+(s==='L'?'left':'right'));
    const header = node(card,'div','row');
    node(header,'strong','',s==='L'?'L　左手':'R　右手');
    const action = node(header,'span','');
    const nums = node(card,'div','row numbers');
    const wrist = node(nums,'span',''), height = node(nums,'span','');
    const digits = node(card,'div','digits');
    const fingers = ['拇','食','中','无名','小'].map((name,i) => {
      const button = node(digits,'button','',name);
      button.type = 'button';
      button.setAttribute('aria-label',(s==='L'?'左':'右')+name+'指轨迹');
      button.onclick = () => {
        selectedFinger = selectedFinger === s+i ? null : s+i;
        $('tips').checked = true;
        seek(now);
      };
      return button;
    });
    const beam = node(card,'div','row beamline');
    node(beam,'small','','AIR');
    const rays = node(beam,'div','rays');
    const beams = Array.from({length:6},()=>node(rays,'i',''));
    const count = node(beam,'small','');
    cards[s] = {action,wrist,height,fingers,beams,count};
  }
  function airArrow(direction) {
    if (!direction) return '';
    const up = direction.startsWith('up');
    if (direction.endsWith('left')) return up ? '↖' : '↙';
    if (direction.endsWith('right')) return up ? '↗' : '↘';
    return up ? '↑' : '↓';
  }
  function updateHands(pose) {
    const sameSide=pose&&(pose.L.wrist.x-8)*(pose.R.wrist.x-8)>0;
    $('cross').textContent = !pose ? '—' : pose.wristCrossed ? '双腕交叉' : sameSide ? '同侧 · 腕序保持' : '双腕未交叉';
    for (const s of sides) {
      const c = cards[s], hand = pose?.[s];
      const forms={press:'独立指压',counter:'双手对切',fixedBrace:'定掌守条',rub:'整手搓',join:'并指拍',palm:'掌拍',glide:'并指随条',red:'红键滑',flick:'并指滑',brush:'擦滑'};
      const down=hand?.fingers.filter(f=>f.pressed)??[];
      const fixed=down.some(f=>f.control==='fixedBrace');
      const index=down.some(f=>f.control==='press');
      const summary=fixed&&index?'定掌 · 食指按下':down.length?
        (forms[hand.control]||hand.activeSummaryCn?.replace(/^[左右]手/,'')):(hand?.isAir?'抬手':'离板');
      c.action.textContent = hand ? [...new Set([summary,hand.airPhase,airArrow(hand.airDir)].filter(Boolean))].join(' · ') : '—';
      c.wrist.textContent = '腕位　' + (hand ? hand.wrist.x.toFixed(2) : '—') + ' 格';
      c.height.textContent = '掌高　' + (hand ? hand.palmHeightCm.toFixed(1) : '—') + ' cm';
      c.fingers.forEach((el,i) => {
        const f = hand?.fingers[i];
        el.setAttribute('aria-pressed',String(selectedFinger === s+i));
        el.classList.toggle('active',!!f?.pressed);
        el.classList.toggle('held',!!f?.holding);
        el.title = f ? f.fullCn + '指 · ' + (f.holding ? '保持' : f.pressed ? '触板' : '离板') + ' · 横坐标 ' + f.tip.x.toFixed(2) : '';
      });
      let count = 0;
      c.beams.forEach((el,i) => {
        const blocked = !!(hand?.irMask & (1<<i));
        el.classList.toggle('active',blocked);
        if (blocked) count++;
      });
      c.count.textContent = (hand ? count : '—') + ' / 6';
    }
  }
  function resetPanels() {
    selectedFinger = null;
    $('seek').value = 0;
    $('clock').textContent = '00:00.000';
    $('duration').textContent = '--:--.---';
    $('ms').value = '';
    surface('density');
    drawTracks(null);
    drawDeck(null);
    updateHands(null);
  }
  window.addEventListener('resize', () => {
    if (!data) return resetPanels();
    binNotes();
    seek(now);
  });
  resetPanels();
})();
