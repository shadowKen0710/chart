/* ============================================================
   chart.js — Canvas K 線圖引擎
   支持：蠟燭/折線/面積、MA疊加、成交量、
         十字光標、盤前盤後底紋、畫線標註、策略成交標記
   ============================================================ */

const PandaChart = (() => {
  let canvas, ctx, dpr;
  let allCandles = [];
  let candles = [];
  let viewStart = 0;
  let viewEnd = 0;
  let overlays = {
    ma: [
      { period: 5, color: '#ffb547', width: 1.3, visible: true },
      { period: 20, color: '#4d9fff', width: 1.3, visible: true },
      { period: 60, color: '#b3a9ff', width: 1.3, visible: true },
    ],
    volume: true,
  };
  let type = 'candle';
  let sym = 'AAPL';
  let tf = '1d';
  let showExt = true;          // 盤前盤後
  let drawings = [];           // 用戶畫線
  let activeTool = 'cursor';
  let mouse = { x: -1, y: -1, on: false };
  let onCrosshair = null;
  let agentMarkers = [];       // 運行中策略持倉標記：{uid,sym,name,side,entry,pnl(分),mode,tp,sl,strategy,factor}
  let tradeMarkers = [];       // 策略/復盤成交點：{uid,sym,side,mode,px,qty,barIndex,source,strategy,factor}
  let alertMarkers = [];       // 策略預警觸發點：{uid,sym,px,barIndex,strategy,detail}
  let appliedStudies = [];     // 指標中心已應用內容：主圖 / 副圖 / 信號 / 背景
  let focusedTradeSources = []; // 聚焦復盤對比時，放大指定來源並弱化其他成交點
  let focusedTradeIds = [];     // 從持倉、策略卡、日誌或預警定位的單個成交點
  let focusedAlertIds = [];     // 從策略卡或預警中心定位的預警觸發點
  let hoveredTradeIds = [];     // 鼠標懸停的成交點；重疊時可包含多筆
  let benchmarkComparison = null; // {code,name,mode,color}
  let benchmarkCandles = [];
  let markerDensity = 'standard'; // compact | standard | full
  let agentHitboxes = [];      // 徽標點擊熱區（用於點擊定位到交易面板）
  let tradeHitboxes = [];      // B/S 成交點點擊熱區（用於查看來源與成交詳情）
  let onAgentClick = null;
  let onTradeClick = null;
  let onTradeHover = null;
  let reviewRange = null;       // 區間復盤：{start,end}，使用 K 線絕對索引
  let rangeSelectMode = false;
  let rangeDrag = null;
  let onRangeSelect = null;
  let suppressRangeClick = false;

  const C = {
    up: '#4fb477', down: '#e56b78',
    upWick: '#4fb477', downWick: '#e56b78',
    grid: '#16202e', axis: '#5e6e82', text: '#94a3b8',
    ma: ['#ffb547', '#4d9fff', '#b3a9ff'],
    extPre: 'rgba(77,159,255,0.075)',
    extPost: 'rgba(179,169,255,0.07)',
    cross: '#5e6e82', bg: '#0a1019',
  };

  const pad = { l: 8, r: 64, t: 10, b: 26 };
  let volH = 0;
  let studyH = 0;

  function init(el) {
    canvas = el;
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    canvas.addEventListener('mousemove', onMove);
    canvas.addEventListener('mousedown', onRangeDown);
    window.addEventListener('mouseup', onRangeUp);
    canvas.addEventListener('mouseleave', () => { mouse.on = false; clearTradeHover(); render(); if (onCrosshair) onCrosshair(null); });
    canvas.addEventListener('click', onClick);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', () => { resetViewport(); render(); });
  }

  function resize() {
    clearTradeHover(true);
    dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    canvas.width = r.width * dpr;
    canvas.height = r.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  }

  const isLargeTimeframe = value => String(value).toLowerCase() === '1d';
  const visibleSessionCandles = () => (showExt || isLargeTimeframe(tf)) ? allCandles.slice() : allCandles.filter(c => c.session !== 'ext');

  function load(s, t) {
    clearTradeHover(true);
    sym = s; tf = t || tf;
    allCandles = PandaData.genCandles(sym, tf, 160);
    refreshBenchmarkCandles();
    candles = visibleSessionCandles();
    resetViewport();
    drawings = [];
    clearReviewRange(true);
    render();
  }

  function setType(t) {
    type = ['candle', 'line', 'area'].includes(t) ? t : 'candle';
    render();
  }
  function setTF(t) { tf = t; allCandles = PandaData.genCandles(sym, tf, 160); refreshBenchmarkCandles(); candles = visibleSessionCandles(); resetViewport(); clearReviewRange(true); render(); }
  function setExt(v) {
    const previous = candles.slice();
    showExt = Boolean(v);
    if (!allCandles.length || isLargeTimeframe(tf)) { render(); return null; }
    candles = visibleSessionCandles();
    const nextIndexByTime = new Map(candles.map((c, index) => [c.time, index]));
    const remapBarIndex = index => {
      const oldIndex = Math.max(0, Math.min(previous.length - 1, Math.round(Number(index) || 0)));
      const oldCandle = previous[oldIndex];
      if (!oldCandle || !candles.length) return 0;
      if (nextIndexByTime.has(oldCandle.time)) return nextIndexByTime.get(oldCandle.time);
      let nearest = 0;
      let distance = Infinity;
      candles.forEach((c, nextIndex) => {
        const nextDistance = Math.abs(c.time - oldCandle.time);
        if (nextDistance < distance) { distance = nextDistance; nearest = nextIndex; }
      });
      return nearest;
    };
    resetViewport();
    clearReviewRange(true);
    render();
    return remapBarIndex;
  }
  function setTool(t) { activeTool = t; dragging = null; rangeSelectMode = false; rangeDrag = null; clearTradeHover(true); }
  function setMA(arr) {
    overlays.ma = (Array.isArray(arr) ? arr : []).map((item, index) => typeof item === 'number'
      ? { period: item, color: C.ma[index % C.ma.length], width: 1.3, visible: true }
      : { ...item, period: Math.max(1, Number(item.period) || 1) });
    render();
  }
  function setAppliedStudies(list) {
    appliedStudies = Array.isArray(list) ? list.map(item => ({ ...item })) : [];
    overlays.volume = appliedStudies.some(item => item.id === 'volume' && item.visible !== false);
    render();
  }
  function setAgentMarkers(list) { agentMarkers = list || []; render(); }
  function setTradeMarkers(list) {
    tradeMarkers = list || [];
    const valid = new Set(tradeMarkers.map(m => String(m.uid)));
    if (hoveredTradeIds.some(id => !valid.has(id))) clearTradeHover(true);
    render();
  }
  function setAlertMarkers(list) { alertMarkers = list || []; render(); }
  function focusTradeMarkers(sources) { focusedTradeSources = Array.isArray(sources) ? sources : []; render(); }
  function focusTradeMarkerIds(ids) { focusedTradeIds = Array.isArray(ids) ? ids.map(String) : []; render(); }
  function focusAlertMarkerIds(ids) { focusedAlertIds = Array.isArray(ids) ? ids.map(String) : []; render(); }
  function focusBar(index, size = 52) {
    if (!candles.length) return;
    const target = Math.max(0, Math.min(candles.length - 1, Math.round(index)));
    const visible = Math.max(24, Math.min(candles.length, Math.round(size)));
    setViewport(target - Math.round(visible * .62), visible);
    render();
  }
  function refreshBenchmarkCandles() {
    benchmarkCandles = benchmarkComparison ? PandaData.genBenchmarkCandles(benchmarkComparison.code, tf, 160) : [];
  }
  function setBenchmarkComparison(config) {
    benchmarkComparison = config ? { ...config } : null;
    refreshBenchmarkCandles();
    render();
  }
  function setMarkerDensity(value) { markerDensity = ['compact', 'standard', 'full'].includes(value) ? value : 'standard'; render(); }
  function setAgentClickCb(fn) { onAgentClick = fn; }
  function setTradeClickCb(fn) { onTradeClick = fn; }
  function setTradeHoverCb(fn) { onTradeHover = fn; }
  function setRangeSelectCb(fn) { onRangeSelect = fn; }
  function setRangeSelectMode(enabled) {
    rangeSelectMode = Boolean(enabled);
    if (rangeSelectMode) activeTool = 'cursor';
    rangeDrag = null;
    clearTradeHover(true);
    if (canvas) canvas.style.cursor = rangeSelectMode ? 'col-resize' : 'crosshair';
    render();
  }
  function clearReviewRange(notify = false) {
    reviewRange = null;
    rangeDrag = null;
    rangeSelectMode = false;
    if (canvas) canvas.style.cursor = 'crosshair';
    if (notify && onRangeSelect) onRangeSelect(null);
    render();
  }

  function setReviewRange(range) {
    if (!range || !Number.isFinite(Number(range.start)) || !Number.isFinite(Number(range.end))) {
      clearReviewRange(false);
      return;
    }
    const start = Math.max(0, Math.min(candles.length - 1, Math.round(Number(range.start))));
    const end = Math.max(start, Math.min(candles.length - 1, Math.round(Number(range.end))));
    reviewRange = { start, end };
    rangeDrag = null;
    rangeSelectMode = false;
    if (canvas) canvas.style.cursor = 'crosshair';
    render();
  }

  function clearTradeHover(immediate = false) {
    if (!hoveredTradeIds.length && !immediate) return;
    hoveredTradeIds = [];
    if (onTradeHover) onTradeHover(null, { immediate });
  }

  function resetViewport() {
    viewStart = 0;
    viewEnd = candles.length;
  }

  function setViewport(start, size) {
    const total = candles.length;
    const visible = Math.max(Math.min(24, total), Math.min(total, Math.round(size)));
    viewStart = Math.max(0, Math.min(total - visible, Math.round(start)));
    viewEnd = viewStart + visible;
  }

  function onWheel(e) {
    if (!candles.length) return;
    if (rangeSelectMode) { e.preventDefault(); return; }
    e.preventDefault();
    clearTradeHover(true);
    const total = candles.length;
    const size = Math.max(1, viewEnd - viewStart);
    const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
    if (horizontal && size < total) {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const shift = Math.sign(delta) * Math.max(1, Math.round(size * Math.min(.18, Math.abs(delta) / 500)));
      setViewport(viewStart + shift, size);
      render();
      return;
    }
    const nextSize = Math.max(24, Math.min(total, Math.round(size * Math.exp(e.deltaY * .0018))));
    if (nextSize === size) return;
    const rect = canvas.getBoundingClientRect();
    const plotW = Math.max(1, rect.width - pad.l - pad.r);
    const anchor = Math.max(0, Math.min(1, (e.clientX - rect.left - pad.l) / plotW));
    const anchorIndex = viewStart + anchor * Math.max(0, size - 1);
    setViewport(anchorIndex - anchor * Math.max(0, nextSize - 1), nextSize);
    render();
  }

  function dims() {
    const r = canvas.getBoundingClientRect();
    const w = r.width, h = r.height;
    const hasSubplot = appliedStudies.some(item => item.visible !== false && (item.appliedMode || item.display) === 'sub' && item.id !== 'volume');
    studyH = hasSubplot ? Math.max(76, (h - pad.t - pad.b) * 0.17) : 0;
    volH = overlays.volume ? (h - pad.t - pad.b) * 0.18 : 0;
    const priceH = h - pad.t - pad.b - volH - studyH - (volH ? 8 : 0) - (studyH ? 8 : 0);
    const studyTop = pad.t + priceH + 8;
    const volTop = studyTop + studyH + (studyH ? 8 : 0);
    return { w, h, priceH, studyTop, volTop };
  }

  function axisTimeLabel(timestamp, timeframe, span) {
    const d = new Date(timestamp);
    const yy = String(d.getFullYear()).slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    if (String(timeframe).toLowerCase() === '1d') return `${yy}/${mm}/${dd}`;
    if (span >= 24 * 60 * 60 * 1000) return `${mm}/${dd} ${hh}:${min}`;
    return `${hh}:${min}`;
  }

  function render() {
    if (!ctx) return;
    const { w, h, priceH, studyTop, volTop } = dims();
    ctx.clearRect(0, 0, w, h);
    if (!candles.length) return;
    if (!viewEnd || viewEnd > candles.length || viewStart >= viewEnd) resetViewport();
    const fullData = candles;
    const data = fullData.slice(viewStart, viewEnd);

    const plotW = w - pad.l - pad.r;
    let hi = -Infinity, lo = Infinity;
    data.forEach(c => { hi = Math.max(hi, c.high); lo = Math.min(lo, c.low); });
    const showMA = appliedStudies.some(item => item.id === 'ma' && item.visible !== false);
    const maSeries = showMA ? overlays.ma.filter(item => item.visible !== false).map(item => ({
      ...item,
      values: PandaData.sma(fullData, item.period).slice(viewStart, viewEnd),
    })) : [];
    maSeries.forEach(item => item.values.forEach(v => { if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }));
    tradeMarkers.filter(m => m.sym === sym && (m.barIndex == null || (m.barIndex >= viewStart && m.barIndex < viewEnd))).forEach(m => { if (Number.isFinite(Number(m.px))) { hi = Math.max(hi, Number(m.px)); lo = Math.min(lo, Number(m.px)); } });
    alertMarkers.filter(m => m.sym === sym && (m.barIndex == null || (m.barIndex >= viewStart && m.barIndex < viewEnd))).forEach(m => { if (Number.isFinite(Number(m.px))) { hi = Math.max(hi, Number(m.px)); lo = Math.min(lo, Number(m.px)); } });
    agentMarkers.filter(m => m.sym === sym).forEach(m => [m.entry, m.tp, m.sl].forEach(price => { if (Number.isFinite(Number(price))) { hi = Math.max(hi, Number(price)); lo = Math.min(lo, Number(price)); } }));
    const range = (hi - lo) || 1;
    hi += range * 0.06; lo -= range * 0.06;

    const n = data.length;
    const cw = plotW / n;
    const bw = Math.max(1.5, cw * 0.62);
    const x = i => pad.l + i * cw + cw / 2;
    const y = p => pad.t + (hi - p) / (hi - lo) * priceH;
    let maxVol = 0; data.forEach(c => maxVol = Math.max(maxVol, c.volume));
    const vy = v => volTop + (1 - v / maxVol) * volH;

    // 延長時段開啟時以連續區間和文字標註區分盤前/盤後；大週期不繪製底紋
    const showExtTexture = showExt && !isLargeTimeframe(tf);
    if (showExtTexture) {
      data.forEach((c, i) => {
        if (c.session !== 'ext') return;
        ctx.fillStyle = c.extType === 'post' ? C.extPost : C.extPre;
        ctx.fillRect(pad.l + i * cw, pad.t, cw, priceH + 8 + volH);
        const previousCandle = data[i - 1];
        if (!previousCandle || previousCandle.session !== 'ext' || previousCandle.extType !== c.extType) {
          ctx.fillStyle = c.extType === 'post' ? 'rgba(202,193,255,.78)' : 'rgba(132,189,255,.78)';
          ctx.font = '9px sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(c.extType === 'post' ? '盤後' : '盤前', pad.l + i * cw + 4, pad.t + 13);
        }
      });
    }
    drawAppliedBackgrounds(data, x, cw, priceH);

    // 網格 + 價格軸
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    ctx.fillStyle = C.text; ctx.font = '10px ui-monospace, monospace'; ctx.textAlign = 'left';
    const gridN = 6;
    for (let i = 0; i <= gridN; i++) {
      const py = pad.t + priceH / gridN * i;
      ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(w - pad.r, py); ctx.stroke();
      const val = hi - (hi - lo) / gridN * i;
      ctx.fillText(val.toFixed(2), w - pad.r + 5, py + 3);
    }
    // 時間軸：按 K 線時間戳等距取樣，首尾日期固定顯示且保持遞增
    const timeSpan = (data[n - 1].time || 0) - (data[0].time || 0);
    const tickCount = Math.max(4, Math.min(7, Math.floor(plotW / 115)));
    for (let k = 0; k < tickCount; k++) {
      const i = Math.round(k * (n - 1) / (tickCount - 1));
      const tx = k === 0 ? pad.l : k === tickCount - 1 ? w - pad.r : x(i);
      ctx.strokeStyle = C.grid;
      ctx.beginPath(); ctx.moveTo(x(i), pad.t); ctx.lineTo(x(i), h - pad.b); ctx.stroke();
      ctx.fillStyle = C.text; ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = k === 0 ? 'left' : k === tickCount - 1 ? 'right' : 'center';
      ctx.fillText(axisTimeLabel(data[i].time, tf, timeSpan), tx, h - pad.b + 16);
    }

    // 現價線
    if (viewEnd === candles.length) {
      const lastC = data[n - 1];
      const lastY = y(lastC.close);
      ctx.setLineDash([4, 4]); ctx.strokeStyle = lastC.close >= lastC.open ? C.up : C.down; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, lastY); ctx.lineTo(w - pad.r, lastY); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = lastC.close >= lastC.open ? C.up : C.down;
      ctx.fillRect(w - pad.r, lastY - 8, pad.r, 16);
      ctx.fillStyle = '#04130f'; ctx.textAlign = 'left'; ctx.font = 'bold 10px ui-monospace';
      ctx.fillText(lastC.close.toFixed(2), w - pad.r + 5, lastY + 3);
    }

    // 主圖渲染
    if (type === 'line' || type === 'area') {
      drawPriceSeries(data, x, y, type, priceH);
    } else {
      data.forEach((c, i) => {
        const up = c.close >= c.open;
        const col = up ? C.up : C.down;
        const xc = x(i);
        ctx.save();
        if (c.session === 'ext') ctx.globalAlpha = .76;
        ctx.strokeStyle = col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(xc, y(c.high)); ctx.lineTo(xc, y(c.low)); ctx.stroke();
        const yo = y(c.open), yclo = y(c.close);
        const top = Math.min(yo, yclo), hgt = Math.max(1, Math.abs(yo - yclo));
        ctx.fillStyle = col; ctx.fillRect(xc - bw / 2, top, bw, hgt);
        ctx.restore();
      });
    }

    // MA 均線
    maSeries.forEach((item, idx) => {
      ctx.strokeStyle = item.color || C.ma[idx % C.ma.length]; ctx.lineWidth = Number(item.width) || 1.3; ctx.beginPath();
      let started = false;
      item.values.forEach((v, i) => { if (v == null) return; const px = x(i), py = y(v); if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py); });
      ctx.stroke();
    });
    drawAppliedMainStudies(fullData, x, y);

    drawBenchmarkComparison(data, x, priceH, w);
    drawAppliedSubStudies(fullData, x, studyTop, studyH, w);

    // 成交量
    if (overlays.volume) {
      data.forEach((c, i) => {
        ctx.fillStyle = c.close >= c.open ? `rgba(79,180,119,${c.session === 'ext' ? '.26' : '.45'})` : `rgba(229,107,120,${c.session === 'ext' ? '.26' : '.45'})`;
        const vh = volTop + volH - vy(c.volume);
        ctx.fillRect(x(i) - bw / 2, vy(c.volume), bw, vh);
      });
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(pad.l, volTop); ctx.lineTo(w - pad.r, volTop); ctx.stroke();
    }

    drawReviewRange(x, cw, w, h, viewStart, viewEnd);

    drawAppliedSignals(data, x, y);

    // 手動 / 策略成交點
    drawTradeMarkers(x, y, n, viewStart, viewEnd, pad.t + priceH);

    // 運行中策略持倉標記
    drawAgentMarkers(x, y, w);

    // 策略預警觸發點（置於持倉線之上，確保定位後可見）
    drawAlertMarkers(x, y, viewStart, viewEnd, w, h);

    // 用戶畫線
    drawDrawings(x, y, { hi, lo, priceH, cw });

    // 十字光標
    if (mouse.on) drawCrosshair(x, y, data, hi, lo, plotW, cw, w, h, priceH);
  }

  function activeAppliedStudies(mode) {
    return appliedStudies.filter(item => item.visible !== false && (item.appliedMode || item.display) === mode);
  }

  function appliedStudyColor(study) {
    if (study && typeof study === 'object' && study.color) return study.color;
    const id = study && typeof study === 'object' ? study.id : study;
    const palette = ['#4d9fff', '#b3a9ff', '#ffb547', '#4fb477', '#e58aa0', '#55c2a3'];
    return palette[String(id).split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];
  }

  function colorWithAlpha(color, alpha) {
    const hex = String(color || '').replace('#', '');
    if (/^[0-9a-f]{6}$/i.test(hex)) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${alpha})`;
    }
    return color || `rgba(77,159,255,${alpha})`;
  }

  function emaValues(data, period) {
    const multiplier = 2 / (period + 1);
    let previous = data[0] ? data[0].close : 0;
    return data.map((c, index) => {
      previous = index ? c.close * multiplier + previous * (1 - multiplier) : previous;
      return previous;
    });
  }

  function drawSeries(values, x, y, color, width = 1.5, dash = []) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let started = false;
    values.forEach((value, index) => {
      if (!Number.isFinite(value)) return;
      if (!started) { ctx.moveTo(x(index), y(value)); started = true; }
      else ctx.lineTo(x(index), y(value));
    });
    if (started) ctx.stroke();
    ctx.restore();
  }

  function drawAppliedMainStudies(fullData, x, y) {
    const studies = activeAppliedStudies('main').filter(item => item.id !== 'ma');
    if (!studies.length) return;
    studies.forEach(study => {
      const color = appliedStudyColor(study);
      const width = Number(study.width) || 1.6;
      if (study.id === 'ema') {
        drawSeries(emaValues(fullData, 20).slice(viewStart, viewEnd), x, y, color, width);
        return;
      }
      if (study.id === 'boll') {
        const mid = PandaData.sma(fullData, 20);
        const upper = mid.map((value, index) => {
          if (value == null || index < 19) return NaN;
          const variance = fullData.slice(index - 19, index + 1).reduce((sum, c) => sum + Math.pow(c.close - value, 2), 0) / 20;
          return value + Math.sqrt(variance) * 2;
        });
        const lower = mid.map((value, index) => Number.isFinite(upper[index]) ? value - (upper[index] - value) : NaN);
        drawSeries(upper.slice(viewStart, viewEnd), x, y, color, 1.1, [4, 3]);
        drawSeries(lower.slice(viewStart, viewEnd), x, y, color, 1.1, [4, 3]);
        drawSeries(mid.slice(viewStart, viewEnd), x, y, 'rgba(179,169,255,.72)', 1);
        return;
      }
      if (study.id === 'vwap' || study.id === 'my_hk_vwap_deviation') {
        let cumulativeValue = 0, cumulativeVolume = 0;
        const values = fullData.map(c => {
          cumulativeValue += ((c.high + c.low + c.close) / 3) * c.volume;
          cumulativeVolume += c.volume;
          return cumulativeValue / Math.max(1, cumulativeVolume);
        });
        drawSeries(values.slice(viewStart, viewEnd), x, y, color, 1.8);
        return;
      }
      if (study.id === 'pivot') {
        const visible = fullData.slice(viewStart, viewEnd);
        const pivot = visible.reduce((sum, c) => sum + (c.high + c.low + c.close) / 3, 0) / Math.max(1, visible.length);
        drawSeries(visible.map(() => pivot), x, y, color, 1.2, [5, 3]);
        return;
      }
      const base = emaValues(fullData, study.id === 'supertrend' ? 12 : 18).slice(viewStart, viewEnd);
      drawSeries(base, x, y, color, width, study.id === 'my_opening_range' ? [5, 3] : []);
    });
  }

  function drawAppliedBackgrounds(data, x, cw, priceH) {
    const studies = activeAppliedStudies('background');
    if (!studies.length) return;
    studies.forEach(study => {
      const color = appliedStudyColor(study);
      data.forEach((c, index) => {
        const strength = Math.sin((viewStart + index + study.id.length) * .18);
        if (strength < .12) return;
        ctx.fillStyle = colorWithAlpha(color, .025 + strength * .045);
        ctx.fillRect(x(index) - cw / 2, pad.t, cw + .5, priceH);
      });
    });
  }

  function studyCurveValues(study, data) {
    if (study.id === 'rsi') {
      return data.map((c, index) => {
        if (!index) return 50;
        const start = Math.max(1, index - 13);
        let gains = 0, losses = 0;
        for (let i = start; i <= index; i++) {
          const change = data[i].close - data[i - 1].close;
          change >= 0 ? gains += change : losses -= change;
        }
        return losses ? 100 - 100 / (1 + gains / losses) : 76;
      });
    }
    if (study.id === 'macd') {
      const fast = emaValues(data, 12), slow = emaValues(data, 26);
      return fast.map((value, index) => 50 + (value - slow[index]) / Math.max(.001, data[index].close) * 850);
    }
    if (study.id === 'atr') {
      return data.map((c, index) => 35 + Math.min(55, (c.high - c.low) / Math.max(.001, c.close) * 1200 + Math.sin(index * .25) * 8));
    }
    return data.map((c, index) => 50 + Math.sin((index + study.id.length) * .22) * 24 + Math.cos(index * .07) * 8);
  }

  function drawAppliedSubStudies(fullData, x, top, height, w) {
    const studies = activeAppliedStudies('sub').filter(item => item.id !== 'volume');
    if (!studies.length || height <= 0) return;
    ctx.save();
    ctx.fillStyle = 'rgba(8,14,23,.72)';
    ctx.fillRect(pad.l, top, w - pad.l - pad.r, height);
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    [0, .5, 1].forEach(ratio => {
      const py = top + ratio * height;
      ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(w - pad.r, py); ctx.stroke();
    });
    studies.slice(0, 3).forEach((study, index) => {
      const values = studyCurveValues(study, fullData).slice(viewStart, viewEnd);
      const color = study.color || ['#e58aa0', '#b3a9ff', '#4d9fff'][index];
      const panelY = value => top + (100 - Math.max(0, Math.min(100, value))) / 100 * height;
      drawSeries(values, x, panelY, color, index ? 1.35 : 1.8);
      ctx.fillStyle = color;
      ctx.font = '9px ui-monospace, monospace';
      ctx.textAlign = 'left';
      const shortName = study.name.length > 10 ? `${study.name.slice(0, 10)}…` : study.name;
      ctx.fillText(`${shortName} ${Math.round(values[values.length - 1] || 0)}`, pad.l + 6, top + 12 + index * 12);
    });
    ctx.fillStyle = C.axis;
    ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('100', w - pad.r + 5, top + 4);
    ctx.fillText('50', w - pad.r + 5, top + height / 2 + 3);
    ctx.fillText('0', w - pad.r + 5, top + height);
    ctx.restore();
  }

  function drawAppliedSignals(data, x, y) {
    const studies = activeAppliedStudies('signal');
    if (!studies.length) return;
    studies.forEach((study, studyIndex) => {
      const color = appliedStudyColor(study);
      const interval = Math.max(18, 31 - studyIndex * 3);
      for (let index = 12 + studyIndex * 5; index < data.length; index += interval) {
        const candle = data[index];
        const buy = ((index / interval) | 0) % 2 === 0;
        const px = x(index), py = y(buy ? candle.low : candle.high) + (buy ? 12 : -12);
        ctx.save();
        ctx.translate(px, py);
        ctx.fillStyle = 'rgba(10,16,25,.94)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = color; ctx.font = 'bold 7px ui-monospace'; ctx.textAlign = 'center'; ctx.fillText(buy ? 'B' : 'S', 0, 2.5);
        ctx.restore();
      }
    });
  }

  function drawBenchmarkComparison(currentData, x, priceH, w) {
    if (!benchmarkComparison || !benchmarkCandles.length || !currentData.length) return;
    const byTime = new Map(benchmarkCandles.map(item => [item.time, item]));
    const pairs = currentData.map((c, index) => {
      const benchmark = byTime.get(c.time) || benchmarkCandles[Math.min(benchmarkCandles.length - 1, viewStart + index)];
      return benchmark && benchmark.close ? { current: c.close, benchmark: benchmark.close } : null;
    }).filter(Boolean);
    if (pairs.length < 2) return;
    const ratios = pairs.map(item => item.current / item.benchmark);
    const base = ratios[0] || 1;
    const values = benchmarkComparison.mode === 'ratio'
      ? ratios
      : ratios.map(value => (value / base - 1) * 100);
    const baseline = benchmarkComparison.mode === 'ratio' ? base : 0;
    let min = Math.min(baseline, ...values), max = Math.max(baseline, ...values);
    const span = Math.max(Math.abs(max - min), benchmarkComparison.mode === 'ratio' ? Math.abs(base) * .012 : .8);
    min -= span * .16; max += span * .16;
    const compareY = value => pad.t + (max - value) / Math.max(.000001, max - min) * priceH;
    const baselineY = compareY(baseline);
    const color = benchmarkComparison.color || '#6ea8fe';

    ctx.save();
    ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(148,163,184,.36)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, baselineY); ctx.lineTo(w - pad.r, baselineY); ctx.stroke(); ctx.setLineDash([]);

    ctx.beginPath();
    values.forEach((value, index) => index ? ctx.lineTo(x(index), compareY(value)) : ctx.moveTo(x(index), compareY(value)));
    ctx.strokeStyle = color; ctx.lineWidth = Number(benchmarkComparison.width) || 2.1; ctx.shadowColor = color; ctx.shadowBlur = 5; ctx.stroke();
    ctx.shadowBlur = 0;

    const last = values[values.length - 1];
    const lastY = compareY(last);
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x(values.length - 1), lastY, 3.2, 0, Math.PI * 2); ctx.fill();
    const labels = [];
    if (benchmarkComparison.showValue !== false) labels.push(benchmarkComparison.mode === 'ratio' ? last.toFixed(5) : `${last >= 0 ? '+' : ''}${last.toFixed(2)}%`);
    if (benchmarkComparison.showPrice) labels.push(`${pairs[pairs.length - 1].benchmark.toFixed(2)}`);
    if (!labels.length) { ctx.restore(); return; }
    const valueLabel = labels.join(' · ');
    ctx.font = 'bold 10px ui-monospace, monospace';
    const valueWidth = ctx.measureText(valueLabel).width;
    const valueX = w - pad.r - valueWidth - 17;
    ctx.fillStyle = 'rgba(10,16,25,.92)'; roundRect(valueX, Math.max(pad.t + 34, Math.min(lastY - 10, pad.t + priceH - 22)), valueWidth + 14, 20, 5); ctx.fill();
    ctx.strokeStyle = color; roundRect(valueX, Math.max(pad.t + 34, Math.min(lastY - 10, pad.t + priceH - 22)), valueWidth + 14, 20, 5); ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = 'left';
    ctx.fillText(valueLabel, valueX + 7, Math.max(pad.t + 47, Math.min(lastY + 3, pad.t + priceH - 9)));
    ctx.restore();
  }

  function markerLabel(text, px, py, color) {
    ctx.font = '10px sans-serif';
    const tw = ctx.measureText(text).width;
    const bx = Math.max(pad.l + 3, Math.min(px - tw / 2 - 8, canvas.getBoundingClientRect().width - pad.r - tw - 18));
    ctx.fillStyle = 'rgba(10,16,25,.9)'; roundRect(bx, py - 18, tw + 16, 16, 5); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 1; roundRect(bx, py - 18, tw + 16, 16, 5); ctx.stroke();
    ctx.fillStyle = '#e6edf3'; ctx.textAlign = 'left';
    ctx.fillText(text, bx + 8, py - 6);
  }

  function regularPolygon(cx, cy, radius, sides, rotation = -Math.PI / 2) {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const angle = rotation + i * Math.PI * 2 / sides;
      const px = cx + Math.cos(angle) * radius;
      const py = cy + Math.sin(angle) * radius;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.closePath();
  }

  function drawReviewRange(x, cw, w, h, start, end) {
    const selected = rangeDrag || reviewRange;
    if (!selected) return;
    const rangeStart = Math.max(start, Math.min(selected.start, selected.end));
    const rangeEnd = Math.min(end - 1, Math.max(selected.start, selected.end));
    if (rangeStart > rangeEnd) return;
    const left = Math.max(pad.l, x(rangeStart - start) - cw / 2);
    const right = Math.min(w - pad.r, x(rangeEnd - start) + cw / 2);
    ctx.save();
    ctx.fillStyle = 'rgba(95,135,207,.08)';
    ctx.fillRect(left, pad.t, Math.max(1, right - left), h - pad.t - pad.b);
    ctx.strokeStyle = 'rgba(95,135,207,.78)'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    [left, right].forEach(px => { ctx.beginPath(); ctx.moveTo(px, pad.t); ctx.lineTo(px, h - pad.b); ctx.stroke(); });
    ctx.setLineDash([]); ctx.fillStyle = 'rgba(151,182,232,.95)'; ctx.font = '9px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(rangeSelectMode ? '選擇復盤區間' : '復盤區間', left + 5, pad.t + 13);
    ctx.restore();
  }

  function drawTradeMarkers(x, y, n, start, end, priceBottom) {
    tradeHitboxes = [];
    const list = tradeMarkers.filter(m => m.sym === sym);
    const hasFocus = focusedTradeSources.length > 0 || focusedTradeIds.length > 0;
    const hasHover = hoveredTradeIds.length > 0;
    const visibleSpan = end - start;
    const splitThreshold = markerDensity === 'compact' ? 38 : markerDensity === 'full' ? 105 : 62;
    const fillGroups = new Map();
    list.forEach(marker => {
      if (marker.source === 'order-process' || marker.source === 'strategy-history' || marker.source === 'strategy-signal') return;
      const barIndex = marker.barIndex == null ? candles.length - 1 : marker.barIndex;
      const key = `${barIndex}:${marker.side === 'sell' ? 'sell' : 'buy'}`;
      if (!fillGroups.has(key)) fillGroups.set(key, []);
      fillGroups.get(key).push(marker);
    });
    list.forEach((m, k) => {
      const absoluteIndex = m.barIndex == null ? candles.length - 1 : m.barIndex;
      if (absoluteIndex < start || absoluteIndex >= end) return;
      const idx = absoluteIndex - start;
      const buy = m.side !== 'sell';
      const groupKey = `${absoluteIndex}:${buy ? 'buy' : 'sell'}`;
      const fillGroup = fillGroups.get(groupKey) || [m];
      const clustered = fillGroup.length > 1 && visibleSpan > splitThreshold && m.source !== 'order-process' && m.source !== 'strategy-history' && m.source !== 'strategy-signal';
      if (clustered && fillGroup[0] !== m) return;
      const groupIndex = fillGroup.indexOf(m);
      const groupOffset = !clustered && fillGroup.length > 1 ? (groupIndex - (fillGroup.length - 1) / 2) * 12 : 0;
      const px = x(idx) + groupOffset + (fillGroup.length === 1 ? (k % 3 - 1) * 5 : 0);
      const signalPy = y(m.px);
      const candle = candles[absoluteIndex];
      const candleEdge = candle ? y(buy ? candle.low : candle.high) : signalPy;
      const py = buy
        ? Math.min(priceBottom - 8, candleEdge + 17)
        : Math.max(pad.t + 8, candleEdge - 17);
      const live = m.mode === 'live';
      const clusterIds = clustered ? fillGroup.map(item => String(item.uid)) : [String(m.uid)];
      const focused = !hasFocus || focusedTradeSources.includes(m.source) || clusterIds.some(id => focusedTradeIds.includes(id));
      const hovered = clusterIds.some(id => hoveredTradeIds.includes(id));
      const emphasized = hovered || (!hasHover && hasFocus && focused);
      const review = m.source === 'review-old' || m.source === 'review-new';
      const historical = m.source === 'strategy-history';
      const signal = m.source === 'strategy-signal';
      const process = m.source === 'order-process';
      const col = process ? (m.processStatus === 'rejected' ? '#e56b78' : '#d6a45f') : signal ? '#6f9de8' : historical ? '#b3a9ff' : m.source === 'review-old' ? '#94a3b8' : live ? '#d58b56' : '#8b78e6';
      const densityScale = markerDensity === 'compact' ? .86 : markerDensity === 'full' ? 1.08 : 1;
      const markerW = (emphasized ? 9 : 7) * densityScale;
      const markerH = (emphasized ? 14 : 11) * densityScale;
      ctx.save();
      if (hasHover && !hovered) ctx.globalAlpha = .35;
      else if (hasFocus && !focused) ctx.globalAlpha = .2;
      ctx.strokeStyle = signal ? 'rgba(111,157,232,.76)' : historical ? 'rgba(179,169,255,.68)' : buy ? 'rgba(79,180,119,.62)' : 'rgba(229,107,120,.62)';
      ctx.lineWidth = 1;
      ctx.setLineDash(signal ? [4, 3] : historical ? [3, 3] : [2, 2]);
      ctx.beginPath();
      ctx.moveTo(px, signalPy);
      ctx.lineTo(px, py + (buy ? -7 : 7));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = signal ? '#86adeb' : historical ? '#b3a9ff' : buy ? '#4fb477' : '#e56b78';
      ctx.beginPath(); ctx.arc(px, signalPy, 2.2, 0, Math.PI * 2); ctx.fill();
      if (clustered) {
        const size = markerW + 2;
        [2, 1, 0].forEach(layer => {
          const ox = layer * 2.4;
          const oy = buy ? layer * 1.7 : -layer * 1.7;
          ctx.fillStyle = buy ? '#4fb477' : '#e56b78';
          ctx.beginPath();
          if (buy) {
            ctx.moveTo(px + ox, py - size + oy); ctx.lineTo(px - size + ox, py + size * .68 + oy); ctx.lineTo(px + size + ox, py + size * .68 + oy);
          } else {
            ctx.moveTo(px + ox, py + size + oy); ctx.lineTo(px - size + ox, py - size * .68 + oy); ctx.lineTo(px + size + ox, py - size * .68 + oy);
          }
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = col; ctx.lineWidth = layer ? 1 : 1.5; ctx.stroke();
        });
        const badgeX = px + size + 4;
        const badgeY = py - size - 2;
        ctx.fillStyle = '#dce7f5'; ctx.beginPath(); ctx.arc(badgeX, badgeY, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#101824'; ctx.font = 'bold 8px ui-monospace, monospace'; ctx.textAlign = 'center';
        ctx.fillText(String(fillGroup.length), badgeX, badgeY + 2.8);
        tradeHitboxes.push({ uid: m.uid, uids: clusterIds, cx: px, cy: py, x: px - size - 8, y: py - size - 12, w: size * 2 + 28, h: size * 2 + 24 });
        ctx.restore();
        return;
      }
      if (process) {
        const size = emphasized ? 10 : 8;
        if (emphasized) { ctx.fillStyle = 'rgba(255,181,71,.13)'; ctx.beginPath(); ctx.arc(px, py, 16, 0, Math.PI * 2); ctx.fill(); }
        ctx.fillStyle = m.processStatus === 'rejected' ? 'rgba(229,107,120,.92)' : 'rgba(214,164,95,.92)';
        ctx.fillRect(px - size, py - size, size * 2, size * 2);
        ctx.strokeStyle = '#fff0d5'; ctx.lineWidth = 1.2; ctx.strokeRect(px - size, py - size, size * 2, size * 2);
        ctx.fillStyle = '#171006'; ctx.font = `bold ${emphasized ? 9 : 8}px sans-serif`; ctx.textAlign = 'center';
        ctx.fillText(m.processStatus === 'rejected' ? '×' : m.processStatus === 'partial' ? 'P' : 'O', px, py + 3);
        tradeHitboxes.push({ uid: m.uid, cx: px, cy: py, x: px - size - 6, y: py - size - 6, w: size * 2 + 12, h: size * 2 + 12 });
        ctx.restore();
        return;
      }
      if (signal) {
        const radius = emphasized ? 11 : 9;
        if (emphasized) {
          ctx.fillStyle = 'rgba(95,135,207,.16)';
          ctx.beginPath(); ctx.arc(px, py, 18, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = 'rgba(54,92,151,.92)';
        regularPolygon(px, py, radius, 4, 0); ctx.fill();
        ctx.strokeStyle = '#c8ddff'; ctx.lineWidth = emphasized ? 1.8 : 1.2;
        regularPolygon(px, py, radius, 4, 0); ctx.stroke();
        ctx.fillStyle = '#f0f6ff'; ctx.font = `bold ${emphasized ? 11 : 9}px sans-serif`; ctx.textAlign = 'center';
        ctx.fillText(buy ? '↑' : '↓', px, py + 3.5);
        tradeHitboxes.push({ uid: m.uid, cx: px, cy: py, x: px - radius - 7, y: py - radius - 7, w: radius * 2 + 14, h: radius * 2 + 14 });
        ctx.restore();
        return;
      }
      if (historical) {
        const radius = emphasized ? 11 : 9;
        if (emphasized) {
          ctx.fillStyle = 'rgba(123,108,246,.15)';
          ctx.beginPath(); ctx.arc(px, py, 18, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = 'rgba(87,72,172,.72)';
        ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(214,207,255,.92)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(px, py, radius, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([3, 2]);
        ctx.strokeStyle = col; ctx.lineWidth = emphasized ? 2 : 1.4;
        ctx.beginPath(); ctx.arc(px, py, radius + 3, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = buy ? '#6ef0c9' : '#ff92a0';
        ctx.font = `bold ${emphasized ? 10 : 9}px sans-serif`; ctx.textAlign = 'center';
        ctx.fillText(buy ? 'B' : 'S', px, py + 3);
        tradeHitboxes.push({ uid: m.uid, cx: px, cy: py, x: px - radius - 7, y: py - radius - 7, w: radius * 2 + 14, h: radius * 2 + 14 });
        ctx.restore();
        return;
      }
      if (emphasized) {
        ctx.fillStyle = review ? (m.source === 'review-new' ? 'rgba(139,120,230,.2)' : 'rgba(148,163,184,.16)') : 'rgba(95,135,207,.16)';
        ctx.beginPath(); ctx.arc(px, py, 17, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = col; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(px, py, 14, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = buy ? '#4fb477' : '#e56b78';
      ctx.beginPath();
      if (buy) {
        ctx.moveTo(px, py - markerH); ctx.lineTo(px - markerW, py + markerW * .7); ctx.lineTo(px + markerW, py + markerW * .7);
      } else {
        ctx.moveTo(px, py + markerH); ctx.lineTo(px - markerW, py - markerW * .7); ctx.lineTo(px + markerW, py - markerW * .7);
      }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = hasFocus && focused ? 2.2 : 1.4; ctx.stroke();
      ctx.fillStyle = '#0a1019'; ctx.font = `bold ${emphasized ? 8 : 7}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText(buy ? 'B' : 'S', px, py + 2.8);
      tradeHitboxes.push({ uid: m.uid, cx: px, cy: py, x: px - markerW - 5, y: py - markerH - 5, w: markerW * 2 + 10, h: markerH * 2 + 10 });
      ctx.restore();
    });
  }

  function drawAlertMarkers(x, y, start, end, w, h) {
    const list = alertMarkers.filter(m => m.sym === sym);
    const hasFocus = focusedAlertIds.length > 0;
    list.forEach(m => {
      const absoluteIndex = m.barIndex == null ? candles.length - 1 : m.barIndex;
      if (absoluteIndex < start || absoluteIndex >= end) return;
      const focused = !hasFocus || focusedAlertIds.includes(String(m.uid));
      const px = x(absoluteIndex - start);
      const py = y(Number(m.px));
      const densityScale = markerDensity === 'compact' ? .84 : markerDensity === 'full' ? 1.08 : 1;
      const radius = (focused ? 16 : 11) * densityScale;
      ctx.save();
      if (hasFocus && !focused) ctx.globalAlpha = .18;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = focused ? 'rgba(229,107,120,.92)' : 'rgba(229,107,120,.5)';
      ctx.lineWidth = focused ? 1.35 : 1;
      ctx.beginPath(); ctx.moveTo(px, pad.t); ctx.lineTo(px, h - pad.b); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(w - pad.r, py); ctx.stroke();
      ctx.setLineDash([]);
      if (focused) {
        ctx.fillStyle = 'rgba(229,107,120,.14)'; ctx.beginPath(); ctx.arc(px, py, 23, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(229,107,120,.46)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px, py, 20, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = '#e56b78'; regularPolygon(px, py, radius, 8); ctx.fill();
      ctx.strokeStyle = '#ffd1d6'; ctx.lineWidth = focused ? 2 : 1.2; regularPolygon(px, py, radius, 8); ctx.stroke();
      ctx.fillStyle = '#18070a'; ctx.font = `bold ${focused ? 13 : 10}px sans-serif`; ctx.textAlign = 'center';
      ctx.fillText('!', px, py + (focused ? 4.5 : 3.5));
      if ((hasFocus && focused) || markerDensity === 'full' || m.demo) {
        const label = `${m.demo ? '嚴重異常' : '策略預警'} · ${m.strategy || sym} · ${Number(m.px).toFixed(2)}`;
        markerLabel(label, px, Math.max(pad.t + 22, py - 23), '#e56b78');
      }
      ctx.restore();
    });
  }

  function roundRect(x0, y0, w0, h0, r) {
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.arcTo(x0 + w0, y0, x0 + w0, y0 + h0, r);
    ctx.arcTo(x0 + w0, y0 + h0, x0, y0 + h0, r);
    ctx.arcTo(x0, y0 + h0, x0, y0, r);
    ctx.arcTo(x0, y0, x0 + w0, y0, r);
    ctx.closePath();
  }

  // 在 K 線上疊加運行中 AI Agent 的入場線 + 移動止盈止損區 + 持倉徽標 + 實時盈虧（僅當前標的）
  function drawAgentMarkers(x, y, w) {
    agentHitboxes = [];
    const list = agentMarkers.filter(m => m.sym === sym);
    const xr = w - pad.r;
    list.forEach((m, k) => {
      const py = y(m.entry);
      const live = m.mode === 'live';
      const col = live ? '#ff8a3d' : '#7b6cf6';   // 實盤橙、模擬紫，與 AI 色系區分

      // 移動止盈 / 止損可視區間
      if (m.tp && m.sl) {
        const yTp = y(m.tp), ySl = y(m.sl);
        ctx.fillStyle = 'rgba(79,180,119,.06)'; ctx.fillRect(pad.l, yTp, xr - pad.l, py - yTp);
        ctx.fillStyle = 'rgba(229,107,120,.06)'; ctx.fillRect(pad.l, py, xr - pad.l, ySl - py);
        ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(79,180,119,.65)'; ctx.beginPath(); ctx.moveTo(pad.l, yTp); ctx.lineTo(xr, yTp); ctx.stroke();
        ctx.strokeStyle = 'rgba(229,107,120,.65)'; ctx.beginPath(); ctx.moveTo(pad.l, ySl); ctx.lineTo(xr, ySl); ctx.stroke();
        ctx.setLineDash([]);
        ctx.textAlign = 'right'; ctx.font = '9px ui-monospace, monospace';
        ctx.fillStyle = '#4fb477'; ctx.fillText('止盈 ' + m.tp.toFixed(2), xr - 6, yTp - 3);
        ctx.fillStyle = '#e56b78'; ctx.fillText('移動止損 ' + m.sl.toFixed(2), xr - 6, ySl + 11);
      }

      // 入場虛線
      ctx.setLineDash([6, 4]); ctx.lineWidth = 1.2; ctx.strokeStyle = col;
      ctx.beginPath(); ctx.moveTo(pad.l, py); ctx.lineTo(w - pad.r, py); ctx.stroke(); ctx.setLineDash([]);
      // 右側入場價標籤
      ctx.fillStyle = col; ctx.fillRect(w - pad.r, py - 7, pad.r, 14);
      ctx.fillStyle = '#150a02'; ctx.font = 'bold 9px ui-monospace, monospace'; ctx.textAlign = 'left';
      ctx.fillText(m.entry.toFixed(2), w - pad.r + 4, py + 3);
      // 左側徽標：模式·名稱 方向 + 實時盈虧（多標的時縱向錯位）
      const dir = m.side === 'sell' ? '空' : '多';
      const label = `${live ? '實盤' : '模擬'}·${m.strategy || m.name} ${dir}`;
      const pnlTxt = (m.pnl >= 0 ? '+$' : '-$') + (Math.abs(m.pnl) / 100).toFixed(0);
      ctx.font = '10px sans-serif';
      const tw = ctx.measureText(label).width;
      ctx.font = 'bold 10px ui-monospace, monospace';
      const pw = ctx.measureText(pnlTxt).width;
      const bw2 = 20 + tw + 8 + pw + 9;
      const showFactorDetail = Boolean(m.factor) && markerDensity !== 'compact';
      const bh2 = showFactorDetail ? 32 : 18;
      const bx = pad.l + 4, by = py - 9 + k * 36;
      ctx.fillStyle = 'rgba(10,16,25,.92)'; roundRect(bx, by, bw2, bh2, 5); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 1; roundRect(bx, by, bw2, bh2, 5); ctx.stroke();
      ctx.fillStyle = col; regularPolygon(bx + 11, by + 9, 5, 6); ctx.fill();
      ctx.fillStyle = '#101824'; ctx.textAlign = 'center'; ctx.font = 'bold 6px ui-monospace, monospace'; ctx.fillText('R', bx + 11, by + 11);
      ctx.fillStyle = '#e6edf3'; ctx.textAlign = 'left'; ctx.font = '10px sans-serif';
      ctx.fillText(label, bx + 20, by + 12.5);
      ctx.fillStyle = m.pnl >= 0 ? '#4fb477' : '#e56b78'; ctx.font = 'bold 10px ui-monospace, monospace';
      ctx.fillText(pnlTxt, bx + 20 + tw + 8, by + 12.5);
      if (showFactorDetail) {
        ctx.fillStyle = '#b3a9ff'; ctx.font = '9px sans-serif';
        ctx.fillText('因子: ' + m.factor, bx + 20, by + 29);
      }
      agentHitboxes.push({ x: bx, y: by, w: bw2, h: bh2, uid: m.uid });
    });
  }

  function drawPriceSeries(data, x, y, mode, priceH) {
    if (!data.length) return;
    const lineColor = '#4d9fff';
    const bottom = pad.t + priceH;
    const trace = () => {
      ctx.beginPath();
      data.forEach((c, i) => {
        const px = x(i), py = y(c.close);
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      });
    };

    if (mode === 'area') {
      trace();
      ctx.lineTo(x(data.length - 1), bottom);
      ctx.lineTo(x(0), bottom);
      ctx.closePath();
      const gradient = ctx.createLinearGradient(0, pad.t, 0, bottom);
      gradient.addColorStop(0, 'rgba(77,159,255,.34)');
      gradient.addColorStop(.62, 'rgba(77,159,255,.12)');
      gradient.addColorStop(1, 'rgba(77,159,255,.015)');
      ctx.fillStyle = gradient;
      ctx.fill();
    }

    trace();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = mode === 'area' ? 2 : 2.2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(77,159,255,.28)';
    ctx.shadowBlur = mode === 'area' ? 5 : 3;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const last = data[data.length - 1];
    ctx.beginPath();
    ctx.arc(x(data.length - 1), y(last.close), 3, 0, Math.PI * 2);
    ctx.fillStyle = lineColor;
    ctx.fill();
  }

  function drawDrawings(x, y, scale) {
    drawings.forEach(d => {
      ctx.strokeStyle = C.ma[0]; ctx.lineWidth = 1.4; ctx.setLineDash([]);
      if (d.type === 'hline') {
        ctx.strokeStyle = '#4d9fff';
        ctx.beginPath(); ctx.moveTo(pad.l, d.y); ctx.lineTo(canvas.getBoundingClientRect().width - pad.r, d.y); ctx.stroke();
      } else if (d.type === 'trend' && d.x2 != null) {
        ctx.beginPath(); ctx.moveTo(d.x1, d.y1); ctx.lineTo(d.x2, d.y2); ctx.stroke();
      } else if (d.type === 'rect' && d.x2 != null) {
        ctx.strokeStyle = 'rgba(255,181,71,.8)'; ctx.fillStyle = 'rgba(255,181,71,.08)';
        ctx.fillRect(d.x1, d.y1, d.x2 - d.x1, d.y2 - d.y1);
        ctx.strokeRect(d.x1, d.y1, d.x2 - d.x1, d.y2 - d.y1);
      } else if (d.type === 'channel' && d.x2 != null) {
        const offset = 18;
        ctx.strokeStyle = '#4d9fff';
        [-offset, offset].forEach(o => { ctx.beginPath(); ctx.moveTo(d.x1, d.y1 + o); ctx.lineTo(d.x2, d.y2 + o); ctx.stroke(); });
        ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(d.x1, d.y1); ctx.lineTo(d.x2, d.y2); ctx.stroke(); ctx.setLineDash([]);
      } else if (d.type === 'arrow' && d.x2 != null) {
        const angle = Math.atan2(d.y2 - d.y1, d.x2 - d.x1), head = 9;
        ctx.strokeStyle = '#ffb547'; ctx.beginPath(); ctx.moveTo(d.x1, d.y1); ctx.lineTo(d.x2, d.y2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(d.x2, d.y2); ctx.lineTo(d.x2 - head * Math.cos(angle - Math.PI / 6), d.y2 - head * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(d.x2, d.y2); ctx.lineTo(d.x2 - head * Math.cos(angle + Math.PI / 6), d.y2 - head * Math.sin(angle + Math.PI / 6)); ctx.stroke();
      } else if (d.type === 'circle' && d.x2 != null) {
        ctx.strokeStyle = '#b3a9ff'; ctx.fillStyle = 'rgba(123,108,246,.06)';
        ctx.beginPath(); ctx.ellipse((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2, Math.max(2, Math.abs(d.x2 - d.x1) / 2), Math.max(2, Math.abs(d.y2 - d.y1) / 2), 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } else if (d.type === 'fib' && d.x2 != null) {
        const levels = [0, .236, .382, .5, .618, .786, 1];
        const left = Math.min(d.x1, d.x2), right = Math.max(d.x1, d.x2);
        levels.forEach((level, i) => {
          const py = d.y1 + (d.y2 - d.y1) * level;
          ctx.strokeStyle = C.ma[i % C.ma.length]; ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(right, py); ctx.stroke();
          ctx.fillStyle = C.text; ctx.font = '9px ui-monospace'; ctx.textAlign = 'left'; ctx.fillText(level.toFixed(3), right + 4, py + 3);
        });
      } else if (d.type === 'measure' && d.x2 != null) {
        const priceAt = py => scale.hi - (py - pad.t) / scale.priceH * (scale.hi - scale.lo);
        const p1 = priceAt(d.y1), p2 = priceAt(d.y2);
        const pct = p1 ? (p2 / p1 - 1) * 100 : 0;
        const bars = Math.max(1, Math.round(Math.abs(d.x2 - d.x1) / scale.cw));
        const color = pct >= 0 ? C.up : C.down;
        ctx.fillStyle = pct >= 0 ? 'rgba(79,180,119,.08)' : 'rgba(229,107,120,.08)'; ctx.strokeStyle = color;
        ctx.fillRect(d.x1, d.y1, d.x2 - d.x1, d.y2 - d.y1); ctx.strokeRect(d.x1, d.y1, d.x2 - d.x1, d.y2 - d.y1);
        const label = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}% · ${bars} 根`;
        ctx.font = '10px ui-monospace'; const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(10,16,25,.92)'; roundRect(d.x2 - tw - 12, d.y2 - 20, tw + 10, 17, 4); ctx.fill();
        ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(label, d.x2 - tw - 7, d.y2 - 8);
      } else if (d.type === 'text') {
        ctx.fillStyle = 'rgba(10,16,25,.92)'; roundRect(d.x1, d.y1 - 16, 52, 20, 4); ctx.fill();
        ctx.strokeStyle = '#b3a9ff'; roundRect(d.x1, d.y1 - 16, 52, 20, 4); ctx.stroke();
        ctx.fillStyle = '#e6edf3'; ctx.font = '10px sans-serif'; ctx.textAlign = 'left'; ctx.fillText('文字註釋', d.x1 + 6, d.y1 - 3);
      }
    });
  }

  function drawCrosshair(x, y, data, hi, lo, plotW, cw, w, h, priceH) {
    ctx.strokeStyle = C.cross; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(mouse.x, pad.t); ctx.lineTo(mouse.x, h - pad.b); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(pad.l, mouse.y); ctx.lineTo(w - pad.r, mouse.y); ctx.stroke();
    ctx.setLineDash([]);
    // 價格標籤
    const price = hi - (mouse.y - pad.t) / priceH * (hi - lo);
    if (mouse.y < pad.t + priceH) {
      ctx.fillStyle = '#2a3a4f'; ctx.fillRect(w - pad.r, mouse.y - 8, pad.r, 16);
      ctx.fillStyle = '#e6edf3'; ctx.font = '10px ui-monospace'; ctx.textAlign = 'left';
      ctx.fillText(price.toFixed(2), w - pad.r + 5, mouse.y + 3);
    }
    // 命中 K 線 -> 回調
    const idx = Math.max(0, Math.min(data.length - 1, Math.floor((mouse.x - pad.l) / cw)));
    if (onCrosshair && data[idx]) onCrosshair(data[idx]);
  }

  function onMove(e) {
    const r = canvas.getBoundingClientRect();
    mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; mouse.on = true;
    if (rangeSelectMode) {
      canvas.style.cursor = 'col-resize';
      if (rangeDrag) rangeDrag.end = rangeIndexAt(mouse.x);
      render();
      return;
    }
    if (dragging) { dragging.x2 = mouse.x; dragging.y2 = mouse.y; }
    if (activeTool === 'cursor') {
      const agent = hitAgent(mouse.x, mouse.y);
      const trades = agent ? [] : hitTrades(mouse.x, mouse.y);
      canvas.style.cursor = agent || trades.length ? 'pointer' : 'crosshair';
      const nextIds = [...new Set(trades.flatMap(b => (b.uids || [b.uid]).map(String)))];
      const nextKey = nextIds.join('|');
      const changed = nextKey !== hoveredTradeIds.join('|');
      if (changed) {
        hoveredTradeIds = nextIds;
      }
      if (onTradeHover && (changed || trades.length)) {
        const anchor = trades[0];
        onTradeHover(anchor ? { ids: nextIds, x: r.left + anchor.cx, y: r.top + anchor.cy, bounds: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } } : null, { immediate: false });
      }
    }
    render();
  }

  let dragging = null;
  function rangeIndexAt(xPos) {
    const r = canvas.getBoundingClientRect();
    const plotW = Math.max(1, r.width - pad.l - pad.r);
    const ratio = Math.max(0, Math.min(.999999, (xPos - pad.l) / plotW));
    return Math.max(viewStart, Math.min(viewEnd - 1, viewStart + Math.floor(ratio * (viewEnd - viewStart))));
  }
  function onRangeDown(e) {
    if (!rangeSelectMode || e.button !== 0) return;
    const r = canvas.getBoundingClientRect();
    const index = rangeIndexAt(e.clientX - r.left);
    rangeDrag = { start: index, end: index };
    suppressRangeClick = true;
    clearTradeHover(true);
    render();
    e.preventDefault();
  }
  function onRangeUp(e) {
    if (!rangeSelectMode || !rangeDrag) return;
    const r = canvas.getBoundingClientRect();
    rangeDrag.end = rangeIndexAt(e.clientX - r.left);
    let start = Math.min(rangeDrag.start, rangeDrag.end);
    let end = Math.max(rangeDrag.start, rangeDrag.end);
    if (end - start < 1) end = Math.min(candles.length - 1, start + 1);
    reviewRange = { start, end };
    rangeDrag = null;
    rangeSelectMode = false;
    canvas.style.cursor = 'crosshair';
    render();
    if (onRangeSelect) onRangeSelect({ start, end, startTime: candles[start] ? candles[start].time : null, endTime: candles[end] ? candles[end].time : null, symbol: sym, timeframe: tf, bars: end - start + 1 });
  }
  function hitAgent(mx, my) {
    for (let i = agentHitboxes.length - 1; i >= 0; i--) {
      const b = agentHitboxes[i];
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) return b;
    }
    return null;
  }

  function hitTrades(mx, my) {
    const direct = tradeHitboxes.filter(b => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);
    if (!direct.length) return [];
    const primary = direct[direct.length - 1];
    const nearby = tradeHitboxes.filter(b => b !== primary && Math.hypot(b.cx - primary.cx, b.cy - primary.cy) <= 20);
    return [primary].concat(nearby.sort((a, b) => Math.hypot(a.cx - primary.cx, a.cy - primary.cy) - Math.hypot(b.cx - primary.cx, b.cy - primary.cy)));
  }

  function onClick(e) {
    if (suppressRangeClick) { suppressRangeClick = false; return; }
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    // 點擊持倉徽標 → 定位到交易面板對應 Agent
    if (activeTool === 'cursor') {
      const hb = hitAgent(mx, my);
      if (hb) {
        if (onTradeClick) onTradeClick(null);
        if (onAgentClick) onAgentClick(hb.uid);
        return;
      }
      const trades = hitTrades(mx, my);
      if (trades.length) {
        const ids = [...new Set(trades.flatMap(b => (b.uids || [b.uid]).map(String)))];
        if (onTradeClick) onTradeClick({ ids, x: r.left + trades[0].cx, y: r.top + trades[0].cy, bounds: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } });
        return;
      }
      if (onTradeClick) onTradeClick(null);
    }
    if (activeTool === 'hline') { drawings.push({ type: 'hline', y: my }); render(); }
    else if (activeTool === 'text') { drawings.push({ type: 'text', x1: mx, y1: my }); render(); }
    else if (['trend', 'rect', 'fib', 'channel', 'measure', 'circle', 'arrow'].includes(activeTool)) {
      if (!dragging) { dragging = { type: activeTool, x1: mx, y1: my, x2: mx, y2: my }; drawings.push(dragging); }
      else { dragging.x2 = mx; dragging.y2 = my; dragging = null; render(); }
    }
  }

  function clearDrawings() { drawings = []; dragging = null; render(); }
  function drawingCount() { return drawings.length; }
  function setCrosshairCb(fn) { onCrosshair = fn; }

  return { init, resize, load, setType, setTF, setExt, setTool, setMA, setAppliedStudies, setAgentMarkers, setTradeMarkers, setAlertMarkers, focusTradeMarkers, focusTradeMarkerIds, focusAlertMarkerIds, focusBar, setBenchmarkComparison, setMarkerDensity, setAgentClickCb, setTradeClickCb, setTradeHoverCb, setRangeSelectCb, setRangeSelectMode, setReviewRange, clearReviewRange, clearDrawings, setCrosshairCb,
    drawingCount,
    get sym() { return sym; }, get candles() { return candles; }, get viewport() { return { start: viewStart, end: viewEnd, size: viewEnd - viewStart }; }, get reviewRange() { return reviewRange ? { ...reviewRange } : null; } };
})();
