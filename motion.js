(() => {
  // web/lexer.mjs
  var TICKS_PER_QUARTER = 96;
  var TICKS_PER_WHOLE = 384;
  var VALID_EX_DIRS = /* @__PURE__ */ new Set([
    "up",
    "down",
    "center",
    "lside",
    "rside",
    "both",
    "lcircle",
    "rcircle"
  ]);
  var VALID_AIR_DIRS = /* @__PURE__ */ new Set([
    "up",
    "down",
    "upleft",
    "upright",
    "downleft",
    "downright"
  ]);
  var VALID_COLORS = /* @__PURE__ */ new Set([
    "cyan",
    "aqua",
    "orange",
    "red",
    "yellow",
    "green",
    "blue",
    "purple",
    "lime",
    "violet",
    "pink",
    "black",
    "gray",
    "darkgreen",
    "white",
    "magenta"
  ]);
  function parseLaneSpec(token) {
    const len = token.length;
    if (len === 0) {
      throw new SyntaxError("Empty lane token");
    }
    let sepIdx = -1;
    for (let i = 1; i < len; i++) {
      if (token.charCodeAt(i) === 45) {
        sepIdx = i;
        break;
      }
    }
    let l;
    let r;
    if (sepIdx === -1) {
      l = Number(token);
      r = l;
    } else {
      l = Number(token.slice(0, sepIdx));
      r = Number(token.slice(sepIdx + 1));
    }
    if (!Number.isFinite(l) || !Number.isFinite(r)) {
      throw new SyntaxError(`Invalid lane token: "${token}"`);
    }
    if (r < l) {
      const tmp = l;
      l = r;
      r = tmp;
    }
    const w3 = r - l + 1;
    const center2 = (l + r) * 0.5;
    return { l, r, w: w3, center: center2 };
  }
  function parseTickRange(token) {
    const dotIdx = token.indexOf("..");
    if (dotIdx <= 0) {
      throw new SyntaxError(`Invalid tick range token: "${token}"`);
    }
    const startTick = Number(token.slice(0, dotIdx));
    const endTick = Number(token.slice(dotIdx + 2));
    if (!Number.isFinite(startTick) || !Number.isFinite(endTick)) {
      throw new SyntaxError(`Non-numeric tick range token: "${token}"`);
    }
    return { startTick, endTick };
  }
  function parseModifierTickOrRange(token) {
    const dotIdx = token.indexOf("..");
    if (dotIdx === -1) {
      if (token.length === 0) {
        throw new SyntaxError("Empty modifier tick token");
      }
      const startTick2 = Number(token);
      if (!Number.isFinite(startTick2)) {
        throw new SyntaxError(`Non-numeric modifier tick token: "${token}"`);
      }
      return { startTick: startTick2, endTick: startTick2, openEnded: true };
    }
    const { startTick, endTick } = parseTickRange(token);
    if (endTick < startTick) {
      throw new SyntaxError(`Reversed modifier tick range "${token}" (${endTick} < ${startTick})`);
    }
    return { startTick, endTick, openEnded: false };
  }
  var _sharedGeo = { l: 0, r: 0, w: 0, center: 0, height: 0 };
  function evalPathAtTickInto(pts, tick, defaultHeight, out) {
    const n = pts.length;
    if (n === 0) {
      out.l = 0;
      out.r = 15;
      out.w = 16;
      out.center = 7.5;
      out.height = defaultHeight;
      return out;
    }
    if (n === 1 || tick <= pts[0].tick && (tick < pts[0].tick || pts[1].tick > pts[0].tick)) {
      const p0 = pts[0];
      const l2 = p0.l;
      const r2 = p0.r;
      out.l = l2;
      out.r = r2;
      out.w = r2 - l2 + 1;
      out.center = (l2 + r2) * 0.5;
      out.height = p0.h !== void 0 ? p0.h : defaultHeight;
      return out;
    }
    if (tick >= pts[n - 1].tick) {
      const pn = pts[n - 1];
      const l2 = pn.l;
      const r2 = pn.r;
      out.l = l2;
      out.r = r2;
      out.w = r2 - l2 + 1;
      out.center = (l2 + r2) * 0.5;
      out.height = pn.h !== void 0 ? pn.h : defaultHeight;
      return out;
    }
    let k = 0;
    if (n <= 8) {
      while (k < n - 2 && pts[k + 1].tick <= tick) {
        k++;
      }
    } else {
      let lo2 = 0;
      let hi2 = n - 2;
      while (lo2 <= hi2) {
        const mid12 = lo2 + hi2 >>> 1;
        if (pts[mid12].tick <= tick) {
          k = mid12;
          lo2 = mid12 + 1;
        } else {
          hi2 = mid12 - 1;
        }
      }
    }
    const a = pts[k];
    const b = pts[k + 1];
    const span = b.tick - a.tick;
    if (span <= 0 || tick === a.tick) {
      const node = span <= 0 ? b : a;
      const l2 = node.l;
      const r2 = node.r;
      out.l = l2;
      out.r = r2;
      out.w = r2 - l2 + 1;
      out.center = (l2 + r2) * 0.5;
      out.height = node.h !== void 0 ? node.h : defaultHeight;
      return out;
    }
    const alpha2 = (tick - a.tick) / span;
    const l = a.l + (b.l - a.l) * alpha2;
    const r = a.r + (b.r - a.r) * alpha2;
    const ah = a.h !== void 0 ? a.h : defaultHeight;
    const bh = b.h !== void 0 ? b.h : defaultHeight;
    out.l = l;
    out.r = r;
    out.w = r - l + 1;
    out.center = (l + r) * 0.5;
    out.height = ah + (bh - ah) * alpha2;
    return out;
  }
  function parseHeightToken(token) {
    if (!token || token.charCodeAt(0) !== 104) {
      throw new SyntaxError(`Invalid height token: "${token}"`);
    }
    const h = Number(token.slice(1));
    if (!Number.isFinite(h)) {
      throw new SyntaxError(`Non-numeric height token: "${token}"`);
    }
    return h;
  }
  function comboStepForBpm(bpm) {
    if (!(bpm > 0) || !Number.isFinite(bpm)) return 48;
    let step2 = 48;
    while (bpm >= 240 * (step2 / 48)) {
      step2 *= 2;
    }
    while (bpm < 120 * (step2 / 48) && step2 > 1) {
      step2 = Math.floor(step2 / 2);
    }
    return step2 > 1 ? step2 : 1;
  }
  function buildBpmTimeline(rawBpmEvents) {
    const sorted = rawBpmEvents.slice().sort((a, b) => a.tick - b.tick);
    const segments = [];
    if (sorted.length === 0 || sorted[0].tick > 0) {
      const fallbackBpm = sorted.length > 0 ? sorted[0].bpm : 120;
      segments.push({ tick: 0, bpm: fallbackBpm, ms: 0, msPerTick: 625 / fallbackBpm });
    }
    for (let i = 0; i < sorted.length; i++) {
      const ev = sorted[i];
      if (!(ev.bpm > 0) || !Number.isFinite(ev.bpm)) {
        throw new SyntaxError(`Invalid BPM value ${ev.bpm} at tick ${ev.tick}`);
      }
      if (segments.length > 0 && segments[segments.length - 1].tick === ev.tick) {
        segments[segments.length - 1].bpm = ev.bpm;
        segments[segments.length - 1].msPerTick = 625 / ev.bpm;
      } else if (segments.length === 0) {
        segments.push({ tick: ev.tick, bpm: ev.bpm, ms: 0, msPerTick: 625 / ev.bpm });
      } else {
        const prev = segments[segments.length - 1];
        const ms2 = prev.ms + (ev.tick - prev.tick) * prev.msPerTick;
        segments.push({ tick: ev.tick, bpm: ev.bpm, ms: ms2, msPerTick: 625 / ev.bpm });
      }
    }
    const n = segments.length;
    function findSegmentIndexByTick(tick) {
      if (n === 1 || tick <= segments[0].tick) return 0;
      let lo2 = 0;
      let hi2 = n - 1;
      while (lo2 <= hi2) {
        const mid12 = lo2 + hi2 >>> 1;
        if (segments[mid12].tick <= tick) {
          lo2 = mid12 + 1;
        } else {
          hi2 = mid12 - 1;
        }
      }
      return hi2 >= 0 ? hi2 : 0;
    }
    function bpmAt(tick) {
      return segments[findSegmentIndexByTick(tick)].bpm;
    }
    function tickToMs(tick) {
      const seg = segments[findSegmentIndexByTick(tick)];
      return seg.ms + (tick - seg.tick) * seg.msPerTick;
    }
    function msToTick(ms2) {
      if (n === 1 || ms2 <= segments[0].ms) {
        return segments[0].tick + (ms2 - segments[0].ms) / segments[0].msPerTick;
      }
      let lo2 = 0;
      let hi2 = n - 1;
      while (lo2 <= hi2) {
        const mid12 = lo2 + hi2 >>> 1;
        if (segments[mid12].ms <= ms2) {
          lo2 = mid12 + 1;
        } else {
          hi2 = mid12 - 1;
        }
      }
      const seg = segments[hi2 >= 0 ? hi2 : 0];
      return seg.tick + (ms2 - seg.ms) / seg.msPerTick;
    }
    return { bpmSegments: segments, bpmAt, tickToMs, msToTick };
  }
  function buildMeasureTable(rawBeatEvents, maxChartTick, tickToMs) {
    const sorted = rawBeatEvents.slice().sort((a, b) => a.tick - b.tick);
    const sigChanges = [];
    if (sorted.length === 0 || sorted[0].tick > 0) {
      sigChanges.push({
        tick: 0,
        ms: 0,
        num: 4,
        den: 4,
        barlineHidden: false
      });
    }
    for (let i = 0; i < sorted.length; i++) {
      const ev = sorted[i];
      const barlineHidden = ev.num === 0 || ev.den === 0;
      const item = {
        tick: ev.tick,
        ms: tickToMs(ev.tick),
        num: ev.num,
        den: ev.den,
        barlineHidden
      };
      if (sigChanges.length > 0 && sigChanges[sigChanges.length - 1].tick === ev.tick) {
        sigChanges[sigChanges.length - 1] = item;
      } else {
        sigChanges.push(item);
      }
    }
    const measures = [];
    const targetMaxTick = Math.max(TICKS_PER_WHOLE, maxChartTick);
    let prevPositiveMeasureTicks = TICKS_PER_WHOLE;
    for (let i = 0; i < sigChanges.length; i++) {
      const sig = sigChanges[i];
      const nextSigTick = i + 1 < sigChanges.length ? sigChanges[i + 1].tick : Infinity;
      const barlineHidden = sig.barlineHidden;
      const rawLen = !barlineHidden ? TICKS_PER_WHOLE * sig.num / sig.den : 0;
      const measureTicks = rawLen > 0 && Number.isFinite(rawLen) ? rawLen : prevPositiveMeasureTicks;
      if (rawLen > 0 && Number.isFinite(rawLen)) {
        prevPositiveMeasureTicks = rawLen;
      }
      let curTick = sig.tick;
      while (curTick < nextSigTick) {
        const endTick = Math.min(curTick + measureTicks, nextSigTick);
        const index = measures.length;
        measures.push({
          index,
          startTick: curTick,
          endTick,
          lengthTicks: endTick - curTick,
          startMs: tickToMs(curTick),
          endMs: tickToMs(endTick),
          num: sig.num,
          den: sig.den,
          signature: `${sig.num}/${sig.den}`,
          barlineHidden
        });
        curTick = endTick;
        if (nextSigTick === Infinity && curTick > targetMaxTick) {
          break;
        }
      }
    }
    const lastMeasure = measures[measures.length - 1];
    const lastLen = lastMeasure.lengthTicks || TICKS_PER_WHOLE;
    function tickToMeasure(tick) {
      if (tick <= 0) {
        const m0 = measures[0];
        return {
          measureIndex: 0,
          progress: m0.lengthTicks > 0 ? Math.max(0, tick / m0.lengthTicks) : 0,
          measure: m0
        };
      }
      if (tick >= lastMeasure.endTick) {
        const extra = tick - lastMeasure.endTick;
        const extraMeasures = Math.floor(extra / lastLen) + 1;
        const mIdx = lastMeasure.index + extraMeasures;
        const mStart = lastMeasure.endTick + (extraMeasures - 1) * lastLen;
        return {
          measureIndex: mIdx,
          progress: (tick - mStart) / lastLen,
          measure: lastMeasure
        };
      }
      let lo2 = 0;
      let hi2 = measures.length - 1;
      while (lo2 <= hi2) {
        const mid12 = lo2 + hi2 >>> 1;
        if (measures[mid12].startTick <= tick) {
          lo2 = mid12 + 1;
        } else {
          hi2 = mid12 - 1;
        }
      }
      const idx = hi2 >= 0 ? hi2 : 0;
      const m = measures[idx];
      return {
        measureIndex: idx,
        progress: m.lengthTicks > 0 ? (tick - m.startTick) / m.lengthTicks : 0,
        measure: m
      };
    }
    return { beatEvents: sigChanges, measures, tickToMeasure };
  }
  function buildNormalizedSpeedTransitions(speedRanges, scrollRanges) {
    if (speedRanges.length === 0 && scrollRanges.length === 0) return [];
    const transitions = [];
    const pushRanges = (ranges, baseKind) => {
      const byLayer = /* @__PURE__ */ new Map();
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        let list = byLayer.get(r.layer);
        if (!list) {
          list = [];
          byLayer.set(r.layer, list);
        }
        list.push(r);
      }
      for (const [layer, list] of byLayer.entries()) {
        list.sort((a, b) => a.startTick - b.startTick || a.endTick - b.endTick);
        const kind = baseKind === "scroll" ? layer === 0 ? "scroll" : `scroll:${layer}` : layer === 0 ? "speed" : `speed:${layer}`;
        for (let i = 0; i < list.length; i++) {
          const cur = list[i];
          transitions.push({
            kind,
            layer,
            tick: cur.startTick,
            ms: cur.startMs,
            value: cur.ratio,
            startTick: cur.startTick,
            endTick: cur.endTick,
            startMs: cur.startMs,
            endMs: cur.endMs,
            isReset: false
          });
          if (!cur.openEnded) {
            const next = i + 1 < list.length ? list[i + 1] : null;
            if (!next || next.startTick > cur.endTick) {
              transitions.push({
                kind,
                layer,
                tick: cur.endTick,
                ms: cur.endMs,
                value: 1,
                startTick: cur.endTick,
                endTick: cur.endTick,
                startMs: cur.endMs,
                endMs: cur.endMs,
                isReset: true
              });
            }
          }
        }
      }
    };
    pushRanges(speedRanges, "speed");
    pushRanges(scrollRanges, "scroll");
    transitions.sort((a, b) => {
      if (a.tick !== b.tick) return a.tick - b.tick;
      return (a.isReset ? 0 : 1) - (b.isReset ? 0 : 1);
    });
    return transitions;
  }
  function sameSignedVisualValue(a, b) {
    return a === b && (a !== 0 || 1 / a === 1 / b);
  }
  function buildVisualSegments(speedRanges, scrollRanges, horizonTick, tickToMs, msToTick) {
    const safeHorizonTick = Math.max(TICKS_PER_WHOLE, Number.isFinite(horizonTick) ? horizonTick : 0);
    const horizonMs = tickToMs(safeHorizonTick);
    if (speedRanges.length === 0 && scrollRanges.length === 0) {
      const defaultSeg = {
        startTick: 0,
        endTick: safeHorizonTick,
        startMs: 0,
        endMs: horizonMs,
        speedMult: 1,
        scrollMult: 1,
        effProduct: 1
      };
      const visualSegments2 = [defaultSeg];
      return {
        visualSegments: visualSegments2,
        visualAtTick: () => defaultSeg,
        visualAtMs: () => defaultSeg
      };
    }
    const events = [];
    for (let i = 0; i < speedRanges.length; i++) {
      const r = speedRanges[i];
      if (!r.openEnded && r.endTick <= r.startTick) continue;
      events.push({
        tick: r.startTick,
        isReset: false,
        channel: 0,
        // speed
        layer: r.layer,
        seq: i,
        ratio: r.ratio
      });
      if (!r.openEnded) {
        events.push({
          tick: r.endTick,
          isReset: true,
          channel: 0,
          layer: r.layer,
          seq: i,
          ratio: 1
        });
      }
    }
    const seqOffset = speedRanges.length;
    for (let i = 0; i < scrollRanges.length; i++) {
      const r = scrollRanges[i];
      if (!r.openEnded && r.endTick <= r.startTick) continue;
      const seq = seqOffset + i;
      events.push({
        tick: r.startTick,
        isReset: false,
        channel: 1,
        // scroll
        layer: r.layer,
        seq,
        ratio: r.ratio
      });
      if (!r.openEnded) {
        events.push({
          tick: r.endTick,
          isReset: true,
          channel: 1,
          layer: r.layer,
          seq,
          ratio: 1
        });
      }
    }
    if (events.length === 0) {
      const defaultSeg = {
        startTick: 0,
        endTick: safeHorizonTick,
        startMs: 0,
        endMs: horizonMs,
        speedMult: 1,
        scrollMult: 1,
        effProduct: 1
      };
      return {
        visualSegments: [defaultSeg],
        visualAtTick: () => defaultSeg,
        visualAtMs: () => defaultSeg
      };
    }
    events.sort((a, b) => {
      if (a.tick !== b.tick) return a.tick - b.tick;
      if (a.isReset !== b.isReset) return a.isReset ? -1 : 1;
      return a.seq - b.seq;
    });
    const activeSpeedLayers = /* @__PURE__ */ new Map();
    const activeScrollLayers = /* @__PURE__ */ new Map();
    const computeMultipliers = () => {
      let speedMult = 1;
      for (const st of activeSpeedLayers.values()) {
        speedMult *= st.ratio;
      }
      let scrollMult = 1;
      for (const st of activeScrollLayers.values()) {
        scrollMult *= st.ratio;
      }
      if (speedMult === 0) speedMult = 0;
      if (scrollMult === 0) scrollMult = 0;
      let effProduct = speedMult * scrollMult;
      if (effProduct === 0) effProduct = 0;
      return { speedMult, scrollMult, effProduct };
    };
    const rawSegments = [];
    let maxBoundaryTick = safeHorizonTick;
    for (let i = 0; i < events.length; i++) {
      if (events[i].tick > maxBoundaryTick) maxBoundaryTick = events[i].tick;
    }
    const firstEventTick = events[0].tick;
    if (firstEventTick > 0) {
      rawSegments.push({
        startTick: 0,
        endTick: firstEventTick,
        speedMult: 1,
        scrollMult: 1,
        effProduct: 1
      });
    }
    let idx = 0;
    while (idx < events.length) {
      const tau = events[idx].tick;
      while (idx < events.length && events[idx].tick === tau) {
        const ev = events[idx];
        const map = ev.channel === 0 ? activeSpeedLayers : activeScrollLayers;
        if (ev.isReset) {
          const cur = map.get(ev.layer);
          if (cur && cur.seq === ev.seq) {
            map.delete(ev.layer);
          }
        } else {
          map.set(ev.layer, { seq: ev.seq, ratio: ev.ratio });
        }
        idx++;
      }
      const nextTick = idx < events.length ? events[idx].tick : Math.max(tau, maxBoundaryTick);
      const { speedMult, scrollMult, effProduct } = computeMultipliers();
      if (nextTick > tau || idx === events.length) {
        const endTick = nextTick > tau ? nextTick : tau;
        rawSegments.push({
          startTick: tau,
          endTick,
          speedMult,
          scrollMult,
          effProduct
        });
      }
    }
    const visualSegments = [];
    for (let i = 0; i < rawSegments.length; i++) {
      const seg = rawSegments[i];
      if (seg.endTick <= seg.startTick && i < rawSegments.length - 1) {
        continue;
      }
      if (visualSegments.length > 0) {
        const prev = visualSegments[visualSegments.length - 1];
        if (prev.endTick === seg.startTick && sameSignedVisualValue(prev.speedMult, seg.speedMult) && sameSignedVisualValue(prev.scrollMult, seg.scrollMult) && sameSignedVisualValue(prev.effProduct, seg.effProduct)) {
          prev.endTick = seg.endTick;
          continue;
        }
        if (seg.endTick <= seg.startTick) {
          if (sameSignedVisualValue(prev.speedMult, seg.speedMult) && sameSignedVisualValue(prev.scrollMult, seg.scrollMult) && sameSignedVisualValue(prev.effProduct, seg.effProduct)) {
            continue;
          }
        }
      }
      visualSegments.push({
        startTick: seg.startTick,
        endTick: seg.endTick,
        startMs: 0,
        endMs: 0,
        speedMult: seg.speedMult,
        scrollMult: seg.scrollMult,
        effProduct: seg.effProduct
      });
    }
    if (visualSegments.length === 0) {
      visualSegments.push({
        startTick: 0,
        endTick: maxBoundaryTick,
        startMs: 0,
        endMs: 0,
        speedMult: 1,
        scrollMult: 1,
        effProduct: 1
      });
    } else {
      const last = visualSegments[visualSegments.length - 1];
      if (last.endTick < maxBoundaryTick) {
        last.endTick = maxBoundaryTick;
      }
    }
    for (let i = 0; i < visualSegments.length; i++) {
      const seg = visualSegments[i];
      seg.startMs = tickToMs(seg.startTick);
      seg.endMs = tickToMs(seg.endTick);
    }
    const segCount = visualSegments.length;
    function visualAtTick(tick) {
      if (segCount === 1 || tick < visualSegments[0].startTick) {
        if (tick < visualSegments[0].startTick) {
          return {
            startTick: -Infinity,
            endTick: visualSegments[0].startTick,
            startMs: -Infinity,
            endMs: visualSegments[0].startMs,
            speedMult: 1,
            scrollMult: 1,
            effProduct: 1
          };
        }
        return visualSegments[0];
      }
      let lo2 = 0;
      let hi2 = segCount - 1;
      let ans = 0;
      while (lo2 <= hi2) {
        const mid12 = lo2 + hi2 >>> 1;
        if (visualSegments[mid12].startTick <= tick) {
          ans = mid12;
          lo2 = mid12 + 1;
        } else {
          hi2 = mid12 - 1;
        }
      }
      return visualSegments[ans];
    }
    function visualAtMs(ms2) {
      return visualAtTick(msToTick(ms2));
    }
    return { visualSegments, visualAtTick, visualAtMs };
  }
  function splitWhitespace(line) {
    const out = [];
    const len = line.length;
    let i = 0;
    while (i < len) {
      while (i < len && line.charCodeAt(i) <= 32) i++;
      if (i >= len) break;
      const start = i;
      while (i < len && line.charCodeAt(i) > 32) i++;
      out.push(line.slice(start, i));
    }
    return out;
  }
  function compileChart(chartBody, options = {}) {
    if (typeof chartBody !== "string") {
      throw new TypeError("chartBody must be a string");
    }
    const blindId = typeof options.blindId === "string" ? options.blindId : "";
    const includeJudgeEvents = Boolean(options.includeJudgeEvents);
    const comboBpmOverride = options.comboBpmOverride != null && Number(options.comboBpmOverride) > 0 ? Number(options.comboBpmOverride) : null;
    const rawLines = chartBody.split("\n");
    const rawBpmEvents = [];
    const rawBeatEvents = [];
    const speedRanges = [];
    const scrollRanges = [];
    const groundNotes = [];
    const slaRegions = [];
    const crushNotes = [];
    let maxChartTick = 0;
    let currentParent = null;
    for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
      let line = rawLines[lineIdx];
      const lineLen = line.length;
      if (lineLen === 0) continue;
      if (line.charCodeAt(lineLen - 1) === 13) {
        line = line.slice(0, -1);
        if (line.length === 0) continue;
      }
      const firstCode = line.charCodeAt(0);
      const isIndented = firstCode === 32 || firstCode === 9;
      const tokens = splitWhitespace(line);
      if (tokens.length === 0) continue;
      const cmd = tokens[0];
      const lineNo = lineIdx + 1;
      if (!isIndented) {
        currentParent = null;
        if (cmd === "bpm") {
          if (tokens.length !== 3) {
            throw new SyntaxError(`Line ${lineNo}: invalid bpm syntax "${line}"`);
          }
          const tick = Number(tokens[1]);
          const bpm = Number(tokens[2]);
          if (!Number.isFinite(tick) || !(bpm > 0)) {
            throw new SyntaxError(`Line ${lineNo}: invalid bpm values "${line}"`);
          }
          rawBpmEvents.push({ tick, bpm });
          if (tick > maxChartTick) maxChartTick = tick;
          continue;
        }
        if (cmd === "beat") {
          if (tokens.length !== 3) {
            throw new SyntaxError(`Line ${lineNo}: invalid beat syntax "${line}"`);
          }
          const tick = Number(tokens[1]);
          const slashIdx = tokens[2].indexOf("/");
          if (!Number.isFinite(tick) || slashIdx <= 0) {
            throw new SyntaxError(`Line ${lineNo}: invalid beat values "${line}"`);
          }
          const num = Number(tokens[2].slice(0, slashIdx));
          const den = Number(tokens[2].slice(slashIdx + 1));
          if (!Number.isFinite(num) || !Number.isFinite(den) || num < 0 || den < 0) {
            throw new SyntaxError(`Line ${lineNo}: invalid beat signature "${line}"`);
          }
          rawBeatEvents.push({ tick, num, den });
          if (tick > maxChartTick) maxChartTick = tick;
          continue;
        }
        if (cmd === "speed" || cmd.startsWith("speed:")) {
          if (tokens.length !== 3) {
            throw new SyntaxError(`Line ${lineNo}: invalid speed syntax "${line}"`);
          }
          const layer = cmd === "speed" ? 0 : Number(cmd.slice(6));
          if (!Number.isInteger(layer) || layer < 0) {
            throw new SyntaxError(`Line ${lineNo}: invalid speed layer "${cmd}"`);
          }
          const { startTick, endTick, openEnded } = parseModifierTickOrRange(tokens[1]);
          const ratio = Number(tokens[2]);
          if (!Number.isFinite(ratio)) {
            throw new SyntaxError(`Line ${lineNo}: invalid speed ratio "${line}"`);
          }
          speedRanges.push({
            type: "speed",
            layer,
            startTick,
            endTick,
            openEnded,
            startMs: 0,
            endMs: 0,
            ratio
          });
          if (endTick > maxChartTick) maxChartTick = endTick;
          continue;
        }
        if (cmd === "scroll" || cmd.startsWith("scroll:")) {
          if (tokens.length !== 3) {
            throw new SyntaxError(`Line ${lineNo}: invalid scroll syntax "${line}"`);
          }
          const layer = cmd === "scroll" ? 0 : Number(cmd.slice(7));
          if (!Number.isInteger(layer) || layer < 0) {
            throw new SyntaxError(`Line ${lineNo}: invalid scroll layer "${cmd}"`);
          }
          const { startTick, endTick, openEnded } = parseModifierTickOrRange(tokens[1]);
          const ratio = Number(tokens[2]);
          if (!Number.isFinite(ratio)) {
            throw new SyntaxError(`Line ${lineNo}: invalid scroll ratio "${line}"`);
          }
          scrollRanges.push({
            type: "scroll",
            layer,
            startTick,
            endTick,
            openEnded,
            startMs: 0,
            endMs: 0,
            ratio
          });
          if (endTick > maxChartTick) maxChartTick = endTick;
          continue;
        }
        if (cmd === "tap") {
          if (tokens.length !== 3 && tokens.length !== 5) {
            throw new SyntaxError(`Line ${lineNo}: invalid tap syntax "${line}"`);
          }
          const tick = Number(tokens[1]);
          if (!Number.isFinite(tick)) {
            throw new SyntaxError(`Line ${lineNo}: invalid tap tick "${line}"`);
          }
          const lane = parseLaneSpec(tokens[2]);
          let isEx = false;
          let exDir = null;
          if (tokens.length === 5) {
            if (tokens[3] !== "ex" || !VALID_EX_DIRS.has(tokens[4])) {
              throw new SyntaxError(`Line ${lineNo}: invalid tap ex modifier "${line}"`);
            }
            isEx = true;
            exDir = tokens[4];
          }
          const node = {
            type: "tap",
            tick,
            endTick: tick,
            ms: 0,
            endMs: 0,
            l: lane.l,
            r: lane.r,
            w: lane.w,
            center: lane.center,
            isEx,
            exDir,
            children: []
          };
          groundNotes.push(node);
          currentParent = node;
          if (tick > maxChartTick) maxChartTick = tick;
          continue;
        }
        if (cmd === "flick") {
          if (tokens.length !== 3 && tokens.length !== 5) {
            throw new SyntaxError(`Line ${lineNo}: invalid flick syntax "${line}"`);
          }
          const tick = Number(tokens[1]);
          if (!Number.isFinite(tick)) {
            throw new SyntaxError(`Line ${lineNo}: invalid flick tick "${line}"`);
          }
          const lane = parseLaneSpec(tokens[2]);
          let isEx = false;
          let exDir = null;
          if (tokens.length === 5) {
            if (tokens[3] !== "ex" || !VALID_EX_DIRS.has(tokens[4])) {
              throw new SyntaxError(`Line ${lineNo}: invalid flick ex modifier "${line}"`);
            }
            isEx = true;
            exDir = tokens[4];
          }
          const node = {
            type: "flick",
            tick,
            endTick: tick,
            ms: 0,
            endMs: 0,
            l: lane.l,
            r: lane.r,
            w: lane.w,
            center: lane.center,
            isEx,
            exDir,
            children: []
          };
          groundNotes.push(node);
          currentParent = node;
          if (tick > maxChartTick) maxChartTick = tick;
          continue;
        }
        if (cmd === "mine") {
          if (tokens.length !== 3) {
            throw new SyntaxError(`Line ${lineNo}: invalid mine syntax "${line}"`);
          }
          const tick = Number(tokens[1]);
          if (!Number.isFinite(tick)) {
            throw new SyntaxError(`Line ${lineNo}: invalid mine tick "${line}"`);
          }
          const lane = parseLaneSpec(tokens[2]);
          const node = {
            type: "mine",
            tick,
            endTick: tick,
            ms: 0,
            endMs: 0,
            l: lane.l,
            r: lane.r,
            w: lane.w,
            center: lane.center,
            children: []
          };
          groundNotes.push(node);
          currentParent = node;
          if (tick > maxChartTick) maxChartTick = tick;
          continue;
        }
        if (cmd === "hold") {
          if (tokens.length !== 3 && tokens.length !== 5) {
            throw new SyntaxError(`Line ${lineNo}: invalid hold syntax "${line}"`);
          }
          const { startTick, endTick } = parseTickRange(tokens[1]);
          const lane = parseLaneSpec(tokens[2]);
          let isEx = false;
          let exDir = null;
          if (tokens.length === 5) {
            if (tokens[3] !== "ex" || !VALID_EX_DIRS.has(tokens[4])) {
              throw new SyntaxError(`Line ${lineNo}: invalid hold ex modifier "${line}"`);
            }
            isEx = true;
            exDir = tokens[4];
          }
          const node = {
            type: "hold",
            startTick,
            endTick,
            startMs: 0,
            endMs: 0,
            l: lane.l,
            r: lane.r,
            w: lane.w,
            center: lane.center,
            isEx,
            exDir,
            holdTicksCount: 0,
            children: []
          };
          groundNotes.push(node);
          currentParent = node;
          if (endTick > maxChartTick) maxChartTick = endTick;
          continue;
        }
        if (cmd === "slide") {
          if (tokens.length < 6) {
            throw new SyntaxError(`Line ${lineNo}: invalid slide syntax "${line}"`);
          }
          const startTick = Number(tokens[1]);
          if (!Number.isFinite(startTick)) {
            throw new SyntaxError(`Line ${lineNo}: invalid slide startTick "${line}"`);
          }
          const headLane = parseLaneSpec(tokens[2]);
          let cursor = 3;
          let isEx = false;
          let exDir = null;
          if (tokens[cursor] === "ex") {
            if (!VALID_EX_DIRS.has(tokens[cursor + 1])) {
              throw new SyntaxError(`Line ${lineNo}: invalid slide ex dir "${line}"`);
            }
            isEx = true;
            exDir = tokens[cursor + 1];
            cursor += 2;
          }
          const points = [
            {
              tick: startTick,
              ms: 0,
              l: headLane.l,
              r: headLane.r,
              w: headLane.w,
              center: headLane.center,
              h: 0,
              join: "sharp",
              joinType: "head"
            }
          ];
          while (cursor < tokens.length) {
            const joinTok = tokens[cursor];
            if (joinTok !== "->" && joinTok !== "~>" || cursor + 2 >= tokens.length) {
              throw new SyntaxError(`Line ${lineNo}: invalid slide segment at "${joinTok}" in "${line}"`);
            }
            const ptTick = Number(tokens[cursor + 1]);
            if (!Number.isFinite(ptTick)) {
              throw new SyntaxError(`Line ${lineNo}: invalid slide point tick in "${line}"`);
            }
            const ptLane = parseLaneSpec(tokens[cursor + 2]);
            const jt = joinTok === "->" ? "sharp" : "curve";
            points.push({
              tick: ptTick,
              ms: 0,
              l: ptLane.l,
              r: ptLane.r,
              w: ptLane.w,
              center: ptLane.center,
              h: 0,
              join: jt,
              joinType: jt
            });
            cursor += 3;
          }
          if (points.length < 2) {
            throw new SyntaxError(`Line ${lineNo}: slide requires at least 2 control points "${line}"`);
          }
          const endTick = points[points.length - 1].tick;
          const node = {
            type: "slide",
            startTick,
            endTick,
            startMs: 0,
            endMs: 0,
            isEx,
            exDir,
            points,
            slideTicksCount: 0,
            children: []
          };
          groundNotes.push(node);
          currentParent = node;
          if (endTick > maxChartTick) maxChartTick = endTick;
          continue;
        }
        if (cmd === "sla") {
          if (tokens.length !== 4) {
            throw new SyntaxError(`Line ${lineNo}: invalid sla syntax "${line}"`);
          }
          const { startTick, endTick } = parseTickRange(tokens[1]);
          const lane = parseLaneSpec(tokens[2]);
          const flag = Number(tokens[3]);
          if (!Number.isFinite(flag)) {
            throw new SyntaxError(`Line ${lineNo}: invalid sla flag "${line}"`);
          }
          slaRegions.push({
            type: "sla",
            startTick,
            endTick,
            startMs: 0,
            endMs: 0,
            l: lane.l,
            r: lane.r,
            w: lane.w,
            center: lane.center,
            flag
          });
          if (endTick > maxChartTick) maxChartTick = endTick;
          continue;
        }
        if (cmd === "crush") {
          if (tokens.length < 8) {
            throw new SyntaxError(`Line ${lineNo}: invalid crush syntax "${line}"`);
          }
          const startTick = Number(tokens[1]);
          if (!Number.isFinite(startTick)) {
            throw new SyntaxError(`Line ${lineNo}: invalid crush startTick "${line}"`);
          }
          const headLane = parseLaneSpec(tokens[2]);
          const h1 = parseHeightToken(tokens[3]);
          let cursor = 4;
          let every = null;
          let lineNone = false;
          let color = null;
          while (cursor < tokens.length && tokens[cursor] !== "->" && tokens[cursor] !== "~>") {
            const tok = tokens[cursor];
            if (tok === "every") {
              every = Number(tokens[cursor + 1]);
              if (!Number.isFinite(every) || every < 0) {
                throw new SyntaxError(`Line ${lineNo}: invalid crush every step "${line}"`);
              }
              cursor += 2;
            } else if (tok === "none") {
              lineNone = true;
              cursor += 1;
            } else if (VALID_COLORS.has(tok)) {
              color = tok;
              cursor += 1;
            } else {
              throw new SyntaxError(`Line ${lineNo}: unrecognized crush modifier "${tok}" in "${line}"`);
            }
          }
          const points = [
            {
              tick: startTick,
              ms: 0,
              l: headLane.l,
              r: headLane.r,
              w: headLane.w,
              center: headLane.center,
              h: h1,
              join: "sharp",
              joinType: "head"
            }
          ];
          while (cursor < tokens.length) {
            const joinTok = tokens[cursor];
            if (joinTok !== "->" && joinTok !== "~>" || cursor + 3 >= tokens.length) {
              throw new SyntaxError(`Line ${lineNo}: invalid crush segment at "${joinTok}" in "${line}"`);
            }
            const ptTick = Number(tokens[cursor + 1]);
            if (!Number.isFinite(ptTick)) {
              throw new SyntaxError(`Line ${lineNo}: invalid crush point tick "${line}"`);
            }
            const ptLane = parseLaneSpec(tokens[cursor + 2]);
            const ptH = parseHeightToken(tokens[cursor + 3]);
            const jt = joinTok === "->" ? "sharp" : "curve";
            points.push({
              tick: ptTick,
              ms: 0,
              l: ptLane.l,
              r: ptLane.r,
              w: ptLane.w,
              center: ptLane.center,
              h: ptH,
              join: jt,
              joinType: jt
            });
            cursor += 4;
          }
          if (points.length < 2) {
            throw new SyntaxError(`Line ${lineNo}: crush requires at least 2 points "${line}"`);
          }
          const endTick = points[points.length - 1].tick;
          crushNotes.push({
            type: "crush",
            startTick,
            endTick,
            startMs: 0,
            endMs: 0,
            every,
            lineNone,
            color,
            points,
            judgeCount: 0
          });
          if (endTick > maxChartTick) maxChartTick = endTick;
          continue;
        }
        throw new SyntaxError(`Line ${lineNo}: unrecognized top-level instruction "${cmd}" in "${line}"`);
      }
      if (!currentParent) {
        throw new SyntaxError(`Line ${lineNo}: indented "${cmd}" without preceding ground parent note`);
      }
      if (cmd === "air") {
        if (tokens.length !== 2 && tokens.length !== 3) {
          throw new SyntaxError(`Line ${lineNo}: invalid air syntax "${line}"`);
        }
        const dir3 = tokens[1];
        if (!VALID_AIR_DIRS.has(dir3)) {
          throw new SyntaxError(`Line ${lineNo}: invalid air direction "${dir3}"`);
        }
        let color = null;
        if (tokens.length === 3) {
          if (!VALID_COLORS.has(tokens[2])) {
            throw new SyntaxError(`Line ${lineNo}: invalid air color "${tokens[2]}"`);
          }
          color = tokens[2];
        }
        currentParent.children.push({
          type: "air",
          dir: dir3,
          color,
          tick: currentParent.endTick,
          ms: 0
        });
        continue;
      }
      if (cmd === "airhold") {
        let cursor = 1;
        let color = null;
        if (cursor < tokens.length && VALID_COLORS.has(tokens[cursor])) {
          color = tokens[cursor];
          cursor++;
        }
        const joinTok = tokens[cursor];
        if (joinTok !== "->" && joinTok !== "~>" || cursor + 2 !== tokens.length) {
          throw new SyntaxError(`Line ${lineNo}: invalid airhold syntax "${line}"`);
        }
        const endTick = Number(tokens[cursor + 1]);
        if (!Number.isFinite(endTick)) {
          throw new SyntaxError(`Line ${lineNo}: invalid airhold endTick "${line}"`);
        }
        currentParent.children.push({
          type: "airhold",
          color,
          joinType: joinTok === "->" ? "sharp" : "curve",
          startTick: 0,
          endTick,
          startMs: 0,
          endMs: 0,
          judgeCount: 0
        });
        if (endTick > maxChartTick) maxChartTick = endTick;
        continue;
      }
      if (cmd === "airslide") {
        if (tokens.length < 6) {
          throw new SyntaxError(`Line ${lineNo}: invalid airslide syntax "${line}"`);
        }
        const h1 = parseHeightToken(tokens[1]);
        let cursor = 2;
        let color = null;
        if (cursor < tokens.length && VALID_COLORS.has(tokens[cursor])) {
          color = tokens[cursor];
          cursor++;
        }
        const segments = [];
        while (cursor < tokens.length) {
          const joinTok = tokens[cursor];
          if (joinTok !== "->" && joinTok !== "~>" || cursor + 3 >= tokens.length) {
            throw new SyntaxError(`Line ${lineNo}: invalid airslide segment at "${joinTok}" in "${line}"`);
          }
          const ptTick = Number(tokens[cursor + 1]);
          if (!Number.isFinite(ptTick)) {
            throw new SyntaxError(`Line ${lineNo}: invalid airslide tick "${line}"`);
          }
          const ptLane = parseLaneSpec(tokens[cursor + 2]);
          const ptH = parseHeightToken(tokens[cursor + 3]);
          const jt = joinTok === "->" ? "sharp" : "curve";
          segments.push({
            tick: ptTick,
            ms: 0,
            l: ptLane.l,
            r: ptLane.r,
            w: ptLane.w,
            center: ptLane.center,
            h: ptH,
            join: jt,
            joinType: jt
          });
          cursor += 4;
        }
        if (segments.length === 0) {
          throw new SyntaxError(`Line ${lineNo}: airslide requires at least 1 target point "${line}"`);
        }
        const endTick = segments[segments.length - 1].tick;
        currentParent.children.push({
          type: "airslide",
          startTick: 0,
          endTick,
          startMs: 0,
          endMs: 0,
          startHeight: h1,
          color,
          points: [],
          rawSegments: segments,
          judgeCount: 0
        });
        if (endTick > maxChartTick) maxChartTick = endTick;
        continue;
      }
      throw new SyntaxError(`Line ${lineNo}: unrecognized indented instruction "${cmd}" in "${line}"`);
    }
    const { bpmSegments, bpmAt, tickToMs, msToTick } = buildBpmTimeline(rawBpmEvents);
    const { beatEvents, measures, tickToMeasure } = buildMeasureTable(
      rawBeatEvents,
      maxChartTick,
      tickToMs
    );
    const stepAtTick = comboBpmOverride !== null ? () => comboStepForBpm(comboBpmOverride) : (tick) => comboStepForBpm(bpmAt(tick));
    for (let i = 0; i < speedRanges.length; i++) {
      const ev = speedRanges[i];
      ev.startMs = tickToMs(ev.startTick);
      ev.endMs = tickToMs(ev.endTick);
    }
    for (let i = 0; i < scrollRanges.length; i++) {
      const ev = scrollRanges[i];
      ev.startMs = tickToMs(ev.startTick);
      ev.endMs = tickToMs(ev.endTick);
    }
    for (let i = 0; i < slaRegions.length; i++) {
      const s = slaRegions[i];
      s.startMs = tickToMs(s.startTick);
      s.endMs = tickToMs(s.endTick);
    }
    const normalizedSpeedEvents = buildNormalizedSpeedTransitions(speedRanges, scrollRanges);
    let comboTap = 0;
    let comboHold = 0;
    let comboSlide = 0;
    let comboAir = 0;
    let comboFlick = 0;
    const detailCounts = {
      plainTaps: 0,
      exTaps: 0,
      mines: 0,
      holdHeads: 0,
      holdBodyAndTailTicks: 0,
      slideHeads: 0,
      slideBodyRelayAndTailTicks: 0,
      flicks: 0,
      airSlashes: 0,
      airHoldTicks: 0,
      airSlideTicks: 0,
      crushTraceLines: 0,
      crushJudgeParticles: 0
    };
    const judgeEvents = includeJudgeEvents ? [] : null;
    let firstJudgeTick = Infinity;
    let lastJudgeTick = 0;
    const markJudgeTick = (t) => {
      if (t < firstJudgeTick) firstJudgeTick = t;
      if (t > lastJudgeTick) lastJudgeTick = t;
    };
    const irNotes = [];
    const rawJudgments = [];
    const emitJudgment = (origNoteId, ordinal, tick, ms2, role, kind, l, r, height, canRedJustice) => {
      rawJudgments.push({
        id: 0,
        noteId: origNoteId,
        ordinal,
        tick,
        ms: ms2,
        role,
        kind,
        l,
        r,
        w: r - l + 1,
        center: (l + r) * 0.5,
        height,
        canRedJustice
      });
    };
    function collectGroundSpanTicks(a, b, outTicks) {
      let t = a;
      while (true) {
        const st = stepAtTick(t);
        const next = t + st;
        if (next < b) {
          outTicks.push(next);
          t = next;
        } else {
          break;
        }
      }
      outTicks.push(b);
    }
    function evalAirSegmentTicks(a, b, isCurveEnd, outTicks) {
      let t = a;
      let count = 0;
      let stepNum = 0;
      while (true) {
        const st = stepAtTick(t);
        const next = t + st;
        stepNum++;
        const limit = isCurveEnd ? b - st : b - 1;
        if (next <= limit) {
          if (stepNum > 1) {
            count++;
            if (outTicks) outTicks.push(next);
          }
          t = next;
        } else {
          break;
        }
      }
      if (!isCurveEnd) {
        count++;
        if (outTicks) outTicks.push(b);
      }
      return count;
    }
    const reusableTicks = [];
    for (let i = 0; i < groundNotes.length; i++) {
      const g = groundNotes[i];
      const hasChildren = g.children.length > 0;
      const parentOrigId = irNotes.length;
      if (g.type === "tap") {
        const ms2 = tickToMs(g.tick);
        g.ms = ms2;
        g.endMs = ms2;
        g.comboCount = 1;
        g.visualOnly = false;
        g.requiresContact = true;
        const canRedJ = !g.isEx;
        comboTap++;
        detailCounts.plainTaps++;
        if (g.isEx) detailCounts.exTaps++;
        markJudgeTick(g.tick);
        emitJudgment(parentOrigId, 0, g.tick, ms2, "head", "tap", g.l, g.r, 0, canRedJ);
        if (judgeEvents) {
          judgeEvents.push({
            tick: g.tick,
            ms: ms2,
            category: "tap",
            kind: g.isEx ? "extap" : "tap",
            l: g.l,
            r: g.r
          });
        }
        irNotes.push({
          id: parentOrigId,
          kind: "tap",
          isEx: g.isEx,
          exDir: g.exDir,
          canRedJustice: canRedJ,
          tick: g.tick,
          ms: ms2,
          endTick: g.tick,
          endMs: ms2,
          l: g.l,
          r: g.r,
          w: g.w,
          center: g.center,
          airDir: null,
          height: 0,
          color: null,
          parentId: null,
          nodes: null,
          comboCount: 1,
          visualOnly: false,
          requiresContact: true
        });
      } else if (g.type === "mine") {
        const ms2 = tickToMs(g.tick);
        g.ms = ms2;
        g.endMs = ms2;
        g.comboCount = 1;
        g.visualOnly = false;
        g.requiresContact = false;
        comboTap++;
        detailCounts.mines++;
        markJudgeTick(g.tick);
        emitJudgment(parentOrigId, 0, g.tick, ms2, "avoidance", "mine", g.l, g.r, 0, false);
        if (judgeEvents) {
          judgeEvents.push({
            tick: g.tick,
            ms: ms2,
            category: "tap",
            kind: "mine",
            l: g.l,
            r: g.r
          });
        }
        irNotes.push({
          id: parentOrigId,
          kind: "mine",
          isEx: true,
          exDir: null,
          canRedJustice: false,
          tick: g.tick,
          ms: ms2,
          endTick: g.tick,
          endMs: ms2,
          l: g.l,
          r: g.r,
          w: g.w,
          center: g.center,
          airDir: null,
          height: 0,
          color: null,
          parentId: null,
          nodes: null,
          comboCount: 1,
          visualOnly: false,
          requiresContact: false
        });
      } else if (g.type === "flick") {
        const ms2 = tickToMs(g.tick);
        g.ms = ms2;
        g.endMs = ms2;
        g.comboCount = 1;
        g.visualOnly = false;
        g.requiresContact = true;
        comboFlick++;
        detailCounts.flicks++;
        markJudgeTick(g.tick);
        emitJudgment(parentOrigId, 0, g.tick, ms2, "head", "flick", g.l, g.r, 0, false);
        if (judgeEvents) {
          judgeEvents.push({
            tick: g.tick,
            ms: ms2,
            category: "flick",
            kind: "flick",
            l: g.l,
            r: g.r
          });
        }
        irNotes.push({
          id: parentOrigId,
          kind: "flick",
          isEx: g.isEx,
          exDir: g.exDir,
          canRedJustice: false,
          tick: g.tick,
          ms: ms2,
          endTick: g.tick,
          endMs: ms2,
          l: g.l,
          r: g.r,
          w: g.w,
          center: g.center,
          airDir: null,
          height: 0,
          color: null,
          parentId: null,
          nodes: null,
          comboCount: 1,
          visualOnly: false,
          requiresContact: true
        });
      } else if (g.type === "hold") {
        g.startMs = tickToMs(g.startTick);
        g.endMs = tickToMs(g.endTick);
        const headCanRedJ = !g.isEx;
        comboTap++;
        detailCounts.holdHeads++;
        if (g.isEx) detailCounts.exTaps++;
        markJudgeTick(g.startTick);
        emitJudgment(parentOrigId, 0, g.startTick, g.startMs, "head", "hold", g.l, g.r, 0, headCanRedJ);
        if (judgeEvents) {
          judgeEvents.push({
            tick: g.startTick,
            ms: g.startMs,
            category: "tap",
            kind: g.isEx ? "exhold_head" : "hold_head",
            l: g.l,
            r: g.r
          });
        }
        reusableTicks.length = 0;
        collectGroundSpanTicks(g.startTick, g.endTick, reusableTicks);
        const endSt = stepAtTick(g.endTick > g.startTick ? g.endTick - 1 : g.startTick);
        const cutoff = hasChildren ? g.endTick - endSt : Infinity;
        let hCount = 0;
        for (let k = 0; k < reusableTicks.length; k++) {
          const tk = reusableTicks[k];
          if (tk <= cutoff) {
            hCount++;
            const tkMs = tk === g.endTick ? g.endMs : tickToMs(tk);
            markJudgeTick(tk);
            emitJudgment(parentOrigId, hCount, tk, tkMs, "tick", "hold", g.l, g.r, 0, false);
            if (judgeEvents) {
              judgeEvents.push({
                tick: tk,
                ms: tkMs,
                category: "hold",
                kind: "hold_tick",
                l: g.l,
                r: g.r
              });
            }
          }
        }
        g.holdTicksCount = hCount;
        g.comboCount = 1 + hCount;
        g.visualOnly = false;
        g.requiresContact = true;
        comboHold += hCount;
        detailCounts.holdBodyAndTailTicks += hCount;
        irNotes.push({
          id: parentOrigId,
          kind: "hold",
          isEx: g.isEx,
          exDir: g.exDir,
          canRedJustice: headCanRedJ,
          tick: g.startTick,
          ms: g.startMs,
          endTick: g.endTick,
          endMs: g.endMs,
          l: g.l,
          r: g.r,
          w: g.w,
          center: g.center,
          airDir: null,
          height: 0,
          color: null,
          parentId: null,
          nodes: null,
          comboCount: 1 + hCount,
          visualOnly: false,
          requiresContact: true
        });
      } else if (g.type === "slide") {
        const pts = g.points;
        for (let p = 0; p < pts.length; p++) {
          pts[p].ms = tickToMs(pts[p].tick);
        }
        g.startMs = pts[0].ms;
        g.endMs = pts[pts.length - 1].ms;
        const headCanRedJ = !g.isEx;
        comboTap++;
        detailCounts.slideHeads++;
        if (g.isEx) detailCounts.exTaps++;
        markJudgeTick(g.startTick);
        emitJudgment(
          parentOrigId,
          0,
          g.startTick,
          g.startMs,
          "head",
          "slide",
          pts[0].l,
          pts[0].r,
          0,
          headCanRedJ
        );
        if (judgeEvents) {
          judgeEvents.push({
            tick: g.startTick,
            ms: g.startMs,
            category: "tap",
            kind: g.isEx ? "exslide_head" : "slide_head",
            l: pts[0].l,
            r: pts[0].r
          });
        }
        reusableTicks.length = 0;
        let segStart = g.startTick;
        let lastSegStart = g.startTick;
        for (let p = 1; p < pts.length; p++) {
          if (pts[p].joinType === "sharp" || p === pts.length - 1) {
            lastSegStart = segStart;
            collectGroundSpanTicks(segStart, pts[p].tick, reusableTicks);
            segStart = pts[p].tick;
          }
        }
        const endSt = stepAtTick(g.endTick > lastSegStart ? g.endTick - 1 : lastSegStart);
        const cutoff = hasChildren ? g.endTick - endSt : Infinity;
        let sCount = 0;
        for (let k = 0; k < reusableTicks.length; k++) {
          const tk = reusableTicks[k];
          if (tk <= cutoff) {
            sCount++;
            const tkMs = tk === g.endTick ? g.endMs : tickToMs(tk);
            const geo = evalPathAtTickInto(pts, tk, 0, _sharedGeo);
            markJudgeTick(tk);
            emitJudgment(parentOrigId, sCount, tk, tkMs, "tick", "slide", geo.l, geo.r, 0, false);
            if (judgeEvents) {
              judgeEvents.push({
                tick: tk,
                ms: tkMs,
                category: "slide",
                kind: "slide_tick",
                l: geo.l,
                r: geo.r
              });
            }
          }
        }
        g.slideTicksCount = sCount;
        g.comboCount = 1 + sCount;
        g.visualOnly = false;
        g.requiresContact = true;
        comboSlide += sCount;
        detailCounts.slideBodyRelayAndTailTicks += sCount;
        irNotes.push({
          id: parentOrigId,
          kind: "slide",
          isEx: g.isEx,
          exDir: g.exDir,
          canRedJustice: headCanRedJ,
          tick: g.startTick,
          ms: g.startMs,
          endTick: g.endTick,
          endMs: g.endMs,
          l: pts[0].l,
          r: pts[0].r,
          w: pts[0].w,
          center: pts[0].center,
          airDir: null,
          height: 0,
          color: null,
          parentId: null,
          nodes: pts,
          comboCount: 1 + sCount,
          visualOnly: false,
          requiresContact: true
        });
      }
      if (hasChildren) {
        let curTick = g.endTick;
        let curLane = g.type === "slide" ? g.points[g.points.length - 1] : { l: g.l, r: g.r, w: g.w, center: g.center };
        let airChainStarted = false;
        let prevChildOrigId = parentOrigId;
        for (let c = 0; c < g.children.length; c++) {
          const child = g.children[c];
          const childOrigId = irNotes.length;
          if (child.type === "air") {
            child.tick = g.endTick;
            child.ms = g.endMs;
            child.l = curLane.l;
            child.r = curLane.r;
            child.w = curLane.w;
            child.center = curLane.center;
            child.comboCount = 1;
            child.visualOnly = false;
            child.requiresContact = true;
            comboAir++;
            detailCounts.airSlashes++;
            markJudgeTick(child.tick);
            emitJudgment(childOrigId, 0, child.tick, child.ms, "wave", "air", curLane.l, curLane.r, 4, false);
            if (judgeEvents) {
              judgeEvents.push({
                tick: child.tick,
                ms: child.ms,
                category: "air",
                kind: "air",
                l: curLane.l,
                r: curLane.r
              });
            }
            irNotes.push({
              id: childOrigId,
              kind: "air",
              isEx: true,
              exDir: null,
              canRedJustice: false,
              tick: child.tick,
              ms: child.ms,
              endTick: child.tick,
              endMs: child.ms,
              l: curLane.l,
              r: curLane.r,
              w: curLane.w,
              center: curLane.center,
              airDir: child.dir,
              height: 4,
              color: child.color,
              parentId: parentOrigId,
              nodes: null,
              comboCount: 1,
              visualOnly: false,
              requiresContact: true
            });
          } else if (child.type === "airhold") {
            child.startTick = curTick;
            child.startMs = tickToMs(curTick);
            child.endMs = tickToMs(child.endTick);
            child.l = curLane.l;
            child.r = curLane.r;
            child.w = curLane.w;
            child.center = curLane.center;
            let ahCount = 0;
            if (!airChainStarted) {
              airChainStarted = true;
              emitJudgment(childOrigId, ahCount, curTick, child.startMs, "wave", "airhold", curLane.l, curLane.r, 5, false);
              ahCount += 1;
              markJudgeTick(curTick);
              if (judgeEvents) {
                judgeEvents.push({
                  tick: curTick,
                  ms: child.startMs,
                  category: "air",
                  kind: "airhold_start",
                  l: curLane.l,
                  r: curLane.r
                });
              }
            }
            reusableTicks.length = 0;
            const segAdded = evalAirSegmentTicks(
              curTick,
              child.endTick,
              child.joinType === "curve",
              reusableTicks
            );
            for (let k = 0; k < reusableTicks.length; k++) {
              const tk = reusableTicks[k];
              const tkMs = tk === child.endTick ? child.endMs : tickToMs(tk);
              markJudgeTick(tk);
              emitJudgment(childOrigId, ahCount + k, tk, tkMs, "tick", "airhold", curLane.l, curLane.r, 5, false);
              if (judgeEvents) {
                judgeEvents.push({
                  tick: tk,
                  ms: tkMs,
                  category: "air",
                  kind: "airhold_tick",
                  l: curLane.l,
                  r: curLane.r
                });
              }
            }
            ahCount += segAdded;
            markJudgeTick(child.endTick);
            child.judgeCount = ahCount;
            child.comboCount = ahCount;
            child.visualOnly = false;
            child.requiresContact = true;
            comboAir += ahCount;
            detailCounts.airHoldTicks += ahCount;
            irNotes.push({
              id: childOrigId,
              kind: "airhold",
              isEx: true,
              exDir: null,
              canRedJustice: false,
              tick: child.startTick,
              ms: child.startMs,
              endTick: child.endTick,
              endMs: child.endMs,
              l: curLane.l,
              r: curLane.r,
              w: curLane.w,
              center: curLane.center,
              airDir: null,
              height: 5,
              color: child.color,
              parentId: prevChildOrigId,
              nodes: null,
              comboCount: ahCount,
              visualOnly: false,
              requiresContact: true
            });
            curTick = child.endTick;
            prevChildOrigId = childOrigId;
          } else if (child.type === "airslide") {
            child.startTick = curTick;
            child.startMs = tickToMs(curTick);
            child.endMs = tickToMs(child.endTick);
            const rawSegs = child.rawSegments;
            const pts = [
              {
                tick: curTick,
                ms: child.startMs,
                l: curLane.l,
                r: curLane.r,
                w: curLane.w,
                center: curLane.center,
                h: child.startHeight,
                join: "sharp",
                joinType: "head"
              }
            ];
            for (let sIdx = 0; sIdx < rawSegs.length; sIdx++) {
              const seg = rawSegs[sIdx];
              seg.ms = tickToMs(seg.tick);
              pts.push(seg);
            }
            child.points = pts;
            delete child.rawSegments;
            let asCount = 0;
            if (!airChainStarted) {
              airChainStarted = true;
              emitJudgment(
                childOrigId,
                asCount,
                curTick,
                child.startMs,
                "wave",
                "airslide",
                curLane.l,
                curLane.r,
                child.startHeight,
                false
              );
              asCount += 1;
              markJudgeTick(curTick);
              if (judgeEvents) {
                judgeEvents.push({
                  tick: curTick,
                  ms: child.startMs,
                  category: "air",
                  kind: "airslide_start",
                  l: curLane.l,
                  r: curLane.r
                });
              }
            }
            let segStart = curTick;
            for (let p = 1; p < pts.length; p++) {
              if (pts[p].joinType === "sharp" || p === pts.length - 1) {
                const isCurveEnd = pts[p].joinType === "curve";
                reusableTicks.length = 0;
                const segAdded = evalAirSegmentTicks(
                  segStart,
                  pts[p].tick,
                  isCurveEnd,
                  reusableTicks
                );
                for (let k = 0; k < reusableTicks.length; k++) {
                  const tk = reusableTicks[k];
                  const tkMs = tk === child.endTick ? child.endMs : tickToMs(tk);
                  const geo = evalPathAtTickInto(pts, tk, child.startHeight, _sharedGeo);
                  markJudgeTick(tk);
                  emitJudgment(
                    childOrigId,
                    asCount + k,
                    tk,
                    tkMs,
                    "tick",
                    "airslide",
                    geo.l,
                    geo.r,
                    geo.height,
                    false
                  );
                  if (judgeEvents) {
                    judgeEvents.push({
                      tick: tk,
                      ms: tkMs,
                      category: "air",
                      kind: "airslide_tick",
                      l: geo.l,
                      r: geo.r
                    });
                  }
                }
                asCount += segAdded;
                segStart = pts[p].tick;
              }
            }
            markJudgeTick(child.endTick);
            child.judgeCount = asCount;
            child.comboCount = asCount;
            child.visualOnly = false;
            child.requiresContact = true;
            comboAir += asCount;
            detailCounts.airSlideTicks += asCount;
            irNotes.push({
              id: childOrigId,
              kind: "airslide",
              isEx: true,
              exDir: null,
              canRedJustice: false,
              tick: child.startTick,
              ms: child.startMs,
              endTick: child.endTick,
              endMs: child.endMs,
              l: curLane.l,
              r: curLane.r,
              w: curLane.w,
              center: curLane.center,
              airDir: null,
              height: child.startHeight,
              color: child.color,
              parentId: prevChildOrigId,
              nodes: pts,
              comboCount: asCount,
              visualOnly: false,
              requiresContact: true
            });
            curTick = child.endTick;
            curLane = pts[pts.length - 1];
            prevChildOrigId = childOrigId;
          }
        }
      }
    }
    for (let i = 0; i < crushNotes.length; i++) {
      const cr = crushNotes[i];
      const pts = cr.points;
      for (let p = 0; p < pts.length; p++) {
        pts[p].ms = tickToMs(pts[p].tick);
      }
      cr.startMs = pts[0].ms;
      cr.endMs = pts[pts.length - 1].ms;
      const crOrigId = irNotes.length;
      if (cr.every !== null && cr.every > 0) {
        const span = cr.endTick - cr.startTick;
        if (span < 0) {
          throw new SyntaxError(`Invalid negative crush span ${cr.startTick}..${cr.endTick}`);
        }
        let pCount = 0;
        for (let tk = cr.startTick; tk <= cr.endTick; tk += cr.every) {
          const tkMs = tk === cr.startTick ? cr.startMs : tk === cr.endTick ? cr.endMs : tickToMs(tk);
          const geo = evalPathAtTickInto(pts, tk, pts[0].h, _sharedGeo);
          markJudgeTick(tk);
          emitJudgment(crOrigId, pCount, tk, tkMs, "particle", "crush", geo.l, geo.r, geo.height, false);
          if (judgeEvents) {
            judgeEvents.push({
              tick: tk,
              ms: tkMs,
              category: "air",
              kind: "crush_particle",
              l: geo.l,
              r: geo.r
            });
          }
          pCount++;
        }
        cr.judgeCount = pCount;
        cr.comboCount = pCount;
        cr.visualOnly = pCount === 0;
        cr.requiresContact = pCount > 0;
        comboAir += pCount;
        detailCounts.crushJudgeParticles += pCount;
      } else {
        cr.judgeCount = 0;
        cr.comboCount = 0;
        cr.visualOnly = true;
        cr.requiresContact = false;
        detailCounts.crushTraceLines++;
      }
      irNotes.push({
        id: crOrigId,
        kind: "crush",
        isEx: true,
        exDir: null,
        canRedJustice: false,
        tick: cr.startTick,
        ms: cr.startMs,
        endTick: cr.endTick,
        endMs: cr.endMs,
        l: pts[0].l,
        r: pts[0].r,
        w: pts[0].w,
        center: pts[0].center,
        airDir: null,
        height: pts[0].h,
        color: cr.color,
        every: cr.every,
        lineNone: cr.lineNone,
        parentId: null,
        nodes: pts,
        comboCount: cr.comboCount,
        visualOnly: cr.visualOnly,
        requiresContact: cr.requiresContact
      });
    }
    const noteLen = irNotes.length;
    const origToSortedId = new Int32Array(noteLen);
    irNotes.sort((a, b) => a.ms !== b.ms ? a.ms - b.ms : a.id - b.id);
    for (let i = 0; i < noteLen; i++) {
      const n = irNotes[i];
      origToSortedId[n.id] = i;
      n.id = i;
    }
    for (let i = 0; i < noteLen; i++) {
      const n = irNotes[i];
      if (n.parentId !== null) {
        n.parentId = origToSortedId[n.parentId];
      }
    }
    for (let i = 0; i < rawJudgments.length; i++) {
      const j = rawJudgments[i];
      j.noteId = origToSortedId[j.noteId];
    }
    rawJudgments.sort((a, b) => {
      if (a.ms !== b.ms) return a.ms - b.ms;
      if (a.tick !== b.tick) return a.tick - b.tick;
      if (a.noteId !== b.noteId) return a.noteId - b.noteId;
      return a.ordinal - b.ordinal;
    });
    const rowsPerNote = new Int32Array(irNotes.length);
    for (let i = 0; i < rawJudgments.length; i++) {
      const j = rawJudgments[i];
      j.id = i;
      rowsPerNote[j.noteId]++;
    }
    const totalCombo = comboTap + comboHold + comboSlide + comboAir + comboFlick;
    if (rawJudgments.length !== totalCombo) {
      throw new Error(
        `Lexer invariant violation: judgments.length (${rawJudgments.length}) !== totalCombo (${totalCombo})`
      );
    }
    for (let i = 0; i < irNotes.length; i++) {
      if (rowsPerNote[i] !== irNotes[i].comboCount) {
        throw new Error(
          `Lexer invariant violation on note[${i}] (${irNotes[i].kind}): judgment rows (${rowsPerNote[i]}) !== comboCount (${irNotes[i].comboCount})`
        );
      }
    }
    if (options.rejectEmptyCombo === true && totalCombo === 0) {
      throw new Error("EMPTY: chart has zero totalCombo (N=0)");
    }
    if (judgeEvents) {
      judgeEvents.sort((a, b) => a.tick - b.tick);
    }
    let physicalStartTick = Infinity;
    let physicalEndTick = 0;
    let lastPhysicalStartTick = 0;
    for (let i = 0; i < irNotes.length; i++) {
      const n = irNotes[i];
      if (n.requiresContact !== false) {
        if (n.tick < physicalStartTick) physicalStartTick = n.tick;
        if (n.tick > lastPhysicalStartTick) lastPhysicalStartTick = n.tick;
        if (n.kind === "crush") {
          const lastParticleTick = n.comboCount > 0 && n.every > 0 ? n.tick + (n.comboCount - 1) * n.every : n.endTick;
          if (lastParticleTick > physicalEndTick) physicalEndTick = lastParticleTick;
        } else {
          if (n.endTick > physicalEndTick) physicalEndTick = n.endTick;
        }
      }
    }
    const firstNoteTick = firstJudgeTick === Infinity ? 0 : firstJudgeTick;
    const lastNoteTick = lastJudgeTick;
    const firstNoteMs = tickToMs(firstNoteTick);
    const lastNoteMs = tickToMs(lastNoteTick);
    if (physicalStartTick === Infinity) {
      physicalStartTick = firstNoteTick;
      physicalEndTick = lastNoteTick;
      lastPhysicalStartTick = lastNoteTick;
    }
    const physicalStartMs = tickToMs(physicalStartTick);
    const physicalEndMs = tickToMs(physicalEndTick);
    const lastPhysicalOnsetTick = lastPhysicalStartTick;
    const lastPhysicalOnsetMs = tickToMs(lastPhysicalOnsetTick);
    const physicalDurationMs = Math.max(0, physicalEndMs - physicalStartMs);
    const activePlayDurationMs = physicalDurationMs;
    const durationMs = Math.max(lastNoteMs, tickToMs(maxChartTick));
    const { visualSegments, visualAtTick, visualAtMs } = buildVisualSegments(
      speedRanges,
      scrollRanges,
      Math.max(maxChartTick, lastNoteTick),
      tickToMs,
      msToTick
    );
    return {
      // CONTRACT.md & Round 2 `ParsedChart` top-level normalized IR fields
      blindId,
      durationMs,
      activeDurationMs: Math.max(0, lastNoteMs - firstNoteMs),
      physicalStartTick,
      physicalEndTick,
      physicalStartMs,
      physicalEndMs,
      lastPhysicalOnsetTick,
      lastPhysicalOnsetMs,
      physicalDurationMs,
      activePlayDurationMs,
      totalCombo,
      bpms: bpmSegments,
      beats: beatEvents,
      measures,
      speedEvents: normalizedSpeedEvents,
      visualSegments,
      notes: irNotes,
      judgments: rawJudgments,
      slaHints: slaRegions,
      // Top-level timeline & camera query helpers
      bpmAt,
      tickToMs,
      msToTick,
      tickToMeasure,
      visualAtTick,
      visualAtMs,
      // Full lxchu/1 structured AST, timeline & hardware combo breakdown
      resolution: {
        ticksPerQuarter: TICKS_PER_QUARTER,
        ticksPerWhole: TICKS_PER_WHOLE
      },
      timeline: {
        bpmEvents: bpmSegments,
        beatEvents,
        measures,
        speedEvents: speedRanges,
        scrollEvents: scrollRanges,
        speedTransitions: normalizedSpeedEvents,
        visualSegments,
        maxTick: maxChartTick,
        firstNoteTick,
        lastNoteTick,
        firstNoteMs,
        lastNoteMs,
        physicalStartTick,
        physicalEndTick,
        physicalStartMs,
        physicalEndMs,
        physicalDurationMs,
        activePlayDurationMs,
        durationMs,
        activeDurationMs: Math.max(0, lastNoteMs - firstNoteMs),
        bpmAt,
        tickToMs,
        msToTick,
        tickToMeasure,
        visualAtTick,
        visualAtMs
      },
      objects: {
        groundNotes,
        crushNotes,
        slaRegions
      },
      combo: {
        total: totalCombo,
        tap: comboTap,
        hold: comboHold,
        slide: comboSlide,
        air: comboAir,
        flick: comboFlick,
        justiceLossScore: totalCombo > 0 ? 1e4 / totalCombo : 0,
        attackLossScore: totalCombo > 0 ? 5e5 / totalCombo : 0,
        missLossScore: totalCombo > 0 ? 101e4 / totalCombo : 0,
        details: detailCounts
      },
      judgeEvents
    };
  }

  // runtime/feature-extractor.mjs
  var clamp = (v, lo2, hi2) => Math.max(lo2, Math.min(v, hi2));
  var normTime = (dt3, max4) => Math.log1p(clamp(dt3, 0, max4)) / Math.log1p(max4);
  var mid = (n) => (clamp(n.l, 0, 16) + clamp(n.r + 1, 0, 16)) * 0.5;
  var sustain = (n) => (n.kind === "hold" || n.kind === "slide") && n.endMs > n.ms;
  function activeNotes(pc) {
    return pc.notes.filter((n) => !n.visualOnly && n.requiresContact !== false && n.comboCount !== 0).sort((a, b) => a.ms - b.ms || a.l - b.l || a.id - b.id);
  }
  function extractNoteFeatures(pc) {
    const notes = activeNotes(pc), count = notes.length;
    const feats = new Float32Array(count * 24), eventMs = new Float32Array(count);
    const mines = pc.notes.filter((n) => n.kind === "mine").sort((a, b) => a.ms - b.ms);
    const ends = notes.filter(sustain).map((n) => n.endMs).sort((a, b) => a - b);
    let left2 = 0, right2 = 0, mine = 0, started = 0, ended = 0, cursor = 0;
    for (let i = 0; i < count; i++) {
      const n = notes[i], prev = notes[i - 1], next = notes[i + 1];
      const { ms: ms2, l, r, kind, nodes } = n, x2 = mid(n), dir3 = String(n.airDir || "");
      eventMs[i] = ms2;
      while (cursor < count && notes[cursor].ms <= ms2) started += +sustain(notes[cursor++]);
      while (ended < ends.length && ends[ended] <= ms2) ended++;
      while (left2 < i && ms2 - notes[left2].ms > 2) left2++;
      while (right2 < count && notes[right2].ms - ms2 <= 2) right2++;
      while (mine < mines.length && ms2 - mines[mine].ms > 80) mine++;
      let near3 = 0, curve2 = 0;
      for (let k = mine; k < mines.length && mines[k].ms - ms2 <= 80; k++) {
        if (mines[k].r + 1 >= l - 1 && mines[k].l <= r + 2) {
          near3 = 1;
          break;
        }
      }
      for (let j = 1; j < (nodes?.length || 0); j++) curve2 += Math.abs(mid(nodes[j]) - mid(nodes[j - 1]));
      feats.set([
        prev ? normTime(ms2 - prev.ms, 2e3) : 1,
        next ? normTime(next.ms - ms2, 2e3) : 1,
        normTime((n.endMs ?? ms2) - ms2, 4e3),
        clamp(l, 0, 16) / 16,
        clamp(r + 1, 0, 16) / 16,
        x2 / 16,
        clamp(r - l + 1, 0, 16) / 16,
        +(kind === "tap"),
        +!!n.isEx,
        +(kind === "hold"),
        +(kind === "slide"),
        +(kind === "flick"),
        +(kind === "air"),
        +["airhold", "airslide", "crush"].includes(kind),
        +(kind === "mine"),
        dir3.includes("left") ? -1 : dir3.includes("right") ? 1 : 0,
        dir3.startsWith("down") ? -1 : n.airDir ? 1 : 0,
        (nodes?.length >= 2 ? mid(nodes.at(-1)) : x2) / 16,
        clamp(curve2, 0, 32) / 16,
        clamp(started - ended - Number(sustain(n)), 0, 4) / 4,
        prev ? clamp((x2 - mid(prev)) / 16, -1, 1) : 0,
        next ? clamp((mid(next) - x2) / 16, -1, 1) : 0,
        clamp(right2 - left2, 1, 4) / 4,
        near3
      ], i * 24);
    }
    if (!eventMs.every(Number.isFinite) || !feats.every(Number.isFinite)) throw Error("Invalid chart geometry");
    return { notes, feats, eventMs, count };
  }

  // runtime/v2/air-obligations.mjs
  function motionNotes(pc, notes) {
    const last = /* @__PURE__ */ new Map();
    let trimmed = 0;
    if (notes.some((n) => n.kind === "crush")) {
      for (const v of pc.judgments ?? []) if (v.kind === "crush" && v.role === "particle")
        last.set(v.noteId, Math.max(v.ms, last.get(v.noteId) ?? -Infinity));
    }
    const list = notes.map((n) => {
      if (n.kind !== "crush" || !(n.endMs > n.ms)) return n;
      const t = last.get(n.id) ?? (n.comboCount === 1 || n.every > 0 && n.endTick - n.tick < n.every ? n.ms : null);
      if (!Number.isFinite(t) || t < n.ms || t >= n.endMs - 0.01) return n;
      trimmed++;
      return {
        ...n,
        endMs: t,
        endTick: n.every && n.comboCount ? n.tick + (n.comboCount - 1) * n.every : n.endTick,
        nodes: n.nodes?.filter((p) => p.ms <= t + 1e-3)
      };
    });
    return { list, trimmed };
  }

  // air-physics/air-sensor-refined.mjs
  var HZ = 120;
  var dt = 1e3 / HZ;
  var finite = Number.isFinite;
  var clamp2 = (x2, a, b) => Math.max(a, Math.min(x2, b));
  function makeProfile({
    pitch = 2.95,
    depth = 9,
    zScale = pitch,
    first = 14.8,
    spacing = 3.6,
    tilt = 20,
    back = 6,
    beams,
    up: up4 = 260,
    down: down4 = 230,
    dwell = 12,
    release = 9,
    peak = 17.25
  } = {}) {
    const angle = tilt * Math.PI / 180;
    const rays = beams ?? Array.from({ length: 6 }, (_, i) => ({ z: first + i * spacing * Math.cos(angle), y: back + i * spacing * Math.sin(angle) }));
    if (rays.length !== 6 || rays.some(({ y, z }, i) => !finite(y) || !finite(z) || z <= 0 || i && z <= rays[i - 1].z) || [pitch, depth, zScale, up4, down4, peak].some((v) => !(finite(v) && v > 0)) || ![release, dwell].every((v) => finite(v) && v >= 0)) throw RangeError("Invalid IR profile");
    return Object.freeze({
      pitch,
      depth,
      zScale,
      up: up4,
      down: down4,
      release,
      dwell,
      peak,
      beams: Object.freeze(rays.map(({ z, y }) => Object.freeze({ z, y })))
    });
  }
  var IR = makeProfile();
  function ease(u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    if (u > 0.5) return 1 - ease(1 - u);
    return u < 0.2 ? (u - 0.2 / Math.PI * Math.sin(Math.PI * u / 0.2)) / 0.8 / 2 : (u - 0.1) / 0.8;
  }
  var depthOf = (p) => p?.deckV ?? p?.y / 3;
  function onDeck(f) {
    const t = f?.tip, v = depthOf(t);
    return t?.z >= -0.03 && t.z <= 0.012 && t.x >= -0.06 && t.x < 16.06 && v >= 0 && v <= 1;
  }
  function occlude(a, b, r, p, mask) {
    if (!a || !b) return mask;
    const x2 = a.x * p.pitch, y = depthOf(a) * p.depth, z = a.z * p.zScale;
    const dx = b.x * p.pitch - x2, dy = depthOf(b) * p.depth - y, dz = b.z * p.zScale - z, W = p.pitch * 16;
    if (!finite(x2 + y + z + dx + dy + dz) || Math.max(z, z + dz) + r < p.beams[0].z) return mask;
    for (let i = 0; i < 6; i++) {
      let hit2 = function(u) {
        const v = clamp2(u, 0, 1), cx = x2 + dx * v;
        return (cx - clamp2(cx, 0, W)) ** 2 + (yy + dy * v) ** 2 + (zz + dz * v) ** 2 <= r * r;
      };
      const { z: hz, y: hy } = p.beams[i];
      if (mask & 1 << i || hz < Math.min(z, z + dz) - r || hz > Math.max(z, z + dz) + r) continue;
      const xx = x2, yy = y - hy, zz = z - hz;
      const d = dy * dy + dz * dz, dot = yy * dy + zz * dz, e = d + dx * dx;
      if (hit2(0) || hit2(1) || d > 0 && hit2(-dot / d) || e > 0 && (hit2(-(dot + xx * dx) / e) || hit2(-(dot + (xx - W) * dx) / e)) || dx && (hit2(-x2 / dx) || hit2((W - x2) / dx))) mask |= 1 << i;
    }
    return mask;
  }
  function sampleHand(hand, p = IR) {
    if (!finite(hand?.palm?.z)) throw TypeError("Missing palm.z");
    let mask = occlude(hand.wrist, hand.palm, 1.3, p, 0);
    mask = occlude(hand.palm, hand.palm, 1.3, p, mask);
    for (const f of hand.fingers ?? []) {
      let a = hand.palm;
      for (const b of [f.mcp, f.pip, f.dip, f.tip]) if (b) {
        mask = occlude(a, b, 0.82, p, mask);
        a = b;
      }
    }
    return { palmHeightCm: hand.palm.z * p.zScale, irMask: mask, contact: !!hand.fingers?.some(onDeck) };
  }

  // runtime/v2/digit-ik.mjs
  var clamp3 = (x2, lo2, hi2) => x2 < lo2 ? lo2 : x2 > hi2 ? hi2 : x2;
  var mix = (a, b, u) => a + (b - a) * u;
  var D = 3;
  var U_ROOT = [-1.52, -1.02, -0.34, 0.34, 1.02];
  var V_ROOT = [0.42, 0.02, 0, 0.16, 0.34];
  var FREE_LEN = [1.82, 2.32, 2.58, 2.42, 1.94];
  var ABD_CAP = [1.22, 0.88, 0.88, 0.88, 0.88];
  var STRIKE_ROW = [0.77, 0.37, 0.29, 0.39, 0.53];
  var HOVER_Z = [0.34, 0.38, 0.42, 0.39, 0.35];
  var REST_OFF = [-1.78, -1, -0.32, 0.36, 1.04];
  var BIO = Object.freeze({
    refractoryMs: 125,
    rotateMs: 145,
    burstCount: 4,
    burstWindowMs: 260,
    burstLiftScale: 0.2,
    palmDeadband: 0.68,
    wristSpeed: 24,
    // comfort target; fast ribbons can require more
    torsoSpeed: 5.5,
    // max lateral torso speed (lanes/sec)
    torsoTau: 420,
    armTau: 180,
    armSpeed: 15.5,
    maxSingleHandSpan: 4.35
  });
  function lawCos(a, b, c) {
    return Math.acos(clamp3((a * a + b * b - c * c) / Math.max(1e-9, 2 * a * b), -1, 1));
  }
  function sq(a) {
    return a * a;
  }
  function root(a) {
    return Math.sqrt(a > 0 ? a : 0);
  }
  function jerk(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t * t * t * (10 + t * (6 * t - 15));
  }
  function makeJoint(x2, yPhys, z, pCompat) {
    const deckV = yPhys / D;
    const p = pCompat !== void 0 ? pCompat : clamp3((0.4 - deckV) * 0.14, -0.68, 0.05);
    return { x: x2, p, deckV, z };
  }
  function solveRigidDigitChain(i, mcpJoint, target, flat, airLift, lowBurstScale) {
    const L = FREE_LEN[i];
    const mx = mcpJoint.x;
    const my = mcpJoint.deckV * D;
    const mz = mcpJoint.z;
    const w3 = jerk(clamp3(target.pressure * 2, 0, 1));
    const groupFlat = i > 0 ? flat : flat * 0.5;
    const hoverHeight = HOVER_Z[i] * mix(1, BIO.burstLiftScale, lowBurstScale);
    const idleZ = airLift + mix(hoverHeight, 0.045, groupFlat);
    const contactZ = airLift;
    const tz = clamp3(mix(idleZ, contactZ, target.isAir ? 0 : w3) + target.rebound, 0, 6);
    const maxHorizR = root(sq(L * 0.996) - sq(tz - mz));
    const idleProjLen = mix(0.79, 0.975, groupFlat) * L;
    const rawDx = target.x - mx;
    const clampedIdleDx = clamp3(rawDx, -idleProjLen * 0.75, idleProjLen * 0.75);
    const idleDy = root(Math.max(0.08, sq(idleProjLen) - sq(clampedIdleDx) - sq(tz - mz)));
    const rawDy = mix(idleDy, Math.max(0.2, my - D * target.v), w3);
    const reach4 = Math.min(ABD_CAP[i], maxHorizR);
    let dx = target.overhang ? clamp3(rawDx, -reach4, reach4) : clamp3(rawDx, Math.max(-mx + 0.04, -reach4), Math.min(15.96 - mx, reach4));
    const maxDyForDx = root(Math.max(0.02, sq(maxHorizR) - sq(dx)));
    const minDyForBone = root(Math.max(0, sq(L * 0.24) - sq(dx)));
    let dy = clamp3(rawDy, minDyForBone, Math.min(my - 0.14 * D, maxDyForDx));
    let h = Math.hypot(dx, dy);
    if (h < 0.16) {
      dy = Math.max(dy, 0.16);
      h = Math.hypot(dx, dy);
    }
    let d = Math.hypot(h, tz - mz);
    if (d > L * 0.998) {
      const scaleH = root(Math.max(0.01, sq(L * 0.998) - sq(tz - mz))) / h;
      dx *= scaleH;
      dy *= scaleH;
      h = Math.hypot(dx, dy);
      d = Math.hypot(h, tz - mz);
    }
    const baseAng = Math.atan2(tz - mz, h);
    const ux = dx / h;
    const uy = -dy / h;
    if (i === 0) {
      const a2 = 0.98;
      const b2 = 0.84;
      const dClamped = clamp3(d, Math.abs(a2 - b2) + 1e-5, a2 + b2 - 1e-5);
      const alpha2 = lawCos(a2, dClamped, b2);
      const th = baseAng + alpha2;
      const pu2 = a2 * Math.cos(th);
      const pv2 = a2 * Math.sin(th);
      const tipU = dClamped * Math.cos(baseAng);
      const tipV = dClamped * Math.sin(baseAng);
      const pip2 = makeJoint(mx + ux * pu2, my + uy * pu2, clamp3(mz + pv2, 0, 6), mix(mcpJoint.p, 0, 0.46));
      const tip2 = makeJoint(
        mx + ux * tipU,
        my + uy * tipU,
        clamp3(mz + tipV, 0, 6),
        w3 >= 0.999 && !target.isAir ? 0 : -0.024 * (1 - w3)
      );
      const dip2 = makeJoint(
        (pip2.x + tip2.x) * 0.5,
        (pip2.deckV + tip2.deckV) * 0.5 * D,
        (pip2.z + tip2.z) * 0.5,
        mix(mcpJoint.p, tip2.p, 0.75)
      );
      return { mcp: mcpJoint, pip: pip2, dip: dip2, tip: tip2, clamped: Math.abs(dx - rawDx) > 0.03 };
    }
    const a = 0.44 * L;
    const b = 0.31 * L;
    const c = 0.25 * L;
    const dSafe = clamp3(d, a - (b + c) + 0.02, L - 1e-5);
    const maxBeta = baseAng + lawCos(a, dSafe, b + c);
    const minBetaPip = baseAng + lawCos(a + b, dSafe, c);
    const minBetaFlex = baseAng + lawCos(a, dSafe, root(b * b + c * c + 2 * b * c * Math.cos(1.32)));
    const desiredPipZ = airLift + mix(mix(0.5, 0.22, w3), 0.1, groupFlat);
    const wishBeta = Math.asin(clamp3((desiredPipZ - mz) / a, -0.95, 0.95));
    const beta = clamp3(Math.max(minBetaPip, minBetaFlex, wishBeta), minBetaPip, Math.min(1.42, maxBeta));
    const pu = a * Math.cos(beta);
    const pv = a * Math.sin(beta);
    const remU = dSafe * Math.cos(baseAng) - pu;
    const remV = dSafe * Math.sin(baseAng) - pv;
    const remD = clamp3(Math.hypot(remU, remV), Math.abs(b - c) + 1e-6, b + c - 1e-6);
    const gamma = Math.atan2(remV, remU) + lawCos(b, remD, c);
    const du = pu + b * Math.cos(gamma);
    const dv = pv + b * Math.sin(gamma);
    const endAng = Math.atan2(dSafe * Math.sin(baseAng) - dv, dSafe * Math.cos(baseAng) - du);
    const tu = du + c * Math.cos(endAng);
    const tv = dv + c * Math.sin(endAng);
    const tipP = w3 >= 0.999 && !target.isAir ? 0 : -0.025 * (1 - w3);
    const pip = makeJoint(mx + ux * pu, my + uy * pu, Math.max(0.01, mz + pv), mix(mcpJoint.p, tipP, 0.48));
    const dip = makeJoint(mx + ux * du, my + uy * du, Math.max(5e-3, mz + dv), mix(mcpJoint.p, tipP, 0.8));
    const tipZExact = mz + tv;
    const tip = makeJoint(
      mx + ux * tu,
      my + uy * tu,
      Math.max(0, tipZExact),
      tipP
    );
    return { mcp: mcpJoint, pip, dip, tip, clamped: Math.abs(dx - rawDx) > 0.03 };
  }

  // runtime/v2/motion-limits.mjs
  var P = IR.pitch;
  var Z = IR.zScale;
  var D2 = IR.depth;
  var F = 120;
  var limits = Object.freeze({
    x: 290,
    y: 109,
    up: IR.up,
    down: IR.down,
    arm: 343,
    armDxChange: 87,
    tip: 396,
    relative: 209,
    relX: 157,
    relY: 164,
    relZ: 156,
    body: 16.2
  });
  var clip = (x2, l, r) => Math.min(r, Math.max(l, x2));
  var mix2 = (a, b, t) => a + t * (b - a);
  var smooth = (x2) => {
    x2 = clip(x2, 0, 1);
    return x2 * x2 * (3 - 2 * x2);
  };
  var unit = F * P;
  var ALT = 1.82;
  function solve(i, hand, input) {
    const mcp = { x: hand * U_ROOT[i], deckV: (3.12 + V_ROOT[i]) / 3, z: ALT + (i ? 0.33 : 0.28), p: -0.075 };
    return solveRigidDigitChain(i, mcp, {
      x: input.x,
      v: input.v,
      pressure: input.a,
      overhang: true,
      isAir: false,
      rebound: -input.d
    }, 0.24, ALT, 0);
  }
  function write(buffer, o, a) {
    buffer[o] = a.x;
    buffer[o + 1] = a.deckV;
    buffer[o + 2] = a.z - ALT;
  }
  var J = ["pip", "dip", "tip"];
  var EPS = 1e-6;
  var B = Object.fromEntries(
    Object.entries(limits).map(([k, v]) => [k, v - EPS])
  );
  function validChain(prev, b, V, z) {
    for (const j of J) {
      const q = b[j];
      if (!Number.isFinite(q.x + q.deckV + q.z) || q.z + z < ALT - 1e-7) return false;
      if (!prev) continue;
      const a = prev[j];
      const x2 = (q.x - a.x) * P * F;
      const y = (q.deckV - a.deckV) * D2 * F;
      const h = (q.z - a.z) * Z * F;
      if (Math.abs(x2) > B.relX || Math.abs(y) > B.relY || Math.abs(h) > B.relZ || x2 * x2 + y * y + h * h > B.relative ** 2 || (x2 + V.x) ** 2 + (y + V.y) ** 2 + (h + V.z) ** 2 > B.tip ** 2) return false;
    }
    return true;
  }
  function blendInput(a, b, u) {
    return {
      x: mix2(a.x, b.x, u),
      v: mix2(a.v, b.v, u),
      a: mix2(a.a, b.a, u),
      d: mix2(a.d, b.d, u)
    };
  }
  function reachBand(dist, h) {
    let l = -Infinity, r = Infinity;
    for (let m = 0; m <= h; m++) {
      const extra = B.armDxChange * m * (m + 1) / 2 + (h - m) * B.x;
      l = Math.max(l, (dist - extra) / (m + 1));
      r = Math.min(r, (dist + extra) / (m + 1));
    }
    return [l, r];
  }
  var CRUISE19 = 238;
  var NORMAL19 = CRUISE19 - 1e-5;
  function effortBudget19() {
    const fast = new Uint8Array(119);
    const load2 = new Float64Array(239);
    let index = 0, run = 0, hot = 0, used = 0;
    function reserve3(speed2) {
      let q = Math.min(speed2, CRUISE19);
      let x2 = Math.min(speed2, B.x);
      while (x2 > B.armDxChange) {
        x2 -= B.armDxChange;
        q += Math.min(x2, CRUISE19);
      }
      return q;
    }
    function radius(brake) {
      let l = Math.abs(brake);
      let h = run >= 15 || hot >= 51 ? NORMAL19 : B.arm;
      const available = 207 * CRUISE19 - used - 1e-4;
      if (l > h + 1e-7 || reserve3(l) > available + 1e-6)
        throw Error("H19 exhausted brake reserve");
      if (reserve3(h) <= available) return h;
      for (let i = 0; i < 28; i++) {
        const m = (l + h) * 0.5;
        if (reserve3(m) <= available) l = m;
        else h = m;
      }
      return l;
    }
    function commit(V) {
      const speed2 = Math.hypot(V.x, V.y, V.z);
      const f = +(speed2 > CRUISE19);
      const q = Math.min(speed2, CRUISE19);
      if (!Number.isFinite(speed2) || speed2 > limits.arm + 1e-7 || run * f + f > 15 || hot + f > 51 || used + q > 207 * CRUISE19 + 1e-6)
        throw Error("H19 effort invariant");
      run = f ? run + 1 : 0;
      const a = index % fast.length;
      const b = index % load2.length;
      hot += f - fast[a];
      used += q - load2[b];
      fast[a] = f;
      load2[b] = q;
      index++;
    }
    return { radius, commit };
  }
  function wristStep(t, k, raw, lead, v, last, budget2, fast) {
    const p = k - 1, x2 = t.x[p], z = t.z[p], r = t.rock[p];
    const ground2 = !!t.ground[k];
    let want = raw.x[k], height = raw.z[k];
    let depth = raw.r[k];
    if (!ground2 && lead && k + 1 < t.n) {
      want = 0.2 * raw.x[p] + 0.6 * want + 0.2 * raw.x[k + 1];
    }
    const stop = Math.min(t.n - 1, k + lead);
    for (let j = k + 1; j <= stop; j++) {
      if (!t.ground[j]) continue;
      height = Math.min(height, (j - k) * B.down / (F * Z));
      if (!ground2 && j - k <= 4)
        depth = mix2(depth, raw.r[j], 0.22);
    }
    const A2 = B.armDxChange;
    let peak = fast >= 16 ? 218 : 247;
    const extra = ground2 ? !!t.waveFlight?.[k] : Math.abs(want - x2) > 0.65;
    if (extra && fast < 16) {
      let impulses = 0, lastSign = 0;
      for (let b = Math.max(1, k - 16); b < k; b++) {
        const step2 = t.x[b] - t.x[b - 1], sign5 = Math.abs(step2) > 0.7 ? Math.sign(step2) : 0;
        if (sign5 && lastSign !== sign5) impulses++;
        lastSign = sign5;
      }
      if (impulses < 2 || lastSign !== 0 && lastSign === Math.sign(want - x2))
        peak = ground2 ? Math.min(277, B.x) : B.x;
    }
    let L = Math.max(-peak, v - A2);
    let H = Math.min(peak, v + A2);
    const end = A2 * (t.n - k);
    L = Math.max(L, -end);
    H = Math.min(H, end);
    if (last > 0.109 * unit) L = Math.max(L, -0.095 * unit);
    if (last < -0.109 * unit) H = Math.min(H, 0.095 * unit);
    const brake = clip(0, L, H);
    const R = budget2.radius(brake);
    const maxY = Math.sqrt(Math.max(
      0,
      R * R - brake * brake
    ));
    const yCap = Math.min(B.y, maxY);
    const vy = clip((depth - r) * D2 * F, -yCap, yCap);
    const maxZ = Math.sqrt(Math.max(
      0,
      R * R - vy * vy - brake * brake
    ));
    const vz = clip(
      (height - z) * Z * F,
      -Math.min(B.down, maxZ),
      Math.min(B.up, maxZ)
    );
    const maxX = Math.sqrt(Math.max(
      brake * brake,
      R * R - vy * vy - vz * vz
    ));
    L = Math.max(L, -maxX);
    H = Math.min(H, maxX);
    if (L > H + 1e-8) throw Error("H18 wrist interval");
    if (L > H) H = L;
    let l = L, h = H, active = false;
    for (let i = 0; i < 5; i++) {
      const pad = t.pads[i][k];
      if (!pad) continue;
      active = true;
      const c = pad.x - t.s * U_ROOT[i] - x2;
      l = Math.max(l, (c - ABD_CAP[i]) * unit);
      h = Math.min(h, (c + ABD_CAP[i]) * unit);
    }
    if (l <= h) {
      L = l;
      H = h;
    } else if (active) {
      L = H = clip((l + h) * 0.5, L, H);
    }
    if (H > L + 0.01) {
      for (let j = k + 1; j <= stop; j++) {
        if (!t.ground[j]) continue;
        const [a, b] = reachBand(
          (raw.x[j] - x2) * unit,
          j - k
        );
        if (a <= H && b >= L) {
          L = Math.max(L, a);
          H = Math.min(H, b);
        } else if (!ground2 && !active) {
          L = H = clip((a + b) * 0.5, L, H);
          break;
        }
      }
    }
    const now = clip((want - x2) * unit, L, H);
    let vx = now;
    if (k < stop && Math.abs(now) > A2 * 0.5 && (!active || L < H)) {
      const target = (raw.x[k + 1] - x2) * unit;
      if (Math.sign(now) * (target - now) < Math.abs(now) - A2)
        vx = clip((target + Math.sign(now) * A2) * 0.5, L, H);
    }
    return {
      x: x2 + vx / unit,
      r: r + vy / (D2 * F),
      z: Math.max(0, z + vz / (Z * F))
    };
  }
  function digitStep(t, i, k, w3, V, prev) {
    const f = t.fingers[i], pad = t.pads[i][k];
    const base = t.s * U_ROOT[i], range2 = ABD_CAP[i];
    const want = {
      x: clip(
        pad ? pad.x - w3.x : f.offset[k],
        base - range2,
        base + range2
      ),
      v: clip((pad?.v ?? f.depth[k]) - w3.r, 0.148, 0.946),
      a: clip(f.pressure[k], 0, 0.5),
      d: (i === 0 ? 0.39 : i === 4 ? 0.55 : 0.74) * smooth((w3.z - 2.3) / 3.25)
    };
    const fk = (a) => solve(i, t.s, a);
    const ok = (b) => validChain(prev?.b, b, V, w3.z);
    const goal = fk(want);
    if (ok(goal)) return { a: want, b: goal, exact: true };
    if (!prev) {
      const a = { x: base, v: 0.5, a: 0, d: 0 };
      const b = fk(a);
      return ok(b) ? { a, b } : null;
    }
    const old = prev.a;
    let best = null, cost = Infinity;
    function offer(a, b = fk(a)) {
      if (!ok(b)) return false;
      const q = b.tip, g = goal.tip;
      const dx = (q.x - g.x) * P;
      const dy = (q.deckV - g.deckV) * D2;
      const dz = (q.z - g.z) * Z;
      const c = dx * dx + dy * dy + (pad ? 15 : 6) * dz * dz + (pad && q.z + w3.z > ALT + 0.012 ? 80 : 0) + (!pad && q.z + w3.z < ALT + 0.033 ? 120 : 0) + 0.08 * (a.d - want.d) ** 2 + 0.02 * (a.a - want.a) ** 2;
      if (c < cost) {
        cost = c;
        best = { a, b };
      }
      return true;
    }
    offer(old, prev.b);
    const hold2 = {
      x: clip(
        prev.b.tip.x - V.x / unit,
        base - range2,
        base + range2
      ),
      v: clip(
        prev.b.tip.deckV - V.y / (D2 * F),
        0.148,
        0.946
      ),
      a: want.a,
      d: want.d
    };
    function ray(a, b) {
      let hit2 = -1;
      for (let j = 4; j >= 0; j--) {
        const u = j / 4;
        if (offer(blendInput(a, b, u))) {
          hit2 = j;
          break;
        }
      }
      if (hit2 < 0 || hit2 === 4) return;
      let l = hit2 / 4, r = (hit2 + 1) / 4;
      for (let j = 0; j < 3; j++) {
        const m = (l + r) / 2;
        if (offer(blendInput(a, b, m))) l = m;
        else r = m;
      }
    }
    if (!pad && old.a > 0.36) {
      offer({ ...old, a: 0.305, d: 0 });
      offer({ ...old, a: 0.348, d: 0 });
    } else if (pad && old.a < 0.5) {
      offer({ ...old, a: 0.5, d: 0 });
      offer(hold2);
    }
    ray(old, want);
    ray({ ...old, a: want.a, d: want.d }, want);
    if (pad && best?.b.tip.z > ALT + 0.012 || !best) ray(hold2, want);
    if (old.d > 0 || !best) {
      ray(old, { ...old, d: 0 });
      ray(old, { ...old, a: want.a, d: 0 });
    }
    return best;
  }
  function capMotion(tracks, lead, info) {
    const stats = info.guard18 = {
      wristCorrections: 0,
      liftCorrections: 0,
      digitCorrections: 0,
      lateLandings: 0,
      descentRetries: 0,
      coMoveFallbacks: 0
    };
    for (const t of [tracks.L, tracks.R]) {
      const n = t.n;
      if (!n) continue;
      t.rock = Float64Array.from(
        t.rock ?? new Float64Array(n)
      );
      const raw = {
        x: t.x.slice(),
        z: t.z.slice(),
        r: t.rock.slice()
      };
      t.bones = t.fingers.map(() => new Float32Array(9 * n));
      let previous = Array(5).fill(null);
      let v = 0, last = 0, fast = 0;
      const budget2 = effortBudget19();
      for (let k = 0; k < n; k++) {
        const p = Math.max(0, k - 1);
        const w3 = k ? wristStep(t, k, raw, lead, v, last, budget2, fast) : {
          x: raw.x[0],
          r: raw.r[0],
          z: Math.max(0, raw.z[0])
        };
        if (!Number.isFinite(w3.x + w3.r + w3.z))
          throw Error("H18 nonfinite wrist");
        const velocity = () => k ? {
          x: (w3.x - t.x[p]) * unit,
          y: (w3.r - t.rock[p]) * D2 * F,
          z: (w3.z - t.z[p]) * Z * F
        } : { x: 0, y: 0, z: 0 };
        const attempt = () => {
          const V2 = velocity();
          return previous.map((a, i) => digitStep(t, i, k, w3, V2, a));
        };
        let out = attempt();
        if (out.some((a) => !a) && k) {
          stats.descentRetries++;
          let floor = 0;
          for (const a of previous)
            for (const j of J)
              floor = Math.max(floor, ALT - a.b[j].z);
          w3.z = Math.min(
            t.z[p],
            Math.max(w3.z, floor + 1e-9)
          );
          out = attempt();
        }
        const V = velocity();
        if (k) budget2.commit(V);
        for (let i = 0; i < 5; i++) {
          let a = out[i];
          if (!a && previous[i] && validChain(
            previous[i].b,
            previous[i].b,
            V,
            w3.z
          )) {
            a = out[i] = previous[i];
            stats.coMoveFallbacks++;
          }
          if (!a || !validChain(previous[i]?.b, a.b, V, w3.z))
            throw Error("H18 invalid chain " + [t.h, k, i]);
          if (!a.exact) stats.digitCorrections++;
          const f = t.fingers[i], o = k * 9;
          J.forEach((j, b) => write(t.bones[i], o + 3 * b, a.b[j]));
          f.offset[k] = a.a.x;
          f.depth[k] = a.a.v + w3.r;
          f.pressure[k] = a.a.a === 0.5 ? 1 : a.a.a;
        }
        t.x[k] = w3.x;
        t.rock[k] = w3.r;
        t.z[k] = w3.z;
        if (Math.abs(w3.x - raw.x[k]) > 2e-3)
          stats.wristCorrections++;
        if (Math.abs(w3.z - raw.z[k]) > 2e-3)
          stats.liftCorrections++;
        if (t.ground[k] && w3.z > 0.012) stats.lateLandings++;
        if (k) {
          fast += +(Math.abs(t.x[k] - t.x[k - 1]) * unit > 218.001);
          if (k > 30) fast -= +(Math.abs(t.x[k - 30] - t.x[k - 31]) * unit > 218.001);
        }
        v = V.x;
        if (Math.abs(v) > 0.015 * unit) last = v;
        previous = out;
      }
    }
  }
  function chainAt(tr, i, k, q, u, x2, rock, z, press) {
    const data = tr.bones[i], a = k * 9, b = q * 9;
    const get = (o) => u ? mix2(data[a + o], data[b + o], u) : data[a + o];
    const from = (j, p) => ({ x: x2 + get(j), deckV: rock + get(j + 1), z: z + get(j + 2), p });
    const tp = press > 0.47 ? 0 : -0.025 * (1 - 2 * press);
    return { pip: from(0, mix2(-0.075, tp, 0.48)), dip: from(3, mix2(-0.075, tp, 0.8)), tip: from(6, tp) };
  }

  // runtime/v2/orbit-path.mjs
  var X = IR.pitch * HZ;
  var Y = IR.depth * HZ;
  var Z2 = IR.zScale * HZ;
  var cruise = 238;
  var A = limits.armDxChange - 1e-6;
  var budget = 207 * cruise;
  var speed = (v) => Math.hypot(v.x, v.y, v.z);
  function velocities(points) {
    return points.slice(1).map((p, i) => ({
      x: (p.x - points[i].x) * X,
      y: (p.rock - points[i].rock) * Y,
      z: (p.z - points[i].z) * Z2
    }));
  }
  function reserve(s) {
    let q = Math.min(s, cruise);
    for (let x2 = Math.min(s, limits.x - 1e-6) - A; x2 > 0; x2 -= A) q += Math.min(x2, cruise);
    return q;
  }
  function check(history, vs) {
    const past = history.slice(-239);
    let last = history.findLast((v) => Math.abs(v.x) > 0.015 * X)?.x ?? 0;
    let vx = past.at(-1)?.x ?? 0, run = 0;
    for (let i = past.length - 1; i >= 0 && speed(past[i]) > cruise; i--) run++;
    const stats = { arm: 0, dx: 0, run: 0, hot: 0, duty: 0, margin: Infinity };
    for (const [i, v] of vs.entries()) {
      const s = speed(v), dx = Math.abs(v.x - vx);
      const fail = (why) => ({ ok: false, why, i });
      if (!Number.isFinite(s + dx) || Math.abs(v.x) > limits.x || Math.abs(v.y) > limits.y || v.z > limits.up || -v.z > limits.down || s > limits.arm || dx > limits.armDxChange) return fail("axis/arm");
      if (last > 0.109 * X && v.x < -0.095 * X || last < -0.109 * X && v.x > 0.095 * X) return fail("reverse");
      const fast = past.slice(-30).filter((p) => Math.abs(p.x) > 218.001).length;
      if (Math.abs(v.x) > (fast >= 16 ? 218 : 247)) return fail("fast");
      const hot = past.slice(-119).filter((p) => speed(p) > cruise).length + Number(s > cruise);
      run = s > cruise ? run + 1 : 0;
      if (run > 15 || hot > 51) return fail("hot");
      const used = past.reduce((q, p) => q + Math.min(cruise, speed(p)), 0);
      const margin = budget - used - reserve(s) - 1e-4;
      if (!(margin >= 0)) return fail("duty/brake");
      stats.arm = Math.max(stats.arm, s);
      stats.dx = Math.max(stats.dx, dx);
      stats.run = Math.max(stats.run, run);
      stats.hot = Math.max(stats.hot, hot);
      stats.duty = Math.max(stats.duty, (used + Math.min(cruise, s)) / cruise);
      stats.margin = Math.min(stats.margin, margin);
      if (Math.abs(v.x) > 0.015 * X) last = v.x;
      vx = v.x;
      past.push(v);
      if (past.length > 239) past.shift();
    }
    return { ok: true, ...stats };
  }
  function profile(n, total, edge, peak, air2) {
    const curve2 = Array.from({ length: n }, (_, i) => {
      const j = Math.min(i, n - 1 - i);
      const ramp = air2 && edge < -0.109 * X && j > 0 ? Math.min(edge + 82 * j, 32 + 82 * (j - 1)) : edge + 82 * j;
      return { cap: Math.min(peak, ramp), w: air2 ? 0.58 + 0.42 * Math.sin(Math.PI * (i + 0.5) / n) : 1 };
    });
    const values = (v) => curve2.map(({ cap, w: w3 }, i) => i === 0 || i === n - 1 ? edge : Math.min(cap, w3 * v));
    const sum = (v) => values(v).reduce((a2, b) => a2 + b, 0);
    let lo2 = 0, hi2 = 2 * peak;
    if (sum(lo2) > total || sum(hi2) < total) return null;
    for (let k = 0; k < 40; k++) {
      const mid12 = (lo2 + hi2) / 2;
      if (sum(mid12) < total) lo2 = mid12;
      else hi2 = mid12;
    }
    const a = values(hi2);
    if (a.some((v, i) => i && Math.abs(v - a[i - 1]) > 83)) return null;
    return a;
  }
  function lift(vx, vy, height, up4) {
    const z = height * Z2, cap = (up4 ? limits.up : limits.down) - 0.5;
    const slots = vx.map((x2, i) => {
      const bound2 = (r) => Math.min(cap, Math.sqrt(Math.max(0, r * r - x2 * x2 - vy[i] ** 2)));
      const max4 = bound2(limits.arm - 1), base = bound2(237);
      return { i, max: max4, b: base, gain: max4 - base };
    });
    let room = slots.reduce((a, b) => a + b.b, 0);
    for (const p of [...slots].sort((a, b) => b.gain - a.gain)) {
      if (room >= z) break;
      room += p.gain;
      p.b = p.max;
    }
    if (room < z) return null;
    let lo2 = 0, hi2 = cap * 4;
    const values = (t) => slots.map(({ i, b }) => Math.min(b, t * Math.min(1, (slots.length - i) * 0.38)));
    for (let k = 0; k < 36; k++) {
      const mid12 = (lo2 + hi2) / 2;
      if (values(mid12).reduce((a, b) => a + b, 0) < z) lo2 = mid12;
      else hi2 = mid12;
    }
    return values(hi2).map((v) => up4 ? v : -v);
  }
  function arc({
    start,
    end,
    nextStart,
    m,
    n,
    d = 1,
    hand = 1,
    palm = false,
    height = 4.55,
    rock = -0.081,
    nextRock = rock
  }, history) {
    if (![start, end, nextStart, height, rock, nextRock].every(Number.isFinite) || ![1, -1].includes(d) || ![1, -1].includes(hand) || height <= 0 || !Number.isInteger(m) || !Number.isInteger(n) || m < 5 || n < 5 || m + n > 78) return null;
    const ds = palm ? [1, 2, 3, 4] : [2, 3], half3 = palm ? 1.02 : 0.319, shift = palm ? 0.74 : 0.815;
    const grip = half3 - 0.319 + shift;
    const a = start + d * grip, b = end - d * grip, c = nextStart + d * grip;
    const gap2 = (end - start) * d;
    if (gap2 < 4.4 || gap2 > 10.6 || d * (b - c) <= 0) return null;
    const ground2 = (x2, t, r) => ({ x: x2, z: 0, rock: r, pads: ds.map((i) => ({
      i,
      x: x2 + hand * (palm ? U_ROOT[i] : Math.sign(U_ROOT[i]) * half3) + d * (2 * t - 1) * shift,
      v: 0.344
    })) });
    const vy = Array.from({ length: n }, (_, i) => (nextRock - rock) * Y * (Math.cos(Math.PI * i / n) - Math.cos(Math.PI * (i + 1) / n)) / 2);
    if (vy.some((v) => Math.abs(v) >= limits.y)) return null;
    let best = null;
    for (const edge of [74, 96, 108, 115, 120, 124]) {
      const stroke2 = profile(m, (b - a) * d * X, edge, 246, false);
      if (!stroke2) continue;
      const back = profile(n, (b - c) * d * X, Math.min(-9, 82 - edge), 217, true);
      if (!back) continue;
      for (const k of /* @__PURE__ */ new Set([Math.floor(n / 2), Math.ceil(n / 2), Math.floor(n / 2) - 1])) {
        const up4 = lift(back.slice(0, k), vy.slice(0, k), height, true);
        const down4 = lift(back.slice(k).reverse(), vy.slice(k).reverse(), height, false);
        if (!up4 || !down4) continue;
        const vz = up4.concat(down4.reverse()), points = [ground2(a, 0, rock)];
        let x2 = a, z = 0, r = rock;
        for (let j = 0; j < m; j++) {
          x2 += d * stroke2[j] / X;
          points.push(ground2(j === m - 1 ? b : x2, (j + 1) / m, rock));
        }
        x2 = b;
        for (let j = 0; j < n - 1; j++) {
          x2 -= d * back[j] / X;
          z += vz[j] / Z2;
          r += vy[j] / Y;
          points.push({ x: x2, z, rock: r, pads: [] });
        }
        points.push(ground2(c, 0, nextRock));
        if (points.some((p) => p.x < 0.44 || p.x > 15.56 || p.z < 0 || p.pads.some((q) => q.x < 0.04 || q.x > 15.96 || Math.abs(q.x - p.x - hand * U_ROOT[q.i]) > ABD_CAP[q.i]))) continue;
        const vs = velocities(points), stats = check(history, vs);
        if (!stats.ok) continue;
        const cost = vs.reduce((q, v) => q + Math.min(speed(v), 238) + 80 * (speed(v) > 238), 0);
        if (!best || cost < best.cost) best = { points, vs, stats, cost };
      }
    }
    if (best) {
      const p = best.points, landing = p.at(-1);
      for (let j = 1; j <= 5; j++) {
        const off = [];
        for (const q of landing.pads) {
          const root3 = hand * U_ROOT[q.i];
          off[q.i] = root3 + (q.x - landing.x - root3) * (6 - j) / 5;
        }
        p[p.length - 1 - j].offset = off;
      }
    }
    return best;
  }
  function linkedArc(g, next, lead, history, { compact: compact3 = false, palm = false } = {}) {
    if (!g || !next || next.prev !== g || g.h !== next.h || g.d !== next.d || !["L", "R"].includes(g.h) || !Number.isFinite(lead) || next.k0 - g.k1 > lead || next.j.t - g.j.t > g.j.read || compact3 && palm) return null;
    const bias = compact3 ? 0.54 * g.d : 0;
    return arc({
      start: g.start + bias,
      end: g.end,
      nextStart: next.start + bias,
      d: g.d,
      hand: g.h === "R" ? 1 : -1,
      m: g.k1 - g.k0,
      n: next.k0 - g.k1,
      palm
    }, history);
  }

  // runtime/v2/pressure-sections.mjs
  var width = (j) => j.n.r + 1 - j.n.l;
  var hit = (r, minWidth = 1.94) => r && !r.air && !r.rails.length && r.g.length > 0 && r.g.every((j) => j.n.kind === "tap" && width(j) >= minWidth && !j.duet);
  var red = (r, arity) => hit(r, 1.5) && r.g.length === arity && r.g.every((j) => !j.n.isEx);
  var near = (a, b, d) => Math.abs(a - b) <= d;
  var crosses = (a, b, c) => Math.sign(a - b) === -Math.sign(b - c);
  function fourColumns(rows, i, entrance = false) {
    const a = rows[i];
    if (entrance ? !(hit(a, 2.74) && a.g.length === 1 && a.g[0].n.isEx) : !red(a, 1)) return;
    const b = rows[i + 1], c = rows[i + 2], d = rows[i + 3];
    if (!b || !c || !d || d.t > a.t + a.read || !red(b, 1) || !red(c, 1) || !red(d, 1)) return;
    const dt3 = (d.t - a.t) / 3;
    if (dt3 < 31.5 || dt3 > 130 || !near(c.t - b.t, dt3, Math.max(3, dt3 * 0.13)) || !near(b.t - a.t, dt3, Math.max(3, dt3 * 0.1)) || !near(d.t - c.t, dt3, Math.max(3, dt3 * 0.1))) return;
    const all = [a, b, c, d].map((r) => r.g[0]), dir3 = Math.sign(all[1].x - all[0].x);
    if (!dir3) return;
    const g = dir3 > 0 ? all : all.slice().reverse();
    if (g.some((j) => width(j) > 5.1) || g[1].x > 8.85 || g[2].x < 7.15 || g[3].x - g[0].x < 5.9) return;
    for (let m = 1; m < 4; m++) {
      const step2 = g[m].x - g[m - 1].x;
      if (step2 < 1.58 || step2 > 5.72 || m !== 2 && g[m].n.l - g[m - 1].n.r - 1 > 2) return;
    }
    const span = g[3].n.r + 1 - g[0].n.l;
    const continues = (r, j, s, at2) => {
      if (!r || r.t > a.t + a.read || r.g.length !== 1 || r.rails.length || !near(Math.abs(r.t - at2), dt3, Math.max(2.9, dt3 * 0.118))) return false;
      const q = r.g[0];
      if (!["tap", "flick"].includes(q.n.kind)) return false;
      const move = s * (q.x - j.x);
      return move > 0 && move < 4.25 || (q.n.isEx || q.n.kind === "flick" || width(q) <= 2.2) && Math.abs(move) < 4.4 && dt3 < 48;
    };
    if (continues(rows[i - 1], all[0], -dir3, a.t) || continues(rows[i + 4], all[3], dir3, d.t)) return;
    const sameFig = (u, v, p, q) => red(u, 1) && red(v, 1) && u.t <= a.t + a.read && v.t <= a.t + a.read && near(u.g[0].x, p.x, 0.85) && near(v.g[0].x, q.x, 0.85) && near(Math.abs(u.t - v.t), dt3, Math.max(4, dt3 * 0.15));
    if (dt3 < 60 && g.every((x2) => width(x2) < 2.6) && (sameFig(rows[i + 4], rows[i + 5], all[2], all[1]) && near(rows[i + 4].t - d.t, dt3, 4) || sameFig(rows[i - 1], rows[i - 2], all[1], all[2]) && near(a.t - rows[i - 1].t, dt3, 4))) return;
    const regular = span >= 13.5 && g.every((j) => width(j) >= 2.75) && g[1].x <= 7.5 && g[2].x >= 8.5;
    if (!regular && (dt3 < 39 || Math.max(...g.map(width)) - Math.min(...g.map(width)) > 1.2)) return;
    return { start: i, end: i + 3, all, g, dir: dir3, dt: dt3, regular };
  }
  function twinColumns(rows, i) {
    const a = rows[i], b = rows[i + 1], c = rows[i + 2];
    if (!c || !red(a, 2) || !red(b, 2) || !red(c, 2) || c.t > a.t + a.read) return;
    const dt3 = b.t - a.t;
    if (dt3 < 45 || dt3 > 136 || !near(c.t - b.t, dt3, 4)) return;
    const safe = (r) => r.g[1].n.l >= r.g[0].n.r + 1 && r.g[0].x <= 8.65 && r.g[1].x >= 7.35 && r.g.every((j) => width(j) <= 5.1);
    if (!safe(a) || !safe(b) || !safe(c)) return;
    function trial(u, v, w3) {
      for (let m = 0; m < 2; m++) {
        const p = u.g[m], q = v.g[m], z = w3.g[m];
        if (!crosses(p.x, q.x, z.x) || Math.abs(z.x - p.x) > 1.55) return false;
        for (const f of [p, z]) {
          const move = Math.abs(q.x - f.x);
          if (move < 1.42 || move > 5.65 || move - (width(q) + width(f)) / 2 > 2.25) return false;
        }
      }
      return true;
    }
    if (!trial(a, b, c)) return;
    let end = i + 2;
    for (let h = i + 3; h < rows.length; h++) {
      const r = rows[h];
      if (r.t > rows[h - 2].t + rows[h - 2].read || !red(r, 2) || !safe(r) || !near(r.t - rows[h - 1].t, dt3, 4) || !trial(rows[h - 2], rows[h - 1], r)) break;
      end = h;
    }
    const symmetric = (b.g[0].x - a.g[0].x) * (b.g[1].x - a.g[1].x) < 0;
    if (!symmetric && end - i < 3) return;
    if (end === i + 2 && symmetric) {
      const l = rows[i - 1], r = rows[i + 3];
      if (red(l, 2) && red(r, 2) && r.t <= a.t + a.read && near(a.t - l.t, dt3, 4) && near(r.t - c.t, dt3, 4) && l.g.every((j, m) => Math.abs(j.x - r.g[m].x) < 1.1 && (a.g[m].x - j.x) * (b.g[m].x - a.g[m].x) > 1.4)) return;
    }
    return { start: i, end, dt: dt3, symmetric };
  }
  function pressureSections(rows) {
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].g.length) continue;
      let f = rows[i].g.length === 1 ? fourColumns(rows, i) : twinColumns(rows, i);
      if (!f && rows[i].g.length === 1 && rows[i].g[0].n.isEx && rows[i + 7] && rows[i + 7].t <= rows[i].t + rows[i].read) {
        const u = fourColumns(rows, i, true), v = u?.regular && fourColumns(rows, i + 4);
        if (v?.regular && u.dir === v.dir && Math.abs(u.dt - v.dt) < Math.max(2, 0.07 * u.dt) && near(rows[i + 4].t - rows[i + 3].t, u.dt, Math.max(3, u.dt * 0.1)) && Math.abs(v.all[0].x - u.all[3].x) > 10 && u.all.every((j) => !j.redPartner && !["red", "bend", "circle"].includes(j.flow) && !["rub", "return"].includes(j.stroke?.mode)) && u.all.every((j, k) => Math.abs(j.x - v.all[k].x) <= 1.65)) {
          f = { ...u, mixed: true };
        }
      }
      if (f) {
        f.kind = f.all ? "four" : "counter";
        out.push(f);
        i = f.end;
      }
    }
    return out;
  }
  function crossFeeds(rows, airs) {
    const out = [];
    for (let i = 0; i + 2 < rows.length; i++) {
      const r = rows[i];
      if (r.rails.length || !r.air || r.g.length !== 2 || r.read < 165) continue;
      const y = r.g.find((j) => j.n.kind === "tap" && j.n.isEx && width(j) >= 3 && Math.abs(j.x - 8) > 2.45);
      if (!y) continue;
      const compass = airs.filter((j) => Math.abs(j.t - r.t) < 0.1 && j.n.kind === "air" && j.n.airDir?.startsWith("up"));
      for (const hint of compass) {
        const clap = r.g.find((j) => j.n.kind === "tap" && Math.abs(j.x - hint.x) < 1);
        if (!clap) continue;
        const shot = r.g.find((j) => j !== clap), s = clap.x > 8 ? 1 : -1;
        if ((clap.x - shot.x) * s < 5 || !["tap", "flick"].includes(shot.n.kind)) continue;
        if (hint.n.airDir !== (s > 0 ? "upleft" : "upright")) continue;
        const seq = [shot];
        let b = i + 1, rail3;
        for (; b < rows.length; b++) {
          const step2 = rows[b], q = step2.g[0], last = seq.at(-1);
          if (step2.t > r.t + r.read || step2.g.length !== 1 || step2.t - last.t > 107 || step2.rails.length || q.duet) break;
          if (q.n.kind === "slide" && q.n.endMs - q.t >= 135 && s * (q.x - 8) >= 1.9 && Math.abs(q.x - last.x) <= 5.3) {
            rail3 = q;
            break;
          }
          if (q.n.kind !== "flick" || s * (q.x - last.x) < 0.55 || s * (q.x - last.x) > 5.25) break;
          seq.push(q);
        }
        if (!rail3 || seq.filter((j) => j.n.kind === "flick").length < 2 || seq.some((j) => j.duet) || clap.duet) continue;
        const owner = s > 0 ? "L" : "R", partner = s > 0 ? "R" : "L";
        out.push({ r, b, rail: rail3, clap, seq, owner, partner, s, hint });
        i = b;
        break;
      }
    }
    return out;
  }

  // runtime/v2/split-flicks.mjs
  var sideOf = (n) => n.l + n.r + 1 < 16 ? "L" : "R";
  var meanOf = (n) => (n.l + n.r + 1) * 0.5;
  function splitFlicks(notes) {
    const lines = [];
    let chain = [], last = -1, until = 0;
    const submit = () => {
      if (chain.length >= 4 && chain[3].ms - chain[0].ms <= 348) lines.push(chain);
      chain = [];
    };
    for (const n of notes) {
      if (n.kind === "hold" || n.kind === "slide" || n.kind === "airhold" || n.kind === "airslide") until = Math.max(until, n.endMs);
      if (n.kind !== "flick" || n.ms < until - 0.1 || n.r + 1 - n.l < 3.8 || n.r + 1 - n.l > 10.1 || Math.abs(meanOf(n) - 8) < 1.6) {
        if (n.kind !== "mine") submit();
        continue;
      }
      const prev = chain.at(-1), q = chain.at(-2);
      if (prev && (n.ms - prev.ms > 124 || n.ms - prev.ms < 8 || sideOf(n) === sideOf(prev) || Math.abs(meanOf(prev) - meanOf(n)) < 3.4 || q && (Math.min(q.r, n.r) + 1 - Math.max(n.l, q.l) < 3.1 || Math.abs(meanOf(q) - meanOf(n)) > 2))) submit();
      chain.push(n);
    }
    submit();
    return lines;
  }

  // lookahead/hispeed-physics.mjs
  var DISTANCE_MS = (460 - 65) / (1.5 * 0.06);

  // runtime/v2/visibility.mjs
  var f32 = new Float32Array(1);
  var u32 = new Uint32Array(f32.buffer);
  function motorBudget(h) {
    if (h === Infinity || h == null) return { frames: 27, read: Infinity };
    if (!Number.isFinite(h) || h < 0) throw RangeError("Invalid horizon");
    const frames = Math.min(27, Math.max(0, Math.floor((h - 34) * 0.06)));
    return { frames, read: Math.max(0, h - 34 - Math.ceil((frames + Math.min(4, Math.max(0, frames - 9))) * 1e3 / 120)) };
  }

  // runtime/v2/group-planner.mjs
  var clamp4 = (x2, a, b) => Math.max(a, Math.min(b, x2));
  var mid2 = (n) => (clamp4(n.l, 0, 16) + clamp4(n.r + 1, 0, 16)) * 0.5;
  var ground = (n) => n.kind === "tap" || n.kind === "flick" || n.kind === "slide" || n.kind === "hold";
  var side = (x2) => x2 <= 8 ? "L" : "R";
  function spanAt(n, ms2, cut = Infinity) {
    if (!n.nodes?.length || n.kind === "hold") return [n.l, n.r + 1];
    const a = n.nodes;
    let j = 0, hi2 = a.length;
    while (j + 1 < hi2) {
      const m = j + hi2 >>> 1;
      if (a[m].ms <= ms2 && a[m].ms <= cut) j = m;
      else hi2 = m;
    }
    const p = a[j], q = a[j + 1];
    if (!q || q.ms > cut || p.ms >= ms2) return [p.l, p.r + 1];
    const u = clamp4((ms2 - p.ms) / (q.ms - p.ms), 0, 1);
    return [p.l + (q.l - p.l) * u, 1 + p.r + (q.r - p.r) * u];
  }
  function families(rows, readMs) {
    const g = rows.filter((a) => a.g.length);
    const rub = /* @__PURE__ */ new Map(), roll = /* @__PURE__ */ new Map();
    for (let i = 0; i < g.length; i++) {
      const r = g[i], cut = r.t + readMs(r);
      if (r.g.length !== 1 || r.g[0].kind !== "tap" || rub.has(r) || roll.has(r)) continue;
      const single3 = (q) => q && q.g.length === 1 && q.g[0].kind === "tap";
      const four = g.slice(i, i + 4);
      if (four.length === 4 && four[3].t <= cut && four.every((q, j2) => single3(q) && (!j2 || q.t - four[j2 - 1].t <= 47))) {
        const [a, b, c, d] = four.map((q) => mid2(q.g[0])), s2 = Math.sign(b - a);
        if (s2 * (c - a) >= 5 && s2 * (b - a) > 1 && s2 * (d - c) < -1 && s2 * (d - a) > 1 && s2 * (c - b) > 1 && Math.max(Math.abs(b - a), Math.abs(d - c)) <= 4.6 && Math.abs(b - d) <= 3.5) {
          for (let j2 = 0; j2 < 4; j2++) roll.set(four[j2], { h: j2 < 2 === s2 > 0 ? "L" : "R", digit: j2 % 2 === 0 ? 3 : 1 });
          continue;
        }
      }
      let j = i + 1, s = 0;
      while (j < g.length && g[j].t <= cut && g[j].t - g[j - 1].t <= 39 && g[j].g.length === 1 && ["tap", "flick"].includes(g[j].g[0].kind)) {
        const dx = mid2(g[j].g[0]) - mid2(g[j - 1].g[0]);
        if (Math.abs(dx) < 0.55 || Math.abs(dx) > 4.6 || s && s * dx < 0) break;
        s = Math.sign(dx);
        j++;
      }
      if (j - i < 3) continue;
      const first = mid2(r.g[0]), last = mid2(g[j - 1].g[0]);
      const h = side((first + last) * 0.5);
      if (Math.abs(last - first) < 2.7) continue;
      const stroke2 = { first: r.t, last: g[j - 1].t, dir: s, h, notes: [], wide: Math.abs(last - first) > 6 };
      for (let m = i; m < j; m++) {
        const row = g[m];
        rub.set(row, stroke2);
        stroke2.notes.push(row.g[0]);
      }
    }
    return { rub, roll };
  }
  function entry(n, h, role, stroke2) {
    const finger = h + "3";
    return {
      noteId: n.id,
      noteKind: n.kind,
      ms: n.ms,
      hand: h,
      role,
      fingers: [finger],
      strikes: [finger],
      primaryFinger: finger,
      assistFinger: null,
      isMultiFinger: false,
      attackMs: n.ms,
      offsetMs: 0,
      gestureId: stroke2 ? "s" + stroke2.notes[0].id : null,
      gestures: [],
      badgeText: finger,
      shortBadge: finger
    };
  }
  function partition(notes, plan) {
    const rows = [], idx = /* @__PURE__ */ new Map();
    for (const [i, n] of notes.entries()) {
      idx.set(n.id, i);
      let r = rows.at(-1);
      if (!r || n.ms - r.t > 1e-5) rows.push(r = { t: n.ms, tick: n.tick, g: [], a: [], i });
      if (ground(n)) r.g.push(n);
      else if (n.kind !== "mine") r.a.push(n);
    }
    const limited = plan.mode === "lookahead";
    const span = (r) => limited ? plan.lookaheadMsByEvent?.[r.i] ?? plan.lookaheadMs : Infinity;
    const readMs = (r) => limited ? motorBudget(span(r)).read : Infinity;
    const { rub, roll } = families(rows, readMs);
    const through = plan.human !== false && plan.followFlow !== false;
    const info = {
      windows: 0,
      committed: 0,
      cooling: 0,
      bricks: 0,
      sweeps: new Set(rub.values()).size,
      rolls: roll.size,
      locks: 0,
      flights: 0,
      guided: 0,
      neuralGroups: 0,
      changedByPrior: 0,
      split: 0,
      rail: 0
    };
    const map = {}, jobs = [], airs = [], last = { L: { t: -1e6, x: 4 }, R: { t: -1e6, x: 12 } }, up4 = { L: -1e6, R: -1e6 }, prevTick = {};
    const rails = [];
    let lock = null;
    const pred = (n) => plan.predictions?.[idx.get(n.id)];
    for (const r of rows) {
      const { t, g, a } = r, cut = t + readMs(r);
      for (let j = rails.length - 1; j >= 0; j--) if (rails[j].n.endMs <= t + 1) rails.splice(j, 1);
      if (lock?.end <= t + 0.01) lock = null;
      const sweep = rub.get(r), run = roll.get(r);
      const endX = (n) => {
        if (n.kind !== "slide") return mid2(n);
        const v = spanAt(n, t + Math.min(readMs(r), 180), cut);
        return (v[0] + v[1]) / 2;
      };
      if (g.length > 1) g.sort((x2, y) => mid2(x2) - mid2(y) || endX(x2) - endX(y) || x2.id - y.id);
      const splitFan = g.length > 1 && g.some((n, i) => n.kind === "slide" && g.some((q, b) => i !== b && q.kind === "slide" && Math.abs(mid2(q) - mid2(n)) < 1.5 && Math.abs(endX(n) - endX(q)) >= 3.8));
      const cooling = (h) => t > up4[h] && (r.tick - prevTick[h] === 48 && t - up4[h] < 230 || t - up4[h] <= 162);
      const brick = g.length >= 3 && !splitFan && g.every((q) => q.kind === "tap" || q.kind === "hold") && mid2(g[0]) < 5 && mid2(g.at(-1)) > 11;
      const sc = g.map((n) => mid2(n)), center2 = g.length ? sc.reduce((x2, y) => x2 + y) / g.length : 8;
      const inReach = g.length < 2 || g[1].l - g[0].r - 1 <= 3.65;
      const catchable = g.length > 0 && g.length <= 2 && inReach && Math.abs(center2 - 8) <= 3.2 && g.every((n) => n.kind === "tap");
      const ups = a.filter((n) => n.airDir?.startsWith("up"));
      const liftSet = new Set(ups.map((n) => side(mid2(n))));
      const spring = liftSet.size === 1 && g.length >= 2 && g.every((n) => n.kind === "tap") && a.some((n) => n.airDir?.startsWith("down")) ? [...liftSet][0] : null;
      const catchH = catchable && cooling("L") !== cooling("R") ? cooling("L") ? "R" : "L" : null;
      const held = { L: [], R: [] };
      for (const j of rails) {
        const [l, h] = spanAt(j.n, t, cut);
        held[j.h].push((l + h) * 0.5);
      }
      const choose = (w3) => {
        let best = Infinity, split2 = 0;
        for (let i = 0; i <= g.length; i++) {
          let cost = 0;
          for (const h of ["L", "R"]) {
            const end = h === "L" ? i : g.length, start = h === "L" ? 0 : i;
            if (start === end) continue;
            const x2 = (sc[start] + sc[end - 1]) / 2;
            const reach4 = Math.max(0, g[end - 1].l - g[start].r - 1);
            const side7 = Math.max(0, h === "L" ? x2 - 8 : 8 - x2);
            const gap2 = t - last[h].t, dx = Math.abs(x2 - last[h].x);
            cost += 0.14 + side7 * 0.67 + 0.09 * dx * Math.max(0, 1 - gap2 / 800) + Math.max(0, dx - 1.7) * Math.max(0, 1 - gap2 / 250) * 0.78;
            cost += 0.35 * Math.max(0, sc[end - 1] - sc[start] - 2.3) + 24 * Math.max(0, reach4 - 4.25) ** 2;
            if (reach4 > 2 && start === 0 && end === g.length && g.length === 2 && !catchH) cost += 3.8;
            for (const centre5 of held[h]) cost += 0.97 * Math.max(0, Math.abs(centre5 - x2) - 3.5);
            if (lock?.h === h && t < lock.end) cost += 55;
            if (cooling(h)) cost += 3.6;
            if (catchH && h !== catchH) cost += 7.5;
            if (sweep && h !== (sweep.wide ? through ? sweep.owner ?? (mid2(sweep.notes[0]) <= 8 ? "L" : "R") : x2 <= 8 ? "L" : "R" : sweep.h)) cost += sweep.first === t ? 4 : 8;
            if (run && h !== run.h) cost += 24;
            if (sweep?.owner && h !== sweep.owner) cost += sweep.wide ? through && !rails.length && !lock ? 18 : 0 : 120;
            for (let j = start; j < end; j++) {
              if (splitFan && endX(g[j]) < 8 !== (h === "L")) cost += 50;
              if (brick && sc[j] < 8 !== (h === "L")) cost += 50;
              const p = pred(g[j]);
              if (w3 && p) {
                const prob = p.handProbs[h === "L" ? 0 : 1];
                cost += w3 * (1 - prob);
              }
            }
          }
          if (cost < best) {
            best = cost;
            split2 = i;
          }
        }
        return split2;
      };
      const split = choose(1.8);
      if (g.length) {
        info.neuralGroups++;
        if (split !== choose(0)) info.changedByPrior++;
        if (brick) info.bricks++;
        if (split > 0 && split < g.length) info.split++;
        if (catchH && (split === 0 && catchH === "R" || split === g.length && catchH === "L")) info.cooling++;
      }
      for (const [index, n] of g.entries()) {
        const h = index < split ? "L" : "R", x2 = sc[index];
        if (sweep) sweep.owner = h;
        const role = n.kind === "flick" ? "FLICK" : sweep ? "TAP_SLIDE" : run ? "ROLL" : n.kind !== "tap" ? n.kind.toUpperCase() : brick ? "PALM" : g.length > 1 ? "SPLIT" : "TAP";
        const j = {
          n,
          t,
          h,
          p: pred(n),
          x: x2,
          role,
          sweep,
          run,
          brick,
          catch: catchH === h && g.length === 2,
          group: r,
          cut,
          span: span(r),
          read: readMs(r),
          fork: splitFan,
          exitX: splitFan ? endX(n) : void 0,
          entry: map[n.id] = entry(n, h, role, sweep)
        };
        jobs.push(j);
        if (n.kind === "hold" || n.kind === "slide") {
          rails.push(j);
          info.rail++;
        }
        last[h] = { x: x2, t };
      }
      for (const n of a) {
        const x2 = mid2(n), p = pred(n);
        const parent = map[n.parentId];
        const nearest = g.reduce((b, n2) => !b || Math.abs(mid2(n2) - x2) < Math.abs(mid2(b) - x2) ? n2 : b, null);
        const sustain2 = (n.kind === "airslide" || n.kind === "airhold" || n.kind === "crush") && n.endMs - t >= Math.min(60, readMs(r));
        let h = lock?.h ?? parent?.hand ?? (nearest ? map[nearest.id]?.hand : null) ?? (p?.hand || side(x2));
        if (a.length >= 2 && g.length >= 2 && Math.abs(x2 - 8) > 3.5 && Math.abs(mid2(nearest) - x2) < 2.2 && !lock) h = map[nearest.id].hand;
        if (spring) h = n.airDir?.startsWith("down") ? spring === "L" ? "R" : "L" : spring;
        if (sustain2 && !lock) {
          lock = { h, end: n.endMs };
          info.locks++;
        }
        if (lock && sustain2) lock.end = Math.max(lock.end, n.endMs);
        if (n.airDir?.startsWith("up")) {
          up4[h] = t;
          prevTick[h] = n.tick;
        }
        const q = { n, t, h, x: x2, p, sustain: sustain2, spring, span: span(r), read: readMs(r), entry: map[n.id] = entry(n, h, "AIR") };
        airs.push(q);
      }
    }
    for (const n of notes) if (!map[n.id]) map[n.id] = { noteId: n.id, hand: null, role: "MINE", fingers: [], strikes: [], badgeText: "", shortBadge: "" };
    info.committed = notes.length;
    return { map, jobs, airs, info, rows };
  }

  // runtime/v2/duet.mjs
  var clamp5 = (x2, a, b) => Math.min(b, Math.max(a, x2));
  var mix3 = (x2, y, u) => x2 + u * (y - x2);
  var smooth2 = (u) => {
    u = clamp5(u, 0, 1);
    return u * u * (3 - 2 * u);
  };
  var time = (k) => k * 1e3 / 120;
  var frame = (t) => Math.floor(t * 0.12 + 1e-6);
  var other = (h) => h === "L" ? "R" : "L";
  var hands = ["L", "R"];
  var sign = (h) => h === "L" ? -1 : 1;
  var center = (n) => (n.l + n.r + 1) / 2;
  var width2 = (j) => j.n.r + 1 - j.n.l;
  var life = (j) => j.n.kind === "slide" || j.n.kind === "hold";
  var style = { fixedBrace: "守", press: "指压", counter: "对切", join: "并", palm: "掌", spread: "掌", rub: "搓", glide: "随", brush: "折", red: "滑", flick: "滑" };
  var assigned = (j, h, kind, rank, row, unit3 = j.n.id + 1) => {
    if (!j.duet) j.duet = { kind, rank, row, unit: unit3 };
    j.h = j.entry.hand = j.owner = j.fixed = h;
  };
  function label(j, h, mode, ds, row, unit3 = j.duet?.unit ?? j.n.id + 1) {
    const e = j.entry, ids = ds.map((i) => h + (i + 1)), tag = h + style[mode];
    Object.assign(e, {
      hand: h,
      primaryFinger: ids[0],
      fingers: ids,
      strikes: ids,
      isMultiFinger: ds.length > 1,
      coordinated: true,
      control: mode,
      badgeText: tag,
      shortBadge: tag,
      actionId: unit3,
      actionType: mode === "rub" ? 4 : mode === "palm" || mode === "spread" ? 2 : mode === "brush" || mode === "red" ? 3 : 1,
      gestureId: "g" + unit3,
      gestures: [{ id: "g" + unit3, role: e.role, hand: h, control: mode }]
    });
    j.row = row;
    j.control = mode;
    j.digit = ds[0];
    j.owner = j.h = h;
  }
  function clear(tr, k) {
    for (let i = 0; i < 5; i++) tr.pads[i][k] = void 0;
    tr.ground[k] = 0;
  }
  function motor(tr, k, j, mode, x2, row = 0, shape2 = null) {
    const z = tr.s, unit3 = j.duet?.unit ?? j.n.id + 1;
    if (j.n.kind === "flick") {
      j.finalStroke20 ??= { first: k, last: k, h: tr.h };
      j.finalStroke20.first = Math.min(j.finalStroke20.first, k);
      j.finalStroke20.last = Math.max(j.finalStroke20.last, k);
    }
    const grip = shape2 ?? { ds: [1, 2], xs: [x2 - z * 0.245, x2 + z * 0.245] };
    const { ds, xs } = grip;
    clear(tr, k);
    tr.rock ??= new Float32Array(tr.n);
    tr.rock[k] = grip.rock ?? (row ? 0.117 : -0.018);
    tr.x[k] = clamp5(grip.wrist ?? x2 + z * 0.68, 0.44, 15.56);
    tr.z[k] = 0;
    tr.ground[k] = 1;
    for (let p = 0; p < ds.length; p++) {
      const d = ds[p], v = grip.vs?.[p] ?? (row ? 0.638 : d === 0 ? 0.67 : d === 4 ? 0.456 : 0.375);
      tr.pads[d][k] = { j: grip.jobs?.[p] ?? j, x: xs[p], v, row: +(v > 0.5), control: mode, unit: unit3 };
    }
    tr.forms[k] = { mode, unit: unit3, ds, dots: xs, rigid: true, deck: row ? 0.638 : 0.375 };
  }
  function prepareAir(a, rows, stats) {
    const tracks = [];
    for (const air2 of a.airs) {
      if (!air2.sustain || !["airslide", "airhold"].includes(air2.n.kind) || air2.read < 190) continue;
      const list = [];
      let owner = air2.h;
      for (const row of rows) {
        if (row.t < air2.t + 180) continue;
        if (row.t > air2.n.endMs - 153) break;
        if (row.g.length !== 1 || row.g[0].n.kind !== "tap" || row.g[0].n.isEx || row.g[0].duet) continue;
        if (row.before < 166 || row.after < 166 || row.rails.length < 1 || row.rails.length > 2) continue;
        const j = row.g[0], l = j.n.l, r = j.n.r + 1, t = row.t;
        if (width2(j) > 4 || row.rails.some((q) => q.n.endMs < t + 106)) continue;
        const strips = row.rails.map((q) => ({ j: q, span: spanAt(q.n, t, t + j.read) })).sort((u, v) => u.span[0] - v.span[0]);
        if (strips.length === 2) {
          if (Math.abs(strips[0].span[1] - l) > 0.4 || Math.abs(strips[1].span[0] - r) > 0.4 || r - l > 3.6) continue;
          if (!list.length && t - air2.t + 166 <= air2.read) air2.h = air2.entry.hand = air2.fixed = owner = air2.x <= 8 ? "L" : "R";
        } else {
          const [u, v] = strips[0].span;
          if (r > u + 0.05 && l < v - 0.05) continue;
          if (Math.abs(j.x - air2.x) > 5.6 || Math.min(Math.abs(r - u), Math.abs(l - v)) < 0.1) continue;
          if (!list.length && t - air2.t + 166 <= air2.read) air2.h = air2.entry.hand = air2.fixed = owner = j.x < (u + v) * 0.5 ? "L" : "R";
        }
        if (a.airs.some((q) => q !== air2 && Math.abs(q.t - t) < 123)) continue;
        assigned(j, owner, "airDip", list.length, 0);
        list.push({ j, strips, air: air2 });
        stats.dips++;
      }
      if (list.length) tracks.push({ air: air2, list });
    }
    return tracks;
  }
  function enactAir(group, tr, stats, lead) {
    const { air: air2, list } = group, arm2 = tr[air2.h], base = tr[other(air2.h)];
    for (const [idx, dip] of list.entries()) {
      const { j, strips } = dip;
      const k0 = frame(j.t), start = Math.max(k0 - Math.min(lead, 18), 0), end = Math.min(k0 + 17, arm2.n - 1);
      const x2 = clamp5(j.x + 0.68 * arm2.s, 0.57, 15.43);
      label(j, arm2.h, "join", [1, 2], 0);
      const lo2 = k0 - 9, hi2 = k0 + 11;
      for (let k = start; k <= end; k++) {
        const dt3 = k - k0;
        const w3 = dt3 < -3 ? smooth2((k - start) / (k0 - 3 - start)) : dt3 > 4 ? smooth2((end - k) / (end - k0 - 4)) : 1;
        arm2.x[k] = mix3(arm2.x[k], x2, w3);
        if (k < lo2 || k > hi2) continue;
        if (dt3 >= 0 && dt3 < 2) {
          motor(arm2, k, j, "join", j.x);
          continue;
        }
        clear(arm2, k);
        const u = dt3 < 0 ? -dt3 / 9 : (dt3 - 1) / 10;
        arm2.z[k] = Math.min(arm2.z[k] + 2.5, Math.min(4.32, Math.max(0, u * 4.55)));
        arm2.dir[k] = dt3 < 0 ? "down" : "up";
      }
      if (strips.length === 2) {
        const [a, b] = strips, h = base.h, z = base.s;
        const from = Math.max(k0 - Math.min(lead, 18), idx ? Math.floor((k0 + frame(list[idx - 1].j.t)) * 0.5) : 0);
        const next = list[idx + 1]?.j;
        const until = Math.min(end, next && next.t - j.t <= j.read ? Math.floor((k0 + frame(next.t)) * 0.5) - 1 : end);
        for (let k = from; k <= until; k++) {
          const t = time(k), left2 = spanAt(a.j.n, t, t + j.read), right2 = spanAt(b.j.n, t, t + j.read);
          const L = Math.min(j.n.l - 0.28, left2[1] - 0.24), R = Math.max(j.n.r + 1 + 0.28, right2[0] + 0.24);
          const mid12 = (L + R) / 2, w3 = Math.min(2.255, (R - L) / 2);
          const ds = [0, 4], xs = [mid12 - z * w3, mid12 + z * w3], jobs = z > 0 ? [a.j, b.j] : [b.j, a.j];
          motor(base, k, a.j, "spread", mid12, 1, { ds, xs, jobs, wrist: mid12 + z * 0.42, rock: 0.05, vs: [0.78, 0.64] });
        }
      } else {
        const hold2 = strips[0].j;
        for (let k = start; k <= end; k++) {
          const t = time(k), [l, r] = spanAt(hold2.n, t, t + j.read);
          motor(base, k, hold2, "glide", clamp5(base.x[k] - base.s * 0.68, l + 0.45, r - 0.45), 1);
        }
      }
    }
  }
  function describeDuet(a, info) {
    const stats = info.duet = { dips: 0, inverted: 0, weaveTurns: 0 }, rows = [], rails = [];
    let row;
    for (const j of a.jobs) {
      if (!row || Math.abs(j.t - row.t) > 0.01) {
        for (let i = rails.length - 1; i >= 0; i--) if (rails[i].n.endMs <= j.t + 0.01) rails.splice(i, 1);
        const before = row ? j.t - row.t : Infinity;
        if (row) row.after = before;
        row = { t: j.t, g: [], rails: [...rails], before, after: Infinity, read: j.read, index: rows.length };
        rows.push(row);
      }
      row.g.push(j);
      if (life(j)) rails.push(j);
    }
    const airAt = new Set(a.airs.map((j) => frame(j.t)));
    let ix = 0, lock = -1;
    for (const r of rows) {
      while (ix < a.airs.length && a.airs[ix].t <= r.t + 0.1) {
        const u = a.airs[ix++];
        if (u.sustain) lock = Math.max(lock, u.n.endMs);
      }
      r.air = airAt.has(frame(r.t)) || lock > r.t + 0.01;
    }
    const returns20 = returnStroke20(a, rows, stats);
    const railRuns20 = railArc20(a, rows, stats);
    const splits20 = pairedRub20(rows, stats), repeat20 = doubleFlick20(a, rows, stats);
    repeat20.push(...airReturns20(a, rows, stats));
    const pairs20 = motorPairs20(a, rows, stats);
    const palms19 = prescore(rows, stats, a.pressureBook);
    const feeds = bridge19(a, rows, stats);
    const loops = turns19(a, rows, stats);
    const gold = diagonals19(a, rows, stats);
    const close19 = posts19(a, rows, stats);
    const cloth19 = wrap19(a, rows, stats);
    const twins = twinFlicks(a, rows, stats);
    const sheets = broadSheets(rows, a.airs, stats);
    const sky = prepareAir(a, rows, stats);
    const sweeps2 = traversals(rows, a.airs, stats);
    const rub = scrubs(rows, stats);
    const rush = rushing(rows, stats);
    const relay19 = rallies19(a, rows, rush, stats);
    const strikes = pulses(rows, stats);
    strikes.push(...bothAvailable(rows, stats));
    strikes.sort((a2, b) => a2.k - b.k);
    return { returns20, railRuns20, splits20, repeat20, pairs20, sky, rows, stats, sweeps: sweeps2, rub, strikes, rush, sheets, twins, palms19, feeds, loops, gold, close19, cloth19, relay19 };
  }
  function performDuet(d, tr, a, lead) {
    if (!d) return;
    drawBeats(d.strikes, tr, lead);
    for (const s of d.rush) {
      driveRush(s, tr, lead);
      prepareRush(s, tr, lead, a.jobs, d.stats);
    }
    for (const p of d.rub) drawScrub(p, tr, lead);
    for (const v of d.sweeps) drawTraverse(v, tr, lead);
    coupleFlicks(tr, a.jobs, lead, d.stats);
    for (const v of d.sheets) driveSheets(v, tr, lead);
    for (const v of d.twins) driveTwin(v, tr, lead);
    for (const v of d.sky) enactAir(v, tr, d.stats, lead);
    for (const p of connectPress20(d.palms19, tr, d.stats)) fingerPulse(p, tr, lead);
    for (const v of d.feeds) drawBridge19(v, tr, lead);
    for (const p of d.loops) drawTurn19(p, tr, lead);
    for (const p of d.gold) goldDraw19(p, tr, lead);
    for (const v of d.close19) drawPosts19(v, tr, lead);
    for (const v of d.relay19) drawRally19(v, tr, lead);
    for (const v of d.cloth19) paintWrap19(v, tr, lead, d.stats);
    drawPairs20(d.pairs20, tr, lead);
    for (const p of d.splits20) pressRub20(p, tr, lead);
    for (const p of d.repeat20) drawDouble20(p, tr, lead);
    for (const v of d.railRuns20) drawArc20(v, tr, lead);
    for (const p of d.returns20) drawReturn20(p, tr, lead);
    const orbits = makeCircles20(a);
    for (const env of orbits) if (env.prev) env.prev.next = env;
    for (const env of orbits) circlePad20(env, tr, lead);
    d.stats.orbitArcs = orbits.filter((x2) => x2.arc).length;
    d.stats.orbits = orbits.filter((x2) => x2.done).length;
    finishFlicks20(tr, a.jobs, d.stats);
    keepRiseEnds(a, tr);
    reassignSingles20(a, tr, lead, d.stats);
  }
  function traversals(rows, airs, stats) {
    const moves = [];
    for (const [i, row] of rows.entries()) {
      if (row.rails.length || row.g.length > 2 || row.read < 175) continue;
      const j = row.g.find((t) => !t.duet && t.n.kind === "slide" && width2(t) <= 6.01);
      if (!j || row.g.some((t) => t !== j && (!tap(t) || t.duet))) continue;
      const n = j.n, span = Math.min(n.endMs - row.t, row.read), dir3 = Math.sign(8 - j.x);
      if (span < 138 || span > 2500 || !dir3 || Math.abs(j.x - 8) < 1.85) continue;
      const cut = row.t + row.read;
      const tests = (n.nodes ?? []).filter((q) => q.ms <= cut);
      if (!tests.some((q) => (center(q) - j.x) * dir3 >= 5.5 && dir3 * (center(q) - 8) >= 1.3)) continue;
      const h = dir3 === 1 ? "L" : "R", free3 = other(h), side7 = [], exit = [];
      let valid2 = true, cross = false, back = false;
      for (let x2 = i; rows[x2] && rows[x2].t <= n.endMs + 0.1; x2++) {
        const r = rows[x2], t = r.t;
        const [l, u] = spanAt(n, t, cut), w3 = (l + u) * 0.5;
        if (t > cut) break;
        for (const v of r.g) {
          if (v === j) continue;
          if (v.duet) {
            valid2 = false;
            break;
          }
          if (v.n.kind === "flick" && Math.abs(t - n.endMs) < 1.8 && v.n.r + 1 >= l - 1 && v.n.l <= u + 1) {
            exit.push(v);
            back = true;
            continue;
          }
          if (!tap(v) || Math.abs(v.x - w3) < 2.85) {
            valid2 = false;
            break;
          }
          if ((w3 - v.x) * dir3 > 2.8) cross = true;
          side7.push(v);
        }
      }
      if (!valid2 || !cross || side7.length < 1 || exit.length > 1) continue;
      if (side7.some((u, i2) => i2 && u.t - side7[i2 - 1].t < 103)) continue;
      const at2 = airs.filter((q) => q.t <= cut && Math.abs(q.t - n.endMs) < 1.2 && side7.some((v) => v.n.id === q.n.parentId || Math.abs(q.x - v.x) < 1.2 && Math.abs(v.t - q.t) < 1.2));
      if (at2.length && at2.some((q) => q.n.airDir?.startsWith("up") && (dir3 > 0 && q.n.airDir.endsWith("left") || dir3 < 0 && q.n.airDir.endsWith("right")))) continue;
      assigned(j, h, "traverse", 0, 0);
      for (const [r, v] of side7.entries()) lockShot(v, free3, "assist", r, 1, v.n.id + 1);
      for (const q of at2) q.fixed = q.entry.hand = q.h = free3;
      if (exit.length) {
        const z = exit[0];
        assigned(z, h, "return", 0, 0);
        z.slash = -dir3;
        z.precision = false;
      }
      stats.traverse = (stats.traverse ?? 0) + 1;
      stats.returns = (stats.returns ?? 0) + +back;
      moves.push({ j, h, dir: dir3, side: side7, exit, at: at2, cut });
    }
    return moves;
  }
  function thinEnd(j, arm2, free3, k, rise = null) {
    const n = j.n, cut = time(k) + j.read, w3 = width2(j);
    if (j.read < 175 || k < 1 || k >= arm2.n || k !== frame(n.endMs) || n.endMs > cut || j.h !== arm2.h || j.fork || w3 < 1 || w3 > 6.01 || !n.nodes?.length) return false;
    if (arm2.ground[k] || arm2.forms[k] || arm2.soft?.[k] || !freeGap19(arm2, k, k + 1, /* @__PURE__ */ new Set()) || free3.soft?.[k] || free3.reserved?.[k] || free3.holdArm?.[k] || free3.returnArc?.[k]) return false;
    for (let b = k + 1; b <= k + 2 && b < arm2.n; b++) {
      if (arm2.slots[b].some((c) => c.on && c.j !== j) || arm2.pads.some((p) => p[b] && p[b].j !== j)) return false;
    }
    const slot = free3.slots[k][0], q = slot?.j;
    if (free3.slots[k].length !== 1 || !slot.on || slot.merged?.length || !tap(q) || q.duet || q.h !== free3.h || q.t > cut || !same(q.t, n.endMs) || q.group?.g?.length !== 1 || q.sweep || q.stroke || q.run || q.follow || q.coast || q.rail) return false;
    const [l, r] = spanAt(n, time(k), cut), end = n.nodes.at(-1);
    if (end.ms > cut || !same(end.ms, n.endMs)) return false;
    const separate = free3.s > 0 ? q.n.l >= Math.max(r, end.r + 1) : q.n.r + 1 <= Math.min(l, end.l);
    if (!separate || Math.abs(q.x - (l + r) / 2) < 2.85) return false;
    if (arm2.pads.some((p) => p[k - 1] && p[k - 1].x >= q.n.l && p[k - 1].x < q.n.r + 1)) return false;
    if (free3.pads.some((p) => p[k - 1] || p[k] && p[k].j !== q) || !free3.pads.some((p) => p[k]?.j === q && p[k].x >= q.n.l && p[k].x < q.n.r + 1)) return false;
    let x2 = center(n), d = 0, turns = 0, reach4 = 0;
    for (const p of n.nodes) {
      if (p.ms > cut || p.r + 1 - p.l !== w3) return false;
      const dx = Math.sign(center(p) - x2);
      if (dx && d && dx !== d) turns++;
      if (dx) d = dx;
      x2 = center(p);
      reach4 = Math.max(reach4, (center(n) - x2) * arm2.s);
    }
    if (reach4 < 5.5 || !arm2.pads.some((p) => p[k - 1]?.j === j && p[k - 1].x >= l && p[k - 1].x < r)) return false;
    const air2 = q.group.a ?? [];
    if (!rise) return !air2.length && turns === 1 && d === arm2.s && Math.abs(x2 - center(n)) < w3;
    const before = n.nodes.at(-2);
    return before && before.ms <= time(k - 1) && before.l === end.l && before.r === end.r && air2.length === 1 && air2[0] === rise.n && rise.h === arm2.h && turns === 0 && d === -arm2.s && same(l, end.l) && same(r, end.r + 1);
  }
  function keepRiseEnds(a, tr) {
    const rises = /* @__PURE__ */ new Map();
    for (const u of a.airs) if (u.n.kind === "air" && u.n.airDir === "up" && !u.sustain)
      rises.set(u.n.parentId, u);
    if (!rises.size) return;
    for (const j of a.jobs) {
      if (j.n.kind !== "slide" || j.duet || j.rail || j.coast || j.sweep || j.stroke || j.releaseAt || j.runOut || j.gateEnd) continue;
      const rise = rises.get(j.n.id), k = frame(j.n.endMs);
      if (!rise || j.stop !== k - 1 || !same(rise.t, j.n.endMs)) continue;
      const arm2 = tr[j.h];
      if (!thinEnd(j, arm2, tr[other(j.h)], k, rise)) continue;
      const [l, r] = spanAt(j.n, time(k), time(k) + j.read);
      for (const p of arm2.pads) {
        const prev = p[k - 1];
        if (prev?.j !== j || prev.x < l || prev.x >= r) continue;
        p[k] = { ...prev, head: null };
      }
      arm2.ground[k] = 1;
      arm2.z[k] = 0;
    }
  }
  function drawTraverse(v, tr, lead) {
    const { j, h, dir: dir3, side: side7, at: at2, exit, cut } = v, arm2 = tr[h], free3 = tr[other(h)], n = j.n, start = frame(j.t);
    const stop = Math.min(frame(n.endMs), arm2.n - 1);
    label(j, h, "glide", [1, 2], 0);
    const wx = j.x + dir3 * Math.min(1.85, width2(j) * 0.32) + arm2.s * 0.62;
    let first = start;
    while (first > 0 && first > start - Math.min(lead, 23) && !arm2.ground[first - 1]) first--;
    for (let p = first; p < start; p++) arm2.x[p] = mix3(arm2.x[p], wx, smooth2((p - first + 1) / (start - first + 1)));
    const toward2 = (k) => spanAt(n, time(k), time(k) + j.read);
    const endx = exit[0]?.x ?? 0;
    for (let k = start; k <= stop; k++) {
      if (time(k) > cut && tr.L.slots[k].concat(tr.R.slots[k]).some((c) => c.j !== j && c.j.duet?.kind !== "assist")) {
        if (exit.length || !thinEnd(j, arm2, free3, k)) break;
      }
      const [l, r] = toward2(k), x0 = (l + r) * 0.5;
      let x2 = x0;
      if (k <= start + 9 && r - l > 3.7) x2 += dir3 * Math.min(1.85, (r - l) * 0.32) * (1 - (k - start) / 10);
      if (exit.length && k >= stop - 7) x2 = clamp5(mix3(x2, endx + dir3 * 1.01, smooth2(1 - (stop - k) / 8)), l + 0.28, r - 0.28);
      motor(arm2, k, j, "glide", x2, 0, { ds: [1, 2], xs: [x2 - arm2.s * 0.24, x2 + arm2.s * 0.24], wrist: x2 + arm2.s * 0.62, rock: -0.105, vs: [0.342, 0.342] });
      if (k > start + 2 && k < stop - 1 && !free3.pads.some((p) => p[k] && p[k].j !== j)) clear(free3, k);
    }
    const events = side7.map((job, i) => ({ r: { g: [job], rails: [], t: job.t, before: job.t - j.t || 175, index: i }, rank: i, kind: "assist", row: 1, palm: false, h: free3.h, x: job.x, k: frame(job.t) }));
    drawBeats(events, tr, lead);
    if (exit.length) {
      const f = exit[0], k0 = frame(f.t), sx = f.x + dir3 * 0.96;
      label(f, h, "flick", [1, 2], 0);
      const count = Math.min(7, arm2.n - k0 - 1);
      for (let m = 0; m <= count; m++) motor(arm2, k0 + m, f, "flick", sx - dir3 * m * 0.327, 0);
      if (at2.length) {
        const dx = clamp5((dir3 > 0 ? 11.2 : 4.8) - free3.x[k0 + 2], -7.3, 7.3);
        const origin2 = free3.x[k0 + 2];
        for (let b = 3; b <= 23 && k0 + b < arm2.n; b++) {
          const k = k0 + b;
          if (free3.pads.some((p) => p[k] && p[k].j !== f && p[k].j !== j)) break;
          clear(free3, k);
          free3.dir[k] = at2[0].n.airDir;
          free3.x[k] = origin2 + dx * smooth2((b - 2) / 21);
          free3.z[k] = Math.max(free3.z[k], 4.45 * Math.sin(Math.PI * (b - 2) / 22));
        }
      }
    }
  }
  function scrubs(rows, stats) {
    const out = [];
    const take = (jobs, h, kind, dir3) => {
      const unit3 = jobs[0].n.id + 1;
      for (const [p, j] of jobs.entries()) lockShot(j, h, kind, p, 0, unit3);
      out.push({ jobs, h, kind, dir: dir3 });
      stats[kind] = (stats[kind] ?? 0) + jobs.length;
    };
    for (const [i, a] of rows.entries()) {
      if (a.rails.length || a.read < 163 || a.g.length > 2) continue;
      const head3 = a.g.find((j) => !j.duet && tap(j) && j.n.isEx && width2(j) <= 6);
      if (!head3) continue;
      const dir3 = head3.n.l === 0 ? 1 : head3.n.r === 15 ? -1 : 0;
      if (!dir3) continue;
      const part = [head3];
      let dt3 = 0;
      for (let m = i + 1; m < rows.length; m++) {
        const r = rows[m], last = part.at(-1);
        if (!dt3) dt3 = r.before;
        if (r.before < 25 || r.before > 65.9 || Math.abs(dt3 - r.before) > 2.5 || r.rails.length || r.g.length > 2) break;
        const j = r.g.find((u) => !u.duet && tap(u) && !u.n.isEx && (dir3 > 0 ? u.n.l === 0 : u.n.r === 15));
        if (!j || width2(j) < width2(last) + 0.5 || width2(j) > width2(last) + 4.5) break;
        if (r.g.length === 2 && r.g.some((q) => q !== j && (!q.n.isEx || dir3 * (q.x - j.x) <= 0))) break;
        part.push(j);
      }
      if (part.length >= 4 && part[3].t - a.t <= a.read) take(part, dir3 === 1 ? "L" : "R", "rake", dir3);
    }
    const ex = (r) => fresh(r) && !r.air && r.g.length <= 2 && r.g.every((j) => j.n.isEx && width2(j) >= 2.9);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!ex(r) || r.read < 143) continue;
      const groups2 = { L: [], R: [] };
      let end = i;
      for (; end < rows.length && ex(rows[end]); end++) {
        const a = rows[end];
        if (end > i && a.before > 160) break;
        const later = a.g.map((j) => j.x < 8 ? "L" : "R");
        if (later.length === 2 && later[0] === later[1]) break;
        const aligned2 = a.g.every((j, t) => {
          const prior = groups2[later[t]].at(-1);
          if (!prior) return true;
          return j.t - prior.t <= 172 && Math.min(prior.n.r, j.n.r) + 1 - Math.max(prior.n.l, j.n.l) >= 2.8 && Math.abs(prior.x - j.x) <= 3.25;
        });
        if (!aligned2) break;
        for (const [z, j] of a.g.entries()) groups2[later[z]].push(j);
      }
      if (end <= i) continue;
      for (const h of hands) {
        const a = groups2[h];
        if (a.length < 4 || a[3].t - a[0].t > r.read) continue;
        take(a, h, "exRub", h === "L" ? 1 : -1);
      }
      i = end - 1;
    }
    return out;
  }
  function drawScrub(p, tr, lead) {
    const { h, dir: dir3, jobs, kind } = p, arm2 = tr[h], start = frame(jobs[0].t), end = frame(jobs.at(-1).t);
    const isRed = kind === "rake";
    const first = jobs[0], unit3 = first.n.id + 1;
    let idx = 0;
    const init = (j) => clamp5(j.x, j.n.l + 1.2, j.n.r + 1 - 1.2);
    for (const j of jobs) label(j, h, "rub", [1, 2], 0, unit3);
    const through = isRed ? 1 : 3;
    for (let k = start; k <= Math.min(end + through, arm2.n - 1); k++) {
      if (k > end && arm2.pads.some((v) => v[k] && v[k].j.t > jobs.at(-1).t + 0.01)) break;
      while (idx + 1 < jobs.length && frame(jobs[idx + 1].t) <= k) idx++;
      const j = jobs[idx], b = jobs[idx + 1], age = k - start;
      const phase = b ? clamp5((k - frame(j.t)) / (frame(b.t) - frame(j.t)), 0, 1) : 0;
      let x2;
      if (isRed) {
        const distance = 2.797 + idx + phase + (b ? 0 : (k - frame(j.t)) * 0.167);
        x2 = dir3 > 0 ? distance : 16 - distance;
      } else {
        const w3 = Math.min(1.14, (width2(j) - 1.1) * 0.37);
        const cx = mix3(init(j), b ? init(b) : init(j), smooth2(phase));
        x2 = cx - dir3 * w3 * Math.cos(Math.PI * (age + 1) / 8.75);
      }
      motor(arm2, k, j, "rub", x2, 0, { ds: [1, 2], xs: [x2 - arm2.s * 0.236, x2 + arm2.s * 0.236], wrist: x2 + arm2.s * 0.68, rock: -0.012, vs: [0.38, 0.38] });
    }
    for (let k = end + through + 1; k < Math.min(arm2.n, end + 8); k++) {
      if (arm2.pads.some((v) => v[k] && v[k].j.duet?.unit !== unit3)) break;
      if (arm2.pads.some((v) => v[k])) clear(arm2, k);
    }
  }
  var tap = (j) => j.n.kind === "tap";
  var fresh = (row) => row && !row.rails.length && row.g.length && row.g.every((j) => !j.duet && tap(j));
  var mainTap = (r) => r.g.find((j) => !j.n.isEx) ?? r.g[0];
  var same = (a, b) => Math.abs(a - b) < 0.01;
  function beat(r) {
    if (r.g.length === 1) return r.g[0].x;
    const a = r.g[0], b = r.g.at(-1);
    return (a.n.r + 1 + b.n.l) * 0.5;
  }
  function simple(r) {
    if (!fresh(r) || r.g.length > 3) return false;
    const gap2 = r.g.at(-1).n.l - r.g[0].n.r - 1;
    return gap2 <= 2.85 && r.g.every((j) => width2(j) >= 1.75);
  }
  function lockShot(j, h, kind, rank, row, unit3) {
    assigned(j, h, kind, rank, row, unit3);
    j.follow = null;
    j.sweep = null;
    j.stroke = null;
    j.run = null;
    j.coast = 0;
    j.rail = null;
    j.step = 0;
    j.runIn = j.runOut = j.releaseAt = j.brick = j.slash = 0;
    j.role = j.entry.role = kind === "rake" || kind === "exRub" ? "TAP_SLIDE" : kind === "jack" || kind === "cluster" ? "PALM" : "TAP";
    j.beat = kind === "jack" || kind === "cluster" ? "palm" : "join";
  }
  function pulses(g, stats) {
    const out = [];
    const push = (r, h, kind, rank, x2, palm, row = +(h === "L")) => {
      const unit3 = r.g[0].n.id + 1;
      for (const j of r.g) lockShot(j, h, kind, rank, row, unit3);
      const item = { r, h, kind, rank, x: x2, palm, row, k: frame(r.t) };
      out.push(item);
      stats[kind] = (stats[kind] ?? 0) + 1;
    };
    for (let i = 0; i < g.length; i++) {
      const a = g[i];
      if (!simple(a) || a.air || a.read < 163) continue;
      const m = mainTap(a);
      if (m.n.isEx || width2(m) > 8) continue;
      const v = (r) => simple(r) && !r.air && r.g.length < 3 && r.g.some((j) => !j.n.isEx && Math.abs(j.x - m.x) < 0.42) && r.g.every((j) => !j.n.isEx ? Math.abs(j.x - m.x) < 0.42 : Math.min(m.n.l - j.n.r - 1, j.n.l - m.n.r - 1) < 1 && Math.abs(m.x - j.x) < 6);
      let b = i + 1;
      const gap2 = g[b]?.t - a.t;
      if (!(gap2 >= 49 && gap2 <= 101 && gap2 * 3 <= a.read)) continue;
      for (; b < g.length && Math.abs(g[b].before - gap2) < 2.7 && v(g[b]); b++) ;
      if (b - i < 4) continue;
      const start = m.x < 8 ? "L" : "R";
      for (let t = i; t < b; t++) {
        const r = g[t], h = (t - i) % 2 ? other(start) : start;
        const y = r.g.find((j) => j.n.isEx), near3 = m.x >= 8 ? -1 : 1;
        const x2 = m.x + (y ? Math.sign(y.x - m.x) : near3) * Math.min(width2(m) * 0.5 - 0.41, 1.3);
        push(r, h, "jack", t - i, x2, true);
      }
      i = b - 1;
    }
    for (let i = 0; i + 3 < g.length; i++) {
      const a = g[i];
      if (!simple(a) || a.air) continue;
      const gap2 = g[i + 1].t - a.t;
      if (!(gap2 >= 46 && gap2 <= 130 && 3 * gap2 <= a.read)) continue;
      const ok = (q, b2 = 0) => simple(q) && !q.air && (b2 || Math.abs(q.before - gap2) < 2.4);
      const pair2 = (r) => r.g.length > 1;
      if (!ok(g[i + 1]) || !ok(g[i + 2]) || !ok(g[i + 3])) continue;
      const anchor = beat(a), reply = beat(g[i + 1]);
      const sync = Math.abs(anchor - reply);
      const two = pair2(a) !== pair2(g[i + 1]);
      if (two && (pair2(a) !== pair2(g[i + 2]) || pair2(g[i + 1]) !== pair2(g[i + 3]))) continue;
      const groupType = two ? "cluster" : "duplex";
      const rowOK = (t) => {
        const q = g[t], prev = g[t - 2];
        if (!ok(q)) return false;
        const d = Math.abs(beat(q) - beat(prev));
        const adj = beat(q) - beat(g[t - 1]), last = beat(g[t - 1]) - beat(prev);
        if (two && pair2(prev) !== pair2(q)) return false;
        if (!two && pair2(prev) !== pair2(q)) {
          if (q.g.some((j) => !j.n.isEx) || q.g.length > 2) return false;
        }
        const crosses2 = t >= i + 3 && (beat(g[t - 2]) - beat(g[t - 3])) * (beat(g[t]) - beat(g[t - 1])) <= 0;
        if (d > Math.max(4.18, gap2 * 0.052) || !crosses2 && !two && Math.abs(adj) > 1.25 && Math.abs(last) > 1.25 && adj * last > 0 && d > 3.48) return false;
        return true;
      };
      if (!rowOK(i + 2) || !rowOK(i + 3)) continue;
      if (sync < 0.6 && Math.abs(beat(g[i + 2]) - beat(g[i + 3])) < 1 && !two) continue;
      const first = g.slice(i, i + 4);
      if (first.every((r) => r.g.every((j) => j.n.isEx))) continue;
      if (gap2 < 67 && !two && first.some((r) => r.g.some((j) => j.n.kind === "tap" && j.stroke?.mode === "rub"))) continue;
      if (gap2 > 108 && !two && (i + 5 >= g.length || 5 * gap2 > a.read || !rowOK(i + 4) || !rowOK(i + 5))) continue;
      let score = (reply - anchor) * 0.78 + (beat(g[i + 3]) - beat(g[i + 2])) * 0.26;
      for (let z = 0; z < 4; z++) {
        for (const j of first[z].g) {
          const prob = j.p?.handProbs?.[1];
          if (z === 0 && Number.isFinite(prob)) score += (0.5 - prob) * 1.03 / first[z].g.length;
        }
      }
      const ending = i ? g[i - 1].g.concat(g[i - 1].rails).find((j) => life(j) && j.n.endMs <= a.t + 0.1 && j.n.endMs > a.t - 109) : null;
      if (ending) {
        const [ll, rr] = spanAt(ending.n, ending.n.endMs, a.t);
        const h = ending.h, x2 = (ll + rr) * 0.5;
        if (Math.abs(x2 - anchor) > 5.6 && Math.abs(x2 - reply) + 2 < Math.abs(x2 - anchor)) score = h === "L" ? -5 : 5;
      }
      const old = g[i - 1]?.g[0], past = g[i - 2]?.g[0];
      const split = two && old?.duet?.kind === "cluster" && past?.duet?.kind === "cluster" && old.h !== past.h && Math.abs(a.before - gap2) < 2.6 && pair2(g[i - 1]) !== pair2(a) && pair2(g[i - 2]) === pair2(a) && Math.abs(beat(g[i - 1]) - anchor) > gap2 * 0.104 && Math.abs(beat(g[i - 2]) - anchor) < gap2 * 0.211;
      const start = split ? past.h : score >= 0 ? "L" : "R";
      if (split && !pair2(a)) {
        const prev = out.at(-2);
        if (prev && prev.r === g[i - 2] && !prev.palm) prev.x += Math.sign(anchor - prev.x) * Math.min(width2(past) * 0.35, 1.19);
      }
      let b = i + 2;
      while (b < g.length && rowOK(b)) b++;
      if (b - i < 4) continue;
      let phase = 0;
      for (let t = i; t < b; t++) {
        const r = g[t], h = (t - i) % 2 ? other(start) : start;
        const x2 = beat(r) + (split && t === i && !pair2(a) ? Math.sign(beat(g[i - 2]) - anchor) * Math.min(width2(a.g[0]) * 0.36, 1.25) : 0);
        if (t > i) {
          const order = (h === "L" ? -1 : 1) * (x2 - beat(g[t - 1]));
          if (order < -1.6) stats.inverted++;
          if (Math.abs(order) > 1.6 && phase && Math.sign(order) !== phase) stats.weaveTurns++;
          if (Math.abs(order) > 1.6) phase = Math.sign(order);
        }
        push(r, h, groupType, t - i, x2, pair2(r));
      }
      i = b - 1;
    }
    for (let i = 0; i < g.length; i++) {
      const a = g[i];
      if (!simple(a) || a.air || a.g.length > 1 || width2(a.g[0]) < 7 || a.read < 190) continue;
      const m = a.g[0], h = m.n.l >= 3 ? "R" : m.n.r < 13 ? "L" : null;
      if (!h) continue;
      const v = g[i + 1], b = g[i + 2];
      if (!simple(v) || !simple(b) || v.air || b.air || b.t - a.t > 143 || b.t - a.t < 95 || b.t - a.t > a.read || v.g.length !== 1 || b.g.length !== 1 || !inside(m, b.g[0]) || inside(m, v.g[0]) || width2(b.g[0]) > 6) continue;
      if (v.g[0].n.l < m.n.r + 1 && v.g[0].n.r + 1 > m.n.l) continue;
      const x2 = b.g[0].x;
      push(a, h, "eighth", 0, x2, false);
      push(v, other(h), "eighth", 0, v.g[0].x, false);
      push(b, h, "eighth", 1, x2, false);
      i += 2;
    }
    return out.sort((a, b) => a.k - b.k);
  }
  function inside(a, b) {
    return b.n.l >= a.n.l && b.n.r <= a.n.r;
  }
  function palmShape(r, h, x2, row, wide) {
    const z = sign(h), s = r.g.length > 1;
    const gap2 = r.g.at(-1).n.l - r.g[0].n.r - 1;
    const d = Math.max(wide ? 1.25 : 1.05, s ? gap2 * 0.5 + 0.29 : 0);
    const ds = [1, 2, 3, 4], xs = ds.map((_, p) => x2 + z * d * (2 * p / 3 - 1));
    const jobs = xs.map((v) => r.g.find((j) => v >= j.n.l && v <= j.n.r + 1) ?? mainTap(r));
    return { ds, xs, wrist: x2, jobs, rock: row ? 0.195 : -0.184, vs: ds.map((_, i) => row ? 0.7 : i === 3 ? 0.438 : 0.32) };
  }
  function drawBeats(group, tracks, lead) {
    const last = { L: null, R: null };
    for (const a of group) {
      const { r, h, x: x2, k, palm, row, kind } = a, z = sign(h), arm2 = tracks[h], j = mainTap(r), mode = palm ? "palm" : "join";
      let shape2 = palm ? palmShape(r, h, x2, row, kind === "jack") : { ds: [1, 2], xs: [x2 - z * 0.256, x2 + z * 0.256], wrist: x2 + z * 0.6, rock: row ? 0.16 : -0.138, vs: row ? [0.676, 0.676] : [0.328, 0.328] };
      const p = last[h], wx = clamp5(shape2.wrist, 0.44, 15.56);
      a.stop = Math.min(k + 2, arm2.n - 1);
      a.wx = wx;
      a.rock = shape2.rock;
      const rooted = p && p.kind === kind && a.k - p.k <= Math.min(lead + 4, 31) && !r.rails.length && p.r.index >= r.index - 3 && a.rank > p.rank && freeGap19(arm2, p.stop + 1, k, /* @__PURE__ */ new Set([...p.r.g, ...r.g]));
      for (const item of r.g) label(item, h, mode, shape2.ds, row);
      if (rooted) {
        for (let b = p.stop + 1; b < k; b++) {
          const u = (b - p.stop) / (k - p.stop);
          clear(arm2, b);
          arm2.x[b] = mix3(p.wx, wx, smooth2(u));
          arm2.rock[b] = mix3(p.rock, shape2.rock, smooth2(u));
          arm2.z[b] = (0.24 + 0.245 * +(kind === "jack" || kind === "cluster")) * Math.sin(Math.PI * u);
        }
      } else {
        const n = Math.min(k, lead, 22);
        let start = k - n;
        for (let b = k - 1; b >= k - n; b--) if (arm2.ground[b]) {
          start = b + 1;
          break;
        }
        for (let b = k - 1; b >= start; b--) {
          if (arm2.ground[b]) break;
          const u = smooth2(1 - (k - b) / (k - start + 1));
          arm2.x[b] = mix3(arm2.x[b], wx, u);
          arm2.rock ??= new Float32Array(arm2.n);
          arm2.rock[b] = mix3(arm2.rock[b], shape2.rock, u);
        }
      }
      for (let b = k; b <= a.stop; b++) motor(arm2, b, j, mode, x2, row, shape2);
      last[h] = a;
    }
  }
  function rushing(rows, stats) {
    const moves = [];
    let prev;
    for (let i = 0; i < rows.length; i++) {
      const a = rows[i], candidate = (r) => r && !r.rails.length && r.g.length === 1 && !r.g[0].duet && r.g[0].flow !== "circle" && (tap(r.g[0]) || r.g[0].n.kind === "flick");
      if (!candidate(a) || a.read < 90 || !candidate(rows[i + 1]) || a.after > 67.1) continue;
      const j = a.g[0], dir3 = Math.sign(rows[i + 1].g[0].x - j.x);
      if (!dir3 || Math.abs(rows[i + 1].g[0].x - j.x) > 4.2) continue;
      const chain = [j];
      for (let z = i + 1; z < rows.length; z++) {
        const r = rows[z];
        if (!candidate(r) || r.before < 7 || r.before > 67.2 || r.before > a.after * 1.57) break;
        const v2 = r.g[0], p = chain.at(-1), dx = (v2.x - p.x) * dir3;
        if (dx < 0.7 || dx > 4.72 || Math.max(v2.n.l - p.n.r, p.n.l - v2.n.r) > 2.02) break;
        if (v2.n.isEx && width2(v2) > width2(p) + 3) break;
        if (r.t > j.t + a.read) break;
        chain.push(v2);
      }
      if (chain.length < 3 || chain[2].t - j.t > a.read) continue;
      if (chain.some((v2) => v2.duet || v2.redPartner || v2.flow === "red" || v2.flow === "redBeat")) continue;
      if (chain.length <= 4 && chain.every((v2) => tap(v2) && !v2.n.isEx) && a.after >= 33) continue;
      if (a.air && a.g[0].n.kind !== "tap" || a.rails.length) continue;
      const end = chain.at(-1), reach4 = (end.x - j.x) * dir3;
      const flick4 = chain.some((u) => u.n.kind === "flick");
      if (!flick4 && chain.length >= 3 && chain.length <= 4 && j.stroke?.mode === "red" && width2(j) < 2.5) continue;
      if (reach4 < 5.6 || !flick4 && reach4 < 7.7 && chain.length < 5 || chain.some((j2) => j2.stroke?.mode === "rub" || j2.duet)) continue;
      const priorGap = prev ? (prev.end.t - prev.j.t) / Math.max(1, prev.chain.length - 1) : 0;
      const restart = chain.length >= 6 && j.n.isEx && end.n.isEx && a.after < 24 && reach4 >= 7 && (priorGap > a.after * 1.55 || prev?.dir !== dir3);
      const past = !restart && prev && prev.end.t + 219 >= j.t ? prev : null;
      let h = j.x < 8 ? "L" : "R";
      if (past && Math.abs(past.end.x - j.x) > 6.2 && j.t - past.end.t < 205) h = other(past.h);
      else if (past && Math.abs(past.end.x - j.x) < 3.3 && past.release) h = past.h;
      else if (!restart && (j.stroke?.mode === "red" || j.flow === "outward")) h = j.h;
      const next = rows[i + chain.length];
      if (next && next.t <= j.t + a.read && next.t - end.t < 61 && next.g.length === 1 && Math.abs(next.g[0].x - end.x) <= 4.5 && (next.g[0].x - end.x) * dir3 < 0 && next.g[0].stroke?.id && next.g[0].stroke?.id === end.stroke?.id) continue;
      const reset = next && next.t <= j.t + a.read && simple(next) && !next.air && next.t - end.t >= 43 && next.t - end.t < 111 && Math.abs(beat(next) - end.x) > 6;
      const unit3 = j.n.id + 1;
      for (const [p, u] of chain.entries()) {
        lockShot(u, h, "rush", p, +(h === "L"), unit3);
        u.entry.role = u.role = u.n.kind === "flick" ? "FLICK" : "TAP_SLIDE";
        u.beat = false;
      }
      const v = { h, j, end, chain, dir: dir3, unit: unit3, flick: flick4 };
      if (reset) {
        v.release = next;
        const after = rows[next.index + 1], n = after?.g[0], gap2 = after?.t - next.t;
        if (chain.length >= 5 && next.g.length === 2 && next.g.every((w3) => w3.n.isEx) && next.t - j.t <= j.read && after && after.t <= j.t + j.read && after.g.length === 1 && !after.rails.length && !after.air && gap2 >= 52 && gap2 <= 100 && tap(n) && !n.n.isEx && !n.duet && width2(n) >= 2.8 && Math.abs(n.x - end.x) < 5.2 && Math.abs(n.x - beat(next)) > 6.9) {
          lockShot(n, h, "receive", 1, +(h === "L"), n.n.id + 1);
          v.second = after;
        }
        const f = other(h);
        for (const u of next.g) lockShot(u, f, "receive", 0, +(f === "L"), next.g[0].n.id + 1);
      }
      stats.rush = (stats.rush ?? 0) + 1;
      moves.push(v);
      prev = v;
      i += chain.length - 1;
    }
    return moves;
  }
  function driveRush(s, tr, lead) {
    const { h, j, end, chain, dir: dir3, unit: unit3, flick: flick4 } = s, arm2 = tr[h], z = arm2.s, start = frame(j.t), stop = frame(end.t);
    const deck2 = +(h === "L"), mode = flick4 ? "flick" : "red", y = deck2 ? 0.647 : 0.347;
    const sens = clamp5((end.x - j.x) * dir3 / (stop - start), 0.08, 0.583);
    const reach4 = (end.x - j.x) * dir3;
    const d1 = Math.min(1.08, width2(j) * 0.32, Math.max(0, (reach4 - sens * (stop - start)) * 0.34));
    const first = j.x + dir3 * d1, ds = [2, 3];
    let firstMove = start;
    while (firstMove > 0 && start - firstMove < Math.min(lead, 22) && !arm2.ground[firstMove - 1]) firstMove--;
    const approach2 = firstMove < start ? arm2.x[firstMove] : first;
    for (let k = firstMove; k < start; k++) {
      arm2.x[k] = mix3(approach2, first - dir3 * 0.45, smooth2((k - firstMove) / (start - firstMove)));
      arm2.rock ??= new Float32Array(arm2.n);
      arm2.rock[k] = mix3(arm2.rock[k], deck2 ? 0.137 : -0.12, smooth2((k - firstMove) / (start - firstMove)));
    }
    let idx = 0;
    for (const q of chain) label(q, h, q.n.kind === "flick" ? "flick" : "red", ds, deck2, unit3);
    const tail = Math.min(6, Math.max(2, Math.ceil((reach4 - d1 - sens * (stop - start) + 0.4) / sens)));
    for (let k = start; k <= Math.min(stop + tail, arm2.n - 1); k++) {
      while (idx + 1 < chain.length && k >= frame(chain[idx + 1].t)) idx++;
      const q = chain[idx];
      if (k > stop && arm2.pads.some((a) => a[k] && a[k].j.t > end.t + 0.1)) break;
      const x2 = clamp5(first + dir3 * Math.min(reach4 - d1 + Math.min(width2(end) * 0.36, 0.95), sens * (k - start)), 0.43, 15.57);
      motor(
        arm2,
        k,
        q,
        q.n.kind === "flick" ? "flick" : "red",
        x2,
        deck2,
        { ds, xs: [x2 - z * 0.229, x2 + z * 0.229], wrist: x2, vs: [y, y], rock: deck2 ? 0.137 : -0.12 }
      );
    }
    if (s.release) {
      const r = s.release, b = other(h);
      drawBeats([{ r, h: b, kind: "receive", rank: 0, row: +(b === "L"), x: beat(r), palm: r.g.length > 1, k: frame(r.t) }], tr, lead);
      if (s.second) {
        const rr = s.second, p = rr.g[0], x2 = p.x + Math.sign(beat(r) - p.x) * Math.min(1, width2(p) * 0.24);
        drawBeats([{ r: rr, h, kind: "receive", rank: 1, row: +(h === "L"), x: x2, palm: false, k: frame(rr.t) }], tr, lead);
      }
    }
  }
  var root2 = [-1.52, -1.02, -0.34, 0.34, 1.02];
  var reach = [1.22, 0.88, 0.88, 0.88, 0.88];
  function coupleFlicks(tracks, jobs, lead, stats) {
    const seen = /* @__PURE__ */ new Set();
    for (const h of hands) {
      const tr = tracks[h], z = tr.s, arr = tr.pads;
      tr.rock ??= new Float32Array(tr.n);
      for (let k = 0; k < tr.n; k++) {
        let tag = false;
        for (let p = 0; p < 5 && !tag; p++) tag = arr[p][k]?.j.n.kind === "flick";
        if (!tag) continue;
        let chosen = [], other6 = [], ids = [], x2 = 0;
        for (let p = 0; p < 5; p++) {
          const a2 = arr[p][k];
          if (!a2) continue;
          if (a2.j.n.kind !== "flick") {
            other6.push(p);
            continue;
          }
          if (!ids.includes(a2.j)) ids.push(a2.j);
          x2 += a2.x;
          chosen.push(p);
        }
        if (ids.every((j) => ["return", "rush", "fullBlade"].includes(j.duet?.kind))) continue;
        const base = ids[0], a = arr[chosen[0]][k], f = tr.forms[k];
        const current = tr.x[k], wide = ids.length > 1 && Math.max(...ids.map((j) => j.x)) - Math.min(...ids.map((j) => j.x)) > 1.42;
        x2 = clamp5(x2 / chosen.length, 0.46, 15.54);
        const key = base.stroke ?? base, prior = key.f18;
        let ds, tipXs, wx;
        let unit3 = prior?.unit ?? a.unit ?? base.n.id + 1;
        const deck2 = prior?.deck ?? +(a.v > 0.5), row = deck2 ? 0.632 : 0.38;
        const split = prior ? prior.ds.length === 4 : wide;
        if (split && ![1, 2, 3, 4].some((i) => other6.includes(i))) {
          const cells = ids.slice().sort((a2, b) => a2.x - b.x);
          const l2 = Math.min(...chosen.map((d) => arr[d][k].x)), r2 = Math.max(...chosen.map((d) => arr[d][k].x));
          const span = clamp5((r2 - l2) * 0.5, 1.02, 1.74);
          ds = [1, 2, 3, 4];
          tipXs = ds.map((d, i) => x2 + z * span * (i * 2 / 3 - 1));
          wx = x2;
        } else {
          let low = Infinity;
          for (const p of [1, 2, 3]) {
            const tail = p + 1;
            const rest = (root2[p] + root2[tail]) * 0.5;
            const wx0 = clamp5(x2 - z * rest, 0.42, 15.58);
            if (split || other6.includes(p) || other6.includes(tail) || prior && (prior.ds[0] !== p || prior.ds.length !== 2)) continue;
            let conflicts = 0;
            if (!prior) {
              for (let u = k + 1; u <= Math.min(base.stop, k + lead, k + 9); u++)
                for (const d of [p, tail]) if (arr[d][u] && arr[d][u].j.n.kind !== "flick") conflicts++;
            }
            let loss = conflicts * 15 + Math.abs(current - wx0) + (p === 3 ? 0.18 : 0) - (chosen.includes(p) ? 1 : 0) - (chosen.includes(tail) ? 1 : 0);
            if (loss < low) {
              low = loss;
              ds = [p, tail];
              wx = wx0;
            }
          }
          if (!ds) {
            for (const i of chosen) arr[i][k] = void 0;
            tr.forms[k] = void 0;
            tr.ground[k] = Number(other6.length > 0);
            stats.busyFlickFrames = (stats.busyFlickFrames ?? 0) + 1;
            continue;
          }
          tipXs = [x2 - z * 0.245, x2 + z * 0.245];
        }
        let l = 0.42, r = 15.58;
        for (const i of other6) {
          const u = arr[i][k].x - z * root2[i];
          l = Math.max(l, u - reach[i]);
          r = Math.min(r, u + reach[i]);
        }
        if (l <= r) wx = clamp5(wx, l, r);
        if (other6.length && l > r) wx = mix3(current, wx, 0.39);
        if (!prior) {
          const n = Math.min(k, lead, 8);
          for (let q = k - 1; q >= k - n; q--) {
            if (tr.ground[q]) break;
            tr.x[q] = mix3(tr.x[q], wx, smooth2(1 - (k - q) / (n + 1)));
          }
        }
        for (const p of chosen) arr[p][k] = void 0;
        for (const [idx, i] of ds.entries()) {
          const m = tipXs[idx], j = ids.reduce((a2, b) => Math.abs(a2.x - m) <= Math.abs(b.x - m) ? a2 : b);
          arr[i][k] = { j, x: m, v: i === 4 && !deck2 ? 0.455 : row, row: deck2, control: split ? "palm" : "flick", unit: unit3 };
        }
        if (!other6.length) tr.rock[k] = deck2 ? 0.093 : -0.04;
        tr.x[k] = wx;
        tr.ground[k] = 1;
        tr.forms[k] = { mode: split ? "palm" : "flick", unit: unit3, ds, dots: tipXs, rigid: true, deck: row };
        for (const j of ids) {
          if (!seen.has(j)) {
            label(j, h, split ? "palm" : "flick", ds, deck2, unit3);
            seen.add(j);
          }
          j.precision = false;
        }
        key.f18 = { ds, unit: unit3, deck: deck2 };
        stats.flickFrames = (stats.flickFrames ?? 0) + 1;
      }
    }
    stats.flicks = seen.size;
  }
  function broadSheets(rows, airs, stats) {
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const a = rows[i], start = a.g.filter((j) => j.n.kind === "slide" && width2(j) >= 6);
      if (start.length !== 2 || a.rails.length || a.read < 170 || a.g.some((j) => j.duet || j.n.kind !== "slide" && !j.n.isEx)) continue;
      const [l, r] = start, end = Math.min(l.n.endMs, r.n.endMs);
      if (end - a.t < 180) continue;
      const bands = [], sides3 = [];
      for (let m = i + 1; m < rows.length; m++) {
        const u = rows[m];
        if (u.t > end + 0.01) break;
        if (u.g.some((j2) => j2.duet || width2(j2) < 10 || !(j2.n.kind === "flick" || tap(j2) && j2.n.isEx))) break;
        if (u.g.length !== 1) break;
        const j = u.g[0];
        bands.push(j);
        if (j.n.kind === "flick") sides3.push(j);
      }
      if (sides3.length < 3 || sides3[2].t - sides3[0].t > 261) continue;
      const startAt = Math.max(a.t, sides3[2].t - Math.min(540, a.read) + 8);
      const close = bands.at(-1).t;
      if (end - close > 180 && end <= a.t + a.read || width2(sides3[0]) < 12) continue;
      const finish = Math.min(end, close + 60);
      const at2 = airs.filter((q) => Math.abs(q.t - end) < 1 && q.n.airDir?.startsWith("up"));
      const lead = spanAt(l.n, startAt + Math.min(181, a.read), startAt + a.read);
      const leadR = spanAt(r.n, startAt + Math.min(181, a.read), startAt + a.read);
      const support2 = lead[0] + lead[1] <= leadR[0] + leadR[1] ? [l, r] : [r, l];
      const pair2 = support2.map((q) => 1 + q.n.id);
      for (const [z, j] of bands.entries()) {
        const h = z % 2 ? "L" : "R", id = +(h === "R");
        assigned(j, h, "sheets", z, id, pair2[id]);
        j.precision = false;
      }
      if (startAt === a.t) for (const [idx, u] of support2.entries()) assigned(u, hands[idx], "sheetsBase", 0, idx, pair2[idx]);
      for (const q of at2) q.h = q.entry.hand = q.fixed = q.x < 8 ? "L" : "R";
      out.push({ a, startAt, finish, bands, support: support2, pair: pair2, at: at2 });
      stats.sheetFlicks = (stats.sheetFlicks ?? 0) + sides3.length;
    }
    return out;
  }
  function driveSheets(v, tr, lead) {
    const { a, startAt, finish, bands, support: support2, pair: pair2, at: at2 } = v;
    const start = frame(startAt), end = frame(finish), ds = [1, 2];
    const ctrl = "rub";
    for (const j of bands) label(j, j.h, ctrl, ds, +(j.h === "R"));
    for (const [i, j] of support2.entries()) if (startAt === a.t) label(j, hands[i], ctrl, ds, i, pair2[i]);
    for (const h of hands) {
      const arm2 = tr[h], s = arm2.s, d = +(h === "R"), base = support2[d], unit3 = pair2[d];
      let ptr = -1;
      for (let k = start; k <= end; k++) {
        const t = time(k), cut = t + a.read;
        const bands0 = spanAt(support2[0].n, t, cut), bands1 = spanAt(support2[1].n, t, cut);
        const low = bands0[0] + bands0[1] <= bands1[0] + bands1[1];
        const [left2, right2] = low !== !!d ? bands0 : bands1;
        const width6 = right2 - left2;
        const spread = clamp5((width6 - 0.95) / 2, 0.22, 1.14);
        const cx = clamp5(8 + s * 5.32, left2 + spread + 0.37, right2 - spread - 0.37);
        const age = k - start;
        const x2 = clamp5(cx + spread * Math.sin(age * Math.PI / 8.6 + d * Math.PI * 0.5), left2 + 0.3, right2 - 0.3);
        while (ptr + 1 < bands.length && frame(bands[ptr + 1].t) <= k) ptr++;
        const now = ptr >= 0 && bands[ptr].h === h ? bands[ptr] : base;
        motor(arm2, k, now, ctrl, x2, d, { ds, xs: [x2 - s * 0.248, x2 + s * 0.248], wrist: x2 + s * 0.57, rock: d ? 0.082 : -0.036, vs: d ? [0.637, 0.637] : [0.38, 0.38] });
        for (const i of ds) arm2.pads[i][k].unit = unit3;
        if (k === start) for (let p = 1; p < Math.min(lead, 14) && p <= k; p++) {
          if (arm2.ground[k - p]) break;
          arm2.x[k - p] = mix3(arm2.x[k - p], arm2.x[k], smooth2(1 - p / 14));
        }
      }
      if (at2.length && end + 21 < arm2.n) for (let b = 1; b <= 21; b++) {
        const k = end + b;
        if (arm2.ground[k] && arm2.pads.some((p) => p[k] && p[k].j.t > finish + 0.1)) break;
        clear(arm2, k);
        arm2.dir[k] = s < 0 ? "upleft" : "upright";
        arm2.x[k] = clamp5(arm2.x[end] + s * 1.8 * smooth2(b / 16), 0.62, 15.38);
        arm2.z[k] = Math.max(arm2.z[k], 4.55 * Math.sin(Math.PI * b / 22));
      }
    }
  }
  function prepareRush(s, tr, lead, all, stats) {
    const { j, h } = s, arm2 = tr[h], base = tr[other(h)], k = frame(j.t);
    if (k < 30 || lead < 22 || j.read < 165 || !s.flick || width2(j) > 5) return;
    const bars = all.filter((v) => v.n.kind === "slide" && v.t < j.t - 160 && Math.abs(v.n.endMs - j.t) < 2);
    if (!bars.length || bars.length > 2) return;
    if (!bars.some((b) => Math.abs(b.n.ms - j.t) > 500)) return;
    const x2 = j.x;
    if (bars.some((b) => {
      const [l, r] = spanAt(b.n, j.t, j.t + 1);
      return Math.abs((l + r) * 0.5 - x2) < 5;
    })) return;
    if (all.some((q) => q !== j && (q.t < j.t && q.t > j.t - 163 || q.t < j.t && life(q) && !bars.includes(q) && q.n.endMs > j.t - 141))) return;
    stats.sweepPreparation = (stats.sweepPreparation ?? 0) + 1;
    const start = k - 18, from = arm2.x[start], target = clamp5(j.x - 0.14 * s.dir, 0.6, 15.4);
    for (let b = start; b < k; b++) {
      const u = b - start, t = time(b);
      const spans = bars.map((o) => ({ j: o, p: spanAt(o.n, t, t + j.read) })).sort((a, b2) => a.p[0] - b2.p[0]);
      const lo2 = spans[0], hi2 = spans.at(-1), join = (lo2.p[1] + hi2.p[0]) * 0.5;
      let left2 = clamp5(join - 0.44, lo2.p[0] + 0.32, lo2.p[1] - 0.32), right2 = clamp5(join + 0.44, hi2.p[0] + 0.32, hi2.p[1] - 0.32);
      if (left2 > right2) [left2, right2] = [right2, left2];
      const cx = (left2 + right2) * 0.5;
      const shape2 = { ds: [1, 2], xs: base.s > 0 ? [left2, right2] : [right2, left2], jobs: base.s > 0 ? [lo2.j, hi2.j] : [hi2.j, lo2.j], wrist: cx + base.s * 0.65, vs: [0.42, 0.42] };
      motor(base, b, lo2.j, "glide", cx, 0, shape2);
      clear(arm2, b);
      arm2.x[b] = mix3(from, target, smooth2(u / 15));
      arm2.z[b] = Math.max(0, 4.05 * Math.sin(Math.PI * u / 18));
      arm2.dir[b] = arm2.s < 0 ? "upleft" : "upright";
    }
  }
  function twinFlicks(a, rows, stats) {
    const byId = new Map(a.jobs.map((j) => [j.n.id, j])), hits = [];
    for (const run of splitFlicks(a.rows.flatMap((r) => r.g.concat(r.a)))) {
      const list = run.map((n) => byId.get(n.id));
      if (list[0].read < run[3].ms - run[0].ms || list.some((j) => !j || j.duet)) continue;
      const group = {};
      for (const h of hands) {
        const z = list.filter((j) => sideOf(j.n) === h), unit3 = z[0].n.id + 1;
        for (const [idx, j] of z.entries()) {
          lockShot(j, h, "twin", idx, +(h === "R"), unit3);
          j.role = j.entry.role = "FLICK";
          j.precision = false;
        }
        group[h] = z;
      }
      hits.push(group);
      stats.twinFlicks = (stats.twinFlicks ?? 0) + list.length;
    }
    return hits;
  }
  function driveTwin(pair2, tr, lead) {
    for (const h of hands) {
      const jobs = pair2[h], a = tr[h], j = jobs[0], unit3 = j.duet.unit;
      const start = frame(j.t), end = frame(jobs.at(-1).t), ds = [1, 2], row = +(h === "R"), s = a.s;
      const half3 = clamp5((jobs[1].t - j.t) * 0.12, 9.6, 15.2);
      let pos = 0;
      for (const q of jobs) label(q, h, "rub", ds, row, unit3);
      for (let k = start; k <= Math.min(a.n - 1, end + 4); k++) {
        if (k > end && a.pads.some((p) => p[k]?.j.t > jobs.at(-1).t + 0.1)) break;
        while (pos + 1 < jobs.length && frame(jobs[pos + 1].t) <= k) pos++;
        const q = jobs[pos], nx = jobs[pos + 1];
        const mid12 = nx ? mix3(q.x, nx.x, smooth2((k - frame(q.t)) / (frame(nx.t) - frame(q.t)))) : q.x;
        const radius = Math.min(1.32, (width2(q) - 1.07) * 0.4);
        const x2 = clamp5(mid12 + s * radius * Math.sin((k - start) * Math.PI / half3 - 0.72), q.n.l + 0.36, q.n.r + 0.64);
        motor(a, k, q, "rub", x2, row, { ds, xs: [x2 - s * 0.248, x2 + s * 0.248], wrist: x2 + s * 0.57, rock: row ? 0.073 : -0.052, vs: row ? [0.637, 0.637] : [0.37, 0.37] });
        if (k === start) {
          const n = Math.min(k, lead, 14), target = a.x[k] - s * 0.38;
          for (let u = 1; u <= n && !a.ground[k - u]; u++) a.x[k - u] = mix3(a.x[k - u], target, smooth2(1 - u / (n + 1)));
        }
      }
    }
  }
  function bothAvailable(g, stats) {
    const out = [];
    for (let i = 0; i < g.length; i++) {
      const a = g[i];
      if (!fresh(a) || a.air || a.g.length < 2 || a.g.length > 4 || a.read < 145) continue;
      const x2 = a.g[0].n.l, y = a.g.at(-1).n.r + 1;
      if (y - x2 < 8.5 || a.g.some((q) => width2(q) < 1.95)) continue;
      if (a.g.length === 2 && a.g[1].n.l - a.g[0].n.r - 1 < 2.5) continue;
      const v = (r) => r && r.g.length >= 2 && r.g.length <= 4 && r.g.every((j) => tap(j)) && !r.air && !r.rails.length;
      if (!(a.before <= 183 && v(g[i - 1]) || a.after <= Math.min(183, a.read) && v(g[i + 1]))) continue;
      let cost = 1e3, L, R;
      for (let m = 1; m < a.g.length; m++) {
        const b = a.g.slice(0, m), c = a.g.slice(m);
        if ([b, c].some((p) => p.length > 3 || p.at(-1).n.l - p[0].n.r - 1 > 2.8)) continue;
        const u = beat({ g: b }), w3 = beat({ g: c });
        if (w3 - u < 2.7) continue;
        const s = Math.abs((u + w3) * 0.5 - 8) + 0.12 * (Math.abs(u - 4) + Math.abs(w3 - 12)) + 0.048 * (c.length - b.length) ** 2;
        if (s < cost) {
          cost = s;
          L = b;
          R = c;
        }
      }
      if (!L) continue;
      for (const [id, p] of [L, R].entries()) {
        const h = hands[id], unit3 = p[0].n.id + 1, r = { ...a, g: p };
        for (const j of p) lockShot(j, h, "balanced", i, id, unit3);
        out.push({ r, h, kind: "balanced", rank: i, x: beat(r), palm: p.length > 1, row: id, k: frame(r.t) });
      }
      stats.balanced = (stats.balanced ?? 0) + 1;
    }
    return out;
  }
  function prescore(rows, stats, book) {
    const plan = [];
    const selected = pressureSections(rows);
    const used = /* @__PURE__ */ new Set();
    for (const f of selected) for (let i = f.start; i <= f.end; i++) used.add(i);
    for (let i = 0; i + 4 < rows.length; i++) {
      const r = rows[i], gap2 = r.after;
      if (r.g.length !== 2 || !r.g.every((q) => q.n.isEx) || gap2 < 52 || gap2 > 91 || gap2 * 4 > r.read) continue;
      const ok = (v, index) => {
        if (!v || v.air || used.has(v.index) || v.rails.length || v.g.length !== 2 || index && Math.abs(v.before - gap2) > 1.8) return false;
        const x2 = index % 2 ? 6 : 2;
        return v.g.every((q, z) => !q.duet && tap(q) && !!q.n.isEx === (index % 2 === 0) && Math.abs(width2(q) - 4) < 0.51 && Math.abs(q.x - (z ? 16 - x2 : x2)) < 0.65);
      };
      if (!rows.slice(i, i + 5).every(ok)) continue;
      let end = i + 4;
      while (ok(rows[end + 1], end + 1 - i)) end++;
      selected.push({ start: i, end, kind: "counter", dt: gap2, wings: true });
      for (let j = i; j <= end; j++) used.add(j);
      i = end;
    }
    selected.sort((a, b) => a.start - b.start);
    for (const f of selected) {
      const seq = rows.slice(f.start, f.end + 1);
      const L = f.kind === "four" ? f.g.slice(0, 2) : seq.map((x2) => x2.g[0]);
      const R = f.kind === "four" ? f.g.slice(2) : seq.map((x2) => x2.g[1]);
      const pair2 = { kind: f.kind, a: f.start, b: f.end, d: f.dir, dt: f.dt, mixed: !!f.mixed };
      let ok = true;
      for (const [slot, js] of [L, R].entries()) {
        const h = hands[slot], z = sign(h), pts = [];
        for (let i = 0; i < js.length; i++) {
          const j = js[i], alt = i ? js[i - 1] : js[1], lo2 = j.x < alt.x ? j : alt, hi2 = j.x < alt.x ? alt : j;
          const l = Math.min(lo2.n.r + 1, hi2.n.l), r = Math.max(lo2.n.r + 1, hi2.n.l);
          const seam = (l + r) / 2;
          const out = (j.x - alt.x) * z > 0, digit2 = out ? 3 : 1;
          const aim = clamp5(j === lo2 ? Math.min(l - 0.47, seam - 0.98) : Math.max(r + 0.47, seam + 0.98), j.n.l + 0.32, j.n.r + 0.68);
          const base = seam + 0.34 * z, rad = digit2 === 1 ? -1.02 : 0.34;
          const wx = clamp5(base, aim - z * rad - 0.815, aim - z * rad + 0.815);
          if (wx < 0.2 || wx > 15.8 || i && digit2 === pts.at(-1).digit) {
            ok = false;
            break;
          }
          pts.push({ j, k: frame(j.t), aim, wx, digit: digit2 });
        }
        pair2[h] = pts.sort((a, b) => a.k - b.k);
      }
      const second = plan.at(-1)?.mixed && plan.at(-1).b + 1 === f.start && f.kind === "four";
      if (book && !f.wings) {
        const ids = seq.flatMap((r) => r.g.map((j) => j.n.id));
        if (second && book.at(-1)?.kind === 7) {
          book.at(-1).ids.push(...ids);
          book.at(-1).planned &&= ok;
        } else book.push({ kind: f.mixed ? 7 : f.kind === "four" ? 1 : 2, planned: ok, ids });
      }
      if (!ok) continue;
      for (const h of hands) {
        for (const [idx, p] of pair2[h].entries()) {
          const j = p.j;
          lockShot(j, h, f.kind, idx, 0, j.n.id + 1);
          if (f.mixed || second) j.pressIntro = true;
          j.beat = null;
          j.redPartner = null;
          j.flow = "keyPress";
          j.fixed = h;
          j.role = j.entry.role = "TAP";
          j.digit = p.digit;
          j.gateEnd = false;
          j.swoop = null;
        }
      }
      plan.push(pair2);
      stats[f.kind] = (stats[f.kind] || 0) + 1;
    }
    return plan;
  }
  function connectPress20(list, tr, stats) {
    const out = [];
    for (const v of list) {
      const u = out.at(-1);
      if (u?.kind !== "four" || v.kind !== "four" || u.b + 1 !== v.a || u.d !== v.d || u.L.length !== 2 || Math.abs(v.dt - u.dt) > Math.max(3, 0.09 * u.dt)) {
        out.push(v);
        continue;
      }
      const z = { kind: "four", L: [...u.L, ...v.L], R: [...u.R, ...v.R], a: u.a, b: v.b, d: u.d, dt: u.dt };
      const total = z.L.concat(z.R).sort((a, b) => a.k - b.k);
      const head3 = total[0].j, tail = total.at(-1).j;
      if (tail.t > head3.t + head3.read || Math.abs(total[4].j.t - total[3].j.t - u.dt) > Math.max(3, u.dt * 0.13)) {
        out.push(v);
        continue;
      }
      const owned = new Set(total.map((p) => p.j));
      let ok = true;
      const wrists = {};
      for (const h of hands) {
        const arm2 = tr[h], s = sign(h), seq = z[h];
        let lo2 = 0.44, hi2 = 15.56;
        for (const { aim, digit: digit2 } of seq) {
          const center2 = aim - s * (digit2 === 1 ? -1.02 : 0.34);
          lo2 = Math.max(lo2, center2 - 0.815);
          hi2 = Math.min(hi2, center2 + 0.815);
        }
        if (lo2 > hi2) {
          ok = false;
          break;
        }
        wrists[h] = (lo2 + hi2) / 2;
        for (let k = seq[0].k; k <= seq.at(-1).k; k++) if (arm2.reserved?.[k] || arm2.holdArm?.[k] || arm2.pads.some((p) => p[k] && !owned.has(p[k].j)) || arm2.slots[k].some((p) => !owned.has(p.j))) {
          ok = false;
          break;
        }
      }
      if (!ok) {
        out.push(v);
        continue;
      }
      for (const h of hands) for (const p of z[h]) p.wx = wrists[h];
      out[out.length - 1] = z;
      stats.joinedPress = (stats.joinedPress || 0) + 1;
    }
    return out;
  }
  function fingerPulse(pair2, tr, lead) {
    for (const h of hands) {
      const hand = tr[h], steps = pair2[h], first = steps[0], last = steps.at(-1);
      hand.rock ??= new Float32Array(hand.n);
      const labelMode = pair2.kind === "counter" ? "counter" : "press";
      const allowed = (k) => hand.pads.every((p) => !p[k] || p[k].j.duet?.kind === pair2.kind);
      let b = first.k;
      while (b > 0 && first.k - b < Math.min(lead, 19) && !hand.ground[b - 1] && !hand.reserved?.[b - 1] && allowed(b - 1)) b--;
      const start = hand.x[b], startY = hand.rock[b];
      const depth = -0.041;
      for (let i = b; i < first.k; i++) {
        const u = smooth2((i - b + 1) / Math.max(1, first.k - b));
        hand.x[i] = mix3(start, first.wx, u);
        hand.rock[i] = mix3(startY, depth, u);
        if (i >= first.k - 3) hand.z[i] = Math.min(hand.z[i], (first.k - i) * 0.18);
      }
      for (const [i, p] of steps.entries()) {
        const { j, wx, k, aim, digit: digit2 } = p, previous = steps[i - 1];
        if (previous) {
          for (let d = previous.end + 1; d < k; d++) {
            const u = (d - previous.end) / (k - previous.end);
            clear(hand, d);
            hand.x[d] = mix3(previous.wx, wx, smooth2(u));
            hand.rock[d] = depth;
            hand.z[d] = 0.047 * Math.sin(Math.PI * u);
            hand.forms[d] = void 0;
          }
        }
        const ds = [digit2];
        label(j, h, labelMode, ds, 0, j.n.id + 1);
        const e = j.entry;
        e.isMultiFinger = false;
        e.coordinated = false;
        e.actionType = 0;
        e.assistFinger = null;
        e.badgeText = e.shortBadge = h + (digit2 + 1);
        p.end = Math.min(k + 2, (steps[i + 1]?.k ?? hand.n) - 2);
        for (let d = k; d <= p.end; d++) {
          motor(hand, d, j, labelMode, aim, 0, { ds, xs: [aim], vs: [digit2 === 1 ? 0.362 : 0.396], wrist: wx, rock: depth });
        }
      }
      for (let k = last.end + 1; k <= Math.min(last.end + 3, hand.n - 1) && !hand.ground[k]; k++) {
        const u = (k - last.end) / 4;
        hand.x[k] = mix3(last.wx, hand.x[k], smooth2(u));
        hand.rock[k] = mix3(depth, hand.rock[k], u);
      }
    }
  }
  var lay19 = (a, j, h, kind, u, idx = 0) => {
    lockShot(j, h, kind, idx, +(h === "L"), u ?? j.n.id + 1);
    j.beat = false;
    j.redPartner = null;
    j.gateEnd = false;
    j.duet.kind = kind;
    j.role = j.entry.role = life(j) ? j.n.kind.toUpperCase() : j.n.kind === "flick" ? "FLICK" : "TAP";
    for (const e of a.airs) if (e.n.parentId === j.n.id) {
      e.h = e.fixed = e.entry.hand = h;
      e.preferred = h;
    }
  };
  function skyLock19(j, h) {
    j.h = j.fixed = j.entry.hand = h;
    j.preferred = h;
  }
  function bridge19(a, rows, stats) {
    const groups2 = [];
    for (const v of crossFeeds(rows, a.airs)) {
      const { r, b, seq, rail: bar2, owner: h, partner: y, s, hint, clap } = v;
      const support2 = [], back = [], tail = [], stop = bar2.n.endMs, sight = bar2.read;
      for (let i = b + 1; i < rows.length; i++) {
        const p = rows[i];
        if (p.t > Math.min(stop + 180, Math.max(bar2.t + sight, stop + Math.min(sight, 165))) || p.g.length !== 1) break;
        if (p.t < stop - 0.1 && p.t > r.t + r.read) break;
        const j = p.g[0];
        if (!tap(j) || j.duet) break;
        if (p.t < stop - 4) {
          if ((j.x - 8) * s >= 0.1 || p.rails.some((x2) => x2 !== bar2)) break;
          support2.push(j);
        } else if (!back.length ? Math.abs(p.t - stop) <= 18 : p.t - back.at(-1).t < 75 && (back.at(-1).x - j.x) * s > 0.45) {
          if (!j.n.isEx) break;
          back.push(j);
        } else break;
      }
      if (!support2.length || support2.length > 2) continue;
      if (bar2.t + bar2.read >= stop && back.length < 3) back.length = 0;
      const u = seq[0].n.id + 1;
      for (const [d, j] of seq.entries()) lay19(a, j, h, "feed", u, d);
      lay19(a, clap, y, "loft");
      skyLock19(hint, y);
      lay19(a, bar2, h, "land", u);
      for (const [d, j] of support2.entries()) lay19(a, j, y, "reach", null, d);
      for (const [d, j] of back.entries()) lay19(a, j, h, "unwind", u, d);
      groups2.push({ ...v, support: support2, back, tail });
    }
    stats.crossFeeds = groups2.length;
    return groups2;
  }
  function aim19(hand, k, j, type, x2, low = false, shift = 0, width6 = 0.265) {
    const d = hand.s, y = low ? 0.67 : 0.344, ds = [2, 3];
    x2 = clamp5(x2, 0.34, 15.66);
    motor(hand, k, j, type, x2, +low, { ds, xs: [x2 - d * width6, x2 + d * width6], wrist: clamp5(x2 + shift, 0.28, 15.72), vs: [y, y], rock: low ? 0.132 : -0.081 });
  }
  function approach19(arm2, k, wx, lead, depth = 0) {
    let b = k;
    while (b > 0 && k - b < Math.min(lead, 21) && !arm2.ground[b - 1]) b--;
    if (b === k) return;
    const origin2 = arm2.x[b];
    arm2.rock ??= new Float64Array(arm2.n);
    const v = arm2.rock[b];
    for (let j = b; j < k; j++) {
      const u = smooth2((j - b + 1) / (k - b + 1));
      arm2.x[j] = mix3(origin2, wx, u);
      arm2.rock[j] = mix3(v, depth, u);
    }
  }
  function stroke19(arm2, chain, { low = false, mode = "red", begin = frame(chain[0].t), end = frame(chain.at(-1).t), path = null, span = 0.258 } = {}) {
    const unit3 = chain[0].duet.unit;
    for (const j of chain) label(j, arm2.h, j.n.kind === "flick" ? "flick" : mode, [2, 3], +low, unit3);
    let m = 0;
    for (let k = begin; k <= end && k < arm2.n; k++) {
      while (m + 1 < chain.length && frame(chain[m + 1].t) <= k) m++;
      const j = chain[m], next = chain[m + 1], p = frame(j.t), q = next ? frame(next.t) : 0;
      const x2 = path ? path(k, j, m) : next ? mix3(j.x, next.x, clamp5((k - p) / Math.max(1, q - p), 0, 1)) : j.x;
      aim19(arm2, k, j, j.n.kind === "flick" ? "flick" : mode, x2, low, 0, span);
    }
  }
  function solid19(a, j, start, end, low = false) {
    const n = j.n;
    label(j, a.h, "glide", [2, 3], +low);
    for (let k = start; k < end; k++) {
      const [l, r] = spanAt(n, time(k), time(k) + j.read);
      aim19(a, k, j, "glide", (l + r) / 2, low);
    }
  }
  function fly19(arm2, start, stop, x1, x2, dir3, hold2 = 4.82) {
    if (stop - start < 3) return;
    for (let k = start + 1; k < stop; k++) {
      const u = (k - start) / (stop - start);
      clear(arm2, k);
      arm2.dir[k] = dir3;
      arm2.x[k] = mix3(x1, x2, smooth2(u));
      arm2.z[k] = Math.max(0, Math.min((k - start) * 0.7, (stop - k) * 0.607, hold2));
    }
  }
  function drawBridge19(v, tr, lead) {
    const { seq, rail: j, support: support2, clap, s, back, owner: h, partner: y, hint } = v;
    const first = seq[0], arm2 = tr[h], free3 = tr[y];
    const start = frame(first.t), land = frame(j.t), stop = frame(j.n.endMs);
    const a = first.x - s * 0.4, b = j.x;
    approach19(arm2, start, a, lead, -0.08);
    approach19(free3, start, clap.x, lead, 0.135);
    stroke19(arm2, seq, { mode: "flick", end: land - 1, path: (k) => mix3(a, b, (k - start) / Math.max(1, land - start)) });
    solid19(arm2, j, land, stop);
    label(clap, y, "join", [2, 3], 1);
    for (let k = start; k < start + 2; k++) aim19(free3, k, clap, "join", clap.x, true);
    let prev = clap;
    for (const q of support2) {
      const k = frame(q.t);
      fly19(free3, frame(prev.t) + 1, k, prev.x, q.x, hint.n.airDir);
      label(q, y, "join", [2, 3], 1);
      for (let d = k; d < k + 2; d++) aim19(free3, d, q, "join", q.x, true);
      prev = q;
    }
    const rep = frame(prev.t), horizon = prev.t + prev.read;
    let next = rep + 29;
    for (let k = rep + 3; k < Math.min(free3.n, rep + 38) && time(k) <= horizon; k++) {
      if (free3.pads.some((p) => p[k] && p[k].j !== prev && p[k].j !== j && !back.includes(p[k].j))) {
        next = k;
        break;
      }
    }
    next = Math.min(next, free3.n - 1);
    const x2 = free3.ground[next] ? free3.x[next] : 8 + 5.3 * s;
    fly19(free3, rep + 1, next, prev.x, x2, s > 0 ? "upright" : "upleft");
    if (back.length >= 2) {
      const last = back.at(-1), to = frame(last.t);
      stroke19(arm2, back, { mode: "red", begin: stop, end: to + 1, path: (k) => mix3(back[0].x + s * 0.32, last.x - s * 0.54, (k - stop) / (to - stop + 1)) });
    }
  }
  function turnExitTap(tail, next, last, landing, arrive, airs, s) {
    if (!landing || arrive.length !== 2 || tail.g.length !== 4 || tail.rails.length || last.n.kind !== "flick" || !next || next.t + 75 > tail.t + tail.read || next.t - tail.t < 235 || next.g.length !== 1 || next.rails.length || next.air || next.after < 75) return;
    const j = next.g[0], cut = tail.t + tail.read;
    if (!tap(j) || j.n.isEx || width2(j) < 2 || width2(j) > 5 || j.fixed || j.duet || j.flow || j.stroke || j.sweep || j.follow || j.rail || j.fork || j.airSeat || j.run || j.coast || j.redPartner || j.entry.gestureId || j.entry.gestures?.length || s * (j.x - 8) < 2 || Math.abs(j.x - last.x) > (next.t - tail.t - 65) * 0.058) return;
    for (const bar2 of arrive) {
      if (bar2.n.kind !== "slide" || Math.abs(bar2.n.endMs - next.t) > 0.1 || Math.abs(bar2.x - landing.x) > 1 || s * (bar2.x - 8) < 3) return;
      const [l, r] = spanAt(bar2.n, next.t, cut);
      if (s > 0 ? r > 6 || j.n.l - r < 4 : l < 10 || l - j.n.r - 1 < 4) return;
    }
    if (airs.some((e) => e.t <= next.t + 75 && (e.t >= tail.t - 0.01 || e.sustain && e.n.endMs > tail.t + 0.01) && !(Math.abs(e.t - tail.t) < 0.01 && !e.sustain && !e.spring && e.n.parentId === landing.n.id && e.n.airDir?.startsWith("down")))) return;
    return j;
  }
  function turns19(a, rows, stats) {
    const result = [];
    for (let i = 0; i + 5 < rows.length; i++) {
      const r = rows[i];
      if (r.read < 178 || !r.g.length || r.rails.length > 2 || r.g.length > 5) continue;
      const first = r.g.find((q) => (!q.duet || q.duet?.kind === "turn") && (q.n.kind === "flick" || q.n.kind === "tap" && q.n.isEx) && Math.abs(q.x - 8) >= 5.35 && width2(q) <= 3.6);
      if (!first) continue;
      const s = first.x < 8 ? 1 : -1, h = s === 1 ? "L" : "R", y = other(h);
      const chain = [first], speed2 = rows[i + 1].t - r.t;
      let turns = 0, count = 0;
      if (speed2 < 14 || speed2 > 57) continue;
      const held = r.rails.concat(r.g.filter(life));
      const paired2 = r.g.filter((q) => q !== first && tap(q));
      if (paired2.some((q) => q.duet || (q.x - first.x) * s < 4) || held.some((q) => q.duet || (q.x - first.x) * s < 4)) continue;
      for (let b = i + 1; b < rows.length && b <= i + 28; b++) {
        const row = rows[b], prior = chain.at(-1);
        if (row.t - prior.t > speed2 * 1.29 || row.t - prior.t < speed2 * 0.72 || !turns && row.t > r.t + r.read || turns && row.t > chain[turns].t + chain[turns].read) break;
        const options = row.g.filter((v) => !v.duet && (v.n.kind === "flick" || tap(v)) && width2(v) <= 4.05);
        const ds = turns ? -s : s;
        const q = options.find((v) => (v.x - prior.x) * ds > 0.58 && (v.x - prior.x) * ds < 4.3);
        if (!q && turns) break;
        if (!q && (chain.length < 4 || s * (prior.x - first.x) < 7)) break;
        const next = q || options.find((v) => (prior.x - v.x) * s > 0.57 && (prior.x - v.x) * s < 4.3);
        if (!next || row.g.length > 1 && (!turns && !q || (next.x - first.x) * s > 2.4)) break;
        if (!q) {
          turns = chain.length - 1;
          if (row.t > r.t + r.read) break;
        }
        if (next.n.kind === "flick") count++;
        chain.push(next);
        if (turns && s * (next.x - first.x) <= 0.6) break;
      }
      if (!turns || turns < 3 || count < 2 || turns + 3 > chain.length || Math.abs(chain.at(-1).x - first.x) > 2.65) continue;
      const bearing2 = a.airs.filter((e) => Math.abs(e.t - r.t) < 1 && e.n.kind !== "crush");
      if (!bearing2.length && !held.length && !paired2.length && !(first.n.isEx && chain.filter((q) => q.n.kind === "flick").length >= 3)) continue;
      if (chain.slice(1).some((q) => q.duet)) continue;
      const id = first.n.id + 1;
      for (const [n, j] of chain.entries()) lay19(a, j, h, "turn", id, n);
      for (const j of paired2) lay19(a, j, y, "loft", paired2[0].n.id + 1);
      for (const e of bearing2) skyLock19(e, e.n.parentId === first.n.id ? h : y);
      for (const j of held) {
        if (!j.duet) lay19(a, j, y, "station");
      }
      const tail = rows[i + chain.length - 1], arrive = tail.g.filter((q) => life(q) && Math.abs(q.x - first.x) > 6 && q.n.endMs - q.t > 80);
      const landing = tail.g.find((q) => q !== chain.at(-1) && tap(q) && Math.abs(q.x - first.x) > 6);
      if (landing && arrive.length) {
        lay19(a, landing, y, "station");
        for (const bar2 of arrive) lay19(a, bar2, y, "station");
      }
      const answer = turnExitTap(tail, rows[i + chain.length], chain.at(-1), landing, arrive, a.airs, s);
      if (answer) {
        assigned(answer, h, "turnExit", 0, 0);
        const finger = h + "3";
        Object.assign(answer.entry, {
          primaryFinger: finger,
          assistFinger: null,
          fingers: [finger],
          strikes: [finger],
          shortBadge: finger,
          badgeText: finger
        });
        stats.turnExits = (stats.turnExits ?? 0) + 1;
      }
      result.push({ chain, h, y, s, turns, paired: paired2, held, bearing: bearing2, arrive, landing });
      i += chain.length - 2;
    }
    stats.longTurns = result.length;
    return result;
  }
  function drawTurn19(p, tr, lead) {
    const { chain, h, y, s, turns, paired: paired2, held, bearing: bearing2, arrive, landing } = p, arm2 = tr[h], side7 = tr[y];
    const start = frame(chain[0].t), end = frame(chain.at(-1).t), top = frame(chain[turns].t);
    const x0 = chain[0].x - s * 0.5, x1 = chain[turns].x + s * 0.12, x2 = chain.at(-1).x - s * 0.38;
    approach19(arm2, start, x0, lead, 0.13);
    const mode = chain.some((j) => j.n.kind === "flick") ? "flick" : "red";
    stroke19(arm2, chain, { low: true, mode, end: end + 1, path: (k) => k <= top ? mix3(x0, x1, (k - start) / (top - start)) : mix3(x1, x2, clamp5((k - top) / (end - top), 0, 1)) });
    if (paired2.length) {
      const b = paired2[0], x3 = paired2.length === 1 ? b.x : beat({ g: paired2 }), st = paired2.length === 1 ? "join" : "palm";
      const v = palmShape({ g: paired2 }, y, x3, 0, true);
      approach19(side7, start, x3, lead, -0.08);
      for (const j of paired2) label(j, y, st, paired2.length === 1 ? [2, 3] : v.ds, 0);
      for (let k = start; k <= start + 2; k++)
        if (paired2.length === 1) aim19(side7, k, b, "join", x3);
        else motor(side7, k, b, "palm", x3, 0, v);
    }
    if (held.length) {
      const bar2 = held[0];
      solid19(side7, bar2, start + (paired2.length ? 3 : 0), Math.min(end, frame(bar2.n.endMs)), false);
    } else if (paired2.length && bearing2.some((q) => q.h === y)) {
      const fly = bearing2.find((q) => q.h === y), n = arrive[0] ?? landing;
      const x3 = n ? n.x : clamp5(8 + s * 4.1, 0.4, 15.6);
      fly19(side7, start + 2, end, side7.x[start + 2], x3, fly.n.airDir ?? "up", 5.3);
    }
    if (arrive.length && landing) {
      const first = arrive[0], finish = frame(first.n.endMs);
      for (const j of [landing, ...arrive]) label(j, y, "glide", [1, 2, 3, 4], 0, first.n.id + 1);
      for (let k = end; k < finish; k++) {
        const spans = arrive.map((z) => ({ j: z, p: spanAt(z.n, time(k), time(k) + z.read) })).sort((a, b) => a.p[0] - b.p[0]);
        const lo2 = spans[0], hi2 = spans.at(-1), x3 = (lo2.p[0] + lo2.p[1] + hi2.p[0] + hi2.p[1]) / 4;
        const d = clamp5(0.5 * (hi2.p[0] - lo2.p[1]) + 0.51, 1.05, 1.46);
        const ds = [1, 2, 3, 4], xs = ds.map((_, b) => x3 + side7.s * d * (2 * b / 3 - 1)), jobs = xs.map((z) => z < x3 ? lo2.j : hi2.j);
        motor(side7, k, first, "glide", x3, 0, { ds, xs, jobs, wrist: x3, rock: -0.108, vs: [0.34, 0.34, 0.364, 0.431] });
      }
    }
  }
  function diagonals19(a, rows, stats) {
    const out = [];
    for (const [i, r] of rows.entries()) {
      const j = r.g.find((q) => !q.duet && q.n.kind === "slide" && q.n.endMs - q.t >= 273 && Math.abs(q.x - 8) >= 3 && width2(q) <= 6.2);
      if (!j || r.rails.length || r.g.filter(life).length !== 1 || r.read < 220) continue;
      const h = j.x < 8 ? "L" : "R", y = other(h), s = h === "L" ? 1 : -1, x2 = j.x;
      const init = r.g.filter((q) => q !== j);
      if (init.length > 2 || init.some((q) => q.duet || !tap(q) || !q.n.isEx || (q.x - x2) * s < 5)) continue;
      if (!j.n.nodes?.some((q) => q.ms - j.t <= j.read && s * (center(q) - j.x) >= 7.5)) continue;
      const packages = [];
      for (let l = i + 1; l < rows.length && rows[l].t <= j.n.endMs + 0.25; l++) {
        const q = rows[l];
        if (!q || q.g.length !== 1 || !tap(q.g[0]) || !q.g[0].n.isEx || q.g[0].duet) continue;
        const seq = [q.g[0]];
        let dir3;
        for (let b = l + 1; b < rows.length; b++) {
          const z = rows[b], n = z.g[0], p = seq.at(-1);
          if (z.t > j.n.endMs + 0.8 || z.t - p.t > 68 || z.t > q.t + q.read || z.g.length !== 1 || !tap(n) || !n.n.isEx || n.duet) break;
          const dx = n.x - p.x;
          if (Math.abs(dx) < 0.86 || Math.abs(dx) > 4.5 || dir3 && dir3 * dx < 0) break;
          dir3 = Math.sign(dx);
          seq.push(n);
        }
        if (seq.length < 3 || Math.abs(seq.at(-1).x - seq[0].x) < 6.3) continue;
        const near3 = spanAt(j.n, q.t, q.t + q.read);
        if (Math.abs((near3[0] + near3[1]) * 0.5 - seq[0].x) < 3.45) continue;
        packages.push(seq);
        l += seq.length - 1;
      }
      if (!packages.length || packages[0][0].t - j.t > r.read) continue;
      const until = packages.at(-1).at(-1).t;
      if (rows.some((q) => q.t > j.t && q.t <= until && q.g.some((z) => !packages.some((p) => p.includes(z))))) continue;
      lay19(a, j, h, "anchorRail");
      for (const q of init) lay19(a, q, y, "partnerPalm", init[0].n.id + 1);
      for (const seq of packages) for (const [k, q] of seq.entries()) lay19(a, q, y, "goldSweep", seq[0].n.id + 1, k);
      out.push({ j, h, y, packages, init });
    }
    stats.goldSweeps = out.reduce((a2, p) => a2 + p.packages.length, 0);
    return out;
  }
  function goldDraw19(p, tr, lead) {
    const { j, h, y, packages, init } = p, arm2 = tr[h], side7 = tr[y];
    const a = frame(j.t), b = frame(j.n.endMs);
    approach19(arm2, a, j.x, lead, 0.132);
    solid19(arm2, j, a, b + 1, true);
    if (init.length) {
      const x2 = beat({ g: init }), v = palmShape({ g: init }, y, x2, 0, true);
      approach19(side7, a, x2, lead, -0.145);
      for (const n of init) label(n, y, "palm", v.ds, 0);
      for (let k = a; k <= a + 2; k++) motor(side7, k, init[0], "palm", x2, 0, v);
    }
    let from = a + 2;
    for (const seq of packages) {
      const q = seq[0], on = frame(q.t), end = frame(seq.at(-1).t), last = seq.at(-1), dx = last.x - q.x;
      for (let k = Math.max(from + 1, on - lead); k < on; k++) {
        const u = (k - from) / (on - from);
        clear(side7, k);
        side7.x[k] = mix3(side7.x[from], q.x, smooth2(u));
        side7.z[k] = 0.74 * Math.sin(Math.PI * u);
      }
      stroke19(side7, seq, { end: end + 1, path: (k) => q.x + dx * (k - on) / (end - on) });
      from = end + 1;
    }
  }
  function rallies19(a, rows, moves, stats) {
    const plans = [];
    const straight = (v) => v && v.chain.length >= 6 && v.chain.every((j) => tap(j)) && v.j.n.isEx && v.end.n.isEx && Math.abs(v.end.x - v.j.x) > 6.75 && (v.end.t - v.j.t) / (v.chain.length - 1) < 24.5;
    for (let i = 0; i < moves.length; i++) {
      const start = moves[i];
      if (!straight(start)) continue;
      const list = [start];
      for (let q = i + 1; q < moves.length; q++) {
        const b = moves[q], p = list.at(-1);
        if (!straight(b) || b.dir !== start.dir || b.j.t - p.end.t > 68 || Math.abs(b.j.x - p.j.x) > 4.3 || b.j.t - p.j.t > p.j.read) break;
        list.push(b);
      }
      if (list.length < 2 || list[1].end.t > start.j.t + start.j.read) continue;
      const A2 = start.dir < 0 ? "R" : "L", B2 = other(A2);
      for (const [idx, v] of list.entries()) {
        const h = idx % 2 ? B2 : A2;
        v.h = h;
        v.release = null;
        for (const j of v.chain) j.h = j.entry.hand = j.fixed = j.owner = h;
      }
      const before = moves[i - 1], prior = moves[i - 2];
      let wind = null;
      if (before && prior && prior.j.read >= start.j.t - prior.j.t && list[1].end.t - prior.j.t <= prior.j.read + Math.min(95, prior.j.read * 0.28) && start.j.t - before.end.t < 45 && before.dir === start.dir && prior.dir !== before.dir && before.j.t - prior.end.t <= 46 && Math.abs(prior.end.x - before.j.x) < 5.25 && [...prior.chain, ...before.chain].every((j) => tap(j))) {
        wind = [...prior.chain, ...before.chain];
        before.h = prior.h = B2;
        before.release = prior.release = null;
        for (const j of wind) {
          j.h = j.entry.hand = j.fixed = j.owner = B2;
          j.duet.unit = wind[0].n.id + 1;
        }
      }
      const tail = list.at(-1), next = rows.findIndex((r) => r.t > tail.end.t + 0.01);
      const reply = [];
      if (next >= 0) {
        let expect = other(tail.h);
        for (let b = next; b < rows.length - 2; b += 3) {
          const r = rows[b], v = rows[b + 1], w3 = rows[b + 2];
          if (r.t - (b === next ? tail.end.t : rows[b - 1].t) > 53 || w3.t - r.t > 93 || w3.t > r.t + r.read || r.g.length !== 1 || v.g.length !== 1 || w3.g.length !== 1) break;
          const [key, fl, post] = [r.g[0], v.g[0], w3.g[0]];
          if (!tap(key) || !key.n.isEx || fl.n.kind !== "flick" || !life(post) || Math.abs(post.x - 8) > 2.4 || Math.abs(key.x - 8) < 3.6 || Math.sign(key.x - 8) !== sign(expect) || Math.abs(fl.x - 8) >= Math.abs(key.x - 8) || [key, fl, post].some((j) => j.duet)) break;
          const list2 = [key, fl, post];
          for (const [q, j] of list2.entries()) lay19(a, j, expect, "relayExit", key.n.id + 1, q);
          reply.push({ list: list2, h: expect });
          expect = other(expect);
        }
      }
      plans.push({ list, A: A2, B: B2, wind, reply });
      i += list.length - 1;
    }
    stats.relays = plans.length;
    return plans;
  }
  var rallyUnit20 = 120 * IR.pitch;
  var rallyAcc20 = (limits.armDxChange - 0.2) / rallyUnit20;
  function rallyStroke20(a, b, n, peak, enter, leave) {
    if (n < 1) return null;
    const v = [], d = Math.sign(b - a);
    let room = 0;
    for (let i = 0; i < n; i++) {
      const step2 = Math.min(peak / rallyUnit20, enter + i * rallyAcc20, leave + (n - 1 - i) * rallyAcc20);
      room += step2;
      v.push(step2);
    }
    if (!d || Math.abs(b - a) > room) return null;
    const w3 = [a];
    for (const step2 of v) w3.push(w3.at(-1) + step2 * (b - a) / room);
    w3[n] = b;
    return w3;
  }
  function rallyPads20(arm2, g, w3) {
    const { jobs, start, half: half3, turn, dir: dir3, exit } = g;
    const n = w3.length - 1, lo2 = [], hi2 = [], minStep = [], maxStep = [], want = [];
    const relative = (limits.relX - 0.5) / rallyUnit20;
    const world = (limits.tip - 0.5) / rallyUnit20;
    let m = 0;
    for (let i = 0; i <= n; i++) {
      const k = start + i;
      lo2[i] = 0.341;
      hi2[i] = 15.659;
      if (!(w3[i] >= 0.441 && w3[i] <= 15.559)) return null;
      for (const f of [2, 3]) {
        const center2 = w3[i] + arm2.s * (U_ROOT[f] - (f === 2 ? -half3 : half3));
        lo2[i] = Math.max(lo2[i], center2 - ABD_CAP[f] + 6e-3);
        hi2[i] = Math.min(hi2[i], center2 + ABD_CAP[f] - 6e-3);
      }
      while (m + 1 < jobs.length && frame(jobs[m + 1].t) <= k) m++;
      const j = jobs[m], q = jobs[m + 1];
      want[i] = q ? mix3(j.x, q.x, (k - frame(j.t)) / Math.max(1, frame(q.t) - frame(j.t))) : j.x;
      if (exit && m === 2) {
        const [l, r] = spanAt(j.n, time(k), time(k) + j.read);
        lo2[i] = Math.max(lo2[i], l + half3 + 0.035);
        hi2[i] = Math.min(hi2[i], r - half3 - 0.035);
      }
      if (i) {
        const d = turn != null && k > turn ? -dir3 : dir3;
        const dx = w3[i] - w3[i - 1], flow = exit && k > frame(jobs[2].t) ? 0 : 0.024;
        minStep[i] = Math.max(dx - relative, d > 0 ? flow : -world);
        maxStep[i] = Math.min(dx + relative, d < 0 ? -flow : world);
        if (minStep[i] > maxStep[i]) return null;
      }
    }
    for (const j of jobs) {
      const i = frame(j.t) - start;
      const margin = exit ? 0.08 : 0.045;
      lo2[i] = Math.max(lo2[i], j.n.l + margin - half3);
      hi2[i] = Math.min(hi2[i], j.n.r + 1 - margin + half3);
      if (exit && j === jobs[1]) {
        lo2[i] = Math.max(lo2[i], j.n.l + 0.28);
        hi2[i] = Math.min(hi2[i], j.n.r + 0.72);
      }
    }
    for (let i = n; i >= 0; i--) {
      if (lo2[i] > hi2[i]) return null;
      if (i) {
        lo2[i - 1] = Math.max(lo2[i - 1], lo2[i] - maxStep[i]);
        hi2[i - 1] = Math.min(hi2[i - 1], hi2[i] - minStep[i]);
      }
    }
    const x2 = [clamp5(want[0], lo2[0], hi2[0])];
    for (let i = 1; i <= n; i++) {
      const l = Math.max(lo2[i], x2[i - 1] + minStep[i]), r = Math.min(hi2[i], x2[i - 1] + maxStep[i]);
      if (l > r + 1e-8) return null;
      x2.push(clamp5(want[i], l, r));
    }
    return x2;
  }
  function* rallyChoices20(arm2, g) {
    const { jobs, start, stop, turn, dir: dir3, exit, half: half3 } = g;
    const first = jobs[0], last = jobs.at(-1), n = stop - start;
    const reach4 = Math.min(...[2, 3].map((i) => ABD_CAP[i] - Math.abs(Math.abs(U_ROOT[i]) - half3))) - 0.012;
    for (const peak of [217.5, 237, 246.5]) {
      for (const inset of exit ? [0.52, 0.36] : [0.38, 0.12, -0.1, -half3 + 0.052]) {
        const offset = exit ? Math.min(0.79, reach4) : reach4;
        const edge = (j) => Math.max(0, width2(j) / 2 - inset) + offset;
        const a = first.x + dir3 * edge(first);
        let w3;
        if (turn != null) {
          const pivot = jobs.find((j) => frame(j.t) === turn);
          const b2 = pivot.x - dir3 * edge(pivot), c = last.x + dir3 * edge(last);
          if (dir3 * (b2 - a) <= 0 || dir3 * (b2 - c) <= 0) continue;
          const out = rallyStroke20(a, b2, turn - start, peak, 0.148, 0.09);
          if (!out) continue;
          for (const tail of [0.148, 0.32, 0.54]) {
            const back = rallyStroke20(b2, c, stop - turn, peak, 0.148, tail);
            if (!back) continue;
            w3 = out.concat(back.slice(1));
            const x3 = rallyPads20(arm2, g, w3);
            if (x3) yield { w: w3, x: x3 };
          }
          continue;
        }
        const b = last.x - dir3 * edge(last);
        if (dir3 * (b - a) <= 0) continue;
        const count = exit ? frame(last.t) - start : n;
        w3 = rallyStroke20(a, b, count, peak, 0.148, 0.148);
        if (!w3) continue;
        while (w3.length <= n) w3.push(b);
        const x2 = rallyPads20(arm2, g, w3);
        if (x2) yield { w: w3, x: x2 };
      }
    }
  }
  function rallyFlight20(arm2, base, g, w3, peak, boundary = null) {
    const n = g.start - base, origin2 = boundary?.w.at(-1) ?? arm2.x[base], distance = w3[0] - origin2;
    if (n < 1 || !Number.isFinite(distance)) return null;
    const before = boundary ? origin2 - boundary.w.at(-2) : base ? origin2 - arm2.x[base - 1] : 0, after = w3[1] - w3[0];
    const d = Math.sign(distance) || 1, A2 = rallyAcc20;
    let last = boundary ? before : 0;
    for (let k = base; !boundary && k > 0; k--) {
      const u = arm2.x[k] - arm2.x[k - 1];
      if (Math.abs(u) > 0.015) {
        last = u;
        break;
      }
    }
    const lo2 = [], hi2 = [], z = [boundary ? 0 : arm2.z[base]], rock = [boundary?.rock ?? arm2.rock?.[base] ?? 0];
    const Z3 = 120 * IR.zScale, Y2 = 120 * IR.depth;
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      rock.push(mix3(rock[0], g.low ? 0.132 : -0.081, smooth2(u)));
      const arch = 0.94 * Math.sin(Math.PI * u);
      z.push(Math.min(
        (n - i) * IR.down / Z3,
        z[0] + i * IR.up / Z3,
        Math.max(arch, z[0] * (1 - u))
      ));
      const vy = (rock[i] - rock[i - 1]) * Y2, vz = (z[i] - z[i - 1]) * Z3;
      if (Math.abs(vy) > limits.y || vz > IR.up + 1e-7 || vz < -IR.down - 1e-7) return null;
      const r = Math.min(limits.arm - 0.5, peak <= 237 ? 237.8 : limits.arm - 0.5);
      if (vy * vy + vz * vz >= r * r) return null;
      const v = Math.min(
        i === n ? Math.min(peak, 246.5) : peak,
        Math.sqrt(r * r - vy * vy - vz * vz)
      ) / rallyUnit20;
      let l = Math.max(-v, d * before - i * A2, d * after - (n + 1 - i) * A2);
      let h = Math.min(v, d * before + i * A2, d * after + (n + 1 - i) * A2);
      if (i === 1 && last * d < -0.109) h = Math.min(h, 0.09);
      if (i === n && after * d < -0.095) h = Math.min(h, 0.09);
      if (h >= 0) l = Math.max(l, 0);
      lo2.push(l);
      hi2.push(h);
    }
    for (let i = 1; i < n; i++) {
      lo2[i] = Math.max(lo2[i], lo2[i - 1] - A2);
      hi2[i] = Math.min(hi2[i], hi2[i - 1] + A2);
    }
    for (let i = n - 2; i >= 0; i--) {
      lo2[i] = Math.max(lo2[i], lo2[i + 1] - A2);
      hi2[i] = Math.min(hi2[i], hi2[i + 1] + A2);
    }
    let lower = 0, upper = 0;
    for (let i = 0; i < n; i++) {
      if (lo2[i] > hi2[i]) return null;
      lower += lo2[i];
      upper += hi2[i];
    }
    const len = Math.abs(distance);
    if (len < lower || len > upper) return null;
    const t = upper > lower ? (len - lower) / (upper - lower) : 0, x2 = [origin2];
    for (let i = 0; i < n; i++) x2.push(x2[i] + d * mix3(lo2[i], hi2[i], t));
    x2[n] = w3[0];
    const path = x2.concat(w3.slice(1));
    let prev = before;
    for (let i = 1; i < path.length; i++) {
      const v = path[i] - path[i - 1];
      if (Math.abs(v - prev) > A2 + 1e-7 || last > 0.109 && v < -0.095 || last < -0.109 && v > 0.095) return null;
      if (Math.abs(v) > 0.015) last = v;
      prev = v;
    }
    return { x: x2, z, rock };
  }
  function rallyCost20(arm2, base, flight, w3) {
    const hot = [], u = rallyUnit20;
    let count = 0, run = 0, cost = 0;
    for (let k = Math.max(1, base - 29); k <= base; k++) {
      const v = Math.abs(arm2.x[k] - arm2.x[k - 1]) * u;
      hot.push(+(v > 218));
      count += hot.at(-1);
      run = v > 238 ? run + 1 : 0;
    }
    const x2 = flight.x.concat(w3.slice(1));
    for (let i = 1; i < x2.length; i++) {
      const v = Math.abs(x2[i] - x2[i - 1]) * u;
      const speed2 = i < flight.x.length ? Math.hypot(
        v,
        (flight.z[i] - flight.z[i - 1]) * 120 * IR.zScale,
        (flight.rock[i] - flight.rock[i - 1]) * 120 * IR.depth
      ) : v;
      run = speed2 > 238 ? run + 1 : 0;
      if (count >= 16 && v > 218 || run > 15) cost += 100;
      cost += Math.max(0, v - 218) * 0.01 + Math.max(0, speed2 - 238) * 0.03;
      hot.push(+(v > 218));
      count += hot.at(-1);
      if (hot.length > 30) count -= hot.shift();
    }
    return cost;
  }
  function drawRally19(p, tr, lead) {
    const queues = { L: [], R: [] };
    function add4(h, jobs, dir3, unit3, exit = false, turn = null) {
      const head3 = jobs[0], end = jobs.at(-1), start = frame(head3.t);
      const stop = frame(end.t) + (exit ? 2 : 0);
      const visible = Math.ceil((end.t - head3.read) * 0.12 - 1e-6);
      queues[h].push({
        jobs,
        start,
        stop,
        dir: dir3,
        unit: unit3,
        exit,
        turn,
        visible,
        low: h === "L",
        half: exit ? 0.265 : 0.317,
        owned: new Set(jobs)
      });
    }
    if (p.wind) {
      const jobs = p.wind, d = Math.sign(jobs[1].x - jobs[0].x);
      const apex = jobs.reduce((a, b) => d * (a.x - b.x) >= 0 ? a : b);
      add4(p.B, jobs, d, jobs[0].duet.unit, false, frame(apex.t));
    }
    for (const v of p.list) add4(v.h, v.chain, v.dir, v.unit);
    for (const { h, list } of p.reply) add4(h, list, -sign(h), list[0].n.id + 1, true);
    for (const h of hands) {
      let gap2 = function(prev, g, b) {
        const allowed = /* @__PURE__ */ new Set();
        for (const j of [...prev?.jobs ?? [], ...g.jobs]) if (!life(j)) allowed.add(j);
        return freeGap19(arm2, b + 1, g.start, allowed);
      };
      const arm2 = tr[h], queue = queues[h];
      let prior = null, heldUntil = -Infinity;
      const choices2 = (g) => g.options ??= Array.from(rallyChoices20(arm2, g));
      const usable = (g) => g.start >= 0 && g.stop > g.start && g.stop < arm2.n && g.visible <= g.start && freeGap19(arm2, g.start, g.stop + 1, g.owned);
      for (let q = 0; q < queue.length; q++) {
        const g = queue[q], prev = prior;
        prior = g;
        const { start, stop, low, jobs, exit } = g;
        const blocked = time(start) < heldUntil;
        if (exit) heldUntil = Math.max(heldUntil, jobs.at(-1).n.endMs);
        if (blocked || !usable(g)) continue;
        let base = Math.max(0, start - lead, g.visible, prev?.stop ?? start - 21);
        if (!prev) {
          while (base < start && !gap2(null, g, base)) base++;
        }
        if (base >= start || !gap2(prev, g, base)) continue;
        const next = queue[q + 1];
        const preview = !exit && next && next.visible <= base && next.start > stop && next.start - stop <= lead && usable(next) && gap2(g, next, stop);
        let best = null;
        for (const option of choices2(g)) {
          const { w: w4, x: x3 } = option;
          let future = 0;
          if (preview) {
            future = 50;
            const boundary = { w: w4, rock: low ? 0.132 : -0.081 };
            for (const peak of [217.5, 237, 246.5, 289]) {
              if (choices2(next).some((o) => rallyFlight20(arm2, stop, next, o.w, peak, boundary))) {
                future = (peak - 217.5) * 0.1;
                break;
              }
            }
          }
          for (const peak of [217.5, 237, 246.5, 289]) {
            const flight2 = rallyFlight20(arm2, base, g, w4, peak);
            if (!flight2) continue;
            const cost = future + rallyCost20(arm2, base, flight2, w4) + 0.1 * (Math.abs(x3[0] - jobs[0].x) + Math.abs(x3.at(-1) - jobs.at(-1).x));
            if (!best || cost < best.cost) best = { cost, flight: flight2, w: w4, x: x3 };
            if (peak <= 237) break;
          }
        }
        if (!best) continue;
        const { flight, w: w3, x: x2 } = best;
        arm2.rock ??= new Float64Array(arm2.n);
        for (let k = base + 1; k < start; k++) {
          const i = k - base;
          clear(arm2, k);
          arm2.forms[k] = void 0;
          arm2.x[k] = flight.x[i];
          arm2.z[k] = flight.z[i];
          arm2.rock[k] = flight.rock[i];
        }
        const mode = (m2) => exit ? ["join", "flick", "glide"][m2] : "red";
        jobs.forEach((j, m2) => label(j, h, mode(m2), [2, 3], +low, g.unit));
        let m = 0;
        for (let k = start; k <= stop; k++) {
          while (m + 1 < jobs.length && frame(jobs[m + 1].t) <= k) m++;
          const i = k - start;
          aim19(arm2, k, jobs[m], mode(m), x2[i], low, w3[i] - x2[i], g.half);
        }
        if (!exit) {
          let v = w3.at(-1) - w3.at(-2);
          for (let k = stop + 1; k < arm2.n && k <= stop + 6; k++) {
            if (!arm2.pads.some((a) => a[k] && g.owned.has(a[k].j)) || !freeGap19(arm2, k, k + 1, g.owned)) break;
            clear(arm2, k);
            arm2.forms[k] = void 0;
            v = Math.sign(v) * Math.max(0, Math.abs(v) - rallyAcc20);
            arm2.x[k] = arm2.x[k - 1] + v;
            arm2.rock[k] = arm2.rock[stop];
            arm2.z[k] = Math.min(0.6, (k - stop) * 0.24);
          }
        }
      }
    }
  }
  function posts19(a, rows, stats) {
    const out = [];
    let prev = -1;
    for (const [i, r] of rows.entries()) {
      if (r.t < prev || r.read < 154 || r.air || r.g.length > 2 || !r.g.length || !r.g.every((j) => tap(j) && !j.duet)) continue;
      const holds = r.rails.filter((j) => j.n.kind === "hold" && !j.duet && j.n.endMs > r.t + 35);
      if (holds.length < 3) continue;
      const l = holds.find((j) => j.n.l < 1.5 && j.n.r + 1 <= 5), u = holds.find((j) => j.n.r >= 14 && j.n.l >= 11);
      const c = holds.find((j) => j.n.l >= 4 && j.n.r <= 11 && Math.abs(j.x - 8) <= 1);
      if (!l || !c || !u || width2(c) < 2.75 || l.n.r >= c.n.l || c.n.r >= u.n.l) continue;
      const anchor = [l, u], extra = r.rails.filter((q) => q !== c && q !== l && q !== u);
      if (extra.some((q) => q.n.kind !== "slide" || q.duet)) continue;
      const stop = Math.min(...[l, c, u].map((j) => j.n.endMs)), pts = [];
      const handsAt = (j, slot) => slot ? j.x > c.x && j.n.l < u.n.l - 0.3 && j.n.r >= c.n.r : j.x < c.x && j.n.r >= l.n.r + 0.3 && j.n.l <= c.n.l;
      let finish = stop;
      for (let p = i; p < rows.length; p++) {
        const row = rows[p];
        if (row.t >= stop - 0.1) break;
        if (row.air || row.g.length > 2 || row.g.some((j) => j.duet || !tap(j) || !handsAt(j, +(j.x > c.x))) || row.g.length === 2 && (row.g[0].x - c.x) * (row.g[1].x - c.x) >= 0) {
          finish = row.t;
          break;
        }
        pts.push(...row.g);
      }
      if (!pts.length || pts[0].t - r.t > r.read || c.t + 75 > r.t || Math.max(l.t, u.t) + 54 > r.t) continue;
      const poses = anchor.map((j, index) => {
        const h = hands[index], z = sign(h);
        const x2 = index ? Math.min(c.n.r + 0.63, 9.65) : Math.max(c.n.l + 0.37, 6.35);
        const w3 = x2 + z * 2.49;
        const edge = clamp5(w3 + z * 1.71, j.n.l + 0.23, j.n.r + 0.77);
        const indexX = w3 - z * 1.04;
        return { h, z, w: w3, x: x2, edge, indexX };
      });
      if (poses.some(({ w: w3, edge, z }) => Math.abs(edge - w3 - z * 1.02) > 0.85)) continue;
      const taps2 = pts.filter((j) => j.t < finish);
      if (!taps2.length || taps2.some((j) => {
        const q = poses[+(j.x > c.x)];
        return q.indexX < j.n.l - 0.22 || q.indexX > j.n.r + 1.22;
      })) continue;
      for (const j of taps2) lay19(a, j, j.x < c.x ? "L" : "R", "pinTap");
      prev = finish;
      out.push({ t: r.t, poses, anchor, c, taps: taps2, finish });
    }
    stats.fixedSupports = out.length;
    return out;
  }
  function drawPosts19(p, tr, lead) {
    const { poses, anchor, c, taps: taps2, finish } = p;
    const first = frame(p.t), begin = Math.max(0, frame(Math.max(c.t + 75, ...anchor.map((j) => j.t + 54))), first - Math.min(lead, 16)), end = frame(finish);
    for (const [i, { h, z, x: x2, w: w3, edge, indexX }] of poses.entries()) {
      const arm2 = tr[h], part = taps2.filter((j) => j.h === h), bar2 = anchor[i];
      if (!part.length && end < begin) continue;
      let b = 0;
      label(bar2, h, "fixedBrace", [4], 0);
      for (const j of part) label(j, h, "press", [1], 0);
      for (let k = begin; k < end; k++) {
        if (k < first && arm2.pads.some((g) => g[k] && tap(g[k].j) && g[k].j.t < p.t)) continue;
        while (b < part.length && frame(part[b].t) + 2 < k) b++;
        const j = part[b], hit2 = j && k >= frame(j.t);
        const ds = [0, 4], xs = [x2, edge], jobs = [c, bar2], vs = [0.75, 0.564];
        if (hit2) {
          ds.push(1);
          xs.push(clamp5(indexX, j.n.l + 0.28, j.n.r + 0.72));
          jobs.push(j);
          vs.push(0.365);
        }
        motor(arm2, k, bar2, "fixedBrace", w3, 0, { ds, xs, wrist: w3, jobs, vs, rock: -0.022 });
        for (const d of ds) {
          const v = arm2.pads[d][k];
          v.unit = v.j.n.id + 1;
          if (d === 1) v.control = "press";
        }
      }
    }
    const q = c.entry;
    q.hand = "L";
    q.primaryFinger = "L1";
    q.assistFinger = "R1";
    q.control = "fixedBrace";
    q.fingers = q.strikes = ["L1", "R1"];
    q.badgeText = q.shortBadge = "双拇指守条";
    q.isMultiFinger = true;
    q.coordinated = true;
  }
  var dir19 = (x2) => x2 < 8 ? -1 : 1;
  var up19 = (q) => q.n.kind === "air" && q.n.airDir?.startsWith("up");
  var down19 = (q) => q.n.kind === "air" && q.n.airDir?.startsWith("down");
  function wrap19(a, rows, stats) {
    const stamps = /* @__PURE__ */ new Map(), lane = [], events = [], count = { cloth: 0, switchCloth: 0, windmill: 0 };
    const stamp = (t) => Math.round(t * 500);
    for (const q of a.airs) {
      const k = stamp(q.t);
      if (!stamps.has(k)) stamps.set(k, []);
      stamps.get(k).push(q);
    }
    const at2 = (r) => stamps.get(stamp(r.t)) ?? [];
    const linked = (j, q) => q.n.parentId === j.n.id || q.n.parentId == null && Math.abs(j.x - q.x) < 0.35;
    for (const r of rows) {
      if (r.read < 155) continue;
      const onset = at2(r);
      const up4 = onset.filter(up19), down4 = onset.filter(down19);
      const high = r.g.filter((j) => j.n.kind === "flick" && up4.some((q) => linked(j, q)));
      if (high.length !== 1 || high[0].duet) continue;
      const f = high[0], rise = up4.find((q) => linked(f, q));
      const d = r.g.find((j) => tap(j) && !j.duet && down4.some((q) => linked(j, q)));
      const sink = d && down4.find((q) => linked(d, q));
      if (d && down4.length > 2 || up4.length > 2 || onset.some((q) => q.n.kind === "crush")) continue;
      const next = onset.filter((q) => q.sustain && q.n.kind !== "crush");
      const v = { r, f, d, sink, rise, next };
      lane.push(v);
    }
    for (const [idx, v] of lane.entries()) {
      const { f, d, r, sink, rise, next } = v;
      if (f.duet || d?.duet || width2(f) < 1.95) continue;
      const s = d ? Math.sign(f.x - d.x) : dir19(f.x), h = s < 0 ? "L" : "R", y = other(h);
      let type;
      if (d) {
        const gap2 = Math.max(f.n.l - d.n.r - 1, d.n.l - f.n.r - 1);
        if (gap2 < -0.1 || Math.abs(f.x - d.x) < 1.8) continue;
        if (gap2 <= 1.05 && Math.abs(f.x - d.x) <= 6 && (s * (f.x - 8) >= 1.75 || d.n.isEx && s * (f.x - 8) > -0.1)) type = "cloth";
        else if (Math.abs(d.x - f.x) >= 6.35 && s * (f.x - 8) > 1 && s * (d.x - 8) < -0.7) type = "switchCloth";
        else continue;
      } else {
        const near3 = (z) => z && Math.abs(z.f.x - f.x) <= 1.2 && Math.abs(z.r.t - r.t) >= 180 && Math.abs(z.r.t - r.t) <= 535;
        if (Math.abs(f.x - 8) < 2.3 || !near3(lane[idx - 1]) && !(lane[idx + 1]?.r.t <= r.t + r.read && near3(lane[idx + 1])) && (!next.length || r.g.length > 2)) continue;
        if (next.length === 0 && width2(f) < 3.5) continue;
        type = "windmill";
      }
      if (f.stroke && f.stroke.mode === "rub" || r.rails.some((j) => s * (j.x - 8) > 2.1 && j.n.endMs > r.t + 10)) continue;
      const companion = r.g.filter((j) => j !== f && j !== d);
      if (companion.some((j) => j.duet || !tap(j) && !life(j) || s * (j.x - f.x) > -2.5)) continue;
      if (type !== "switchCloth" && companion.some((j) => s * (j.x - 8) > 1.2)) continue;
      const nearRow = rows[r.index + 1];
      if (r.after < 80 && nearRow?.g.some((j) => j.n.kind === "flick" && s * (j.x - 8) > -1)) continue;
      if (type === "windmill" && !d && !next.length && companion.length > 1) continue;
      const lo2 = type === "cloth" ? Math.min(f.n.l, d.n.l) : f.n.l;
      const hi2 = type === "cloth" ? Math.max(f.n.r, d.n.r) + 1 : f.n.r + 1;
      const er = type === "cloth" ? s > 0 ? f.n.l : f.n.r + 1 : f.x;
      const x0 = type === "cloth" ? er - s * 0.53 : clamp5(er - s * Math.min(1.32, width2(f) * 0.29), lo2 + 0.26, hi2 - 0.26);
      const x1 = clamp5(type === "cloth" ? er + s * 2.37 : er + s * Math.min(1.22, width2(f) * 0.31), lo2 + 0.37, hi2 - 0.37);
      const unit3 = f.n.id + 1;
      lay19(a, f, h, type, unit3);
      skyLock19(rise, h);
      if (d) {
        const keyHand = type === "cloth" ? h : y;
        lay19(a, d, keyHand, type, type === "cloth" ? unit3 : void 0);
        skyLock19(sink, keyHand);
      }
      for (const q of next) if (q.n.kind === "airhold" || Math.abs(q.x - f.x) < 4) skyLock19(q, h);
      for (const q of companion) {
        if (life(q)) {
          q.h = q.owner = q.fixed = q.entry.hand = y;
        } else if (!q.stroke && !q.sweep) {
          q.h = q.owner = q.fixed = q.entry.hand = y;
        }
      }
      const offs = [];
      let end = next.length ? Math.min(...next.map((q) => q.n.endMs)) : r.t + 172;
      const late = Math.min(r.t + Math.min(490, r.read), end - 0.1);
      for (let b = r.index + 1; b < rows.length && rows[b].t <= late; b++) {
        const row = rows[b];
        if (at2(row).some((q) => q.n.kind !== "crush" || q.sustain)) break;
        if (row.g.some((j) => !tap(j) || j.duet || s * (j.x - 8) > 1.15 || j.stroke || j.sweep) || row.g.length > 2 || row.rails.length) break;
        if (row.g.length === 2 && row.g[1].n.l - row.g[0].n.r - 1 > 1.2) break;
        if (row.t - r.t < 83) break;
        for (const j of row.g) lay19(a, j, y, "clothBeat", row.g[0].n.id + 1);
        offs.push(row);
      }
      count[type]++;
      events.push({ ...v, s, h, y, type, x0, x1, companion, offs, end });
    }
    Object.assign(stats, count);
    return events;
  }
  function paintWrap19(group, tr, lead, stats) {
    const { f, r, d, s, h, y, type, x0, x1, next, end, offs, companion, rise } = group;
    const arm2 = tr[h], free3 = tr[y], k = frame(r.t);
    const start = k - (type === "cloth" ? 1 : 0), finish = k + 5;
    const occupied2 = (a, j) => a.pads.some((p) => p[j] && p[j].j !== f && p[j].j !== d && !companion.includes(p[j].j));
    if (start < 1 || finish >= arm2.n || [start, k, k + 1, k + 2, k + 3, k + 4, k + 5].some((b) => occupied2(arm2, b))) {
      stats.wipeConflicts = (stats.wipeConflicts ?? 0) + 1;
      return;
    }
    label(f, h, "flick", [2, 3], 0, f.n.id + 1);
    if (d && type === "cloth") label(d, h, "flick", [2, 3], 0, f.n.id + 1);
    for (let b = start - 1; b >= Math.max(0, start - Math.min(lead, 18)); b--) {
      if (occupied2(arm2, b) || arm2.ground[b] && !arm2.pads.some((p) => p[b]?.j === f || d && p[b]?.j === d)) break;
      const age = start - b, w3 = 1 - smooth2(age / 18);
      arm2.x[b] = mix3(arm2.x[b], x0 - s * Math.min(1, age * 0.16), w3);
      if (type === "cloth") {
        clear(arm2, b);
        arm2.z[b] = Math.min(Math.max(arm2.z[b], Math.min(age * 0.59, 4.97) * Math.min(1, (18 - age) / 6)), age * 0.623);
        arm2.dir[b] = d ? group.sink.n.airDir : "down";
      }
    }
    for (let b = start; b <= finish; b++) {
      const n = b - start, u = n / (finish - start);
      const x2 = mix3(x0, x1, 0.84 * u + 0.16 * smooth2(u));
      aim19(arm2, b, n === 0 && type === "cloth" ? d : f, "flick", x2, false, 0, 0.281);
    }
    if (d && type === "switchCloth") {
      const overlap = companion.find((q) => life(q) && q.n.l <= d.x && q.n.r + 1 >= d.x);
      approach19(free3, k, d.x, lead, 0.133);
      label(d, y, "join", [2, 3], 1);
      for (let b = k; b < k + 3; b++) aim19(free3, b, b === k || !overlap ? d : overlap, "join", d.x, true);
    }
    if (companion.length && companion.length <= 2 && companion.every(tap) && type !== "switchCloth" && !r.rails.length && companion.every((z) => !z.duet && Math.abs(z.x - f.x) > 4)) {
      const x2 = beat({ g: companion });
      const palm = companion.length > 1, shape2 = palm ? palmShape({ g: companion }, y, x2, 1, true) : null;
      for (const j of companion) label(j, y, palm ? "palm" : "join", shape2?.ds ?? [2, 3], 1);
      for (let b = k; b < k + 3; b++) {
        if (palm) motor(free3, b, companion[0], "palm", x2, 1, shape2);
        else aim19(free3, b, companion[0], "join", x2, true);
      }
    }
    for (const row of offs) drawBeats([{ r: row, h: y, kind: "clothBeat", row: 1, rank: 0, x: beat(row), palm: row.g.length > 1, k: frame(row.t) }], tr, lead);
    let room = Math.min(arm2.n - 1, frame(end), finish + Math.min(lead, 27));
    for (let b = finish + 1; b <= room; b++) if (occupied2(arm2, b)) {
      room = b;
      break;
    }
    for (let b = finish + 1; b < room; b++) {
      const u = b - finish;
      clear(arm2, b);
      const guided = next.length ? Math.min(5.02, u * 0.705) : Math.min(4.93, u * 0.705, (room - b) * 0.62);
      arm2.z[b] = Math.min(Math.max(guided, arm2.z[b]), u * 0.708, (room - b) * 0.625 + Math.max(0, arm2.z[room]));
      arm2.x[b] = mix3(x1, arm2.x[b], smooth2(u / Math.max(2, room - finish)));
      arm2.dir[b] = rise.n.airDir;
    }
    stats.clothDrawn = (stats.clothDrawn ?? 0) + 1;
  }
  function freeGap19(arm2, begin, end, owned) {
    for (let k = begin; k < end; k++) {
      if (arm2.reserved?.[k] || arm2.holdArm?.[k] || arm2.returnArc?.[k]) return false;
      if (arm2.slots[k].some((c) => !owned.has(c.j)))
        return false;
      if (arm2.pads.some((p) => p[k] && !owned.has(p[k].j)))
        return false;
      if (arm2.ground[k] && !arm2.pads.some((p) => p[k]))
        return false;
    }
    return true;
  }
  function motorPairs20(a, rows, stats) {
    const waves = [], stacks = [];
    const rowOk = (r) => r && r.g.length && !r.air && !r.rails.length && r.g.every((j) => !j.duet);
    const one = (r) => rowOk(r) && r.g.length === 1;
    const sideSort = (r, d) => r.g.slice().sort((u, v) => d * (u.x - v.x));
    const endOf = (r) => rowOk(r) && r.g.length === 2 && Math.abs(r.g[0].x - r.g[1].x) > 4.8;
    const open2 = (r) => endOf(r) && r.g.every(tap);
    function extend(i, d) {
      const A2 = rows[i];
      if (!open2(A2) || A2.read < 126) return;
      const start = sideSort(A2, d)[0], g = [start];
      let index = i + 1;
      while (index < i + 14 && one(rows[index]) && tap(rows[index].g[0]) && rows[index].t - A2.t <= A2.read) {
        g.push(rows[index].g[0]);
        index++;
      }
      const E = rows[index];
      if (g.length < 4 || !endOf(E) || E.t > A2.t + A2.read) return;
      const [next, tail] = sideSort(E, d);
      if (!tap(tail) || !tap(next) && !life(next)) return;
      g.push(tail);
      const dur = E.t - A2.t, dt3 = dur / (g.length - 1), reach4 = d * (tail.x - start.x);
      if (dt3 < 13 || dt3 > 47 || dur < 119 || dur > 300 || reach4 < 6.6 || reach4 > 16 || reach4 > (frame(E.t) - frame(A2.t)) * 0.825 + 1) return;
      if (g[0].n.isEx !== g.at(-1).n.isEx || g.some((j) => j.n.isEx !== g[0].n.isEx || width2(j) > 3.2)) return;
      let last = start;
      for (const j of g.slice(1)) {
        const dx = d * (j.x - last.x);
        if (dx < 0.68 || dx > 3.75 || Math.abs(j.t - last.t - dt3) > Math.max(2, 0.17 * dt3)) return;
        last = j;
      }
      return { i, index, d, g, dt: dt3, dur, next };
    }
    for (let i = 0; i < rows.length - 1; i++) {
      if (!open2(rows[i])) continue;
      let parts = [];
      for (const d2 of [1, -1]) {
        const ex = extend(i, d2);
        if (!ex || !ex.g[0].n.isEx || ex.g.length < 5 || i < 3) continue;
        const fourth = sideSort(rows[i], d2)[1], rise = rows.slice(i - 3, i);
        if (!rise.every(one) || !tap(fourth) || fourth.n.isEx) continue;
        const g = rise.map((r) => r.g[0]);
        g.push(fourth);
        const t = g[0].t, dur = fourth.t - t, dt3 = dur / 3;
        const next = rows[ex.index + 1], second = ex.next;
        if (!one(next) || next.t > t + g[0].read || !tap(second) || second.n.isEx || !tap(next.g[0]) || next.g[0].n.isEx || next.t - second.t > ex.dt + 1.5 || (next.g[0].x - second.x) * d2 < 0.75 || Math.abs(second.x - g[0].x) > 3.25 || dt3 > 59 || dt3 < ex.dt + 2 || Math.abs(dur - ex.dur) > 0.125 * dur || g.some((n, b) => !tap(n) || n.n.isEx || width2(n) > 2.5 || Math.abs(n.t - t - b * dt3) > 2.2 || b && ((n.x - g[b - 1].x) * d2 < 0.81 || (n.x - g[b - 1].x) * d2 > 3.18))) continue;
        parts = [{ g, i: i - 3, index: i, d: d2, dt: dt3, dur }, ex];
        break;
      }
      const visibleEntrance = parts.length > 0;
      for (const d2 of [1, -1]) {
        if (visibleEntrance) break;
        const first = extend(i, d2);
        if (!first) continue;
        const second = extend(first.index, d2);
        if (!second || Math.abs(second.dur - first.dur) > first.dur * 0.175 || rows[second.index].t > rows[i].t + rows[i].read || first.g[0].n.isEx === second.g[0].n.isEx && (first.g.length < 6 || second.g.length < 6 || first.dt > 44 || second.dt > 44)) continue;
        parts = [first, second];
        break;
      }
      if (!parts.length) continue;
      const d = parts[0].d, prior = rows[i - 1];
      if (!visibleEntrance && one(prior) && tap(prior.g[0])) {
        const g = [sideSort(rows[i], d)[1]];
        for (let k = i - 1; k >= Math.max(i - 11, 0); k--) {
          const b = rows[k];
          if (!one(b) || !tap(b.g[0]) || b.g[0].n.isEx !== g[0].n.isEx) break;
          const step2 = d * (g[0].x - b.g[0].x);
          if (step2 < 0.8 || step2 > 3.22 || width2(b.g[0]) > 2.5 || g[0].t - b.t > 59) break;
          g.unshift(b.g[0]);
        }
        const dur = g.at(-1).t - g[0].t, dt3 = dur / Math.max(1, g.length - 1);
        if (g.length >= 4 && Math.abs(dur - parts[0].dur) < 0.13 * dur && (g.length === 4 && !g[0].n.isEx && dt3 > parts[0].dt || g.length > 4 && dt3 <= 55) && parts[1].g.at(-1).t <= g[0].t + g[0].read && g.at(-1).n.isEx !== parts[0].g[0].n.isEx && parts[0].g.at(-1).t <= g[0].t + g[0].read && g.every((j, k) => Math.abs(j.t - g[0].t - k * dt3) <= 3)) {
          parts.unshift({ g, i: i - g.length + 1, index: i, d, dt: dt3, dur });
        }
      }
      while (true) {
        const prev = parts.at(-1), q = extend(prev.index, d);
        if (!q || Math.abs(prev.dur - q.dur) > prev.dur * 0.18 || q.g[0].n.isEx === prev.g[0].n.isEx && (q.g.length < 6 || q.dt > 44) || Math.abs(q.g[0].x - prev.g[0].x) > 3.2) break;
        parts.push(q);
      }
      let h = d === 1 ? "L" : "R";
      if (parts[0].g[0].n.isEx) h = other(h);
      for (const v of parts) {
        v.h = h;
        v.u = v.g[0].n.id + 1;
        for (const [n, j] of v.g.entries()) lay19(a, j, h, "wave", v.u, n);
        h = other(h);
      }
      const tail = parts.at(-1), bar2 = tail.next;
      if (life(bar2)) {
        if (bar2.h !== h) bar2.h = bar2.entry.hand = bar2.owner = bar2.fixed = h;
        tail.root = { bar: bar2, h };
      }
      waves.push(parts);
      i = tail.index;
    }
    function run(k) {
      const a2 = rows[k];
      if (!one(a2) || !tap(a2.g[0]) || !a2.g[0].n.isEx || Math.abs(a2.g[0].x - 8) < 2.1) return;
      const g = [a2.g[0]], d = Math.sign(8 - g[0].x);
      let i = k + 1;
      for (; i <= k + 8; i++) {
        const b = rows[i];
        if (!one(b) || b.g[0].n.kind !== "flick" || b.t - a2.t > a2.read) break;
        const j = b.g[0], last2 = g.at(-1), dx = d * (j.x - last2.x);
        if (dx < 1.1 || dx > 4.35 || j.t - last2.t > 64 || j.t - last2.t < 26) break;
        g.push(j);
      }
      if (g.length < 4 || d * (g.at(-1).x - 8) < 2.15) return;
      const last = g.at(-1), dt3 = (last.t - g[0].t) / (g.length - 1);
      if (g.some((j, u) => Math.abs(j.t - g[0].t - u * dt3) > 4.1)) return;
      return { k, g, d, end: i, dt: dt3 };
    }
    for (let k = 0; k < rows.length - 4; k++) {
      const p = run(k);
      if (!p) continue;
      const v = rows[p.end], s = p.g[0];
      if (one(v) && v.t <= s.t + s.read && v.g[0].n.kind === "hold" && Math.abs(v.t - p.g.at(-1).t - p.dt) < 4.4 && p.d * (v.g[0].x - 8) < -2.55 && Math.abs(v.g[0].x - s.x) <= 2.65 && p.g.length >= 5 && Math.abs(p.g.at(-1).x - s.x) > 9.5) {
        const held = v.g[0], h2 = p.d > 0 ? "R" : "L", support3 = other(h2);
        const prior = rows[k - 1], first = p.g[0];
        if (!prior || prior.t > first.t - 142 || a.airs.some((e) => e.t > first.t - 132 && e.t <= v.t + 0.01 || e.t <= first.t - 132 && e.sustain && e.n.endMs > first.t - 125)) continue;
        const blocked = rows.slice(0, k).some((r2) => r2.g.some((j) => j.h === h2 && life(j) && j.n.endMs > s.t - 142));
        if (blocked) continue;
        p.h = h2;
        p.support = support3;
        p.center = held.x;
        p.single = held;
        p.prev = null;
        for (const [n, j] of p.g.entries()) lay19(a, j, h2, "fullBlade", s.n.id + 1, n);
        held.h = held.fixed = held.owner = held.entry.hand = support3;
        for (let y = p.end + 1; y <= p.end + 4; y++) {
          const t = rows[y];
          if (!t || t.air || t.g.length !== 1 || t.t > Math.min(v.t + held.read, v.t + 250) || t.t >= held.n.endMs - 8 || t.rails.some((z) => z.h === h2) || t.g[0].duet || !tap(t.g[0]) || p.d * (t.g[0].x - held.x) < 3.65 || t.g[0].flow || t.g[0].stroke) break;
          const j = t.g[0];
          j.owner = j.h = j.fixed = j.entry.hand = h2;
          j.beat = "join";
        }
        stacks.push(p);
        k = p.end;
        continue;
      }
      if (!rowOk(v) || v.g.length !== 2 || v.t > s.t + s.read || !v.g.every((j) => j.n.kind === "hold" && j.n.endMs - j.t >= 46 && j.n.endMs - j.t <= 156 && j.n.endMs <= s.t + s.read) || Math.abs(v.g[0].n.endMs - v.g[1].n.endMs) > 0.4 || Math.abs(v.t - p.g.at(-1).t - p.dt) > 4.4) continue;
      const a1 = v.g[0], b1 = v.g[1], l = Math.max(a1.n.l, b1.n.l), r = Math.min(a1.n.r, b1.n.r) + 1;
      if (r - l < 1.76 || Math.abs(a1.x - b1.x) < 0.65 || p.d * ((l + r) / 2 - 8) > -2.4 || Math.abs((l + r) / 2 - s.x) > 2.1) continue;
      const t0 = s.t, after = rows[p.end + 1];
      if (!after || !rowOk(after) || Math.abs(after.t - a1.n.endMs) > 4.1 || after.t > t0 + s.read || after.g.length !== 1 || !tap(after.g[0]) || !after.g[0].n.isEx || p.d * (after.g[0].x - 8) < 1.45) continue;
      const prev = stacks.at(-1);
      const linked = prev && !prev.single && prev.end + 1 === k && prev.d === -p.d;
      const h = linked ? prev.h : p.d === 1 ? "L" : "R", support2 = other(h);
      p.h = h;
      p.lock = v.g;
      p.center = (l + r) / 2;
      p.support = support2;
      for (const [n, j] of p.g.entries()) lay19(a, j, h, "fullBlade", s.n.id + 1, n);
      for (const [n, j] of p.lock.entries()) lay19(a, j, support2, "catchStack", p.lock[0].n.id + 1, n);
      p.prev = linked ? prev : null;
      stacks.push(p);
      k = p.end;
    }
    for (const prev of [...stacks]) {
      if (prev.single) continue;
      const cur = run(prev.end + 1);
      if (!cur || cur.d !== -prev.d) continue;
      const post = rows[cur.end];
      if (!post || post.g.length > 2 || post.g.length === 2 && post.g[1].n.l - post.g[0].n.r > 2.81 || post.air && !a.airs.some((e) => Math.abs(e.t - post.t) < 0.01 && post.g.some((j) => j.n.id === e.n.parentId) && e.n.kind === "air") || post.t > cur.g[0].t + cur.g[0].read || !post.g.every((j) => tap(j) && !j.duet) || post.rails.length || post.g.some((j) => cur.d * (j.x - 8) > -1.1) || post.t - cur.g.at(-1).t > 128) continue;
      cur.prev = prev;
      cur.h = prev.h;
      for (const [n, j] of cur.g.entries()) lay19(a, j, cur.h, "fullBlade", cur.g[0].n.id + 1, n);
      for (const [n, j] of post.g.entries()) lay19(a, j, prev.support, "catchBeat", post.g[0].n.id + 1, n);
      cur.support = prev.support;
      cur.hit = post;
      cur.center = beat(post);
      stacks.push(cur);
    }
    stats.overlapSweeps = waves.reduce((s, x2) => s + x2.length, 0);
    stats.stackedArrivals = stacks.filter((p) => p.lock).length;
    stats.cornerCatch = stacks.filter((p) => p.single).length;
    return { waves, stacks: stacks.sort((a2, b) => a2.k - b.k) };
  }
  function drawPairs20({ waves, stacks }, tr, lead) {
    const join = (arm2, previous, k, x2, low, owned, held = false) => {
      const b = previous != null ? Math.max(previous, k - lead - 1) : null;
      if (b == null) {
        approach19(arm2, k, x2, lead, low ? 0.132 : -0.081);
        return;
      }
      if (k <= b + 1) return;
      const z = arm2.x[b], dep = arm2.rock[b], end = low ? 0.132 : -0.081;
      for (let i = b + 1; i < k; i++) {
        if (arm2.pads.some((p) => p[i] && !owned.has(p[i].j))) continue;
        const u = (i - b) / (k - b);
        const v = 0.8 * u + 0.2 * smooth2(u);
        clear(arm2, i);
        arm2.forms[i] = void 0;
        arm2.x[i] = mix3(z, x2, v);
        arm2.z[i] = (held ? 0.63 : 1.28) * Math.sin(u * Math.PI);
        arm2.rock[i] = mix3(dep, end, v);
      }
    };
    const freeTail = (arm2, k, d, owned) => {
      const anchor = arm2.x[k];
      for (let u = 1; u <= Math.min(5, lead) && k + u < arm2.n; u++) {
        const t = k + u;
        if (arm2.reserved?.[t] || arm2.pads.some((p) => p[t] && !owned.has(p[t].j))) break;
        if (arm2.pads.some((p) => p[t])) {
          clear(arm2, t);
          arm2.forms[t] = void 0;
        }
        if (arm2.ground[t]) break;
        arm2.x[t] = mix3(anchor + d * 0.18, arm2.x[t], smooth2(u / 6));
      }
    };
    for (const group of waves) {
      const owned = new Set(group.flatMap((x2) => x2.g)), prev = {};
      for (const [vi, v] of group.entries()) {
        const { h, g, d } = v, first = g[0], last = g.at(-1);
        const low = h === "L", arm2 = tr[h];
        const k0 = frame(first.t), k1 = frame(last.t);
        const reach4 = Math.abs(last.x - first.x), span = k1 - k0;
        const extra = clamp5((reach4 - 0.57 * span) / 2, 0.17, 0.78);
        const x0 = first.x + d * (first.n.isEx || v.dt < 26 ? Math.min(0.35, width2(first) * 0.23) : -Math.min(0.54, width2(first) * 0.235));
        const x1 = last.x - d * Math.min(0.27, width2(last) * 0.24);
        const follow = group[vi + 1], receive = follow?.next;
        const rapid = reach4 / span > 0.56 && g.length >= 6 && first.read >= last.t - first.t;
        const returning = rapid && receive && receive.t <= first.t + first.read && follow.d === d && follow.h !== h && receive.t - last.t <= 208 && d * (last.x - receive.x) > 7 && follow.g[0].t === last.t;
        const extension = returning ? 0 : clamp5(Math.ceil((reach4 - 0.602 * span - 0.35) / 0.625), 0, 5);
        const start = x0 + d * extra;
        if (rapid) {
          arm2.waveFlight ??= new Uint8Array(arm2.n);
          arm2.waveFlight.fill(1, k0, Math.min(arm2.n, k1 + 1));
        }
        join(arm2, prev[h], k0, start, low, owned);
        let j = 0;
        for (const q of g) label(q, h, "red", [2, 3], +low, v.u);
        for (let k = k0; k <= k1; k++) {
          while (j + 1 < g.length && frame(g[j + 1].t) <= k) j++;
          const u = returning ? Math.min(1, (k - k0) / (span - 1)) : (k - k0) / span;
          const x2 = mix3(x0, x1, u);
          aim19(arm2, k, g[j], "red", x2, low, d * extra * (1 - 2 * u), 0.3);
        }
        let done = k1;
        for (let k = k1 + 1; k <= k1 + extension && k < arm2.n; k++) {
          if (arm2.reserved?.[k] || arm2.pads.some((p) => p[k] && !owned.has(p[k].j))) break;
          aim19(arm2, k, last, "red", last.x + d * Math.min(0.15, width2(last) * 0.12), low, -d * 0.81, 0.295);
          done = k;
        }
        prev[h] = done;
        if (returning) {
          for (let k = k1 + 1; k <= Math.min(k1 + 7, arm2.n - 1); k++) {
            if (arm2.pads.some((p) => p[k] && !g.includes(p[k].j))) break;
            if (arm2.ground[k]) {
              clear(arm2, k);
              arm2.forms[k] = void 0;
            }
          }
        } else freeTail(arm2, done, d, owned);
        if (v.root) {
          const { bar: bar2, h: next } = v.root, otherArm = tr[next], low2 = next === "L";
          const gap2 = k1 - prev[next], longReturn = gap2 > 5 && gap2 < 26 && Math.abs(otherArm.x[prev[next]] - bar2.x) > 0.45 * gap2;
          const land = k1 + (longReturn && bar2.stop >= k1 + 4 ? 2 : 0);
          join(otherArm, prev[next], land, bar2.x, low2, /* @__PURE__ */ new Set([...owned, bar2]));
          if (bar2.h === next) {
            for (let k = land; k <= Math.min(land + 3, bar2.stop); k++) {
              const w3 = spanAt(bar2.n, time(k), time(k) + bar2.read);
              aim19(otherArm, k, bar2, "glide", (w3[0] + w3[1]) / 2, low2);
            }
          }
        }
      }
    }
    for (const p of stacks) {
      const { g, h, support: support2, d } = p, arm2 = tr[h], slow = tr[support2], low = h === "L";
      const k0 = frame(g[0].t), k1 = frame(g.at(-1).t);
      const owned = /* @__PURE__ */ new Set([...g, ...p.lock || [], ...p.prev?.lock || [], ...p.prev?.g || []]);
      const x0 = g[0].x + d * Math.min(width2(g[0]) * 0.21, 0.81);
      const x1 = g.at(-1).x - d * Math.min(width2(g.at(-1)) * 0.11, 0.38);
      join(arm2, p.prev ? frame(p.prev.g.at(-1).t) + 2 : null, k0, x0 + d * 0.25, low, owned, true);
      for (const q of g) label(q, h, q.n.kind === "flick" ? "flick" : "join", [2, 3], +low, g[0].n.id + 1);
      let j = 0;
      for (let k = k0; k <= Math.min(arm2.n - 1, k1 + 2); k++) {
        while (j + 1 < g.length && frame(g[j + 1].t) <= k) j++;
        const u = (k - k0) / (k1 - k0);
        const x2 = mix3(x0, x1, u);
        aim19(arm2, k, g[j], g[j].n.kind === "flick" ? "flick" : "join", x2, low, d * 0.31 * (1 - 2 * u), 0.292);
      }
      freeTail(arm2, k1 + 2, d, owned);
      if (p.single) {
        const b2 = frame(p.single.t), approach2 = slow.x[b2];
        let i = b2;
        while (i > k0 && b2 - i < lead && !slow.pads.some((v) => v[i - 1]) && !slow.reserved?.[i - 1]) i--;
        if (b2 - i > 5) join(slow, i, b2, approach2, !low, owned);
        continue;
      }
      const b = frame(p.lock ? p.lock[0].t : p.hit.t);
      const prev = p.prev ? frame(p.prev.lock[0].n.endMs) - 1 : null;
      join(slow, prev, b, p.center, !low, owned);
      if (p.lock) {
        const ds = [1, 2, 3, 4], z = slow.s;
        const [q, r] = p.lock.slice().sort((u, v) => z * (u.x - v.x));
        const end = frame(q.n.endMs) - 1;
        for (const n of p.lock) label(n, support2, "palm", ds, +!low, p.lock[0].n.id + 1);
        for (let k = b; k <= end; k++) {
          const xs = [-1.32, -0.45, 0.45, 1.32].map((e) => p.center + e * z);
          motor(
            slow,
            k,
            p.lock[0],
            "palm",
            p.center,
            +!low,
            { ds, xs, jobs: [q, q, r, r], wrist: p.center, vs: ds.map(() => low ? 0.352 : 0.663), rock: low ? -0.081 : 0.132 }
          );
        }
      } else {
        drawBeats([{ r: p.hit, h: support2, kind: "catchBeat", k: b, x: p.center, palm: p.hit.g.length > 1, row: +!low, rank: 0 }], tr, lead);
      }
    }
  }
  function makeCircles20(a) {
    const out = [];
    for (let i = 0; i < a.jobs.length; i++) {
      const j = a.jobs[i];
      if (j.flow !== "circle" || j.duet || !tap(j) || !j.n.isEx || j.read < 140) continue;
      const d = j.x < 8 ? 1 : -1, seq = [j], h = j.h;
      for (let z = i + 1; z < a.jobs.length && z < i + 12; z++) {
        const k = a.jobs[z], b = seq.at(-1), dx = (k.x - b.x) * d;
        if (k.flow !== "circle" || k.duet || k.h !== h || k.t <= b.t || k.t - b.t > 31 || dx < 0.51 || dx > 4.3 || k.t - j.t > Math.min(136, j.read) || !["tap", "flick"].includes(k.n.kind)) break;
        seq.push(k);
      }
      const tail = seq.at(-1);
      if (seq.length < 4 || !seq.some((v) => v.n.kind === "flick") || d * (tail.x - j.x) < 7 || width2(tail) < 1.5) continue;
      const start = j.x + d * (width2(j) * 0.5 - 0.092);
      const end = tail.x - d * (width2(tail) * 0.5 + 0.185);
      const gap2 = d * (end - start);
      if (gap2 < 4.4 || gap2 > 10.6) continue;
      const k0 = frame(j.t) - 1, k1 = frame(tail.t), m = Math.max(k1 - k0 + 1, Math.ceil((gap2 - 2.88) / 0.583));
      if (k0 < 3 || k0 + m - k1 > 8) continue;
      const unit3 = j.n.id + 1;
      const prev = out.at(-1);
      const link = prev && h === prev.h && d === prev.d && j.t - prev.j.t <= prev.j.read && j.t - prev.tail.t >= 142 && j.t - prev.tail.t <= 315 && i === prev.last + 1;
      if (a.jobs[i + seq.length]?.t < time(k0 + m + 1)) continue;
      out.push({ j, h, d, seq, start, end, k0, k1: k0 + m, tail, unit: unit3, last: i + seq.length - 1, prev: link ? prev : null });
      i += seq.length - 1;
    }
    return out;
  }
  function circlePad20(group, tr, lead) {
    const { j, h, d, seq, start, end, k0, k1, tail, unit: unit3, prev } = group;
    const arm2 = tr[h];
    if (k1 + 2 >= arm2.n) return;
    const at2 = start + 1.441 * d, finish = end - 1.441 * d;
    const owned = new Set(seq);
    for (let k = k0; k <= k1; k++) {
      if (arm2.pads.some((p) => p[k] && !owned.has(p[k].j))) return;
    }
    const low = false;
    const next = group.next;
    let arc3 = null;
    if (next && k1 < next.k0 && next.k0 < arm2.n && next.tail.t <= j.t + j.read) {
      const paid = /* @__PURE__ */ new Set([...owned, ...next.seq]), k2 = next.k0;
      let free3 = true;
      for (let u = k1 + 1; u < k2 && free3; u++) if (arm2.pads.some((p) => p[u] && !paid.has(p[u].j))) free3 = false;
      if (free3) arc3 = linkedArc(group, next, lead, prev?.arc?.vs.slice(-15) ?? [{ x: 50 * d, y: 0, z: 0 }], { palm: true });
    }
    if (prev?.arc) {
      for (let k = prev.k1 + 1; k < k0; k++) {
        const point = prev.arc.points[k - prev.k0];
        if (arm2.pads.some((v) => v[k] && !owned.has(v[k].j) && !prev.seq.includes(v[k].j))) continue;
        clear(arm2, k);
        arm2.forms[k] = void 0;
        arm2.x[k] = point.x;
        arm2.rock[k] = point.rock;
        arm2.z[k] = point.z;
      }
    } else if (!prev || !prev.done) {
      approach19(arm2, k0, at2 - 0.78 * d, lead, -0.081);
      for (let k = Math.max(0, k0 - 3); k < k0; k++) {
        if (arm2.ground[k]) continue;
        arm2.x[k] = at2 - (k0 - k) * 0.42 * d;
        arm2.z[k] = Math.min(arm2.z[k], (k0 - k) * 0.59);
      }
    } else {
      const a = prev.k1, b = k0, N = b - a;
      const x0 = prev.finish, x1 = at2;
      const from = Math.max(a, k0 - lead);
      if (N > 10 && from === a) {
        const ease3 = Math.min(3, Math.floor(N / 5));
        let ramp = 0, free3 = 0;
        const blend2 = [];
        for (let u = 1; u <= N; u++) {
          const q = Math.max(0, 1 - Math.min(u - 1, N - u) / ease3);
          blend2.push(q);
          ramp += q;
          free3 += 1 - q;
        }
        const entry2 = d * 0.068, back = clamp5((x1 - x0 - ramp * entry2) / free3, -0.68, 0.68);
        let z = x0;
        for (let k = a + 1; k < b; k++) {
          const q = k - a;
          z += entry2 * blend2[q - 1] + back * (1 - blend2[q - 1]);
          if (arm2.pads.some((v) => v[k] && !owned.has(v[k].j) && !prev.seq.includes(v[k].j))) continue;
          clear(arm2, k);
          arm2.forms[k] = void 0;
          arm2.x[k] = clamp5(z, 0.38, 15.62);
          arm2.rock[k] = -0.081;
          arm2.z[k] = Math.min(4.55, q * 0.612, (N - q) * 0.598);
        }
      }
    }
    for (const cmd of seq) {
      cmd.duet = { kind: "orbit", unit: unit3, rank: seq.indexOf(cmd), row: 0 };
      label(cmd, h, cmd.n.kind === "flick" ? "flick" : "brush", [1, 2, 3, 4], 0, unit3);
    }
    let phase = 0;
    for (let k = k0; k <= k1; k++) {
      while (phase < seq.length - 1 && k >= frame(seq[phase + 1].t)) phase++;
      const f = (k - k0) / (k1 - k0);
      const p = arc3?.points?.[k - k0];
      const wx = p?.x ?? mix3(at2, finish, f), u = seq[phase];
      const xs = p ? p.pads.map((v) => v.x) : [-1.02, -0.34, 0.34, 1.02].map((z) => wx + z * arm2.s + d * (2 * f - 1) * 0.74);
      const x2 = (xs[0] + xs[3]) * 0.5;
      motor(
        arm2,
        k,
        u,
        u.n.kind === "flick" ? "flick" : "brush",
        x2,
        0,
        { ds: [1, 2, 3, 4], xs, wrist: wx, vs: [0.344, 0.344, 0.344, 0.344], rock: -0.081 }
      );
    }
    group.finish = finish;
    group.done = true;
    group.arc = arc3;
  }
  function finishFlicks20(tr, jobs, stats) {
    for (const j of jobs) {
      const run = j.finalStroke20;
      if (!run || !j.duet || !tr[run.h]) continue;
      const arm2 = tr[run.h], base = frame(j.t);
      if (run.first > base + 2 || run.last < base - 1 || run.last >= j.stop) continue;
      const touched = arm2.pads.some((p) => p[run.last]?.j === j);
      if (!touched) continue;
      const ds0 = arm2.pads.flatMap((a, i) => a[run.last]?.j === j ? [i] : []);
      let carried = ds0.length >= 2 && ds0.every((id, n) => n === 0 || id === ds0[n - 1] + 1);
      for (let k = run.last + 1; k <= Math.min(j.stop, arm2.n - 1); k++) {
        const old = arm2.pads.map((p) => p[k]).filter(Boolean);
        carried = carried && old.length > 0 && old.every((p) => p.j === j) && !arm2.holdArm?.[k] && !arm2.reserved?.[k];
        if (carried) {
          const prev = ds0.map((i) => arm2.pads[i][k - 1]);
          const dx = arm2.x[k - 1] - arm2.x[k - 2];
          const step2 = clamp5(dx * 0.89, -0.51, 0.51);
          const desired = clamp5(arm2.x[k - 1] + step2, 0.44, 15.56), move = desired - arm2.x[k - 1];
          const xs = prev.map((p) => clamp5(p.x + move, 0.08, 15.92));
          if (xs.every((x2, i) => !i || arm2.s * (x2 - xs[i - 1]) > 0.25)) {
            for (const a of arm2.pads) a[k] = void 0;
            for (const [id, d] of ds0.entries()) arm2.pads[d][k] = { ...prev[id], x: xs[id] };
            arm2.x[k] = desired;
            arm2.rock[k] = arm2.rock[k - 1];
            arm2.z[k] = 0;
            arm2.ground[k] = 1;
            arm2.forms[k] = { ...arm2.forms[k - 1], ds: ds0, dots: xs };
            stats.continuedFlicks = (stats.continuedFlicks || 0) + 1;
            continue;
          }
          carried = false;
        }
        let drop = 0;
        for (const a of arm2.pads) if (a[k]?.j === j) {
          a[k] = void 0;
          drop++;
        }
        if (!drop) continue;
        const ds = [];
        for (let i = 0; i < arm2.pads.length; i++) if (arm2.pads[i][k]) ds.push(i);
        arm2.ground[k] = Number(ds.length > 0);
        const form = arm2.forms[k];
        if (form?.ds?.some((i) => !ds.includes(i))) arm2.forms[k] = void 0;
        if (!ds.length && !arm2.reserved?.[k] && !arm2.holdArm?.[k]) {
          const t = k - run.last;
          arm2.x[k] = mix3(arm2.x[run.last], arm2.x[k], smooth2(t / 5));
          arm2.z[k] = Math.max(arm2.z[k], Math.min(0.26, 0.08 * t));
        }
        stats.endedFlickPads = (stats.endedFlickPads ?? 0) + drop;
      }
    }
  }
  function reassignSingles20(a, tr, lead, stats) {
    stats.distributedSingles = stats.declinedSingles = 0;
    for (const h of hands) {
      const hand = tr[h], y = other(h), arm2 = tr[y];
      let last = -Infinity, previous = -1, streak = 0;
      for (const j of a.jobs) {
        if (j.h !== h || j.n.kind !== "tap" || j.n.isEx) continue;
        const k = frame(j.t);
        if (k < 1 || k + 3 >= hand.n) continue;
        const owned = [];
        for (let i = 0; i < 5; i++) if (hand.pads[i][k]?.j === j) owned.push(i);
        if (owned.length !== 1 || j.sweep || j.stroke || j.follow || j.run || j.rail || j.coast || j.duet && j.duet.kind !== "turnExit" || j.beat || j.entry?.coordinated || hand.pads.some((p) => p[k] && p[k].j !== j) || hand.pads[owned[0]][k - 1]) {
          streak = 0;
          continue;
        }
        const id = owned[0];
        if (j.t - last <= 0.01) continue;
        streak = id === previous && j.t - last <= 94.01 ? streak + 1 : 1;
        last = j.t;
        previous = id;
        if (streak <= 3) continue;
        const stop = Math.min(hand.n - 1, Math.max(k, j.stop));
        const limit = Math.min(18, lead, k);
        let b = k;
        while (k - b < limit && !arm2.ground[b - 1] && !arm2.reserved?.[b - 1] && !arm2.holdArm?.[b - 1]) b--;
        let free3 = lead >= 6 && j.read >= 90 && k - b >= 5 && width2(j) >= 1.9;
        const wx = clamp5(j.x + sign(y) * 0.63, 0.65, 15.35);
        if (Math.abs(arm2.x[b] - wx) > (k - b - 2) * 0.43) free3 = false;
        for (let d = b; d < Math.min(arm2.n, k + 8) && free3; d++)
          if (arm2.ground[d] || arm2.reserved?.[d] || arm2.soft?.[d] || arm2.holdArm?.[d] || arm2.slots[d].length || arm2.pads.some((p) => p[d])) free3 = false;
        for (let d = k; d <= stop; d++) {
          for (const p of hand.pads) if (p[d]?.j === j) p[d] = void 0;
          hand.ground[d] = Number(hand.pads.some((p) => p[d]));
          if (!hand.ground[d]) hand.forms[d] = void 0;
        }
        if (free3) {
          assigned(j, y, "sharePulse", 0, +(y === "L"));
          drawBeats([{ r: { g: [j] }, h: y, kind: "sharePulse", rank: 0, row: +(y === "L"), k, x: j.x, palm: false }], tr, lead);
          streak = 0;
          stats.distributedSingles++;
        } else {
          stats.declinedSingles++;
          j.entry.fingers = j.entry.strikes = [];
          j.entry.primaryFinger = null;
          j.entry.shortBadge = j.entry.badgeText = "恢复";
        }
      }
    }
  }
  function pairedRub20(rows, stats) {
    const out = [];
    const pick = (r) => r && r.g.length === 1 && !r.air && !r.rails.length && tap(r.g[0]) && width2(r.g[0]) >= 5.95 && width2(r.g[0]) <= 10.05 && !r.g[0].duet ? r.g[0] : null;
    for (let i = 0; i + 7 < rows.length; i++) {
      const a = pick(rows[i]), b = pick(rows[i + 1]);
      if (!a || !b || b.n.isEx === a.n.isEx) continue;
      const dt3 = b.t - a.t, d = Math.sign(b.x - a.x);
      if (dt3 < 21 || dt3 > 38.6 || a.read < dt3 * 7 || Math.abs(b.x - a.x) < 3 || !d) continue;
      const pairs3 = [[a], [b]];
      let k = i + 2;
      for (; k < rows.length; k++) {
        const n = pick(rows[k]), ix = (k - i) % 2, seq = pairs3[ix], p = seq.at(-1), side7 = pairs3[1 - ix].at(-1);
        if (!n || n.n.isEx !== p.n.isEx || Math.abs(rows[k].before - dt3) > 2.1 || Math.abs(n.x - p.x) > 2.13 || Math.min(n.n.r, p.n.r) + 1 - Math.max(n.n.l, p.n.l) < 4 || (n.x - side7.x) * (ix ? d : -d) < -0.13) break;
        seq.push(n);
      }
      if (pairs3[1].length < 4) continue;
      const start = a.t, stop = rows[k - 1].t;
      for (const [q, seq] of pairs3.entries()) {
        const h = (q ? d : -d) < 0 ? "L" : "R", u = seq[0].n.id + 1;
        for (const [z, j] of seq.entries()) {
          lockShot(j, h, "pairedRub", z, +(h === "L"), u);
          j.beat = false;
          j.entry.role = j.role = "TAP_SLIDE";
        }
        out.push({ h, seq, start, stop });
      }
      i = k - 1;
    }
    stats.pairedScrubs = out.length / 2;
    return out;
  }
  function pressRub20({ h, seq, start, stop }, tr, lead) {
    const arm2 = tr[h], d = arm2.s, low = h === "L", a = frame(seq[0].t), b = frame(seq.at(-1).t);
    const ds = [1, 2], depth = low ? 0.663 : 0.32;
    const centerAt = (q) => clamp5(q.x + d * 0.57, q.n.l + 1.47, q.n.r + 1 - 1.47);
    for (const q of seq) label(q, h, "rub", ds, +low);
    approach19(arm2, a, centerAt(seq[0]) + d * 1.53, lead, low ? 0.11 : -0.08);
    let ix = 0;
    for (let k = a; k <= Math.min(b + 1, arm2.n - 1); k++) {
      while (ix + 1 < seq.length && frame(seq[ix + 1].t) <= k) ix++;
      const q = seq[ix], r = seq[ix + 1], p = r ? (k - frame(q.t)) / (frame(r.t) - frame(q.t)) : 0;
      if (k > b && arm2.pads.some((v2) => v2[k] && v2[k].j.t > stop + 0.1)) break;
      const u = (k - frame(start)) * Math.PI / 9.25;
      const home3 = mix3(centerAt(q), centerAt(r ?? q), smooth2(p));
      const x2 = clamp5(home3 + d * 0.97 * Math.cos(u), q.n.l + 0.46, q.n.r + 0.54);
      const v = depth + 0.121 * d * Math.sin(u);
      motor(arm2, k, q, "rub", x2, +low, {
        ds,
        xs: [x2 - d * 0.26, x2 + d * 0.26],
        vs: [v, v],
        rock: (low ? 0.11 : -0.08) + 0.069 * d * Math.sin(u),
        wrist: x2 + d * 0.68
      });
    }
  }
  function doubleFlick20(a, rows, stats) {
    const out = [];
    const flick4 = (r) => r && !r.rails.length && r.g.length === 1 && !r.g[0].duet && r.g[0].n.kind === "flick" ? r.g[0] : null;
    function run(i) {
      const j = flick4(rows[i]);
      if (!j || Math.abs(j.x - 8) < 5.18 || width2(j) > 4.1) return;
      const d = j.x < 8 ? 1 : -1, g = [j], dt3 = rows[i].after;
      if (dt3 < 16 || dt3 > 60 || j.read < 4 * dt3) return;
      for (let b = i + 1; b < i + 12; b++) {
        const n = flick4(rows[b]), p = g.at(-1);
        if (!n || n.t - j.t > j.read || Math.abs(n.t - p.t - dt3) > 2.5 || width2(n) > 4.51 || (n.x - p.x) * d < 0.8 || (n.x - p.x) * d > 4.52) break;
        g.push(n);
      }
      if (g.length < 4 || (g.at(-1).x - j.x) * d < 11 || g.at(-1).t - j.t < 84) return;
      return { g, d, dt: dt3 };
    }
    for (let i = 0; i < rows.length; i++) {
      const p = run(i);
      if (!p) continue;
      const q = run(i + p.g.length);
      if (!q || q.d !== p.d || Math.abs(p.g[0].x - q.g[0].x) > 1.85 || q.g[0].t - p.g.at(-1).t > 85 || q.g[2].t > p.g[0].t + p.g[0].read || q.dt > p.dt * 1.45) continue;
      const t = p.g[0].t;
      const lifts = a.airs.filter((f) => f.sustain && f.t < t - 1 && f.n.endMs > t + 69);
      if (lifts.length && (!a.airs.some((f) => f.n.parentId === q.g[0].n.id && f.n.airDir === (p.d > 0 ? "downright" : "downleft")) || lifts.some((f) => Math.abs(f.n.endMs - q.g[0].t) > 0.35 || f.n.kind !== "airhold"))) continue;
      p.h = p.d > 0 ? "L" : "R";
      q.h = other(p.h);
      for (const f of lifts) skyLock19(f, q.h);
      for (const v of [p, q]) {
        const unit3 = v.g[0].n.id + 1;
        for (const [z, j] of v.g.entries()) lay19(a, j, v.h, "fullBlade", unit3, z);
      }
      out.push([p, q]);
      i += p.g.length + q.g.length - 1;
    }
    stats.flickRelays = out.length;
    return out;
  }
  function drawDouble20(pair2, tr, lead) {
    const owned = new Set(pair2.flatMap((v) => v.g));
    for (const [id, v] of pair2.entries()) {
      const { g, d, h } = v, arm2 = tr[h], first = g[0], last = g.at(-1), a = frame(first.t), b = frame(last.t);
      const low = h === "L", x0 = first.x + d * (v.cross || v.early ? 0.91 : -0.07), x1 = last.x + d * (v.cross || v.early ? -0.56 : 0.33);
      const length = Math.max(b - a, Math.ceil(Math.abs(x1 - x0) / 0.805));
      const start = a - (length > b - a + 2 ? 1 : 0), end = Math.min(arm2.n - 1, start + length);
      const coast = length > b - a + 2 && width2(last) < 2.6 ? 2 : 0;
      const step2 = Math.abs(x1 - x0) / length, extra = clamp5((step2 - 0.56) * 3.6, 0, 0.76);
      if (id || v.cross) {
        let begin = Math.max(0, start - Math.min(lead, 25));
        for (let k = start - 1; k > begin; k--) if (arm2.pads.some((p) => p[k] && !owned.has(p[k].j))) {
          begin = k;
          break;
        }
        const src = arm2.x[begin], dep = arm2.rock[begin];
        for (let k = begin + 1; k < start; k++) {
          const u = (k - begin) / (start - begin);
          clear(arm2, k);
          arm2.forms[k] = void 0;
          arm2.x[k] = mix3(src, x0 + d * extra, 0.72 * u + 0.28 * smooth2(u));
          arm2.rock[k] = mix3(dep, low ? 0.132 : -0.081, smooth2(u));
          arm2.z[k] = mix3(arm2.z[begin], 0, Math.min(1, u * 1.2)) + 4.28 * Math.sin(Math.PI * u);
          arm2.dir[k] = d > 0 ? "downright" : "downleft";
        }
      } else approach19(arm2, start, x0 + d * extra, lead, low ? 0.132 : -0.081);
      let idx = 0;
      for (const j of g) label(j, h, tap(j) ? "red" : "flick", [2, 3], +low);
      arm2.waveFlight ??= new Uint8Array(arm2.n);
      arm2.waveFlight.fill(1, start, end + 1);
      for (let k = start; k <= end; k++) {
        if (k > b && arm2.pads.some((p) => p[k] && !owned.has(p[k].j))) break;
        while (idx + 1 < g.length && frame(g[idx + 1].t) <= k) idx++;
        const u = (k - start) / length;
        aim19(arm2, k, g[idx], tap(g[idx]) ? "red" : "flick", mix3(x0, x1, u), low, d * extra * (1 - 2 * u), 0.273);
      }
      for (let k = end + 1; k < Math.min(end + 8, arm2.n); k++) {
        if (arm2.pads.some((p) => p[k] && !owned.has(p[k].j))) break;
        if (k <= end + coast) {
          aim19(arm2, k, last, "flick", x1 + d * 0.34 * (k - end), low, -d * 0.73, 0.26);
          continue;
        }
        if (arm2.ground[k]) {
          clear(arm2, k);
          arm2.forms[k] = void 0;
        }
      }
    }
  }
  function airReturns20(a, rows, stats) {
    const out = [];
    for (let i = 0; i + 5 < rows.length; i++) {
      const r = rows[i], q = r.g[0];
      if (!r.air || r.g.length !== 1 || r.rails.length || !tap(q) || !q.n.isEx || q.duet || Math.abs(q.x - 8) < 4.5 || q.read < 155 || width2(q) < 2) continue;
      const d = q.x < 8 ? 1 : -1, h = d > 0 ? "R" : "L";
      const down4 = a.airs.find((x2) => x2.n.parentId === q.n.id && x2.n.airDir === (d > 0 ? "downright" : "downleft"));
      if (!down4) continue;
      const g = [q], dt3 = r.after;
      if (dt3 < 17 || dt3 > 41) continue;
      let b = i + 1;
      for (; b < Math.min(rows.length, i + 9); b++) {
        const z = rows[b], u = z.g[0], p = g.at(-1);
        if (u.duet || z.g.length !== 1 || z.rails.length || u.n.kind !== "flick" || u.t - q.t > q.read || Math.abs(u.t - p.t - dt3) > 3 || (u.x - p.x) * d < 0.65 || (u.x - p.x) * d > 4.36) break;
        g.push(u);
      }
      const end = g.at(-1), n = rows[b]?.g[0];
      if (!n || g.length < 4 || !tap(n) || n.n.isEx || n.t - q.t > q.read || n.t - end.t < 42 || n.t - end.t > 110 || (end.x - q.x) * d < 10.4 || Math.abs(n.x - q.x) > 2.6) continue;
      let prev = rows[i - 1], prior = null;
      if (prev && prev.g.length === 1 && prev.g[0].n.kind === "flick" && i >= 4) {
        const heads = rows[i - 4], initial = heads.g.find((w3) => tap(w3) && w3.n.isEx && Math.abs(w3.x - q.x) < 1.6);
        const blades = rows.slice(i - 3, i);
        if (!initial || initial.duet || heads.g.length > 3 || heads.g.some((w3) => w3.duet || !tap(w3) || !w3.n.isEx) || !blades.every((rr, b2) => rr.g.length === 1 && !rr.g[0].duet && rr.g[0].n.kind === "flick" && Math.abs(rr.before - dt3) < 2 && Math.abs(rr.g[0].x - g[b2 + 1].x) < 1.1) || q.t - heads.t > heads.read || q.t - prev.t < 135) continue;
        prior = [initial, ...blades.map((rr) => rr.g[0])];
        prev = heads;
      }
      if (!prev || q.t - prev.t < 166 || q.t - prev.t > 440 || prev.rails.length) continue;
      const up4 = a.airs.filter((x2) => Math.abs(x2.t - prev.t) < 0.1 && x2.n.airDir === (d > 0 ? "upleft" : "upright"));
      if (!up4.length || !up4.some((x2) => (x2.x - q.x) * d > 5)) continue;
      const bases = prev.g.filter((n2) => life(n2) && Math.abs(n2.n.endMs - q.t) < 2.2 && Math.abs(n2.x - q.x) < 3.1);
      if (bases.length > 1 || a.airs.some((x2) => x2.sustain && x2.n.endMs > q.t + 2 && x2.t < q.t - 1)) continue;
      for (const u of up4) skyLock19(u, h);
      if (prior) {
        const side7 = other(h);
        for (const [z, j] of prior.entries()) lay19(a, j, side7, "fullBlade", prior[0].n.id + 1, z);
        for (const n2 of prev.g) if (n2 !== prior[0]) lay19(a, n2, h, "loft", prev.g[0].n.id + 1);
        out.push([{ g: prior, h: side7, d, dt: dt3, early: true }]);
      }
      for (const bar2 of bases) if (!bar2.duet) bar2.h = bar2.fixed = bar2.entry.hand = bar2.owner = other(h);
      for (const [z, j] of g.entries()) lay19(a, j, h, "fullBlade", q.n.id + 1, z);
      skyLock19(down4, h);
      out.push([{ g, d, h, dt: dt3, cross: true }]);
      i = b - 1;
    }
    stats.bladeReturns = out.length;
    return out;
  }
  function railArc20(a, rows, stats) {
    const all = [];
    for (let i = 0; i + 7 < rows.length; i++) {
      const r = rows[i], j = r.g[0];
      if (!r.air || r.g.length !== 1 || !tap(j) || j.duet || Math.abs(j.x - 8) < 4.7 || r.after < 24 || r.after > 49 || r.read < 180) continue;
      const d = j.x < 8 ? 1 : -1, h = d > 0 ? "L" : "R", y = other(h), dt3 = r.after;
      const held = a.airs.find((p) => Math.abs(p.t - j.t) < 0.1 && p.n.airDir === (d < 0 ? "upleft" : "upright") && d * (p.x - j.x) > 7.2);
      if (!held) continue;
      const group = [j];
      let u = i + 1, bends = 0, dir3 = d, peak = null;
      for (; u < Math.min(rows.length, i + 14); u++) {
        const v = rows[u], b = v.g[0], z = group.at(-1);
        if (v.rails.length || v.g.length !== 1 || b.duet || b.n.kind !== "flick" || b.t - j.t > r.read || Math.abs(b.t - z.t - dt3) > 2.35) break;
        const dx = b.x - z.x;
        if (Math.abs(dx) < 0.7 || Math.abs(dx) > 3.8) break;
        if (dx * dir3 < 0) {
          peak = z;
          bends++;
          dir3 = -dir3;
        }
        group.push(b);
      }
      const tail = rows[u];
      if (group.length < 7 || !tail || bends !== 1 || !peak || d * (peak.x - j.x) < 9 || tail.t - j.t > r.read || tail.t - group.at(-1).t > dt3 * 1.38 || tail.rails.length || tail.g.some((x2) => x2.duet) || tail.g.length > 4) continue;
      const bar2 = tail.g.find((p) => life(p) && Math.abs(p.x - held.x) < 2.1 && p.n.endMs - p.t >= 90);
      const home3 = tail.g.find((p) => tap(p) && p.n.isEx && Math.abs(p.x - j.x) < 2.1);
      if (!bar2 || !home3 || Math.abs(home3.x - group.at(-1).x) > 3.7 || tail.g.some((p) => p !== home3 && p !== bar2 && (!tap(p) || !p.n.isEx || Math.abs(p.x - bar2.x) > 1.2))) continue;
      const down4 = a.airs.find((x2) => Math.abs(x2.t - tail.t) < 0.1 && x2.n.airDir === (d > 0 ? "downleft" : "downright") && Math.abs(x2.x - bar2.x) < 2.2);
      if (!down4) continue;
      skyLock19(held, y);
      skyLock19(down4, y);
      for (const [z, p] of [...group, home3].entries()) lay19(a, p, h, "fullBlade", j.n.id + 1, z);
      for (const p of tail.g) if (p !== home3) lay19(a, p, y, "station", bar2.n.id + 1);
      const nr = rows[u + 1], n = nr?.g[0];
      let spare;
      if (nr && nr.g.length === 1 && tap(n) && !n.duet && !nr.air && nr.before >= 117 && nr.before < 185 && n.t < bar2.n.endMs - 112 && Math.abs(n.x - bar2.x) < 1.3 && n.t <= home3.t + home3.read && nr.rails.length === 1) {
        const [L, R] = spanAt(bar2.n, n.t, n.t + n.read);
        if ((L >= n.n.r + 3 || R <= n.n.l - 2) && width2(n) >= 2.8) {
          lay19(a, n, h, "reach");
          spare = n;
        }
      }
      all.push({ g: [...group, home3], d, h, y, bar: bar2, peak, dt: dt3, spare });
      i = u - 1;
    }
    stats.edgeRetakes = all.length;
    return all;
  }
  function drawArc20(e, tr, lead) {
    const { g, d, h, y, bar: bar2, peak } = e, arm2 = tr[h], support2 = tr[y], low = h === "L";
    const first = g[0], last = g.at(-1), a = frame(first.t), b = frame(last.t), knee = frame(peak.t);
    const x0 = first.x + d * 0.52, x1 = peak.x - d * 0.32, x2 = last.x + d * 0.54;
    approach19(arm2, a, x0 + d * 0.65, lead, low ? 0.132 : -0.081);
    arm2.waveFlight ??= new Uint8Array(arm2.n);
    arm2.waveFlight.fill(1, a, b + 1);
    for (const j of g) label(j, h, tap(j) ? "red" : "flick", [2, 3], +low);
    let ix = 0;
    for (let k = a; k <= b + 1; k++) {
      while (ix + 1 < g.length && frame(g[ix + 1].t) <= k) ix++;
      const p = g[ix], back = k > knee;
      const u = back ? Math.min(1, (k - knee) / (b - knee)) : (k - a) / (knee - a);
      const t = back ? u * 0.78 + 0.22 * u * u : u * 1.22 - 0.22 * u * u;
      const x3 = back ? mix3(x1, x2, t) : mix3(x0, x1, t);
      aim19(arm2, k, p, tap(p) ? "red" : "flick", x3, low, d * 0.78 * (back ? 2 * u - 1 : 1 - 2 * u), 0.27);
    }
    label(bar2, y, "glide", [1, 2], +!low);
    for (let k = b; k <= Math.min(b + 3, bar2.stop); k++) motor(support2, k, bar2, "glide", bar2.x, +!low);
    if (e.spare) {
      const n = e.spare, end = frame(n.t), sx = n.x - d * Math.min(1.32, width2(n) * 0.34);
      label(n, h, "join", [2, 3], +low);
      const from = b + 1, until = frame(bar2.n.endMs), at2 = arm2.x[from], back = arm2.x[until];
      for (let k = b + 2; k < until; k++) {
        const [l, r] = spanAt(bar2.n, time(k), time(k) + bar2.read);
        motor(support2, k, bar2, "glide", (l + r) / 2, +!low);
        if (k === end || k === end + 1) {
          aim19(arm2, k, n, "join", sx, low);
          continue;
        }
        const arriving = k <= end, u = arriving ? (k - from) / (end - from) : (k - end - 1) / (until - end - 1);
        clear(arm2, k);
        arm2.forms[k] = void 0;
        arm2.z[k] = 0.87 * Math.sin(Math.PI * u);
        arm2.rock[k] = low ? 0.132 : -0.081;
        arm2.x[k] = mix3(arriving ? at2 : sx, arriving ? sx : back, u * 0.9 + smooth2(u) * 0.1);
      }
    }
  }
  function returnStroke20(a, rows, stats) {
    const plans = [];
    for (let i = 0; i + 9 < rows.length; i++) {
      const r = rows[i], dt3 = r.after;
      if (r.g.length !== 2 || r.rails.length || r.air || !r.g.every((v) => tap(v) && v.n.isEx && !v.duet) || dt3 < 18 || dt3 > 33 || r.read < dt3 * 10 || Math.abs(r.g[1].x - r.g[0].x) < 10) continue;
      const mids = [];
      let z = i + 1;
      for (; z < i + 18 && rows[z]; z++) {
        const v = rows[z], j = v.g[0];
        if (v.rails.length || v.air || v.g.length !== 1 || j.duet || !tap(j) || Math.abs(v.before - dt3) > 2.2 || v.t > r.t + r.read) break;
        mids.push(j);
      }
      const last = rows[z];
      if (mids.length < 9 || !last || last.t > r.t + r.read || last.rails.length || last.air || Math.abs(last.before - dt3) > 2.2 || last.g.some((v) => v.duet || !life(v) && (!tap(v) || !v.n.isEx))) continue;
      const ys = mids.filter((p) => p.n.isEx), half3 = mids.indexOf(ys[0]);
      if (ys.length !== 1 || half3 < 4 || mids.length - 1 < half3 + 4 || Math.abs(2 * half3 + 1 - mids.length) > 1) continue;
      const mid12 = ys[0], d = mid12.x > 8 ? -1 : 1, h = d < 0 ? "R" : "L", owner = other(h);
      const sides3 = r.g.slice().sort((l, u) => d * (l.x - u.x));
      if (Math.abs(mid12.x - sides3[0].x) > 2.7) continue;
      const tails = sides3.map((v) => last.g.find((q) => tap(q) && Math.abs(q.x - v.x) < 1));
      if (!tails.every(Boolean) || last.g.some((v) => !tails.some((p) => Math.abs(p.x - v.x) < 1))) continue;
      const first = [sides3[0], ...mids.slice(0, half3)], second = [...mids.slice(half3 + 1), tails[0]];
      const ok = (g, w3) => g.every((j, q) => width2(j) <= 4.1 && (!q || (j.x - g[q - 1].x) * w3 >= 0.9 && (j.x - g[q - 1].x) * w3 < 3.75));
      if (!ok(first, d) || !ok(second, -d) || Math.abs(first.at(-1).x - sides3[1].x) > 1.6 || Math.abs(second[0].x - sides3[1].x) > 1.6) continue;
      const end = [sides3[1], mid12, tails[1]];
      for (const [o, v] of [...first, ...second].entries()) lay19(a, v, h, "turn", first[0].n.id + 1, o);
      for (const q of end) lay19(a, q, owner, "station");
      for (const q of last.g) if (life(q)) lay19(a, q, Math.abs(tails[0].x - q.x) < 1 ? h : owner, "station");
      plans.push({ first, second, h, owner, d, end });
      i = z;
    }
    stats.reverseRails = plans.length;
    return plans;
  }
  function drawReturn20(p, tr, lead) {
    const { first, second, h, owner, d, end } = p;
    const arm2 = tr[h], base = tr[owner], low = h === "L", jobs = [...first, ...second];
    const a = frame(first[0].t), b = frame(first.at(-1).t), c = frame(second[0].t), e = frame(second.at(-1).t);
    const start = Math.max(0, a - 1), finish = Math.min(arm2.n - 1, e + 1);
    const from = first[0].x + d * 0.72, turn = first.at(-1).x - d * 0.47, to = second.at(-1).x + d * 0.66;
    approach19(arm2, start, from + d * 0.62, lead, low ? 0.132 : -0.081);
    arm2.waveFlight ??= new Uint8Array(arm2.n);
    arm2.waveFlight.fill(1, start, finish + 1);
    for (const j of jobs) label(j, h, "red", [2, 3], +low);
    let index = 0;
    for (let k = start; k <= finish; k++) {
      while (index + 1 < jobs.length && k >= frame(jobs[index + 1].t)) index++;
      const retreat = k > c, between = k > b && k <= c;
      const u = retreat ? (k - c) / (finish - c) : Math.min(1, (k - start) / (b - start));
      const x2 = between ? turn + d * 0.85 * Math.sin(Math.PI * (k - b) / (c - b)) : retreat ? mix3(turn, to, u) : mix3(from, turn, u);
      aim19(arm2, k, jobs[index], "red", x2, low, d * 0.74 * (retreat ? 2 * u - 1 : 1 - 2 * u), 0.243);
      for (const i of [2, 3]) arm2.pads[i][k].v = (retreat || between && k >= (b + c) / 2) !== low ? 0.67 : 0.33;
    }
    const periods = end.map((q) => frame(q.t)), xs = end.map((q, i) => q.x + d * (i ? 0.99 : -0.83) * (i === 2 ? -1 : 1));
    let previous;
    for (let m = 0; m < end.length; m++) {
      const j = end[m], k = periods[m], x2 = xs[m];
      if (!m) approach19(base, k, x2, lead, low ? -0.081 : 0.132);
      else {
        const before = periods[m - 1] + 1;
        for (let r = before + 1; r < k; r++) {
          const u = (r - before) / (k - before);
          clear(base, r);
          base.forms[r] = void 0;
          base.z[r] = 0.93 * Math.sin(u * Math.PI);
          base.x[r] = mix3(previous, x2, 0.88 * u + 0.12 * smooth2(u));
          base.rock[r] = low ? -0.081 : 0.132;
        }
      }
      label(j, owner, "join", [2, 3], +!low);
      for (let y = k; y <= k + 1; y++) aim19(base, y, j, "join", x2, !low);
      previous = x2;
    }
  }

  // runtime/v2/air-destinations.mjs
  var { abs, min, max, sign: sign2 } = Math;
  var side2 = (x2) => x2 < 8 ? "L" : "R";
  var other2 = (h) => h === "L" ? "R" : "L";
  var frame2 = (t) => Math.floor(t * 0.12 + 1e-6);
  var clip2 = (v, a, b) => max(a, min(b, v));
  var dir = (e) => e?.n.airDir?.endsWith("left") ? -1 : e?.n.airDir?.endsWith("right") ? 1 : 0;
  var tap2 = (j) => j.n.kind === "tap";
  var flick = (j) => j.n.kind === "flick";
  var rail = (j) => j.n.kind === "slide" || j.n.kind === "hold";
  var down = (v) => v.n.airDir?.startsWith("down");
  var up = (v) => v.n.airDir?.startsWith("up");
  var width3 = (j) => j.n.r + 1 - j.n.l;
  var range = (js, t, cut) => {
    let l = 0, r = 16;
    for (const j of js) {
      const s = spanAt(j.n, t, cut);
      l = max(l, s[0]);
      r = min(r, s[1]);
    }
    return [l, r, (l + r) / 2];
  };
  var compact = (js) => js.length > 0 && js.length <= 3 && js.every((v, i) => tap2(v) && (!i || v.n.l - js[i - 1].n.r <= 1.34)) && (js.length < 3 || js.at(-1).n.l - js[0].n.r < 4.7) && js.at(-1).n.r + 1 - js[0].n.l <= 9.1;
  var centre = (a) => (a[0].n.l + a.at(-1).n.r + 1) * 0.5;
  var matches = (e, js) => js.some((v) => v.n.l <= e.x && v.n.r + 1 >= e.x);
  var free = (js) => js.every((v) => !v.fixed && !v.stroke && !v.fork && !v.airSeat);
  var add = (q, k) => q[k] = (q[k] || 0) + 1;
  function taps(js, h, fix2) {
    for (const u of js) {
      fix2(u, h, "touchdown");
      u.beat = js.length > 2 ? "palm" : "join";
      u.palmAt = u.x;
    }
  }
  function reserve2(s, h, t, end, tag) {
    const a = s.airSeat ??= { owner: h, from: frame2(t), to: frame2(end), stage: tag };
    if (a.owner !== h) return;
    a.to = max(frame2(end), a.to);
    if (t === s.t) s.h = s.entry.hand = h;
  }
  function toward(rows, q, fix2, air2) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const r = rows[i], a = r.as[0], d = dir(a), t = r.t;
      if (!d || !up(a) || a.read < 125 || r.rubbingHand || r.as.some((v) => v.fixed || !up(v) || v.sustain || v.spring || dir(v) !== d)) continue;
      const start = r.as.reduce((s, v) => s + v.x, 0) / r.as.length;
      if (d * (start - 8) > -1.05) continue;
      const prev = rows[i - 1];
      const release = prev?.js.length === 2 && prev.js.every((z) => z.airSeat?.stage === "closingPair" && z.airSeat.owner === prev.js[0].airSeat.owner && abs(t - z.n.endMs) < 1.5 && matches(a, prev.js));
      const h = release ? prev.js[0].airSeat.owner : d > 0 ? "L" : "R", b = other2(h), cut = t + min(a.read, 592);
      const active = [...r.held, ...r.js.filter(rail)].filter((j2) => j2.n.endMs >= t + 105);
      if (!active.length || active.length > 4 || r.held.some((u) => !active.includes(u)) || active.some((j2) => j2.fixed || j2.fork || j2.airSeat && j2.airSeat.owner !== b || j2.stroke || j2.flow === "carry")) continue;
      const [left2, right2, x0] = range(active, t, cut);
      if (right2 - left2 < 1 || d * (x0 - start) < 1.78) continue;
      const parallel = [], head3 = [];
      for (const z of r.js) {
        if (active.includes(z)) continue;
        if (!tap2(z)) {
          head3.push(z);
          continue;
        }
        if (r.as.some((v) => z.n.l <= v.x && z.n.r + 1 >= v.x)) head3.push(z);
        else parallel.push(z);
      }
      if (head3.length && (!compact(head3) || !free(head3)) || parallel.some((v) => v.fixed || !tap2(v) || v.n.l > x0 || v.n.r + 1 < x0) || !head3.length && r.js.length === 0 && active.length > 1 && right2 - left2 > 9) continue;
      let target = null, js, extra = [];
      for (let j2 = i + 1; j2 < rows.length; j2++) {
        const u = rows[j2], gap2 = u.t - t;
        if (u.t > cut || u.rubbingHand || gap2 > 592) break;
        if (!u.js.length) {
          if (u.as.some((v) => !up(v) || dir(v) !== d) || gap2 > 70) break;
          continue;
        }
        if (gap2 < 122 || u.as.some((f) => f.spring || f.sustain || f.fixed) || !free(u.js)) break;
        js = u.js.filter((v) => !rail(v));
        extra = u.js.filter(rail);
        if (js.length ? !compact(js) && !(js.length === 1 && flick(js[0])) : extra.length !== 1) break;
        if (extra.length > 1 || js.length && extra.length && !js.some((v) => v.n.l === extra[0].n.l && v.n.r === extra[0].n.r)) break;
        if (!js.length) {
          js = extra;
          extra = [];
        }
        if (u.as.some((v) => !matches(v, js))) break;
        target = u;
        break;
      }
      if (!target) continue;
      const end = target.t, dt3 = end - t, x2 = centre(js), [lo2, hi2, y] = range(active, end, cut);
      if (active.some((j2) => j2.n.endMs < end - 3) || d * (x2 - start) < 4.2 || d * (x2 - 8) < 1 || d * (x2 - y) < 2.14 || abs(x2 - start) / dt3 > 0.079 || hi2 - lo2 < 0.91 || active.some((j2) => j2.airSeat && j2.airSeat.owner !== b)) continue;
      if (active.length > 1) {
        let pin = true;
        for (let g = t; g <= end; g += 16.65) {
          const [l, r2] = range(active, g, cut);
          if (r2 - l < 0.78) {
            pin = false;
            break;
          }
        }
        if (!pin) continue;
      }
      if (rail(js[0]) && js[0].n.endMs > cut && min(...active.map((j2) => j2.n.endMs)) > end + 100 && target.as.length) continue;
      if (flick(js[0]) && target.as.some(up)) continue;
      let finish = min(cut, end + 146, ...active.map((j2) => j2.n.endMs));
      const j = rows.indexOf(target, i + 1);
      if (rows[j + 1]?.t <= finish) finish = max(end + 24, rows[j + 1].t - 34);
      for (const v of r.as) {
        air2(v, h);
        v.guided = true;
      }
      for (const v of target.as) air2(v, h);
      for (const z of [...active, ...parallel]) reserve2(z, b, t, finish, "arrow");
      for (const z of parallel) fix2(z, b, "railJoin");
      if (head3.length) taps(head3, h, fix2);
      const lead = js[0];
      if (tap2(lead)) taps(js, h, fix2);
      else if (flick(lead)) {
        lead.flightHand = h;
        lead.fromRelay = h;
        lead.h = lead.entry.hand = h;
      } else {
        lead.h = lead.entry.hand = h;
        reserve2(lead, h, end, min(cut, end + 108, lead.n.endMs), "landing");
      }
      if (extra.length) {
        for (const z of [...extra, ...js]) reserve2(z, h, end, min(cut, end + 108, z.n.endMs > end ? z.n.endMs : end + 25), "landing");
      }
      lead.airLaunch = { k: frame2(t), x: x2, dir: d };
      add(q, "guidedLandings");
      const follow = rows[j + 1], vis = end + min(328, lead.read);
      if (active.length === 1 && compact(js) && !extra.length && follow?.t <= vis && follow.t - end >= 112 && !follow.as.length && follow.js.length === 2 && free(follow.js) && follow.js[1].n.l === follow.js[0].n.r + 1 && active[0].n.endMs >= follow.t - 1) {
        const k = follow.t, source = active[0], old = range(active, k, vis)[2];
        const held = follow.js.every((z) => z.n.kind === "hold" && z.n.endMs - k >= 96 && abs(z.n.endMs - follow.js[0].n.endMs) < 1.4);
        const band3 = follow.js.find((z) => z.n.kind === "slide"), pad = follow.js.find(tap2);
        const seam = follow.js[1].n.l;
        if (held && abs(source.n.endMs - k) < 2 && d * (seam - old) > 5.8 && abs(seam - x2) < 2.2) {
          reserve2(source, b, k - 2, k, "arrow");
          for (const v of follow.js) reserve2(v, h, k, min(v.n.endMs, k + min(v.read, 436)), "closingPair");
          add(q, "heldExit");
        } else if (band3 && pad && abs(band3.n.endMs - source.n.endMs) < 2 && band3.n.endMs > k + 82 && d * (band3.x - old) > 6.5 && abs(seam - x2) < 2.25 && width3(band3) >= 2 && width3(pad) >= 2) {
          const until = min(band3.n.endMs, k + min(430, band3.read));
          reserve2(source, b, k - 2, until, "arrow");
          reserve2(band3, h, k, until, "returnRail");
          reserve2(pad, h, k, k + 25, "returnRail");
          const rim = rows[j + 2];
          if (rim && rim.t <= until + 1 && abs(rim.t - band3.n.endMs) < 1.1 && rim.js.length === 2 && free(rim.js) && rim.js.every(flick) && rim.as.every((v) => !v.fixed && !v.sustain && !v.spring && up(v))) {
            const bounds2 = [source, band3].map((z) => range([z], rim.t, until)[2]);
            const near3 = bounds2.map((x3) => rim.js.find((u) => abs(u.x - x3) <= 2.3));
            if (near3.every(Boolean) && near3[0] !== near3[1] && abs(bounds2[0] - bounds2[1]) >= 5.2) {
              for (let a2 = 0; a2 < 2; a2++) {
                const wrist = a2 ? h : b, u = near3[a2];
                fix2(u, wrist, "railExit");
                u.groundSwipe = true;
                for (const v of rim.as) if (abs(v.x - u.x) < 3.2) air2(v, wrist);
              }
            }
          }
          add(q, "railExit");
        }
      }
      let prior = target;
      for (let k = j + 1; k < rows.length; k++) {
        const g = rows[k];
        if (extra.length || !tap2(lead) || target.as.length || g.t > cut || g.t >= min(...active.map((v2) => v2.n.endMs)) - 5 || g.as.length || g.t - prior.t < 82 || g.t - prior.t > 312 || !compact(g.js) || !free(g.js)) break;
        const [l, v, body] = range(active, g.t, cut), pos = centre(g.js);
        if (v - l < 1 || abs(pos - x2) > 2.65 || d * (pos - body) < 2) break;
        taps(g.js, h, fix2);
        for (const z of active) reserve2(z, b, t, min(cut, g.t + 97, z.n.endMs), "arrow");
        prior = g;
        add(q, "satellites");
      }
    }
  }
  function pairs(rows, q, fix2, air2) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], a = r.as[0], p = rows[i + 1];
      if (!a || a.read < 145 || r.as.length < 2 || r.as.some((v) => v.fixed || v.sustain || v.spring || !dir(v) || down(v) !== down(a)) || r.held.length || r.js.length < 2 || r.rubbingHand || !free(r.js)) continue;
      if (up(a) && p?.t < r.t + 141 || down(a) && rows[i - 1]?.t > r.t - 141) continue;
      const l = r.js.filter((j) => j.x < 8), b = r.js.filter((j) => j.x >= 8);
      if (!compact(l) || !compact(b) || centre(b) - centre(l) < 4.25) continue;
      const lx = r.as.filter((v) => matches(v, l)), rx = r.as.filter((v) => matches(v, b));
      if (!lx.length || !rx.length || lx.length + rx.length !== r.as.length || lx.some((v) => dir(v) !== dir(lx[0])) || rx.some((v) => dir(v) === dir(lx[0]))) continue;
      taps(l, "L", fix2);
      taps(b, "R", fix2);
      for (const v of lx) air2(v, "L");
      for (const v of rx) air2(v, "R");
      add(q, "airPairs");
    }
  }
  function destinations(rows, q, fix2, air2, stage2) {
    if (stage2 === "opposite") {
      pairs(rows, q, fix2, air2);
      clearFlank(rows, q, fix2);
      outerSeat(rows, q, fix2);
      sideSupport(rows, q, fix2, air2);
    } else toward(rows, q, fix2, air2);
  }
  function finishDirections(tracks, airs, info, preview) {
    if (preview < 14) return;
    const cues = /* @__PURE__ */ new Map();
    for (const v of airs) {
      const d = dir(v);
      if (!d || v.n.kind !== "air" || v.spring || !v.h) continue;
      const k = frame2(v.t), fall = down(v), key = (k * 2 + Number(fall)) * 2 + Number(v.h === "L");
      const existing = cues.get(key);
      if (existing) {
        if (existing.d !== d) existing.d = 0;
        continue;
      }
      cues.set(key, { k, d, fall, h: v.h });
    }
    const smooth6 = (x2) => {
      const t = clip2(x2, 0, 1);
      return t * t * (3 - 2 * t);
    };
    for (const h of ["L", "R"]) {
      const tr = tracks[h], otherArm = tracks[other2(h)], n = tr.n, x2 = tr.x;
      const delta = new Float32Array(n);
      for (const c of cues.values()) {
        if (c.h !== h || !c.d) continue;
        const { k, d, fall } = c, s = fall ? -1 : 1, mid12 = k + s * 12;
        if (mid12 < 2 || mid12 + 2 >= n || tr.ground[mid12] || tr.ribbon?.[mid12]) continue;
        const distance = s * d * (x2[mid12] - x2[k]);
        if (distance >= 0.89 || distance < -4.6) continue;
        const maxLen = min(21, fall ? preview : 22);
        let last = 0;
        for (let j = 3; j <= maxLen; j++) {
          const f = k + s * j;
          if (f < 1 || f >= n - 1 || tr.ground[f] || tr.ribbon?.[f]) break;
          last = j;
        }
        if (last < 12) continue;
        const effort = min(4.1, 0.99 - distance);
        for (let j = 1; j <= last; j++) {
          const i = k + s * j;
          if (tr.ground[i] || tr.ribbon?.[i]) continue;
          const arm2 = smooth6((tr.z[i] - 0.06) / 0.85);
          const w3 = smooth6(j / 11) * (j <= 12 ? 1 : smooth6((last + 1 - j) / max(1, last - 11)));
          let adjust = d * s * effort * arm2 * w3;
          const cross = tr.s * (x2[i] + adjust - otherArm.x[i]);
          if (cross < 0.68 && abs(tr.z[i] - otherArm.z[i]) < 1.05 && adjust * tr.s < 0)
            adjust *= smooth6(abs(tr.z[i] - otherArm.z[i]) / 1.1);
          if (abs(adjust) > abs(delta[i])) delta[i] = adjust;
        }
        add(info, "directedArcs");
      }
      for (let k = 1; k < n; k++) if (delta[k]) {
        const a = sign2(delta[k]), last = a * delta[k - 1];
        delta[k] = a * min(abs(delta[k]), max(0, last) + 0.235);
      }
      for (let k = n - 2; k >= 0; k--) if (delta[k]) {
        const a = sign2(delta[k]), next = a * delta[k + 1];
        delta[k] = a * min(abs(delta[k]), max(0, next) + 0.235);
      }
      for (let k = 0; k < n; k++) if (delta[k] && !tr.ground[k] && !tr.ribbon?.[k])
        x2[k] = clip2(x2[k] + delta[k], 0.55, 15.45);
    }
  }
  function clearFlank(rows, q, fix2) {
    for (const r of rows) {
      if (r.held.length !== 1 || r.as.length || r.js.length !== 1) continue;
      const a = r.js[0], s = r.held[0], t = a.t;
      if (!flick(a) || a.fixed || a.stroke || width3(a) < 11 || s.n.kind !== "slide" || s.fixed || s.airSeat || s.n.endMs - t < 87 || s.t + 90 > t || a.read < 112 || !s.n.nodes?.length) continue;
      const points = s.n.nodes.filter((v2) => v2.ms >= t - 77 && v2.ms <= t + 88);
      if (points.length < 6) continue;
      const l = min(...points.map((p) => p.l)), v = max(...points.map((p) => p.r + 1)), x2 = (l + v) * 0.5;
      if (abs(x2 - 8) > 2.1 || v - l > 5.75) continue;
      const other6 = s.h, b = other6 === "L" ? "R" : "L", d = b === "L" ? -1 : 1;
      const dist = d < 0 ? l - a.n.l : a.n.r + 1 - v;
      if (dist < 4.25) continue;
      reserve2(s, other6, t, t + 71, "ripple");
      s.airSeat.centre = x2;
      fix2(a, b, "clearSwipe");
      a.exitPair = true;
      a.coast = { from: x2 + d * 3.48, dx: d * 2.68, leader: true };
      add(q, "clearSwipe");
    }
  }
  function outerSeat(rows, q, fix2) {
    for (let i = 0; i + 2 < rows.length; i++) {
      const r = rows[i], s = r.js[0], base = r.held[0];
      if (!s || r.js.length !== 1 || r.held.length !== 1 || r.as.length || s.n.kind !== "slide" || s.airSeat || s.fixed || base.n.kind !== "hold" || width3(base) < 15.8 || base.fixed || base.airSeat || width3(s) < 3.8 || abs(s.x - 8) < 4.2 || s.read < 148 || s.n.endMs - r.t < 205) continue;
      const t = s.t, end = min(s.n.endMs, base.n.endMs), d = sign2(s.x - 8), b = side2(s.x);
      const left2 = rows[i + 1], next = rows[i + 2], cut = t + min(s.read, 352);
      if (next.t > cut || left2.t - t > 126 || next.t - left2.t > 104 || next.t >= end || [left2, next].some((r2) => r2.js.length !== 1 || !tap2(r2.js[0]) || r2.js[0].fixed || r2.as.length)) continue;
      if (d * (s.x - left2.js[0].x) < 2.85 || d * (left2.js[0].x - next.js[0].x) < 1.25) continue;
      let stop = t;
      for (let y = i + 1; y < rows.length; y++) {
        const u = rows[y], a = u.js[0];
        if (u.t > end - 6 || u.t - stop > 138 || u.js.length !== 1 || u.as.length || !tap2(a) || a.fixed || d * (s.x - a.x) < 2.8 || u.held.length !== 2 || a.stroke) break;
        const safe = spanAt(s.n, u.t, u.t + a.read);
        if (s.x < safe[0] + 0.44 || s.x >= safe[1] - 0.44) break;
        taps([a], other2(b), fix2);
        stop = u.t;
      }
      if (stop > t) {
        for (const z of [base, s]) {
          reserve2(z, b, t, min(stop + 86, end), "margin");
          z.airSeat.centre = s.x;
        }
        add(q, "outerLanes");
      }
    }
  }
  function sideSupport(rows, q, fix2, air2) {
    for (const r of rows) {
      if (r.held.length < 3 || !r.js.length || r.as.length > 5 || r.rubbingHand) continue;
      const a = r.held[0];
      if (a.read === Infinity || a.n.kind !== "slide" || width3(a) < 6.7 || abs(a.x - 8) < 3.2 || r.held.some((j) => j.n.kind !== "slide" || j.t !== a.t || j.n.l !== a.n.l || j.n.r !== a.n.r) || r.js.some((j) => j.stroke || j.fixed || j.airSeat) || r.as.some((v) => v.spring || v.fixed)) continue;
      const h = other2(side2(a.x)), d = h === "L" ? -1 : 1;
      const s = r.js[0];
      if (flick(s) && width3(s) >= 11 && r.js.length === 1) {
        fix2(s, h, "clearSwipe");
        s.exitPair = true;
        s.coast = { from: 8 + d * 2.18, dx: d * 2.66, leader: true };
      } else if (compact(r.js) && d * (centre(r.js) - 8) > 1.2) taps(r.js, h, fix2);
      else continue;
      for (const v of r.as) air2(v, h);
      add(q, "sideSupport");
    }
  }

  // runtime/v2/air-roles.mjs
  var { abs: abs2, max: max2, min: min2 } = Math;
  var clamp6 = (x2, a, b) => min2(b, max2(a, x2));
  var frame3 = (t) => Math.floor(t * 0.12 + 1e-6);
  var other3 = (h) => h === "L" ? "R" : "L";
  var side3 = (x2) => x2 < 8 ? "L" : "R";
  var tap3 = (j) => j?.n.kind === "tap";
  var flick2 = (j) => j?.n.kind === "flick";
  var bar = (j) => j?.n.kind === "slide" || j?.n.kind === "hold";
  var w = (j) => j.n.r + 1 - j.n.l;
  var direction = (v) => v.n.airDir?.endsWith("left") ? -1 : v.n.airDir?.endsWith("right") ? 1 : 0;
  var dir2 = (h) => h === "L" ? 1 : -1;
  var up2 = (v) => v.n.airDir?.startsWith("up");
  var down2 = (v) => v.n.airDir?.startsWith("down");
  var band = (js) => [min2(...js.map((j) => j.n.l)), max2(...js.map((j) => j.n.r + 1))];
  var centre2 = (js) => {
    const [l, r] = band(js);
    return (l + r) * 0.5;
  };
  var same2 = (a, b) => a.n.l === b.n.l && a.n.r === b.n.r;
  var add2 = (q, k) => q[k] = (q[k] ?? 0) + 1;
  var simple2 = (js, r) => js.length && js.length <= 3 && !r.rubbingHand && js.every((a, i) => tap3(a) && !a.fixed && (!i || a.n.l - js[i - 1].n.r <= 1.35)) && (js.length < 3 || js[2].n.l - js[0].n.r < 4.6) && band(js)[1] - band(js)[0] <= 9;
  function beat2(js, h, name, fix2) {
    for (const j of js) {
      fix2(j, h, name);
      j.beat = js.length > 2 ? "palm" : "join";
      j.palmAt = j.x;
    }
  }
  function alternating(rows, q, fix2) {
    const points = rows.map((r) => {
      if (r.as.length || r.held.length || !simple2(r.js, r)) return null;
      const [l, b] = band(r.js);
      return { t: r.t, x: (l + b) / 2, l, b, js: r.js };
    });
    let live = null;
    const equal = (a, b) => a && b && abs2(a.l - b.l) < 0.42 && abs2(a.b - b.b) < 0.42 && a.js.length === b.js.length;
    for (let i = 0; i < rows.length; i++) {
      const a = points[i];
      if (!a) {
        live = null;
        continue;
      }
      if (live && rows[i + 1]?.t - a.t < min2(a.js[0].read, live.dt * 0.71)) live = null;
      if (live && abs2(a.t - live.last - live.dt) < 2.1) {
        const anchor = (i - live.start & 1) === 0;
        if (anchor ? equal(a, live.a) : abs2(a.x - live.a.x) >= 2.45 && (a.l >= live.a.b - 0.2 || a.b <= live.a.l + 0.2)) {
          const hand = anchor ? live.h : other3(live.h);
          beat2(a.js, hand, "brickRun", fix2);
          live.last = a.t;
          if (!anchor && dir2(hand) * (a.x - live.a.x) > 2.45) add2(q, "crossBrick");
          continue;
        }
      }
      live = null;
      if (a.js.length < 2 || abs2(a.x - 8) < 1 || abs2(a.x - 8) > 4.4) continue;
      const cut = a.t + min2(a.js[0].read, 415), b = points[i + 1], c = points[i + 2], d = points[i + 3], e = points[i + 4];
      if (!b || !c || !d || !e || e.t > cut || !equal(a, c) || !equal(a, e)) continue;
      const dt3 = b.t - a.t;
      if (dt3 < 48 || dt3 > 123 || [c, d, e].some((u, k) => abs2(u.t - a.t - (k + 2) * dt3) > 2.2)) continue;
      const span = [b, d], f = points[i + 5];
      if (f && f.t <= cut && abs2(f.t - a.t - 5 * dt3) < 2) span.push(f);
      if (!span.some((u) => u.b <= a.l + 0.2 && u.x < a.x - 2.45) || !span.some((u) => u.l >= a.b - 0.2 && u.x > a.x + 2.45)) continue;
      if (span.some((u) => u.x < a.x ? u.b > a.l + 0.2 : u.l < a.b - 0.2)) continue;
      const h = side3(a.x);
      const pre = points[i - 1];
      if (pre && equal(pre, b) && pre.js.every((j) => !j.fixed) && abs2(a.t - pre.t - dt3) < 1.75 && e.t - pre.t <= pre.js[0].read && pre.js.length === 1 && pre.js[0].n.isEx) beat2(pre.js, other3(h), "brickRun", fix2);
      live = { a, h, start: i, last: a.t, dt: dt3 };
      beat2(a.js, h, "brickRun", fix2);
      add2(q, "brickPattern");
    }
  }
  function seat(s, h, from, until, stage2) {
    const a = s.airSeat ??= { owner: h, from: frame3(from), to: frame3(until), stage: stage2 };
    a.to = max2(a.to, frame3(until));
  }
  function fliers(r, js) {
    const [l, b] = band(js);
    return r.as.length && r.as.every((v) => !v.sustain && !v.fixed && !v.spring && v.x >= l - 0.45 && v.x <= b + 0.45) && (r.as.every(up2) || r.as.every(down2));
  }
  function rhythmRails(rows, q, fix2, air2) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.rubbingHand || r.held.length) continue;
      const rails = r.js.filter(bar);
      if (rails.length !== 1) continue;
      const s = rails[0], t = r.t, cut = t + min2(s.read, 535);
      if (s.fixed || s.airSeat || s.fork || s.n.endMs - t < 155 || w(s) < 1.6 || w(s) > 10 || s.read < 120) continue;
      const first = r.js.filter((j) => j !== s);
      let h = s.x === 8 ? null : side3(s.x), start, prevX = 0, prev = null, accepted = false;
      if (first.length) {
        if (!simple2(first, r) || abs2(centre2(first) - s.x) < 2.66 || r.as.length && !fliers(r, first)) continue;
        h = centre2(first) < s.x ? "R" : "L";
        if (r.as.length) start = { r, js: first, x: centre2(first) };
      } else if (r.as.length) continue;
      if (!h) continue;
      const b = other3(h), d = dir2(b);
      const batch = [];
      let last = t;
      for (let j = i + 1; j < rows.length; j++) {
        const p = rows[j], u = p.t;
        if (u >= s.n.endMs - 3 || !accepted && u > cut || p.held.some((v2) => v2 !== s) || u - last > 570) break;
        const js = p.js;
        if (!simple2(js, p) || js.some((v2) => v2.airSeat) || p.as.length && !fliers(p, js)) break;
        const x2 = centre2(js), limit = accepted ? u + min2(320, js[0].read) : cut;
        const [l, v] = spanAt(s.n, u, limit), cover = (l + v) / 2;
        const distance = abs2(cover - x2);
        if (distance < 2.15 || u - last < 101 || distance / (u - last) > 0.106) break;
        const rev = d * (x2 - cover) > 2.2;
        if (!accepted && !start && (!p.as.length || !rev || abs2(s.x - cover) < 2.1)) break;
        if (!accepted && (!start && first.length || start && u - t < 137)) break;
        if (!accepted && start && !p.as.length && (!rev || abs2(s.x - cover) < 3)) break;
        if (!accepted && start && p.as.length && (!rev && abs2(s.x - cover) < 2.4) && u - t < 162) break;
        if (!accepted && p.as.some(down2) && !start) break;
        if (!accepted) {
          if (!start && first.length) break;
          if (start) batch.push(start);
          s.h = s.entry.hand = h;
          s.flowSupport = true;
          accepted = true;
          add2(q, "airRails");
        }
        batch.push({ r: p, js, x: x2 });
        last = u;
        if (rev) add2(q, "railCrossPulses");
        if (!js[0].read || js[0].read < 105) break;
      }
      if (!accepted) continue;
      const horizon = last + min2(402, batch.at(-1).js[0].read);
      let until = min2(s.n.endMs, horizon);
      for (let j = i + 1; j < rows.length && rows[j].t < until - 3; j++) {
        if (rows[j].t > last + 0.1) {
          until = max2(last + 22, rows[j].t - 82);
          break;
        }
      }
      for (const z of batch) {
        const { r: p, js, x: x2 } = z;
        beat2(js, b, "airBeat", fix2);
        for (const v of p.as) air2(v, b);
        if (prev?.r.as.some(up2) && p.t - prev.r.t <= min2(475, prev.js[0].read) && abs2(x2 - prev.x) > 2.5) {
          js[0].airLaunch = { k: frame3(prev.r.t), x: x2, dir: Math.sign(x2 - prev.x) };
        }
        prev = z;
        prevX = x2;
      }
      seat(s, h, t, until, "rhythm");
      if (s.n.endMs <= horizon && until >= s.n.endMs - 1) {
        for (let j = i + 1; j < rows.length && rows[j].t <= s.n.endMs + 2; j++) {
          const v = rows[j];
          if (abs2(v.t - s.n.endMs) > 2 || v.js.length !== 2 || v.as.length || v.js.some((x2) => x2.fixed || !tap3(x2) && !flick2(x2))) continue;
          const target = midpoint(spanAt(s.n, s.n.endMs, horizon));
          const [near3, far] = [...v.js].sort((u, z) => abs2(target - u.x) - abs2(target - z.x));
          if (abs2(near3.x - target) > 4.1 || abs2(near3.x - far.x) < 4.8 || !tap3(far)) continue;
          beat2([far], b, "airBeat", fix2);
          fix2(near3, h, "railExit");
          if (flick2(near3)) {
            const d2 = Math.sign(near3.x - target) || dir2(h);
            near3.coast = { from: clamp6(target, near3.n.l + 0.55, near3.n.r + 0.45), dx: d2 * 2.22, leader: true };
            near3.exitPair = true;
          } else {
            near3.beat = "join";
            near3.palmAt = clamp6(target, near3.n.l + 0.82, near3.n.r + 0.18);
          }
        }
      }
    }
  }
  function transfers(rows, q, fix2, air2) {
    for (let i = 0; i < rows.length - 1; i++) {
      const r = rows[i], a = r.as[0], p = rows[i + 1];
      if (!a || !up2(a) || a.fixed || a.spring || r.rubbingHand || !p.as.length) continue;
      const d = direction(a), h = d > 0 ? "L" : "R", b = other3(h), dt3 = p.t - r.t;
      if (!d || dt3 < 129 || dt3 > min2(554, a.read) || d * (a.x - 8) > -1.6 || r.as.some((v) => v.fixed || v.sustain || v.spring || !up2(v) || direction(v) !== d) || p.as.some((v) => v.fixed || v.sustain || v.spring || !down2(v) || d * (v.x - 8) < 1.55)) continue;
      const s = r.js.find((j) => j.n.kind === "slide" && abs2(j.n.endMs - p.t) < 5);
      if (!s || s.airSeat || s.fixed || r.held.length || r.js.some((j) => j.fixed) || p.js.some((j) => j.fixed) || p.held.some((j) => j !== s)) continue;
      const before = r.js.filter((j) => j !== s && !same2(s, j)), after = p.js.filter((j) => !bar(j));
      if (before.length && (!simple2(before, r) || abs2(centre2(before) - a.x) > 2.2) || r.js.some((j) => j !== s && same2(j, s) && !tap3(j))) continue;
      if (!after.length || !(simple2(after, p) || after.length === 1 && flick2(after[0])) || d * (centre2(after) - a.x) < 4.25 || abs2(centre2(after) - p.as[0].x) > 3.15) continue;
      const end = spanAt(s.n, p.t, p.t + 0.1);
      if (d * (centre2(after) - midpoint(end)) < 2.35) continue;
      const next = p.js.filter(bar);
      if (next.some((j) => !after.some((v) => same2(v, j)))) continue;
      seat(s, b, r.t, p.t, "zip");
      s.h = s.entry.hand = b;
      for (const j of r.js) if (j !== s && same2(j, s)) {
        seat(j, b, r.t, p.t, "zip");
        fix2(j, b, "airJoin");
      }
      if (before.length) beat2(before, h, "airBeat", fix2);
      for (const v of [...r.as, ...p.as]) air2(v, h);
      if (flick2(after[0])) {
        after[0].fromRelay = h;
        after[0].flightHand = h;
      } else beat2(after, h, "airBeat", fix2);
      for (const u of next) {
        u.h = u.entry.hand = h;
        seat(u, h, p.t, min2(u.n.endMs, p.t + 184), "receive");
        for (const v of after) seat(v, h, p.t, p.t + 24, "receive");
      }
      after[0].airLaunch = { k: frame3(r.t), x: centre2(after), dir: d };
      add2(q, "airTransfers");
    }
  }
  var midpoint = (band3) => (band3[0] + band3[1]) / 2;
  function planAirRoles(rows, q, fix2, air2) {
    transfers(rows, q, fix2, air2);
    rhythmRails(rows, q, fix2, air2);
    alternating(rows, q, fix2);
  }
  function airSeats(cells, L, R, k, info) {
    const active = (c) => c.j.airSeat && k >= c.j.airSeat.from && k <= c.j.airSeat.to;
    const main = cells.filter(active);
    if (!main.length) return false;
    const owner = main[0].j.airSeat.owner;
    const rest = cells.filter((c) => !active(c));
    if (main.some((c) => c.j.airSeat.owner !== owner)) {
      if (rest.length) return false;
      const u = main.filter((c) => c.j.airSeat.owner === "L"), v = main.filter((c) => c.j.airSeat.owner === "R");
      if (!u.length || !v.length) return false;
      const a = L.slots[k], b = R.slots[k];
      const okL = airSeats(u, L, R, k, info), left2 = L.slots[k];
      L.slots[k] = a;
      R.slots[k] = b;
      const okR = okL && airSeats(v, L, R, k, info);
      if (okR) {
        L.slots[k] = left2;
        return true;
      }
      for (const c of main) {
        delete c.sheet;
        delete c.locked;
      }
      L.slots[k] = a;
      R.slots[k] = b;
      return false;
    }
    if (rest.some((c) => !c.j.fixed || c.j.fixed === owner)) return false;
    const barLive = main.some((c) => c.bar);
    const bounds2 = main.filter((c) => c.on || c.bar || !barLive).map((c) => spanAt(c.j.n, k / 0.12, k / 0.12 + c.j.read));
    const lo2 = max2(0.15, ...bounds2.map((a) => a[0])), hi2 = min2(15.85, ...bounds2.map((a) => a[1]));
    const seam = main.length >= 2 && main.some((c) => c.kind === "tap" && c.on || c.j.airSeat.stage === "closingPair") && lo2 - hi2 < 0.06;
    if (hi2 - lo2 < 0.66 && !seam) return false;
    let x2 = midpoint([lo2, hi2]), s = owner === "L" ? -1 : 1;
    const ref = main.find((c) => c.j.n.kind === "slide")?.j;
    if (ref && hi2 - lo2 >= 1.45) {
      const t = k / 0.12, cut = t + ref.read;
      let low = lo2 + 0.334, high = hi2 - 0.334, mean2 = x2 * 2, mass = 2;
      const back = (owner === "L" ? L : R).slots[k - 1]?.find((c) => c.j === ref && c.sheet);
      for (let f = 1; f <= 11; f++) {
        const ms2 = (k + f) / 0.12;
        if (ms2 > cut || ms2 > ref.n.endMs) break;
        const [l, r] = spanAt(ref.n, ms2, cut);
        const weight = (12 - f) / 17;
        mean2 += weight * (l + r) * 0.5;
        mass += weight;
        low = max2(low, l + 0.335 - f * 0.84);
        high = min2(high, r - 0.335 + f * 0.84);
      }
      if (back) {
        const a = max2(low, back.x - 0.93), b = min2(high, back.x + 0.93);
        if (a <= b) {
          low = a;
          high = b;
        }
      }
      x2 = clamp6(low <= high ? clamp6(0.35 * x2 + 0.65 * mean2 / mass, low, high) : midpoint([low, high]), lo2 + 0.334, hi2 - 0.334);
    }
    if (main[0].j.airSeat.centre != null) {
      const a = main[0].j.airSeat;
      x2 = a.stage === "ripple" ? a.centre : clamp6(a.centre, lo2 + 0.32, hi2 - 0.32);
    }
    const sheet = { mode: "glide", ds: [2, 3], dots: [x2 - s * 0.254, x2 + s * 0.254], deck: 0.67, rigid: true, drive: 0.155 };
    for (const c of main) {
      c.sheet = sheet;
      c.locked = owner;
      c.x = x2;
      c.l = x2 - 0.26;
      c.r = x2 + 0.26;
    }
    L.slots[k] = owner === "L" ? main : rest;
    R.slots[k] = owner === "R" ? main : rest;
    info.seatFrames = (info.seatFrames ?? 0) + 1;
    return true;
  }
  function blindFans(cells, L, R, k, info) {
    const first = cells[0], t = k / 0.12;
    if (cells.length < 4 || first.j.read === Infinity || first.j.read < 100 || L.holdArm[k] || R.holdArm[k] || cells.some((c) => c.kind !== "slide" || c.j.stroke || c.j.fixed || c.j.airSeat || c.wave || c.j.flow || c.j.t !== first.j.t || c.j.n.r - c.j.n.l < 1 || c.j.n.r - c.j.n.l >= 8)) return false;
    const groups2 = [[], []];
    const xs = [];
    for (const c of cells) {
      const n = c.j.n, h = c.j.x < 8 ? 0 : 1;
      if (t <= c.j.t + 80 && n.endMs < c.j.t + min2(270, c.j.read)) return false;
      const [l, r] = spanAt(n, t, t + c.j.read);
      if (r - l < 1.68) return false;
      groups2[h].push(c);
      xs.push([l, r, h]);
    }
    if (groups2.some((g) => g.length < 2) || groups2.some((g) => g.length > 6)) return false;
    if (cells.length < 6 && !groups2.every((g) => g.some((c, i) => g.some((b, j) => j !== i && b.j.n.l === c.j.n.l && b.j.n.r === c.j.n.r)))) return false;
    const proposed = [];
    for (let h = 0; h < 2; h++) {
      const tr = h ? R : L, s = tr.s, list = groups2[h], side7 = xs.filter((a2) => a2[2] === h);
      const wide = side7.some(([l, r]) => r - l < 2.8);
      const a = side7.map(([l, r]) => h ? [16 - r, 16 - l] : [l, r]);
      const lo2 = max2(...a.map(([l]) => l + 0.06 - 2.665)), hi2 = min2(...a.map(([, r]) => r - 0.06 + 1.81));
      const age = t - first.j.t;
      const closing = wide && cells.length >= 6 && xs.some(([l, r, j]) => j === 0 && l > 6.24);
      const spread = 3.74 + 0.91 * clamp6((age - 32) / 174, 0, 1);
      const visible = a.reduce((sum, p) => sum + (p[0] + p[1]) * 0.5, 0) / a.length;
      const origin2 = h ? 16 - list[0].j.x : list[0].j.x;
      const narrow = !wide && origin2 >= 5.1 && list.every((c) => c.j.n.r - c.j.n.l <= 3);
      const fanning = wide && cells.length >= 6 && list.some((c) => {
        let seen = 0, overlap = false;
        for (const p of c.j.n.nodes ?? []) {
          if (p.ms > t + c.j.read) break;
          if (p.ms <= t) {
            seen++;
            overlap = (p.l + p.r + 1) / 2 === 8;
          }
        }
        return seen > 1 && overlap;
      });
      const drift = clamp6((age - 290) / 5100, 0, 1);
      const ease3 = drift * drift * (3 - 2 * drift);
      const desired = narrow ? min2(visible - 0.2, origin2 - 0.52 - 2.88 * ease3) : min2(4.05, visible);
      const goal = closing ? clamp6(fanning ? min2(spread, hi2) : spread, 3.61, 4.65) : narrow ? clamp6(desired, 2.12, 6.12) : clamp6(desired, lo2, hi2);
      if (!closing && hi2 < lo2 || goal < 2.08 || goal > 6.32) return false;
      const wrist = h ? 16 - goal : goal;
      const offsets2 = narrow ? [-1.66, -0.6, 0.52, 1.57] : [-2.665, -1.56, -0.36, 0.735, 1.81];
      const dots = offsets2.map((u) => wrist + s * u);
      if (!closing && !narrow && side7.some(([l, r]) => !dots.some((x2) => x2 >= l && x2 < r))) return false;
      const sheet = {
        mode: "spread",
        ds: narrow ? [1, 2, 3, 4] : [0, 1, 2, 3, 4],
        dots,
        rigid: true,
        fanDrift: 0.105 * clamp6((age - 150) / 230, 0, 1) * Math.sin(age * 64e-4),
        heldUnit: list[0].j.n.id + 1
      };
      proposed.push({ sheet, wrist, tr, list });
    }
    for (const { sheet, wrist, tr, list } of proposed) {
      tr.slots[k] = list;
      for (const c of list) {
        c.sheet = sheet;
        c.locked = tr.h;
        c.x = wrist;
        c.l = wrist - 0.46;
        c.r = wrist + 0.46;
      }
    }
    add2(info, "openFanFrames");
    return true;
  }
  function parallelSide(cells, L, R, k, info) {
    if (cells.length < 3) return false;
    const f = cells.find((c) => c.kind === "slide" && c.j.read !== Infinity && c.j.read >= 110 && c.j.n.r + 1 - c.j.n.l >= 6.7 && abs2(c.j.x - 8) >= 3.2);
    if (!f || f.j.t + min2(250, f.j.read) > f.j.n.endMs) return false;
    const layer = cells.filter((c) => c.kind === "slide" && same2(c.j, f.j) && c.j.t === f.j.t && !c.j.fixed && !c.j.airSeat);
    if (layer.length < 3 || layer.length > 8 || layer.some((c) => c.wave)) return false;
    const h = side3(f.j.x), tr = h === "R" ? R : L, u = h === "R" ? L : R, d = tr.s;
    const rest = cells.filter((c) => !layer.includes(c));
    if (tr.holdArm[k] || rest.some((c) => c.bar || c.j.fixed === h || d * (c.j.x - 8) > 1.77)) return false;
    if (rest.some((c) => c.flick && !c.j.exitPair && c.j.n.r - c.j.n.l > 11)) return false;
    const t = k / 0.12;
    const spans = layer.map((c) => spanAt(c.j.n, t, t + f.j.read));
    const inner = min2(...spans.map((a) => d < 0 ? 16 - a[1] : a[0])), outer = max2(...spans.map((a) => d < 0 ? 16 - a[0] : a[1]));
    if (inner < 6.45 || outer < 13.15) return false;
    const centre5 = clamp6(outer - 1.95, 11.48, 13.66), px = d < 0 ? 16 - centre5 : centre5;
    const dots = [-2.43, -1.53, -0.64, 0.37, 1.375].map((x2) => px + d * x2);
    if (spans.some(([l, r]) => !dots.some((x2) => x2 >= l && x2 < r))) return false;
    const sheet = { mode: "spread", ds: [0, 1, 2, 3, 4], dots, rigid: true, fanDrift: 0.096 * Math.sin((t - f.j.t) * 64e-4) };
    for (const c of layer) {
      c.sheet = sheet;
      c.locked = h;
      c.x = px;
      c.l = px - 0.75;
      c.r = px + 0.75;
    }
    tr.slots[k] = layer;
    u.slots[k] = rest;
    add2(info, "halfDeckFrames");
    return true;
  }

  // runtime/v2/rapid-brush.mjs
  var { abs: abs3, min: min3, max: max3 } = Math;
  var other4 = (h) => h === "L" ? "R" : "L";
  var home = (x2) => x2 < 8 ? "L" : "R";
  var flick3 = (j) => j?.n.kind === "flick";
  var tap4 = (j) => j?.n.kind === "tap";
  var hold = (j) => j?.n.kind === "hold";
  var w2 = (j) => j.n.r + 1 - j.n.l;
  var frame4 = (t) => Math.floor(t * 0.12 + 1e-6);
  var mid3 = (a, b) => (a + b) * 0.5;
  var clamp7 = (x2, a, b) => max3(a, min3(b, x2));
  var single = (r) => r?.js.length === 1 ? r.js[0] : null;
  var up3 = (v) => v.n.airDir?.startsWith("up");
  var down3 = (v) => v.n.airDir?.startsWith("down");
  var gap = (a, b) => abs3(b.x - a.x) - (w2(a) + w2(b)) * 0.5;
  var clean = (r) => r && !r.held.length && !r.rubbingHand;
  var open = (j) => j && !j.fixed && !j.precision && !j.n.mine;
  var adjacent = (a, b) => abs3(gap(a, b)) < 0.28 && abs3(a.x - b.x) > 0.55;
  var alpha = (j, x2, margin = 0.44) => clamp7(x2, j.n.l + min3(margin, w2(j) / 2), j.n.r + 1 - min3(margin, w2(j) / 2));
  var unit2 = (a, b) => Math.sign(b.x - a.x);
  var compatible = (j, h) => !j.fixed || j.fixed === h;
  var eventGap = (gap2, dt3) => abs3(gap2 - dt3) <= max3(1.45, dt3 * 0.095);
  var dial = (q, k) => q[k] = (q[k] ?? 0) + 1;
  function curve(path, m, last = null) {
    const nodes = last ? path.concat(last) : path;
    let a = nodes.map((j) => j.x);
    for (let it = 0; it < 2; it++) a = a.map((x2, i) => {
      const p = a[i - 1], n2 = a[i + 1], j = nodes[i];
      if (p == null || n2 == null) return alpha(j, x2 + 0.22 * ((n2 ?? p) - x2));
      const bend = (p - x2) * (n2 - x2) > 0;
      return alpha(j, x2 + (p + n2 - 2 * x2) * (bend ? 0.049 : 0.15));
    });
    m.nodes = a;
    m.coupled = true;
    m.endAt = last?.t;
    const n = path.length;
    if (!last && flick3(path.at(-1))) {
      const dir3 = Math.sign(a[n - 1] - a[n - 2]);
      a[n - 1] = alpha(path.at(-1), a[n - 1] - dir3 * 0.34);
      m.roll = dir3;
    }
  }
  function gates(rows, q, seq, stroke2, fix2, air2) {
    for (let i = 0; i + 3 < rows.length; i++) {
      const g = rows[i], z = rows[i + 1], first = single(z);
      if (!clean(g) || !flick3(first) || !open(first) || !clean(z) || !g.js.length || g.js.length > 2 || !g.js.every(tap4) || !g.js.some((j2) => j2.n.isEx) && !g.as.length || g.as.some((v) => v.spring || v.sustain)) continue;
      const dt3 = z.t - g.t, cut = g.t + min3(372, first.read);
      if (dt3 < 16 || dt3 > 81 || z.t > cut) continue;
      const line = [];
      let p = z, j = i + 1;
      while (p && p.t <= cut && clean(p) && !p.as.length && flick3(single(p)) && open(single(p)) && eventGap(p.t - rows[j - 1].t, dt3) && line.length < 14) {
        const u = single(p);
        if (line.length && (!adjacent(line.at(-1), u) || abs3(u.x - line.at(-1).x) > 5.8)) break;
        line.push(u);
        p = rows[++j];
      }
      if (line.length < 2 || !p || p.t > cut || !eventGap(p.t - line.at(-1).t, dt3) || !clean(p)) continue;
      const dir3 = unit2(line[0], line[1]), end = line.at(-1);
      const starts = g.js.filter((a2) => open(a2) && (adjacent(a2, first) && unit2(a2, first) === dir3 || w2(a2) >= 13 && g.js.length === 1 && abs3(first.x - 8) > 1.3));
      if (starts.length !== 1) continue;
      const a = starts[0], mate = g.js.find((b2) => b2 !== a);
      if (mate && (abs3(a.x - mate.x) < 5.6 || !mate.n.isEx && !g.as.length || a.n.l <= mate.n.r && mate.n.l <= a.n.r)) continue;
      const side7 = dir3 === 1 ? "L" : "R";
      const turns = line.slice(1).reduce((n, b2, k) => n + +(unit2(line[k], b2) !== dir3), 0);
      const through = !turns && dir3 * (end.x - 8) > 1.2 && dir3 * (a.x - 8) < -2.4;
      const exits = p.js.filter((b2) => (tap4(b2) || b2.n.kind === "slide") && ((!turns ? dir3 : -dir3) * (b2.x - end.x) > 0.4 && gap(b2, end) <= 0.31 || w2(b2) >= 12 || through && w2(b2) >= 6 && (b2.x - 8) * dir3 >= 3 && gap(b2, end) < 0));
      const exit = exits.length === 1 ? exits[0] : null;
      if (!exit || through && (!mate || !p.js.some((b2) => tap4(b2) && b2 !== exit && abs3(b2.x - exit.x) >= 5.4)) || !through && (!turns || abs3(end.x - first.x) > 2.7 || abs3(exit.x - a.x) > 3.65 && w2(exit) < 12)) continue;
      const prior = single(rows[i - 1]), before = single(rows[i - 2]);
      const relay = through && !g.as.length && flick3(prior) && flick3(before) && unit2(before, prior) === dir3 && dir3 * (prior.x - a.x) > 6 && a.t - prior.t < 82;
      const h = a.fromGate ?? (relay ? other4(side7) : side7), b = other4(h);
      if (!compatible(exit, h) || mate && !compatible(mate, b) || g.as.some((v) => !compatible(v, down3(v) && through ? h : b))) continue;
      if (through && g.as.some((v) => up3(v) && abs3(v.x - mate.x) > w2(mate) * 0.5 + 1 || down3(v) && abs3(v.x - a.x) > w2(a) * 0.5 + 1)) continue;
      const path = [a, ...line], nxt = rows[j + 1];
      const answer = nxt?.t <= cut && flick3(single(nxt)) && adjacent(exit, single(nxt)) && unit2(exit, single(nxt)) === -dir3 && eventGap(nxt.t - p.t, dt3);
      if (through) {
        const left2 = p.js.find((u) => u !== exit && tap4(u));
        if (!left2 || !compatible(left2, b) || p.js.length !== 2) continue;
        left2.fromGate = b;
        if (answer) exit.fromGate = h;
        else path.push(exit);
      }
      const m = stroke2(path, h, through ? "flyAcross" : "edgeReturn", seq, q);
      curve(path, m, through && !answer ? null : exit);
      if (!through || answer) end.releaseAt = exit.t;
      else {
        exit.gateEnd = true;
        const dir4 = unit2(a, first), right2 = exit.x;
        m.nodes[m.nodes.length - 1] = alpha(exit, end.x + dir4 * min3((w2(end) + w2(exit)) / 2, 3.35));
        if ((m.nodes.at(-1) - m.nodes[0]) * dir4 < 7.6) m.nodes[m.nodes.length - 1] = right2;
      }
      for (const v of g.as) air2(v, down3(v) && through ? h : b);
      if (!through && w2(a) >= 12) m.nodes[0] = alpha(a, first.x - dir3 * 2.12);
      if (!through && w2(exit) >= 12) m.nodes[m.nodes.length - 1] = alpha(exit, end.x - dir3 * 2.12);
      if (mate && !mate.fixed) {
        fix2(mate, b, "bridgeBeat");
        mate.beat = "join";
        mate.palmAt = mate.x;
      }
      if (through) {
        const next = p.js.find((z2) => z2 !== exit);
        next.airLaunch = { k: frame4(g.t), x: next.x, dir: -dir3 };
        for (const v of p.as) if (!v.sustain && abs3(v.x - next.x) < w2(next) * 0.5 + 0.35) air2(v, b);
      }
      i = j - 1;
    }
    for (const r of rows) for (const j of r.js) if (j.fromGate && !j.fixed) {
      fix2(j, j.fromGate, "bridgeBeat");
      j.beat = "join";
      j.palmAt = j.x;
    }
  }
  function shortFans(rows, q, seq, stroke2, fix2, air2) {
    const short = (j) => hold(j) && open(j) && j.n.endMs - j.t <= 94 && w2(j) <= 4;
    for (let i = 0; i + 2 < rows.length; i++) {
      const r = rows[i], a = r.js.find(short);
      if (!a || r.js.length > 2 || r.held.some((j) => j.n.endMs > r.t + 10 && !j.stroke?.shortFan) || r.rubbingHand) continue;
      const cut = a.t + min3(a.read, 260), path = [a], skies = [], extras = r.js.filter((z) => z !== a);
      let d = 0, dt3 = 0, tail = null;
      for (let j = i + 1; j < rows.length; j++) {
        const p = path.at(-1), b2 = rows[j], g = b2.t - p.t;
        if (b2.t > cut || g > 46 || b2.rubbingHand || b2.held.some((k) => !path.includes(k) && !k.stroke?.shortFan)) break;
        if (!b2.js.length) {
          skies.push(...b2.as);
          continue;
        }
        if (g < 10 || dt3 && !eventGap(g, dt3)) break;
        const cand = b2.js.filter((v) => (short(v) || tap4(v) && open(v)) && adjacent(p, v) && (!d || unit2(p, v) === d));
        if (cand.length !== 1) break;
        const u = cand[0];
        if (!hold(u) && (!u.n.isEx || w2(u) > w2(p) + 0.01)) break;
        if (b2.js.length > 1 && !tap4(u)) break;
        dt3 = g;
        d = unit2(p, u);
        skies.push(...b2.as);
        if (tap4(u)) {
          tail = u;
          path.push(u);
          break;
        }
        path.push(u);
        if (d * (u.x - 8) + w2(u) / 2 >= 7.95 || path.length >= 10) break;
      }
      if (path.length - +!!tail < 3 || !d || abs3(path.at(-1).x - a.x) < 4 || path.some((j) => hold(j) && j.n.endMs - j.t > 2.1 * dt3 + 0.1) || skies.filter((v) => v.n.kind === "air" && path.some((j) => abs3(j.x - v.x) < 1.2 && abs3(j.t - v.t) < 55)).some((v) => v.fixed || v.spring || v.sustain || !up3(v) || v.n.airDir === "upleft" && d > 0 || v.n.airDir === "upright" && d < 0 || !path.some((j) => abs3(j.x - v.x) < 1.2)) || extras.some((j) => !tap4(j) || open(j) && abs3(j.x - a.x) < 3.6)) continue;
      const h = home(mid3(a.x, path.at(-1).x)), b = other4(h);
      if (extras.some((j) => j.fixed && j.fixed !== b)) continue;
      const m = stroke2(path, h, "shortFan", seq, q);
      curve(path, m);
      m.shortFan = true;
      for (const [z, j] of path.entries()) if (hold(j)) m.nodes[z] = alpha(j, j.x - d * 0.39);
      for (const v of skies) if (v.n.kind === "air" && path.some((j) => abs3(j.x - v.x) < 1.2 && abs3(j.t - v.t) < 55)) air2(v, h);
      for (const v of extras) if (!v.fixed) {
        fix2(v, b, "counterBeat");
        v.beat = "join";
      }
    }
  }
  function relays(rows, q, seq, stroke2, fix2, air2) {
    let prev;
    for (let i = 0; i + 3 < rows.length; i++) {
      const g = rows[i], b = rows[i + 1], u = single(b);
      if (!clean(g) || !clean(b) || !open(u) || !flick3(u) || g.js.length > 2 || g.as.length || b.as.length) continue;
      const a = g.js.find((z) => tap4(z) && z.n.isEx && open(z) && adjacent(z, u));
      if (!a || w2(a) > 5.2) continue;
      const dt3 = u.t - a.t, d = unit2(a, u), cut = a.t + min3(a.read, 356);
      if (dt3 < 19 || dt3 > 72 || b.t > cut || d * (a.x - 8) > -1.7) continue;
      const heads = [a, u];
      let anchor = null;
      for (let j = i + 2; j < rows.length && heads.length < 12; j++) {
        const r = rows[j], p = heads.at(-1);
        if (r.t > cut || !clean(r) || r.as.length || !eventGap(r.t - p.t, dt3)) break;
        const f = r.js.find((v) => flick3(v) && open(v) && adjacent(p, v) && unit2(p, v) === d);
        if (!f) break;
        heads.push(f);
        if (r.js.length > 1) {
          if (r.js.length === 2) anchor = r.js.find((v) => tap4(v) && v.n.isEx && open(v) && d * (f.x - v.x) > 4.5);
          break;
        }
      }
      const partner = g.js.find((v) => v !== a);
      if (!anchor && a.fromRelay && heads.length >= 3) {
        const p = rows[i + heads.length], tail = heads.at(-1);
        const exit = p?.t <= cut && eventGap(p.t - tail.t, dt3) && p.js.find((j) => tap4(j) && compatible(j, a.fromRelay) && adjacent(tail, j) && unit2(tail, j) === d);
        if (exit) {
          const m2 = stroke2(heads, a.fromRelay, "relay", seq, q);
          curve(heads, m2, exit);
          tail.releaseAt = exit.t;
        }
        continue;
      }
      if (!anchor || heads.length < 4 || abs3(anchor.x - a.x) > 3.1 || d * (heads.at(-1).x - 8) < 1 || partner && !(partner.fixed && partner.flow === "relay") && (!tap4(partner) || partner.fixed || abs3(a.x - partner.x) < 6.5)) continue;
      const lead = prev?.next === a ? other4(prev.h) : home(a.x);
      const m = stroke2(heads, lead, "relay", seq, q);
      curve(heads, m);
      if (partner && !partner.fixed) {
        fix2(partner, other4(lead), "counterBeat");
        partner.beat = "join";
      }
      anchor.fromRelay = other4(lead);
      prev = { next: anchor, h: lead };
    }
  }
  function liftedPass(rows, q, seq, stroke2, fix2, air2) {
    for (let i = 0; i + 3 < rows.length; i++) {
      const r = rows[i], ar = r.as[0], f = single(rows[i + 1]);
      if (!clean(r) || !ar || !open(f) || !flick3(f) || r.js.length > 4 || !r.js.length || !r.js.every((j) => tap4(j) && open(j)) || r.as.some((v) => v.spring || v.fixed || v.sustain || up3(v) !== up3(ar))) continue;
      const start = r.js.find((j) => adjacent(j, f) && abs3(j.x - 8) >= 3.1);
      if (!start || w2(start) > 6.2 || r.js.some((j) => j.n.l < 0 || j.n.r >= 16)) continue;
      const mates = r.js.filter((j) => j !== start), mate = mates[0], d = unit2(start, f), dt3 = f.t - r.t;
      if (mates.length > 1 && (mates.some((j, i2) => i2 && j.n.l - mates[i2 - 1].n.r > 1) || mates.at(-1).n.r + 1 - mate.n.l > 8 || mates.some((j) => d * (j.x - start.x) < 3.2))) continue;
      if (d * (start.x - 8) > -2.1 || dt3 < 14 || dt3 > 53 || (mate ? !mates.some((z) => abs3(z.x - ar.x) <= w2(z) * 0.5 + 0.21) : !down3(ar) || abs3(start.x - ar.x) > w2(start) * 0.5 + 0.3)) continue;
      const path = [start], cut = r.t + min3(start.read, 303);
      for (let u = i + 1; u < rows.length; u++) {
        const b = rows[u], j = single(b), p = path.at(-1);
        if (!clean(b) || b.t > cut || b.as.length || !flick3(j) || !open(j) || unit2(p, j) !== d || !adjacent(p, j) || !eventGap(j.t - p.t, dt3)) break;
        path.push(j);
      }
      const end = path.at(-1);
      if (path.length < 4 || abs3(end.x - start.x) < 7 || d * (end.x - 8) < 1.4) continue;
      const h = start.fromGate ?? sideOf2(start), otherH = other4(h);
      const m = stroke2(path, h, "liftPass", seq, q);
      curve(path, m);
      m.start = frame4(start.t);
      m.steps = frame4(end.t) - m.start + 2;
      m.roll = d;
      m.originX = alpha(start, start.x + d * (w2(start) * 0.5 - 0.62));
      m.lastX = alpha(end, m.originX + d * m.steps * 0.965);
      end.runOut = 4;
      for (const u of mates) {
        fix2(u, otherH, "liftBeat");
        u.beat = mates.length > 2 ? "palm" : "join";
      }
      for (const v of r.as) air2(v, mate ? otherH : h);
      const next = rows[i + path.length], a = single(next);
      if (mate && next?.t <= cut && tap4(a) && open(a) && next.as.length && next.as.every((v) => down3(v) && !v.sustain) && abs3(a.x - start.x) < 2.25 && next.t - end.t >= 65) {
        a.fromGate = otherH;
        a.airLaunch = { k: frame4(r.t), x: a.x, dir: -d };
      }
    }
  }
  function sideOf2(a) {
    return home(a.x);
  }
  function finishLane(rows, i, path, h) {
    const last = path.at(-1), next = rows[i + path.length], a = single(next);
    if (!a?.stroke || a.flow !== "arc" || a.h !== h || a.t - last.t > 63 || abs3(a.x - last.x) < 6.3 || a.stroke.origin !== a.t || next.as.length || next.held.length) return;
    const chain = [];
    let j = a;
    while (j) {
      const r = rows[i + path.length + chain.length];
      if (!clean(r) || r.js.length !== 1 || r.js[0] !== j || r.as.length) return;
      chain.push(j);
      j = j.follow;
    }
    if (chain.length < 4) return;
    const b = other4(h);
    a.stroke.h = b;
    for (const k of chain) {
      k.fixed = k.h = k.entry.hand = b;
      k.sweep.h = k.sweep.owner = b;
    }
  }
  function sweeps(rows, q, seq, stroke2, fix2, air2) {
    for (let i = 0; i + 2 < rows.length; i++) {
      const r = rows[i];
      if (!clean(r) || r.js.length > 2 || r.js.length < 1 || r.as.some((v) => v.spring || v.sustain)) continue;
      const candidates = r.js.filter((j) => flick3(j) && open(j) && w2(j) <= 8);
      const second = single(rows[i + 1]);
      const a = candidates.length === 2 && flick3(second) ? candidates.find((j) => adjacent(j, second)) : candidates[0];
      if (a && r.js.some((z) => flick3(z) && z !== a && z.fixed && z.flow !== "vortex")) continue;
      if (!a) continue;
      const priorRow = rows[i - 1];
      if (priorRow && a.t - priorRow.t <= 85 && priorRow.as.some((v) => v.sustain && v.n.kind === "airslide") && priorRow.js.some(flick3)) continue;
      const path = [a], phys = [r], cut = a.t + min3(a.read, 340);
      let dt3 = 0, dx = 0, turns = 0, dist = 0;
      for (let j = i + 1; j < rows.length && path.length < 18; j++) {
        const u = rows[j], p2 = path.at(-1), g = u.t - p2.t;
        if (!clean(u) || u.t > cut || u.js.length > 2 || u.as.some((v2) => v2.spring || v2.sustain) || g < 14 || g > 82 || dt3 && !eventGap(g, dt3)) break;
        const f = u.js.filter((b2) => flick3(b2) && open(b2) && abs3(p2.x - b2.x) >= 0.92 && gap(p2, b2) < 0.29 && w2(b2) <= 8 && (gap(p2, b2) > -0.3 || w2(p2) >= 4 && w2(b2) >= 4 && abs3(p2.x - b2.x) > 1.7 || path.length >= 3 && w2(p2) > 4));
        if (f.length !== 1) break;
        const y = f[0], v = y.x - p2.x;
        if (v * dx < 0) turns++;
        dist += abs3(v);
        dx = v;
        dt3 = g;
        path.push(y);
        phys.push(u);
        if (u.js.some((z) => z !== y && flick3(z))) break;
      }
      if (path.length < 3 || dist < 3.9 || path.length < 4 && (!turns && dt3 > 53)) continue;
      if (path.some((f, k) => k && gap(f, path[k - 1]) < -0.44) && (turns || dt3 > 56 || path.some((f) => w2(f) > 6))) continue;
      if (!turns && dt3 > 76 && !path.every((f, i2) => !i2 || adjacent(f, path[i2 - 1]))) continue;
      const extra = phys.flatMap((r2, k) => r2.js.filter((j) => j !== path[k]));
      const skies = phys.flatMap((r2) => r2.as), p = path.at(-1);
      if (extra.some((j) => !tap4(j) && !flick3(j) || j.fixed && j.flow !== "cascade" && j.flow !== "vortex")) continue;
      if (phys.some((v, k) => v.js.some((t) => t !== path[k] && abs3(t.x - path[k].x) < 4.9 && !(k === 0 && tap4(t) && adjacent(t, path[k]) && unit2(t, path[k]) === unit2(a, path[1]))))) continue;
      const before = priorRow, prior = single(before);
      let h = path[0].fromRelay ?? home(mid3(min3(...path.map((b2) => b2.x)), max3(...path.map((b2) => b2.x))));
      if (!a.fromRelay && abs3(mid3(min3(...path.map((b2) => b2.x)), max3(...path.map((b2) => b2.x))) - 8) < 1.6) h = home(a.x);
      if (extra[0]?.fixed) h = other4(extra[0].fixed);
      else if (extra.length && extra[0].t === a.t && abs3(extra[0].x - a.x) >= 3.1) h = sideOf2(a);
      else if (!extra.length && before?.as.length && !skies.length && before.t + dt3 * 1.34 >= a.t) {
        const v = before.as.find((v2) => v2.sustain && v2.n.kind === "airslide");
        if (v) h = other4(home(v.x));
      }
      if (a.flightHand) h = a.flightHand;
      if (!extra.length && !skies.length && !a.flightHand && prior?.fixed && prior.stroke && a.t - prior.t < 67 && abs3(prior.x - a.x) > 4.3)
        h = other4(prior.fixed);
      const pen = single(rows[i - 2]);
      if (!a.flightHand && !a.fromRelay && !extra.length && !skies.length) {
        if (prior?.flow === "vortex" && prior.fixed && abs3(prior.x - a.x) > max3(6.5, (a.t - prior.t) * 0.11) && a.t - prior.t <= 94)
          h = other4(prior.fixed);
        if (prior && tap4(prior) && open(prior) && before.as.length && before.as.every((v) => up3(v) && !v.sustain && !v.spring && compatible(v, other4(pen?.fixed))) && pen?.flow === "vortex" && pen.fixed && abs3(pen.x - a.x) < 2.55 && abs3(prior.x - a.x) >= 7.8 && a.t - pen.t <= 165 && a.t - prior.t <= 80 && prior.t - pen.t <= 80 && clean(before)) {
          h = pen.fixed;
          fix2(prior, other4(h), "answerBeat");
          prior.beat = "join";
          prior.palmAt = prior.x;
          for (const v of before.as) air2(v, other4(h));
        }
      }
      if (extra.some((j) => j.fixed === h)) continue;
      if (!a.flightHand && !a.fromRelay && !extra.length && skies.length) {
        const far = skies.find((v) => v.t === a.t && abs3(v.x - a.x) > 4.5);
        if (far) h = other4(home(far.x));
        if (skies.some((v) => v.n.kind !== "air" || v.t > a.t + 1 && v.t < p.t - 1)) continue;
      }
      const b = other4(h);
      if (skies.some((v) => v.fixed && v.fixed !== (v.t === a.t && a.flightHand ? h : b) || !extra.some((j) => abs3(j.x - v.x) < 1.3) && v.t > a.t + 1 && v.t < p.t - 1)) continue;
      if (!skies.length && !extra.length && before && before.as.some((v) => v.sustain && v.n.kind === "airslide") && dt3 >= 53) continue;
      const m = stroke2(path, h, "vortex", seq, q);
      curve(path, m);
      const distance = abs3(p.x - a.x), dur = frame4(p.t) - frame4(a.t), d = unit2(a, p);
      if (!turns && distance > dur * 0.86 && dur >= 4) {
        const n2 = dur + 2, start = alpha(a, a.x + d * (w2(a) * 0.5 - 0.58));
        const end = alpha(p, start + d * n2 * 0.96);
        const speed2 = (end - start) / n2;
        if (path.every((j) => [0, 1, 2].some((z) => abs3(j.x - start - speed2 * min3(n2, frame4(j.t) - frame4(a.t) + z)) <= w2(j) * 0.5 + 0.14))) {
          m.start = frame4(a.t);
          m.steps = n2;
          m.originX = start;
          m.lastX = end;
        }
      }
      for (const j of extra) if (!j.fixed && !flick3(j)) {
        fix2(j, b, "counterBeat");
        j.beat = "join";
        j.palmAt = j.x;
      }
      for (const v of skies) {
        const blade = path.find((j) => j.t === v.t), touch3 = blade && v.x >= blade.n.l && v.x <= blade.n.r + 1;
        air2(v, extra.some((j) => abs3(j.x - v.x) < 1.3 && j.t === v.t) || !touch3 ? b : h);
      }
      for (const z of extra) if (flick3(z) && !z.fixed) z.fromRelay = b;
      const n = rows[i + path.length];
      if (n?.t <= cut && n.t - p.t <= 78 && n.t - p.t >= 27 && clean(n) && n.as.every(down3) && n.as.length && tap4(single(n)) && open(single(n)) && abs3(p.x - single(n).x) > 6.6 && n.as.every((q2) => !q2.sustain && !q2.fixed && abs3(q2.x - single(n).x) <= w2(single(n)) * 0.5 + 0.25)) {
        const k = single(n);
        fix2(k, b, "counterBeat");
        k.beat = "join";
        for (const v of n.as) air2(v, b);
      }
      if (!extra.length && !skies.length && !turns && n?.t <= cut && phys.every((r2) => r2.js.length === 1)) finishLane(rows, i, path, h);
      if (n?.t <= cut && n.t - p.t < 28) p.releaseAt = n.t;
      else if (!skies.some((v) => v.t === p.t && v.h === h && up3(v)) && (!n || n.t > cut || n.t - p.t >= 44) && p.read >= 63 && w2(p) >= 2) {
        p.runOut = !n || n.t > cut || n.t - p.t > 52 ? 4 : 3;
        if (!turns) {
          m.roll = d;
          if (!m.steps) m.nodes[m.nodes.length - 1] = alpha(p, p.x - d * 0.65);
          const pen2 = path.at(-2);
          if (!m.steps && w2(pen2) >= w2(p) + 1.6 && w2(p) >= 2 && gap(pen2, p) <= -w2(p) + 0.25) {
            const i2 = m.nodes.length - 1;
            m.nodes[i2 - 1] = alpha(pen2, p.x - d * (w2(p) / 2 + 0.78));
            m.nodes[i2] = alpha(p, p.x - d * (w2(p) / 2 - 0.42));
            m.fastEnd = true;
          }
        }
      }
    }
  }
  function planRapidBrushes(rows, q, seq, stroke2, fix2, air2, stage2) {
    if (stage2 === "landing") return launchBrushes(rows, q, seq, stroke2, fix2, air2, true);
    if (stage2 === "phrases") {
      shortFans(rows, q, seq, stroke2, fix2, air2);
      gates(rows, q, seq, stroke2, fix2, air2);
      liftedPass(rows, q, seq, stroke2, fix2, air2);
      relays(rows, q, seq, stroke2, fix2, air2);
    } else {
      seamBrushes(rows, q, seq, stroke2);
      launchBrushes(rows, q, seq, stroke2, fix2, air2);
      sweeps(rows, q, seq, stroke2, fix2, air2);
      receiveBrush(rows, q, fix2, air2);
    }
  }
  function finishBrushes(rows, q, fix2, air2) {
    const safe = (r) => r && r.js.length >= 1 && r.js.length <= 6 && clean(r) && r.js.every((j) => tap4(j) && !j.flow && !j.stroke && !j.airSeat && !j.rail && (!j.fixed || j.beat)) && r.as.every((v) => v.n.kind === "air" && !v.spring && !v.sustain || v.n.kind === "crush" && !v.sustain);
    const fits = (js) => js.length > 0 && js.length <= 3 && (js.length === 1 || js.at(-1).n.l - js[0].n.r <= 4.9) && (js.length === 1 || js.at(-1).n.r - js[0].n.l + 1 <= 9.5);
    const aim = (js) => js.length > 1 ? mid3(js[0].n.r + 1, js.at(-1).n.l) : js[0].x;
    const assign = (u, r, h) => {
      for (const z of u) {
        fix2(z, h, "sweepExit");
        z.beat = u.length > 2 ? "palm" : "join";
        z.palmAt = z.x;
      }
      for (const v of r.as) if (u.some((z) => v.x >= z.n.l && v.x < z.n.r + 1)) air2(v, h);
    };
    for (let i = 0; i + 1 < rows.length; i++) {
      const r = rows[i], a = r.js.find((j) => j.stroke?.coupled && !j.follow && flick3(j));
      if (!a || r.js.length > 1 || r.as.length || !clean(r)) continue;
      const p = rows[i + 1], delay = p.t - a.t;
      if (delay > min3(a.read, 131) || !safe(p) || p.rubbingHand) continue;
      const h = a.fixed, b = other4(h), x2 = a.x;
      let first = p.js, second = null, near3 = 1e8;
      for (let j = 0; j <= p.js.length; j++) {
        const l = p.js.slice(0, j), z = p.js.slice(j);
        if (l.length && !fits(l) || z.length && !fits(z)) continue;
        for (const [u, v] of [[l, z], [z, l]]) {
          if (!u.length || v.length && abs3(aim(u) - aim(v)) < 2) continue;
          const reach4 = v.length ? abs3(aim(v) - x2) : 0;
          const travel2 = abs3(aim(u) - x2);
          if (travel2 < reach4 + 1.45) continue;
          const cost = reach4 + 0.4 * abs3(aim(u) - (b === "L" ? 4 : 12)) + (v.length ? 0.3 : 0) - (v.length ? 0 : 0.7) + 0.16 * (u.filter((j2) => j2.h !== b).length + v.filter((j2) => j2.h !== h).length);
          if (cost < near3) {
            near3 = cost;
            first = u;
            second = v;
          }
        }
      }
      if (!second || abs3(aim(first) - x2) < max3(3.8, delay * 0.069)) continue;
      if (second.length && abs3(aim(second) - x2) > max3(4.6, delay * 0.106)) continue;
      const soon = rows[i + 2], g = soon && soon.t - p.t;
      if (g && g < 45 && soon.js.some((z) => z.fixed === b && abs3(z.x - aim(first)) > 4.4)) continue;
      if (!second.length && p.as.some(up3) && g < 119 && soon.js.some((z) => z.fixed === b)) continue;
      assign(first, p, b);
      if (second.length) {
        assign(second, p, h);
        if (delay < 48) a.runOut = min3(a.runOut ?? 2, max3(1, frame4(p.t) - frame4(a.t) - 1));
        const t = second.find((j) => j.n.l <= x2 && j.n.r + 1 >= x2);
        if (t && second.length === 1) {
          t.palmAt = alpha(t, x2, 0.81);
          if (delay < 43 && t.n.isEx && w2(t) >= 2) {
            t.arrivalFrom = a.stroke.id;
            t.palmAt = alpha(t, x2 + Math.sign(x2 - pathStart(a)) * 0.73, 0.51);
          }
        }
      }
      addExit(q);
    }
  }
  var pathStart = (a) => a.stroke.originX ?? a.stroke.nodes?.[0] ?? a.x;
  function addExit(q) {
    q.sweepExits = (q.sweepExits ?? 0) + 1;
  }
  function launchBrushes(rows, q, seq, stroke2, fix2, air2, late = false) {
    for (let i = 0; i + 3 < rows.length; i++) {
      const r = rows[i], a = single(r), b = single(rows[i + 1]);
      if (late && a?.flow !== "touchdown") continue;
      const rail3 = r.held.length === 1 && r.held[0].n.kind === "slide" ? r.held[0] : null;
      const prior = single(rows[i - 1]), edge = single(rows[i - 2]);
      const response = edge?.stroke?.launch && edge.fixed && prior && (hold(prior) || prior.n.kind === "slide") && abs3(edge.x - (a?.x ?? -99)) < 2.15 && abs3(prior.x - edge.x) >= 5.7 && r.t - edge.t <= 390 && prior.n.endMs >= r.t - 2;
      const free3 = (g) => g && !g.rubbingHand && g.held.every((z) => z === rail3);
      if (!tap4(a) || a.stroke || a.airSeat || a.fork || a.rail || a.precision || w2(a) > 5 || !flick3(b) || !open(b) || !adjacent(a, b) || !free3(r) || r.as.some((z) => z.spring || z.sustain || !down3(z))) continue;
      const incoming = a.flow === "touchdown" || a.flow === "airBeat";
      if (a.fixed && !incoming || !incoming && (r.as.length || a.fromGate || a.fromRelay)) continue;
      if (rail3 && (!incoming && !response || rail3.fork || rail3.fixed || rail3.stroke || !response && rail3.airSeat?.owner !== other4(a.fixed) || response && rail3 !== prior)) continue;
      const d = unit2(a, b), dt3 = b.t - a.t;
      if (dt3 < 23 || dt3 > 79 || d * (a.x - 8) > -3.05 || !d) continue;
      const path = [a], cut = a.t + min3(a.read, 349);
      for (let u = i + 1; u < rows.length && path.length < 12; u++) {
        const g = rows[u], v = single(g), last = path.at(-1);
        if (g.t > cut || !free3(g) || g.as.length || !flick3(v) || !open(v) || v.airSeat || !adjacent(last, v) || unit2(last, v) !== d || !eventGap(v.t - last.t, dt3) || w2(v) > 5) break;
        path.push(v);
      }
      const end = path.at(-1), next = rows[i + path.length];
      if (path.length < 4 || abs3(a.x - end.x) < 7 || d * (end.x - 8) < 1.5 || next?.t <= cut && flick3(single(next)) && abs3(next.t - end.t - dt3) < dt3 * 0.3 && gap(end, single(next)) < 0.5) continue;
      let h = a.fixed ?? (response ? edge.fixed : home(a.x));
      if (!incoming && prior?.fixed && prior.stroke && a.t - prior.t < 85 && abs3(prior.x - a.x) > 6) h = other4(prior.fixed);
      if (r.as.some((v) => v.fixed && v.fixed !== h) || b.flightHand && b.flightHand !== h) continue;
      if (rail3) {
        if (rail3.airSeat && rail3.airSeat.owner !== other4(h)) continue;
        const stop = frame4(min3(cut, rail3.n.endMs, next && next.t <= cut ? next.t - 2 : Infinity));
        if (stop < frame4(end.t) - 2) continue;
        const seat2 = rail3.airSeat ??= { from: frame4(a.t), to: stop, owner: other4(h), stage: "backing" };
        seat2.to = max3(seat2.to, stop);
      }
      for (const v of r.as) air2(v, h);
      delete a.beat;
      delete a.palmAt;
      const m = stroke2(path, h, "vortex", seq, q);
      curve(path, m);
      m.launch = true;
      dial(q, "tapIntoBrush");
      const frames = frame4(end.t) - frame4(a.t), count = frames + 2;
      const blast = dt3 < 27 && w2(a) >= 3.8 && w2(end) >= 3.8 && path.length >= 4;
      const start = alpha(a, a.x + d * min3(blast ? 1.43 : 0.82, w2(a) * (blast ? 0.39 : 0.25)));
      const exit = alpha(end, start + d * min3(count * 0.94, abs3(end.x - start) + 0.86));
      const fits = path.every((j) => [0, 1, 2].some((z) => abs3(j.x - start - (exit - start) * min3(1, (frame4(j.t) - frame4(a.t) + z) / count)) <= w2(j) * 0.5 + 0.08));
      if (fits && frames >= 5 && abs3(exit - start) <= count * 0.98) {
        m.start = frame4(a.t);
        m.steps = count;
        m.originX = start;
        m.lastX = exit;
      }
      end.runOut = next?.t <= cut && next.t - end.t < 46 ? max3(1, frame4(next.t) - frame4(end.t) - (next.js.some((j) => !tap4(j) && !flick3(j)) ? 2 : 1)) : blast ? 5 : 3;
      i += path.length - 1;
    }
  }
  function receiveBrush(rows, q, fix2, air2) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const r = rows[i], e = single(r), p = rows[i + 1];
      if (!e?.stroke?.coupled || e.follow || !flick3(e) || e.flow !== "vortex" || !clean(r) || r.as.length || !clean(p) || !p.js.length || p.js.length > 3 || p.t - e.t > min3(e.read, 101) || p.t - e.t < 18 || p.js.some((z) => z.fixed || z.airSeat && z.airSeat.stage !== "backing" || z.rail || z.stroke || z.fork || z.flow) || p.as.some((v) => v.fixed || v.spring || v.sustain || v.n.kind !== "air")) continue;
      const h = e.fixed, free3 = other4(h), delta = p.t - e.t;
      const strips = p.js.filter((z) => hold(z) || z.n.kind === "slide"), hits = p.js.filter(tap4);
      if (strips.length !== 1 || p.js.length !== 1 + hits.length) continue;
      const s = strips[0], dur = s.n.endMs - p.t;
      const next = rows[i + 2], continuation = single(next);
      const response = e.stroke.launch && tap4(continuation) && next.t - p.t <= min3(324, s.read) && abs3(continuation.x - e.x) < 2.3 && !next.as.length && abs3(e.x - s.x) > 5.4;
      if (dur < 50 || !response && dur > min3(470, s.read) || w2(s) < 2 || w2(s) > 8) continue;
      if (!hits.length && !response && next?.t <= min3(p.t + s.read, s.n.endMs - 12)) continue;
      if (hits.length && (hits.some((z) => w2(z) < 1.8 || abs3(z.x - s.x) < 4.5) || abs3(hits[0].x - hits.at(-1).x) > 4.21)) continue;
      const heading = abs3(e.x - s.x) < 3.46 && gap(e, s) < 0.5;
      if (!heading && abs3(e.x - s.x) < max3(5.95, delta * 0.098)) continue;
      if (hits.length && !heading && hits.every((z) => abs3(z.x - e.x) > 3.15)) continue;
      if (!hits.length && heading) continue;
      if (p.as.some((v) => !p.js.some((z) => abs3(z.x - v.x) <= w2(z) / 2 + 0.21))) continue;
      const support2 = heading ? h : free3;
      if (response && s.n.kind === "slide" && s.n.endMs > next.t + 1) {
        if (s.airSeat && s.airSeat.owner !== support2) continue;
        const a = s.airSeat ??= { from: frame4(s.t), owner: support2, stage: "backing", to: frame4(next.t) };
        a.from = frame4(s.t);
      } else fix2(s, support2, "afterBrush");
      for (const v of hits) {
        fix2(v, other4(support2), "answerBeat");
        v.beat = "join";
        v.palmAt = v.x;
      }
      for (const v of p.as) air2(v, abs3(v.x - s.x) < w2(s) / 2 + 0.22 ? support2 : other4(support2));
      if (heading || hits.length) e.runOut = min3(e.runOut ?? 2, max3(1, frame4(p.t) - frame4(e.t) - 1));
      dial(q, "afterBrush");
    }
  }
  function seamBrushes(rows, q, seq, stroke2) {
    let last = null;
    for (let i = 0; i + 2 < rows.length; i++) {
      const a = single(rows[i]), b = single(rows[i + 1]), r = rows[i];
      if (!flick3(a) || !flick3(b) || !open(a) || !open(b) || !clean(r) || r.as.length || !adjacent(a, b) || w2(a) < 4 || w2(b) < 4 || a.flightHand || a.fromRelay || a.t + a.read < b.t) continue;
      const dt3 = b.t - a.t;
      if (dt3 < 21 || dt3 > 54) continue;
      const d = unit2(a, b), centre5 = a.x + d * w2(a) / 2;
      const group = [a], until = a.t + min3(a.read, 354);
      for (let j = i + 1; j < rows.length; j++) {
        const v = rows[j], z2 = single(v), prev = group.at(-1), same4 = (j - i) % 2 ? b : a;
        if (v.t > until || !clean(v) || v.as.length || !flick3(z2) || !open(z2) || z2.flightHand || z2.fromRelay || z2.n.l !== same4.n.l || z2.n.r !== same4.n.r || !eventGap(z2.t - prev.t, dt3)) break;
        group.push(z2);
      }
      if (group.length < 3) continue;
      const bridge = last && last.edge === centre5 && eventGap(a.t - last.t, dt3);
      const h = bridge ? last.h : home(a.x), m = stroke2(group, h, "vortex", seq, q);
      const amp = min3(1.65, max3(0.85, Math.floor(dt3 * 0.12) * 0.407));
      m.coupled = true;
      m.nodes = group.map((j, k) => centre5 + (k % 2 ? d : -d) * amp);
      const z = group.at(-1);
      m.roll = unit2(group.at(-2), z);
      z.runOut = min3(2, Math.floor(dt3 * 0.12) - 1);
      last = { edge: centre5, t: z.t, h };
      i += group.length - 1;
      dial(q, "seamBrush");
    }
  }

  // runtime/v2/phrase-flow.mjs
  var opposite = (h) => h === "L" ? "R" : "L";
  var home2 = (x2) => x2 < 8 ? "L" : "R";
  var abs4 = Math.abs;
  var width4 = (j) => j.n.r + 1 - j.n.l;
  var at = (r, cut) => r && r.t <= cut;
  var single2 = (r) => r?.js.length === 1 ? r.js[0] : null;
  var tap5 = (j) => j?.n.kind === "tap";
  var step = (j, dir3) => (j.x - 8) * dir3;
  var add3 = (q, k) => {
    q[k] = (q[k] ?? 0) + 1;
  };
  var fix = (j, h, kind) => {
    j.fixed = j.h = j.entry.hand = h;
    j.catch = false;
    j.flow = kind;
    j.run = null;
    if (j.n.kind === "tap" || j.n.kind === "flick") {
      j.rail = j.coast = j.sweep = j.follow = null;
    }
  };
  var air = (a, h) => {
    a.h = a.fixed = a.entry.hand = h;
    a.spring = null;
  };
  function stroke(list, h, kind, seq, q, mode = "brush") {
    for (const j of list) fix(j, h, kind);
    const m = seq(list, h, mode, q);
    m.flow = kind;
    m.dir = Math.sign(list.at(-1).x - list[0].x);
    add3(q, kind);
    return m;
  }
  function ladder(rows, i, limit, a = single2(rows[i])) {
    const row = rows[i];
    if (!tap5(a) || a.fixed || a.read < 85 || width4(a) > 4 || row.as.length || row.held.length) return;
    const cut = Math.min(limit, row.t + Math.min(a.read, 260)), run = [a];
    let dir3 = 0, dt3 = 0;
    for (let u = i + 1; u < rows.length && run.length < 23; u++) {
      const r = rows[u], b = single2(r), p = run.at(-1);
      if (!at(r, cut) || !(tap5(b) || a.n.isEx && b?.n.kind === "flick") || b.fixed || width4(b) > 4 || r.as.length || r.held.length) break;
      const gap2 = r.t - p.t, dx = b.x - p.x;
      if (gap2 < 8 || gap2 > 42 || dt3 && abs4(gap2 - dt3) > Math.max(1.4, 0.14 * dt3) || abs4(dx) < 0.6 || abs4(dx) > 4.2 || dir3 && dx * dir3 <= 0 || abs4(dx) > (width4(p) + width4(b)) / 2 + 1.05) break;
      dt3 = gap2;
      dir3 = Math.sign(dx);
      run.push(b);
    }
    if (run.length < 4 || abs4(run.at(-1).x - a.x) < 7.1 || step(a, dir3) > -1.8 || step(run.at(-1), dir3) < 1.8) return;
    return { run, dir: dir3, dt: dt3, tail: run.at(-1), next: i + run.length, cut };
  }
  function cascades(rows, q, seq) {
    let prev = null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], a = single2(r) ?? (r.js.length === 2 ? r.js.find((j) => tap5(j) && j.n.isEx && r.js.some((o) => tap5(o) && !o.n.isEx && !o.fixed && abs4(o.x - j.x) >= 8)) : null);
      if (!tap5(a) || abs4(a.x - 8) < 1.8 || a.fixed) continue;
      const p = ladder(rows, i, Infinity, a);
      if (!p) continue;
      const { dir: dir3, dt: dt3, run, next, tail } = p;
      const links = (r2, j) => r2 && r2.dir === dir3 && abs4(dt3 - r2.dt) <= 2 && (r2.tail.x - j.x) * dir3 >= 6.6 && j.t - r2.tail.t < dt3 * 2.05;
      const cont = links(prev, a);
      if (!cont) {
        const b = single2(rows[next]);
        if (!at(rows[next], p.cut) || !tap5(b) || !links(p, b)) continue;
        const f = ladder(rows, next, p.cut);
        if (!f || f.dir !== dir3 || abs4(f.dt - dt3) > 2) continue;
      }
      const h = cont ? opposite(prev.hand) : home2(a.x);
      const m = stroke(run, h, "cascade", seq, q, run.some((j) => j.n.kind === "flick") ? "brush" : "stair");
      for (const j of r.js) if (j !== a) {
        fix(j, opposite(h), "accentBeat");
        j.beat = "beat";
      }
      m.originX = a.x;
      m.lastX = tail.x;
      m.duration = tail.t - a.t;
      m.period = dt3;
      if (run.every((j) => tap5(j) && width4(j) >= 3) && m.duration < 110) {
        m.start = Math.floor(a.t * 0.12 + 1e-6);
        m.steps = Math.floor(tail.t * 0.12 + 1e-6) - m.start + 1;
        const trim = Math.max(0, (abs4(tail.x - a.x) - m.steps * 0.974 - 1.32) / 2);
        m.originX += dir3 * Math.min(width4(a) / 2 - 0.36, trim);
        m.lastX -= dir3 * Math.min(width4(tail) / 2 - 0.36, trim);
      }
      m.paired = cont ? prev.m.id : null;
      prev = { ...p, hand: h, m };
      i = next - 1;
    }
  }
  function accents(rows, q, seq) {
    for (let i = 0; i + 2 < rows.length; i++) {
      const a = single2(rows[i]);
      if (!tap5(a) || a.fixed || !a.n.isEx || abs4(a.x - 8) < 4.5 || width4(a) < 2) continue;
      const d = a.x < 8 ? 1 : -1, cut = a.t + Math.min(a.read, 162);
      const f = single2(rows[i + 1]), c = single2(rows[i + 2]);
      if (!at(rows[i + 2], cut) || f?.n.kind !== "flick" || !c || !["hold", "slide"].includes(c.n.kind) || f.fixed || c.fixed || abs4(c.x - 8) > 1.3 || width4(c) < 3.8 || rows[i].as.length || rows[i + 1].as.length || (f.x - a.x) * d < 1.4 || step(f, d) > -0.6 || abs4(f.x - a.x) > (width4(a) + width4(f)) * 0.5 + 0.5) continue;
      const dt3 = f.t - a.t;
      if (dt3 < 13 || dt3 > 36 || abs4(c.t - f.t - dt3) > 2.5) continue;
      const before = single2(rows[i - 3]), after = single2(rows[i + 3]);
      const mate = (v) => tap5(v) && v.n.isEx && step(v, d) > 4 && abs4(abs4(a.t - v.t) - dt3 * 3) < 4;
      if (!(mate(before) || at(rows[i + 3], cut) && mate(after))) continue;
      const h = home2(a.x), m = stroke([a, f], h, "accent", seq, q);
      m.originX = a.x + d * Math.max(0, width4(a) / 2 - 0.86);
      m.lastX = f.x + d * 0.62;
      m.period = dt3;
      m.duration = dt3 * 1.5;
      f.releaseAt = c.t;
      c.entryHand = h;
      c.entryUnit = m.id;
      c.entryUntil = c.t + Math.min(c.read, 225);
      c.h = c.entry.hand = h;
      m.rest = c;
      m.flow = "accent";
      const bars = [c, ...rows[i + 2].held.filter((j) => j.entryHand)];
      const intersection = bars.map((j) => spanAt(j.n, c.t, cut));
      const l = Math.max(...intersection.map((v) => v[0])), r = Math.min(...intersection.map((v) => v[1]));
      const target = h === "L" ? l - 0.102 : r + 0.102;
      const first = Math.floor(a.t * 0.12 + 1e-6), to = Math.floor(c.t * 0.12 + 1e-6);
      m.steps = Math.max(1, to - first);
      m.start = first;
      m.originX = h === "L" ? a.n.r + 1 - 0.424 : a.n.l + 0.424;
      const pos = Math.floor(f.t * 0.12 + 1e-6) - first;
      const projected = m.originX + (target - m.originX) * pos / m.steps;
      const edge = d > 0 ? f.n.r + 1 : f.n.l;
      const outside = d * (projected - edge);
      if (outside > 0.19) m.originX -= d * (outside - 0.19) / Math.max(0.15, 1 - pos / m.steps);
      m.lastX = target;
    }
  }
  function circles(rows, q, seq) {
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], first = single2(r);
      if (!tap5(first) || first.fixed || !first.n.isEx || abs4(first.x - 8) < 3.7 || r.held.length < 1 || !r.as.some((a) => a.n.airDir?.startsWith("down"))) continue;
      const prev = rows[i - 1], back = prev.as.find((a) => a.n.kind === "airslide" && abs4(a.n.endMs - r.t) < 3);
      if (!back || first.read < 94) continue;
      const dir3 = first.x < 8 ? 1 : -1, rails = r.held;
      if (!rails.every((j) => j.n.kind === "slide" && abs4(j.x - 8) <= 2.7 && width4(j) >= 2 && (!j.fixed || j.flow === "post") && abs4(j.t - rails[0].t) < 3)) continue;
      const path = [first], cut = r.t + Math.min(120, first.read);
      let end = null;
      for (let u = i + 1; u < rows.length && at(rows[u], cut) && path.length < 10; u++) {
        const b = rows[u], k = single2(b), last2 = path.at(-1);
        if (!k || k.fixed || !["tap", "flick"].includes(k.n.kind) || b.t - last2.t > 27 || (k.x - last2.x) * dir3 < 0.55 || (k.x - last2.x) * dir3 > 4.3) break;
        path.push(k);
        if (b.as.length) {
          end = b;
          break;
        }
      }
      if (!end || path.length < 4 || step(path.at(-1), dir3) < 3.6 || !path.some((k) => k.n.kind === "flick" && abs4(k.x - 8) < 2.6) || !end.as.some((a) => a.n.kind === "airslide" || a.n.airDir?.startsWith("up"))) continue;
      const h = dir3 > 0 ? "R" : "L", support2 = opposite(h);
      if (!rails.every((j) => j.flow === "post" || end.t <= j.t + j.read)) continue;
      for (const j of rails) fix(j, support2, "post");
      if (!back.flow) {
        for (const a of prev.as) air(a, h);
        for (const j of prev.js) if (tap5(j) && step(j, dir3) > 3.1 && !j.stroke) {
          fix(j, h, "release");
          j.beat = "beat";
        }
      }
      for (const a of [...r.as, ...end.as]) {
        air(a, h);
        a.flow = "circle";
      }
      const m = stroke(path, h, "circle", seq, q);
      const last = path.at(-1);
      m.originX = first.x + dir3 * (width4(first) / 2 - 0.12);
      m.lastX = last.x - dir3 * (width4(last) / 2 - 0.12);
      m.start = Math.floor(r.t * 0.12 + 1e-6);
      const steps = Math.floor(end.t * 0.12 + 1e-6) - m.start;
      const travel2 = abs4(m.lastX - m.originX);
      m.steps = Math.max(steps, Math.min(steps + 2, Math.ceil((travel2 - 1.38) / 0.978)));
      first.arcFrom = prev.t;
    }
  }
  function escort(rows, q) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], slides = row.js.filter((j) => j.n.kind === "slide" && j.n.nodes?.length >= 2);
      if (!slides.length || slides.length > 3 || slides.some((j) => j.fixed || j.fork || width4(j) < 2.5) || row.js.length !== slides.length || row.as.length) continue;
      const rail3 = slides[0], h = home2(rail3.x), dir3 = h === "L" ? 1 : -1;
      if (rail3.read < 152 || abs4(rail3.x - 8) < 2.35 || slides.some((j) => abs4(j.x - rail3.x) > 1.7) || row.held.some((j) => j.n.kind !== "hold" || width4(j) < 7.5)) continue;
      const start = row.t, firstCut = start + Math.min(rail3.read, 391);
      const stacked = slides.length > 1 || row.held.length;
      const next = rows[i + 1], reply = rows[i + 2];
      if (!at(next, firstCut)) continue;
      if (!stacked) {
        if (rail3.n.endMs <= firstCut || abs4(rail3.x - 8) < 3.45) continue;
        if (at(reply, firstCut) && (reply.t - next.t < 118 || !tap5(single2(reply)) || reply.as.length)) continue;
        const u = spanAt(rail3.n, firstCut, firstCut);
        if (dir3 * ((u[0] + u[1]) * 0.5 - 8) > 3.75 && !at(reply, firstCut)) continue;
      }
      let accepted = false, until = 0;
      for (let z = i + 1; z < rows.length; z++) {
        const r = rows[z], t = r.t;
        if (!accepted && t > firstCut || accepted && t > until || slides.some((j2) => j2.n.endMs <= t + 6)) break;
        const j = single2(r);
        if (!tap5(j) || j.fixed || r.as.length || width4(j) > 6.5) break;
        const cut = accepted ? t + Math.min(360, j.read) : firstCut;
        const band3 = slides.map((s) => spanAt(s.n, t, cut));
        const low = Math.max(...band3.map((e) => e[0])), high = Math.min(...band3.map((e) => e[1]));
        if (low > high + 1.6 || !accepted && abs4(j.x - rail3.x) > 2.45 || dir3 * ((low + high) * 0.5 - j.x) < (accepted ? 2.8 : 3.28)) break;
        if (!accepted) {
          if (t - start < 145 || dir3 * ((low + high) * 0.5 - rail3.x) < 4.1) break;
          if (slides.length > 1) {
            let apart = false;
            for (let t0 = start + 8.3; t0 < t; t0 += 8.3) {
              const pair2 = slides.map((v) => spanAt(v.n, t0, cut));
              if (Math.max(...pair2.map((g) => g[0])) - Math.min(...pair2.map((g) => g[1])) > 1.48) {
                apart = true;
                break;
              }
            }
            if (apart) break;
          }
          for (const u of slides) {
            u.flow = "carry";
            u.carryArm = h;
          }
          add3(q, "carries");
          accepted = true;
        }
        until = t + Math.min(j.read, 390);
        const ahead = rows[z + 1];
        const conflict = at(ahead, until) && ahead.t <= rail3.n.endMs + 4 && (ahead.js.length !== 1 || !tap5(single2(ahead)) || ahead.as.length);
        if (conflict) until = Math.max(t + 28, ahead.t - 128);
        for (const s of slides) s.carryEnd = Math.floor(until * 0.12);
        fix(j, opposite(h), "outer");
        j.beat = "beat";
        j.palmAt = j.x;
        if (conflict && ahead.js.length === 2 && abs4(ahead.t - rail3.n.endMs) < 2 && ahead.as.length === 1 && ahead.js.every((b) => !b.fixed)) {
          const swipe = ahead.js.find((b) => b.n.kind === "flick"), beat3 = ahead.js.find(tap5);
          if (swipe && beat3 && dir3 * (swipe.x - beat3.x) >= 3.5 && abs4(beat3.x - j.x) < 2.2 && abs4(beat3.x - ahead.as[0].x) < 1) {
            fix(swipe, h, "exitBrush");
            fix(beat3, opposite(h), "outer");
            beat3.beat = "beat";
            air(ahead.as[0], opposite(h));
            swipe.groundSwipe = true;
            for (const s of slides) s.carryEnd = Math.floor(ahead.t * 0.12);
          }
        }
        add3(q, "outerTaps");
      }
    }
  }
  function planPhrases(rows, q, seq) {
    if (!q.followFlow) return;
    planRapidBrushes(rows, q, seq, stroke, fix, air, "phrases");
    diagonalExits(rows, q);
    planAirRoles(rows, q, fix, air);
    destinations(rows, q, fix, air, "opposite");
    crushScrubs(rows, q, seq);
    landingHold(rows, q);
    stepSwipes(rows, q);
    counterSwipes(rows, q, seq);
    brushTurns(rows, q, seq);
    gateRest(rows, q);
    doubleFans(rows, q, seq);
    outwardRuns(rows, q, seq);
    circles(rows, q, seq);
    cascades(rows, q, seq);
    flickFeeds(rows, q, seq);
    accents(rows, q, seq);
    escort(rows, q);
    sustainedReturns(rows, q, seq);
    threadFans(rows, q, seq);
    backedFans(rows, q, seq);
    framedFans(rows, q, seq);
    planRapidBrushes(rows, q, seq, stroke, fix, air, "residual");
    finishBrushes(rows, q, fix, air);
  }
  function finishScrubs(rows, q, seq) {
    if (!q.followFlow) return;
    if (q.scrubCarry) recoverScrubs(rows, q, seq);
    destinations(rows, q, fix, air, "after");
    planRapidBrushes(rows, q, seq, stroke, fix, air, "landing");
  }
  function recoverScrubs(rows, q, seq) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const row = rows[i];
      const j = row.js.find((u) => u.flow === "rub" && !u.follow && u.stroke.migrated);
      if (!j || j.read < 145 || j.h === home2(j.x) || abs4(j.x - 8) < 3.4 || row.held.length) continue;
      const h = j.h, b = opposite(h), next = rows[i + 1], dt3 = next.t - j.t;
      if (dt3 < 27 || dt3 > 100) continue;
      const ribbon = next.js.find((u) => !u.fixed && u.n.kind === "slide" && width4(u) >= 4 && abs4(u.x - j.x) < 1.4);
      const accent = next.js.find((u) => !u.fixed && tap5(u) && abs4(u.x - j.x) > 7.4);
      if (ribbon && accent && next.js.length === 2 && !next.held.length && next.as.every((a) => !a.sustain && abs4(a.x - accent.x) < 1.5)) {
        const cut = j.t + j.read;
        const [l, r] = spanAt(ribbon.n, Math.min(cut, next.t + 136), cut);
        if (abs4((l + r) * 0.5 - 8) < abs4(j.x - 8) || Math.sign(j.x - 8) * ((l + r) / 2 - 8) < 0) {
          ribbon.flow = "carry";
          ribbon.carryArm = h;
          ribbon.carryEnd = Math.floor((next.t + Math.min(300, j.read * 0.72)) * 0.12);
          fix(accent, b, "outer");
          accent.beat = "beat";
          for (const a of next.as) air(a, b);
          add3(q, "scrubExit");
        }
      }
      const f = row.js.find((u) => u.n.kind === "flick" && u.fixed === b && width4(u) >= 4);
      if (!f || abs4(f.x - j.x) < 7.4 || row.as.length || dt3 < 45) continue;
      const path = [f];
      let dir3 = 0;
      for (let u = i + 1; u < rows.length && at(rows[u], f.t + Math.min(f.read, 265)); u++) {
        const k = single2(rows[u]), p = path.at(-1);
        if (k?.n.kind !== "flick" || k.fixed || width4(k) < 3 || rows[u].as.length || rows[u].held.length || abs4(k.t - p.t - dt3) > 3 || abs4(k.x - p.x) > 6 || abs4(k.x - p.x) < 2.5 || dir3 * (k.x - p.x) < 0) break;
        dir3 = Math.sign(k.x - p.x);
        path.push(k);
      }
      if (path.length < 3 || abs4(path.at(-1).x - f.x) < 7.5) continue;
      const m = stroke(path, b, "finish", seq, q);
      m.originX = f.x - dir3 * 0.45;
      m.lastX = path.at(-1).x + dir3 * 0.3;
      m.duration = path.at(-1).t - f.t;
    }
  }
  function diagonalExits(rows, q) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], a = r.as[0], base = single2(r);
      if (!a || !base || base.fixed || !["hold", "slide"].includes(base.n.kind) || abs4(base.x - 8) > 1.75 || width4(base) < 1.85 || width4(base) > 5 || a.read < 180 || !r.held.length) continue;
      const dir3 = a.n.airDir === "upleft" ? -1 : a.n.airDir === "upright" ? 1 : 0;
      if (!dir3 || r.as.some((v) => v.fixed || v.sustain || v.n.airDir !== a.n.airDir || step(v, dir3) > -1.9)) continue;
      const h = dir3 < 0 ? "R" : "L", support2 = opposite(h), cut = r.t + Math.min(a.read, 448);
      if (r.held.some((j) => j.fixed || j.n.kind !== "slide" || width4(j) < 5.8)) continue;
      const first = rows[i + 1], lead = single2(first);
      if (!at(first, cut) || !tap5(lead) || lead.fixed || step(lead, dir3) < 3.4 || first.as.length || first.t - r.t < 155 || first.t >= base.n.endMs - 6) continue;
      const supportBand = (time2, view) => {
        const bands = [base, ...r.held].map((s) => spanAt(s.n, time2, view));
        return Math.min(...bands.map((p) => p[1])) - Math.max(...bands.map((p) => p[0])) >= 1.12;
      };
      if (![r.t, (r.t + first.t) / 2, first.t].every((t) => supportBand(t, cut))) continue;
      if (!r.held.some((j) => {
        const c = spanAt(j.n, r.t, cut), e = spanAt(j.n, first.t, cut);
        return (e[0] + e[1] - c[0] - c[1]) * dir3 > 5.5;
      })) continue;
      for (const v of r.as) air(v, h);
      fix(base, support2, "post");
      base.coveredRails = r.held;
      add3(q, "diagonal");
      for (let z = i + 1; z < rows.length; z++) {
        const u = rows[z], j = single2(u);
        if (!tap5(j) || j.fixed || u.t >= base.n.endMs - 6 || u.as.length || step(j, dir3) < 2.8 || abs4(j.x - lead.x) > 2.8 || u.t - rows[z - 1].t > 448 || !supportBand(u.t, u.t + j.read)) break;
        fix(j, h, "landing");
        j.beat = "beat";
        j.palmAt = j.x;
        if (z === i + 1) j.airLaunch = { k: Math.floor(r.t * 0.12 + 1e-6), x: lead.x, dir: dir3 };
        add3(q, "landings");
      }
    }
  }
  function outwardRuns(rows, q, seq) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.held.length || r.rubbingHand || !r.js.length || r.js.length > 2) continue;
      for (const a of r.js) {
        if (!tap5(a) || a.fixed || width4(a) > 2.55 || a.read < 64) continue;
        const cut = r.t + Math.min(196, a.read), path = [a], beats = r.js.filter((j) => j !== a), up4 = [...r.as];
        let dir3 = 0, dt3 = 0, failed = false;
        for (let u = i + 1; u < rows.length && path.length < 18; u++) {
          const t = rows[u], p = path.at(-1), gap2 = t.t - p.t;
          if (!at(t, cut) || gap2 < 8 || gap2 > 26 || dt3 && abs4(dt3 - gap2) > Math.max(1.5, 0.12 * dt3) || t.held.length || t.rubbingHand) break;
          const next = t.js.filter((j) => tap5(j) && !j.fixed && width4(j) <= 2.55 && (!dir3 || dir3 * (j.x - p.x) > 0) && abs4(abs4(j.x - p.x) - (width4(j) + width4(p)) / 2) < 0.2);
          if (next.length !== 1) break;
          const b = next[0];
          dir3 = Math.sign(b.x - p.x);
          dt3 = gap2;
          if (t.js.length > 2) {
            failed = true;
            break;
          }
          path.push(b);
          up4.push(...t.as);
          beats.push(...t.js.filter((j) => j !== b));
          if (step(b, dir3) + width4(b) / 2 >= 7.9) break;
        }
        const end = path.at(-1);
        if (failed || path.length < 5 || step(end, dir3) < 4.8 || abs4(end.x - a.x) < 4.75 || step(a, dir3) < -3 || !up4.length && r.js.length === 1 || beats.some((j) => !tap5(j) || j.fixed || step(j, dir3) > -1 || width4(j) < 1.6) || up4.some((v) => v.fixed || v.spring || v.n.kind !== "airhold" && !v.n.airDir?.startsWith("up") || !path.some((b) => b.t === v.t && abs4(v.x - b.x) < Math.max(0.7, width4(b) / 2)))) continue;
        if (hasPrefix(rows[i - 1], a, dt3, dir3)) continue;
        const h = dir3 > 0 ? "R" : "L", other6 = opposite(h), m = stroke(path, h, "outward", seq, q);
        m.start = Math.floor(a.t * 0.12 + 1e-6);
        const n = Math.floor(end.t * 0.12 + 1e-6) - m.start;
        m.steps = Math.min(n + 1, Math.max(n, Math.ceil((abs4(end.x - a.x) - 0.3) / 0.985)));
        m.originX = a.x + dir3 * Math.max(0, (width4(a) - 1) * 0.48);
        m.lastX = end.x - dir3 * 0.08;
        m.duration = end.t - a.t;
        for (const b of beats) {
          fix(b, other6, "cut");
          b.beat = "beat";
          b.palmAt = b.x;
        }
        for (const v of up4) {
          air(v, h);
          v.flow = "outward";
        }
        for (let u = i + path.length; u < rows.length && beats.length; u++) {
          const t = rows[u], b = single2(t);
          if (!at(t, cut) || t.held.length || t.as.length || t.t - end.t > 214 || !tap5(b) || b.fixed || width4(b) < 2.5 || step(b, dir3) > -0.9 || t.t - rows[u - 1].t < 30) break;
          fix(b, other6, "cut");
          b.beat = "beat";
          b.palmAt = b.x;
        }
        i += path.length - 1;
        break;
      }
    }
  }
  function hasPrefix(prev, a, dt3, dir3) {
    if (!prev || abs4(a.t - prev.t - dt3) > Math.max(1.5, 0.12 * dt3)) return false;
    return prev.js.some((v) => freeTap(v) && !v.fixed && dir3 * (a.x - v.x) > 0 && aligned(v, a));
  }
  var contactWidth = (j) => Math.min(j.n.r + 1, 16) - Math.max(j.n.l, 0);
  var freeTap = (j) => tap5(j) && (!j.fixed || j.flow === "boundary") && contactWidth(j) >= 0.95 && contactWidth(j) <= 4.1;
  var aligned = (a, b) => abs4(abs4(b.x - a.x) - (contactWidth(a) + contactWidth(b)) * 0.5) < 0.21;
  function followAir(r, path) {
    for (const a of r.as) {
      if (a.fixed || a.spring || a.n.airDir?.startsWith("down")) continue;
      const b = path.find((j) => j.fixed && a.x >= j.n.l && a.x < j.n.r + 1);
      if (b) air(a, b.fixed);
    }
  }
  function arc2(path, h, seq, q, name, stop) {
    const turn = path.some((j, i) => i > 1 && (j.x - path[i - 1].x) * (path[1].x - path[0].x) < 0);
    const m = stroke(path, h, name, seq, q, turn ? "return" : "stair");
    const first = path[0], last = path.at(-1), frame12 = (j) => Math.floor(j.t * 0.12 + 1e-6);
    const a = path[1], b = path.at(-2), begin = first.x + Math.sign(a.x - first.x) * Math.max(0, (contactWidth(first) - contactWidth(a)) * 0.45);
    const end = last.x + Math.sign(b.x - last.x) * Math.max(0, (contactWidth(last) - contactWidth(b)) * 0.45);
    const steps = frame12(last) - frame12(first);
    m.nodes = path.map((j) => j.x);
    m.nodes[0] = begin;
    m.nodes[path.length - 1] = end;
    if (!turn) {
      const shift = Math.max(0, (abs4(begin - end) - 0.975 * steps) / 2);
      const p = begin + m.dir * Math.min(shift, Math.max(0, contactWidth(first) * 0.5 - 0.38 - abs4(begin - first.x)));
      const t = end - m.dir * Math.min(shift, Math.max(0, contactWidth(last) * 0.5 - 0.38 - abs4(end - last.x)));
      if (path.every((j, i) => abs4(p + (t - p) * i / (path.length - 1) - j.x) <= width4(j) * 0.5 - 0.11)) {
        m.steps = steps;
        m.start = frame12(first);
        m.originX = p;
        m.lastX = t;
      }
    }
    if (stop && stop.t - last.t < 25) last.releaseAt = stop.t;
  }
  function doubleFans(rows, q, seq) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], two = (v) => v?.js.length === 2 && !v.held.length && !v.rubbingHand && v.js.every(freeTap);
      if (!two(r) || !two(rows[i + 1])) continue;
      const cut = r.t + Math.min(368, r.js[0].read), path = r.js.map((j) => [j]);
      const dt3 = rows[i + 1].t - r.t;
      if (dt3 < 8 || dt3 > 48.1) continue;
      for (let u = i + 1; u < rows.length && path[0].length < 18; u++) {
        const v = rows[u];
        if (!at(v, cut) || !two(v) || abs4(v.t - rows[u - 1].t - dt3) > Math.max(1.4, dt3 * 0.12) || path.some((list, h) => !aligned(list.at(-1), v.js[h]) || list.length > 1 && (list[1].x - list[0].x) * (v.js[h].x - list.at(-1).x) < 0)) break;
        v.js.forEach((j, k) => path[k].push(j));
      }
      const n = path[0].length;
      if (n < 4 || path.some((p) => abs4(p[0].x - p.at(-1).x) < 3.9) || path[0].some((j, b) => path[1][b].x - j.x < 1.75)) continue;
      path.forEach((list, b) => arc2(list, b ? "R" : "L", seq, q, "parallel", at(rows[i + n], cut) ? rows[i + n] : null));
      for (let u = i; u < i + n; u++) followAir(rows[u], rows[u].js);
      i += n - 1;
    }
  }
  function framedFans(rows, q, seq) {
    for (let i = 0; i < rows.length - 3; i++) {
      const r = rows[i];
      if (!r.js.length || r.js.length > 3 || r.held.length || r.rubbingHand) continue;
      for (const a of r.js) {
        if (!freeTap(a) || a.read < 70) continue;
        const cut = r.t + Math.min(a.read, 500), dt3 = rows[i + 1].t - r.t, run = [a];
        if (dt3 < 8 || dt3 > 54) continue;
        let dir3 = 0, back = -1;
        for (let p2 = i + 1; p2 < rows.length && run.length < 26; p2++) {
          const v = rows[p2], prev = run.at(-1);
          if (!at(v, cut) || !v.js.length || v.js.length > 3 || v.held.length || v.rubbingHand || abs4(v.t - prev.t - dt3) > Math.max(1.45, dt3 * 0.12)) break;
          const next2 = v.js.filter((j) => freeTap(j) && aligned(prev, j));
          if (next2.length !== 1) break;
          const b = next2[0], d = Math.sign(b.x - prev.x);
          if (dir3 && d !== dir3) {
            if (back >= 0 || run.length < 4) break;
            back = run.length - 1;
          }
          dir3 = d;
          run.push(b);
          if (v.js.length > 1) {
            const u = rows[p2 + 1];
            if (back >= 0 || run.length < 4 || !at(u, cut) || u.js.length !== 1 || !freeTap(single2(u)) || !aligned(b, single2(u)) || d * (single2(u).x - b.x) > 0 || abs4(u.t - v.t - dt3) > 1.5) break;
          }
        }
        const n = run.length;
        if (n < 4 || back > 0 && n - 1 - back < 3 || hasPrefix(rows[i - 1], a, dt3, Math.sign(run[1].x - a.x))) continue;
        const last = run.at(-1), end = rows[i + n - 1], next = at(rows[i + n], cut) ? rows[i + n] : null;
        const xs = run.map((j) => j.x), span = Math.max(...xs) - Math.min(...xs);
        if (span < 3.9) continue;
        const extras = run.flatMap((j, z) => rows[i + z].js.filter((b) => b !== j));
        const flights = run.flatMap((j, z) => rows[i + z].as);
        if (flights.some((v) => v.spring || v.n.airDir?.startsWith("down") || v.n.kind === "airslide" && v.t !== last.t)) continue;
        if (extras.some((j) => !tap5(j) && j.n.kind !== "flick" && !(j.t === last.t && ["slide", "hold"].includes(j.n.kind)) || j.fixed && j.flow !== "boundary" && !j.stroke)) continue;
        if (extras.some((v) => extras.some((b) => b.t === v.t && abs4(b.x - v.x) > 5))) continue;
        const lead = extras.find((j) => j.t === a.t), exit = extras.find((j) => j.t === last.t);
        if (dt3 > 48.1 && !(exit && tap5(exit) && exit.n.isEx && dir3 * (last.x - exit.x) > 6 && next && next.t - last.t < dt3 && single2(next) && aligned(exit, single2(next)))) continue;
        const prior = rows[i - 1], p = prior && single2(prior), reset = p?.stroke && a.t - p.t < 55 && abs4(p.x - a.x) > 6;
        const repeat = next && next.t - last.t < 56 && next.js.some((j) => abs4(j.x - last.x) > 6);
        const start = a.fixed ?? (lead?.fixed ? opposite(lead.fixed) : lead ? a.x < lead.x ? "L" : "R" : null);
        const close = exit?.fixed ? opposite(exit.fixed) : exit ? last.x < exit.x ? "L" : "R" : null;
        const after = at(rows[i + n + 1], cut) ? rows[i + n + 1] : null;
        const answer = repeat && next.js.length <= 2 && next.js.every((j) => tap5(j) && width4(j) >= 1.9 && dir3 * (last.x - j.x) > 4.2) && !next.as.length && (!after || after.t - next.t >= 65);
        const needReturn = answer && !a.fixed && back < 0 && span >= 7 && (!prior || r.t - prior.t >= 62) && !extras.length && !flights.length;
        const wait = p?.stroke && p.flow === "arc" && r.t - p.t >= 60 && r.t - p.t <= 206 && abs4(p.x - a.x) < 0.8 && p.stroke.dir === -dir3 && !extras.length && !flights.length && !prior.as.length && !repeat && back < 0 && span >= 8 && p.stroke.origin !== p.t;
        const preceding = dt3 > 48.1 ? home2(a.x) : null;
        const post = r.as.find((v) => v.sustain && !v.spring && v.n.endMs > last.t - 20 && Math.abs(v.x - a.x) < 3.5 && r.as.every((b) => !b.spring));
        const airExit = end.as.find((v) => v.n.kind === "airslide" && abs4(v.x - last.x) < 2.1);
        const h = start || preceding || (post ? opposite(home2(post.x)) : null) || (reset ? opposite(p.h) : wait ? p.h : airExit || needReturn ? home2(last.x) : !repeat && close ? close : abs4(a.x - 8) >= 3 ? home2(a.x) : home2((a.x + last.x) * 0.5));
        if (extras.some((j) => j.fixed === h)) continue;
        arc2(run, h, seq, q, "arc", next);
        const flush = dt3 <= 14 && flights.length === n && run.every((j, b) => j.n.isEx && rows[i + b].as.length === 1 && rows[i + b].as[0].n.airDir?.startsWith("up") && !rows[i + b].as[0].sustain);
        if (back < 0 && !extras.length && (flush || !flights.length || flights.every((v) => v.t === last.t)) && (!prior || r.t - prior.t >= 55) && (!next || next.t - last.t >= 55) && cut > last.t + 56)
          coastFan(run, flush ? 3 : 2);
        if (post) {
          for (const task of r.as) if (!task.fixed && task.sustain) air(task, opposite(h));
        }
        for (const j of extras) if (!j.fixed) {
          if (["slide", "hold"].includes(j.n.kind) && j.n.endMs - j.t > 150) {
            j.h = j.entry.hand = opposite(h);
            continue;
          }
          fix(j, opposite(h), "boundary");
          if (tap5(j)) {
            j.beat = extras.some((o) => o !== j && o.t === j.t) ? "palm" : "beat";
            j.palmAt = j.x;
          }
        }
        if (airExit) air(airExit, h);
        if (!extras.length && flights.length >= 3 && last.t - a.t > 99 && flights.every((v) => !v.sustain)) {
          for (const v of flights) if (v.t - a.t < 60 && !v.fixed) air(v, opposite(h));
        }
        for (let z = i; z < i + n; z++) followAir(rows[z], rows[z].js);
        i += n - 2;
        break;
      }
    }
  }
  function counterSwipes(rows, q, seq) {
    for (let i = 0; i + 4 < rows.length; i++) {
      const start = rows[i], a = start.js.find(tap5), f = start.js.find((j) => j.n.kind === "flick");
      if (start.js.length !== 2 || !a || !f || abs4(a.x - f.x) < 8 || !freeTap(a) || f.fixed) continue;
      const dir3 = Math.sign(f.x - a.x), path = [], swipes = [], cut = start.t + Math.min(a.read, 355);
      const dt3 = rows[i + 1].t - start.t;
      if (dt3 < 16 || dt3 > 44) continue;
      for (let b2 = i; b2 < rows.length && path.length < 16; b2++) {
        const r = rows[b2], v = r.js.find(freeTap), s = r.js.find((j) => j.n.kind === "flick" && !j.fixed);
        if (!at(r, cut) || !v || r.held.length || r.rubbingHand || r.js.length !== (s ? 2 : 1) || path.length && (abs4(r.t - path.at(-1).t - dt3) > 1.5 || !aligned(path.at(-1), v) || dir3 * (v.x - path.at(-1).x) <= 0)) break;
        if (s && swipes.length && dir3 * (s.x - swipes.at(-1).x) >= 0) break;
        path.push(v);
        if (s) swipes.push(s);
        if (r.as.length) break;
      }
      const n = path.length, b = path.at(-1), g = swipes.at(-1);
      if (n < 5 || swipes.length < 4 || g.t !== b.t || abs4(b.x - a.x) < 9 || dir3 * (b.x - g.x) < 7 || swipes.some((s) => abs4(s.x + path.find((j) => j.t === s.t).x - 16) > 2.7)) continue;
      const h = home2(a.x);
      arc2(path, h, seq, q, "crossFan", null);
      path[0].stroke.deck = 0.671;
      const m = stroke(swipes, opposite(h), "crossBrush", seq, q);
      m.nodes = swipes.map((s) => s.x);
      m.nodes[m.nodes.length - 1] -= m.dir * 0.55;
      m.roll = m.dir;
      for (let z = i; z < i + n; z++) followAir(rows[z], rows[z].js);
      i += n - 1;
    }
  }
  function brushTurns(rows, q, seq) {
    for (let i = 0; i + 6 < rows.length; i++) {
      const r = rows[i], b = single2(rows[i + 1]);
      if (!b || b.n.kind !== "flick" || r.held.length || r.js.length !== 2 || r.js.some((j2) => j2.fixed || !tap5(j2))) continue;
      const j = r.js.find((v) => aligned(v, b) && abs4(v.x - 8) > 4.5);
      if (!j) continue;
      const base = r.js.find((t) => t !== j), dir3 = Math.sign(b.x - j.x);
      if (abs4(j.x - base.x) < 8 || dir3 * (j.x - 8) > 0) continue;
      const cut = r.t + Math.min(j.read, 430), dt3 = b.t - r.t, path = [j];
      if (dt3 < 14 || dt3 > 44) continue;
      let turn = 0;
      for (let z = i + 1; z < rows.length; z++) {
        const v = rows[z], p = path.at(-1);
        if (!at(v, cut) || v.held.length || v.rubbingHand || v.js.length > 2 || abs4(v.t - p.t - dt3) > 1.5) break;
        const u = v.js.find((t) => !t.fixed && aligned(p, t) && (t.n.kind === "flick" || tap5(t) && t.n.isEx));
        if (!u || width4(u) > 4) break;
        if ((u.x - p.x) * dir3 < 0) {
          if (!turn) turn = path.length - 1;
        } else if (turn) break;
        path.push(u);
        if (v.js.length === 2 || v.as.length) break;
      }
      const e = path.at(-1), last = rows[i + path.length - 1], pulse2 = last.js.find((u) => u !== e);
      if (turn < 3 || path.length - turn < 4 || abs4(j.x - e.x) > 1.5 || !tap5(pulse2) || pulse2.fixed || abs4(pulse2.x - base.x) > 2.2 || !tap5(path[turn]) || path.filter(tap5).length > 3) continue;
      const h = home2(j.x), m = stroke(path, h, "brushTurn", seq, q, "return");
      m.nodes = path.map((t) => t.x);
      m.roll = -dir3;
      m.nodes[m.nodes.length - 1] += dir3 * 0.6;
      for (const t of [base, pulse2]) {
        fix(t, opposite(h), "outside");
        t.beat = "beat";
      }
      followAir(r, r.js);
      followAir(last, last.js);
      i += path.length - 1;
    }
  }
  function coastFan(path, maxPad = 2) {
    const first = path[0], last = path.at(-1), m = first.stroke;
    if (m.blade || width4(first) < 2 || width4(last) < 2 || first.read < 160 || first.t < 25) return;
    const start = Math.floor(first.t * 0.12 + 1e-6), end = Math.floor(last.t * 0.12 + 1e-6), n = end - start;
    const d = Math.sign(last.x - first.x), dx = abs4(last.x - first.x);
    if (dx < n * 1.04 || n < 2 || path.some((a) => !tap5(a))) return;
    const pad = Math.min(maxPad, Math.ceil((dx / 0.958 - n) * 0.5));
    const trim = Math.max(0, (dx - (n + pad * 2) * 0.963) * 0.5);
    const p = first.x + d * Math.min(trim, width4(first) / 2 - 0.56);
    const t = last.x - d * Math.min(trim, width4(last) / 2 - 0.56);
    if (path.some((j, i) => abs4(p + (t - p) * i / (path.length - 1) - j.x) > width4(j) * 0.5 - 0.13)) return;
    m.start = start - pad;
    m.steps = n + pad * 2;
    m.originX = p;
    m.lastX = t;
    first.runIn = pad;
    last.runOut = pad;
  }
  function backedFans(rows, q, seq) {
    for (let i = 0; i + 3 < rows.length; i++) {
      const r = rows[i];
      if (!r.js.length || r.js.length > 4 || r.rubbingHand) continue;
      const support2 = [...r.held, ...r.js.filter((z) => z.n.kind === "hold" || z.n.kind === "slide")];
      if (!support2.length || support2.length > 4 || support2.some((z) => z.fixed || z.fork || z.flow || width4(z) < 1.75)) continue;
      const a = r.js.find(freeTap);
      if (!a || a.fixed || a.read < 115) continue;
      const extra = r.js.filter((j) => j !== a && !support2.includes(j));
      if (extra.length > 1 || extra.some((u2) => !freeTap(u2) || u2.fixed || !support2.some((s2) => s2.t === r.t && abs4(s2.x - u2.x) < 1.1))) continue;
      const cut = r.t + Math.min(a.read, 510), dt3 = rows[i + 1].t - r.t;
      if (dt3 < 10 || dt3 > 48.1) continue;
      const path = [a];
      let dir3 = 0, turn = -1;
      for (let z = i + 1; z < rows.length && path.length < 24; z++) {
        const v = rows[z], b = single2(v), p2 = path.at(-1);
        if (!at(v, cut) || !freeTap(b) || b.fixed || v.rubbingHand || v.held.some((j) => !support2.includes(j)) || abs4(v.t - p2.t - dt3) > Math.max(1.5, dt3 * 0.12) || !aligned(p2, b)) break;
        const d = Math.sign(b.x - p2.x);
        if (dir3 && dir3 !== d) {
          if (turn >= 0 || path.length < 4) break;
          turn = path.length - 1;
        }
        dir3 = d;
        path.push(b);
        if (v.as.length) break;
      }
      const last = path.at(-1), n = path.length, edge = path[turn > 0 ? turn : n - 1];
      if (n < 4 || turn >= 0 && n - 1 - turn < 3 || abs4(edge.x - a.x) < 3.9 || hasPrefix(rows[i - 1], a, dt3, Math.sign(path[1].x - a.x))) continue;
      const band3 = (t) => support2.filter((s2) => s2.n.endMs >= t - 1).map((j) => spanAt(j.n, t, cut));
      const seat2 = (t) => {
        const bands = band3(t);
        return [Math.max(0, ...bands.map((v) => v[0])), Math.min(16, ...bands.map((v) => v[1]))];
      };
      if (path.some((b) => {
        const [lo2, hi2] = seat2(b.t);
        return hi2 - lo2 < 0.77;
      })) continue;
      const [l, u] = seat2(a.t), centre5 = (l + u) * 0.5;
      if (u - l >= 9 && abs4(centre5 - 8) < 2 && support2.some((j) => j.n.kind === "slide" && j.n.nodes?.length > 8)) continue;
      const broad = support2.length === 1 && u - l >= 8.5 && extra.length === 0;
      const prev = rows[i - 1], p = prev && single2(prev);
      const relay = broad && p?.stroke && a.t - p.t < 75 && abs4(a.x - p.x) > 5.2;
      const s = relay ? p.h : !broad && abs4(centre5 - 8) > 1.9 ? home2(centre5) : opposite(home2(a.x)), h = opposite(s);
      if (abs4(a.x - centre5) < 1.55 && u - l < 4 || extra.some((j) => j.x < l - 1 || j.x > u + 1)) continue;
      const airList = path.flatMap((_, z) => rows[i + z].as);
      if (airList.some((v) => v.spring || v.fixed || v.t !== last.t || v.n.airDir?.startsWith("down"))) continue;
      const next = at(rows[i + n], cut) ? rows[i + n] : null;
      arc2(path, h, seq, q, "backed", next);
      const m = a.stroke;
      m.bands = support2.concat(extra);
      m.partner = s;
      m.fold = broad;
      if (broad && p?.n.kind === "flick" && a.t - p.t <= 42 && abs4(a.x - p.x) > 6)
        p.releaseAt = a.t;
      for (const j of extra) fix(j, s, "sustainBeat");
      for (const v of airList) air(v, h);
      i += path.length - 1;
    }
  }
  function flickFeeds(rows, q, seq) {
    for (let i = 0; i + 4 < rows.length; i++) {
      const r = rows[i], a = r.js.find((j) => j.n.kind === "flick");
      if (!a || a.fixed || contactWidth(a) > 4.1 || contactWidth(a) < 1 || r.rubbingHand || a.read < 102 || r.js.length > 2 || r.held.some((b) => b.n.kind !== "hold" || width4(b) < 15.8)) continue;
      const path = [a], dt3 = rows[i + 1].t - r.t, cut = r.t + Math.min(a.read, 416);
      if (dt3 < 12 || dt3 > 41) continue;
      let dir3 = 0;
      for (let z = i + 1; z < rows.length && path.length < 20; z++) {
        const row = rows[z], p = path.at(-1), b = single2(row);
        if (!at(row, cut) || !b || b.fixed || b.n.kind !== "flick" || row.as.length || row.rubbingHand || abs4(row.t - p.t - dt3) > 1.5 || !aligned(p, b) || dir3 * (b.x - p.x) < 0) break;
        path.push(b);
        dir3 = Math.sign(b.x - p.x);
      }
      const next = rows[i + path.length], end = path.at(-1);
      if (path.length < 5 || abs4(end.x - a.x) < 5 || !at(next, cut) || !freeTap(single2(next)) || next.t - end.t > 52 || dir3 * (end.x - next.js[0].x) < 5.5) continue;
      const prev = rows[i - 1];
      if (prev && !r.held.length && abs4(a.t - prev.t - dt3) < 1.3 && prev.js.some((j) => (tap5(j) || j.n.kind === "flick") && aligned(j, a) && dir3 * (a.x - j.x) > 0)) continue;
      const other6 = r.js.find((z) => z !== a);
      if (other6 && (!tap5(other6) || other6.fixed || abs4(other6.x - a.x) < 6) || r.as.some((b) => b.fixed || b.spring || b.sustain)) continue;
      const h = home2(a.x), m = stroke(path, h, "feed", seq, q, "brush");
      m.nodes = path.map((j) => j.x);
      m.nodes[m.nodes.length - 1] -= dir3 * 0.43;
      m.roll = dir3;
      end.releaseAt = Math.min(next.t, end.t + 25);
      if (other6) {
        fix(other6, opposite(h), "pulse");
        other6.beat = "beat";
      }
      for (const sky of r.as) air(sky, opposite(h));
      if (r.held.length) {
        m.bands = r.held;
        m.partner = opposite(h);
        m.fold = true;
      }
      i += path.length - 1;
    }
  }
  function sustainedReturns(rows, q, seq) {
    for (let i = 0; i + 6 < rows.length; i++) {
      const r = rows[i], pad = r.held.concat(r.js.filter((j) => j.n.kind === "hold"));
      if (pad.length !== 1 || pad[0].n.kind !== "hold" || pad[0].fixed || width4(pad[0]) < 15.9 || r.as.length !== 1 || r.as[0].fixed || r.as[0].spring || !r.as[0].n.airDir?.startsWith("up")) continue;
      const pair2 = r.js.filter((j) => j !== pad[0]);
      if (pair2.length !== 2 || !pair2.every((j) => freeTap(j) && !j.fixed && j.n.isEx && abs4(j.x - 8) > 4.5) || home2(pair2[0].x) === home2(pair2[1].x) || r.rubbingHand) continue;
      const pulse2 = pair2.find((j) => r.as[0].x >= j.n.l && r.as[0].x < j.n.r + 1);
      if (!pulse2) continue;
      const a = pair2.find((j) => j !== pulse2), path = [a], dt3 = rows[i + 1].t - a.t, cut = a.t + Math.min(a.read, 460);
      if (dt3 < 18 || dt3 > 46 || !at(rows[i + 6], cut)) continue;
      const h = home2(a.x), sign5 = h === "R" ? -1 : 1;
      let turn = -1;
      for (let z = i + 1; z < rows.length && path.length < 16; z++) {
        const v = rows[z], b = single2(v), p = path.at(-1);
        if (!at(v, cut) || !freeTap(b) || b.fixed || !aligned(p, b) || v.as.length || v.rubbingHand || v.held.length !== 1 || v.held[0] !== pad[0] || abs4(b.t - p.t - dt3) > 1.3) break;
        if (sign5 * (b.x - p.x) < 0) {
          if (turn < 0) turn = path.length - 1;
        } else if (turn >= 0) break;
        path.push(b);
      }
      const last = path.at(-1), u = rows[i + path.length];
      if (turn < 3 || path.length - 1 - turn < 3 || step(path[turn], sign5) < 4.7 || abs4(last.x - a.x) > 4.3 || !at(u, cut) || abs4(u.t - last.t - dt3) > 1.4 || !u.js.some((j) => tap5(j) && j.n.isEx && aligned(last, j) && home2(j.x) === h)) continue;
      arc2(path, h, seq, q, "padReturn", u);
      const m = a.stroke;
      m.bands = pad;
      m.fold = true;
      m.partner = opposite(h);
      fix(pulse2, m.partner, "pulse");
      pulse2.beat = "beat";
      air(r.as[0], m.partner);
      last.releaseAt = u.t;
      i += path.length - 1;
    }
  }
  function gateRest(rows, q) {
    let prior = null;
    for (let i = 0; i + 5 < rows.length; i++) {
      const r = rows[i];
      if (r.held.length || r.js.length !== 2 || r.as.length || r.rubbingHand || !r.js.every((j) => j.n.kind === "hold" && j.n.isEx && !j.fixed && width4(j) >= 2)) continue;
      const [a, b] = r.js.slice().sort((u2, v) => u2.x - v.x), u = rows[i + 1], c = single2(u), cut = a.t + Math.min(a.read, 460);
      if (!at(u, cut) || a.n.r + 1 !== b.n.l || abs4(a.n.endMs - u.t) > 0.2 || abs4(b.n.endMs - u.t) > 0.2 || u.t - r.t < 85 || u.t - r.t > 235 || u.as.length !== 2 || !freeTap(c) || c.fixed || abs4(c.x - 8) < 5.5 || !u.as.every((v) => v.n.airDir?.startsWith("up") && !v.sustain && !v.fixed && !v.spring)) continue;
      const dir3 = c.x < 8 ? 1 : -1, span = rows[i + 2].t - u.t;
      if (span > 34 || span < 12) continue;
      let last = c, count = 1;
      for (let z = i + 2; z < rows.length; z++) {
        const f = rows[z], p = single2(f);
        if (!at(f, cut) || !freeTap(p) || p.fixed || !aligned(last, p) || dir3 * (p.x - last.x) < 0 || abs4(f.t - last.t - span) > 1.2 || f.held.length || f.as.length) break;
        last = p;
        count++;
      }
      if (count < 5 || abs4(last.x - c.x) < 11.5) continue;
      const relay = prior && r.t - prior.end <= 45 && prior.dir === -dir3;
      const h = relay ? prior.h : opposite(home2(c.x));
      fix(a, h, "rest");
      fix(b, h, "rest");
      a.restAt = b.restAt = b.n.l;
      fix(c, opposite(h), "boundary");
      for (const v of u.as) air(v, h);
      prior = { end: last.t, dir: dir3, h };
    }
  }
  function threadFans(rows, q, seq) {
    for (let i = 1; i + 7 < rows.length; i++) {
      const r = rows[i], a = single2(r), feed = single2(rows[i - 1]);
      if (!freeTap(a) || a.fixed || !feed || feed.flow !== "feed" || r.t - feed.t > 45 || r.as.length || r.held.some((j) => j.n.kind !== "hold" || width4(j) < 15.8) || abs4(a.x - feed.x) < 10) continue;
      const pitch = r.t - feed.t, cut = r.t + Math.min(a.read, 480), dir3 = Math.sign(feed.x - a.x);
      const entry2 = [a], b0 = r.held.slice();
      if (a.read < 300 || pitch < 14) continue;
      let z = i + 1;
      for (; z < rows.length; z++) {
        const row = rows[z], j = single2(row), p2 = entry2.at(-1);
        if (!at(row, cut) || !freeTap(j) || j.fixed || row.as.length || row.rubbingHand || !aligned(p2, j) || dir3 * (j.x - p2.x) < 0 || abs4(row.t - p2.t - pitch) > 1.4 || row.held.some((v) => !b0.includes(v))) break;
        entry2.push(j);
      }
      const pivot = rows[z], p = entry2.at(-1);
      if (!at(pivot, cut) || entry2.length < 3 || pivot.js.length !== 3 || pivot.as.length || pivot.rubbingHand || abs4(pivot.t - p.t - pitch) > 1.4 || pivot.js.some((j) => j.fixed)) continue;
      const edge = pivot.js.find((j) => freeTap(j) && j.n.isEx && abs4(j.x - feed.x) < 1.5);
      const rail3 = pivot.js.find((j) => j.n.kind === "slide" && width4(j) <= 4 && j.n.endMs <= cut);
      const tap0 = pivot.js.find((j) => j !== edge && freeTap(j) && rail3 && abs4(j.x - rail3.x) < 0.2 && aligned(p, j));
      if (!tap0 || !edge || !rail3 || dir3 * (tap0.x - p.x) < 0 || rail3.n.endMs - pivot.t < pitch * 1.7) continue;
      const exit = [edge], sky = [], bands = b0.concat([rail3, tap0]);
      for (let w3 = z + 1; w3 < rows.length; w3++) {
        const row = rows[w3], j = single2(row), last = exit.at(-1);
        if (!at(row, cut) || !freeTap(j) || j.fixed || !j.n.isEx || row.rubbingHand || row.held.some((v) => !bands.includes(v)) || abs4(row.t - last.t - pitch) > 1.4 || dir3 * (last.x - j.x) <= 0 || !aligned(last, j)) break;
        sky.push(...row.as);
        exit.push(j);
      }
      const end = exit.at(-1), span = spanAt(rail3.n, rail3.n.endMs, cut);
      if (exit.length < 6 || abs4(end.x - a.x) > 1.5 || abs4((span[0] + span[1]) / 2 - edge.x) > 1.5 || !sky.length || sky.some((v) => v.fixed || v.spring || abs4(v.t - rail3.n.endMs) > 1.2 || abs4(v.x - edge.x) > 2.1 || v.n.airDir?.startsWith("down"))) continue;
      const upper = feed.h, lower = opposite(upper);
      arc2(entry2, lower, seq, q, "threadIn", pivot);
      const incoming = a.stroke;
      if (b0.length) {
        incoming.bands = b0;
        incoming.partner = upper;
        incoming.fold = true;
      }
      p.releaseAt = pivot.t;
      arc2(exit, upper, seq, q, "threadOut", at(rows[z + exit.length], cut) ? rows[z + exit.length] : null);
      edge.stroke.bands = bands;
      edge.stroke.partner = lower;
      edge.stroke.fold = true;
      edge.stroke.distinct = rail3;
      fix(tap0, lower, "sustainBeat");
      rail3.h = rail3.entry.hand = lower;
      for (const v of sky) air(v, lower);
      i = z + exit.length - 1;
    }
  }
  var clamp8 = (v, l, r) => Math.max(l, Math.min(r, v));
  function coupledGrip(cells, L, R, k, info) {
    if (cells.some((c) => c.hazard)) return false;
    if (cells.some((c) => c.j.airSeat) && airSeats(cells, L, R, k, info)) return true;
    if (cells.length >= 4 && blindFans(cells, L, R, k, info)) return true;
    if (cells.length >= 3 && parallelSide(cells, L, R, k, info)) return true;
    const press = cells.find((c) => c.j.entryHand);
    if (press && inwardGrip(cells, L, R, k, info)) return true;
    const step2 = cells.find((c) => c.j.stepSwipes);
    if (step2) {
      const move = step2.j.stepSwipes.find((v) => k >= v.first && k <= v.end);
      if (move && twoRails(cells, move, L, R, k)) return true;
    }
    const support2 = cells.find((c) => c.j.holdSeats);
    if (support2) {
      const seg = support2.j.holdSeats.find((v) => k >= v.first && k <= v.end);
      if (seg && seatHold(cells, support2, seg, L, R, k)) return true;
    }
    if (!cells.some((c) => c.j.flow)) return false;
    if (cells.length === 2 && cells.every((c) => c.j.flow === "rest" && c.j.fixed === cells[0].j.fixed)) {
      const h = cells[0].j.fixed, s = h === "L" ? -1 : 1, x2 = cells[0].j.restAt;
      const sheet = { mode: "join", ds: [1, 2], dots: [x2 - s * 0.3, x2 + s * 0.3], deck: 0.68, rigid: true };
      for (const c of cells) {
        c.sheet = sheet;
        c.locked = h;
        c.l = x2 - 0.3;
        c.r = x2 + 0.3;
        c.x = x2;
      }
      L.slots[k] = h === "L" ? cells : [];
      R.slots[k] = h === "R" ? cells : [];
      return true;
    }
    const sweep = cells.find((c) => c.j.stroke?.bands), m = sweep?.j.stroke;
    if (m) {
      const side7 = cells.filter((c) => c !== sweep && !c.j.fixed);
      const partner = cells.filter((c) => c !== sweep && c.j.fixed);
      if (partner.some((c) => c.j.fixed !== m.partner)) return false;
      if (m.fold && (!m.distinct || !cells.some((c) => c.j === m.distinct)) && side7.length && side7.every((c) => m.bands.includes(c.j) && !c.wave && c.bar && c.l <= sweep.x - 0.11 && c.r >= sweep.x + 0.11)) {
        sweep.merged = side7.map((c) => c.j);
        L.slots[k] = m.h === "L" ? [sweep] : partner;
        R.slots[k] = m.h === "R" ? [sweep] : partner;
        return true;
      }
      if (partner.length && partner.some((c) => !m.bands.includes(c.j))) return false;
      side7.push(...partner);
      if (side7.some((c) => !m.bands.includes(c.j) || c.wave)) return false;
      if (side7.length) {
        const bands = side7.map((c) => spanAt(c.j.n, k / 0.12, k / 0.12 + c.j.read));
        const low = Math.max(...bands.map((a) => a[0])), high = Math.min(...bands.map((a) => a[1]));
        if (high - low < 0.72) return false;
        const x2 = (low + high) / 2, d = Math.min(0.43, (high - low) / 2 - 0.1), s = m.partner === "L" ? -1 : 1;
        const sheet = { mode: "glide", ds: [1, 2], dots: [x2 - s * d, x2 + s * d], deck: 0.665, rigid: true };
        for (const c of side7) {
          c.sheet = sheet;
          c.locked = m.partner;
          c.x = x2;
          c.l = x2 - d;
          c.r = x2 + d;
        }
      }
      L.slots[k] = m.h === "L" ? [sweep] : side7;
      R.slots[k] = m.h === "R" ? [sweep] : side7;
      return true;
    }
    const bundle = cells.filter((c) => c.j.flow === "post" || c.j.flow === "carry");
    if (bundle.length) {
      const leader = bundle[0].j, owner = leader.carryArm ?? leader.fixed;
      if (!owner || bundle.some((c) => (c.j.carryArm ?? c.j.fixed) !== owner || k > c.j.carryEnd)) return false;
      if (leader.carryArm && cells.some((c) => c.j.flow && !bundle.includes(c) && c.j.flow !== "outer")) return false;
      const cover = cells.filter((c) => !c.j.flow);
      if (cover.some((c) => c.on || !leader.coveredRails?.includes(c.j) && (c.kind !== "hold" || width4(c.j) < 7.5))) return false;
      const stack = bundle.concat(cover), post = bundle[0].j.flow === "post", s = owner === "L" ? -1 : 1;
      const bands = stack.map((c) => c.wave?.w > 3 ? [c.wave.x - 1.2, c.wave.x + 1.2] : spanAt(c.j.n, k / 0.12, k / 0.12 + c.j.read));
      const l = Math.max(...bands.map((a) => a[0])), r = Math.min(...bands.map((a) => a[1]));
      if (l - r > 1.68) return false;
      const d = clamp8((l - r) / 2 + 0.22, 0.42, 1.17);
      const x2 = clamp8((l + r) / 2, d + 0.24, 15.76 - d);
      const ds = d > 0.71 ? [1, 2, 3, 4] : [1, 2];
      const dots = ds.map((_, i) => x2 + s * d * (2 * i / (ds.length - 1) - 1));
      if (bands.some(([l2, r2]) => !dots.some((v) => v >= l2 + 0.08 && v <= r2 - 0.08))) return false;
      const sheet = { mode: ds.length > 2 ? "spread" : "glide", ds, dots, deck: post ? 0.695 : 0.635, rigid: true };
      for (const c of stack) {
        c.sheet = sheet;
        c.locked = owner;
        c.x = x2;
        c.l = x2 - d;
        c.r = x2 + d;
      }
    } else if (cells.some((c) => !c.j.fixed)) return false;
    L.slots[k] = [];
    R.slots[k] = [];
    for (const c of cells) {
      const h = c.locked || c.j.fixed;
      (h === "L" ? L : R).slots[k].push(c);
    }
    return true;
  }
  function corridors(tracks, jobs, info, preview) {
    const { L, R } = tracks;
    let mask;
    for (const j of jobs) {
      if (!j.flow && !j.airSeat) continue;
      if (!mask) mask = L.freePass = R.freePass = new Uint8Array(L.n);
      const stop = Math.min(j.stop, j.carryEnd ?? j.airSeat?.to ?? j.stop);
      mask.fill(1, j.k, Math.min(L.n, stop + 1 + (j.flow === "red" ? 33 : 12)));
    }
    if (mask) info.passage = true;
  }
  function carryMotion(tracks, preview, info) {
    if (!info.passage || preview < 9) return;
    for (const tr of [tracks.L, tracks.R]) {
      let last = -1e3, prev = null;
      for (let k = 0; k < tr.n; k++) {
        if (!tr.ground[k]) {
          if (prev?.flow === "red" && !tr.ribbon?.[k]) {
            const u = clamp8((k - last - 18) / 19, 0, 1);
            tr.x[k] = tr.x[last] + (tr.x[k] - tr.x[last]) * u * u * (3 - 2 * u);
          }
          continue;
        }
        const cells = tr.slots[k];
        const flow = cells.find((c) => c.j.flow && !(k > c.j.carryEnd))?.j;
        if (last >= 0 && k - last > 1 && (flow || prev) && !tr.ribbon?.[last] && !tr.ribbon?.[k]) {
          const red2 = prev?.flow === "red" && flow?.flow === "red";
          const circle = flow?.flow === "circle" && flow.arcFrom != null;
          const recover = prev?.flow === "accent" || flow?.flow === "accent" || prev?.stroke?.coupled || flow?.stroke?.coupled || prev?.flow === "cascade" || flow?.flow === "cascade" || circle || flow?.flow === "outward";
          const gap2 = k - last, allowed = Math.min(preview - 2, 22);
          const launch = flow?.airLaunch;
          if (launch && last <= launch.k + 2 && last >= launch.k - 14 && k > launch.k + 4) {
            const from = Math.max(last, launch.k), a = tr.x[from];
            const grounded = flow.stroke?.coupled;
            const b = grounded ? flow.stroke.originX ?? flow.stroke.nodes[0] : launch.x + tr.s * 0.68;
            const slope = Math.abs(b - a) / (k - from);
            const drive = clamp8(2 * (0.92 / Math.max(0.01, slope) - 1), 0.04, 1);
            for (let i = from + 1; i < k; i++) {
              if (tr.ribbon?.[i] || tr.ground[i]) continue;
              const u = (i - from) / (k - from), v = (1 - drive) * u + drive * u * u * (3 - 2 * u);
              const fine = i >= k - 3 ? clamp8((i - k + 3) / 3, 0, 1) : 0;
              tr.x[i] = a + (b - a) * v + (tr.x[k] - b) * fine;
            }
            prev = flow;
            last = k;
            continue;
          }
          if (gap2 <= Math.max(allowed, red2 ? 37 : 0) || flow || prev?.flow === "landing") {
            const a = tr.x[last], b = tr.x[k], span = Math.abs(a - b);
            const length = Math.min(gap2, allowed, red2 ? Math.max(6, Math.ceil(2.5 * span)) : allowed);
            const from = k - length, origin2 = tr.x[from];
            for (let i = from + 1; i < k; i++) {
              if (tr.ribbon?.[i] || tr.ground[i]) continue;
              const u = clamp8((i - from) / length, 0, 1);
              const strength = clamp8(2 * (0.965 * length / Math.max(0.01, Math.abs(b - origin2)) - 1), 0, recover ? 0.24 : 0.5);
              const e = (1 - strength) * u + strength * u * u * (3 - 2 * u);
              tr.x[i] = origin2 + (b - origin2) * e;
            }
          }
        }
        prev = flow;
        last = k;
      }
    }
  }
  function crushScrubs(rows, q, seq) {
    for (let i = 0; i + 5 < rows.length; i++) {
      const r = rows[i], airParts = r.as.filter((a2) => a2.sustain && a2.n.kind === "crush");
      if (!airParts.length || r.js.length !== 2 || r.held.length || r.rubbingHand || r.as.some((a2) => a2.spring || a2.fixed || a2.n.airDir?.startsWith("down")) || r.js.some((j) => !tap5(j) || j.fixed || !j.n.isEx || width4(j) < 5)) continue;
      const centre5 = airParts.reduce((s, a2) => s + a2.x, 0) / airParts.length;
      if (abs4(centre5 - 8) < 1.6) continue;
      const sky = home2(centre5), h = opposite(sky), a = r.js.find((j) => home2(j.x) === h), pulse2 = r.js.find((j) => j !== a);
      if (!a || home2(pulse2.x) !== sky || abs4(a.x - pulse2.x) < 6 || a.read < 288) continue;
      const pitch = rows[i + 1].t - a.t, cut = a.t + Math.min(a.read, 408);
      if (pitch < 36 || pitch > 68 || !at(rows[i + 5], cut) || airParts.some((v) => v.n.endMs < rows[i + 5].t)) continue;
      const run = [a];
      for (let z = i + 1; z < rows.length; z++) {
        const row = rows[z], j = single2(row), p = run.at(-1);
        if (row.t > (run.length < 6 ? cut : p.t + p.read) || !tap5(j) || j.fixed || row.as.length || row.held.length || abs4(row.t - p.t - pitch) > 1.6 || width4(j) < 5.5 || abs4(j.x - p.x) > 3.35 || Math.min(p.n.r + 1, j.n.r + 1) - Math.max(p.n.l, j.n.l) < 3.4) break;
        run.push(j);
      }
      if (run.length < 6 || abs4(run[5].x - centre5) > 3 || abs4(run[5].x - a.x) < 4) continue;
      fix(pulse2, sky, "skyStart");
      pulse2.beat = "beat";
      for (const b of r.as) air(b, sky);
      for (const j of run) fix(j, h, "skyRub");
      const m = seq(run, h, "rub", q);
      m.inAirPair = true;
      add3(q, "crushRub");
      i += run.length - 1;
    }
  }
  function landingHold(rows, q) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const r = rows[i], pad = r.held[0], rail3 = r.js.find((v) => v.n.kind === "slide");
      if (!pad || r.held.length > 4 || r.held.some((t) => t.n.kind !== "hold" || width4(t) < 15.8 || t.fixed) || r.js.length > 2 || !rail3 || rail3.fixed || rail3.read < 195 || width4(rail3) < 4 || abs4(rail3.x - 8) < 3) continue;
      const end = rail3.n.endMs, next = rows[i + 1], j = single2(next), until = r.t + Math.min(rail3.read, 460);
      if (end > until || !at(next, until) || abs4(next.t - end) > 1.5 || end - r.t < 180 || !tap5(j) || j.fixed || width4(j) < 3 || next.as.length || abs4(j.x - rail3.x) > 1.45 || r.held.some((t) => t.n.endMs <= end + 30)) continue;
      const dest = spanAt(rail3.n, end, until), x2 = (dest[0] + dest[1]) * 0.5, hand = home2(x2);
      if (home2(rail3.x) === hand || abs4(x2 - rail3.x) < 7 || dest[1] - dest[0] < 3.2) continue;
      const seg = {
        first: Math.floor((end - 62) * 0.12),
        end: Math.floor((end + 102) * 0.12),
        hand,
        x: x2,
        rail: rail3,
        notes: [j],
        pads: r.held.slice()
      };
      (pad.holdSeats ??= []).push(seg);
      for (let z = i + 2; z < rows.length; z++) {
        const t = rows[z], b = single2(t), p = seg.notes.at(-1);
        if (t.t - p.t > 240 || t.t - p.t > p.read || t.t > pad.n.endMs - 26 || t.as.length || t.held.length !== r.held.length || t.held.some((v) => !seg.pads.includes(v)) || !tap5(b) || b.fixed || width4(b) < 3 || abs4(b.x - j.x) > 2.15) break;
        seg.notes.push(b);
        seg.end = Math.floor((b.t + 86) * 0.12);
      }
      for (const b of seg.notes) {
        fix(b, opposite(hand), "freePulse");
        b.beat = "beat";
        b.palmAt = b.x;
      }
      add3(q, "exitHold");
    }
  }
  function seatHold(cells, base, seg, L, R, k) {
    if (cells.some((c) => !seg.pads.includes(c.j) && c.j !== seg.rail && !seg.notes.includes(c.j))) return false;
    const far = cells.filter((c) => seg.pads.includes(c.j) || c.j === seg.rail), pulse2 = cells.filter((c) => seg.notes.includes(c.j));
    const rail3 = far.find((c) => c.j === seg.rail), s = seg.hand === "R" ? 1 : -1;
    let x2 = seg.x;
    if (rail3) {
      const v = spanAt(seg.rail.n, k / 0.12, k / 0.12 + seg.rail.read);
      if (v[1] - v[0] < 1.6) return false;
      x2 = clamp8(x2, v[0] + 0.63, v[1] - 0.63);
    }
    const sheet = { mode: "glide", ds: [1, 2], dots: [x2 - s * 0.3, x2 + s * 0.3], deck: 0.665, rigid: true };
    for (const c of far) {
      c.sheet = sheet;
      c.locked = seg.hand;
      c.l = x2 - 0.3;
      c.r = x2 + 0.3;
      c.x = x2;
    }
    L.slots[k] = s > 0 ? pulse2 : far;
    R.slots[k] = s > 0 ? far : pulse2;
    return true;
  }
  function stepSwipes(rows, q) {
    for (const r of rows) {
      if (r.held.length !== 2 || r.as.length || r.js.length !== 2 || r.rubbingHand || r.held.some((j) => j.n.kind !== "slide" || j.flow || j.fixed || j.n.endMs < r.t + 86)) continue;
      const f = r.js.find((j) => j.n.kind === "flick"), b = r.js.find(tap5);
      if (!f || !b || f.fixed || b.fixed || f.read < 220 || !b.n.isEx || abs4(b.x - f.x) < 5.2 || width4(f) < 3.7 || width4(b) < 3.7 || home2(f.x) === home2(b.x)) continue;
      const dir3 = f.x < 8 ? -1 : 1, t = r.t, span = (j, k2) => spanAt(j.n, k2, t + 72);
      const coord = (j, k2) => {
        const a = span(j, k2);
        return (a[0] + a[1]) / 2;
      };
      const rail3 = r.held.find((j) => dir3 * (coord(j, t + 12) - coord(j, t)) > 8);
      if (!rail3) continue;
      const mid12 = r.held.find((j) => j !== rail3), pt = coord(mid12, t), p = coord(rail3, t), end = coord(rail3, t + 33);
      if (r.held.some((j) => j.t > t - 110) || abs4(pt - 8) > 1.3 || abs4(coord(mid12, t - 76) - pt) > 0.2 || abs4(coord(mid12, t + 65) - pt) > 0.2 || dir3 * (p - 8) > -5 || dir3 * (end - 8) < 5 || abs4(coord(rail3, t - 74) - p) > 0.25 || abs4(coord(rail3, t + 65) - end) > 0.25 || abs4(f.x - pt) > 3.5 || abs4(f.x - end) > 3.55 || width4(mid12) < 3) continue;
      const k = Math.floor(t * 0.12 + 1e-6), h = home2(f.x);
      const plan = { f, b, h, k, dir: dir3, rail: rail3, mid: mid12, pt, p, endX: end, first: k - 9, end: k + 8 };
      (rail3.stepSwipes ??= []).push(plan);
      fix(f, h, "stepBrush");
      fix(b, opposite(h), "stepBeat");
      b.beat = "beat";
      add3(q, "stepSwipes");
    }
  }
  function twoRails(cells, v, L, R, k) {
    const { h, rail: rail3, mid: mid12, b, f, dir: dir3, pt } = v, d = k - v.k;
    if (cells.length < 2 || cells.some((c) => c.j !== mid12 && c.j !== rail3 && c.j !== f && c.j !== b || c.wave)) return false;
    if (!cells.some((c) => c.j === rail3) || !cells.some((c) => c.j === mid12)) return false;
    const arm2 = h === "L" ? L : R, aux = h === "L" ? R : L;
    const a = cells.filter((c) => c.j === f || c.j === (d < 0 ? mid12 : rail3)), rest = cells.filter((c) => !a.includes(c));
    const toward2 = clamp8((d + 1) / 6, 0, 1);
    const x2 = d < 0 ? pt + dir3 * 1.08 : f.x + dir3 * (toward2 * 3.06 - 1.52);
    const support2 = d < 0 ? v.p - dir3 * 0.68 : pt - dir3 * clamp8(2.5 - d * 0.24, 0.82, 2.5);
    const plate = { mode: d >= 0 && d <= 5 ? "flick" : "glide", ds: [1, 2], dots: [x2 - dir3 * 0.255, x2 + dir3 * 0.255], rigid: true, deck: 0.34, drive: 0.13 };
    const pad = d < 0 || d > 3 ? { mode: "glide", ds: [1, 2], dots: [support2 + dir3 * 0.275, support2 - dir3 * 0.275], rigid: true, deck: 0.654 } : { mode: "palm", ds: [1, 2, 3, 4], dots: [1.12, 1.97, 2.82, 4.26].map((g) => pt - dir3 * g), rigid: true, deck: 0.676 };
    for (const c of a) {
      c.sheet = plate;
      c.locked = h;
      c.x = x2;
      c.l = x2 - 0.26;
      c.r = x2 + 0.26;
    }
    for (const c of rest) {
      c.sheet = pad;
      c.locked = opposite(h);
      c.x = support2;
      c.l = support2 - 0.3;
      c.r = support2 + 0.3;
    }
    arm2.slots[k] = a;
    aux.slots[k] = rest;
    return true;
  }
  function inwardGrip(cells, L, R, k, info) {
    const t = k / 0.12, rails = cells.filter((c) => c.j.entryHand);
    const anchor = rails.reduce((best, c) => best.j.t > c.j.t ? best : c).j;
    if (t > anchor.entryUntil || rails.some((c) => !c.bar || c.wave)) return false;
    const sweep = cells.filter((c) => !c.j.entryHand), h = anchor.entryHand;
    if (sweep.length > 1 || sweep.some((c) => c.j.flow !== "accent" || c.j.fixed === h)) return false;
    const spans = rails.map((c) => spanAt(c.j.n, t, t + c.j.read));
    const lo2 = Math.max(0, ...spans.map((s) => s[0])), hi2 = Math.min(16, ...spans.map((s) => s[1]));
    if (hi2 - lo2 < 1.2) return false;
    const sign5 = h === "L" ? -1 : 1;
    const x2 = h === "L" ? lo2 - 0.102 : hi2 + 0.102;
    const sheet = {
      mode: "glide",
      ds: [1, 2],
      dots: [x2 - sign5 * 0.26, x2 + sign5 * 0.26],
      deck: 0.41,
      rigid: true,
      heldUnit: anchor.entryUnit
    };
    for (const c of rails) {
      c.sheet = sheet;
      c.locked = h;
      c.x = x2;
      c.l = x2 - 0.26;
      c.r = x2 + 0.26;
    }
    L.slots[k] = h === "L" ? rails : sweep;
    R.slots[k] = h === "R" ? rails : sweep;
    info.inwardSupport = (info.inwardSupport ?? 0) + 1;
    return true;
  }

  // runtime/v2/flank-corridor.mjs
  function posture(c, beat3, s, edge) {
    const near3 = s * ((s < 0 ? c.r : c.l) - 8), far = s * ((s < 0 ? c.l : c.r) - 8);
    if (!(near3 >= 1.5 && far <= 8 && far - near3 >= 1.57 && far - near3 <= 4.01 && s * (c.x - 8) >= 3)) return;
    const guard = edge === void 0 ? 0 : s * (edge - 8) + 0.45;
    const inner = Math.max(near3 + 0.24, guard), outer = inner + 0.76;
    if (!(outer <= far - 0.12)) return;
    const ds = [3, 4], dots = [8 + s * inner, 8 + s * outer];
    if (beat3) {
      const n = beat3.j.n;
      const lo2 = Math.max(0.45, outer - 4.4, s * ((s < 0 ? beat3.r : beat3.l) - 8));
      const hi2 = Math.min(inner - 1.15, s * ((s < 0 ? beat3.l : beat3.r) - 8));
      if (!(s * ((s < 0 ? n.l : n.r + 1) - 8) <= near3 && hi2 - lo2 >= 0.12)) return;
      ds.unshift(0);
      dots.unshift(8 + s * Math.max(lo2, Math.min(hi2, s * (beat3.x - 8))));
    }
    return { mode: "spread", rigid: true, rock: 0, ds, dots, beat: beat3 };
  }
  function flank(slides, other6, L, R, k, age, info) {
    if (slides.length !== 2 || other6.length > 2 || age < 245) return false;
    const [a, b] = slides[0].x < slides[1].x ? slides : [slides[1], slides[0]];
    if (slides.some((c) => c.kind !== "slide" || c.on) || a.j === b.j) return false;
    let left2 = null, right2 = null;
    for (const c of other6) {
      if (c.kind !== "tap" || c.r - c.l < 0.5) return false;
      if (c.x < 8 && !left2) left2 = c;
      else if (c.x > 8 && !right2) right2 = c;
      else return false;
    }
    if (left2 && right2 && left2.j.n.r + 1 > right2.j.n.l) return false;
    const l = posture(a, left2, -1, a.safeL), r = posture(b, right2, 1, b.safeR);
    if (!l || !r) return false;
    if (info.palmRock) {
      l.rock = r.rock = 0.075 * Math.sin(2 * Math.PI * age / 850);
      l.mode = r.mode = "sustainRub";
    }
    L.slots[k] = left2 ? [a, left2] : [a];
    R.slots[k] = right2 ? [right2, b] : [b];
    for (const c of L.slots[k]) c.sheet = l;
    for (const c of R.slots[k]) c.sheet = r;
    return true;
  }

  // runtime/v2/palm-hold.mjs
  var sat = (v, l, h) => Math.max(l, Math.min(h, v));
  var ease2 = (x2) => {
    x2 = sat(x2, 0, 1);
    return x2 * x2 * (3 - 2 * x2);
  };
  var centre3 = (c) => (c.l + c.r) * 0.5;
  var reach2 = (n, s) => s < 0 ? 8 - n.l : n.r + 1 - 8;
  function deck(tr, k, cells, dots, ds, age, beat3, info) {
    if (!dots.length || dots.some((p) => p < 0.12 || p > 15.88)) return;
    const rock = info.palmRock ? 0.135 * ease2((age - 165) / 375) * Math.sin(2 * Math.PI * (age - 185) / 850) : 0;
    const mode = info.palmRock ? "sustainRub" : "spread";
    const sheet = { mode, dots, ds, rock, beat: beat3, rigid: true };
    for (const c of cells) c.sheet = sheet;
    tr.slots[k] = cells;
    return true;
  }
  function laidHands(raw, L, R, k, info) {
    if (!info.layPalms || raw.length < 2 || L.reserved[k] || R.reserved[k] || L.soft[k] || R.soft[k] || L.holdArm[k] || R.holdArm[k]) return false;
    if (!raw.some((c) => c.kind === "slide")) return false;
    const slides = [], other6 = [];
    for (const c of raw) {
      if (c.flick || c.j.sweep || c.j.fixed || c.j.stroke || c.j.coast || c.j.rail || c.wave || c.j.read < 125) return false;
      if (c.kind === "slide") slides.push(c);
      else other6.push(c);
    }
    if (slides.length < 2 || other6.length > 3 || slides.some((c) => c.on)) return false;
    slides.sort((a, b) => centre3(a) - centre3(b));
    const base = slides[0].j, now = k * 1e3 / 120;
    const age = now - Math.max(...slides.map((c) => c.j.t));
    if (age < 245) return false;
    const old = slides.every((c) => !!c.open && !c.open.dx && c.open.age >= 130);
    const startTogether = slides.every((c) => Math.abs(c.j.t - base.t) < 1);
    const same4 = startTogether && slides.every((c) => c.j.n.l === base.n.l && c.j.n.r === base.n.r);
    const narrow = same4 && Math.abs(base.n.l + base.n.r + 1 - 16) < 1.1 && base.n.r - base.n.l <= 3;
    const opposite3 = centre3(slides[0]) < 5.4 && centre3(slides.at(-1)) > 10.6;
    const across = Math.abs(centre3(slides[0]) + centre3(slides.at(-1)) - 16) < 1.34;
    const twin = slides.length === 2;
    const latest = old ? Math.min(...slides.map((c) => c.open.age)) : 0;
    if (info.freeInside && twin && opposite3 && startTogether && across && slides.every((c) => c.r - c.l > 7.25 && !c.wave && Math.abs(c.j.n.r - c.j.n.l - 1) < 0.01) && other6.every((c) => c.kind === "tap" && c.r - c.l >= 2.04 && (other6.length === 3 ? c.l >= 2 && c.r <= 14 : c.l >= 2.95 && c.r <= 13.05))) {
      if (other6.length === 3) {
        const row = [...other6].sort((a, b) => a.x - b.x);
        const [u, v, w3] = row;
        if (info.outerChord && Math.abs(centre3(v) - 8) < 0.2 && Math.abs(centre3(u) + centre3(w3) - 16) < 0.22 && row.every((c) => Math.abs(c.j.t - v.j.t) < 0.1 && !c.j.sweep && c.r - c.l >= 3.4) && Math.abs(v.l - u.r) < 0.56 && Math.abs(w3.l - v.r) < 0.56) {
          const join = (v.r + w3.l) * 0.5;
          const strike = [join - 0.32, join + 0.42];
          if (strike[0] >= v.l && strike[0] <= v.r && strike[1] >= w3.l && strike[1] <= w3.r && strike[0] > 9.58 && strike[0] < 10.15 && u.l < 5.16 && u.r > 5.16) {
            const l = [slides[0], u], r = [v, w3, slides[1]];
            deck(L, k, l, [5.16, 2.54, 1.83], [0, 3, 4], age, u, info);
            deck(R, k, r, [...strike, 13.38, 13.94], [0, 1, 3, 4], age, null, info);
            r[0].sheet.seam = [v, w3];
            info.outerPairs = (info.outerPairs ?? 0) + +v.on;
            return true;
          }
        }
        return false;
      }
      const occupied2 = /* @__PURE__ */ new Map();
      for (const c of other6) {
        const tr = centre3(c) < 8 ? L : R;
        if (occupied2.has(tr)) return false;
        occupied2.set(tr, c);
      }
      const poses = [];
      for (const tr of [L, R]) {
        const s = tr.s, a = s < 0 ? slides[0] : slides[1], beat3 = occupied2.get(tr);
        const dots = [8 + s * 5.46, 8 + s * 6.17], ds = [3, 4];
        if (dots.some((x2) => x2 < a.l || x2 > a.r)) return false;
        if (beat3) {
          const x2 = sat(8 + s * 2.85, beat3.l + 0.07, beat3.r - 0.07);
          if (s * (x2 - 8) < 1.72 || s * (x2 - 8) > 4.47) return false;
          dots.unshift(x2);
          ds.unshift(0);
        }
        const cells = beat3 ? [a, beat3].sort((u, v) => centre3(u) - centre3(v)) : [a];
        poses.push([tr, k, cells, dots, ds, age, beat3, info]);
      }
      for (const p of poses) deck(...p);
      info.outerSupport = (info.outerSupport ?? 0) + 1;
      return true;
    }
    if (other6.length > 2) return false;
    if (info.freeInside && twin && opposite3 && slides.some((c) => c.sideBeat) && Math.abs(slides[0].j.n.r - slides[0].j.n.l - (slides[1].j.n.r - slides[1].j.n.l)) < 2.01) {
      if (!old && startTogether && across && slides.every((c) => !c.open && !c.flow) && flank(slides, other6, L, R, k, age, info)) {
        info.flankFrames = (info.flankFrames ?? 0) + 1;
        return true;
      }
      info.heldBack = (info.heldBack ?? 0) + 1;
      return false;
    }
    if (slides.length === 4 && startTogether && !same4 && !other6.length && age > 260 && slides.every((c) => c.j.n.r - c.j.n.l === 3) && new Set(slides.map((c) => c.j.n.l)).size === 4 && slides.every((c) => c.j.n.l >= 0 && c.j.n.l % 4 === 0 && c.j.n.l <= 12 && !c.seat && !c.flow) && (old || slides.every((c) => !c.open))) {
      const p = [];
      for (const tr of [L, R]) {
        const s = tr.s, pair2 = s < 0 ? slides.slice(0, 2) : slides.slice(2);
        const avg = (centre3(pair2[0]) + centre3(pair2[1])) * 0.5;
        const x2 = old ? avg - s * 1.15 * ease2((latest - 130) / 900) : avg;
        const sep = (centre3(slides[2]) + centre3(slides[3]) - centre3(slides[0]) - centre3(slides[1])) * 0.5;
        const d = old ? 2.07 : sat(Math.abs(centre3(pair2[1]) - centre3(pair2[0])) * 0.5, 1.36, 2.08);
        const u = sat(x2 + s * Math.max(0, 2.9 - sep) * 0.5, d + 0.35, 15.65 - d);
        const ds = [0, 1, 2, 3, 4], dots = [-1, -0.4, 0.04, 0.52, 1].map((v) => u + s * v * d);
        if (!old && pair2.some((c) => !dots.some((a) => a >= c.l && a <= c.r))) return false;
        p.push([tr, k, pair2, dots, ds, age, null, info]);
      }
      for (const v of p) deck(...v);
      info.sheetFrames = (info.sheetFrames ?? 0) + 1;
      return true;
    }
    if (slides.length >= 3 && !same4 && old && latest > 370 && slides.every((c) => Math.abs(centre3(c) - 8) < 0.9 && Math.abs(c.open.age - latest) < 45)) {
      const side7 = slides[0].open.freeHalf;
      if (!side7 || other6.some((c) => side7 * (centre3(c) - 8) > -0.75)) return false;
      const tr = side7 < 0 ? L : R, free3 = tr === L ? R : L;
      const drift = ease2((latest - 1450) / 8900);
      const inner = -0.1 + 2.6 * drift, outer = inner + 4.18;
      const dots = [0, 0.298, 0.534, 0.764, 1].map((t) => 8 + side7 * (inner + (outer - inner) * t));
      if (!deck(tr, k, slides, dots, [0, 1, 2, 3, 4], latest, null, info)) return false;
      free3.slots[k] = other6;
      info.driftFrames = (info.driftFrames ?? 0) + 1;
      return true;
    }
    if (!startTogether || !across || !narrow && !(twin && opposite3) || slides.length % 2) return false;
    if (!old && slides.some((c) => c.open)) return false;
    if (!old && !opposite3 && slides.length <= 2) return false;
    if (!old && age < 560) return false;
    if (!old && slides.some((c) => c.j.read !== Infinity && c.j.n.endMs > now + c.j.read)) return false;
    if (slides.some((c) => c.j.read !== Infinity) && !old && age < 1050) return false;
    if (other6.some((c) => !["tap", "hold"].includes(c.kind) || Math.abs(centre3(c) - 8) > 2.1 || c.j.n.l < 4 || c.j.n.r >= 12)) return false;
    const left2 = slides.slice(0, slides.length / 2), right2 = slides.slice(slides.length / 2);
    const extra = { L: [], R: [] };
    for (const v of other6) {
      const h = centre3(v) < 7.97 ? "L" : "R";
      if (extra[h].length) return false;
      extra[h].push(v);
    }
    const hold2 = other6.find((c) => c.kind === "hold");
    const onsetHold = hold2 && Math.abs(hold2.j.t - base.t) < 1;
    if (onsetHold) base.hadCentreHold = true;
    if (!twin && other6.length) return false;
    for (const c of other6) if (!onsetHold) base.middleWidth = Math.max(
      base.middleWidth ?? 0,
      Math.min(4, Math.max(reach2(c.j.n, -1), reach2(c.j.n, 1)))
    );
    if (!onsetHold && twin && (base.hadCentreHold && base.middleWidth || opposite3 && base.n.r - base.n.l >= 7))
      base.middleWidth = Math.max(base.middleWidth ?? 0, slides[0].soon ?? 0);
    const mid12 = base.middleWidth ?? 0;
    const bridge = twin && (mid12 > 0 || base.hadCentreHold && !onsetHold);
    const specs = [];
    for (const tr of [L, R]) {
      const s = tr.s, rails = s < 0 ? left2 : right2, beat3 = extra[tr.h][0];
      let inner, outer, ds = [0, 1, 2, 3, 4];
      if (onsetHold) {
        inner = 0.48;
        outer = inner + 3.4 + 0.9 * ease2((age - 220) / 1500);
      } else if (twin && bridge) {
        inner = Math.max(1.57, mid12 + 0.38);
        outer = Math.min(7.56, inner + 3.2, Math.max(6.18, inner + 2.32));
        if (!old) {
          const c = rails[0], d = s * (centre3(c) - 8);
          if (d + 1.1 < inner) return false;
          outer = sat(Math.max(inner + 2.23, d + 0.61), inner + 2.12, Math.min(7.57, inner + 3.42));
        }
        ds = [1, 2, 3, 4];
      } else if (!old) {
        const span = rails.map((c) => s * (centre3(c) - 8));
        if (twin) {
          const d = span[0];
          if (base.n.r - base.n.l >= 7 && d > 3) {
            inner = Math.max(2.43, d - 1.44);
            outer = Math.min(7.6, d + 1.53);
            ds = [1, 2, 3, 4];
          } else {
            inner = Math.max(0.56, d - 1.68);
            outer = Math.min(7.6, d + 1.52);
          }
        } else {
          const hi2 = Math.max(...span), lo2 = Math.min(...span);
          const rim = slides.length >= 8 ? 1.82 * ease2((age - 3450) / 1300) : 0.45;
          inner = Math.max(0.45, rim, lo2 - 0.12, (hi2 + lo2 - 4.27) * 0.5);
          outer = Math.min(7.6, inner + 4.27, Math.max(inner + 2.85, hi2 + 0.16));
        }
      } else if (twin && opposite3 && base.n.r - base.n.l >= 7) {
        inner = 2.53;
        outer = 6.03;
        ds = [1, 2, 3, 4];
      } else if (twin && opposite3) {
        const ageIn = ease2((latest - 525) / 1025), edge = Math.abs(centre3(rails[0]) - 8);
        inner = sat(edge - 4.19 - ageIn * 0.91, 0.83, 1.91);
        outer = inner + 4.27;
      } else {
        const u = ease2((latest - 105) / (twin ? 1680 : slides.length >= 6 ? 3490 : 3740));
        inner = 0.46 + (onsetHold ? 0.03 : slides.length >= 6 ? 0.81 : 0.69) * u;
        outer = inner + 3.13 + 1.16 * u;
        if (slides.length >= 6) {
          const end = ease2((latest - 2950) / 1870);
          const fan2 = slides.length >= 8 ? 0.61 : 0.35;
          inner += fan2 * end;
          outer += fan2 * end;
        }
      }
      const dots = (ds.length === 4 ? [0, 0.35, 0.68, 1] : [0, 0.3, 0.545, 0.767, 1]).map((t) => 8 + s * (inner + (outer - inner) * t));
      if (beat3 && !onsetHold) {
        const thumb = sat(8 + s * Math.max(0.54, mid12 - 0.57), beat3.l, beat3.r);
        if (!bridge || s * (dots[0] - thumb) < 0.49 || Math.abs(dots.at(-1) - thumb) > 4.48) return false;
        ds.unshift(0);
        dots.unshift(thumb);
      }
      if (!old && rails.some((c) => !dots.some((d) => d >= c.l - 0.12 && d <= c.r + 0.12))) return false;
      if (dots.some((p) => p < 0.12 || p > 15.88)) return false;
      const cells = [...rails, ...extra[tr.h]].sort((a, b) => a.x - b.x);
      specs.push([tr, k, cells, dots, ds, age, onsetHold ? null : beat3, info]);
    }
    for (const v of specs) deck(...v);
    info.sustainFrames = (info.sustainFrames ?? 0) + 1;
    return true;
  }
  function couplePalms(t) {
    if (!t.rock) return;
    let z = 0;
    for (let k = 0; k < t.n; k++) {
      z += sat(t.rock[k] - z, -0.0115, 0.0115);
      t.rock[k] = z;
    }
  }

  // runtime/v2/mine-guard.mjs
  var HARD = 47;
  var SOFT = 72;
  var LEAD = 172;
  var TAIL = 172;
  var RADIUS = 0.06;
  var ROOM = RADIUS + 0.2;
  var EDGE = RADIUS + 1e-5;
  var clamp9 = (x2, l, r) => Math.max(l, Math.min(r, x2));
  var ms = (k) => k * 1e3 / 120;
  function* windows(mines, read, n) {
    const pending2 = /* @__PURE__ */ new Map();
    let i = 0;
    for (let k = 0; k < n; k++) {
      const cut = ms(k) + Math.min(read, LEAD);
      while (i < mines.length && mines[i].ms <= cut) {
        const m = mines[i++];
        if (m.ms + TAIL < ms(k)) continue;
        const l = Math.max(0, m.l), r = Math.min(15, m.r);
        if (l > r) continue;
        const mask = 2 ** (r + 1) - 2 ** l;
        for (let b = k; b < n && ms(b) <= m.ms + TAIL; b++) {
          let w3 = pending2.get(b);
          if (!w3) pending2.set(b, w3 = { hard: 0, soft: 0, lead: 0 });
          const d = m.ms - ms(b);
          if (Math.abs(d) <= HARD) w3.hard |= mask;
          if (Math.abs(d) <= SOFT) w3.soft |= mask;
          if (d >= -SOFT) w3.lead |= mask;
        }
      }
      if (pending2.has(k)) {
        yield [k, pending2.get(k)];
        pending2.delete(k);
      }
    }
  }
  function project(mask, gap2, xs, l, r, want) {
    if (l > r) return null;
    const cuts = [];
    for (let a = 0; a < 16; ) {
      if (!(mask & 1 << a)) {
        a++;
        continue;
      }
      let b = a + 1;
      while (mask & 1 << b) b++;
      for (const x2 of xs) cuts.push([a - gap2 - x2, b + gap2 - x2]);
      a = b;
    }
    cuts.sort((a, b) => a[0] - b[0]);
    let best = null;
    function offer(end) {
      if (end < l) return;
      const x2 = clamp9(want, l, end);
      if (!best || Math.abs(x2 - want) < Math.abs(best.x - want)) best = { x: x2, l, r: end };
    }
    for (const [a, b] of cuts) {
      if (a > r) break;
      offer(a);
      l = Math.max(l, b);
    }
    offer(r);
    return best;
  }
  function route(w3, xs, l, r, prev) {
    const rest = prev - clamp9(prev * 0.5, -0.24, 0.24);
    const want = Math.abs(rest) < 5e-3 ? 0 : rest;
    const hard = project(w3.hard, EDGE, xs, l, r, prev);
    if (!hard) return null;
    const choose = (mask, gap2) => project(mask, gap2, xs, hard.l, hard.r, prev);
    const safe = choose(w3.soft, ROOM) ?? choose(w3.soft, EDGE) ?? choose(w3.hard, ROOM) ?? hard;
    safe.x = clamp9(want, safe.l, safe.r);
    if (w3.lead !== w3.soft) {
      const early = project(w3.lead, ROOM, xs, safe.l, safe.r, want);
      if (early) safe.x = clamp9(prev + clamp9((early.x - prev) * 0.55, -0.24, 0.24), safe.l, safe.r);
    }
    return safe;
  }
  function wall(mask, x2, y) {
    for (let c = Math.ceil(x2); c <= Math.floor(y) - 1; c++) if (mask & 1 << c) return true;
    return false;
  }
  function groups(tr, k) {
    const units = /* @__PURE__ */ new Map();
    for (const [i, f] of tr.pads.entries()) {
      const p = f[k];
      if (!p) continue;
      const key = Number.isInteger(p.unit) && p.unit > 0 ? p.unit : f;
      if (!units.has(key)) units.set(key, []);
      units.get(key).push({ i, f, p });
    }
    return units.values();
  }
  function bounds(tr, other6, k, group, original) {
    let l = -Infinity, r = Infinity;
    const actual2 = [];
    for (const { i, p } of group) {
      const { x: x2, j } = p;
      const root3 = tr.x[k] + tr.s * U_ROOT[i], cap = ABD_CAP[i];
      actual2.push(clamp9(x2, root3 - cap, root3 + cap));
      const slots = tr.slots[k];
      const live = p.head ?? slots.find((q) => q.j === j || q.merged?.includes(j));
      const old = original?.get(live);
      const c = old && !live.merged?.length && live.l === old.left && live.r === old.right ? old : live;
      const a = c?.l ?? j.n.l ?? x2, b = c?.r ?? (j.n.r == null ? x2 : j.n.r + 1);
      l = Math.max(l, Math.max(EDGE, root3 - cap, Math.min(x2, a)) - x2);
      r = Math.min(r, Math.min(16 - EDGE, root3 + cap, Math.max(x2, b)) - x2);
      for (const hand of [tr, other6]) for (const f of hand.pads) {
        const q = f[k];
        if (!q || q.row !== p.row || group.some((v) => v.p === q)) continue;
        const d = q.x - x2;
        if (d > 0) r = Math.min(r, Math.max(0, d - 0.28));
        if (d < 0) l = Math.max(l, Math.min(0, d + 0.28));
      }
    }
    return { l, r, actual: actual2 };
  }
  function makeMineGuard(pc, readMs, info) {
    const mines = pc.notes.filter((m) => m.kind === "mine" && !m.visualOnly && Number.isFinite(m.ms));
    if (!mines.length) return null;
    mines.sort((a, b) => a.ms - b.ms);
    const original = /* @__PURE__ */ new WeakMap();
    const stats = info.hazard = {
      mines: mines.length,
      hardMs: HARD,
      softMs: SOFT,
      prepared: 0,
      moved: 0,
      lifted: 0,
      liftedBars: 0,
      unitsMoved: 0,
      unitsLifted: 0
    };
    function prepare(tracks) {
      const prior = /* @__PURE__ */ new Map();
      for (const [k, w3] of windows(mines, readMs, tracks.L.n)) {
        if (w3.soft) {
          const group = tracks.L.slots[k].concat(tracks.R.slots[k]).sort((a, b) => a.x - b.x);
          for (const c of group) if (c.kind === "tap") c.hazard = w3.soft;
          if (group.length >= 2 && group.length <= 4 && group.every((c) => c.kind === "tap" && c.on && !c.j.stroke && !c.j.sweep)) {
            let best = null;
            for (let i = 1; i < group.length; i++) {
              const a = group[i - 1], b = group[i];
              if (!wall(w3.soft, a.x, b.x)) continue;
              const dl = i < 2 ? 0 : a.l - group[0].r;
              const dr = i + 1 === group.length ? 0 : group.at(-1).l - b.r;
              if (dl > 3.6 || dr > 3.6) continue;
              const step2 = Math.max(0, dl, dr) + 0.12 * Math.abs(a.x + b.x - 16);
              if (!best || step2 < best.step) best = { i, step: step2 };
            }
            if (best) {
              for (let i = 0; i < group.length; i++) {
                const j = group[i].j;
                j.h = j.entry.hand = j.fixed = i < best.i ? "L" : "R";
                if ((i < best.i ? best.i : group.length - best.i) === 1) j.beat = null;
              }
              stats.divisions = (stats.divisions || 0) + 1;
            }
          }
        }
        for (const tr of [tracks.L, tracks.R]) for (const c of tr.slots[k]) {
          if (c.kind === "slide" && (w3.soft || w3.hard)) c.guardWindow = true;
          const old = prior.get(c.j);
          const prev = old?.k === k - 1 ? old.dx : 0;
          const q = route(w3, [c.x], c.l - c.x, c.r - c.x, prev);
          if (!q) continue;
          prior.set(c.j, { k, dx: q.x });
          const l = q.l === c.l - c.x ? c.l : Math.max(c.l, c.x + q.l);
          const r = q.r === c.r - c.x ? c.r : Math.min(c.r, c.x + q.r);
          if (!q.x && l === c.l && r === c.r) continue;
          const span = { l: c.l, r: c.r };
          c.l = l;
          c.r = r;
          c.x = clamp9(c.x + q.x, l, r);
          if (c.bar && w3.lead !== w3.soft && q.x) {
            if (q.x > 0) c.l = c.x;
            else c.r = c.x;
          }
          original.set(c, { ...span, left: c.l, right: c.r });
          stats.prepared++;
        }
      }
    }
    function finish(tracks) {
      const prior = /* @__PURE__ */ new Map();
      for (const [k, w3] of windows(mines, readMs, tracks.L.n)) {
        for (const tr of [tracks.L, tracks.R]) {
          const other6 = tr === tracks.L ? tracks.R : tracks.L;
          for (const group of groups(tr, k)) {
            const { l, r, actual: actual2 } = bounds(tr, other6, k, group);
            let prev = 0, count = 0;
            for (const { f, p } of group) {
              const old = prior.get(f);
              if (old?.k === k - 1 && old.j === p.j) {
                prev += old.dx;
                count++;
              }
            }
            const xs = group.map((v) => v.p.x);
            if (!prev && project(w3.lead, ROOM, actual2, 0, 0, 0) && project(w3.lead, ROOM, xs, 0, 0, 0)) continue;
            const last = count ? prev / count : 0;
            let q = route(w3, xs, l, r, last);
            if (!q && w3.hard) {
              const span = bounds(tr, other6, k, group, original);
              q = route(w3, xs, span.l, span.r, last);
            }
            if (!q) {
              if (project(w3.hard, EDGE, actual2, 0, 0, 0)) continue;
              for (const { f, p } of group) {
                f[k] = void 0;
                stats.lifted++;
                if (["hold", "slide"].includes(p.j.n.kind)) stats.liftedBars++;
              }
              stats.unitsLifted++;
            } else {
              for (const { f, p } of group) {
                prior.set(f, { k, j: p.j, dx: q.x });
                p.x += q.x;
              }
              if (q.x) {
                stats.moved += group.length;
                stats.unitsMoved++;
              }
            }
          }
          tr.ground[k] = +tr.pads.some((f) => f[k]);
        }
      }
    }
    return { prepare, finish };
  }

  // runtime/v2/fan-cross.mjs
  var frame5 = (ms2) => Math.floor(ms2 * 0.12 + 1e-6);
  var mid4 = (n) => (n.l + n.r + 1) * 0.5;
  var clip3 = (x2) => Math.max(0, Math.min(1, x2));
  var smooth3 = (x2) => clip3(x2) ** 2 * (3 - 2 * clip3(x2));
  function band2(t, k, x2, z) {
    t.ribbon ??= new Array(t.n);
    t.ribbon[k] = { x: x2, z };
    t.center[k] = 0;
  }
  function actual(n, t) {
    let i = n.nodes.length - 1;
    while (i > 0 && n.nodes[i].ms > t) i--;
    const a = n.nodes[i], b = n.nodes[i + 1] || a, u = b === a ? 0 : clip3((t - a.ms) / Math.max(5e-3, b.ms - a.ms));
    return [a.l + (b.l - a.l) * u, a.r + 1 + (b.r - a.r) * u];
  }
  function stage(start, end, rails, lead, high, info) {
    const first = frame5(start), last = frame5(end), s = lead.s;
    const pivot = first + 6, dist = last - first, stays = [], world = (x2) => s < 0 ? x2 : 16 - x2;
    for (let k = first; k < last; k++) {
      if ([lead, high].some((t) => t.reserved[k] || t.holdArm[k] || t.ribbon?.[k] || t.slots[k].some((c) => c.hazard || !rails.includes(c.j) && !(k < pivot && t === high)))) return false;
      const ms2 = k / 0.12, u = clip3((ms2 - start) / (end - start)), p = Math.max(2.25, Math.min(13.75, 2 + 12 * u));
      const dots = [2, 1.02, 0, -1.02, -2].map((d) => world(p + d));
      const sheet = { mode: "spread", ds: [0, 1, 2, 3, 4], dots, rock: 0, rigid: true };
      const slots = [];
      for (const j of rails) {
        if (k > j.stop) continue;
        const [l, r] = actual(j.n, ms2);
        if (!dots.some((q) => q >= l + 0.04 && q <= r - 0.04)) return false;
        slots.push({
          j,
          x: (l + r) / 2,
          l: l + 0.14,
          r: r - 0.14,
          kind: "slide",
          on: false,
          bar: true,
          flick: false,
          sheet,
          role: j.role,
          crossBand: true
        });
      }
      stays.push({ x: world(p) + s * 0.26, slots });
    }
    for (let k = first; k < last; k++) {
      const { x: x2, slots } = stays[k - first];
      band2(lead, k, x2, slots.length ? 0 : 0.145);
      lead.slots[k] = slots;
      lead.ground[k] = +!!slots.length;
      if (k < pivot) continue;
      const u = (k - pivot) / (last - pivot);
      const p = 13.25 + (1.38 - 13.25) * (0.38 * u + 0.62 * smooth3(u));
      const lift3 = 1.96 * Math.min(smooth3((k - pivot + 1) / 8), smooth3((last - k) / 9));
      band2(high, k, world(p), lift3);
      high.slots[k] = [];
      high.ground[k] = 0;
    }
    info.fanCrosses = (info.fanCrosses ?? 0) + 1;
    info.guidedRails += rails.length;
    info.guidedLegs++;
    info.guidedCrosses++;
    return true;
  }
  function fanCross(tracks, jobs, airs, info) {
    const bars = /* @__PURE__ */ new Map();
    for (const j of jobs) if (j.n.kind === "slide" && j.n.nodes?.length >= 4) {
      const k = frame5(j.n.endMs);
      if (!bars.has(k)) bars.set(k, []);
      bars.get(k).push(j);
    }
    if (!bars.size) return;
    for (let i = 1; i < jobs.length; i++) {
      const target = jobs[i], t = target.t, n = target.n;
      if (n.kind !== "tap" || Math.abs(mid4(n) - 8) < 6.25 || n.r - n.l > 2 || t - jobs[i - 1].t < 244) continue;
      const rails = bars.get(target.k);
      if (!rails || rails.length < 2 || rails.length > 6) continue;
      const side7 = mid4(n) < 8 ? "L" : "R", lead = tracks[side7], high = tracks[side7 === "L" ? "R" : "L"];
      const s = lead.s, start = jobs[i - 1].t, delta = t - start;
      if (delta > 390 || Math.min(target.read, ...rails.map((j) => j.read)) < delta + 18 || rails.some((j) => Math.abs(j.n.endMs - t) > 2 || j.t > start - 110 || Math.abs(j.t - rails[0].t) > 1 || s * (mid4(j.n.nodes.at(-1)) - 8) > -4.9)) continue;
      if (airs.some((a) => a.t <= t && Math.max(a.t + 150, a.sustain ? a.n.endMs + 35 : 0) >= start)) continue;
      let b = i - 1;
      while (b > 0 && jobs[b - 1].t === start) b--;
      const accents2 = jobs.slice(b, i);
      if (accents2.some((j) => s * (mid4(j.n) - 8) > -1.4 || !["flick", "tap"].includes(j.n.kind)) || !accents2.some((j) => j.n.kind === "flick")) continue;
      if (rails.some((j) => {
        const a = actual(j.n, start);
        return s * ((a[0] + a[1]) * 0.5 - 8) < 4.9;
      })) continue;
      stage(start, t, rails, lead, high, info);
    }
  }

  // runtime/v2/steady-contact.mjs
  function visiblePulse(j, jobs, ms2, cut) {
    const n = j.n, w3 = n.r + 1 - n.l;
    if (n.kind !== "hold" || w3 < 3 || w3 > 6 || n.l < 0 || n.r >= 16 || j.sweep || j.fixed || j.stroke || j.rail || j.read < 90 || n.l < 8 && n.r >= 8) return;
    for (let i = j.cueIndex; i < jobs.length; i++) {
      const t = jobs[i], a = t.n;
      if (t.t > Math.min(ms2 + 730, cut, n.endMs <= cut ? n.endMs - 31 : cut)) break;
      if (t.t < ms2 - 370 || t.t - j.t < 140 || a.kind !== "tap" || a.l <= n.l || a.r >= n.r || a.r - a.l >= 3) continue;
      const s = n.r < 8 ? -1 : 1, x2 = (a.l + a.r + 1) * 0.5;
      const rim = s < 0 ? n.l + 0.5 : n.r + 0.5, d = s * (rim - x2);
      if (d >= 1.45 && d <= 2.68) return { s, rim, x: x2 };
    }
  }
  var mid5 = (n) => (n.l + n.r + 1) * 0.5;
  function supportPulse(a, L, R, k, info) {
    if (a.length > 4) return false;
    const rail3 = a.find((c) => c.pulse);
    if (!rail3 || rail3.support || rail3.flick || a.some((c) => c !== rail3 && c.pulse)) return false;
    const { s, rim, x: x2 } = rail3.pulse;
    const tr = s < 0 ? L : R, other6 = s < 0 ? R : L;
    if (tr.reserved[k] || tr.holdArm[k] || tr.soft[k]) return false;
    const held = a.filter((c) => c !== rail3 && c.kind === "hold");
    if (held.length > 2 || a.length > held.length + 2 || held.length && (other6.soft[k] || other6.holdArm[k] || other6.reserved[k] || held.some((c) => c.on || c.support || c.j.fixed || (s > 0 ? c.r > 8 : c.l < 8) || c.r - c.l < 2.5 || c.j.owner && c.j.owner !== other6.h))) return false;
    if (held.length === 2 && Math.abs(held[0].x - held[1].x) > 4.5) return false;
    const tap6 = a.find((c) => c !== rail3 && c.kind !== "hold");
    if (tap6 && (tap6.kind !== "tap" || tap6.j.sweep || tap6.j.rail || tap6.j.stroke || tap6.j.fixed || tap6.j.coast || tap6.support || Math.abs(mid5(tap6.j.n) - x2) > 0.02 || tap6.l > x2 - 0.245 || tap6.r < x2 + 0.245)) return false;
    const ds = [3, 4], dots = [rim - s * 0.245, rim + s * 0.245];
    if (tap6) {
      ds.unshift(1, 2);
      dots.unshift(x2 - s * 0.245, x2 + s * 0.245);
    }
    const sheet = { mode: "brace", rigid: true, ds, dots, rim: rail3, tap: tap6 };
    const active = tap6 ? [rail3, tap6] : [rail3];
    for (const c of active) c.sheet = sheet;
    tr.slots[k] = active;
    other6.slots[k] = held.sort((u, v) => u.x - v.x);
    info.rimFrames = (info.rimFrames ?? 0) + 1;
    if (tap6?.on) info.rimBeats = (info.rimBeats ?? 0) + 1;
    return true;
  }
  function restingFan(a, L, R, k, info) {
    if (a.length !== 6 || L.reserved[k] || R.reserved[k] || L.soft[k] || R.soft[k] || L.holdArm[k] || R.holdArm[k] || a.some((c) => c.kind !== "slide" || c.on || c.support || c.j.fixed || c.j.stroke || c.j.rail || c.j.sweep || c.j.coast || k - c.j.k < 5)) return false;
    const byOrigin = [...a].sort((u, v) => mid5(u.j.n) - mid5(v.j.n) || u.x - v.x);
    const left2 = byOrigin.slice(0, 3), right2 = byOrigin.slice(3).reverse();
    const x2 = left2.map((c) => 8 - mid5(c.j.n)), y = right2.map((c) => mid5(c.j.n) - 8);
    if (x2[0] < 3.6 || x2[0] > 4.95 || x2[1] < 1.95 || x2[0] - x2[1] < 1.44 || Math.abs(x2[2]) > 0.58 || Math.abs(y[2]) > 0.58 || x2.some((p, i) => Math.abs(p - y[i]) > 0.55) || Math.abs(left2[2].j.t - right2[2].j.t) > 1 || left2[2].j.t - Math.max(left2[0].j.t, right2[0].j.t) < 180) return false;
    const poses = [];
    for (const [tr, cells, q] of [[L, left2, x2], [R, right2, y]]) {
      if (cells.some((c) => c.j.n.r - c.j.n.l > 1)) return false;
      const outer = Math.min(q[0], 4.66), inside2 = Math.max(q[2], 0.49);
      if (outer - inside2 > 4.17 || q[1] - inside2 > 2.35) return false;
      const ds = [0, 1, 2, 3, 4], dots = [inside2, (inside2 + q[1]) * 0.5, q[1], (q[1] + outer) * 0.5, outer].map((v) => 8 + tr.s * v);
      if (cells.some((c) => !dots.some((p) => p >= c.l - 0.08 && p <= c.r + 0.08))) return false;
      poses.push({ tr, cells, dots, ds });
    }
    const age = k / 0.12 - left2[2].j.t;
    const rock = info.palmRock ? 0.108 * Math.min(1, Math.max(0, (age - 120) / 375)) * Math.sin(2 * Math.PI * age / 880) : 0;
    for (const { tr, cells, dots, ds } of poses) {
      const sheet = { mode: info.palmRock ? "sustainRub" : "spread", dots, ds, rock, rigid: true };
      for (const c of cells) c.sheet = sheet;
      tr.slots[k] = cells;
    }
    info.restFan = (info.restFan ?? 0) + 1;
    return true;
  }

  // runtime/v2/wrist-fit.mjs
  var clip4 = (x2, l, r) => Math.max(l, Math.min(r, x2));
  function arm(tr, radius) {
    const buf = () => new Float64Array(radius + 3);
    return { tr, anticipated: 0, infeasible: 0, l: buf(), r: buf(), x: buf(), speed: buf(), low: 0, high: 0, next: 0 };
  }
  function reach3(b, k, j) {
    const { tr, l, r } = b;
    let a = -Infinity, c = Infinity;
    for (let d = 0; d < 5; d++) {
      const p = tr.pads[d][k];
      if (!p) continue;
      const root3 = p.x - tr.s * U_ROOT[d];
      a = Math.max(a, root3 - ABD_CAP[d]);
      c = Math.min(c, root3 + ABD_CAP[d]);
    }
    if (a > c + 1e-12) {
      if (j === 2) b.infeasible++;
      l[j] = r[j] = tr.x[k];
      return;
    }
    if (a > c) a = c = (a + c) / 2;
    const left2 = Math.max(0.56, a), right2 = Math.min(15.44, c);
    if (left2 <= right2) {
      a = left2;
      c = right2;
    }
    if (tr.ribbon?.[k]) {
      l[j] = r[j] = clip4(tr.ribbon[k].x, a, c);
      return;
    }
    const f = tr.forms?.[k];
    if (f?.drive && f.ds.every((d) => tr.pads[d][k]?.unit === f.unit)) {
      const x2 = clip4(f.x, a, c);
      a = Math.max(a, x2 - f.drive);
      c = Math.min(c, x2 + f.drive);
    }
    const margin = Math.min(5e-3, (c - a) * 0.25);
    l[j] = a + margin;
    r[j] = c - margin;
  }
  function approach(tr, k, radius, lead, x2) {
    if (lead <= radius || tr.ground[k] || tr.ribbon?.[k]) return 0;
    let f = k + 1;
    const last = Math.min(tr.n - 1, k + lead);
    while (f <= last && !tr.weight[f] && !tr.ground[f]) f++;
    if (f <= k + radius || f > last || !tr.weight[f]) return 0;
    const n = f - k + 1, lo2 = tr.lo[f], hi2 = tr.hi[f];
    const delta = clip4(x2, lo2, hi2) - x2;
    if (Math.abs(delta) < Math.max(3.35, n * 0.275)) return 0;
    const bias = clip4(tr.target[f] - x2 - delta, -0.4, 0.4);
    return clip4((delta + bias) / n, -0.88, 0.88);
  }
  function solve2(b, k, radius, lead) {
    const { tr, x: x2, l, r, speed: speed2 } = b;
    const n = 2 + Math.min(radius, tr.n - 1 - k);
    reach3(b, k, 2);
    if (!k) {
      b.low = b.high = b.next = clip4(tr.x[k], l[2], r[2]);
      return;
    }
    x2[0] = tr.x[Math.max(0, k - 2)];
    l[1] = r[1] = x2[1] = tr.x[k - 1];
    const stride = approach(tr, k, radius, lead, x2[1]);
    for (let j = 2; j <= n; j++) {
      if (j > 2) reach3(b, k + j - 2, j);
      speed2[j] = j === 2 ? Math.max(0.48, Math.abs(stride)) : 0.48;
      let required = 0;
      for (let i = 1; i < j; i++) {
        const v = Math.max(l[j] - r[i], l[i] - r[j]) / (j - i);
        if (v > required) required = v;
        if (required > 0.48) speed2[i + 1] = Math.max(speed2[i + 1], required);
      }
    }
    for (let j = n - 1; j >= 2; j--) {
      l[j] = Math.max(l[j], l[j + 1] - speed2[j + 1]);
      r[j] = Math.min(r[j], r[j + 1] + speed2[j + 1]);
      if (l[j] > r[j]) l[j] = r[j] = (l[j] + r[j]) / 2;
    }
    b.low = Math.max(l[2], x2[1] - speed2[2]);
    b.high = Math.min(r[2], x2[1] + speed2[2]);
    if (b.low > b.high) b.low = b.high = clip4(x2[1], l[2], r[2]);
    if (stride) {
      const next = clip4(x2[1] + stride, b.low, b.high);
      if (stride > 0) b.low = next;
      else b.high = next;
      b.anticipated++;
    }
    let a = -Infinity, c = Infinity;
    for (let j = 2; j <= n; j++) {
      const left2 = (l[j] - x2[1]) / (j - 1), right2 = (r[j] - x2[1]) / (j - 1);
      if (left2 > c) {
        a = c;
        break;
      }
      if (right2 < a) {
        c = a;
        break;
      }
      a = Math.max(a, left2);
      c = Math.min(c, right2);
    }
    const drift = clip4(0, a, c);
    for (let j = 2; j <= n; j++) {
      const left2 = Math.max(l[j], x2[j - 1] - speed2[j]);
      const right2 = Math.min(r[j], x2[j - 1] + speed2[j]);
      x2[j] = clip4(x2[j - 1] + drift, left2, right2);
    }
    for (let pass = 0; pass < 4; pass++) for (let j = n; j >= 2; j--) {
      const u = k + j - 2, w3 = tr.ground[u] ? 0.2 : 0.12;
      let left2 = Math.max(l[j], x2[j - 1] - speed2[j]);
      let right2 = Math.min(r[j], x2[j - 1] + speed2[j]);
      let sum = w3 * tr.x[u] + 1.5 * x2[j - 1] + (2 * x2[j - 1] - x2[j - 2]), weight = w3 + 2.5;
      if (j < n) {
        left2 = Math.max(left2, x2[j + 1] - speed2[j + 1]);
        right2 = Math.min(right2, x2[j + 1] + speed2[j + 1]);
        sum += 1.5 * x2[j + 1] + 2 * (x2[j - 1] + x2[j + 1]);
        weight += 5.5;
      }
      if (j + 1 < n) {
        sum += 2 * x2[j + 1] - x2[j + 2];
        weight += 1;
      }
      x2[j] = clip4(sum / weight, left2, right2);
    }
    const delta = x2[2] - x2[1], reverse = delta * (x2[1] - x2[0]) < 0;
    const drag = (reverse ? 0.095 : 0.012) / (1 + 16 * delta * delta);
    const step2 = Math.sign(delta) * Math.max(0, Math.abs(delta) - drag);
    b.next = clip4(x2[1] + step2, b.low, b.high);
  }
  function fitWrists(tracks, radius, info, lead = 0) {
    radius = Math.max(0, Math.min(5, Math.floor(radius)));
    const L = arm(tracks.L, radius), R = arm(tracks.R, radius);
    let moved = 0, max4 = 0;
    for (let k = 0; k < L.tr.n; k++) {
      const left2 = L.tr.x[k], right2 = R.tr.x[k];
      solve2(L, k, radius, lead);
      solve2(R, k, radius, lead);
      const distance = right2 - left2;
      const overlap = Math.min(2.8, distance) - (R.next - L.next);
      if (!L.tr.freePass?.[k] && distance >= 0 && overlap > 0) {
        const l = L.next - L.low, r = R.high - R.next;
        const f = L.tr.ground[k] && !R.tr.ground[k] ? 0 : !L.tr.ground[k] && R.tr.ground[k] ? 1 : 0.5;
        const step2 = Math.min(l, Math.max(overlap * f, overlap - r));
        L.next -= step2;
        R.next += Math.min(r, overlap - step2);
      }
      L.tr.x[k] = clip4(L.next, L.low, L.high);
      R.tr.x[k] = clip4(R.next, R.low, R.high);
      const gap2 = Math.max(Math.abs(left2 - L.tr.x[k]), Math.abs(right2 - R.tr.x[k]));
      moved += +(gap2 > 0.025);
      max4 = Math.max(max4, gap2);
    }
    info.approachFrames = L.anticipated + R.anticipated;
    info.infeasibleWrist = L.infeasible + R.infeasible;
    info.palmTransfers = moved;
    info.palmDelta = +max4.toFixed(4);
  }

  // runtime/v2/palm-streams.mjs
  var mid6 = (n) => (n.l + n.r + 1) * 0.5;
  var mean = (c) => (c.l + c.r) * 0.5;
  function paired(row) {
    if (row.length !== 2) return;
    const [a, b] = row;
    if (a.n.kind !== b.n.kind || !["slide", "hold"].includes(a.n.kind) || a.fixed || b.fixed) return;
    if (a.n.r - a.n.l !== 3 || b.n.r - b.n.l !== 3 || Math.abs(mid6(b.n) - mid6(a.n)) !== 4) return;
    const x2 = (mid6(a.n) + mid6(b.n)) * 0.5;
    if (Math.abs(x2 - 8) < 1.9) return;
    return Math.sign(x2 - 8);
  }
  function primePalms(jobs) {
    const chords = [];
    for (const j of jobs) {
      if (!chords.length || Math.abs(chords.at(-1)[0].t - j.t) > 0.5) chords.push([]);
      chords.at(-1).push(j);
    }
    for (let i = 0; i < chords.length; i++) {
      const a = chords[i], s = paired(a);
      if (!s) continue;
      const at2 = a[0].t;
      const previous = chords[i - 1], next = chords[i + 1];
      const prev = Math.min(a[0].read, a[1].read) > 10 && previous && at2 - previous[0].t >= 175 && at2 - previous[0].t <= 398 && previous.every((j) => j.n.endMs >= at2 + 10) && paired(previous) === -s;
      const following = next && next[0].t - at2 >= 175 && next[0].t - at2 <= Math.min(398, a[0].read - 10, a[1].read - 10) && a.every((j) => j.n.endMs >= next[0].t + 10) && paired(next) === -s;
      if (!prev && !following) continue;
      if (a[0].n.kind === "slide") {
        const ok = a.every((j) => {
          const p = j.n.nodes?.[1];
          return p && p.ms <= at2 + Math.min(255, j.read) && p.ms - at2 > 64 && (mid6(p) - mid6(j.n)) * s >= 1.35 && (mid6(p) - mid6(j.n)) * s <= 2.6;
        });
        if (!ok) continue;
      } else if (!following) continue;
      for (const j of a) j.palmLane = s;
    }
  }
  function groupedPalms(raw, L, R, k, info) {
    if (raw.length !== 2 && raw.length !== 4 || raw.some((c) => !c.j.palmLane || c.open || c.wave || c.hazard)) return false;
    const plans = [];
    for (const tr of [L, R]) {
      const s = tr.s, cells = raw.filter((c) => c.j.palmLane === s);
      if (!cells.length) continue;
      if (cells.length !== 2 || tr.reserved[k] || tr.soft[k] || tr.holdArm[k]) return false;
      cells.sort((a2, b2) => mean(a2) - mean(b2));
      const [a, b] = cells;
      const x2 = 0.5 * (mean(a) + mean(b));
      if (Math.abs(mean(b) - mean(a) - 4) > 0.48 || s * (x2 - 8) < 1.65) return false;
      const dots = [-1.56, -0.77, 0.02, 0.78, 1.56].map((d) => x2 + s * d);
      if (cells.some((c) => !dots.some((v) => v > c.l + 0.12 && v < c.r - 0.12))) return false;
      plans.push({ tr, cells, sheet: { mode: "palm", rigid: true, ds: [0, 1, 2, 3, 4], dots } });
    }
    L.slots[k] = [];
    R.slots[k] = [];
    for (const { tr, cells, sheet } of plans) {
      for (const c of cells) c.sheet = sheet;
      tr.slots[k] = cells;
    }
    info.palmPairs = (info.palmPairs ?? 0) + 1;
    return true;
  }
  function ornamentalEdge(jobs) {
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i], n = j.n;
      if (n.kind !== "slide" || !n.nodes || j.read < 108 || n.r - n.l !== 3 || !(n.l === 0 || n.r === 15) || j.fixed || j.rail || j.sweep) continue;
      const hold2 = [jobs[i - 1], jobs[i + 1]].find((v) => v && Math.abs(v.t - j.t) < 1 && v.n.kind === "hold" && v.n.l === n.l && v.n.r === n.r && v.n.endMs > j.t + 94);
      if (!hold2) continue;
      let prior = j.t, out = false, num = 0;
      for (const q of n.nodes) {
        if (q.ms > j.t + Math.min(152, j.read)) break;
        if (q.ms - prior > 42) break;
        if (Math.abs(mid6(q) - mid6(n)) < 0.36) {
          if (out) num++;
          out = false;
          prior = q.ms;
        } else if (Math.abs(mid6(q) - mid6(n)) > 1.65) out = true;
      }
      if (num >= 3) {
        j.foldHold = hold2;
        j.foldCursor = 0;
      }
    }
  }
  function followEdge(j, ms2) {
    if (!j.foldHold || j.foldHold.n.endMs < ms2) return;
    const n = j.n, a = n.nodes;
    while (j.foldCursor + 1 < a.length && a[j.foldCursor + 1].ms <= ms2) j.foldCursor++;
    const base = mid6(n);
    for (let i = j.foldCursor; i < a.length; i++) {
      if (a[i].ms > ms2 + Math.min(j.read, 35)) break;
      if (Math.abs(mid6(a[i]) - base) < 0.34 && a[i].ms >= ms2 - 14) {
        const s = base < 8 ? -1 : 1;
        return base - s * 0.46;
      }
    }
  }

  // runtime/v2/coupled-paths.mjs
  var centre4 = (c) => (c.l + c.r) * 0.5;
  var middle = (n) => (n.l + n.r + 1) * 0.5;
  var clamp10 = (v, l, r) => Math.max(l, Math.min(v, r));
  var blend = (v) => {
    v = clamp10(v, 0, 1);
    return v * v * (3 - 2 * v);
  };
  function primeAnchor(jobs) {
    for (let i = 0; i < jobs.length; ) {
      const a = jobs[i];
      let stop = i + 1;
      while (stop < jobs.length && jobs[stop].t - a.t < 0.5) stop++;
      if (stop - i === 2) {
        const b = jobs[i + 1], v = a.n.nodes?.[1], w3 = b.n.nodes?.[1];
        const reach4 = Math.min(390, a.read, b.read);
        if (a.n.kind === "slide" && b.n.kind === "slide" && v && w3 && v.ms <= a.t + reach4 && w3.ms <= a.t + reach4 && v.ms >= a.t + 84 && Math.abs(w3.ms - v.ms) < 5 && Math.abs(middle(a.n) - middle(b.n)) >= 3.08 && (!jobs[stop] || jobs[stop].t > a.t + reach4)) {
          const x2 = middle(v) - middle(a.n), y = middle(w3) - middle(b.n);
          if (x2 * y > 0 && Math.abs(x2 - y) < 0.62 && Math.abs(x2) > 1 && Math.max(Math.abs(x2), Math.abs(y)) <= 0.024 * (v.ms - a.t)) {
            a.dualLead = b.dualLead = true;
          }
        }
      }
      if (stop - i === 4) {
        const row = jobs.slice(i, stop);
        const arms = row.filter((j) => j.n.kind === "slide" && Math.abs(middle(j.n) - 8) < 0.6 && j.n.r - j.n.l === 3);
        const sides3 = row.filter((j) => j.n.kind === "tap" && Math.abs(middle(j.n) - 8) > 4.9 && j.n.r - j.n.l >= 2);
        const q = jobs[stop];
        if (arms.length === 2 && sides3.length === 2 && arms[0].n.l === arms[1].n.l && (middle(sides3[0].n) - 8) * (middle(sides3[1].n) - 8) < 0 && q && q.t - a.t >= 84 && q.t - a.t <= Math.min(272, arms[0].read, arms[1].read) && q.n.kind === "tap" && q.n.r - q.n.l >= 2 && Math.abs(Math.abs(middle(q.n) - 8) - 2) < 0.7) {
          const role = { s: middle(q.n) < 8 ? 1 : -1, last: q.t };
          for (const j of arms) j.thumbRole = role;
        }
      }
      i = stop;
    }
  }
  function central(slides, other6, L, R, k, info) {
    const role = slides[0].j.thumbRole;
    if (!role || role !== slides[1].j.thumbRole || slides.some((c) => c.wave || c.j.fixed || c.j.rail || c.j.stroke)) return false;
    const now = k * 1e3 / 120, s = role.s, x2 = 8 + s * 0.98;
    if (now - role.last > 950 || slides.some((c) => c.l > x2 || c.r < x2 || Math.abs(centre4(c) - 8) > 0.55)) return false;
    const arm2 = s > 0 ? R : L, spare = s > 0 ? L : R;
    const held = [], free3 = [];
    for (const c of other6) {
      if (c.kind !== "tap" || c.j.fixed || c.j.stroke || c.j.rail || c.j.sweep || c.r - c.l < 2.35) return false;
      const edge = s * (centre4(c) - 8);
      if (Math.abs(edge) < 1.2) return false;
      (edge > 0 ? held : free3).push(c);
    }
    if (held.length > 1 || free3.length > 1) return false;
    const sheet = { mode: "glide", rigid: true, ds: [0], dots: [x2], anchor: slides[0] };
    const beat3 = held[0];
    if (beat3) {
      const outside = s * (centre4(beat3) - 8) > 4;
      const a = outside ? 4.3 : 2.13;
      const dots = [8 + s * a, 8 + s * (a + 0.595)];
      if (dots.some((d) => d < beat3.l || d > beat3.r)) return false;
      sheet.ds.push(...outside ? [3, 4] : [1, 2]);
      sheet.dots.push(...dots);
      sheet.tap = beat3;
    }
    for (const c of [...held, ...free3]) if (c.on) role.last = Math.max(role.last, c.j.t);
    for (const c of slides) {
      c.x = x2;
      c.l = x2 - 0.1;
      c.r = x2 + 0.1;
      c.sheet = sheet;
    }
    if (beat3) beat3.sheet = sheet;
    if (free3.length) free3[0].duet = true;
    arm2.slots[k] = slides.concat(held).sort((a, b) => a.x - b.x);
    spare.slots[k] = free3;
    info.thumbAnchor = (info.thumbAnchor ?? 0) + 1;
    return true;
  }
  function fan(slides, L, R, k, info) {
    const now = k * 1e3 / 120;
    if (slides.length !== 6 || slides.some((c) => c.on || c.wave || c.j.fixed || c.j.rail || c.j.stroke || Math.abs(c.j.t - slides[0].j.t) > 1 || c.j.n.r - c.j.n.l !== 1)) return false;
    const a = slides.slice().sort((v, w3) => middle(v.j.n) - middle(w3.j.n));
    const elapsed = now - a[0].j.t;
    if (elapsed < 285 || elapsed > 5200) return false;
    let lo2 = -Infinity;
    for (let i = 0; i < a.length; i++) {
      const c = a[i], n = c.j.n;
      if (Math.abs(middle(n) + middle(a[5 - i].j.n) - 16) > 0.51) return false;
      if (i !== 3 && i && Math.abs(middle(n) - middle(a[i - 1].j.n) - 2) > 0.6) return false;
      if (!c.j.inward) {
        for (const p of n.nodes ?? []) {
          if (p.ms > now) break;
          if (Math.abs(middle(p) - 8) < 0.65) {
            c.j.inward = true;
            break;
          }
        }
      }
      if (!c.j.inward) return false;
      lo2 = Math.max(lo2, c.open?.age ?? 0);
    }
    if (!(lo2 > 28) || Math.abs(centre4(a[0]) - 1) > 1 || Math.abs(centre4(a[5]) - 15) > 1) return false;
    slides.sort((v, w3) => centre4(v) - centre4(w3));
    const u = blend((lo2 - 155) / 1020);
    for (const tr of [L, R]) {
      const cells = tr === L ? slides.slice(0, 3) : slides.slice(3);
      const dots = [2.69 - 0.95 * u, 3.84 - 0.93 * u, 4.98 - 0.85 * u, 5.96 - 0.72 * u, 6.98 - 0.78 * u].map((x2) => 8 + tr.s * x2);
      const sheet = { mode: "sustainRub", rigid: true, ds: [0, 1, 2, 3, 4], dots, rock: 0.11 * Math.sin(elapsed * 6e-3) };
      for (const c of cells) c.sheet = sheet;
      tr.slots[k] = cells;
    }
    for (const c of a) c.j.fanFrame = k;
    info.pairFan = (info.pairFan ?? 0) + 1;
    return true;
  }
  function caught(slides, L, R, k, info) {
    if (slides.length !== 2 || !!L.holdArm[k] === !!R.holdArm[k]) return false;
    if (slides.some((c) => !(c.j.fanFrame >= k - 8) && !(c.j.airFan === k - 1))) return false;
    const arm2 = L.holdArm[k] ? R : L, high = arm2 === L ? R : L;
    if (arm2.reserved[k] || slides.some((c) => c.on || c.wave)) return false;
    const s = arm2.s;
    const dots = [-1.43, -0.21, 0.64, 1.64, 2.74].map((d) => 8 + d * s);
    const sheet = { mode: "sustainRub", rigid: true, ds: [0, 1, 2, 3, 4], dots, rock: 0.1 * Math.sin(k * 0.058) };
    slides.sort((a, b) => centre4(a) - centre4(b));
    for (let i = 0; i < 2; i++) {
      const c = slides[i];
      c.j.airFan = k;
      c.x = 8 + s * 0.68 + (i ? 1.11 : -1.11);
      c.l = c.x - 0.38;
      c.r = c.x + 0.38;
      c.sheet = sheet;
    }
    arm2.slots[k] = slides;
    high.slots[k] = [];
    info.airFan = (info.airFan ?? 0) + 1;
    return true;
  }
  function pairedPaths(raw, L, R, k, info) {
    if (!info.pairPaths || raw.length < 2 || raw.length > 6 || raw.some((c) => c.hazard || c.flick)) return false;
    const slides = raw.filter((c) => c.kind === "slide");
    if (slides.length < 2) return false;
    if (raw.length === 2 && caught(slides, L, R, k, info)) return true;
    if (L.reserved[k] || R.reserved[k] || L.soft[k] || R.soft[k] || L.holdArm[k] || R.holdArm[k]) return false;
    if (slides.length === 2 && slides[0].j.thumbRole && central(slides, raw.filter((c) => c.kind !== "slide"), L, R, k, info)) return true;
    if (slides.length === 6 && fan(slides, L, R, k, info)) return true;
    if (raw.length !== 2 || !info.followFlow || slides.some((c) => c.close || c.home || c.j.palmLane || c.open || c.j.fixed || c.j.rail || c.j.stroke || c.wave || c.j.fork)) return false;
    const [a, b] = slides.sort((v, w3) => middle(v.j.n) - middle(w3.j.n));
    if (Math.abs(a.j.t - b.j.t) > 2 || middle(b.j.n) - middle(a.j.n) < 2.15 || centre4(b) - centre4(a) < 2.13) return false;
    const l = centre4(a) - middle(a.j.n), r = centre4(b) - middle(b.j.n);
    const prepared = a.j.dualLead && b.j.dualLead && Math.abs(l - r) < 1.28;
    if (!prepared && (l * r <= 0 || Math.min(Math.abs(l), Math.abs(r)) < 0.22 || Math.abs(l - r) > 1.28)) return false;
    if (!(prepared && a.on && b.on) && (a.j.owner !== "L" || b.j.owner !== "R")) return false;
    L.slots[k] = [a];
    R.slots[k] = [b];
    for (const c of slides) {
      const x2 = centre4(c), prior = c.j.pairedX;
      if (prior != null && c.j.pairK === k - 1 && Math.abs(x2 - prior) < 0.46) c.gliding = x2 - prior;
      c.j.pairedX = x2;
      c.j.pairK = k;
      c.x = x2;
      c.ride = 2;
      if (prepared && c.r - c.l >= 1.52) c.duet = true;
    }
    info.pairMotion = (info.pairMotion ?? 0) + 1;
    return true;
  }

  // runtime/v2/cross-ribbon.mjs
  var frame6 = (t) => Math.floor(t * 0.12 + 1e-6);
  var half = (n) => n && n.r - n.l === 7 && (n.l === 0 || n.l === 8);
  var occupied = (a, t) => a.t <= t && Math.max(a.t + 158, a.sustain ? a.n.endMs + 40 : 0) >= t;
  var side4 = (n) => n.l === 0 ? "L" : "R";
  var opposite2 = (h) => h === "L" ? "R" : "L";
  var position = (n) => n.l === 0 ? 5.04 : 10.96;
  function touch(tr, k, j, x2, isRail) {
    const c = {
      j,
      x: x2,
      l: x2 - 0.69,
      r: x2 + 0.69,
      kind: j.n.kind,
      on: k === j.k,
      bar: isRail,
      flick: false,
      duet: isRail,
      role: j.role,
      crossBand: true
    };
    tr.ground[k] = 1;
    tr.slots[k] = [c];
    if (c.on) {
      j.h = j.entry.hand = tr.h;
      if (!isRail) {
        j.beat = "beat";
        j.palmAt = x2;
      }
    }
  }
  function command(tr, k, x2, z) {
    tr.ribbon ??= new Array(tr.n);
    tr.ribbon[k] = { x: x2 + tr.s * 0.68, z };
    tr.center[k] = 0;
    tr.slots[k] = [];
    tr.ground[k] = 0;
  }
  function crossRibbons(tracks, jobs, airs, info) {
    info.guidedRails = info.guidedLegs = info.guidedCrosses = 0;
    const candidates = jobs.filter((j) => j.n.kind === "slide" && half(j.n) && j.n.nodes?.length && j.read >= 278 && !j.fork && !j.rail && !j.stroke && !j.sweep);
    if (!candidates.length) return;
    const beats = /* @__PURE__ */ new Map();
    for (const j of jobs) {
      if (!beats.has(j.k)) beats.set(j.k, []);
      beats.get(j.k).push(j);
    }
    function partner(node, rail3) {
      if (!half(node)) return;
      const group = beats.get(frame6(node.ms));
      if (!group) return;
      const others = group.filter((j) => j !== rail3);
      if (others.length !== 1) return;
      const t = others[0];
      if (t.n.kind === "tap" && half(t.n) && side4(t.n) !== side4(node) && Math.abs(t.t - node.ms) < 3) return t;
    }
    for (const j of candidates) {
      const { n } = j;
      const lead = tracks[side4(n)], high = tracks[opposite2(lead.h)];
      const nodes = n.nodes;
      if (!partner(n, j) || !half(nodes[0]) || Math.abs(nodes[0].ms - j.t) > 3) continue;
      if ([lead, high].some((t) => t.slots[j.k].some((c) => c.j.t < j.t - 9))) continue;
      let legs = 0;
      for (let v = 1; v < nodes.length; v++) {
        const a = nodes[v - 1], b = nodes[v];
        const limit = a.ms + Math.min(484, j.read - 18);
        if (b.ms > limit || b.ms - a.ms < 256 || !half(b)) break;
        const first = frame6(a.ms), last = frame6(b.ms);
        const start = partner(a, j), end = partner(b, j);
        if (!start || !end) break;
        if (airs.some((e) => e.t <= b.ms + 1 && (e.t >= a.ms || occupied(e, a.ms)))) break;
        let free3 = true;
        for (let i = first; i < last; i++) {
          if (i > first && beats.has(i) || [lead, high].some((t) => t.slots[i].some((c) => c.hazard || c.j !== j && c.j !== start))) {
            free3 = false;
            break;
          }
        }
        if (!free3) break;
        const x2 = position(a), goal = position(b);
        const moved = x2 !== goal;
        for (let k = first; k < last; k++) {
          const d = k - first, r = last - k;
          const u = ease(d / (last - first)), q = ease((d - 3) / (last - first - 4));
          const glide = x2 + (goal - x2) * u;
          const beat3 = 16 - x2 - (goal - x2) * q;
          const lift3 = (moved ? 1.87 : 0.36) * Math.min(ease((d - 2) / 9), ease(r / 10));
          command(lead, k, glide, 0);
          command(high, k, beat3, lift3);
          if (k <= j.stop) touch(lead, k, j, glide, true);
          if (k <= start.k + 2) touch(high, k, start, beat3, false);
        }
        legs++;
        if (moved) info.guidedCrosses++;
        if (n.endMs <= b.ms + 1 && last + 2 < lead.n) {
          const p = 16 - goal;
          for (let k = last; k <= last + 2; k++) {
            if ([lead, high].some((t) => t.slots[k].some((c) => c.hazard || c.j !== end))) break;
            command(lead, k, goal, 0.07 * (k - last + 1));
            command(high, k, p, 0);
            touch(high, k, end, p, false);
          }
        }
      }
      if (legs) {
        info.guidedRails++;
        info.guidedLegs += legs;
      }
    }
  }
  function placeRibbons(tracks, vertical = false) {
    for (const tr of [tracks.L, tracks.R]) if (tr.ribbon) {
      for (let k = 0; k < tr.n; k++) if (tr.ribbon[k]) {
        const target = tr.ribbon[k];
        if (vertical) tr.z[k] = target.z;
        else tr.x[k] = target.x;
      }
    }
  }

  // runtime/v2/hand-corridor.mjs
  var side5 = (x2) => x2 < 8 ? "L" : "R";
  var sat2 = (x2, l, r) => Math.max(l, Math.min(x2, r));
  var either = (a, b) => Math.abs(a - b) < 0.35;
  var half2 = (n) => n.r + 1 - n.l >= 7.6 && n.r + 1 - n.l <= 8.4 && (either(n.l, 0) || either(n.r, 15));
  function relayBands(tracks, jobs, info) {
    info.halfRelay = 0;
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i], n = j.n;
      if (n.kind !== "slide" || j.fork || j.read < 185 || !half2(n) || !n.nodes?.length) continue;
      const h = side5(j.x);
      let first = i;
      while (first > 0 && jobs[first - 1].t === j.t) first--;
      let tap6, overlay = false;
      for (let b2 = first; b2 < jobs.length && jobs[b2].t === j.t; b2++) {
        const u = jobs[b2];
        if (u.n.kind === "tap" && half2(u.n)) {
          if (side5(u.x) !== h) tap6 = u;
          else overlay = true;
        }
      }
      let b = first;
      while (b < jobs.length && jobs[b].t === j.t) b++;
      const next = jobs[b], p = n.nodes.find((v) => v.ms > j.t + 0.1 && v.ms <= j.t + j.read);
      if (!tap6 && b - first !== 1 && !(overlay && b - first === 2)) continue;
      if (!next || !p || next.t > j.t + j.read || !half2(p) || !half2(next.n) || next.n.kind !== "tap" || Math.abs(next.t - p.ms) > 10 || next.t - j.t < 168 || side5(next.x) !== h || Math.abs(p.l - n.l) < 7.5) continue;
      let last = null, expected = h;
      const begin = j.k + (overlay ? 4 : 0);
      for (let k = begin; k <= j.stop; k++) {
        const A2 = tracks.L, B2 = tracks.R, L = A2.slots[k], R = B2.slots[k];
        const row = L.concat(R), s = row.find((c) => c.j === j);
        if (!s || s.merged?.length || s.open || s.wave || s.r - s.l < 7.1 || A2.holdArm[k] || B2.holdArm[k] || A2.reserved[k] || B2.reserved[k] || row.some((c) => c !== s && (c.kind !== "tap" || !half2(c.j.n)))) break;
        const target = { L: 5.15, R: 10.85 };
        const players = ["L", "R"].filter((h2) => target[h2] > s.l + 0.34 && target[h2] < s.r - 0.34);
        if (!players.length) break;
        const v = row.find((c) => c !== s), hand = v && side5(v.j.x);
        if (v && (players.includes(hand) || v.j.k === k && hand === expected)) break;
        if (v) {
          v.j.beat = "beat";
          v.j.h = v.j.entry.hand = hand;
        }
        for (const a of ["L", "R"]) {
          const tr = tracks[a], list = tr.slots[k] = [];
          if (players.includes(a)) {
            if (last !== null && last !== a && players.length === 1) info.halfRelay++;
            list.push({ ...s, x: target[a], l: target[a] - 0.48, r: target[a] + 0.48, duet: true, seat: null });
            if (players.length === 1) last = expected = a;
          } else if (hand === a) list.push({ ...v, x: target[a], l: target[a] - 0.51, r: target[a] + 0.51 });
          tr.ground[k] = +(list.length > 0);
          tr.center[k] = 0;
        }
      }
    }
  }
  function protectedSwipe(cells, s, k) {
    if (cells.length !== 2) return;
    const a = cells.find((c) => c.flick), b = cells.find((c) => c.kind === "slide");
    if (!a || !b || b.on || a.j.sweep || a.j.rail || a.j.coast || b.wave || b.open || b.merged || b.j.fork) return;
    const n = a.j.n, lo2 = Math.max(n.l, 0), hi2 = Math.min(n.r + 1, 16);
    if (hi2 - lo2 < 2.25 || b.r - b.l < 2.25 || Math.min(b.r, hi2) - Math.max(b.l, lo2) < 0.38) return;
    const edge = (b.r + b.l) / 2, dir3 = Math.sign(edge - (hi2 + lo2) / 2);
    if (dir3 !== s || Math.abs(edge - (hi2 + lo2) / 2) > 3.2) return;
    const span = Math.min(2.04, b.r - b.l - 0.13);
    const dx = 0.69, origin2 = dir3 > 0 ? b.l + 0.08 : b.r - 0.08;
    const start = origin2 - dir3 * dx * 3, end = start + dir3 * span;
    if (Math.min(start, end) < lo2 - 0.32 || Math.max(start, end) > hi2 + 0.32) return;
    const u = sat2((k - a.j.k) / 5, 0, 1);
    const x2 = start + (end - start) * u * u * (3 - 2 * u);
    const dots = [x2, x2 + s * dx, x2 + s * 2 * dx, x2 + s * 3 * dx];
    if (dots.some((d) => d < 0.16 || d > 15.84)) return;
    return { mode: "flick", ds: [1, 2, 3, 4], dots, rigid: true, blade: a, rail: b };
  }

  // runtime/v2/entry-hint.mjs
  function entryHint(rows, i, run, beat3, continued, preferred) {
    if (continued || !["L", "R"].includes(preferred) || !i || run.length < 5) return null;
    const pre = rows[i - 1], start = run[0], end = run.at(-1);
    const lead = preferred, support2 = lead === "L" ? "R" : "L";
    const sign5 = lead === "L" ? 1 : -1;
    const yellow = (j) => j.n.kind === "tap" && j.n.isEx;
    const up4 = (row, j) => row.as.length === 1 && !row.as[0].sustain && row.as[0].n.kind === "air" && row.as[0].n.airDir === "up" && row.as[0].n.parentId === j.n.id;
    if (!beat3 || beat3 !== rows[i + run.length] || !(beat3.t <= start.t + Math.min(start.read, 510)) || beat3.js.length !== 1 || !yellow(beat3.js[0]) || beat3.as.length || beat3.js[0].fixed || !up4(rows[i + run.length - 1], end) || rows[i + run.length - 1].as[0].fixed) return null;
    const gap2 = start.t - pre.t;
    if (gap2 < 200 || gap2 > 320 || pre.js.length !== 2 || !pre.js.every(yellow)) return null;
    const a = pre.js.find((j) => j.h === lead), b = pre.js.find((j) => j.h === support2);
    if (!a || !b || !up4(pre, a) || pre.as[0].h !== lead || sign5 * (b.x - a.x) < 5 || Math.abs(start.x - a.x) >= Math.abs(start.x - b.x) || sign5 * (beat3.js[0].x - end.x) >= 0) return null;
    if (rows.slice(0, i).some((r) => [...r.js, ...r.as].some((j) => (j.sustain || ["airhold", "airslide", "hold", "slide"].includes(j.n.kind)) && j.n.endMs >= pre.t))) return null;
    for (const [k, j] of run.entries()) {
      const row = rows[i + k], p = run[k - 1];
      if (row.js.length !== 1 || row.js[0] !== j || j.n.kind !== "tap" || j.n.isEx || j.fixed || row.held.length || j !== end && row.as.length || p && (sign5 * (j.x - p.x) <= 0 || (sign5 > 0 ? j.n.l !== p.n.r + 1 : j.n.r + 1 !== p.n.l))) return null;
    }
    return lead;
  }

  // runtime/v2/anchored-scrub.mjs
  var lo = (n) => Math.max(0, n.l);
  var hi = (n) => Math.min(16, n.r + 1);
  var mid7 = (n) => (lo(n) + hi(n)) / 2;
  var same3 = (a, b) => Math.abs(lo(a) - lo(b)) < 0.25 && Math.abs(hi(a) - hi(b)) < 0.25;
  var frame7 = (t) => Math.floor(t * 0.12 + 1e-6);
  var free2 = (j) => !j.fixed && !j.stroke && !j.rail && !j.precision && !j.follow;
  function head(r) {
    if (!r || r.as.length || r.js.length !== 1 || r.held.length !== 2) return;
    const j = r.js[0];
    if (j.n.kind === "flick" && free2(j)) return j;
  }
  var offsets = [0, 0.78, 1.56, 2.52];
  function travel(n, s, l, r) {
    const a = s > 0 ? lo(n) : -hi(n), b = s > 0 ? hi(n) : -lo(n);
    const inner = Math.max(a + 0.5, (s > 0 ? l : -r) + 0.04 - offsets[3]);
    const outer = Math.min(b - 0.5 - offsets[2], (s > 0 ? r : -l) - 0.04 - offsets[3]);
    const span = Math.min(1.65, outer - inner);
    if (span >= 1.05) return { inner, span };
  }
  function support(r, j) {
    const [left2, right2] = [...r.held].sort((a, b) => mid7(a.n) - mid7(b.n));
    if ([left2, right2].some((q) => q.n.kind !== "hold" || q.fork || q.rail || q.sweep || q.coast || hi(q.n) - lo(q.n) < 3)) return;
    if (left2.h !== "L" || right2.h !== "R" || hi(left2.n) >= lo(right2.n)) return;
    const x2 = mid7(j.n);
    if (x2 <= hi(left2.n) || x2 >= lo(right2.n) || hi(j.n) - lo(j.n) < 3.6 || hi(j.n) - lo(j.n) > 5.5) return;
    const dl = x2 - mid7(left2.n), dr = mid7(right2.n) - x2;
    if (Math.max(dl, dr) > 4.25 || Math.min(dl, dr) < 2.25) return;
    for (const s of dr <= dl + 0.15 ? [1, -1] : [-1, 1]) {
      const rail3 = s > 0 ? right2 : left2;
      const arc3 = travel(j.n, s, lo(rail3.n) + 0.21, hi(rail3.n) - 0.21);
      if (arc3) return { left: left2, right: right2, rail: rail3, s, arc: arc3, key: j.n };
    }
  }
  function nextHead(r, last, grip, cut) {
    if (!r || !(r.t <= cut && r.t <= last.t + last.read)) return;
    const dt3 = r.t - last.t;
    if (dt3 < 48 || dt3 > 85 || grip.period && Math.abs(dt3 - grip.period) > 5) return;
    const j = head(r);
    if (!j || !same3(j.n, grip.key) || !r.held.includes(grip.left) || !r.held.includes(grip.right)) return;
    return j;
  }
  function detectAnchor(rows, i, info, sequence2) {
    const r = rows[i], last = r.js[0], locked = last?.stroke?.anchor;
    if (locked) {
      if (last.follow) return;
      const j = nextHead(rows[i + 1], last, locked, last.t + last.read);
      if (!j) return;
      const h = last.h;
      j.h = j.fixed = j.entry.hand = h;
      j.catch = false;
      j.run = j.coast = j.rail = null;
      j.stroke = last.stroke;
      j.step = last.step + 1;
      j.sweep = { ...last.sweep, notes: [last.n, j.n] };
      j.role = j.entry.role = "RUB";
      j.entry.gestureId = "h" + j.stroke.id;
      j.interval = j.t - last.t;
      last.follow = j;
      return;
    }
    const first = head(r), prev = rows[i - 1];
    if (!first || !prev || prev.as.length || r.t - prev.t < 40 || r.t - prev.t > 238) return;
    const grip = support(r, first);
    if (!grip) return;
    const taps2 = prev.js.filter((j) => j !== grip.left && j !== grip.right);
    if (taps2.length !== 1 || taps2[0].n.kind !== "tap" || Math.abs(mid7(taps2[0].n) - mid7(first.n)) > 0.45 || lo(taps2[0].n) < lo(first.n) || hi(taps2[0].n) > hi(first.n)) return;
    const cut = r.t + first.read;
    const second = nextHead(rows[i + 1], first, grip, cut);
    if (!second) return;
    grip.period = second.t - first.t;
    const third = nextHead(rows[i + 2], second, grip, cut);
    if (!third) return;
    const m = sequence2([first, second, third], grip.rail.h, "rub", info);
    m.anchor = grip;
    m.broadFlick = true;
    info.anchor = (info.anchor ?? 0) + 1;
  }
  function anchorForm(cells, s, k) {
    if (cells.length !== 2) return;
    const blade = cells.find((c) => c.flick && c.j.stroke?.anchor);
    if (!blade) return;
    const j = blade.j, g = j.stroke.anchor;
    const rail3 = cells.find((c) => c.j === g.rail);
    if (s !== g.s || !rail3 || rail3.on || rail3.wave || rail3.open || rail3.merged || rail3.sheet || rail3.duet || blade.support || rail3.support) return;
    const frames = j.follow ? frame7(j.follow.t) - j.k : Math.round(j.interval * 0.12);
    const u = Math.max(0, Math.min(1, (k - j.k) / Math.max(1, frames)));
    const p = 0.5 - 0.5 * Math.cos(Math.PI * (j.step + u));
    const x2 = g.arc.inner + g.arc.span * p;
    const dots = offsets.map((d) => s * (x2 + d));
    if (dots[3] < rail3.l || dots[3] > rail3.r || dots.slice(0, 3).some((v) => v < lo(j.n) + 0.2 || v > hi(j.n) - 0.2)) return;
    return { mode: "rub", ds: [1, 2, 3, 4], dots, rigid: true, blade, rail: rail3 };
  }

  // runtime/v2/human-phrases.mjs
  var clamp11 = (x2, l, r) => Math.max(l, Math.min(r, x2));
  var width5 = (n) => Math.min(16, n.r + 1) - Math.max(0, n.l);
  var left = (n) => Math.max(n.l, 0);
  var right = (n) => Math.min(n.r + 1, 16);
  var side6 = (x2) => x2 < 8 ? "L" : "R";
  var other5 = (h) => h === "L" ? "R" : "L";
  var isHead = (n) => n.kind === "tap" || n.kind === "flick";
  var reg = (a, b) => Math.min(right(a), right(b)) - Math.max(left(a), left(b));
  var sign3 = (h) => h === "L" ? -1 : 1;
  var fixed = (j, h) => {
    j.h = j.fixed = j.entry.hand = h;
    j.catch = false;
    j.run = null;
  };
  var lift2 = (a, h) => {
    a.h = a.fixed = a.entry.hand = h;
    a.spring = null;
  };
  function sequence(js, h, mode, info) {
    const m = { h, mode, origin: js[0].t, id: js[0].n.id + 1 };
    if (info.followFlow && (mode === "stair" || mode === "return") && js.length >= 4 && js.every((j, i) => j.n.kind === "tap" && (!i || j.t - js[i - 1].t >= 31 && Math.abs(Math.abs(j.x - js[i - 1].x) - (width5(j.n) + width5(js[i - 1].n)) * 0.5) < 0.21)))
      m.blade = js.map((j, i) => Math.sign(i ? j.x - js[i - 1].x : js[1].x - j.x));
    const sweep = { dir: Math.sign(js[1].x - js[0].x), h, owner: h, notes: js.map((j) => j.n), first: m.origin, wide: false };
    for (let i = 0; i < js.length; i++) {
      const j = js[i];
      fixed(j, h);
      j.stroke = m;
      j.step = i;
      j.sweep = sweep;
      j.coast = null;
      j.rail = null;
      j.role = j.entry.role = mode === "rub" ? "RUB" : "TAP_SLIDE";
      j.entry.gestureId = "h" + m.id;
      if (i) {
        js[i - 1].follow = j;
        j.interval = j.t - js[i - 1].t;
      }
    }
    info[mode] = (info[mode] || 0) + 1;
    return m;
  }
  function tagBeat(b, h, kind = "beat") {
    for (const j of b.js) {
      fixed(j, h);
      j.beat = kind;
      j.sweep = null;
      j.coast = null;
    }
    for (const a of b.as) lift2(a, h);
  }
  function canTouch(g) {
    return g.js.length === 1 && isHead(g.js[0].n) && !g.js[0].fixed;
  }
  function nearHold(r, n) {
    return r.held.some((q) => q.n.endMs > r.t + 5 && (q.n.kind === "slide" || reg(q.n, n) > 0.25));
  }
  function detectSweep(rows, i, info, prev, onlyRed = false) {
    const a = rows[i], first = a.js[0];
    if (!canTouch(a) || a.as.length || first.n.kind !== "tap" || width5(first.n) > 6.2 || a.held.length) return;
    const run = [first], cut = a.t + Math.min(first.read, 510);
    let direction2 = 0, back = -1, minX = first.x, maxX = first.x, len = 0;
    for (let p = i + 1; p < rows.length && run.length < 28; p++) {
      const r = rows[p], q = run.at(-1);
      if (r.t > cut || !canTouch(r) || r.t - q.t > 48 || r.t - q.t < 12 || r.held.length) break;
      const j = r.js[0], dx = j.x - q.x, d = Math.abs(dx);
      if (d < 0.54 || d > 4.65 || width5(j.n) > 5 || reg(q.n, j.n) > 0.66) break;
      if (direction2 * dx < 0) {
        if (back >= 0 || run.length < 4) break;
        back = run.length - 1;
      }
      direction2 = Math.sign(dx);
      maxX = Math.max(maxX, j.x);
      minX = Math.min(minX, j.x);
      len += d;
      run.push(j);
      if (r.as.length) break;
    }
    if (run.length < 4 || maxX - minX < 4.3) return;
    const end = run.at(-1), dir3 = Math.sign(run[1].x - first.x);
    const last = rows[i + run.length - 1], next = rows[i + run.length];
    const dt3 = (end.t - a.t) / (run.length - 1);
    const even = run.every((j, k) => Math.abs(j.t - first.t - dt3 * k) < Math.max(1.9, 0.08 * dt3));
    const tapRun = run.every((j) => j.n.kind === "tap");
    if (back < 0 && tapRun && even && run.length >= 5 && len >= 7 && (dir3 > 0 ? right(end.n) >= 15.75 : left(end.n) <= 0.25) && next?.t <= cut && Math.abs(next.t - end.t - dt3) < 0.23 * dt3 && next.js.length >= 1 && next.js.length <= 2 && next.js.every((j) => (j.n.kind === "tap" || j.n.kind === "slide") && width5(j.n) >= 2.5 && dir3 * (j.x - 8) < -0.45)) {
      const linked = (aa, bb) => aa.length === bb.length && aa.every((l) => (l.n.airDir?.startsWith("up") || l.n.kind === "airhold") && bb.some((j) => reg(j.n, l.n) >= width5(j.n) - 0.2));
      const touch3 = next.js.filter((j) => j.n.kind === "tap");
      const tail2 = touch3.length === 1 && next.js.every((j) => reg(j.n, touch3[0].n) > 2) && linked(last.as, [end]) && !next.as.length;
      const split = !last.as.length && touch3.length === 2 && linked(next.as, next.js);
      if (tail2 || split) {
        const cont = prev && prev.dir === -dir3 && tail2 === prev.tail && a.t - prev.stamp >= dt3 * 2.5 && a.t - prev.stamp <= dt3 * 9.2;
        const pick = tail2 && info.followFlow ? entryHint(rows, i, run, next, cont, dir3 > 0 ? "L" : "R") : null;
        const familiar = pick && prev?.tail && prev.size === run.length && Math.abs(prev.dt - dt3) <= 1.8 && a.t - prev.stamp >= dt3 * 9.2 && a.t - prev.stamp <= dt3 * 60 && a.t - rows[i - 1].t >= 210;
        const h2 = cont || familiar ? prev.h : pick ?? ((tail2 ? dir3 > 0 : dir3 < 0) ? "R" : "L");
        if (pick) info.sweepEntry = (info.sweepEntry || 0) + 1;
        const m2 = sequence(run, h2, "red", info);
        m2.group = cont ? prev.group : m2.id;
        m2.tail = tail2;
        if (info.followFlow) {
          for (const v of run) v.flow = "red";
          for (const v of next.js) v.flow = "redBeat";
        }
        for (const b of last.as) lift2(b, h2);
        tagBeat(next, other5(h2), tail2 ? "beat" : "palm");
        for (const j of next.js) j.redPartner = m2;
        return { tail: tail2, dir: dir3, h: h2, group: m2.group, stamp: next.t, size: run.length, dt: dt3 };
      }
    }
    if (onlyRed) return;
    if (back >= 0) {
      if (back < 3 || run.length - 1 - back < 3 || !even || dt3 > 42 || len < 10 || Math.min(Math.abs(first.x - run[back].x), Math.abs(end.x - run[back].x)) < 4.2) return;
      const h2 = side6(first.x);
      sequence(run, h2, "return", info);
      if (info.followFlow && tapRun) for (const j of run) j.flow = "bend";
      for (const b of last.as) lift2(b, h2);
      return;
    }
    if (!even || dt3 > (info.followFlow ? 47 : 40) || len < 5.3 || last.as.length || run.length < 4) return;
    let h = Math.abs(first.x - 8) >= 4.75 ? side6(first.x) : side6((first.x + end.x) / 2 + dir3 * 0.06);
    const past = rows[i - 1], tail = past?.js?.[0];
    if (tail && past.js.length === 1 && a.t - past.t < 55 && Math.abs(tail.x - first.x) > 8 && (tail.n.kind === "flick" || tail.sweep)) {
      h = other5(tail.h);
    }
    if ((!info.followFlow || !tapRun) && next && next.t <= cut && next.t - end.t <= 52 && len >= 7 && (!info.followFlow || next.js.length >= 2 || next.as.length > 0 || past && first.t - past.t < 65) && next.js.some((b) => dir3 * (end.x - b.x) > 7.6) && run.length >= 4) {
      const split = run.findIndex((b) => dir3 * (b.x - 8) >= 0);
      if (split >= 2 && split <= run.length - 2) {
        sequence(run.slice(0, split), side6(first.x), "stair", info);
        sequence(run.slice(split), side6(end.x), "stair", info);
        info.stairRelay = (info.stairRelay ?? 0) + 1;
        return;
      }
    }
    if (info.followFlow && next?.t <= cut && next.t - end.t <= 60 && len >= 7 && next.js.length === 1 && dir3 * (end.x - next.js[0].x) > 7.6 && (!past || a.t - past.t >= 65))
      h = side6(end.x);
    const m = sequence(run, h, "stair", info);
    if (info.followFlow && !tapRun && end.n.kind === "flick" && run.length >= 4 && run.every((j, i2) => !i2 || j.n.kind === "flick") && width5(end.n) >= 1.9) {
      m.roll = dir3;
      m.flow = "through";
      m.nodes = run.map((j) => j.x);
      m.nodes[m.nodes.length - 1] -= dir3 * 0.52;
      if (next && next.t <= cut && next.t - end.t < 26) end.releaseAt = next.t;
      for (const j of run) j.flow = "through";
    }
    if (info.followFlow && tapRun) {
      for (const j of run) j.flow = "straight";
      const speed2 = (end.x - first.x) / (end.t - first.t);
      if (run.every((j) => Math.abs(j.x - first.x - speed2 * (j.t - first.t)) < 0.16)) {
        m.linear = true;
        m.velocity = speed2;
        m.originX = first.x;
      }
    }
  }
  function brush(rows, i, q) {
    const a = rows[i];
    if (!a.js.length || a.js.length > 2 || a.held.length) return;
    const eligible = (j) => j && j.n.kind === "flick" && (!j.fixed || j.openTurn && !j.stroke) && !j.rail && !j.precision && width5(j.n) >= 1.9;
    for (const first of a.js) {
      if (!eligible(first) || Math.abs(first.x - 8) < 4) continue;
      const h = side6(first.x), cut = a.t + Math.min(405, first.read);
      const relay = a.as.some((v) => v.sustain) && a.js.length === 2;
      const path = [first];
      let phase = 1, dist = 0, beat3 = 0;
      for (let p = i + 1; p < rows.length; p++) {
        const r = rows[p], prev = path.at(-1), dt3 = r.t - prev.t;
        if (r.t > cut || dt3 < 28 || dt3 > 72 || beat3 && Math.abs(dt3 - beat3) > 4 || r.held.length || !r.js.length || r.js.length > 2) break;
        const b = r.js.find((j) => eligible(j) && Math.abs(j.x - prev.x) <= (relay ? 4.1 : 3.5));
        if (!b || sign3(h) * (b.x - 8) < (relay ? -6.1 : -2.1) || Math.abs(b.x - prev.x) < 1.35) break;
        const d = (prev.x - b.x) * sign3(h);
        if (d < 0) phase = -1;
        else if (phase < 0) break;
        if (phase === 1) dist += d;
        path.push(b);
        beat3 = dt3;
        if (r.js.length > 1 || r.as.length || phase < 0 && Math.abs(b.x - first.x) < 1) break;
      }
      if (path.length < 5 || phase > 0 || dist < 4.25 || Math.abs(path.at(-1).x - first.x) > 1.25) continue;
      const z = rows[i + path.length - 1];
      if ([a, z].some((r, e) => r.js.some((j) => j !== path[e ? path.length - 1 : 0] && (j.fixed && !(r === a && j.stroke?.mode === "brush" && j.h === other5(h)) || !isHead(j.n) || sign3(h) * (j.x - 8) > -3)))) continue;
      const m = sequence(path, h, "brush", q);
      m.originX = first.x;
      if (relay) {
        for (const v of a.as) lift2(v, v.n.airDir?.startsWith("down") ? h : other5(h));
        q.flightBrush = (q.flightBrush ?? 0) + 1;
      }
      for (const r of [a, z]) {
        for (const j of r.js) if (!j.fixed) {
          fixed(j, other5(h));
          if (r === z && j.n.kind === "flick") j.openTurn = true;
        }
      }
      break;
    }
  }
  function mayRub(j) {
    return !j.fixed && isHead(j.n) && width5(j.n) >= 2.6;
  }
  function detectRub(rows, i, first, info) {
    const a = rows[i];
    if (!mayRub(first) || nearHold(a, first.n)) return;
    const path = [first], extras = [], events = [], source = first.n;
    const cut = a.t + first.read;
    let h = null, last = first, alternations = 0, maxdt = 0, tempo = 0, confirmed = false;
    let origin2 = first.x, drift = 0, slides = 0;
    const shape2 = (n) => width5(n) >= 2.6 && reg(last.n, n) >= 0.75 * Math.min(width5(n), width5(last.n)) && (Math.abs(mid2(n) - last.x) <= 0.68 || n.r - n.l >= 10 && last.n.r - last.n.l >= 10 && Math.abs(mid2(n) - last.x) <= 1.65);
    for (let k = i; k < rows.length; k++) {
      const r = rows[k];
      if (k > i && (r.t > last.t + 98.5 || r.t > (confirmed ? last.t + last.read : cut))) break;
      let j = k === i ? first : r.js.find((v) => mayRub(v) && shape2(v.n));
      let move = false;
      if (k > i && confirmed && info.followFlow && tempo >= 41 && tempo <= 70 && Math.abs(r.t - last.t - tempo) < tempo * 0.105 && last.n.kind === "tap" && width5(last.n) >= 5.8) {
        const viable = r.js.filter((v) => mayRub(v) && v.n.kind === "tap" && width5(v.n) >= 5.8 && Math.abs(v.x - last.x) <= 4.67 && reg(v.n, last.n) >= Math.min(width5(v.n), width5(last.n)) * 0.388);
        if (viable.length === 1 && (!j || j === viable[0])) {
          const b = viable[0], dx = b.x - last.x;
          if (Math.abs(dx) > 0.68 && (!drift || drift === Math.sign(dx)) && slides < 3) {
            j = b;
            move = true;
          }
        }
      }
      if (k > i && j && nearHold(r, j.n)) break;
      const n = j?.n ?? last.n;
      if (r.js.some((v) => v !== j && (v.fixed || reg(v.n, n) > 0.1 || !isHead(v.n)))) break;
      if (r.as.some((v) => v.sustain && v.n.kind !== "crush" && reg(v.n, n) > 0.01)) break;
      if (!j) {
        if (r.js.length > 2) break;
        extras.push(...r.js);
        events.push(...r.as);
        continue;
      }
      if (k > i) {
        const dt3 = j.t - last.t;
        if (dt3 < 21 || dt3 > 81 && j.n.kind === last.n.kind || tempo && dt3 < tempo * 0.52 || tempo && dt3 > tempo * 1.64) break;
        if (!confirmed && dt3 > 78 && j.n.kind === last.n.kind) break;
        if (j.n.kind !== last.n.kind) alternations++;
        if (j.n.kind === "flick" && last.n.kind === "flick" && (dt3 > 66 || width5(j.n) < 4 || width5(j.n) !== width5(first.n) || Math.abs(j.x - first.x) > 0.3)) break;
        if (!move && Math.abs(j.x - origin2) > 1.3 && !(alternations >= 2 && j.n.r - j.n.l >= 10)) break;
        if (confirmed && j.n.isEx && j.n.kind === "tap" && dt3 > 80) break;
        if (move) {
          drift = Math.sign(j.x - last.x);
          slides++;
          origin2 = j.x;
          j.shifted = true;
          info.scrubCarry = (info.scrubCarry ?? 0) + 1;
        } else if (drift && Math.abs(j.x - last.x) <= 0.68) {
          drift = 0;
          slides = 0;
          origin2 = j.x;
        }
        path.push(j);
        last = j;
        tempo = dt3;
        maxdt = Math.max(maxdt, dt3);
      }
      if (k === i || !confirmed) {
        extras.push(...r.js.filter((v) => v !== j));
        events.push(...r.as);
      }
      if (!confirmed) {
        if (path.length >= 4 && alternations >= 3 || path.length >= 6 && maxdt <= 76) {
          const x2 = path.reduce((s, v) => s + v.x, 0) / path.length;
          const wall2 = path.every((j2) => j2.n.kind === "flick" && width5(j2.n) >= 12);
          if (!wall2 && Math.abs(x2 - 8) < 1.2 && extras.length === 0) break;
          h = wall2 ? a.rubbingHand ?? first.h : extras.length ? other5(side6(extras[0].x)) : side6(x2);
          if (extras.some((v) => sign3(h) * (v.x - x2) > 0)) break;
          confirmed = true;
        }
      } else {
        extras.push(...r.js.filter((v) => v !== j));
        events.push(...r.as);
      }
    }
    if (!confirmed) return;
    const m = sequence(path, h, "rub", info);
    m.migrated = path.some((j) => j.shifted);
    m.mixed = path[1].n.kind !== first.n.kind;
    if (info.followFlow) for (const j of path) j.flow = "rub";
    m.broadFlick = first.n.kind === "flick" && path[1].n.kind === "flick";
    for (const q of extras) if (q.t <= last.t) {
      fixed(q, other5(h));
      q.sweep = null;
      if (info.followFlow && q.n.kind === "tap") {
        q.flow = "sideBeat";
        q.beat = "beat";
      }
    }
    for (const q of events) if (q.t <= last.t) lift2(q, other5(h));
  }
  function airLadders(rows, info, q) {
    let prior = null, sky = null;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], first = row.js[0];
      if (sky && sky.n.endMs <= row.t) sky = null;
      for (const a of row.as) if (a.sustain && (!sky || a.n.endMs > sky.n.endMs)) sky = a;
      if (!sky || sky.n.kind !== "airslide" || sky.spring || row.js.length !== 1 || first.n.kind !== "flick" || first.fixed || Math.abs(first.x - 8) < 1.8 || first.read < 170) continue;
      const step2 = width5(first.n);
      if (step2 < 2 || step2 > 4) continue;
      const path = [], cut = Math.min(first.t + Math.min(341, first.read - 10), sky.n.endMs);
      let beat3 = 0, d = 0;
      for (let p = i; p < rows.length && path.length < 6; p++) {
        const r = rows[p];
        if (r.t > cut || r.js.length !== 1 || r.held.length || r.as.some((e) => e.sustain || e.spring || e.fixed)) break;
        const j = r.js[0];
        if (j.fixed || j.stroke || j.sweep || j.rail || j.coast || j.n.kind !== "flick" || width5(j.n) !== step2) break;
        if (path.length) {
          const dx = j.x - path.at(-1).x, dt3 = j.t - path.at(-1).t;
          if (Math.abs(dx) !== step2 || d && Math.sign(dx) !== d || dt3 < 51 || dt3 > 84 || beat3 && Math.abs(beat3 - dt3) > 3) break;
          d = Math.sign(dx);
          beat3 = dt3;
        }
        path.push(j);
      }
      const last = path.at(-1);
      if (path.length < 4 || Math.abs(first.x - last.x) < 7.6 || d * (first.x - 8) > -1.8 || d * (last.x - 8) < 1.8) continue;
      const hasReturn = prior && prior.sky === sky && prior.d === d && first.t - prior.t < 106;
      const h = hasReturn && info.flickRelay ? other5(prior.h) : side6(first.x);
      const m = sequence(path, h, "brush", q);
      const v = (last.x - first.x) / (last.t - first.t);
      m.leg = { d, v, x: first.x - d * 0.96, sky };
      prior = { h, d, t: last.t, sky };
      for (let b = 0; b < path.length; b++) {
        const j = path[b];
        j.role = j.entry.role = "FLICK";
        for (const a of rows[i + b].as) if (!a.sustain) lift2(a, other5(h));
      }
      q.legs = (q.legs ?? 0) + 1;
      i += path.length - 1;
    }
  }
  function stripePairs(rows, info) {
    let block = -Infinity;
    const single3 = (r) => r && r.js.length === 1 && r.js[0].n.kind === "flick" && width5(r.js[0].n) === 4;
    const boundary = (r) => r && r.js.length === 2 && r.js.every((b) => b.n.kind === "flick" && width5(b.n) === 4 && Math.abs(b.x - 8) === 6);
    const free3 = (r) => !r.held.length && r.js.every((j) => j.stroke?.stripe || !j.fixed && !j.rail && !j.stroke && !j.precision);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], b = rows[i + 1];
      if (r.as.some((v) => v.sustain)) block = Math.max(block, ...r.as.filter((v) => v.sustain).map((v) => v.n.endMs));
      if (r.t < block - 0.1 || !b || r.t >= b.t || !free3(r) || !free3(b)) continue;
      if (!single3(r) && !boundary(r) || !single3(b) && !boundary(b)) continue;
      const dt3 = b.t - r.t;
      if (dt3 < 46 || dt3 > 70 || dt3 > r.js[0].read) continue;
      const p = rows[i - 1], c = rows[i + 2], d = rows[i + 3], cut = r.t + r.js[0].read;
      const edge = boundary(r) || boundary(b) || boundary(p) && r.t - p.t < 72 || c?.t <= cut && boundary(c) && c.t - b.t < 72 || d?.t <= cut && boundary(d) && single3(c) && d.t - b.t < 143;
      if (!edge) continue;
      for (const j of r.js) {
        const v = b.js.find((v2) => side6(v2.x) === side6(j.x) && Math.abs(v2.x - j.x) === 4);
        if (!v || j.fixed || v.fixed) continue;
        const h = side6(j.x), dir3 = Math.sign(v.x - j.x);
        if (![2, 6, 10, 14].includes(j.x) || ![2, 6, 10, 14].includes(v.x)) continue;
        const m = sequence([j, v], h, "brush", info);
        m.stripe = dir3;
        info.stripes = (info.stripes ?? 0) + 1;
      }
    }
  }
  function edgeStroke(rows, i, q) {
    const a = rows[i];
    if (!a || a.js.length < 2 || a.as.length) return;
    const m = a.js.filter((j) => j.n.kind === "tap"), bars = a.js.filter((j) => j.n.kind === "hold");
    if (m.length !== 1 || m.length + bars.length !== a.js.length || !bars.length) return;
    const tap6 = m[0];
    if (tap6.fixed || tap6.stroke || tap6.rail || width5(tap6.n) > 5 || tap6.read < 125) return;
    const dom = side6(bars[0].x - tap6.x + 8), h = other5(dom), s = sign3(h);
    if (bars.some((j) => j.fixed || j.stroke || (j.x - tap6.x) * s > -2.95 || j.n.endMs - a.t < 56 || width5(j.n) < 1.9) || a.held.some((j) => j.n.kind === "slide")) return;
    const path = [tap6], cut = a.t + Math.min(201, tap6.read);
    for (let b = i + 1; b < rows.length && path.length <= 4; b++) {
      const r = rows[b], j = r.js[0], z = path.at(-1);
      if (r.t > cut || r.js.length !== 1 || j.n.kind !== "flick" || j.fixed || j.rail || j.stroke || j.precision || r.t - z.t > 59 || r.t - z.t < 24 || s * (j.x - z.x) < 1.11 || s * (j.x - z.x) > 4.5 || width5(j.n) < 1.85) return;
      path.push(j);
      if (!r.as.length) continue;
      if (path.length < 3 || r.as.length !== 1 || r.as[0].sustain || r.as[0].fixed || !r.as[0].n.airDir?.startsWith("up") || s * (j.x - 8) < 5.65) return;
      const swing = sequence(path, h, "brush", q);
      swing.outbound = true;
      for (const v of bars) fixed(v, dom);
      lift2(r.as[0], h);
      const turn = rows[b + 1];
      if (turn && turn.t <= cut && turn.t - r.t < 110 && turn.js.length && !turn.as.length && turn.js.every((v) => v.n.kind === "hold" && !v.fixed && Math.abs(v.x - tap6.x) < 0.8 && Math.abs(v.x - bars[0].x) < 6.15)) {
        for (const v of turn.js) fixed(v, dom);
      }
      q.outbound = (q.outbound ?? 0) + 1;
      return;
    }
  }
  function recognize(a, info) {
    const rows = [], map = /* @__PURE__ */ new Map();
    function group(j) {
      if (!map.has(j.t)) map.set(j.t, { t: j.t, js: [], as: [] });
      return map.get(j.t);
    }
    for (const j of a.jobs) group(j).js.push(j);
    for (const j of a.airs) group(j).as.push(j);
    rows.push(...map.values());
    rows.sort((l, r) => l.t - r.t);
    let held = [], rubLock = null;
    for (const [i, row] of rows.entries()) {
      if (rubLock && rubLock.end < row.t - 0.01) rubLock = null;
      const sustained = row.as.filter((a2) => a2.sustain);
      if (sustained.length) {
        const wall2 = (v) => v?.js.length === 1 && v.js[0].n.kind === "flick" && width5(v.js[0].n) >= 12;
        const p = wall2(row) ? i : i + 1, b = rows[p], c = rows[p + 1], cut = row.t + Math.min(135, sustained[0].read);
        if (!rubLock && b?.t <= cut && c?.t <= cut && c.t - b.t <= 66 && wall2(b) && wall2(c) && !sustained.some((a2) => a2.spring || a2.fixed) && row.js.every((j) => isHead(j.n) && width5(j.n) >= 11)) {
          const airborne = side6(sustained.reduce((x2, q2) => x2 + q2.x, 0) / sustained.length - 0.01);
          rubLock = { airborne, end: row.t };
        }
        if (rubLock) {
          for (const v of row.as) lift2(v, rubLock.airborne);
          rubLock.end = Math.max(rubLock.end, ...sustained.map((a2) => a2.n.endMs));
        }
      }
      if (rubLock) row.rubbingHand = other5(rubLock.airborne);
      row.held = held = held.filter((j) => j.n.endMs > row.t + 1);
      held = held.concat(row.js.filter((j) => ["slide", "hold"].includes(j.n.kind)));
    }
    const q = info.phrases = { red: 0, return: 0, rub: 0, stair: 0, bricks: 0, precision: 0 };
    q.followFlow = info.followFlow;
    if (info.airLadders) airLadders(rows, info, q);
    if (q.followFlow) {
      let priorRed;
      for (let i = 0; i < rows.length; i++) {
        const group2 = detectSweep(rows, i, q, priorRed, true);
        if (group2) priorRed = group2;
      }
    }
    planPhrases(rows, q, sequence);
    let prev;
    for (const [i, r] of rows.entries()) {
      detectAnchor(rows, i, q, sequence);
      brush(rows, i, q);
      const p = detectSweep(rows, i, q, prev);
      if (p) prev = p;
      for (const j of r.js) if (!j.fixed) detectRub(rows, i, j, q);
    }
    finishScrubs(rows, q, sequence);
    stripePairs(rows, q);
    if (info.edgeBrush) for (let i = 0; i < rows.length; i++) edgeStroke(rows, i, q);
    const prior = { L: null, R: null };
    let airEnd = -1;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i], js = r.js;
      for (const v of r.as) if (v.sustain) airEnd = Math.max(airEnd, v.n.endMs);
      if (!js.length) continue;
      if (js.length === 2 && !r.held.length && airEnd < r.t && js.every((j) => !j.fixed && !j.sweep && !j.rail)) {
        const u = js.find((j) => j.n.kind === "tap"), v = js.find((j) => j.n.kind === "flick");
        if (u && v && Math.abs(u.x - v.x) >= 6.5 && side6(u.x) !== side6(v.x) && width5(u.n) >= 2 && width5(v.n) >= 2 && r.as.length === 1 && reg(u.n, r.as[0].n) >= 1.5) {
          fixed(u, side6(u.x));
          fixed(v, side6(v.x));
          lift2(r.as[0], u.h);
          v.groundSwipe = true;
        }
      }
      if (!r.held.length && r.t > airEnd && js.length <= 3 && js.every((j) => isHead(j.n))) {
        for (const j of js) if (j.n.kind === "flick" && !j.sweep && !j.rail && width5(j.n) >= 3 && js.every((z) => j === z || reg(j.n, z.n) <= 0 && Math.abs(z.x - j.x) >= 5.5))
          j.freeSwipe = true;
      }
      const allTaps = js.every((j) => j.n.kind === "tap" && !j.fixed);
      if (allTaps && js.length === 1 && width5(js[0].n) >= 8 && !r.held.length) {
        const j = js[0], q2 = rows[i + 1], hand = ["L", "R"].find((h) => {
          const last = prior[h];
          if (!last || r.t - last.t > 214 || !last.dense || last.t === prior[other5(h)]?.t) return false;
          return last.x > left(j.n) && last.x < right(j.n) && q2?.t <= r.t + Math.min(219, j.read) && q2.js.filter((v) => side6(v.x) === h && v.n.kind === "tap" && Math.abs(v.x - last.x) <= 3.5).length >= 2;
        });
        if (hand) {
          fixed(j, hand);
          j.beat = "palm";
          j.palmAt = prior[hand].x;
        }
      }
      if (allTaps && js.length >= 2 && js.length <= 6 && !r.held.length && r.as.every((v) => !v.sustain)) {
        const local = js.every((j) => sign3(side6(js[0].x)) * (j.x - 8) > 0.49);
        const l = js.filter((v) => v.x < 8), b = js.filter((v) => v.x >= 8);
        const clusters = [l, b].filter((x2) => x2.length);
        const good = clusters.every((c) => c.length <= 3 && left(c.at(-1).n) - right(c[0].n) <= 3.4);
        if (good && (local || js.length >= 4 && b.length >= 1 && l.length >= 1)) {
          for (const g of clusters) {
            if (g.length < 2) continue;
            const h = side6(g[0].x);
            for (const j of g) {
              fixed(j, h);
              j.beat = g.length > 2 || left(g.at(-1).n) - right(g[0].n) > 0.45 ? "palm" : "join";
            }
            for (const v of r.as) if (g.some((j) => Math.abs(j.x - v.x) < 1.1)) lift2(v, h);
            q.bricks++;
          }
        }
      }
      if (js.length === 2 && js.every((j) => !j.fixed && j.n.kind === "flick") && js[0].x < 7.1 && js[1].x > 8.9) {
        const like = (v) => v && v.js.length === 2 && v.js.every((u, k) => u.n.kind === "flick" && Math.abs(u.x - js[k].x) >= 1.65 && reg(u.n, js[k].n) > 0.3);
        const p = rows[i - 1], n = rows[i + 1];
        if (!r.held.length && (p && r.t - p.t <= 97 && like(p) || n && n.t - r.t <= Math.min(js[0].read, 97) && like(n))) {
          for (const j of js) j.precision = true;
          q.precision += 2;
        }
      }
      for (const h of ["L", "R"]) {
        const c = js.filter((j) => side6(j.x) === h);
        if (c.length) prior[h] = { t: r.t, dense: c.length >= 2 && c.every((j) => j.n.kind === "tap"), x: (c[0].x + c.at(-1).x) / 2 };
      }
    }
  }
  function pathX(j, k) {
    const m = j.stroke, n = j.n, next = j.follow, kk = next ? Math.floor(next.t * 0.12 + 1e-6) : j.k + 3;
    const u = next ? clamp11((k - j.k) / Math.max(1, kk - j.k), 0, 1) : m.mode === "rub" ? clamp11((k - j.k) / Math.max(3, j.interval * 0.12), 0, 0.85) : 0;
    if (m.blade) {
      const d = m.blade[j.step + 1] ?? m.blade[j.step], offset = 0.265;
      const p = j.x - m.blade[j.step] * offset;
      if (!next) return clamp11(p + d * offset * clamp11((k - j.k) / 2, 0, 1), 0.58, 15.42);
      const f = clamp11((k / 0.12 - j.t + 1.8) / (next.t - j.t), 0, 1);
      const a = width5(n), b = width5(next.n), edge = d > 0 ? right(n) : left(n);
      const v = 2 * a * b / (a + b), g = f < 0.5 ? 2 * f : 2 * f - 1;
      const mid12 = edge - d * offset, span = f < 0.5 ? a : b;
      const delta = f < 0.5 ? g * g * (g - 1) * (v - a) : g * (g - 1) * (g - 1) * (v - b);
      return clamp11((f < 0.5 ? p : mid12) + d * 0.5 * (g * span + delta) + (f < 0.5 ? g * offset * (m.blade[j.step] - d) : 0), 0.58, 15.42);
    }
    if (m.flow) {
      const g = k / 0.12 - m.origin;
      if (m.steps) {
        const u2 = clamp11((k - m.start) / m.steps, 0, 1);
        const tail = m.flow === "cascade" || m.coupled && m.roll ? Math.max(0, k - m.start - m.steps) * (m.roll || m.dir) * (m.coupled ? 0.72 : 0.43) : 0;
        return m.originX + (m.lastX - m.originX) * u2 + tail;
      }
      if (m.nodes) {
        const x3 = m.nodes[j.step], y = m.nodes[j.step + 1] ?? x3;
        const p = next || !m.endAt ? u : clamp11((k - j.k) / Math.max(1, Math.floor(m.endAt * 0.12 + 1e-6) - j.k), 0, 1);
        const tail = !next && m.roll ? m.roll * (k - j.k) * (m.fastEnd ? 0.75 : m.coupled ? 0.43 : 0.61) : 0;
        return clamp11(x3 + (y - x3) * p + tail, 0.62, 15.38);
      }
      if (m.flow === "accent") {
        const e2 = clamp11((g + 3.35) / m.duration, 0, 1);
        return m.originX + (m.lastX - m.originX) * e2;
      }
      const e = clamp11((g + 3.85) / m.duration, 0, 1);
      let aim = m.originX + (m.lastX - m.originX) * e;
      if (!next && j.n.kind === "flick") aim += m.dir * 0.41 * (k - j.k);
      if (k === j.k) aim = clamp11(aim, left(n) + 0.13, right(n) - 0.13);
      return clamp11(aim, 0.64, 15.36);
    }
    if (m.mode === "rub") {
      const a = left(n), b = right(n);
      const ln = next ? left(next.n) : a, rn = next ? right(next.n) : b;
      const l = a + (ln - a) * u, r = b + (rn - b) * u;
      if (m.broadFlick) {
        const amp2 = Math.min(2.04, (r - l) * 0.5 - 0.35), bias = r - l >= 12 ? sign3(m.h) * 2.45 : 0;
        const phase2 = next ? u : clamp11((k - j.k) / Math.max(3, j.interval * 0.12), 0, 1);
        return clamp11((l + r) * 0.5 + bias + sign3(m.h) * amp2 * Math.sin((j.step + phase2) * Math.PI / 2), l + 0.33, r - 0.33);
      }
      const centre5 = clamp11((l + r) / 2 + (r - l > 5 && m.mixed ? sign3(m.h) * Math.min(2.6, 0.24 * (r - l - 5)) : 0), l + 0.9, r - 0.9);
      const close = m.mixed && j.step > 1 && (next ? next.interval >= 76 && !next.follow : j.interval >= 76);
      const shift = close ? n.kind === "flick" ? u * 1.24 : next ? 0 : 1.24 : 0;
      const phase = (j.step + u + (m.mixed ? 0.36 : 0.08) + shift) * Math.PI / 2;
      const amp = Math.min(m.mixed ? 1.67 : 1.42, (r - l) * 0.5 - 0.34);
      return clamp11(centre5 + sign3(m.h) * amp * Math.asin(0.84 * Math.sin(phase)) / Math.asin(0.84), l + 0.2, r - 0.2);
    }
    if (m.mode === "brush") {
      if (m.leg) {
        const { v, x: x3 } = m.leg;
        return clamp11(x3 + v * (k / 0.12 - m.origin + 3.95), 0.56, 15.44);
      }
      if (m.stripe) {
        const a = j.x - 0.58 * m.stripe;
        return clamp11(a + m.stripe * (next ? 4 * u : Math.min(1.82, (k - j.k) * 0.465)), 0.56, 15.44);
      }
      const c = clamp11(j.x, 0.85, 15.15);
      if (next) return c + (clamp11(next.x, 0.85, 15.15) - c) * u;
      return clamp11(c + sign3(m.h) * Math.min(1, (k - j.k) * 0.38), 0.55, 15.45);
    }
    if (m.linear && next) {
      const xf = m.originX + (k * 1e3 / 120 - m.origin + 3.6) * m.velocity;
      return clamp11(xf, 0.67, 15.33);
    }
    const x2 = m.mode === "red" && j.step === 0 && next ? clamp11(next.x - 2 * Math.sign(next.x - j.x), left(n) + 0.48, right(n) - 0.48) : clamp11(j.x, 0.67, 15.33);
    return next ? x2 + (clamp11(next.x, 0.67, 15.33) - x2) * u : x2;
  }

  // runtime/v2/compact-fit.mjs
  var pairs2 = [[1, 2], [2, 3]];
  var clamp12 = (x2, l, r) => Math.max(l, Math.min(x2, r));
  function pose(f, ds, s) {
    let l = 0.55, r = 15.45, x2 = 0;
    for (let i = 0; i < 2; i++) {
      const d = ds[i], a = f.dots[i] - s * U_ROOT[d], w3 = ABD_CAP[d] - 0.03;
      l = Math.max(l, a - w3);
      r = Math.min(r, a + w3);
      x2 += a * 0.5;
    }
    return l <= r ? { ds, l, r, x: clamp12(x2, l, r) } : null;
  }
  function compactFit(tr) {
    const { forms: forms2, slots, s } = tr, locked = /* @__PURE__ */ new WeakMap(), home3 = 8 + s * 3.4;
    let lo2 = home3, hi2 = home3, last = -Infinity;
    for (let k = 0; k < tr.n; k++) {
      const f = forms2[k], cells = slots[k];
      if (!f?.rigid) {
        if (cells.length) last = -Infinity;
        continue;
      }
      const gap2 = k - last;
      if (f.ds.length === 2 && ["flick", "join", "beat"].includes(f.mode)) {
        const j = cells[0].j;
        let ds = locked.get(j);
        if (!ds && cells.every((c) => c.on)) {
          let best = Infinity;
          for (const pair2 of pairs2) {
            const p = pose(f, pair2, s);
            if (!p) continue;
            const reach4 = Math.max(0, p.l - hi2, lo2 - p.r);
            const excess = Math.max(0, reach4 - 0.72 * gap2);
            const travel2 = Math.max(0, p.x - hi2, lo2 - p.x);
            const cost = 6 * excess + travel2 / gap2 + 0.08 * Math.abs(p.x - home3) + 0.12 * (pair2[0] !== f.ds[0]);
            if (cost < best) {
              best = cost;
              ds = pair2;
            }
          }
          if (ds) for (const c of cells) locked.set(c.j, ds);
        }
        if (ds && ds[0] !== f.ds[0] && cells.every((c) => locked.get(c.j) === ds)) {
          const p = pose(f, ds, s);
          if (p) Object.assign(f, p);
        }
      }
      const span = f.mode === "rub" ? 0.32 : ["red", "return", "stair"].includes(f.mode) ? 0.22 : 0.72;
      const l = Math.max(f.l, f.x - span), r = Math.min(f.r, f.x + span);
      lo2 = clamp12(lo2 - 0.72 * gap2, l, r);
      hi2 = clamp12(hi2 + 0.72 * gap2, l, r);
      last = k;
    }
  }

  // runtime/v2/hand-form.mjs
  var clamp13 = (x2, l, r) => Math.max(l, Math.min(r, x2));
  var modes = { spread: 2, sustainRub: 2, brace: 1, anchor: 1, join: 1, glide: 1, flick: 1, beat: 1, palm: 2, red: 3, brush: 3, return: 3, stair: 3, rub: 4, precision: 5 };
  var forms = {
    fixedBrace: "定掌守条",
    press: "独立指压",
    counter: "双手对切",
    brace: "并指守外沿",
    anchor: "拇指守条",
    sustainRub: "整掌贴板慢搓",
    spread: "整掌守条",
    join: "并指拍",
    glide: "并指随条",
    flick: "并指滑",
    beat: "接拍",
    palm: "整掌拍",
    brush: "并指折返滑",
    red: "并指红滑",
    return: "并指折返",
    stair: "并指扫",
    rub: "锁手搓",
    precision: "精度拨",
    split: "分指"
  };
  var names = { spread: "掌", sustainRub: "贴", brace: "沿", anchor: "守", join: "并", glide: "随", flick: "滑", beat: "拍", palm: "掌", brush: "折滑", red: "红滑", return: "折返", stair: "扫", rub: "搓", precision: "拨", split: "分" };
  function mark(j, h, id, mode, ds, primary) {
    const main = h + (primary + 1), ids = ds.map((i) => h + (i + 1)), e = j.entry;
    const badge2 = h + names[mode];
    Object.assign(e, {
      hand: h,
      fingers: ids,
      strikes: ids,
      primaryFinger: main,
      isMultiFinger: ds.length > 1,
      arch: !!j.arch,
      gestureId: "g" + id,
      actionId: id,
      actionType: modes[mode] ?? 0,
      control: mode,
      coordinated: true,
      badgeText: badge2,
      shortBadge: badge2,
      gestures: [{ id: "g" + id, role: e.role, hand: h, control: mode }]
    });
    j.digit = primary;
    j.control = mode;
  }
  function grasp(cells, s) {
    const first = cells[0], j = first.j;
    if (cells.some((c) => c.bar || c.flick || c.j.sweep || c.j.rail || c.j.coast || c.j.t !== j.t)) return;
    const last = cells.at(-1);
    const single3 = cells.length === 1;
    const gap2 = last.l - first.r;
    if (single3 && (!j.beat || j.beat === "beat" && first.r - first.l < 1.1)) return;
    if (cells.length > 4 || gap2 > 4.25) return;
    const mode = cells.length > 2 || j.beat === "palm" || gap2 > 0.95 ? "palm" : j.beat === "beat" ? "beat" : "join";
    let x2 = single3 ? j.palmAt ?? (first.l + first.r) / 2 : (first.r + last.l) / 2;
    if (single3) x2 = clamp13(x2, first.l + 0.39, first.r - 0.39);
    let ds, dots;
    if (mode === "palm") {
      const large = gap2 > 3.12;
      ds = large ? [0, 1, 2, 3, 4] : [1, 2, 3, 4];
      const d = Math.max(1.12, gap2 / 2 + 0.05);
      dots = ds.map((_, i) => x2 + s * (2 * i / (ds.length - 1) - 1) * d);
      if (j.arch && cells.length === 2 && gap2 >= 1.3 && d < 2) {
        ds = [0, 1, 4];
        dots = [x2 - s * (d + 0.37), x2 - s * d, x2 + s * d];
      }
    } else {
      ds = [1, 2];
      const d = clamp13(gap2 * 0.5 + 0.075, 0.265, 0.6);
      dots = [x2 - s * d, x2 + s * d];
    }
    if (cells.some((c) => !dots.some((p) => p >= c.l - 0.09 && p <= c.r + 0.09))) return;
    return { mode, ds, dots, rigid: true };
  }
  function shape(cells, s, k) {
    const c = cells[0], j = c.j;
    if (c.sheet && cells.every((q) => q.sheet === c.sheet)) return c.sheet;
    if (j.exitPair && cells.length === 1) {
      const x2 = clamp13(c.x, 0.58, 15.42);
      return { mode: "flick", ds: [2, 3], dots: [x2 - s * 0.255, x2 + s * 0.255], deck: 0.67, rigid: true, drive: 0.12 };
    }
    if (c.duet && cells.length === 1) return { mode: c.kind === "tap" ? "join" : "glide", ds: [1, 2], dots: [c.x - s * 0.275, c.x + s * 0.275], rigid: true };
    const slide = anchorForm(cells, s, k) ?? protectedSwipe(cells, s, k);
    if (slide) return slide;
    if (j.stroke && cells.length === 1) {
      const mode = j.stroke.mode;
      if (j.stroke.coupled) {
        const x3 = clamp13(c.x, 0.565, 15.435), d2 = j.stroke.shortFan ? 0.354 : 0.252;
        return { mode, ds: [2, 3], dots: [x3 - s * d2, x3 + s * d2], rigid: true, drive: 0.082, deck: s < 0 ? 0.382 : 0.614 };
      }
      if (mode === "red" || mode === "rub" || mode === "brush") {
        const x3 = clamp13(c.x, 0.565, 15.435), d2 = mode === "red" ? 0.242 : 0.28;
        return { mode, ds: [1, 2], dots: [x3 - s * d2, x3 + s * d2], rigid: true, drive: j.flow === "outward" ? 0.065 : j.flow === "accent" && j.step === 0 && j.n.r - j.n.l >= 2 ? 0.39 : void 0 };
      }
      const x2 = clamp13(c.x, 0.58, 15.42), d = 0.21;
      return { mode, ds: [2, 3], dots: [x2 - s * d, x2 + s * d], deck: j.stroke.deck, rigid: true };
    }
    if (cells.length === 1 && c.flick && !j.sweep && !j.coast && !j.rail) {
      j.precision = false;
      const x2 = clamp13(c.x, 0.59, 15.41);
      const ds = j.compactPair ??= s * (x2 - 8) > 3.6 ? [2, 3] : [1, 2];
      return { mode: "flick", ds, dots: [x2 - s * 0.245, x2 + s * 0.245], rigid: true };
    }
    if (cells.length === 1 && j.n.kind === "slide" && j.n.r - j.n.l >= 3 && !j.fork && !j.rail && !j.sweep && !c.seat && !c.wave && !c.open && !c.mixed && !c.merged && !c.flow && c.r - c.l >= 2.5) {
      return { mode: "glide", ds: [1, 2], flex: true };
    }
    return grasp(cells, s);
  }
  function corridor(form, s) {
    let l = 0.55, r = 15.45, mean2 = 0;
    for (let i = 0; i < form.ds.length; i++) {
      const d = form.ds[i], root3 = form.dots[i] - s * U_ROOT[d];
      l = Math.max(l, root3 - ABD_CAP[d] + 0.03);
      r = Math.min(r, root3 + ABD_CAP[d] - 0.03);
      mean2 += root3;
    }
    if (r < l) return null;
    const x2 = clamp13(mean2 / form.ds.length, l, r);
    return { l, r, x: x2 };
  }
  function fitForms(tracks, info) {
    info.forms = {};
    info.formDrop = 0;
    for (const tr of [tracks.L, tracks.R]) {
      const arr = tr.forms = new Array(tr.n);
      for (let k = 0; k < tr.n; k++) {
        const cells = tr.slots[k];
        if (!cells.length) continue;
        if (cells.length === 2 && cells[1].l - cells[0].r > 1.3 && cells[0].on) {
          const u = cells[0].j;
          for (let i = Math.ceil(cells[0].r); i < Math.floor(cells[1].l); i++) if (cells[0].hazard & 1 << i) u.arch = true;
          const reach4 = Math.min(11, Math.floor(0.12 * u.read));
          for (let f = k + 1; f <= Math.min(k + reach4, tr.n - 1); f++) {
            if (tr.slots[f].some((c) => c.on && c.x > cells[0].r && c.x < cells[1].l)) {
              u.arch = true;
              break;
            }
          }
        }
        const v = shape(cells, tr.s, k);
        if (!v) continue;
        const j = cells[0].j;
        v.unit = v.heldUnit ?? (v.blade ? v.blade.j.stroke?.id ?? v.blade.j.n.id + 1 : j.stroke?.id ?? Math.min(...cells.map((c) => c.j.n.id)) + 1);
        if (!v.flex) {
          const bound2 = corridor(v, tr.s);
          if (!bound2) {
            info.formDrop++;
            continue;
          }
          Object.assign(v, bound2);
        }
        arr[k] = v;
      }
      compactFit(tr);
      if (info.followFlow) for (let k = 0; k < arr.length; k++) {
        const f = arr[k];
        if (f?.mode !== "flick" || f.blade) continue;
        const j = tr.slots[k][0].j;
        if (k !== j.k || j.read < 130 || j.stop > k + 7 || j.stop <= k || j.precision) continue;
        let clean2 = true;
        for (let u = Math.max(0, k - 6); u <= Math.min(tr.n - 1, j.stop + 6); u++) {
          if (u >= k && u <= j.stop) {
            if (arr[u]?.mode !== "flick" || arr[u]?.unit !== f.unit || tr.slots[u].length !== 1) {
              clean2 = false;
              break;
            }
          } else if (tr.slots[u].length) {
            clean2 = false;
            break;
          }
        }
        if (clean2) for (let u = k; u <= j.stop; u++) arr[u].drive = 0.052;
      }
    }
  }
  function driveForm(tr, k, info) {
    const f = tr.forms?.[k];
    if (!f) return false;
    const { h, s, pads } = tr, cells = tr.slots[k], j = cells[0].j, mode = f.mode;
    if (f.flex) {
      const c = cells[0], last = pads[1][k - 1];
      const low = Math.max(c.l + 0.31, tr.x[k] - s * 0.68 - 0.7);
      const high = Math.min(c.r - 0.31, tr.x[k] - s * 0.68 + 0.7);
      if (low > high) return false;
      const x2 = last?.j === j && last.control === "glide" ? clamp13(last.x + s * 0.265 + (c.gliding ?? 0), low, high) : clamp13(tr.x[k] - s * 0.68, low, high);
      f.dots = [x2 - s * 0.265, x2 + s * 0.265];
    }
    if (f.rim) {
      const rail3 = f.rim.j;
      for (let q = 0; q < f.ds.length; q++) {
        const d = f.ds[q], press = d < 3, act = press ? f.tap.j : rail3;
        const v = [0, 0.424, 0.384, 0.473, 0.652][d];
        pads[d][k] = {
          j: act,
          x: f.dots[q],
          v,
          row: +(v > 0.5),
          head: null,
          control: press ? "join" : "brace",
          unit: act.n.id + 1
        };
      }
      if (f.rim.on) {
        mark(rail3, h, rail3.n.id + 1, "brace", [3, 4], 3);
        rail3.row = 0;
      }
      if (f.tap?.on) {
        const act = f.tap.j;
        mark(act, h, act.n.id + 1, "join", [1, 2], 1);
        act.row = 0;
      }
      info.forms.brace = (info.forms.brace ?? 0) + +(tr.forms[k - 1]?.mode !== "brace");
      return true;
    }
    if (f.edgeBrace) {
      const anchor = f.edgeBrace.j;
      for (let q = 0; q < f.ds.length; q++) {
        const i = f.ds[q], hold2 = q < f.rests, b = hold2 ? anchor : f.tap.j;
        const v = i === 0 ? 0.77 : hold2 ? 0.66 : i === 4 ? 0.58 : 0.376;
        pads[i][k] = { j: b, x: f.dots[q], v, row: +(v > 0.5), head: null, control: hold2 ? "anchor" : "join", unit: b.n.id + 1 };
      }
      if (f.tap?.on) {
        const job = f.tap.j;
        mark(job, h, job.n.id + 1, "join", f.ds.slice(f.rests), f.ds[f.rests]);
        job.row = 0;
      }
      info.forms.anchor = (info.forms.anchor ?? 0) + +!tr.forms[k - 1]?.edgeBrace;
      return true;
    }
    if (f.anchor) {
      const anchor = f.anchor.j, unit3 = anchor.n.id + 1;
      pads[0][k] = { j: anchor, x: f.dots[0], row: 1, v: 0.757, head: null, control: "anchor", unit: unit3 };
      for (const c of cells) if (c.kind === "slide" && c.on) {
        mark(c.j, h, unit3, "anchor", [0], 0);
        c.j.row = 1;
      }
      if (f.tap) {
        const a = f.tap.j, key = a.n.id + 1;
        for (let q = 1; q < f.ds.length; q++) {
          const i = f.ds[q];
          pads[i][k] = { j: a, x: f.dots[q], row: 0, v: 0.409, head: null, control: "join", unit: key };
        }
        if (f.tap.on) {
          mark(a, h, key, "join", f.ds.slice(1), f.ds[1]);
          a.row = 0;
        }
      }
      return true;
    }
    if (f.rock != null) {
      tr.rock ??= new Float32Array(tr.n);
      tr.rock[k] = f.rock;
      const rails = cells.filter((c) => c.kind === "slide");
      const anchor = rails[0].j, unit3 = anchor.n.id + 1;
      const depth = [0.766, 0.467, 0.416, 0.495, 0.682];
      for (let a = 0; a < f.ds.length; a++) {
        const i = f.ds[a], x2 = f.dots[a];
        if (f.folio) {
          const b2 = i === 0 ? f.folio.j : f.edge.j, v2 = depth[i] + f.rock;
          pads[i][k] = { j: b2, x: x2, row: +(v2 > 0.5), v: v2, head: null, control: mode, unit: f.edge.j.n.id + 1 };
          if (i === 0 && f.arrival && f.edge.on) {
            mark(f.edge.j, h, f.edge.j.n.id + 1, "palm", f.ds, 4);
            f.edge.j.row = 1;
          }
          if (i === 0 && f.folio.on && tr.slots[k].some((c) => c === f.folio && c.on)) {
            mark(b2, h, b2.n.id + 1, "palm", f.ds, 0);
            b2.row = 1;
          }
          continue;
        }
        if (f.bridge) {
          const b2 = i === 0 ? f.bridge.j : anchor, v2 = depth[i] + f.rock;
          pads[i][k] = { j: b2, x: x2, row: +(v2 > 0.5), v: v2, head: null, control: mode, unit: unit3 };
          if (i === 0 && f.strip.on) {
            mark(anchor, h, unit3, mode, f.ds, 3);
            anchor.row = 0;
            if (f.extra?.on) {
              mark(f.extra.j, h, unit3, "palm", f.ds, 3);
              f.extra.j.row = 0;
            }
          }
          continue;
        }
        if (f.seam && i < 2) {
          const c = f.seam[i], key = f.seam[0].j.n.id + 1, v2 = i ? 0.453 : 0.726;
          pads[i][k] = { j: c.j, x: x2, row: 1 - i, v: v2, head: null, control: "palm", unit: key };
          if (c.on) {
            mark(c.j, h, key, "palm", [0, 1], i);
            c.j.row = 1 - i;
          }
          continue;
        }
        const beat3 = i === 0 && f.beat;
        const b = beat3?.j ?? anchor;
        const v = (beat3 ? 0.742 : depth[i]) + f.rock;
        pads[i][k] = { j: b, x: x2, row: +(v > 0.5), v, head: null, control: beat3 ? null : mode, unit: beat3 ? b.n.id + 1 : unit3 };
        if (beat3?.on) {
          const id = h + "1";
          b.digit = 0;
          b.row = 1;
          Object.assign(b.entry, { primaryFinger: id, fingers: [id], strikes: [id], badgeText: id, shortBadge: id });
        }
      }
      info.forms[mode] = (info.forms[mode] ?? 0) + +(tr.forms[k - 1]?.mode !== mode);
      return true;
    }
    if (f.fanDrift != null) {
      tr.rock ??= new Float32Array(tr.n);
      tr.rock[k] = f.fanDrift;
    }
    const next = f.ds.length;
    for (let a = 0; a < next; a++) {
      const i = f.ds[a], x2 = f.dots[a];
      let best = cells[0], loss = 1e8;
      for (const c of cells) {
        const l = Math.max(0, c.l - x2, x2 - c.r) + 5e-3 * Math.abs(c.x - x2);
        if (l < loss) {
          loss = l;
          best = c;
        }
      }
      if (f.blade) best = a < 3 ? f.blade : f.rail;
      const v = f.fanDrift != null ? [0.71, 0.46, 0.427, 0.51, 0.64][i] + f.fanDrift : f.deck ?? (best.j.flow === "circle" ? 0.333 : i === 0 ? 0.76 : i === 4 ? 0.625 : mode === "rub" ? 0.406 : i === 2 ? 0.378 : 0.41);
      pads[i][k] = { j: best.j, x: x2, row: +(v > 0.5), v, head: null, control: mode, unit: f.unit };
    }
    for (const c of cells) {
      if (!c.on || c.support) continue;
      const a = c.j;
      let d = 0;
      for (let z = 1; z < next; z++) if (Math.abs(f.dots[z] - c.x) < Math.abs(f.dots[d] - c.x)) d = z;
      if (a.stroke) d = 0;
      if (j.arch) a.arch = true;
      mark(a, h, f.unit, mode, f.ds, f.ds[d]);
      a.row = +(f.deck > 0.5);
      info.forms[mode] = (info.forms[mode] ?? 0) + 1;
    }
    return true;
  }
  function crossingLift(tracks, limit, info) {
    const { L, R } = tracks;
    info.crossPass = 0;
    const clearance = { L: new Float32Array(L.n), R: new Float32Array(R.n) };
    for (let k = 0; k < L.n; k++) {
      if (R.x[k] - L.x[k] >= 2.5 || L.ribbon?.[k] || R.ribbon?.[k]) continue;
      if (L.ground[k] && R.ground[k]) continue;
      const arm2 = L.ground[k] ? R : R.ground[k] ? L : L.z[k] > R.z[k] ? L : R;
      const height = 0.74 * clamp13((2.5 - R.x[k] + L.x[k]) / 1.18, 0, 1);
      for (let b = k; b >= Math.max(0, k - Math.min(limit, 6)); b--) {
        if (arm2.ground[b] || arm2.ribbon?.[b]) break;
        clearance[arm2.h][b] = Math.max(clearance[arm2.h][b], height * (1 - (k - b) / 7));
      }
      for (let b = k + 1; b <= Math.min(arm2.n - 1, k + 6); b++) {
        if (arm2.ground[b] || arm2.ribbon?.[b]) break;
        clearance[arm2.h][b] = Math.max(clearance[arm2.h][b], height * (1 - (b - k) / 7));
      }
      if (Math.max(arm2.z[k], height) > 0.45) info.crossPass++;
    }
    for (const arm2 of [L, R]) {
      const overlay = clearance[arm2.h], length = Math.min(3, limit);
      for (let k = 0; k < arm2.n; k++) {
        if (!overlay[k] || arm2.ground[k] || arm2.ribbon?.[k]) continue;
        let span = length || 1;
        for (let j = 1; j <= length; j++) if (arm2.ground[k - j] || arm2.ground[k + j] || arm2.ribbon?.[k - j] || arm2.ribbon?.[k + j]) {
          span = j;
          break;
        }
        const u = span / 3, cap = 0.74 * u * u * (3 - 2 * u);
        arm2.z[k] = Math.max(arm2.z[k], Math.min(overlay[k], cap));
      }
    }
  }

  // runtime/v2/palm-transfer.mjs
  var clamp14 = (x2, l, r) => Math.max(l, Math.min(x2, r));
  function corridor2(tr) {
    const { s, n, x: x2, pads } = tr;
    const lo2 = new Float64Array(n), hi2 = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      if (tr.center[k]) {
        lo2[k] = hi2[k] = x2[k];
        continue;
      }
      let lower = Math.max(0.66, x2[k] - 1.45), upper = Math.min(15.34, x2[k] + 1.45);
      for (let i = 0; i < 5; i++) {
        const pad = pads[i][k];
        if (!pad) continue;
        const c = pad.x - s * U_ROOT[i];
        lower = Math.max(lower, c - ABD_CAP[i] + 0.012, x2[k] - 0.68);
        upper = Math.min(upper, c + ABD_CAP[i] - 0.012, x2[k] + 0.68);
      }
      lo2[k] = Math.min(lower, x2[k]);
      hi2[k] = Math.max(upper, x2[k]);
    }
    return { x: x2, lo: lo2, hi: hi2, base: x2.slice() };
  }
  function palmTransfer(tracks, radius, info) {
    if (!radius) return;
    const a = corridor2(tracks.L), b = corridor2(tracks.R);
    const move = (q, k) => clamp14(0.45 * (q.x[k - 1] + q.x[k + 1]) + 0.1 * q.base[k], q.lo[k], q.hi[k]);
    let count = 0, peak = 0;
    for (let j = 0; j < radius; j++) for (let k = 1; k < a.x.length - 1; k++) {
      let x2 = move(a, k), y = move(b, k);
      const sep = b.base[k] - a.base[k];
      const gap2 = Math.min(2.96, sep) - (y - x2);
      if (sep < 0) continue;
      if (gap2 > 0) {
        const dl = clamp14(gap2 * 0.5, Math.max(0, gap2 - (b.hi[k] - y)), x2 - a.lo[k]);
        x2 -= dl;
        y += gap2 - dl;
        if (y < x2) continue;
      }
      if (j === radius - 1) {
        const shift = Math.max(Math.abs(x2 - a.base[k]), Math.abs(y - b.base[k]));
        if (shift > 0.025) count++;
        peak = Math.max(peak, shift);
      }
      a.x[k] = x2;
      b.x[k] = y;
    }
    info.palmTransfers = count;
    info.palmDelta = +peak.toFixed(4);
  }

  // runtime/v2/separate.mjs
  var overlaps = (a, col) => a != null && a.x >= col - 0.145 && a.x < col + 1.145;
  var clamp15 = (x2, l, r) => Math.max(l, Math.min(r, x2));
  var rail2 = (q) => q?.j.n.kind === "hold" || q?.j.n.kind === "slide";
  function openSwipeSpace(tracks, jobs, info) {
    const sides3 = [tracks.L, tracks.R];
    for (const j of jobs) {
      if (j.control || j.n.kind !== "flick" || j.coast || j.sweep) continue;
      const tr = tracks[j.h], k = j.k, i = j.digit;
      if (!(i > 0 && i < 4)) continue;
      const p = tr.pads[i][k];
      if (p?.j !== j) continue;
      const weight = [0, 0], n = j.n;
      for (const other6 of sides3) for (const arr of other6.pads) {
        const q = arr[k];
        if (!q || q.j === j || q.x < n.l - 0.9 || q.x > n.r + 1.9) continue;
        const sep = Math.abs(p.x - q.x);
        if (sep > 4.5) continue;
        weight[q.row] += (q.j.n.kind === "flick" ? 1.55 : 1) * (1.12 - sep * 0.125);
      }
      const row = 1 - p.row;
      if (weight[p.row] - weight[row] < 0.46) continue;
      j.row = row;
      for (let t = k; t <= j.stop; t++) {
        const a = tr.pads[i][t];
        if (a?.j !== j) break;
        a.row = row;
        a.v = row ? 0.656 : STRIKE_ROW[i];
      }
      info.openSwipes = (info.openSwipes ?? 0) + 1;
    }
  }
  function separateHeads(tracks, jobs, info) {
    info.separated = 0;
    let prior = -1;
    for (const j of jobs) {
      const k = j.k;
      if (k === prior || k < 1) continue;
      prior = k;
      for (const side7 of [tracks.L, tracks.R]) {
        const other6 = side7 === tracks.L ? tracks.R : tracks.L;
        for (let i = 0; i < 5; i++) {
          const p = side7.pads[i][k], a = p?.j;
          if (!p || a.k !== k || !p.head) continue;
          const col = Math.floor(p.x);
          if (!other6.pads.some((f) => rail2(f[k - 1]) && overlaps(f[k - 1], col) && f[k - 1].row === p.row)) continue;
          const root3 = side7.x[k] + side7.s * U_ROOT[i];
          const l = Math.max(p.head.l, root3 - ABD_CAP[i]), r = Math.min(p.head.r, root3 + ABD_CAP[i]);
          if (l > r) continue;
          let best = Infinity, x2 = p.x, row = p.row;
          for (let b = Math.floor(l); b <= Math.floor(r); b++) {
            const u = clamp15(b + 0.5, l, r);
            if (u < b + 0.12 || u > b + 0.88) continue;
            for (let d = i === 0 || i === 4 ? 1 : 0; d < 2; d++) {
              let cost = Math.abs(p.x - u) + 0.26 * (p.row !== d);
              for (const t of [side7, other6]) for (const f of t.pads) {
                const prev = f[k - 1], now = f[k];
                if (overlaps(prev, b)) cost += prev.row === d ? 7 : 0.19;
                if (now !== p && overlaps(now, b)) cost += now.row === d ? 4 : 0.11;
              }
              if (cost < best) {
                best = cost;
                x2 = u;
                row = d;
              }
            }
          }
          if (best >= 4) continue;
          if (a.h === side7.h) a.row = row;
          let z = k;
          do {
            const q = side7.pads[i][z];
            q.row = row;
            q.v = row ? i === 0 ? 0.77 : 0.656 : STRIKE_ROW[i];
            if (z === k) q.x = x2;
            else if (!p.head.bar) {
              const rootZ = side7.x[z] + side7.s * U_ROOT[i];
              q.x = clamp15(x2, rootZ - ABD_CAP[i], rootZ + ABD_CAP[i]);
            }
            z++;
          } while (side7.pads[i][z]?.j === a);
          info.separated++;
        }
      }
    }
  }

  // runtime/v2/fan-guard.mjs
  var value = (x2, a, b) => Math.max(a, Math.min(b, x2));
  var valid = (c) => c.kind === "slide" && c.open && !c.open.dx && c.open.age > 175 && !c.on && c.j.read >= 160 && !c.guardWindow && !c.hazard && !c.support && !c.j.duet && !c.j.stroke && !c.j.fixed && !c.j.fork;
  function shared(a) {
    if (a.length < 4 || a.length > 10 || !a.every(valid)) return false;
    const time2 = a.map((q) => q.j.t), origin2 = a.map((q) => q.j.x);
    if (Math.max(...time2) - Math.min(...time2) > 99.9 || Math.max(...origin2) - Math.min(...origin2) < 7.4) return false;
    const l = Math.max(...a.map((c) => c.l)), r = Math.min(...a.map((c) => c.r));
    if (r - l < 0.55 || Math.abs((l + r) * 0.5 - 8) < 4.7) return false;
    return { x: (l + r) * 0.5, l, r, age: Math.min(...a.map((c) => c.open.age)) };
  }
  function riseFromHold(arrow, tracks, k, parent) {
    if (!parent || parent.fixed && parent.fixed !== (parent.x < 8 ? "L" : "R") || parent.duet || parent.n.kind !== "hold" || Math.abs(parent.x - 8) < 1.97 || Math.abs(parent.n.endMs - arrow.t) > 0.1 || arrow.t - parent.t < 140 || arrow.n.airDir !== "up") return;
    const list = tracks.L.slots[k].concat(tracks.R.slots[k]);
    if (!shared(list.filter((c) => c.j !== parent))) return;
    return parent.x < 8 ? "L" : "R";
  }
  function fanGuard(raw, L, R, k, state, info) {
    if (raw.length < 4) return false;
    const holds = raw.filter((c) => c.kind === "hold");
    if (holds.length > 1 || holds.some((c) => c.hazard || c.j.duet || c.j.fixed || Math.abs(c.x - 8) < 1.97)) return false;
    const slides = holds.length ? raw.filter((c) => c.kind !== "hold") : raw;
    const gate = shared(slides);
    if (!gate) return false;
    const s = gate.x > 8 ? 1 : -1, now = k / 0.12, cell = holds[0];
    const marker = Math.round((now - gate.age) * 10);
    const hand = cell ? cell.x < 8 ? "L" : "R" : state?.hand;
    if (!hand || !cell && (!state || now - state.seen > 530 || marker !== state.marker || state.origin !== slides[0].j.t)) return false;
    const base = hand === "L" ? L : R, rail3 = hand === "L" ? R : L;
    if (rail3.reserved[k] || rail3.holdArm[k] || rail3.soft[k] || cell && (base.reserved[k] || base.holdArm[k])) return false;
    const towards = Math.max(0, gate.age - 130);
    const entry2 = gate.x - s * value(gate.x * s - 8 * s - 4.8, 0, 0.64);
    const drift = value(towards * 215e-5, 0, 9.1);
    const width6 = value(1.06 + towards * 14e-4, 1.06, 2.04);
    const center2 = value(entry2 - s * drift, 2.45, 13.55);
    const targets = slides.map((a, i) => {
      const x2 = value(center2 + width6 * (2 * i / (slides.length - 1) - 1), 0.33, 15.67);
      return { ...a, x: x2, l: x2 - 0.26, r: x2 + 0.26, open: null, flow: true, uncertain: true };
    });
    if (cell && (targets.some((c) => c.x > cell.l - 0.42 && c.x < cell.r + 0.42) || (hand === "L" ? center2 - cell.x : cell.x - center2) < 2.96)) return false;
    if (s < 0) targets.reverse();
    const list = [];
    for (const t of targets) {
      const p = list.at(-1);
      if (p && Math.abs(p.x - t.x) < 0.92) {
        (p.merged ??= []).push(t.j);
      } else list.push(t);
    }
    if (list.length > 5 || list.length < 2) return false;
    list.sort((a, b) => a.x - b.x);
    base.slots[k] = cell ? [cell] : [];
    rail3.slots[k] = list;
    if (cell) {
      state.hand = hand;
      state.seen = now;
      state.origin = slides[0].j.t;
      state.marker = marker;
    }
    info.fanGuards = (info.fanGuards ?? 0) + 1;
    return true;
  }

  // runtime/v2/steady-halves.mjs
  var mid8 = (n) => (n.l + n.r + 1) * 0.5;
  var touch2 = (c, x2) => x2 >= c.l + 0.015 && x2 <= c.r - 0.015;
  function three(cells, L, R, k, info) {
    if (cells.length !== 3 || cells.some((c) => c.kind !== "slide" || c.r - c.l < 2.4 || c.open?.dx)) return false;
    const [left2, core, right2] = [...cells].sort((a, b) => a.l + a.r - b.l - b.r);
    if (left2.on || right2.on || core.j.t - Math.max(left2.j.t, right2.j.t) < 90 || left2.l > 1.18 || right2.r < 14.82 || left2.r > 6.45 || right2.l < 9.55 || !touch2(core, 7.42) || !touch2(core, 8.58) || core.r - core.l > 6.52) return false;
    const span = [0.57, 1.96, 2.72, 3.65, 4.78], poses = [];
    for (const [tr, edge] of [[L, left2], [R, right2]]) {
      const dots = span.map((x2) => 8 + tr.s * x2);
      if (!touch2(edge, dots[4])) return false;
      const ds = [0, 1, 2, 3, 4], rock = info.palmRock ? 0.084 * Math.sin((k - core.j.k) * 0.052) : 0;
      const sheet = { mode: info.palmRock ? "sustainRub" : "spread", ds, dots, rock, rigid: true, folio: core, edge };
      poses.push({ tr, edge, sheet });
    }
    const owner = core.j.owner ?? core.j.h;
    for (const { tr, edge, sheet } of poses) {
      const c = tr.h === owner ? core : { ...core, on: false, support: true };
      c.sheet = edge.sheet = sheet;
      tr.slots[k] = tr === L ? [edge, c] : [c, edge];
    }
    info.folioFrames = (info.folioFrames ?? 0) + 1;
    return true;
  }
  function pulse(j, s, k) {
    const nodes = j.n.nodes, now = k / 0.12;
    if (!nodes?.length || j.read < 100) return false;
    let i = j.pulseStart ?? 0;
    while (i < nodes.length && nodes[i].ms < now - 188) i++;
    j.pulseStart = i;
    let broad = 0, edge = 0, lastWide = false, at2 = -Infinity;
    let restore = false;
    for (; i < nodes.length; i++) {
      const q = nodes[i];
      if (q.ms > Math.min(now + 147, now + j.read)) break;
      if (q.l === 0 && q.r === 15) {
        if (!lastWide && q.ms - at2 > 30) {
          at2 = q.ms;
          broad++;
        }
        lastWide = true;
      } else if (q.l === 0 && q.r === 11 || q.l === 4 && q.r === 15) {
        restore = true;
        lastWide = false;
      } else if ((s < 0 ? q.l === 0 : q.r === 15) && q.r - q.l <= 7) {
        if (q.r - q.l <= 4) edge++;
        lastWide = false;
      } else if (s * (mid8(q) - 8) < -1.2) return false;
    }
    return broad >= 2 && (edge >= 1 || restore);
  }
  function pair(cells, L, R, k, info) {
    if (cells.length > 4) return false;
    const slides = cells.filter((c) => c.kind === "slide");
    if (slides.length !== 2 || slides.some((c) => c.on || Math.abs(c.j.t - slides[0].j.t) > 1 || c.j.thumbRole)) return false;
    const [a, b] = slides.sort((u, v) => mid8(u.j.n) - mid8(v.j.n));
    if (mid8(a.j.n) > 6.6 || mid8(b.j.n) < 9.4 || Math.abs(mid8(a.j.n) + mid8(b.j.n) - 16) > 1 || !pulse(a.j, -1, k) || !pulse(b.j, 1, k)) return false;
    const taps2 = cells.filter((c) => c.kind !== "slide");
    if (taps2.some((c) => c.kind !== "tap" || c.j.sweep || c.j.coast || c.j.n.r - c.j.n.l !== 3 || ![0, 4, 8, 12].includes(c.j.n.l))) return false;
    const poses = [];
    for (const [tr, c] of [[L, a], [R, b]]) {
      const s = tr.s, local = taps2.filter((v) => s * (mid8(v.j.n) - 8) > 0);
      if (local.length > 1) return false;
      const beat3 = local[0], outer = beat3 && Math.abs(mid8(beat3.j.n) - 8) > 4;
      const twin = info.outerRest;
      const ds = twin ? [0, 4] : [0], dots = twin ? [1.57, 5.56] : [1.57];
      if (beat3) {
        const edge = outer ? twin ? [4.32, 4.82] : [4.42, 5.16] : [2.44, 3.03];
        dots.push(...edge);
        ds.push(...outer ? twin ? [2, 3] : [3, 4] : [1, 2]);
        if (!edge.every((v) => touch2(beat3, 8 + s * v))) return false;
      }
      const pos = dots.map((v) => 8 + s * v);
      const sheet = { mode: "anchor", rigid: true, ds, dots: pos, edgeBrace: c, tap: beat3, rests: twin ? 2 : 1 };
      poses.push({ tr, c, beat: beat3, sheet });
    }
    for (const { tr, c, beat: beat3, sheet } of poses) {
      c.sheet = sheet;
      if (beat3) beat3.sheet = sheet;
      tr.slots[k] = beat3 ? [c, beat3] : [c];
      c.x = sheet.dots[0];
      c.l = Math.min(...sheet.dots) - 0.04;
      c.r = Math.max(...sheet.dots) + 0.04;
    }
    info.sidePulse = (info.sidePulse ?? 0) + 1;
    return true;
  }
  function opening(cells, L, R, k, info) {
    const bar2 = cells.find((c) => c.kind === "slide" && c.j.twinHold);
    if (!bar2) return false;
    const held = cells.find((c) => c.kind === "hold" && c.j.n.r - c.j.n.l >= 3 && (c.j.n.l === 0 || c.j.n.r === 15) && Math.abs(c.j.t - bar2.j.twinHold.n.endMs) < 2);
    if (!held || bar2.on || !bar2.open || Math.abs(bar2.open.dx) > 0.08 || bar2.open.age < 405) return false;
    const previous = bar2.j.twinHold;
    if (Math.abs(held.j.t - previous.n.endMs) > 2 || held.j.t - bar2.j.t < 620 || Math.abs(mid8(held.j.n) + mid8(bar2.j.n) - 16) > 0.6 || Math.abs(mid8(held.j.n) - mid8(bar2.j.n)) < 10 || held.j.n.r - held.j.n.l > 4) return false;
    const s = mid8(held.j.n) < 8 ? -1 : 1, low = s < 0 ? L : R, other6 = s < 0 ? R : L;
    const spare = cells.filter((c) => c !== bar2 && c !== held);
    if (spare.length > 1 || spare.some((c) => !["hold", "tap"].includes(c.kind) || s * (mid8(c.j.n) - 8) > -1.6)) return false;
    const ds = [0, 1, 2, 3, 4], dots = [1.35, 2.69, 3.53, 4.41, 5.51].map((d) => 8 + s * d);
    if (!touch2(held, dots[4])) return false;
    const sheet = {
      mode: "sustainRub",
      ds,
      dots,
      rock: 0.064 * Math.sin((k - held.j.k) * 0.045),
      rigid: true,
      folio: bar2,
      edge: held,
      arrival: true
    };
    held.sheet = sheet;
    const cue = { ...bar2, on: false, support: true, x: dots[0], l: dots[0] - 0.11, r: dots[0] + 0.11, sheet };
    low.slots[k] = low === L ? [held, cue] : [cue, held];
    other6.slots[k] = [bar2, ...spare].sort((a, b) => a.x - b.x);
    info.openCaught = (info.openCaught ?? 0) + 1;
    return true;
  }
  function steadyHalves(cells, L, R, k, info) {
    if (cells.length < 2 || cells.length > 4 || L.reserved[k] || R.reserved[k] || L.holdArm[k] || R.holdArm[k] || L.soft[k] || R.soft[k] || cells.some((c) => c.flick || c.support || c.hazard || c.j.fixed || c.j.rail || c.j.stroke)) return false;
    return info.openCatch && opening(cells, L, R, k, info) || info.threeSheets && three(cells, L, R, k, info) || info.pulsePair && pair(cells, L, R, k, info);
  }

  // runtime/v2/air-stack.mjs
  var frame8 = (t) => Math.floor(t * 0.12 + 1e-6);
  var mid9 = (n) => (n.l + n.r + 1) * 0.5;
  var clamp16 = (x2, l, r) => Math.max(l, Math.min(x2, r));
  function stackCue(g, tracks, k, lock, info) {
    if (!lock || !lock.slides || lock.end <= g.t || g.entries.length < 2 || !g.entries.every((a) => a.sustain && a.n.kind === "airslide" && !a.spring && !a.fixed)) return;
    const left2 = g.entries.some((a) => a.x < 4), right2 = g.entries.some((a) => a.x > 12);
    if (!left2 || !right2) return;
    const now = tracks.L.slots[k].concat(tracks.R.slots[k]);
    if (now.length < 2 || now.length > 3 || now.some((c) => c.j.fixed || c.j.rail || c.j.stroke || c.support || c.hazard)) return;
    const wide = now.find((c) => c.kind === "hold" && !c.on && c.j.n.l <= 5 && c.j.n.r >= 10);
    const strip = now.find((c) => c.kind === "slide" && c.on && c.j.n.r - c.j.n.l >= 2);
    if (!wide || !strip || Math.abs(mid9(strip.j.n) - 8) < 4.6) return;
    const x2 = mid9(strip.j.n), s = x2 > 8 ? 1 : -1;
    if (now.some((c) => c !== wide && c !== strip && !(c.kind === "tap" && c.on && Math.abs(c.j.t - strip.j.t) < 0.1 && Math.abs(mid9(c.j.n) - x2) < 0.6))) return;
    const n = wide.j.n, b = strip.j.n;
    if ((s > 0 ? b.l - n.r - 1 : n.l - b.r - 1) > 0.55) return;
    const owner = s > 0 ? "L" : "R";
    const free3 = tracks[s > 0 ? "R" : "L"];
    if (owner !== lock.h) {
      const stop = Math.min(free3.n - 1, frame8(lock.end));
      free3.holdArm.fill(0, k, stop + 1);
      free3.reserved.fill(0, k, stop + 1);
      for (const a of lock.pieces) if (a.h === free3.h && (a.flightStop ?? frame8(a.n.endMs)) >= k) a.flightStop = k - 1;
      g.entries[0].flightStop = Math.max(frame8(g.entries[0].n.endMs), stop);
      lock.h = owner;
      info.stackRelays = (info.stackRelays ?? 0) + 1;
    }
    strip.j.stackSide = s;
    return owner;
  }
  function stackPalm(cells, L, R, k, info) {
    if (cells.length < 2 || cells.length > 3) return false;
    const strip = cells.find((c) => c.j.stackSide);
    if (!strip) return false;
    const s = strip.j.stackSide, low = s > 0 ? R : L, up4 = s > 0 ? L : R;
    if (low.holdArm[k] || !up4.holdArm[k] || cells.some((c) => c.hazard || c.support || c.j.fixed)) return false;
    const wide = cells.find((c) => c.kind === "hold" && !c.on);
    if (!wide) return false;
    const extra = cells.find((c) => c !== wide && c !== strip);
    if (extra && (extra.kind !== "tap" || Math.abs(extra.j.t - strip.j.t) > 0.1)) return false;
    const seam = s > 0 ? wide.j.n.r + 1 : wide.j.n.l;
    const centre5 = clamp16(seam + s * 0.31, strip.l - 1.28, strip.r + 1.28);
    const dots = [-1.87, -0.91, -0.17, 0.55, 1.34].map((d) => centre5 + s * d);
    if (!cells.every((c) => dots.some((p) => p >= c.l + 0.03 && p <= c.r - 0.03))) return false;
    if (dots[0] < wide.l || dots[0] > wide.r) return false;
    const sheet = { mode: "sustainRub", rigid: true, ds: [0, 1, 2, 3, 4], dots, rock: 0.083 * Math.sin((k - strip.j.k) * 0.047), bridge: wide, strip, extra };
    for (const c of cells) c.sheet = sheet;
    low.slots[k] = cells.sort((a, b) => a.x - b.x);
    up4.slots[k] = [];
    info.stackFrames = (info.stackFrames ?? 0) + 1;
    return true;
  }

  // runtime/v2/layered-grip.mjs
  var clamp17 = (v, l, r) => Math.max(l, Math.min(r, v));
  function focus(c, x2, w3) {
    const y = clamp17(x2, c.l, c.r);
    c.x = y;
    c.l = Math.max(c.l, y - w3);
    c.r = Math.min(c.r, y + w3);
  }
  function spreadSisters(cells, info) {
    if (cells.length !== 2) return;
    let [a, b] = cells;
    if (a.kind !== "slide" || b.kind !== "slide" || a.on || b.on || a.open || b.open || a.wave || b.wave || a.flow || b.flow || a.seat || b.seat) return;
    if (a.j.t !== b.j.t || a.j.n.l !== b.j.n.l || a.j.n.r !== b.j.n.r) return;
    if (a.x > b.x) [a, b] = [b, a];
    const gap2 = b.x - a.x;
    if (gap2 < 1.48 || b.l - a.r > 2.82 || Math.min(a.r - a.l, b.r - b.l) < 2.2) return;
    const mid12 = (a.x + b.x) * 0.5, d = Math.min(1.79, gap2 * 0.5);
    const l = clamp17(mid12 - d, a.l + 0.38, a.r - 0.38), r = clamp17(mid12 + d, b.l + 0.38, b.r - 0.38);
    if (r - l > 4.22 || r - l < 1.25) return;
    focus(a, l, 0.28);
    focus(b, r, 0.28);
    info.spreadFrames = (info.spreadFrames ?? 0) + 1;
  }
  function layeredGrip(cells, k, info) {
    if (cells.length < 3) return;
    for (const key of cells) {
      if (key.kind !== "tap" || key.j.coast || key.j.sweep || key.j.rail || key.j.brick || key.j.run) continue;
      if (!key.on && !key.j.openEdge) continue;
      if (key.on) {
        const { l, r } = key.j.n;
        const held = cells.filter((v) => v !== key && v.kind === "hold" && !v.on && v.l < r + 1 && v.r > l);
        if (held.length < 2) continue;
        const start = Math.min(...held.map((v) => v.j.n.l)), end = Math.max(...held.map((v) => v.j.n.r + 1));
        const freeL = start - l, freeR = r + 1 - end;
        if (Math.max(freeL, freeR) < 1.7 || r - l + 1 < 3) continue;
        const x2 = freeL > freeR ? start - Math.min(freeL * 0.5, 1.18) : end + Math.min(freeR * 0.5, 1.18);
        key.j.openEdge = { x: x2 };
        info.edgeTap = (info.edgeTap ?? 0) + 1;
      }
      if (key.j.openEdge) focus(key, key.j.openEdge.x, 0.41);
    }
    for (const c of cells) {
      if (!c.flick || c.j.coast || c.j.n.r - c.j.n.l < 3) continue;
      const centre5 = (c.j.n.l + c.j.n.r + 1) * 0.5;
      const left2 = cells.find((v) => v.kind === "slide" && !v.on && Math.abs(v.r - centre5) < 0.52 && v.l < centre5 - 2.4);
      const right2 = cells.find((v) => v.kind === "slide" && !v.on && Math.abs(v.l - centre5) < 0.52 && v.r > centre5 + 2.4);
      if (!left2 || !right2) continue;
      for (const v of cells) {
        if (v === left2 || v.kind === "hold" && !v.on && v.l < centre5 - 2.32 && v.r > centre5 - 2.1 && v.r < centre5 + 0.3) focus(v, centre5 - 2.19, 0.14);
        if (v === right2 || v.kind === "hold" && !v.on && v.r > centre5 + 2.32 && v.l < centre5 + 2.1 && v.l > centre5 - 0.3) focus(v, centre5 + 2.19, 0.14);
      }
      if (c.on) info.seamFlick = (info.seamFlick ?? 0) + 1;
    }
  }

  // runtime/v2/open-ribbon.mjs
  var clamp18 = (x2, a, b) => Math.min(b, Math.max(a, x2));
  var origin = (a) => (a.l + a.r + 1) * 0.5;
  function rememberRails(jobs, info) {
    info.recallRails = 0;
    info.brace = 0;
    info.support = 0;
    const prior = /* @__PURE__ */ new Map(), pending2 = [];
    if (info.openCatch) {
      let at2, group = [];
      const mark2 = () => {
        if (group.length < 2) return;
        for (const j of group) if (j.n.kind === "slide" && j.n.r - j.n.l >= 3 && (j.n.l <= 0.5 || j.n.r >= 14.5)) {
          const p = group.find((b) => b.n.kind === "hold" && b.n.l === j.n.l && b.n.r === j.n.r);
          if (p) j.twinHold = p;
        }
      };
      for (const j of jobs) {
        if (j.t !== at2) {
          mark2();
          group = [];
          at2 = j.t;
        }
        group.push(j);
      }
      mark2();
    }
    for (const j of jobs) {
      if (!Number.isFinite(j.read) || j.n.kind !== "slide") continue;
      const n = j.n;
      for (let i = 0; i < pending2.length; ) {
        const q = pending2[i];
        if (q.endMs > j.t + 1e-5) {
          i++;
          continue;
        }
        pending2.splice(i, 1);
        const key = q.l + ":" + q.r;
        prior.set(key, q);
      }
      const ref = prior.get(n.l + ":" + n.r);
      if (ref && j.t - ref.endMs < 4600 && ref.nodes?.length === 2) {
        const a = ref.nodes[0], b = ref.nodes[1], dur = b.ms - a.ms;
        if (dur > j.read && dur < 3e3 && Math.abs(origin(b) - origin(a)) > 2.7) {
          j.example = { dx: origin(b) - origin(a), dt: dur };
        }
      }
      pending2.push(n);
    }
  }
  function exitPace(nodes, i) {
    if (i < 4) return 0;
    let d = 0, duration = 0, last = 0, cycles = 0, travel2 = 0;
    for (let p = i; p > 0 && nodes[i].ms - nodes[p - 1].ms < 815; p--) {
      const dt3 = nodes[p].ms - nodes[p - 1].ms;
      if (dt3 <= 0 || dt3 > 184) break;
      const dx = origin(nodes[p]) - origin(nodes[p - 1]);
      duration += dt3;
      if (Math.abs(dx) < 0.28) continue;
      if (Math.abs(dx) > 2.25) break;
      travel2 += Math.abs(dx);
      if (!last) d = Math.sign(dx);
      else if (last * dx < 0) cycles++;
      last = dx;
    }
    if (cycles < 3 || travel2 < 3 || duration < 200) return 0;
    return d * clamp18(0.24 * travel2 / duration, 12e-4, 285e-5);
  }
  function openRibbon(j, ms2, cut, info) {
    if (!Number.isFinite(cut) || j.n.endMs <= cut) return;
    const a = j.n.nodes;
    if (!a?.length) return;
    let i = j.prevNode ?? 0;
    while (i + 1 < a.length && a[i + 1].ms <= ms2) i++;
    j.prevNode = i;
    if (i + 1 < a.length && a[i + 1].ms <= cut) return;
    const age = ms2 - a[i].ms;
    if (age < 30) return;
    const r = j.example;
    if (!i && r && age < r.dt) {
      if (!j.recalled) {
        info.recallRails++;
        j.recalled = true;
      }
      return { age, dx: r.dx * age / r.dt };
    }
    if (j.lastExit !== i) {
      j.pace = exitPace(a, i);
      j.lastExit = i;
    }
    return { age, dx: 0, pace: j.pace };
  }
  function openGrip(L, R, k, info) {
    const a = L.slots[k], b = R.slots[k];
    if (!a.length && !b.length) return;
    for (const [used, idle] of [[L, R], [R, L]]) {
      const pile = used.slots[k];
      if (pile.length !== 2 || idle.slots[k].length || idle.soft[k] || idle.reserved[k] || idle.holdArm[k]) continue;
      if (pile.some((v) => !v.open || v.on || v.open.dx || v.open.age < 154 || v.open.incoming || v.merged?.length || v.j.read < 125 || v.r - v.l > 3.9 || v.kind !== "slide")) continue;
      const s = idle.s, inner = pile[s > 0 ? 1 : 0], edge = pile[s > 0 ? 0 : 1];
      const separation = s * (inner.x - edge.x);
      if (separation < 2.25 || separation > 5.5 || s * (8 - inner.x) < 0.82 || s * (8 - inner.x) > 4.4 || s * (8 - edge.x) < 4.62) continue;
      if (Math.abs(inner.open.age - edge.open.age) > 80) continue;
      const progress = clamp18((inner.open.age - 154) / 290, 0, 1);
      const add4 = (dx) => {
        const x2 = inner.x + dx * s;
        idle.slots[k].push({
          j: inner.j,
          x: x2,
          l: x2 - 0.27,
          r: x2 + 0.27,
          bar: true,
          on: false,
          kind: "slide",
          role: "SUPPORT",
          support: true,
          flow: true
        });
      };
      add4(2.34);
      add4(3.58 + progress * 0.38);
      if (progress > 0.45) add4(5.15 + progress * 0.62);
      idle.slots[k].sort((l, r) => l.x - r.x);
      info.edgeRelay = (info.edgeRelay ?? 0) + 1;
      info.support += idle.slots[k].length;
      return;
    }
    if (a.length + b.length === 1) {
      const c = a[0] ?? b[0], copies = (c.merged?.length ?? 0) + 1;
      const g = c.open;
      const broad = copies === 1 && c.r - c.l >= 7.3 && g?.age >= 175;
      if ((broad || copies > 1) && g && c.bar && !c.on && !g.incoming && !g.dx && g.age >= 92 && !L.reserved[k] && !R.reserved[k] && !L.soft[k] && !R.soft[k] && !L.holdArm[k] && !R.holdArm[k] && c.j.read >= 125 && (broad || c.merged.every((j) => j.n.kind === "slide" && j.n.l === c.j.n.l && j.n.r === c.j.n.r && Math.abs(j.t - c.j.t) < 0.1))) {
        const centre5 = (c.l + c.r) * 0.5, width6 = c.r - c.l;
        if (Math.abs(centre5 - 8) < 1.1 && (copies >= 3 || width6 > 5.5)) {
          const left2 = a.length > 0, open2 = clamp18((g.age - 85) / (copies >= 3 ? 630 : 910), 0, 1);
          const core = broad && g.age > 2650 && width6 > 13;
          const span = core ? 2.62 - 1.98 * clamp18((g.age - 2650) / 1600, 0, 1) : clamp18((width6 - 1) * 0.27, 0.54, broad ? 2.62 : 1.44);
          const base = clamp18(centre5 + (left2 ? -1 : 1) * span, c.l + 0.04, c.r - 0.04);
          c.x = base;
          c.l = Math.max(c.l, base - 0.22);
          c.r = Math.min(c.r, base + 0.22);
          c.flow = true;
          for (const tr of [L, R]) {
            const add4 = (x2) => tr.slots[k].push({
              j: c.j,
              x: x2,
              l: x2 - 0.23,
              r: x2 + 0.23,
              bar: true,
              on: false,
              kind: "slide",
              role: "SUPPORT",
              support: true,
              flow: true
            });
            const s = tr.s;
            if (!tr.slots[k].length) add4(centre5 + s * span);
            const pad = centre5 + s * (span + 1.46 + open2 * 0.22);
            if (open2 > 0.05) add4(pad);
            if (open2 > 0.35) add4(centre5 + s * (span + 2.64 + open2 * 1.16));
            tr.slots[k].sort((u, v) => u.x - v.x);
          }
          info.dualFan = (info.dualFan ?? 0) + 1;
          info.support += a.length + b.length - 1;
          return;
        }
      }
    }
    for (const tr of [L, R]) {
      const q = tr.slots[k];
      if (q.length !== 2 || q.some((c) => c.on || !c.bar || c.support || !c.open || c.open.incoming)) continue;
      const [l, r] = q;
      if (l.x >= r.x || Math.max(l.open.age, r.open.age) < 100) continue;
      if ((l.merged?.length ?? 0) + (r.merged?.length ?? 0) < 2) continue;
      if (l.open.pace * r.open.pace > 0 && l.merged?.length && r.merged?.length && !l.mixed && !r.mixed && Math.abs(l.open.age - r.open.age) < 60) {
        const pace = (l.open.pace + r.open.pace) * 0.5;
        const dx = clamp18(pace * (Math.min(l.open.age, r.open.age) - 75), Math.max(-6, 0.32 - l.l), Math.min(6, 15.68 - r.r));
        for (const c of q) {
          c.x += dx;
          c.l += dx;
          c.r += dx;
          c.flow = true;
        }
        info.carried = (info.carried ?? 0) + 1;
      }
      const c0 = clamp18((l.l + l.r) * 0.5, l.r - 1.65, l.r);
      const c1 = clamp18((r.l + r.r) * 0.5, r.l, r.l + 1.65);
      if (c1 - c0 > 4.12 || c1 - c0 < 1.85) continue;
      l.x = clamp18(c0, l.l, l.r);
      r.x = clamp18(c1, r.l, r.r);
      for (const c of q) {
        c.l = Math.max(c.x - 0.44, c.l);
        c.r = Math.min(c.x + 0.44, c.r);
      }
      info.brace++;
    }
    for (const tr of [L, R]) {
      const list = tr.slots[k], other6 = tr === L ? R : L;
      if (list.length !== 1) continue;
      const c = list[0], g = c.open;
      if (!g || c.support || c.on || g.age < 80 || c.j.read < 95 || g.incoming || tr.reserved[k]) continue;
      const x2 = c.x, h = tr.s, s = x2 < 8 ? 1 : -1;
      const copies = (c.merged?.length ?? 0) + 1;
      if (Math.abs(x2 - 8) < 1.8 && copies < 3 && !(c.r - c.l < 2.6 && g.age > 235 && other6.slots[k].some((v) => v.bar && !v.support))) continue;
      if (c.r - c.l > 6) continue;
      const step2 = clamp18((g.age - 30) / 135, 0.4, 1);
      const add4 = (dst, v) => {
        if (v < 0.45 || v > 15.55 || dst.slots[k].some((y) => Math.abs(y.x - v) < 0.87)) return;
        dst.slots[k].push({
          j: c.j,
          x: v,
          l: v - 0.24,
          r: v + 0.24,
          bar: true,
          on: false,
          kind: "slide",
          role: "SUPPORT",
          support: true
        });
        info.support++;
      };
      if (g.dx) {
        add4(tr, x2 - 1.31);
        add4(tr, x2 + 1.31);
      } else if (copies < 3 && x2 >= 2.45 && x2 <= 13.55) {
        const r = 1.82 * step2;
        c.l = Math.max(c.l, x2 - 0.38);
        c.r = Math.min(c.r, x2 + 0.38);
        add4(tr, Math.max(0.43, x2 - r));
        add4(tr, Math.min(15.57, x2 + r));
      } else {
        const u = clamp18(x2 + s * 0.5, c.l, c.r);
        c.x = u;
        c.l = Math.max(c.l, u - 0.36);
        c.r = Math.min(c.r, u + 0.36);
        add4(tr, u + s * 1.56 * step2);
        add4(tr, u + s * 3.24 * step2);
        const grip = other6.slots[k];
        const spare = grip.length === 0 || copies >= 3 && grip.length === 1 && grip[0].bar && !grip[0].on && !grip[0].support && s * (grip[0].x - u) >= 5.2 && s * (grip[0].x - u) < 10.2;
        if (spare && !other6.soft[k] && !other6.reserved[k] && !other6.holdArm[k] && g.age > (copies >= 3 ? 115 : 360) && s === -h && s * (8 - u) > 4.6) {
          const base = grip.length ? grip[0].x : null;
          for (const dist of [5.02, 6.74, 8.35]) {
            const w3 = u + s * dist;
            if (base == null || Math.abs(w3 - base) < 4.18) add4(other6, w3);
          }
          grip.sort((m, n) => m.x - n.x);
        }
      }
      list.sort((m, n) => m.x - n.x);
      info.brace++;
    }
  }

  // runtime/v2/grip.mjs
  var clamp19 = (v, a, b) => Math.max(a, Math.min(b, v));
  var frame9 = (t) => Math.floor(t * 0.12 + 1e-6);
  var sides = ["L", "R"];
  var mid10 = (n) => (n.l + n.r + 1) * 0.5;
  var bearing = (c) => c.x + (c.on && c.j.exitX !== void 0 ? (c.j.exitX - c.x) * 0.055 : 0);
  function allocateFlights(rows, airs, tracks, jobs, info, preview) {
    const n = tracks.L.n;
    for (const h of sides) {
      const tr = tracks[h];
      tr.reserved = new Uint8Array(n);
      tr.holdArm = new Uint8Array(n);
      tr.ground = new Uint8Array(n);
      tr.soft = new Uint8Array(n);
      tr.gather = new Uint8Array(n);
      tr.returnLimit = new Float32Array(n).fill(18);
      tr.receive = new Uint8Array(n);
    }
    for (const j of jobs) {
      if (j.n.kind === "flick" && Math.abs(j.x - 8) >= 4.6 && !j.stroke) {
        const tr2 = j.x < 8 ? tracks.L : tracks.R;
        const m = Math.min(14, j.k, Math.floor((j.read - 9) * 0.12));
        for (let b = j.k - m; b < j.k; b++) tr2.receive[b] = 1;
      }
      if (j.n.kind === "flick" || j.n.kind === "hold") continue;
      const left2 = j.n.r < 4;
      if (!left2 && j.n.l < 12) continue;
      const tr = left2 ? tracks.L : tracks.R;
      const extent = left2 ? j.n.r + 1 : 16 - j.n.l;
      for (let i = 1; i <= Math.min(18, j.k, Math.floor((j.read - 9) * 0.12)); i++) {
        const b = j.k - i;
        tr.returnLimit[b] = Math.min(tr.returnLimit[b], extent + 1.75 + 0.39 * i);
      }
    }
    const aGroup = [];
    for (const a of airs) {
      const tail = aGroup.at(-1);
      if (!tail || a.t - tail.t > 1e-4) aGroup.push({ t: a.t, entries: [a] });
      else tail.entries.push(a);
    }
    const byId = new Map(jobs.map((j) => [j.n.id, j]));
    let lock = null;
    info.armRelays = 0;
    info.airShared = 0;
    info.palmRelays = 0;
    for (const g of aGroup) {
      const k = frame9(g.t);
      if (lock && lock.end < g.t - 0.01) lock = null;
      const ar = g.entries;
      const hasLong = ar.some((a) => a.sustain);
      let owner = lock?.h;
      const first = ar[0];
      const til = Math.min(200, first.read ?? Infinity);
      const left2 = Math.min(preview, 18);
      const near3 = [];
      let lo2 = 0, hi2 = rows.length;
      while (lo2 < hi2) {
        const m = lo2 + hi2 >> 1;
        if (rows[m].t <= g.t + 0.01) lo2 = m + 1;
        else hi2 = m;
      }
      for (let i = lo2; i < rows.length && rows[i].t <= g.t + til; i++) near3.push(...rows[i].g);
      let carry = null;
      if (!owner && !hasLong && !first.spring && ar.every((a) => a.n.airDir?.startsWith("up"))) {
        const later = Math.min(72, til);
        const leftOver = [...tracks.L.slots[k], ...tracks.R.slots[k]].filter((c) => c.bar && c.j.t < g.t && c.j.n.endMs > g.t + later);
        if (leftOver.length >= 2 && leftOver.length <= 5 && leftOver.every((c) => c.kind === "hold")) {
          const l = Math.min(...leftOver.map((c) => c.r)), r = Math.max(...leftOver.map((c) => c.l));
          if (r - l <= 4.13 && r - l > 0.15) carry = { l, r, centre: (l + r) * 0.5 };
        }
      }
      const pref = (h) => {
        const tr = tracks[h];
        let cost = 0;
        for (const a of ar) {
          const old = a.h;
          const parent = byId.get(a.n.parentId);
          if ((parent?.h ?? old) !== h) cost += 0.84;
          if (a.p) cost += 0.38 * (1 - a.p.handProbs[h === "L" ? 0 : 1]);
          if (!a.sustain && a.n.airDir?.startsWith("down")) {
            for (let d = 2; d <= left2; d++) if (tr.slots[k - d]?.length) cost += 0.38;
          }
        }
        for (const c of tr.slots[k] ?? []) {
          if (c.bar) cost += Math.min(6, Math.max(0, Math.min(til, c.j.n.endMs - g.t)) / 20);
          if (c.flick) cost += 0.8;
        }
        for (const q of near3) {
          const d = q.ms - g.t, dx = (mid10(q) - 8) * (h === "R" ? 1 : -1);
          const local = clamp19(0.6 + dx * 0.25, 0, 1);
          cost += (1.4 + Math.max(0, 1.6 - d * 9e-3)) * local;
        }
        if (carry) {
          const leftHandStays = h === "R";
          const x2 = clamp19(leftHandStays ? 5 : 11, carry.r - (leftHandStays ? 2.74 : 1.9), carry.l + (leftHandStays ? 1.9 : 2.74));
          const reach4 = leftHandStays ? x2 - 5 : 11 - x2;
          cost += 2.1 * Math.max(0, reach4) + 6 * Math.max(0, leftHandStays ? carry.centre - 8 : 8 - carry.centre);
        }
        return cost;
      };
      if (hasLong && (!lock || lock.end <= g.t + 0.01) && !first.spring) {
        const hold2 = ar.find((a) => a.sustain);
        const limit = Math.min(hold2.n.endMs, g.t + Math.min(405, hold2.read));
        let b = lo2;
        while (rows[b]?.t <= limit && !rows[b].g.length) b++;
        const p = rows[b], r = rows[b + 1];
        if (p?.t <= limit && p.g.length === 1 && p.g[0].kind === "hold" && Math.abs(mid10(p.g[0]) - 8) > 4 && hold2.n.kind === "airhold" && Math.abs(hold2.x - 8) > 4 && (hold2.x - 8) * (mid10(p.g[0]) - 8) < 0) {
          owner = hold2.x > 8 ? "R" : "L";
          if (lock) lock.h = owner;
        }
        const now = rows[lo2 - 1];
        if (info.airLadders && hold2.n.kind === "airslide" && Math.abs(hold2.x - 8) > 4 && now && Math.abs(now.t - g.t) < 0.1 && now.g.length === 1 && now.g[0].kind === "tap" && (hold2.x - 8) * (mid10(now.g[0]) - 8) < -12 && p?.t <= limit && r?.t <= limit && r.t - p.t <= 84 && [p, r].every((v) => v.g.length === 1 && v.g[0].kind === "flick")) {
          owner = hold2.x < 8 ? "L" : "R";
          if (lock) lock.h = owner;
        } else if (p?.t <= limit && r?.t <= limit && r.t - p.t <= 72 && p.g.length === 1 && r.g.length === 1 && [p.g[0], r.g[0]].every((j) => j.kind === "flick") && Math.abs(mid10(p.g[0]) - 8) >= 3.25 && Math.abs(mid10(p.g[0]) - mid10(r.g[0])) <= 3.6) {
          owner = mid10(p.g[0]) < 8 ? "R" : "L";
          if (lock) lock.h = owner;
        }
      }
      if (info.airStack) owner = stackCue(g, tracks, k, lock, info) ?? owner;
      if (info.followFlow && !hasLong && !lock && ar.length === 1 && !first.spring && !first.fixed && !near3.some((n2) => n2.ms - g.t < 166 && n2.kind === "hold")) {
        const own = riseFromHold(first, tracks, k, byId.get(first.n.parentId));
        if (own) {
          owner = own;
          first.heldRise = own;
          info.heldRises = (info.heldRises || 0) + 1;
        }
      }
      if (first.fixed) owner = first.fixed;
      else if (first.spring) owner = first.spring;
      if (!owner) owner = pref("L") <= pref("R") ? "L" : "R";
      if (carry) {
        const tr = tracks[owner];
        for (let b = k + 1; b <= k + 17 && b < n; b++) tr.gather[b] = 1;
        info.palmRelays++;
      }
      if (hasLong && !lock) lock = { h: owner, end: g.t, slides: true, pieces: [] };
      let firstAction = true;
      for (const a of ar) {
        if (a.sustain) lock.end = Math.max(lock.end, a.n.endMs);
        const doubleTap = ar.length > 1 && !carry && !lock && !hasLong && Math.max(...ar.map((q) => q.x)) - Math.min(...ar.map((q) => q.x)) >= 7;
        const h = a.fixed ? a.fixed : a.spring ? a.h : doubleTap && a.h !== owner && pref(a.h) < 3 ? a.h : owner;
        if (a.h !== h) info.armRelays++;
        a.h = a.entry.hand = h;
        a.entry.strikes = [];
        a.entry.fingers = [];
        a.entry.primaryFinger = null;
        a.entry.shortBadge = a.entry.badgeText = h + "↑";
        const tr = tracks[h], down4 = a.n.airDir?.startsWith("down");
        if (a.spring && h === a.spring) for (let b = k + 4; b <= k + 20 && b < n; b++) tr.reserved[b] = 2;
        if (a.sustain) {
          lock.slides &&= a.n.kind === "airslide" && !a.fixed && !a.spring;
          lock.pieces.push(a);
          const end = Math.min(n - 1, a.flightStop ?? frame9(a.n.endMs));
          for (let b = k; b <= end; b++) {
            tr.holdArm[b] = 1;
            if (b > k + 2) tr.reserved[b] = 2;
          }
        } else if (!down4) {
          for (let b = k + 2; b < k + 21 && b < n; b++) tr.soft[b] = 1;
        } else if (!a.spring && !Number.isFinite(a.read)) {
          for (let b = Math.max(0, k - Math.min(13, preview)); b < k - 1; b++) tr.soft[b] = 1;
        }
        if (!firstAction) info.airShared++;
        firstAction = false;
      }
    }
  }
  function widthCost(list, l, r, h, last, k, tr) {
    if (r === l) return 0;
    const left2 = h === "L", a = left2 ? 1.9 : 2.74, b = left2 ? 2.74 : 1.9;
    let lo2 = 0.48, hi2 = 15.52, target = 0, prior = 0, hard = 0, sustain2 = 0, riding = 0;
    for (let i = l; i < r; i++) {
      const c = list[i], j = c.j;
      lo2 = Math.max(lo2, c.l - b);
      hi2 = Math.min(hi2, c.r + a);
      target += c.x;
      if (c.ride && j.owner) {
        if (j.owner === h) riding++;
        else prior += c.ride === 2 ? 7.9 : 2.4;
      }
      if (j.owner && j.owner !== h && c.bar && !c.on && k - j.lastRelay <= 16 && !c.home && !c.flow && !c.seat) {
        prior += 2.55 * (17 - (k - j.lastRelay)) / 16;
      }
      if (j.rail && j.rail.owner && j.rail.owner !== h) prior += 1.5;
      if (h !== j.h) prior += c.on ? 2.25 : c.bar ? 0.48 : 0.94;
      if (j.owner && h !== j.owner) prior += c.on ? 0.3 : c.bar ? j.n.kind === "slide" ? 2.1 : 3.2 : 7.5;
      if (c.on && (j.brick || j.catch || j.run) && j.h !== h) prior += 21;
      if (c.on && j.sweep?.owner && j.sweep.owner !== h) prior += j.sweep.wide ? c.ride ? 17 : 0.8 : 17;
      if (j.exitX != null && c.on && j.fork) prior += j.exitX < mid10(j.n) !== left2 ? 8 : 0;
      if (h !== j.h && j.p && c.on) prior += 1.35 * (1 - j.p.handProbs[left2 ? 0 : 1]);
      if (c.on || c.flick) hard++;
      if (c.bar) sustain2++;
    }
    const cnt = r - l, centre5 = target / cnt;
    const reach4 = Math.max(0, lo2 - hi2), space = Math.max(0, cnt - 5);
    const aim = clamp19(last.x, Math.min(lo2, hi2), Math.max(lo2, hi2));
    const gap2 = Math.min(k - last.k, 100);
    const dx = Math.abs(aim - last.x);
    const away = Math.max(0, left2 ? centre5 - 8 : 8 - centre5);
    const travel2 = riding === cnt;
    let cost = prior + 0.21 + away * (travel2 ? 0.046 : sustain2 ? 0.96 : 0.48) + 180 * reach4 * reach4 + space * space * 190;
    cost += Math.max(0, dx - 0.34 * gap2) ** 2 * 10.2 + Math.abs(centre5 - last.x) * Math.max(0, 1 - gap2 / 53) * 0.12;
    cost += Math.max(0, away - (travel2 ? 6.1 : 2.8)) ** 2 * (travel2 ? 0.15 : 1.45);
    if (!hard && sustain2 === 1 && tr.receive[k] && away > 1.5) cost += 24;
    if (sustain2 && tr.returnLimit[k] < 12) {
      const edge = left2 ? lo2 : 16 - hi2;
      const late = Math.max(0, edge - Math.max(7.75, tr.returnLimit[k]));
      cost += Math.min(42, late * late * 5.6);
    }
    if (tr.gather[k] && sustain2 && !hard) cost += 38;
    if (tr.reserved[k]) cost += 85 + 10 * hard;
    else if (tr.soft[k]) {
      cost += 0.44 + (hard > 0 ? 2.38 : 0) + (sustain2 ? 10.8 : 0);
    }
    return cost;
  }
  function combine(a, b, keep) {
    const sustain2 = keep && !a.on && !b.on && a.bar && b.bar && !a.open && !b.open && !a.wave && !b.wave;
    const follows = sustain2 && ((a.j.lead ?? 0) > (b.j.lead ?? 0) || (a.j.lead ?? 0) === (b.j.lead ?? 0) && a.j.t < b.j.t);
    const v = a.on && !b.on || a.flick && !b.flick || follows ? a : b, o = v === a ? b : a;
    const l = Math.max(o.l, v.l), r = Math.min(o.r, v.r);
    v.x = clamp19(v.x, l, r);
    v.l = l;
    v.r = r;
    v.merged ??= [];
    v.merged.push(o.j, ...o.merged ?? []);
    v.on ||= o.on;
    v.bar ||= o.bar;
    v.mixed = !!(o.mixed || v.mixed || !v.open || !o.open || v.open.pace * o.open.pace <= 0);
    if (!v.open && o.open) v.open = o.open;
    if (!v.wave && o.wave) v.wave = o.wave;
    if (o.relax) v.relax = true;
    return v;
  }
  function reduce(cells, keep) {
    if (cells.length < 2) return cells;
    cells.sort((a, b) => a.r - b.r || a.l - b.l);
    const list = [];
    for (const c of cells) {
      let idx = -1;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (c.j.fixed || p.j.fixed) continue;
        if (p.r < c.l) continue;
        if (c.r < p.l) continue;
        if (p.flick || c.flick) {
          if (p.flick !== c.flick || Math.abs(c.x - p.x) > 0.05) continue;
        }
        if (c.on !== p.on && (c.on || p.on)) continue;
        if (c.j.fork && p.j.fork && Math.abs(c.j.exitX - p.j.exitX) > 3.8 && Math.abs(c.x - p.x) < 0.1) continue;
        if (!c.on && !(p.bar && c.bar) && c.j !== p.j) continue;
        if (c.on && c.j.t !== p.j.t) continue;
        idx = i;
        break;
      }
      if (idx === -1) list.push(c);
      else list[idx] = combine(c, list[idx], keep);
    }
    return list.sort((a, b) => bearing(a) - bearing(b) || +b.on - +a.on || a.j.n.id - b.j.n.id);
  }
  function badge(j, h) {
    if (h === j.h) return;
    j.h = j.entry.hand = h;
    const id = h + "3";
    j.entry.fingers = j.entry.strikes = [id];
    j.entry.primaryFinger = id;
    j.entry.shortBadge = j.entry.badgeText = id;
  }
  function shareGrips(tracks, info) {
    const { L, R } = tracks;
    const guarding = {};
    const last = { L: { k: -1e4, x: 4.6 }, R: { k: -1e4, x: 11.4 } };
    info.flowFrames = 0;
    info.flowRelays = 0;
    info.shared = 0;
    info.relay = 0;
    info.rebalance = 0;
    info.openAir = 0;
    for (let k = 0; k < L.n; k++) {
      if (!L.slots[k].length && !R.slots[k].length) continue;
      L.center[k] = R.center[k] = 0;
      const a = L.slots[k].concat(R.slots[k]);
      const directed = info.followFlow && (fanGuard(a, L, R, k, guarding, info) || coupledGrip(a, L, R, k, info));
      if (!directed && (L.holdArm[k] || R.holdArm[k])) spreadSisters(a, info);
      if (!directed) layeredGrip(a, k, info);
      const laid = directed || (info.threeSheets || info.pulsePair || info.openCatch) && steadyHalves(a, L, R, k, info) || info.airStack && stackPalm(a, L, R, k, info) || info.rimPulse && supportPulse(a, L, R, k, info) || info.restFanOn && restingFan(a, L, R, k, info) || info.palmPairsOn && groupedPalms(a, L, R, k, info) || pairedPaths(a, L, R, k, info) || laidHands(a, L, R, k, info);
      const cells = laid ? a : reduce(a, info.keepOverlap);
      info.shared += a.length - cells.length;
      if (!laid && info.followFlow) for (const c of cells) {
        const j = c.j;
        if (j.sweep?.wide && !j.fixed && !j.rail) {
          c.ride = 2;
          continue;
        }
        if (!c.bar || c.on || j.n.kind !== "slide" || c.support || j.fork || c.merged || c.mixed || c.open || c.wave) continue;
        const centre5 = (c.l + c.r) * 0.5;
        const travel2 = Math.abs(centre5 - mid10(j.n));
        const dx = centre5 - (j.lastMid ?? mid10(j.n));
        j.lastMid = centre5;
        if (Math.abs(dx) > 5e-3 && Math.abs(dx) < 1.2) j.rolling = k;
        if (!j.owner || !(travel2 > 0.54 || k - j.rolling <= 12)) continue;
        if (c.flow || c.seat) continue;
        if (c.clearBeat && cells.length === 1 && Math.abs(dx) < 0.53 && k - j.rolling <= 10) c.gliding = dx;
        if (c.home & (j.owner === "L" ? 1 : 2)) continue;
        if (cells.length === 1) {
          c.ride = 2;
          info.flowFrames++;
          if (!c.close && Math.abs(dx) < 0.53 && k - j.rolling <= 10) c.gliding = dx;
        } else if (!c.home && !cells.some((b) => b !== c && (b.on || b.flick || b.j.fixed))) c.ride = 1;
      }
      let split = 0, low = Infinity;
      if (!laid) for (let i = 0; i <= cells.length; i++) {
        let cost = widthCost(cells, 0, i, "L", last.L, k, L) + widthCost(cells, i, cells.length, "R", last.R, k, R);
        let l = 0.68, r = 15.32;
        for (let c = 0; c < i; c++) l = Math.max(l, cells[c].l - 2.74);
        for (let c = i; c < cells.length; c++) r = Math.min(r, cells[c].r + 2.74);
        const overlap = Math.max(0, 2.96 + l - r);
        const pushL = Math.max(0, last.L.x - (r - 2.96) - 0.34 * (k - last.L.k));
        const pushR = Math.max(0, l + 2.96 - last.R.x - 0.34 * (k - last.R.k));
        cost += 160 * overlap * overlap + 5 * (pushL * pushL + pushR * pushR);
        if (cost < low) {
          split = i;
          low = cost;
        }
      }
      if (laid) {
      } else if (cells.some((c) => c.j.fixed)) {
        L.slots[k] = [];
        R.slots[k] = [];
        for (const [i, c] of cells.entries()) tracks[c.j.fixed ?? (i < split ? "L" : "R")].slots[k].push(c);
      } else {
        L.slots[k] = cells.slice(0, split);
        R.slots[k] = cells.slice(split);
      }
      if (!laid && cells.some((c) => c.open)) openGrip(L, R, k, info);
      for (const h of sides) {
        const tr = tracks[h], list = tr.slots[k];
        if (!list.length) continue;
        tr.ground[k] = 1;
        tr.center[k] = +list.some((c) => c.j.catch && (c.on || k - c.j.k <= 2) && c.j.h === h);
        if (tr.reserved[k]) info.openAir++;
        const xl = Math.max(...list.map((c) => c.l)) - (h === "L" ? 2.74 : 1.9);
        const xh = Math.min(...list.map((c) => c.r)) + (h === "L" ? 1.9 : 2.74);
        const z = last[h], anchor = (list[0].x + list.at(-1).x) * 0.5;
        z.x = xl > xh ? (xl + xh) / 2 : clamp19(z.x * 0.86 + anchor * 0.14, xl, xh);
        z.k = k;
        for (const c of list) {
          if (c.support) continue;
          if (info.keepOverlap && c.bar) c.j.lead = k;
          const assign = (j) => {
            if (j.owner && j.owner !== h) {
              if (info.keepOverlap) j.lastRelay = k;
              info.relay++;
              if (c.ride === 2) info.flowRelays++;
            }
            if (j.k === k) {
              if (j.h !== h) info.rebalance++;
              badge(j, h);
              if (j.sweep) j.sweep.owner = h;
              if (j.rail) j.rail.owner = h;
            }
            j.owner = h;
          };
          assign(c.j);
          if (c.merged) for (const j of c.merged) assign(j);
        }
      }
      const d = 2.96 - last.R.x + last.L.x;
      if (d > 0 && !directed) {
        const w3 = !L.ground[k] ? 1 : !R.ground[k] ? 0 : 0.5;
        last.L.x = clamp19(last.L.x - d * w3, 0.68, 15.32 - 2.96);
        last.R.x = last.L.x + 2.96;
        last.L.k = last.R.k = k;
      }
    }
  }
  function settleFlights(airs, tracks, preview, info) {
    info.freeReleases = 0;
    for (const a of airs) {
      if (a.fixed || a.spring || a.sustain) continue;
      if (a.heldRise && a.h === a.heldRise) {
        const rail3 = tracks[a.h === "L" ? "R" : "L"], pos = frame9(a.t);
        if (rail3.slots[pos]?.some((c) => c.uncertain) && !tracks[a.h].ground[pos + 6]) continue;
      }
      const k = frame9(a.t), down4 = a.n.airDir?.startsWith("down");
      const count = down4 ? 18 : Math.min(17, preview);
      if (count < 6) continue;
      const busy = (h) => {
        const t = tracks[h];
        let load2 = 0;
        for (let i = 3; i <= count; i++) {
          const j = k + (down4 ? -i : i);
          if (t.holdArm[j]) load2 += 1.7;
          if (t.ground[j]) load2 += i >= 6 && i <= 13 ? 1.4 : 0.55;
        }
        return load2;
      };
      const alt = a.h === "L" ? "R" : "L";
      if (busy(a.h) <= busy(alt) + 1.7) continue;
      a.entry.hand = a.h = alt;
      a.entry.shortBadge = a.entry.badgeText = alt + (down4 ? "↓" : "↑");
      info.freeReleases++;
    }
  }

  // runtime/v2/air-guidance.mjs
  var clamp20 = (x2, a, b) => Math.max(a, Math.min(b, x2));
  var smooth4 = (v) => {
    let t = clamp20(v, 0, 1);
    return t * t * (3 - 2 * t);
  };
  var frame10 = (t) => Math.floor(t * 0.12 + 1e-6);
  var sides2 = ["L", "R"];
  function guideFlights(tracks, airs, spanAt2, info, preview) {
    info.diagonal = 0;
    info.airFollow = 0;
    info.guidedOver = 0;
    for (const h of sides2) {
      const tr = tracks[h], other6 = tracks[h === "L" ? "R" : "L"], s = tr.s, N = tr.n;
      const goal = new Float32Array(N), guide = new Uint8Array(N);
      const cues = /* @__PURE__ */ new Map();
      for (const e of airs) {
        if (e.h !== h || e.spring) continue;
        const a = e.n, k = frame10(e.t);
        if (e.sustain && a.kind === "airslide" && a.nodes?.length > 1) {
          const end = Math.min(N - 1, e.flightStop ?? Infinity, frame10(a.endMs));
          for (let i = k + 1; i < end; i++) {
            const ms2 = i * 1e3 / 120;
            const [l, r] = spanAt2(a, ms2, ms2 + e.read);
            const source = (a.l + a.r + 1) / 2, centre5 = (l + r) / 2;
            const age = i - k, remaining = Math.min(Math.floor(e.read * 0.12), end - i);
            const d2 = centre5 - source;
            const limit = Math.min(5.6, 0.3 * age, 0.3 * remaining);
            if (Math.abs(d2) < 0.8 || limit <= 0) continue;
            const dx = clamp20(centre5 - tr.x[i], -limit, limit) * smooth4((Math.abs(d2) - 0.8) / 1.55);
            if (!guide[i] || Math.abs(dx) > Math.abs(goal[i])) goal[i] = dx;
            guide[i] = 2;
          }
          info.airFollow++;
        }
        if (a.kind !== "air" || !a.airDir) continue;
        const dir3 = a.airDir.endsWith("left") ? -1 : a.airDir.endsWith("right") ? 1 : 0;
        if (!dir3) continue;
        const down4 = a.airDir.startsWith("down");
        const key = k * 2 + Number(down4);
        const same4 = cues.get(key);
        if (!same4) cues.set(key, { dir: dir3, k, down: down4, t: e.t });
        else if (dir3 !== same4.dir) same4.dir = 0;
      }
      for (const { dir: dir3, k, down: down4 } of cues.values()) {
        if (!dir3) continue;
        const sign5 = dir3 * (down4 ? -1 : 1);
        const span = down4 ? Math.min(preview, 18) : 25;
        if (span < 9) continue;
        const anchored = other6.slots[k]?.some((c) => c.bar && c.l < 10 && c.r > 6);
        const wide = anchored && sign5 === -s && !down4;
        const dist = wide ? 4.55 : 1.06;
        let room = 0;
        for (let j = 4; j <= Math.min(21, preview); j++) {
          const f = k + (down4 ? -j : j);
          if (f < 0 || f >= N || tr.ground[f]) break;
          room++;
        }
        const available = wide ? 0 : smooth4((room - 9) / 9);
        for (let a = 1; a < span; a++) {
          const i = k + (down4 ? -a : a);
          if (i < 0 || i >= N || guide[i] > 1) continue;
          const drift = down4 || wide ? 0 : sign5 * (tr.x[i] - tr.x[k]);
          const extra = down4 ? 0.26 : clamp20(0.29 - 0.88 * Math.min(0, drift), 0.12, 1.73);
          const dx = sign5 * (dist + available * extra) * Math.sin(Math.PI * a / span) ** 2;
          if (Math.abs(dx) > Math.abs(goal[i])) {
            goal[i] = dx;
            guide[i] = wide ? 2 : 1;
          }
        }
        info.diagonal++;
      }
      tr.guide = guide;
      let d = 0;
      const away = new Uint16Array(N);
      for (let k = N - 1; k >= 0; k--) away[k] = tr.ground[k] ? 0 : Math.min(preview, (away[k + 1] ?? 0) + 1);
      for (let i = 0; i < N; i++) {
        if (tr.ground[i]) {
          d = 0;
          continue;
        }
        const high = tr.z[i] - other6.z[i], x2 = tr.x[i], y = other6.x[i];
        const grip = other6.ground[i] || other6.holdArm[i] === 0 && other6.z[i] < 0.42;
        const cross = (guide[i] === 2 || Math.abs(d) > 1.5) && grip && high > 1.3;
        const travel2 = Math.min(5.5, 0.26 * away[i]);
        let target = goal[i] * smooth4((tr.z[i] - 0.27) / 1.38);
        if (!cross && s * (x2 + target - y) < 1.55) target = s * Math.min(0, 1.55 - s * (x2 - y));
        const speed2 = 0.275;
        const a = i ? tr.x[i - 1] : x2;
        const drift = clamp20((target - d) * 0.26, -speed2, speed2);
        const xf = clamp20(x2 + d + drift, a - speed2, a + speed2);
        d = clamp20(Math.abs(d) + Math.abs(target) > 0.02 ? xf - x2 : 0, -travel2, travel2);
        if (high < 1.2 && s * (x2 + d - y) < 0.72) d = s * Math.min(0, 0.72 - s * (x2 - y));
        tr.x[i] = clamp20(x2 + d, 0.54, 15.46);
        if (s * (tr.x[i] - y) < 0) info.guidedOver++;
      }
    }
  }

  // runtime/v2/palm-flick.mjs
  var mid11 = (n) => (n.l + n.r + 1) * 0.5;
  var size = (n) => n.r + 1 - n.l;
  var clamp21 = (x2, a, b) => Math.min(b, Math.max(a, x2));
  var compact2 = (j, q) => !q.fixed && j.h === q.h && q.n.kind === "tap" && !q.sweep && !q.rail && !q.run && Math.abs(mid11(j.n) - mid11(q.n)) <= 5.05 && size(q.n) >= 2 && size(j.n) >= 2 && (j.n.l === q.n.r + 1 || j.n.r + 1 === q.n.l);
  function linkFlicks(jobs, info) {
    info.palmSwipes = 0;
    info.swipeChords = 0;
    let prev, arcs = { L: null, R: null };
    for (let i = 0; i < jobs.length; ) {
      let b = i + 1;
      while (b < jobs.length && jobs[b].t === jobs[i].t) b++;
      if (!jobs.slice(i, b).some((j) => j.n.kind === "flick")) {
        i = b;
        continue;
      }
      const a = jobs.slice(i, b);
      for (const j of a) {
        if (j.stroke || j.n.kind !== "flick") continue;
        const n = j.n, x2 = mid11(n), width6 = size(n);
        const recent = prev && j.t > prev.t && j.t - prev.t <= 62 && Math.abs(x2 - mid11(prev.n)) < 5;
        const heading = recent ? Math.sign(x2 - mid11(prev.n)) : 0;
        const tap6 = a.find((q) => !q.coast && compact2(j, q));
        const chord = a.some((q) => q !== j && q.n.kind === "flick" && Math.abs(mid11(q.n) - x2) < 8);
        const edge = n.l === 0 || n.r === 15;
        const sign5 = x2 < 8 ? -1 : 1;
        const dir3 = heading || (tap6 || edge || chord || width6 >= 7 ? sign5 : 0);
        if (dir3) j.slash = dir3;
        if (chord) {
          j.chord = true;
          info.swipeChords++;
        }
        if (tap6 && !heading && !j.sweep && width6 <= 6 && Math.sign(x2 - mid11(tap6.n)) === sign5) {
          const outer = clamp21(x2 - sign5 * Math.min(1.25, 0.39 * (width6 - 1)), n.l + 0.29, n.r + 0.71);
          const y = clamp21(outer - sign5 * 2.57, tap6.n.l + 0.42, tap6.n.r + 0.58);
          const reach4 = Math.min(2.86, sign5 < 0 ? outer - 0.29 : 15.71 - outer);
          if (reach4 >= 1.57 && Math.abs(outer - y) <= 3.38) {
            j.coast = { from: outer, dx: sign5 * reach4, leader: true };
            tap6.coast = { from: y, dx: sign5 * reach4, leader: false };
            info.palmSwipes++;
          }
        }
        if (j.freeSwipe && !j.coast && !j.precision && !j.sweep && n.l >= 0 && n.r < 16 && j.read >= 70) {
          const next = jobs[b], dt3 = next ? next.t - j.t : Infinity;
          if (dt3 >= 49 && width6 >= 3) {
            const h = x2 === 8 ? j.h : x2 < 8 ? "L" : "R", s = h === "L" ? -1 : 1;
            const p = arcs[h], reach4 = p && j.t - p.t <= 186;
            const len = width6 >= 4 ? 2.24 : 1.9, half3 = len / 2;
            const centre5 = width6 > 5 ? clamp21(8 + s * 3.15, n.l + half3 + 0.42, n.r + 1 - half3 - 0.42) : x2;
            let d = dir3 || s;
            const delta = reach4 ? centre5 - p.x : 0;
            if (reach4) d = Math.abs(delta) > 0.35 ? Math.sign(delta) : -p.d;
            const span = Math.min(7, Math.max(5, Math.floor(0.12 * Math.min(70, dt3)) - 1));
            j.blade = { from: centre5 - d * half3, to: centre5 + d * half3, span };
            arcs[h] = { t: j.t, x: j.blade.to, d };
            info.freeSwipes = (info.freeSwipes ?? 0) + 1;
          }
        }
        prev = j;
      }
      i = b;
    }
  }
  function strokeAt(j, t, dir3, x2) {
    const n = j.n, width6 = size(n);
    if (j.blade) {
      const b = j.blade, u2 = clamp21(t / b.span, 0, 1);
      return b.from + (b.to - b.from) * u2 * (0.78 + 0.22 * u2 * (3 - 2 * u2));
    }
    if (j.coast) {
      const u2 = clamp21(t / 5, 0, 1);
      return j.coast.from + j.coast.dx * (u2 * u2 * (3 - 2 * u2));
    }
    const u = clamp21(t / 5, 0, 1);
    const range2 = width6 >= 7 ? 2.84 : width6 >= 4 ? 2.51 : width6 >= 3 ? 2.19 : 1.62;
    const a = clamp21(x2 - dir3 * Math.min(1.23, (width6 - 1) * 0.46), n.l + 0.26, n.r + 0.74);
    return clamp21(a + dir3 * range2 * u * u * (3 - 2 * u), 0.24, 15.76);
  }

  // runtime/v2/ribbon.mjs
  var x = (n) => (n.l + n.r + 1) * 0.5;
  var mix4 = (a, b, u) => a + (b - a) * u;
  var bound = (z, l, r) => Math.min(r, Math.max(l, z));
  function ribbonBand(nodes, ms2, cut) {
    if (!nodes || nodes.length < 4) return;
    let lo2 = 0, hi2 = nodes.length;
    while (lo2 < hi2) {
      const m = lo2 + hi2 >>> 1;
      if (nodes[m].ms < ms2 - 144) lo2 = m + 1;
      else hi2 = m;
    }
    let last, dir3 = 0, steps = 0, delta = 0, prev = null, cur = null, chosen = null;
    for (let i = lo2; i < nodes.length; i++) {
      const a = nodes[i];
      if (a.ms > cut || a.ms > ms2 + 144) break;
      if (!last) {
        last = a;
        continue;
      }
      const dt3 = a.ms - last.ms, dx = x(a) - x(last), sgn = Math.sign(dx);
      const ok = dt3 > 0 && dt3 <= 47 && Math.abs(dx) >= 1.65 && a.joinType === "curve";
      if (!ok || dir3 === sgn || steps && Math.abs(dx) < 0.45 * Math.abs(delta)) {
        dir3 = steps = delta = 0;
        prev = cur = null;
      }
      if (ok) {
        dir3 = sgn;
        delta = dx;
        steps++;
        prev = cur;
        cur = { x: (x(last) + x(a)) * 0.5, t: (last.ms + a.ms) * 0.5, span: Math.abs(dx), start: last.ms, end: a.ms };
        if (steps >= 3) {
          if (ms2 >= prev.start - 1.5 * dt3 && ms2 <= cur.end) {
            const u = bound((ms2 - prev.t) / (cur.t - prev.t), 0, 1);
            const d = Math.abs(prev.t + (cur.t - prev.t) * u - ms2);
            if (!chosen || d < chosen.d) chosen = { x: mix4(prev.x, cur.x, u), w: mix4(prev.span, cur.span, u), d };
          }
        }
      }
      last = a;
    }
    return chosen;
  }

  // runtime/v2/rail-sweep.mjs
  var axis = (n) => (n.l + n.r + 1) * 0.5;
  var head2 = (n) => n.kind === "tap" || n.kind === "flick";
  var near2 = (p, q) => Math.max(q.l - p.r - 1, p.l - q.r - 1) <= 1;
  function railSweepPlan(jobs, enabled, spanAt2, info) {
    const groups2 = [];
    let rails = [];
    for (const j of jobs) {
      const n = j.n;
      if (n.r < 0 || n.l >= 16 || Math.min(n.r + 1, 16) <= Math.max(0, n.l)) continue;
      rails = rails.filter((q) => q.n.endMs > j.t);
      if (!groups2.length || j.t - groups2.at(-1).t > 2) groups2.push({ t: j.t, heads: [] });
      if (!head2(n)) {
        if (n.endMs > j.t) rails.push(j);
        continue;
      }
      const hold2 = rails.filter((q) => q.t < j.t);
      if (hold2.length) groups2.at(-1).heads.push({ j, n, hold: hold2 });
    }
    const eligible = /* @__PURE__ */ new Set(), applied = /* @__PURE__ */ new Set();
    const intersects = (rail3, n, cut) => {
      const [l, r] = spanAt2(rail3.n, n.ms, cut);
      return Math.min(n.r + 1, r) - Math.max(n.l, l) > 0.3;
    };
    for (let i = 2; i < groups2.length; i++) {
      const a = groups2[i - 2], b = groups2[i - 1], c = groups2[i];
      if (Math.min(b.t - a.t, c.t - b.t) < 8 || Math.max(b.t - a.t, c.t - b.t) > 100) continue;
      for (const p of a.heads) for (const q of b.heads) {
        if (!near2(p.n, q.n)) continue;
        const dir3 = Math.sign(axis(q.n) - axis(p.n));
        if (!dir3) continue;
        for (const r of c.heads) {
          if (!near2(q.n, r.n) || dir3 * (axis(r.n) - axis(q.n)) <= 0 || r.j.t > p.j.cut) continue;
          const rail3 = p.hold.find((h) => q.hold.includes(h) && r.hold.includes(h) && [p.n, q.n, r.n].every((n) => intersects(h, n, p.j.cut)));
          if (!rail3) continue;
          const abc = [p.j, q.j, r.j];
          for (const j of abc) eligible.add(j);
          if (!enabled) continue;
          if (q.j.rail || p.j.rail) {
            const last = q.j.rail;
            if (!last || p.j.rail !== last || last.dir !== dir3 || last.anchor !== rail3 || last.tail !== q.j || r.j.rail || r.j.t > last.cut) continue;
            q.j.follow = r.j;
            last.tail = r.j;
            r.j.rail = last;
            applied.add(r.j);
          } else if (!r.j.rail) {
            const stroke2 = { dir: dir3, anchor: rail3, first: p.n.id, tail: r.j, cut: p.j.cut };
            p.j.follow = q.j;
            q.j.follow = r.j;
            for (const j of abc) {
              applied.add(j);
              j.rail = stroke2;
            }
          }
        }
      }
    }
    const times = (a) => Array.from(a, (j) => j.t).sort((a2, b) => a2 - b);
    info.railTimes = times(eligible);
    info.railHeads = eligible.size;
    info.railApplied = times(applied);
    info.railSweeps = applied.size;
    for (const j of applied) {
      if (j.n.kind !== "tap") continue;
      j.role = j.entry.role = "TAP_SLIDE";
      j.entry.gestureId = "rail-" + j.rail.anchor.n.id + "-" + j.rail.first;
    }
  }

  // runtime/v2/contacts.mjs
  var HZ2 = 120;
  var dt2 = 1e3 / HZ2;
  var msec = (k) => k * 1e3 / HZ2;
  var frame11 = (t) => Math.floor(t * HZ2 / 1e3 + 1e-6);
  var clamp22 = (v, a, b) => v < a ? a : v > b ? b : v;
  var mix5 = (a, b, u) => a + (b - a) * u;
  var smooth5 = (t) => {
    const u = clamp22(t, 0, 1);
    return u * u * (3 - 2 * u);
  };
  var sign4 = (h) => h === "L" ? -1 : 1;
  var SIDES = ["L", "R"];
  var joint = (x2, y, z, p) => ({ x: x2, deckV: y / 3, z, p });
  var digit = (rank, h) => h === "L" ? 4 - rank : rank;
  var life2 = (n) => n.kind === "slide" || n.kind === "hold";
  function track(n, h) {
    const array = () => new Float64Array(n);
    return {
      h,
      n,
      s: sign4(h),
      x: array(),
      z: array(),
      weight: array(),
      lo: array(),
      hi: array(),
      target: array(),
      dir: new Array(n),
      slots: Array.from({ length: n }, () => []),
      pads: Array.from({ length: 5 }, () => new Array(n)),
      center: new Uint8Array(n)
    };
  }
  function jobWindow(j) {
    const { n, t, sweep } = j;
    j.k = Math.max(0, frame11(t) - (j.runIn || 0));
    if (j.gateEnd && life2(n)) j.stop = Math.max(j.k + 1, Math.floor((n.endMs - 12) / dt2));
    else if (j.runOut) j.stop = j.k + j.runOut;
    else if (j.releaseAt) j.stop = Math.max(j.k, frame11(j.releaseAt) - 1);
    else if (j.stroke) j.stop = j.follow ? Math.max(j.k, frame11(j.follow.t) - 1) : j.k + (j.stroke.broadFlick ? Math.min(8, Math.ceil(j.interval * 0.12)) : j.stroke.leg ? 3 : j.stroke.mode === "rub" || j.stroke.stripe ? 4 : 2);
    else if (life2(n)) j.stop = Math.max(j.k + 1, Math.floor((n.endMs - 12) / dt2));
    else if (n.kind === "flick") j.stop = j.k + (j.blade?.span ?? 5);
    else if (j.coast) j.stop = j.k + 4;
    else if (j.follow) j.stop = Math.max(j.k, frame11(j.follow.t) - 1);
    else if (sweep) j.stop = j.k + 2;
    else j.stop = j.k + (j.brick ? 3 : 2);
  }
  function seatBeforeStrike(job, ms2, cut, l, r, jobs) {
    if (cut - ms2 < 130 || job.n.kind !== "slide" || job.fork) return;
    let b = job.cueIndex;
    while (b < jobs.length && jobs[b].t <= ms2 + 1e-4) b++;
    job.cueIndex = b;
    let t = Infinity, next;
    for (; b < jobs.length && jobs[b].t <= Math.min(ms2 + 116, cut); b++) {
      const n = jobs[b].n;
      if (n.kind === "flick" || n.r + 1 < l - 0.45 || n.l > r + 0.45) continue;
      t = jobs[b].t;
      next = n;
      break;
    }
    if (!Number.isFinite(t)) return;
    const end = job.n.endMs <= cut ? Math.min(job.n.endMs - 14, t) : t;
    if (end < ms2) return;
    const u = spanAt(job.n, end, cut), v = spanAt(job.n, (ms2 + end) / 2, cut);
    const terminal = job.n.endMs <= cut && job.n.endMs <= t + 15 ? spanAt(job.n, job.n.endMs, cut) : u;
    const overlap = Math.min(terminal[1], next.r + 1) - Math.max(terminal[0], next.l);
    if (overlap < 0.92 && (r - l >= 5.75 || next.r + 1 - next.l >= 5.75)) return;
    if (overlap < 0.5 && r - l >= 3.5 && Math.abs(terminal[0] - job.n.l) >= 5.95 && job.n.endMs <= cut && Math.abs(t - job.n.endMs) <= 10 && job.n.endMs - job.t <= 455 && Math.abs(next.l - job.n.l) < 0.7 && Math.abs(next.r - job.n.r) < 0.7) return;
    let left2 = Math.max(l, u[0], v[0]) + 0.23, right2 = Math.min(r, u[1], v[1]) - 0.23;
    if (right2 <= next.r + 1 + 0.14 && left2 < next.l - 0.58) right2 = Math.min(right2, next.l - 0.18);
    else if (left2 >= next.l - 0.14 && right2 > next.r + 1.58) left2 = Math.max(left2, next.r + 1.18);
    if (left2 + 0.19 > right2) return;
    return { left: left2, right: right2 };
  }
  function carryAcross(j, c, ms2, cut, jobs, info) {
    const n = j.n, dt3 = n.endMs - ms2;
    if (n.kind !== "slide" || n.endMs > cut || dt3 > 183 || dt3 < 0 || j.fork || c.seat || n.r + 1 - n.l < 3.75 || c.r - c.l < 3.28 || n.endMs - j.t < 216 || n.endMs - j.t > (n.r - n.l + 1 >= 7.75 ? 680 : 455)) return;
    const u = spanAt(n, n.endMs, cut);
    const distance = (u[1] + u[0] - n.l - n.r - 1) * 0.5, d = Math.sign(distance);
    if (Math.abs(distance) < 6 || u[1] - u[0] < 3.75 || Math.abs(u[1] - u[0] - (n.r - n.l + 1)) > 1) return;
    let b = j.cueIndex;
    while (b < jobs.length && jobs[b].t <= ms2) b++;
    let key;
    for (; b < jobs.length && jobs[b].t <= cut && jobs[b].t <= n.endMs + 10; b++) {
      const q = jobs[b];
      if (q.t < n.endMs - 10) return;
      if (q.n.kind === "flick") continue;
      if (Math.abs(q.n.l - n.l) <= 0.7 && Math.abs(q.n.r - n.r) <= 0.7) {
        key = q;
        break;
      }
    }
    if (!key) return;
    const free3 = d > 0 ? key.n.r + 1 : key.n.l;
    const target = clamp22(free3 + d * 1.12, u[0] + 0.54, u[1] - 0.54);
    if (d * (target - free3) < 0.78) return;
    if (target < u[0] + 0.23 || target > u[1] - 0.23) return;
    if (n.endMs - j.t > 455) info.wideReturn = (info.wideReturn ?? 0) + 1;
    const origin2 = (n.l + n.r + 1) / 2 + d * 0.6;
    const center2 = mix5(origin2, target, smooth5((183 - dt3) / 91));
    c.x = clamp22(center2, c.l, c.r);
    c.flow = true;
    const freedom = 0.41 + 1.75 * (1 - smooth5((183 - dt3) / 42));
    c.l = Math.max(c.l, c.x - freedom);
    c.r = Math.min(c.r, c.x + freedom);
    info.carriedEnd = (info.carriedEnd ?? 0) + 1;
  }
  function prepareTurn(j, c, ms2, cut, jobs, info) {
    const n = j.n;
    if (n.kind !== "slide" || !n.nodes || c.r - c.l < 7.4 || n.r - n.l !== 7 || j.fork || c.seat || c.flow || ms2 - j.t < 55) return;
    let b = j.cueIndex;
    while (b < jobs.length && jobs[b].t <= ms2) b++;
    let q;
    for (; b < jobs.length && jobs[b].t <= ms2 + 178 && jobs[b].t <= cut; b++) {
      const v = jobs[b];
      if (v.n.kind === "slide" && v.n.r - v.n.l === 7 && (v.n.l === 0 || v.n.l === 8)) {
        q = v;
        break;
      }
    }
    if (!q) return;
    const nodes = n.nodes;
    let lo2 = 1, hi2 = nodes.length;
    while (lo2 < hi2) {
      const m = lo2 + hi2 >> 1;
      if (nodes[m].ms < q.t - 3) lo2 = m + 1;
      else hi2 = m;
    }
    const u = nodes[lo2], prev = nodes[lo2 - 1];
    if (!u || u.ms > cut || Math.abs(u.ms - q.t) > 3 || !prev || prev.l !== q.n.l || prev.r !== q.n.r || u.r - u.l !== 7 || Math.abs(prev.l - u.l) !== 8 || u.ms - prev.ms < 220 || u.ms - prev.ms > 660 || u.ms - ms2 < 0) return;
    const dir3 = u.l > prev.l ? 1 : -1;
    const target = 8 + dir3 * 1.28, from = 8 - dir3 * 1.56;
    const center2 = mix5(from, target, smooth5((178 - (q.t - ms2)) / 87));
    c.x = clamp22(center2, c.l, c.r);
    c.flow = true;
    const freedom = 0.36 + 1.9 * (1 - smooth5((178 - (q.t - ms2)) / 48));
    c.l = Math.max(c.l, c.x - freedom);
    c.r = Math.min(c.r, c.x + freedom);
    info.turnPrep = (info.turnPrep ?? 0) + 1;
  }
  function steadyFlare(j) {
    const n = j.n;
    if (n.kind !== "slide" || j.fork || j.sweep || j.coast || j.rail || n.endMs - j.t < 85 || n.endMs - j.t > 230 || n.endMs - j.t > j.read - 9 || n.r - n.l >= 4 || !n.nodes || n.nodes.length < 4) return;
    let lo2 = n.l, hi2 = n.r + 1, maxWidth = hi2 - lo2;
    for (const p of n.nodes) {
      if (p.ms > j.t + j.read - 9) return;
      lo2 = Math.max(lo2, p.l);
      hi2 = Math.min(hi2, p.r + 1);
      if (hi2 - lo2 < 1.55) return;
      maxWidth = Math.max(maxWidth, p.r - p.l + 1);
    }
    const last = n.nodes.at(-1);
    if (maxWidth < n.r - n.l + 3.4 || Math.abs(last.l - n.l) > 0.55 || Math.abs(last.r - n.r) > 0.55) return;
    return (lo2 + hi2) / 2;
  }
  function addJob(tr, j, info, jobs) {
    const { n, k, stop, sweep, role, span } = j;
    const maxK = Math.min(tr.n - 1, stop);
    const s = tr.s, width6 = n.r + 1 - n.l, x0 = j.x;
    const dir3 = j.rail?.dir ?? j.slash ?? sweep?.dir ?? (x0 > 12 ? -1 : x0 < 4 ? 1 : Math.abs(j.p?.traj?.[2] ?? 0) > 0.015 ? Math.sign(j.p.traj[2]) : s);
    const flick4 = n.kind === "flick", bar2 = life2(n), pin = steadyFlare(j);
    if (pin !== void 0) info.fixedFlares = (info.fixedFlares ?? 0) + 1;
    for (let f = k; f <= maxK; f++) {
      const ms2 = msec(f), cut = ms2 + j.read;
      let [l, r] = bar2 && f > k && n.endMs - j.t > 1 ? spanAt(n, ms2, cut) : [n.l, n.r + 1];
      l = clamp22(l, 0, 15.9);
      r = clamp22(r, 0.1, 16);
      if (r <= l) continue;
      let x2 = (l + r) / 2;
      const wave = n.kind === "slide" && f > k && n.endMs - j.t > 1 ? ribbonBand(n.nodes, ms2, cut) : null;
      const open2 = n.kind === "slide" && f > k && !wave && j.read !== Infinity ? openRibbon(j, ms2, cut, info) : null;
      if (open2 && j.read >= 95) {
        let q = j.cueIndex;
        while (q < jobs.length && jobs[q].t <= ms2) q++;
        j.cueIndex = q;
        open2.incoming = q < jobs.length && jobs[q].t <= ms2 + 92;
        if (info.layPalms && open2.age > 340 && Math.abs(x2 - 8) < 1) {
          const floor = ms2 - Math.min(4600, open2.age);
          let z = q - 1;
          if (q < jobs.length && jobs[q].t <= ms2 + Math.min(150, j.read)) z = q;
          for (; z >= 0 && jobs[z].t >= floor; z--) {
            const b = jobs[z];
            if ((b.n.kind === "tap" || b.n.kind === "hold") && Math.abs(mid2(b.n) - 8) > 1.7) {
              open2.freeHalf = mid2(b.n) < 8 ? 1 : -1;
              break;
            }
          }
        }
      }
      let home3 = 0, close = false, clearBeat = false, react = 0;
      if (info.followFlow && n.kind === "slide" && f > k && j.read >= 90) {
        let b = j.cueIndex;
        while (b < jobs.length && jobs[b].t <= ms2) b++;
        for (; b < jobs.length && jobs[b].t <= ms2 + Math.min(320, j.read); b++) {
          const u = jobs[b].n, delay = jobs[b].t - ms2;
          if (delay <= 144) close = true;
          const side7 = u.r < 7 && u.l < 5 || u.r <= 8 && u.l < 3 ? 1 : u.l >= 9 && u.r >= 11 || u.l >= 7 && u.r >= 13 ? 2 : 0;
          home3 |= side7;
          if (!info.flowGate) {
            if (home3 === 3) break;
            continue;
          }
          if (u.kind === "tap" && delay <= 165 && u.r - u.l === 7 && n.r - n.l === 7 && (u.l === 0 || u.l === 8) && r - l >= 7.7 && n.endMs > ms2 + delay - 16) {
            const bound2 = spanAt(n, ms2 + delay, cut);
            if ((u.l === 0 ? bound2[0] - l : r - bound2[1]) > 0.04 && (u.l === 0 ? bound2[0] : 16 - bound2[1]) > 7.45) clearBeat = true;
          }
          if (!side7) continue;
          const end = Math.min(ms2 + delay, n.endMs);
          const [bl, br] = spanAt(n, end, cut);
          const extra = Math.max(0, ms2 + delay - end);
          const travel2 = side7 === 1 ? bl - u.r - 1 : u.l - br;
          const urgent = u.kind === "flick" || u.kind === "slide" || delay <= 65;
          if (travel2 > 2.35 + 0.034 * extra || urgent && travel2 > 0.46 || u.kind === "slide" && delay < 145) react |= side7;
        }
      }
      if (info.flowGate) home3 = react;
      let soon = 0, safeL, safeR, sideBeat = false;
      if (info.layPalms && n.kind === "slide" && f > k && j.read >= 125 && ms2 - j.t > 300) {
        let b = j.cueIndex;
        while (b < jobs.length && jobs[b].t <= ms2) b++;
        j.cueIndex = b;
        if (info.freeInside) {
          let i = b;
          while (i > 0 && jobs[i - 1].t >= ms2 - 172) i--;
          for (; i < jobs.length && jobs[i].t <= ms2 + Math.min(162, j.read); i++) {
            const a = jobs[i].n;
            if (a.kind !== "tap" || a.l < 0 || a.r >= 16 || a.r - a.l >= 7) continue;
            if (a.r < 8) safeL = Math.min(safeL ?? 8, a.l);
            if (a.l >= 8) safeR = Math.max(safeR ?? 8, a.r + 1);
            if (a.r < 8 && a.l < 5 || a.l >= 8 && a.r >= 11) sideBeat = true;
          }
        }
        for (; b < jobs.length && jobs[b].t <= ms2 + Math.min(128, j.read); b++) {
          const q = jobs[b].n;
          if ((q.kind === "tap" || q.kind === "hold") && q.l >= 4 && q.r < 12 && Math.abs(mid2(q) - 8) <= 2.1) soon = Math.max(soon, 8 - q.l, q.r + 1 - 8);
        }
      }
      if (open2?.dx) {
        const w3 = (r - l) * 0.5;
        x2 = clamp22(x2 + open2.dx, 0.45, 15.55);
        l = Math.max(0, x2 - w3);
        r = Math.min(16, x2 + w3);
      }
      if (wave) {
        x2 = clamp22(wave.x, 0.7, 15.3);
        const half3 = clamp22(0.25 * wave.w, 0.63, 1.28);
        l = x2 - half3;
        r = x2 + half3;
      }
      if (r - l >= 6 && !j.catch && !sweep && !flick4) x2 = clamp22(s < 0 ? 5.35 : 10.65, l + 1.35, r - 1.35);
      if (j.stroke) {
        if (j.gateEnd && bar2 && f > k) {
          const shoulder = Math.min(0.56, (r - l) * 0.44);
          const u = smooth5((f - k) / 10);
          x2 = clamp22(mix5(pathX(j, k), x2, u), l + shoulder, r - shoulder);
        } else x2 = pathX(j, f);
        l = x2 - 0.26;
        r = x2 + 0.26;
      } else if (flick4 || j.coast) {
        x2 = strokeAt(j, f - k, dir3, x2);
        const margin2 = flick4 ? 0.185 : 0.305;
        l = x2 - margin2;
        r = x2 + margin2;
      } else if (j.rail) {
        if (j.follow && f > k) {
          const u = clamp22((ms2 - j.t) / (j.follow.t - j.t), 0, 1);
          x2 = mix5(x2, mid2(j.follow.n), u);
        }
        l = x2 - 0.48;
        r = x2 + 0.48;
      } else if (sweep) {
        const ix = sweep.notes.indexOf(n);
        const next = sweep.notes[ix + 1];
        if (next && ms2 > j.t) x2 = mix5(x2, mid2(next), clamp22((ms2 - j.t) / (next.ms - j.t), 0, 1));
        if (f > k && next && f >= frame11(next.ms)) break;
        l = x2 - 0.31;
        r = x2 + 0.31;
      }
      if (pin !== void 0 && !wave && !open2) {
        x2 = pin;
        l = x2 - 0.58;
        r = x2 + 0.58;
      }
      if (j.foldHold && f > k) {
        const at2 = followEdge(j, ms2);
        if (at2 !== void 0) {
          x2 = at2;
          l = j.n.l + 0.32;
          r = j.n.r + 0.68;
          info.foldedFrames = (info.foldedFrames ?? 0) + 1;
        }
      }
      const margin = Math.min(0.21, (r - l) * 0.26);
      const c = { j, x: x2, wave, open: open2, soon, safeL, safeR, sideBeat, home: home3, close, clearBeat, l: l + margin, r: r - margin, kind: n.kind, on: f === k, bar: bar2, flick: flick4, role };
      if (info.protectSpace && n.kind === "hold" && n.l <= 0 && n.r >= 15 && f > k && j.read >= 134) {
        let b = j.cueIndex;
        while (b < jobs.length && jobs[b].t < ms2 - 19) b++;
        j.cueIndex = b;
        let lo2 = 0, hi2 = 16, when = null;
        for (; b < jobs.length && jobs[b].t <= Math.min(cut, ms2 + 130, n.endMs); b++) {
          const q = jobs[b], u = q.n;
          if (u.kind !== "tap" || u.l >= 0 && u.r < 16) continue;
          if (when !== null && q.t !== when) break;
          when = q.t;
          if (u.l < 0) lo2 = Math.max(lo2, u.r + 1);
          if (u.r >= 16) hi2 = Math.min(hi2, u.l);
        }
        if (lo2 > 3 && hi2 < 13 && hi2 - lo2 >= 1.2 && hi2 - lo2 < 6) {
          const goal = (lo2 + hi2) * 0.5, e = smooth5((130 - (when - ms2)) / 88);
          c.x = mix5(c.x, goal, e);
          c.l = mix5(c.l, goal - 0.34, e);
          c.r = mix5(c.r, goal + 0.34, e);
          c.flow = true;
          info.openGate = (info.openGate ?? 0) + 1;
        }
      }
      if (bar2 && pin === void 0 && f > k && !wave && !open2 && !sweep && !j.coast) {
        c.seat = seatBeforeStrike(j, ms2, cut, l, r, jobs);
        if (c.seat) info.settle++;
        else if (j.read >= 190) {
          carryAcross(j, c, ms2, cut, jobs, info);
          if (!c.flow) prepareTurn(j, c, ms2, cut, jobs, info);
        }
        if (n.kind === "slide" && ms2 - j.t > 92 && j.read >= 130 && !c.seat && !c.flow) {
          let b = j.cueIndex;
          while (b < jobs.length && jobs[b].t <= ms2) b++;
          j.cueIndex = b;
          if (b === jobs.length || jobs[b].t > ms2 + 127) {
            const old = spanAt(n, ms2 - 82, cut);
            const travel2 = Math.max(Math.abs(l - old[0]), Math.abs(r - old[1]));
            c.relax = travel2 >= 8e-3 && travel2 < 1.65;
          }
        }
      }
      if (info.followFlow && n.kind === "hold" && width6 >= 3 && width6 <= 6 && n.endMs - ms2 <= 108 && j.read >= 120) {
        for (let z = j.cueIndex; z < jobs.length && jobs[z].t <= Math.min(cut, n.endMs + 5); z++) {
          const a = jobs[z];
          if (Math.abs(a.t - n.endMs) > 3 || a.n.kind !== "tap" || Math.abs(a.x - x2) < 3.5) continue;
          const b = jobs[z + 1];
          if (!b || b.t > cut || b.t - a.t > 27 || b.t <= a.t || b.n.kind !== "tap" || (b.x - a.x) * (x2 - a.x) <= 0) continue;
          const centre5 = Math.floor(x2) + (x2 > a.x ? 0.39 : -0.39);
          c.l = Math.max(c.l, centre5 - 0.22);
          c.r = Math.min(c.r, centre5 + 0.22);
          c.x = clamp22(centre5, c.l, c.r);
          break;
        }
      }
      if (info.rimPulse && n.kind === "hold") c.pulse = visiblePulse(j, jobs, ms2, cut);
      tr.slots[f].push(c);
      if (j.catch) tr.center[f] = 1;
    }
  }
  function prepareBody(tr, preview, info) {
    const { n, x: x2, target, weight, lo: lo2, hi: hi2, slots, s } = tr;
    let last = 8 + s * 3.4;
    for (let k = 0; k < n; k++) {
      const a = slots[k];
      lo2[k] = 0.68;
      hi2[k] = 15.32;
      if (!a.length) continue;
      let l = 16, r = 0, delta = 0, hard = 0;
      for (const c of a) {
        const j = c.j;
        l = Math.min(l, c.x);
        r = Math.max(r, c.x);
        lo2[k] = Math.max(lo2[k], c.l - (s < 0 ? 2.74 : 1.9));
        hi2[k] = Math.min(hi2[k], c.r + (s < 0 ? 1.9 : 2.74));
        if (j.p?.traj) {
          const d = j.p.traj;
          const shift = clamp22((d[0] - d[1] + 0.3 * d[2]) * 16, -0.95, 0.95);
          delta += shift;
        }
        hard += c.on || c.flick;
      }
      const form = tr.forms?.[k];
      if (form?.rigid) {
        const span = form.mode === "rub" ? 0.32 : ["red", "return", "stair"].includes(form.mode) ? 0.22 : 0.72;
        lo2[k] = Math.max(form.l, form.x - span);
        hi2[k] = Math.min(form.r, form.x + span);
        target[k] = last = form.x;
        weight[k] = hard ? 4 : 2;
        continue;
      }
      if (tr.center[k] && lo2[k] <= 8 && hi2[k] >= 8) lo2[k] = hi2[k] = 8;
      const mean2 = (l + r) / 2;
      const bias = tr.center[k] ? 8 : mean2 + s * 0.37 + 0.36 * delta / a.length;
      if (lo2[k] > hi2[k]) {
        info.overSpan++;
        lo2[k] = hi2[k] = clamp22((lo2[k] + hi2[k]) * 0.5, 0.65, 15.35);
      }
      last = target[k] = clamp22(bias, lo2[k], hi2[k]);
      weight[k] = hard ? 3 : 1;
    }
  }
  function easeWrist(tr, preview) {
    const { n, x: x2, target, weight, lo: lo2, hi: hi2, s } = tr;
    let past = 8 + s * 3.4, velocity = 0;
    const m = Math.min(12, Math.floor(preview * 0.46));
    for (let k = 0; k < n; k++) {
      let t = 0, w3 = 0, L = lo2[k], U = hi2[k];
      for (let b = Math.max(0, k - 11); b <= Math.min(n - 1, k + m); b++) {
        const lag = Math.abs(b - k);
        if (weight[b]) {
          const u = (1 - lag / 18) * weight[b] * (b >= k ? 1 : 0.67);
          t += u * target[b];
          w3 += u;
        }
        if (b > k) {
          const a = lo2[b] - 0.48 * lag, d = hi2[b] + 0.48 * lag;
          if (a <= U && d >= L) {
            L = Math.max(L, a);
            U = Math.min(U, d);
          }
        }
      }
      const wanted = w3 ? t / w3 : mix5(past, 8 + s * 3.6, 0.04);
      const diff = wanted - past;
      const ideal = Math.abs(diff) < 0.17 && w3 ? 0 : clamp22((w3 ? 0.15 : 0.18) * diff, -0.48, 0.48);
      const dx = clamp22(mix5(velocity, ideal, 0.55), -0.72, 0.72);
      x2[k] = clamp22(past + dx, L, U);
      velocity = clamp22(x2[k] - past, -0.48, 0.48);
      past = x2[k];
    }
  }
  function channel(tracks, preview, info) {
    const { L: a, R: b } = tracks;
    for (const tr of [a, b]) prepareBody(tr, preview, info);
    for (let k = 0; k < a.n; k++) {
      if (a.freePass?.[k] || a.forms?.[k]?.rigid && !b.weight[k] || b.forms?.[k]?.rigid && !a.weight[k]) continue;
      const d = Math.min(2.96, b.hi[k] - a.lo[k]);
      if (d <= 0) continue;
      a.hi[k] = Math.min(a.hi[k], b.hi[k] - d);
      b.lo[k] = Math.max(b.lo[k], a.lo[k] + d);
    }
    for (const tr of [a, b]) {
      easeWrist(tr, preview);
      const rad = Math.min(4, Math.floor(preview * 0.16));
      if (!rad) continue;
      const raw = tr.x.slice();
      for (let k = 0; k < tr.n; k++) {
        let sum = 0, weight = 0;
        for (let j = Math.max(0, k - rad); j <= Math.min(tr.n - 1, k + rad); j++) {
          const w3 = rad + 1 - Math.abs(j - k);
          sum += w3 * raw[j];
          weight += w3;
        }
        tr.x[k] = clamp22(sum / weight, tr.lo[k], tr.hi[k]);
      }
    }
    for (let k = 0; k < a.n; k++) {
      const alpha2 = 2.96;
      if (k) {
        for (const tr of [a, b]) tr.x[k] = clamp22(tr.x[k], Math.max(tr.lo[k], tr.x[k - 1] - 0.7), Math.min(tr.hi[k], tr.x[k - 1] + 0.7));
        for (const tr of [a, b]) tr.x[k] = clamp22(tr.x[k], tr.lo[k], tr.hi[k]);
      }
      if (a.freePass?.[k] || a.forms?.[k]?.rigid && !b.weight[k] || b.forms?.[k]?.rigid && !a.weight[k]) continue;
      const gap2 = alpha2 - b.x[k] + a.x[k];
      if (gap2 <= 0) continue;
      const left2 = a.x[k] - a.lo[k], right2 = b.hi[k] - b.x[k];
      const w3 = a.weight[k] && !b.weight[k] ? 0 : !a.weight[k] && b.weight[k] ? 1 : 0.5;
      const dl = Math.min(left2, Math.max(0, gap2 - right2, gap2 * w3));
      a.x[k] -= dl;
      b.x[k] += Math.min(right2, Math.max(0, gap2 - dl));
    }
  }
  var choices = Array.from({ length: 6 }, () => []);
  for (let mask = 1; mask < 32; mask++) {
    const a = [];
    for (let i = 0; i < 5; i++) if (mask & 1 << i) a.push(i);
    choices[a.length].push(a);
  }
  function bindDigits(tr, info, preview) {
    const { n, h, s, x: x2, pads } = tr;
    const fingers = /* @__PURE__ */ new Map(), strokes = /* @__PURE__ */ new Map();
    const lastDown = new Int32Array(5).fill(-999);
    for (let k = 0; k < n; k++) {
      const raw = tr.slots[k];
      if (!raw.length) continue;
      if (driveForm(tr, k, info)) {
        for (let i = 0; i < 5; i++) if (pads[i][k]) lastDown[i] = k;
        continue;
      }
      const list = [];
      if (raw.length === 1 && raw[0].wave?.w > 3.1 && !raw[0].on) {
        const c = raw[0], a = clamp22(c.x, x2[k] - (s < 0 ? 1 : 1.8), x2[k] + (s < 0 ? 1.8 : 1));
        const r = clamp22(0.22 * c.wave.w, 0.63, 1.12);
        if (Math.abs(c.x - a) < 0.58) {
          const point = (u) => ({ ...c, x: u, l: u - 0.32, r: u + 0.32 });
          raw.splice(0, 1, point(a - r), point(a + r));
        }
      }
      raw.sort((a, b) => a.x - b.x || +b.on - +a.on);
      for (const a of raw) {
        const p = list.at(-1);
        if (p && p.on === a.on && !p.j.fork && !a.j.fork && Math.min(p.r, a.r) - Math.max(p.l, a.l) >= -1e-4 && (Math.abs(p.x - a.x) < 1.05 || !p.on && !a.on || p.on && a.on && p.bar && a.bar)) {
          p.l = Math.max(p.l, a.l);
          p.r = Math.min(p.r, a.r);
          p.x = clamp22((p.x + a.x) * 0.5, p.l, p.r);
          p.merged ??= [];
          p.merged.push(a.j);
          if (a.on) p.on = true;
          continue;
        }
        list.push(a);
      }
      while (list.length > 5) {
        let i = list.findIndex((v) => !v.on && !v.bar);
        if (i === -1) i = list.findIndex((v) => !v.on);
        list.splice(Math.max(0, i), 1);
        info.overload++;
      }
      const count = list.length;
      if (!count) continue;
      let best = Infinity, order;
      for (const choice of choices[count]) {
        let cost = 0;
        for (let j = 0; j < count; j++) {
          const c = list[j], a = c.j, i = digit(choice[j], h);
          const root3 = x2[k] + s * U_ROOT[i], tgt = clamp22(c.x, c.l, c.r);
          const min4 = Math.max(0, c.l - root3 - ABD_CAP[i], root3 - ABD_CAP[i] - c.r);
          const rest = x2[k] + s * REST_OFF[i], dx = Math.abs(tgt - rest);
          const prev = pads[i][k - 1];
          cost += 120 * min4 * min4 + 0.36 * dx + (i === 0 ? 0.41 : i === 4 ? 0.45 : 0);
          if (a.coast && c.on) {
            if (a.coast.leader && i === 0) cost += 1.35;
            if (!a.coast.leader && (i === 4 || i === 0)) cost += 0.16;
          }
          if (a.run && a.run.digit === i) cost -= 0.9;
          if (a.p?.finger === i + 1) cost -= 0.23;
          if (prev && prev.j === a) cost -= 3.1;
          else if (prev && c.on) cost += 1.3;
          if (c.on) cost += Math.max(0, 10 - (k - lastDown[i])) * 0.07;
          if (c.flick && c.on) {
            if (i === 0 || i === 4) cost += 0.36;
            if (prev?.j?.n?.kind === "flick") cost += 0.65;
          }
          if (c.on && a.sweep && strokes.get(a.sweep) === i) cost -= 0.6;
          if (a.rail) {
            if (fingers.get(a.rail.anchor) === i) cost += 6;
            if (strokes.get(a.rail) === i) cost -= 1.2;
            if (i === 0 || i === 4) cost += 0.75;
          }
          if (!c.on && fingers.has(a) && fingers.get(a) !== i) cost += 0.8;
        }
        if (cost < best) {
          best = cost;
          order = choice;
        }
      }
      for (let j = 0; j < count; j++) {
        const c = list[j], a = c.j, i = digit(order[j], h);
        const root3 = x2[k] + s * U_ROOT[i], prev = pads[i][k - 1];
        const natural = x2[k] + s * REST_OFF[i];
        const lo2 = Math.max(c.l, root3 - ABD_CAP[i]), hi2 = Math.min(c.r, root3 + ABD_CAP[i]);
        let want = c.x;
        if (c.flow) want = c.x;
        else if (c.bar && prev?.j === a) want = clamp22(prev.x + (c.gliding ?? 0), c.l, c.r);
        else if (a.rail) want = c.x;
        else if (!c.on && prev?.j === a && !c.flick && !a.sweep && !a.coast) want = prev.x;
        else if (!a.sweep && !c.flick && !a.coast) want = mix5(want, natural, 0.35);
        let x0 = lo2 > hi2 ? clamp22(want, root3 - ABD_CAP[i], root3 + ABD_CAP[i]) : clamp22(want, lo2, hi2);
        if (c.relax && c.bar && !c.support && prev?.j === a && hi2 >= lo2 && !c.open) {
          const margin = Math.min(0.65, (c.r - c.l) * 0.42);
          const inside2 = clamp22(prev.x, c.l + margin, c.r - margin);
          x0 = clamp22(clamp22(inside2, x0 - 0.19, x0 + 0.19), lo2, hi2);
        }
        if (c.seat && c.bar && !c.on) {
          const l = Math.max(lo2, c.seat.left), r = Math.min(hi2, c.seat.right);
          if (l <= r) {
            const v2 = clamp22(x0, l, r);
            x0 = prev?.j === a ? clamp22(v2, x0 - 0.35, x0 + 0.35) : v2;
          }
        }
        if (lo2 > hi2 + 0.28 && c.on) info.reachMiss++;
        let row = i === 0 || i === 4 ? 1 : a.p?.row ?? 0;
        if (c.on && i > 0 && i < 4) {
          if (a.coast) row = a.coast.leader ? 1 : 0;
          else if (c.flick && a.chord) row = +(h === "R");
        }
        if (!c.on && prev?.j === a) row = prev.row;
        if (c.on) {
          let blocked = false;
          for (const track2 of pads) {
            const q = track2[k - 1];
            if (overlaps(q, Math.floor(x0))) blocked = true;
          }
          if (c.flick && i > 0 && i < 4) {
            for (const track2 of pads) {
              const q = track2[k - 1];
              if (q && Math.abs(q.x - x0) < 4) {
                row = 1 - q.row;
                break;
              }
            }
          }
          if (blocked && !c.flick && !a.sweep && hi2 >= lo2) {
            let min4 = Infinity, tgt = x0, depth = row;
            for (let col = Math.floor(lo2); col <= Math.floor(hi2); col++) {
              const point = clamp22(col + 0.5, lo2, hi2);
              for (let d = i === 0 || i === 4 ? 1 : 0; d <= 1; d++) {
                let cost = Math.abs(point - x0) + 0.12 * +(d !== row);
                for (const track2 of pads) {
                  const old = track2[k - 1], now = track2[k];
                  if (overlaps(old, col)) cost += old.row === d ? 8 : 0.22;
                  if (overlaps(now, col)) cost += now.row === d ? 5 : 0.08;
                }
                if (cost < min4) {
                  min4 = cost;
                  tgt = point;
                  depth = d;
                }
              }
            }
            x0 = tgt;
            row = depth;
          }
          lastDown[i] = k;
          if (a.sweep) strokes.set(a.sweep, i);
          if (a.rail) strokes.set(a.rail, i);
        }
        if (a.rail && i !== 0 && i !== 4) {
          const anchor = fingers.get(a.rail.anchor);
          const pin = anchor != null ? pads[anchor][k] ?? pads[anchor][k - 1] : null;
          row = pin?.j === a.rail.anchor ? 1 - pin.row : 0;
        }
        const v = row ? i === 0 ? 0.77 : 0.656 : i === 0 ? 0.452 : i === 4 ? 0.421 : STRIKE_ROW[i];
        pads[i][k] = { j: a, x: x0, row, v, head: c.on && !c.flick && !a.sweep && !a.coast && !a.rail && !a.fork ? c : null };
        const describe = (j2) => {
          fingers.set(j2, i);
          if (j2.k !== k || j2.h !== h) return;
          j2.digit = i;
          j2.row = row;
          const id = h + (i + 1);
          Object.assign(j2.entry, { primaryFinger: id, fingers: [id], strikes: [id], badgeText: id, shortBadge: id });
        };
        if (c.support) continue;
        describe(a);
        if (c.merged) for (const j2 of c.merged) describe(j2);
      }
    }
    for (let i = 0; i < 5; i++) {
      const a = pads[i];
      for (let k = 1; k < n; k++) {
        const u = a[k - 1], v = a[k];
        if (u && v?.j.arrivalFrom && v.j.arrivalFrom === u.unit && u.j.n.kind === "flick") continue;
        if (u && v?.control === "flick" && tr.forms[k]?.blade && tr.forms[k].rail.j === u.j) continue;
        if (u && v && u.j.flow === "accent" && u.j.n.kind === "flick" && u.unit === v.unit && u.j.stroke?.rest?.entryUnit === u.unit && tr.forms[k]?.heldUnit === u.unit) continue;
        if (preview >= 1 && u && v && u.j !== v.j && v.j.k === k && u.j.k + 1 < k && !(u.j.sweep && u.j.sweep === v.j.sweep) && u.j.follow !== v.j) {
          a[k - 1] = void 0;
          if (preview >= 2 && k >= 2 && a[k - 2]?.j === u.j && k - 2 > u.j.k) a[k - 2] = void 0;
        }
      }
    }
  }
  function airTrajectory(tr, airs, info, preview, plans) {
    const { n, z, dir: dir3, ground: ground2, holdArm } = tr;
    const prev = new Int32Array(n), next = new Int32Array(n);
    for (let k = 0; k < n; k++) prev[k] = ground2[k] ? k : k ? prev[k - 1] : -1e6;
    for (let k = n - 1; k >= 0; k--) next[k] = ground2[k] ? k : k < n - 1 ? next[k + 1] : 1e6;
    let chain = -1, through = -1, stroke2 = -1, lastAt = -1e3;
    for (const a of airs) {
      if (a.h !== tr.h) continue;
      const { n: note, t, p, sustain: sustain2 } = a;
      const k = clamp22(frame11(t), 0, n - 1), down4 = note.airDir?.startsWith("down");
      const stop = clamp22(a.flightStop ?? frame11(note.endMs ?? note.ms), k, n - 1);
      const start = down4 ? k - Math.min(19, preview) : k;
      const end = sustain2 ? stop + 10 : down4 ? k + 3 : k + (a.spring ? 29 : 25);
      const side7 = tr.h === "L" ? 0 : 1;
      const pred = p?.crown?.[side7] ?? (Array.isArray(p?.palmZCm?.[0]) ? Math.max(...p.palmZCm.slice(5, 9).map((x2) => x2[side7])) : null);
      const target = IR.peak + (!a.spring && Number.isFinite(pred) ? clamp22((pred - IR.peak) * 0.06, -0.35, 0.35) : 0);
      const peak = target / IR.zScale - 0.3;
      const repeat = !sustain2 && !a.spring && !down4 && k > lastAt && k - lastAt <= 17;
      if (!sustain2 && k !== lastAt) {
        if (!repeat) stroke2 = k;
        lastAt = k;
      }
      if (sustain2) {
        if (k > through + 2) chain = k;
        through = Math.max(through, stop);
      }
      plans.push({ type: sustain2 ? "hold" : "flight", hand: tr.h, start: msec(Math.max(0, start)), stop: msec(end) });
      info.flights++;
      if (!a.spring && Number.isFinite(pred)) info.guided++;
      for (let b = Math.max(0, start); b <= Math.min(n - 1, end); b++) {
        if (ground2[b] || !sustain2 && holdArm[b] && !a.spring) continue;
        let height;
        if (sustain2) {
          const age = b - chain;
          const wave = 3.46 - 1.65 * Math.cos((age - 2) * Math.PI / 10);
          height = Math.min(wave, peak * ease(age / 10), peak * ease((end - b) / 10));
        } else if (repeat) {
          const phase = (b - stroke2 - 2) * Math.PI / 10;
          height = Math.min(3.46 - 1.65 * Math.cos(phase), peak * ease((end - b) / 11));
          if (b >= k + 2 && b <= lastAt + 17) {
            z[b] = height;
            dir3[b] = note.airDir;
            continue;
          }
        } else if (down4) {
          height = peak * Math.min(ease((b - start) / 9), ease((end - b) / 11));
        } else {
          height = peak * Math.min(ease((b - k) / 10), ease((end - b) / 11));
        }
        if (height > z[b]) {
          z[b] = height;
          dir3[b] = note.airDir ?? "up";
        }
      }
    }
    if (tr.returnArc) {
      for (let k = 0; k < n; k++) if (tr.returnArc[k] && !ground2[k]) {
        z[k] = Math.max(z[k], tr.returnArc[k]);
        dir3[k] ??= "up";
      }
    }
    const rise = IR.up / (HZ2 * IR.zScale), fall = IR.down / (HZ2 * IR.zScale);
    const demand = z.slice();
    for (let k = 0; k < n; k++) {
      const lead = k - prev[k], trail = next[k] - k;
      const idle = Math.min(lead, Math.min(preview, trail));
      let desired = Math.max(demand[k], 0.23 * smooth5(idle / 6));
      for (let j = 1; j <= Math.min(10, Math.max(0, preview - 19), n - 1 - k); j++) {
        if (ground2[k + j]) break;
        desired = Math.max(desired, demand[k + j] - j * rise);
      }
      if (ground2[k]) z[k] = 0;
      else {
        const cap = trail <= preview ? trail * fall : Infinity;
        z[k] = Math.min(cap, clamp22(desired, (z[k - 1] ?? 0) - fall, (z[k - 1] ?? 0) + rise));
      }
    }
  }
  function shapeFingers(tr, preview) {
    const { n, x: x2, s, pads } = tr;
    tr.fingers = pads.map((pad, i) => {
      const offset = new Float32Array(n), depth = new Float32Array(n), pressure = new Float32Array(n);
      let prior = -1e6, after = 0;
      for (let k = 0; k < n; k++) {
        if (pad[k]) {
          const a2 = pad[k];
          offset[k] = a2.x - x2[k];
          depth[k] = a2.v;
          pressure[k] = 1;
          prior = k;
          continue;
        }
        if (after <= k) {
          after = k + 1;
          while (after < n && !pad[after]) after++;
        }
        const a = k - prior, b = after < n ? after - k : 1e6;
        const l = a <= 9 ? prior : null, r = b <= Math.min(9, preview) ? after : null;
        const rest = s * REST_OFF[i], baseline = STRIKE_ROW[i];
        const d1 = l != null ? 1 - smooth5(a / 10) : 0, d2 = r != null ? 1 - smooth5(b / 10) : 0;
        const w3 = Math.max(1, d1 + d2);
        offset[k] = rest + ((l != null ? d1 * (pad[l].x - x2[l] - rest) : 0) + (r != null ? d2 * (pad[r].x - x2[r] - rest) : 0)) / w3;
        depth[k] = baseline + ((l != null ? d1 * (pad[l].v - baseline) : 0) + (r != null ? d2 * (pad[r].v - baseline) : 0)) / w3;
        pressure[k] = Math.max(a <= 3 ? 0.36 * (1 - (a - 1) / 3) : 0, b <= Math.min(3, preview) ? 0.36 * (1 - (b - 1) / 3) : 0);
      }
      return { offset, depth, pressure };
    });
  }
  function evaluateHand(tr, t, k, q, u, xBody) {
    const { h, s } = tr;
    const get = (a) => u === 0 ? a[k] : mix5(a[k], a[q], u);
    const x2 = get(tr.x), lift3 = get(tr.z), y = 3.12 + (tr.rock ? 3 * get(tr.rock) : 0), air2 = lift3 > 0.8, palmZ = lift3 + 0.3;
    const palm = joint(x2, y + 0.14, palmZ, -0.1), wrist = joint(x2, y + 1.98, palmZ + 0.06, -0.18);
    const shoulder = joint(xBody + s * 2.78, 10.35, 1.32 + 0.12 * lift3, -0.62);
    const elbow = joint(mix5(shoulder.x, x2, 0.46) + s * 0.96, 9.36, 0.82 + 0.48 * lift3, -0.4);
    const fingers = new Array(5);
    let hits = 0, swipe = false, glide = false, technique = "IDLE", control = null;
    for (let i = 0; i < 5; i++) {
      const f = tr.fingers[i], pad = tr.pads[i][u < 0.5 ? k : q], note = pad?.j?.n;
      const pressure = get(f.pressure);
      const mcp = joint(x2 + s * U_ROOT[i], y + V_ROOT[i], palmZ + (i ? 0.03 : -0.02), -0.075);
      const ik = chainAt(tr, i, k, q, u, x2, get(tr.rock), lift3, pressure);
      const down4 = ik.tip.z >= -0.03 && ik.tip.z <= 0.012 && ik.tip.deckV >= 0 && ik.tip.deckV <= 1 && ik.tip.x >= -0.06 && ik.tip.x < 16.06;
      const role = down4 && pad ? pad.j.role : air2 ? "AIR" : "IDLE";
      if (down4 && pad?.control && control !== "press" && control !== "counter") control = pad.control;
      if (down4 && pad) {
        hits++;
        glide ||= pad.control === "sustainRub";
        swipe ||= note.kind === "flick";
        glide ||= !!(pad.j.sweep || pad.j.rail);
        technique = role;
      }
      fingers[i] = {
        id: h + (i + 1),
        num: i + 1,
        nameCn: "拇食中无小"[i],
        fullCn: (h === "L" ? "左" : "右") + "拇食中无小"[i],
        mcp,
        pip: ik.pip,
        dip: ik.dip,
        tip: ik.tip,
        pressed: down4,
        holding: !!(down4 && note && life2(note)),
        pressure,
        role,
        control: down4 ? pad?.control ?? null : null,
        unit: down4 ? pad?.unit ?? null : null,
        targetLane: note ? ik.tip.x : null,
        laneSpan: note ? [note.l, note.r + 1] : null,
        noteId: note?.id ?? null
      };
    }
    const hand = {
      hand: h,
      palm,
      wrist,
      elbow,
      shoulder,
      yawRad: 0,
      swipe,
      glide,
      technique: air2 ? "COMPOUND_AIR" : technique,
      isAir: air2,
      airDir: air2 ? tr.dir[k] ?? tr.dir[q] ?? "up" : null,
      explicitCross: false,
      isCross: false,
      isMultiFingerActive: hits > 1,
      control,
      activeSummaryCn: (h === "L" ? "左手" : "右手") + (air2 ? "抬手" : forms[control] ?? (glide ? "滑扫" : hits > 1 ? "分指" : hits ? "触板" : "悬停")),
      fingers
    };
    if (lift3 < 0.9) {
      hand.palmHeightCm = palm.z * IR.zScale;
      hand.irMask = 0;
      hand.contact = fingers.some(onDeck);
    } else Object.assign(hand, sampleHand(hand));
    const vel = (tr.z[q] - tr.z[k]) * IR.zScale * HZ2;
    hand.airPhase = hand.contact ? "触板" : vel > 12 ? "上升" : vel < -12 ? "回落" : hand.irMask ? "滞空" : "悬停";
    return hand;
  }
  function buildContactTimeline(pc, notes, plan) {
    const physical = motionNotes(pc, notes);
    const a = partition(physical.list, plan), { jobs, airs, info, map } = a;
    info.crushTrimmed = physical.trimmed;
    const airPlans = [], duration = Math.max(pc.durationMs ?? 0, notes.reduce((t, n2) => Math.max(t, n2.endMs ?? n2.ms), 0));
    const n = Math.ceil((duration + 1500) / dt2) + 2;
    const tracks = { L: track(n, "L"), R: track(n, "R") };
    const preview = plan.mode === "lookahead" ? motorBudget(plan.lookaheadMsByEvent?.[0] ?? plan.lookaheadMs).frames : 27;
    const ahead = Math.min(9, Math.max(0, preview - 2 - Math.min(16, Math.floor(preview * 0.64))));
    Object.assign(info, { overload: 0, overSpan: 0, reachMiss: 0, planner: "contacts", windows: plan.windows });
    railSweepPlan(jobs, !!plan.railSweep, spanAt, info);
    const human = plan.human !== false;
    info.airLadders = human && plan.airLadders !== false;
    info.flickRelay = plan.flickRelay !== false;
    info.threeSheets = human && plan.threeSheets !== false;
    info.pulsePair = human && plan.pulsePair !== false;
    info.outerRest = human && plan.outerRest === true;
    info.openCatch = human && plan.openCatch !== false;
    info.airStack = human && plan.airStack !== false;
    info.followFlow = human && plan.followFlow !== false;
    info.flowGate = info.followFlow && plan.flowGate !== false;
    info.keepOverlap = info.followFlow && plan.keepOverlap !== false;
    info.protectSpace = human && plan.protectSpace !== false;
    info.layPalms = human && plan.layPalms !== false;
    info.outerChord = info.layPalms && plan.outerChord !== false;
    info.restFanOn = info.layPalms && plan.restFanOn !== false;
    info.rimPulse = info.layPalms && plan.rimPulse !== false;
    info.palmRock = info.layPalms && plan.palmRock !== false;
    info.freeInside = info.layPalms && plan.freeInside !== false;
    info.edgeBrush = human && plan.edgeBrush !== false;
    info.ribbonCross = info.followFlow && plan.ribbonCross !== false;
    if (human) recognize(a, info);
    if (typeof plan.inspectGeometry === "function") a.pressureBook = [];
    const duet = human ? describeDuet(a, info) : null;
    linkFlicks(jobs, info);
    rememberRails(jobs, info);
    info.pairPaths = info.layPalms && plan.pairPaths !== false;
    if (info.pairPaths) primeAnchor(jobs);
    info.palmPairsOn = info.layPalms && plan.palmPairsOn !== false;
    if (info.palmPairsOn) primePalms(jobs);
    if (info.layPalms && plan.ignoreOrnaments !== false) ornamentalEdge(jobs);
    if (human) shareDuty19(a, duet, preview);
    info.settle = 0;
    for (let index = 0; index < jobs.length; index++) {
      const j = jobs[index];
      j.cueIndex = index + 1;
      jobWindow(j);
      addJob(tracks[j.h], j, info, jobs);
    }
    const read = plan.mode === "lookahead" ? motorBudget(plan.lookaheadMsByEvent?.[0] ?? plan.lookaheadMs).read : Infinity;
    const guard = human && plan.avoid !== false ? makeMineGuard(pc, read, info) : null;
    guard?.prepare(tracks);
    allocateFlights(a.rows, airs, tracks, jobs, info, preview);
    if (info.phrases?.legs) for (const j of jobs) {
      if (!j.stroke?.leg || j.step) continue;
      const h = j.h, high = tracks[h === "R" ? "L" : "R"], lead2 = tracks[h], a2 = j.stroke.leg.sky;
      let t = j;
      while (t.follow) t = t.follow;
      high.returnArc ??= new Float32Array(n);
      for (let b = j.k; b <= t.stop; b++) {
        high.returnArc[b] = Math.max(high.returnArc[b], 4.42 + 0.66 * Math.sin((b - j.k) * 0.23));
        high.reserved[b] = 2;
        high.holdArm[b] = 1;
        if (lead2.holdArm[b] && a2.h === h) {
          lead2.holdArm[b] = 0;
          lead2.reserved[b] = 0;
        }
      }
    }
    shareGrips(tracks, info);
    if (human) relayBands(tracks, jobs, info);
    if (info.ribbonCross) crossRibbons(tracks, jobs, airs, info);
    if (info.ribbonCross && plan.fanCross !== false) fanCross(tracks, jobs, airs, info);
    settleFlights(airs, tracks, preview, info);
    if (human) fitForms(tracks, info);
    if (human) corridors(tracks, jobs, info, preview);
    channel(tracks, preview, info);
    if (info.guidedRails) placeRibbons(tracks);
    for (const tr of [tracks.L, tracks.R]) {
      bindDigits(tr, info, preview);
      couplePalms(tr);
    }
    separateHeads(tracks, jobs, info);
    openSwipeSpace(tracks, jobs, info);
    for (const tr of [tracks.L, tracks.R]) airTrajectory(tr, airs, info, preview, airPlans);
    const radius = Math.min(5, Math.max(0, ahead - 3));
    if (plan.guideAir !== false) guideFlights(tracks, airs, spanAt, info, preview - radius);
    if (info.guidedRails) placeRibbons(tracks, true);
    const lead = info.followFlow ? Math.min(12, Math.max(0, preview - 13 - (ahead - radius))) : 0;
    if (human) fitWrists(tracks, radius, info, lead);
    else palmTransfer(tracks, radius, info);
    if (human) carryMotion(tracks, preview, info);
    if (human && plan.guideAir !== false) finishDirections(tracks, airs, info, preview - radius);
    if (human) crossingLift(tracks, Math.max(0, ahead - radius), info);
    performDuet(duet, tracks, a, preview);
    guard?.finish(tracks);
    for (const tr of [tracks.L, tracks.R]) shapeFingers(tr, ahead - radius);
    capMotion(tracks, Math.min(4, Math.max(0, preview - 9)), info);
    if (typeof plan.inspectGeometry === "function") plan.inspectGeometry({ tracks, airs, jobs, info, pressureBook: a.pressureBook });
    const body = new Float64Array(n);
    body[0] = 8;
    for (let k = 1; k < n; k++) body[k] = body[k - 1] + clamp22(0.015 * (clamp22((tracks.L.x[k] + tracks.R.x[k]) * 0.5, 5.8, 10.2) - body[k - 1]), -0.045, 0.045);
    function evalPoseAt(t) {
      const at2 = clamp22(t * 0.12, 0, n - 1), k = Math.floor(at2), q = Math.min(k + 1, n - 1), u = Math.max(0, at2 - k);
      const xBody = mix5(body[k], body[q], u);
      const L = evaluateHand(tracks.L, t, k, q, u, xBody), R = evaluateHand(tracks.R, t, k, q, u, xBody);
      const wristCrossed = L.wrist.x > R.wrist.x;
      if (wristCrossed) {
        L.isCross = R.isCross = true;
        L.explicitCross = !!(tracks.L.guide?.[k] || tracks.L.ribbon?.[k]);
        R.explicitCross = !!(tracks.R.guide?.[k] || tracks.R.ribbon?.[k]);
      }
      return { ms: t, xBody, L, R, wristCrossed, irMask: L.irMask | R.irMask };
    }
    function evalWristsAt(t) {
      const at2 = clamp22(t * 0.12, 0, n - 1), k = Math.floor(at2), q = Math.min(k + 1, n - 1), u = Math.max(0, at2 - k);
      const get = (a2) => u === 0 ? a2[k] : mix5(a2[k], a2[q], u);
      const read2 = (tr) => ({ wrist: { x: get(tr.x), z: get(tr.z) + 0.3 + 0.06, deckV: (3.12 + 1.98) / 3 + get(tr.rock) } });
      const L = read2(tracks.L), R = read2(tracks.R);
      return { L, R, xBody: mix5(body[k], body[q], u), wristCrossed: L.wrist.x > R.wrist.x };
    }
    const noteFingerList = pc.notes.map((n2) => map[n2.id] ??= { noteId: n2.id, role: "VISUAL_ONLY", hand: null, fingers: [], strikes: [], shortBadge: "", badgeText: "" });
    return {
      mode: plan.mode,
      lookaheadMs: plan.lookaheadMs,
      modelVersion: plan.modelVersion,
      noteFingerList,
      noteFingerMap: map,
      issues: [],
      airPlans,
      layerSweeps: [],
      f44: info,
      evalPoseAt,
      evalWristsAt,
      beforeSmooth: evalPoseAt
    };
  }
  function shareDuty19(a, d, preview) {
    if (!d) return;
    const stat = a.info.duty19 = {
      early: 0,
      forced: 0,
      protected: 0,
      support: 0,
      occupied: 0,
      far: 0,
      saturated: 0
    };
    const state = (h) => ({
      hits: [],
      seen: /* @__PURE__ */ new Set(),
      x: h === "L" ? 4.6 : 11.4,
      end: -1,
      held: -1,
      air: -1
    });
    const S = { L: state("L"), R: state("R") };
    const incoming = /* @__PURE__ */ new WeakSet();
    let ai = 0;
    function prune(s, k) {
      while (s.hits.length && s.hits[0] <= k - 240)
        s.hits.shift();
    }
    function count(s, j, k) {
      const key = j.duet?.unit ?? j.sweep ?? j.stroke ?? j.run ?? j;
      if (s.seen.has(key)) return;
      s.seen.add(key);
      if (s.hits.at(-1) !== k) s.hits.push(k);
    }
    function plain(j, r) {
      return r.g.length === 1 && j.n.kind === "tap" && j.role === "TAP" && !j.n.isEx && j.n.r + 1 - j.n.l < 6 && !j.duet && !j.stroke && !j.sweep && !j.run && !j.rail && !j.follow && !incoming.has(j) && !j.coast && !j.brick && !j.catch && !j.fork && !j.flow && !j.redPartner && !j.gateEnd && !j.arrivalFrom && !j.runIn && !j.runOut && !j.releaseAt && !j.swoop && !j.blade && !j.foldHold && !j.entry.gestureId && !j.entry.gestures?.length;
    }
    function capacity(n) {
      let cm = 0;
      for (let i = 1; i <= n; i++)
        cm += Math.min(218, 87 * i, 87 * (n + 1 - i)) / HZ2;
      return cm;
    }
    function move(j, h) {
      const id = h + "3";
      j.h = j.owner = j.fixed = h;
      j.duty19 = true;
      Object.assign(j.entry, {
        hand: h,
        primaryFinger: id,
        fingers: [id],
        strikes: [id],
        assistFinger: null,
        badgeText: id,
        shortBadge: id
      });
    }
    for (const r of d.rows) {
      const k = frame11(r.t);
      while (ai < a.airs.length && a.airs[ai].t <= r.t + 0.01) {
        const q = a.airs[ai++], s = S[q.h];
        const on = frame11(q.t);
        const down4 = q.n.airDir?.startsWith("down");
        s.air = Math.max(s.air, q.sustain ? frame11(q.n.endMs) + 10 : on + (down4 ? 3 : q.spring ? 29 : 25));
        count(s, q, on);
      }
      for (const h2 of SIDES) prune(S[h2], k);
      const j = r.g[0];
      const h = j.h, y = h === "L" ? "R" : "L";
      const src = S[h], dst = S[y];
      const hard = src.hits.length >= 15 && src.hits.length > dst.hits.length * 1.6;
      const streak = src.hits.length >= 6 && k - src.hits.at(-6) < 76 && dst.end < k - 57;
      const early = src.hits.length >= 12 && dst.hits.length <= 4;
      if (hard || early || streak) {
        if (!plain(j, r)) {
          stat.protected++;
        } else if (dst.hits.length >= 16) {
          stat.saturated++;
        } else if (r.rails.length) {
          stat.support++;
        } else {
          let busy = r.air || src.air >= k || dst.air >= k || dst.held >= k || dst.end >= k - 1 || r.before < 48 || j.read >= 48 && r.after < 48;
          const cut = r.t + j.read;
          const horizon = msec(k + 24);
          if (cut < horizon) busy = true;
          for (let b = ai; b < a.airs.length; b++) {
            const q = a.airs[b];
            if (q.t > Math.min(cut, horizon)) break;
            busy = true;
            break;
          }
          const free3 = Math.max(
            0,
            Math.min(preview, k - dst.end - 1) - 3
          );
          const wx = clamp22(j.x + sign4(y) * 0.37, 0.68, 15.32);
          const travel2 = Math.abs(wx - dst.x) * IR.pitch;
          let safe = free3 >= 3 && travel2 <= capacity(free3);
          for (let b = r.index + 1; b < d.rows.length; b++) {
            const q = d.rows[b];
            if (q.t > Math.min(cut, horizon)) break;
            const gap2 = frame11(q.t) - k - 3;
            const nearest = Math.min(...q.g.map(
              (v) => Math.abs(v.x - wx) * IR.pitch
            ));
            if (gap2 < 2 || nearest > capacity(gap2))
              safe = false;
            break;
          }
          if (busy) stat.occupied++;
          else if (!safe) stat.far++;
          else {
            move(j, y);
            if (hard) stat.forced++;
            else stat.early++;
          }
        }
      }
      for (const q of r.g) {
        if (q.follow) incoming.add(q.follow);
        jobWindow(q);
        const s = S[q.h];
        const stop = life2(q.n) ? Math.max(q.stop, frame11(q.n.endMs)) : q.stop;
        if (life2(q.n)) s.held = Math.max(s.held, stop);
        count(s, q, k);
        if (stop >= s.end) {
          s.end = stop;
          s.x = clamp22(q.x + sign4(q.h) * 0.37, 0.68, 15.32);
        }
      }
    }
  }

  // web/entry.mjs
  var RELEASE = "v3_h20";
  var meta = window.DeepChuniData;
  function requireValue(valid2, message) {
    if (!valid2) throw Error(message);
  }
  requireValue(meta?.schema === 1 && meta.version === RELEASE && /^[a-f0-9]{64}$/.test(meta.full) && /^[a-f0-9]{64}$/.test(meta.lookahead) && meta.full !== meta.lookahead, "模型与目录版本不匹配");
  requireValue(Array.isArray(meta.tracks) && meta.tracks.length > 0 && meta.tracks.length <= 3641, "未读取到谱面目录");
  var db = /* @__PURE__ */ new Map();
  for (const row of meta.tracks) {
    const key = row.id + ":" + row.d;
    requireValue(Number.isSafeInteger(row.id) && row.id >= 0 && [2, 3, 4].includes(row.d) && Number.isSafeInteger(row.n) && row.n > 0 && row.n < 1e5 && !db.has(key) && typeof row.title === "string" && typeof row.lv === "string" && [row.file, row.sha, row.geometry].every((v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v)), "曲目索引损坏");
    db.set(key, Object.freeze(row));
  }
  var pending = /* @__PURE__ */ new Map();
  window.acceptMotionData = (key, b64) => {
    const job = pending.get(key);
    if (job && job.script === document.currentScript) job.accept(b64);
  };
  function fetchLocal(item) {
    const key = item.id + ":" + item.d;
    return new Promise((resolve, reject) => {
      if (pending.has(key)) return reject(Error("已有读取请求"));
      const script = document.createElement("script");
      let done = false;
      const finish = (error, b64) => {
        if (done) return;
        done = true;
        pending.delete(key);
        clearTimeout(timer);
        script.remove();
        if (error) reject(error);
        else resolve(b64);
      };
      const timer = setTimeout(() => finish(Error("读取超时，请完整解压目录")), 18e3);
      pending.set(key, { script, accept: (b64) => finish(null, b64) });
      script.onerror = () => finish(Error("找不到对应谱面数据，请完整解压目录"));
      script.onload = () => finish(Error("数据文件编号与目录不一致"));
      script.src = "data/" + item.id + "-" + item.d + ".js";
      document.head.append(script);
    });
  }
  async function hash(buffer) {
    const key = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(key), (x2) => x2.toString(16).padStart(2, "0")).join("");
  }
  async function unpack(b64, limit) {
    requireValue(typeof b64 === "string" && b64.length < limit * 2, "压缩包损坏");
    const raw = Uint8Array.from(atob(b64), (x2) => x2.charCodeAt(0));
    const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
    const chunks = [];
    let size2 = 0;
    for (; ; ) {
      const { value: value2, done } = await reader.read();
      if (done) break;
      if ((size2 += value2.length) > limit) {
        await reader.cancel();
        throw Error("单谱容量超限");
      }
      chunks.push(value2);
    }
    return new Blob(chunks).arrayBuffer();
  }
  async function load(id, d, mode) {
    requireValue(mode === "full" || mode === "lookahead", "请选择规划模式");
    const item = db.get(id + ":" + d);
    requireValue(item && item.id === id && item.d === d, "目录中没有这张谱面");
    requireValue(window.crypto?.subtle && window.DecompressionStream, "请用新版 Chrome 或 Edge 离线打开");
    const buf = await unpack(await fetchLocal(item), 8 * 1024 * 1024);
    requireValue(await hash(buf) === item.sha, "动作文件校验失败");
    requireValue(buf.byteLength >= 20, "动作文件过短");
    const view = new DataView(buf), u = (i) => view.getUint32(i, true), n = u(12), size2 = u(16);
    requireValue(u(0) === 827147076 && u(4) === id && u(8) === d && n === item.n && size2 + 20 + 60 * n === buf.byteLength, "谱面和模型索引不匹配");
    const body = new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(buf, 20, size2));
    const pc = compileChart(body, { blindId: "ANIM_LIVE" });
    const x2 = extractNoteFeatures(pc);
    requireValue(x2.count === n && x2.notes.length === n, "特征长度异常");
    const tensors = await new Blob([x2.eventMs, x2.feats]).arrayBuffer();
    requireValue(await hash(tensors) === item.geometry, "当前谱面与预计算缓存的特征不同");
    const offset = 20 + size2 + (mode === "full" ? 0 : 30 * n);
    const predictions = x2.notes.map((note, i) => {
      const v = (j) => view.getFloat32(offset + 28 * i + j * 4, true);
      const h = v(0), finger = view.getUint8(offset + 28 * n + 2 * i), modeBits = view.getUint8(offset + 28 * n + 2 * i + 1);
      requireValue([h, v(1), v(2), v(3), v(4), v(5), v(6)].every(Number.isFinite) && h >= 0 && h <= 1 && finger <= 5, "无效的模型预测");
      return {
        noteId: note.id,
        ms: note.ms,
        hand: h > 0.5 ? "R" : "L",
        handProbs: [1 - h, h],
        row: +(v(1) > 0.5),
        traj: [v(2), v(3), v(4)],
        crown: [v(5), v(6)],
        finger,
        modeBits
      };
    });
    const durationMs = Math.max(pc.durationMs ?? 0, x2.notes.reduce((t, q) => Math.max(t, q.endMs ?? q.ms), 0));
    requireValue(Number.isFinite(durationMs) && durationMs > 0 && durationMs < 36e5, "时间轴长度异常");
    const timeline = buildContactTimeline(pc, x2.notes, {
      predictions,
      mode,
      lookaheadMs: mode === "full" ? null : 650,
      modelVersion: RELEASE,
      modelReady: true,
      sha256: meta[mode],
      count: n,
      windows: 0
    });
    return {
      durationMs,
      notes: x2.notes,
      evalPoseAt: timeline.evalPoseAt,
      model: "V3 · " + RELEASE.slice(3).toUpperCase(),
      mode,
      noteFingerMap: timeline.noteFingerMap,
      modelHash: meta[mode]
    };
  }
  window.Motion = Object.freeze({ catalog: Object.freeze([...db.values()]), load, release: RELEASE });
})();
