/* ============================================================
   data.js — 港美股虛擬數據源
   全部為模擬數據，僅用於高保真原型演示
   ============================================================ */

const PandaData = (() => {

  // 自選標的池（港股 5 位 / 美股字母；含 ADR、雙重上市標記）
  const symbols = [
    { code: 'AAPL',   name: '蘋果',        mkt: 'us', currency: 'USD', boardLot: 1, last: 228.52, chg: 1.87,  pp: 228.90, base: 226.6, vol: '48.2M', cap: '3.47T',  pe: 34.8, sector: '科技硬件' },
    { code: 'NVDA',   name: '英偉達',      mkt: 'us', currency: 'USD', boardLot: 1, last: 142.36, chg: 3.42,  pp: 143.10, base: 137.6, vol: '231M',  cap: '3.49T',  pe: 56.2, sector: '半導體' },
    { code: 'TSLA',   name: '特斯拉',      mkt: 'us', currency: 'USD', boardLot: 1, last: 412.18, chg: -2.14, pp: 408.50, base: 421.2, vol: '92.7M', cap: '1.31T',  pe: 112.4, sector: '汽車' },
    { code: 'MSFT',   name: '微軟',        mkt: 'us', currency: 'USD', boardLot: 1, last: 438.73, chg: 0.64,  pp: 439.20, base: 435.9, vol: '18.4M', cap: '3.26T',  pe: 37.1, sector: '軟件' },
    { code: 'AMZN',   name: '亞馬遜',      mkt: 'us', currency: 'USD', boardLot: 1, last: 224.91, chg: 1.23,  pp: 225.30, base: 222.2, vol: '37.1M', cap: '2.36T',  pe: 46.7, sector: '電商' },
    { code: 'META',   name: 'Meta',        mkt: 'us', currency: 'USD', boardLot: 1, last: 612.44, chg: -0.88, pp: 611.00, base: 617.9, vol: '14.2M', cap: '1.55T',  pe: 28.3, sector: '社媒' },
    { code: 'GOOGL',  name: '谷歌-A',      mkt: 'us', currency: 'USD', boardLot: 1, last: 191.27, chg: 0.95,  pp: 191.60, base: 189.5, vol: '22.8M', cap: '2.34T',  pe: 24.9, sector: '互聯網' },
    { code: '09988',  name: '阿里巴巴-W',  mkt: 'hk', currency: 'HKD', boardLot: 100, last: 118.40, chg: 2.42,  pp: 118.40, base: 115.6, vol: '38.5M', cap: '2.26T',  pe: 18.4, sector: '電商', adr: 'BABA' },
    { code: '00700',  name: '騰訊控股',    mkt: 'hk', currency: 'HKD', boardLot: 100, last: 421.60, chg: 1.16,  pp: 421.60, base: 416.8, vol: '12.1M', cap: '3.89T',  pe: 21.7, sector: '互聯網' },
    { code: '03690',  name: '美團-W',      mkt: 'hk', currency: 'HKD', boardLot: 100, last: 142.80, chg: -1.38, pp: 142.80, base: 144.8, vol: '24.6M', cap: '8723億', pe: 26.1, sector: '本地生活' },
    { code: '01810',  name: '小米集團-W',  mkt: 'hk', currency: 'HKD', boardLot: 200, last: 29.85,  chg: 3.65,  pp: 29.85,  base: 28.8,  vol: '186M',  cap: '7461億', pe: 41.2, sector: '消費電子' },
    { code: '09618',  name: '京東集團-SW', mkt: 'hk', currency: 'HKD', boardLot: 50, last: 138.20, chg: 0.58,  pp: 138.20, base: 137.4, vol: '9.8M',  cap: '4210億', pe: 11.3, sector: '電商', adr: 'JD' },
  ];

  const symbolMap = {};
  symbols.forEach(s => symbolMap[s.code] = s);

  const benchmarks = [
    { code: 'SPX', name: '標普500', market: '美股', mkt: 'us', last: 6270.15, base: 5820, color: '#6ea8fe' },
    { code: 'NDX', name: '納斯達克100', market: '美股', mkt: 'us', last: 22860.34, base: 20740, color: '#a78bfa' },
    { code: 'DJI', name: '道瓊斯', market: '美股', mkt: 'us', last: 44812.50, base: 42100, color: '#f3b562' },
    { code: 'HSI', name: '恒生指數', market: '港股', mkt: 'hk', last: 24108.32, base: 21540, color: '#55c2a3' },
    { code: 'HSTECH', name: '恒生科技', market: '港股', mkt: 'hk', last: 5386.18, base: 4680, color: '#e58aa0' },
  ];
  const benchmarkMap = {};
  benchmarks.forEach(item => benchmarkMap[item.code] = item);

  // 確定性偽隨機（基於種子，保證每次刷新走勢一致、可復現）
  function seeded(seed) {
    let s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return () => (s = s * 16807 % 2147483647) / 2147483647;
  }

  function candleTimes(tf, n) {
    const normalizedTF = String(tf || '').toLowerCase();
    const end = new Date();
    end.setMilliseconds(0);
    const daily = normalizedTF === '1d';
    if (daily) {
      end.setHours(0, 0, 0, 0);
      const out = [], cursor = new Date(end);
      while (out.length < n) {
        const day = cursor.getDay();
        if (day !== 0 && day !== 6) out.push(cursor.getTime());
        cursor.setDate(cursor.getDate() - 1);
      }
      return out.reverse();
    }
    const amount = Math.max(1, parseInt(normalizedTF, 10) || 1);
    const unit = normalizedTF.endsWith('h') ? 60 * 60 * 1000 : 60 * 1000;
    const step = amount * unit;
    const alignedEnd = Math.floor(end.getTime() / step) * step;
    return Array.from({ length: n }, (_, i) => alignedEnd - (n - 1 - i) * step);
  }

  // 生成 OHLC K 線（含盤前/盤後段標記）
  function genCandles(sym, tf = '1d', n = 160) {
    const s = symbolMap[sym] || symbols[0];
    const rng = seeded(sym.split('').reduce((a, c) => a + c.charCodeAt(0), 0) * 97 + tf.length);
    let price = s.base * 0.86;
    const out = [];
    const times = candleTimes(tf, n);
    const drift = (s.last - price) / n;
    const intraday = String(tf).toLowerCase() !== '1d';
    for (let i = 0; i < n; i++) {
      const volat = price * 0.018;
      const open = price;
      const noise = (rng() - 0.48) * volat * 2 + drift;
      let close = open + noise;
      const high = Math.max(open, close) + rng() * volat;
      const low = Math.min(open, close) - rng() * volat;
      const volume = Math.floor((0.5 + rng()) * 1e6 * (s.mkt === 'us' ? 30 : 12));
      // 盤前盤後標記：每根的最後 ~12% 標為延時段（僅美股演示）
      const extType = intraday && s.mkt === 'us' && i % 24 < 3 ? 'pre' : intraday && s.mkt === 'us' && i % 24 > 21 ? 'post' : null;
      const session = extType ? 'ext' : 'reg';
      out.push({ i, time: times[i], open, high, low, close, volume, session, extType });
      price = close;
    }
    // 收尾對齊到 last
    out[out.length - 1].close = s.last;
    return out;
  }

  function genBenchmarkCandles(code, tf = '1d', n = 160) {
    const benchmark = benchmarkMap[code] || benchmarks[0];
    const rng = seeded(code.split('').reduce((a, c) => a + c.charCodeAt(0), 0) * 131 + tf.length * 17);
    const times = candleTimes(tf, n);
    let price = benchmark.base;
    const drift = (benchmark.last - price) / n;
    const out = [];
    for (let i = 0; i < n; i++) {
      const open = price;
      const cycle = Math.sin((i + code.length) * .19) * price * .0016;
      const noise = (rng() - .49) * price * .012 + drift + cycle;
      const close = Math.max(1, open + noise);
      const spread = price * (.003 + rng() * .004);
      out.push({
        i, time: times[i], open, close,
        high: Math.max(open, close) + spread,
        low: Math.min(open, close) - spread,
        volume: Math.floor((.6 + rng()) * 1e9),
      });
      price = close;
    }
    out[out.length - 1].close = benchmark.last;
    return out;
  }

  // 簡單移動均線
  function sma(candles, period) {
    return candles.map((c, i) => {
      if (i < period - 1) return null;
      let sum = 0;
      for (let j = 0; j < period; j++) sum += candles[i - j].close;
      return sum / period;
    });
  }

  // 新聞流（按標的關聯，含情緒標籤）
  const news = [
    { sym: 'NVDA', t: '英偉達 Blackwell 芯片產能爬坡超預期，多家大行上調目標價', src: '彭博', time: '08:42', tag: 'pos', tagText: '利好' },
    { sym: 'AAPL', t: '蘋果將於下週二盤後發佈財報，期權市場隱含 ±5.8% 波動', src: '路透', time: '08:15', tag: 'cal', tagText: '財報' },
    { sym: 'TSLA', t: '特斯拉 Q4 交付量不及預期，盤前一度下挫逾 3%', src: 'CNBC', time: '07:58', tag: 'neg', tagText: '利空' },
    { sym: '00700', t: '騰訊回購加碼，年內累計回購金額創歷史新高', src: '財聯社', time: '09:30', tag: 'pos', tagText: '利好' },
    { sym: '09988', t: '阿里雲宣佈大模型 API 價格下調，電商業務旺季表現穩健', src: '36氪', time: '09:12', tag: 'pos', tagText: '利好' },
    { sym: '01810', t: '小米汽車月交付再創新高，SU7 訂單排期延長至明年', src: '界面', time: '09:05', tag: 'pos', tagText: '利好' },
    { sym: 'META', t: 'Meta AI 眼鏡出貨指引偏保守，分析師看法分歧', src: 'WSJ', time: '06:30', tag: 'neg', tagText: '中性' },
    { sym: '03690', t: '美團到店業務競爭加劇，機構下調短期盈利預測', src: '財新', time: '08:50', tag: 'neg', tagText: '利空' },
  ];

  // 自選個股詳情：聚合現有公司事件、財務、預期與持股數據
  function stockInsights(sym) {
    const s = symbolMap[sym] || symbols[0];
    const idx = Math.max(0, symbols.findIndex(x => x.code === s.code));
    const isHK = s.mkt === 'hk';
    const revenueBase = (isHK ? 420 : 86) + idx * (isHK ? 34 : 7);
    const revenueGrowth = 7 + (idx * 7 % 25);
    const margin = 11 + (idx * 5 % 24);
    const roe = 13 + (idx * 4 % 22);
    const quarterScale = [.82, .9, .95, 1, 1.08];
    const quarters = quarterScale.map((scale, i) => ({
      label: [`Q3'25`, `Q4'25`, `Q1'26`, `Q2'26`, `Q3'26E`][i],
      revenue: +(revenueBase * scale).toFixed(1),
      profit: +(revenueBase * scale * margin / 100).toFixed(1),
    }));
    const buy = 18 + idx % 10;
    const hold = 5 + idx % 5;
    const sell = 1 + idx % 3;
    const total = buy + hold + sell;
    const target = +(s.last * (1.08 + (idx % 5) * .025)).toFixed(2);
    const top20 = 48 + (idx * 4 % 31);
    const institution = 42 + (idx * 5 % 38);
    const paysDividend = ['AAPL', 'NVDA', 'MSFT', 'META', '09988', '00700', '09618'].includes(s.code);
    const usInvestors = ['Vanguard Group', 'BlackRock', 'State Street'];
    const hkInvestors = ['香港中央結算', 'BlackRock', 'Vanguard Group'];
    const domains = {
      AAPL: 'apple.com', NVDA: 'nvidia.com', TSLA: 'tesla.com', MSFT: 'microsoft.com', AMZN: 'amazon.com', META: 'meta.com', GOOGL: 'abc.xyz',
      '09988': 'alibabagroup.com', '00700': 'tencent.com', '03690': 'meituan.com', '01810': 'mi.com', '09618': 'jd.com',
    };
    return {
      symbol: s.code,
      exchange: isHK ? 'HKEX' : (['TSLA', 'NVDA', 'AAPL', 'MSFT', 'AMZN', 'META', 'GOOGL'].includes(s.code) ? 'NASDAQ' : 'NYSE'),
      currency: isHK ? 'HKD' : 'USD',
      website: domains[s.code] || '—',
      fiscalYearEnd: isHK ? '12 月 31 日' : '9 月 30 日',
      events: [
        { date: '07/31', type: '財務披露', title: `${s.name} 季度業績披露`, high: true },
        { date: '08/01', type: '公司會議', title: '業績電話會及管理層問答' },
        { date: paysDividend ? '08/15' : '09/05', type: paysDividend ? '分紅事件' : '投資者活動', title: paysDividend ? '股息除權及派付安排' : '機構投資者交流會' },
      ],
      financials: {
        eps: (s.last / s.pe).toFixed(2), pe: s.pe.toFixed(1), sectorPe: (s.pe * (.82 + idx % 3 * .05)).toFixed(1),
        revenueGrowth, margin, roe, unit: isHK ? '億 HKD' : 'B USD', quarters,
      },
      consensus: {
        rating: buy / total >= .68 ? '買入' : buy / total >= .55 ? '增持' : '中性', buy, hold, sell, total, target,
        upside: ((target / s.last - 1) * 100).toFixed(1),
      },
      ownership: {
        institution, top20,
        investors: (isHK ? hkInvestors : usInvestors).map((name, i) => ({ name, pct: (9.8 - i * 2.15 + idx % 3 * .3).toFixed(1) })),
        insider: idx % 3 === 0 ? '近 90 日淨買入' : idx % 3 === 1 ? '近 90 日小幅淨賣出' : '近 90 日無重大變動',
        insiderTone: idx % 3 === 0 ? 'up' : idx % 3 === 1 ? 'down' : 'flat',
      },
    };
  }

  // 期權鏈（美股，按行權價）
  function optionChain(sym) {
    const s = symbolMap[sym] || symbolMap['AAPL'];
    const atm = Math.round(s.last);
    const rows = [];
    for (let k = -5; k <= 5; k++) {
      const strike = atm + k * (atm > 300 ? 10 : 5);
      const itm_call = strike < s.last;
      const dist = Math.abs(strike - s.last);
      const callPrice = Math.max(0.05, (s.last - strike) + 4 - dist * 0.12).toFixed(2);
      const putPrice = Math.max(0.05, (strike - s.last) + 4 - dist * 0.12).toFixed(2);
      const unusual = k === 2 || k === -3;
      rows.push({
        strike,
        call: { bid: callPrice, oi: Math.floor(2000 + Math.random() * 18000), iv: (28 + dist * 0.4).toFixed(1), vol: Math.floor(500 + Math.random() * 9000), itm: itm_call, unusual: unusual && k > 0 },
        put:  { bid: putPrice,  oi: Math.floor(2000 + Math.random() * 18000), iv: (30 + dist * 0.4).toFixed(1), vol: Math.floor(500 + Math.random() * 9000), itm: !itm_call, unusual: unusual && k < 0 },
      });
    }
    return { atm, expiries: ['06/27', '07/03', '07/18', '08/15', '09/19'], rows };
  }

  // 希臘字母
  function greeks(sym) {
    return { delta: '0.52', gamma: '0.043', theta: '-0.18', vega: '0.29', iv: '31.4%', oi: '128.4K' };
  }

  // 港股窩輪/牛熊證
  function warrants(sym) {
    return [
      { code: '15234', type: '認購證', issuer: '法興', strike: 130.0, premium: '4.2%', iv: '38.5%', street: '高', expiry: '2026-09', dist: '+9.8%' },
      { code: '67891', type: '牛證',   issuer: '滙豐', strike: 108.0, premium: '2.1%', iv: '—',     street: '中', expiry: '2026-08', dist: '收回價 110.5' },
      { code: '52017', type: '熊證',   issuer: '瑞銀', strike: 128.0, premium: '1.8%', iv: '—',     street: '高', expiry: '2026-07', dist: '收回價 127.0' },
      { code: '18902', type: '認沽證', issuer: '高盛', strike: 110.0, premium: '5.6%', iv: '41.2%', street: '低', expiry: '2026-10', dist: '-7.1%' },
    ];
  }

  // 訂單流壓力 + 逐筆成交
  function level2(sym) {
    const s = symbolMap[sym] || symbols[0];
    const px = s.last;
    const tick = s.mkt === 'us' ? 0.01 : 0.05;
    const asks = [], bids = [];
    for (let i = 5; i >= 1; i--) asks.push({ px: (px + tick * i * 4).toFixed(2), sz: Math.floor(200 + Math.random() * 4000) });
    for (let i = 1; i <= 5; i++) bids.push({ px: (px - tick * i * 4).toFixed(2), sz: Math.floor(200 + Math.random() * 4000) });
    const tape = [];
    for (let i = 0; i < 20; i++) {
      const buy = Math.random() > 0.45;
      const sz = Math.floor(50 + Math.random() * 3000);
      tape.push({ time: '09:3' + (i % 9) + ':' + String(10 + i).padStart(2, '0'), px: (px + (Math.random() - 0.5) * tick * 8).toFixed(2), sz, buy, big: sz > 2200 });
    }
    const buyVolume = tape.filter(item => item.buy).reduce((sum, item) => sum + item.sz, 0);
    const sellVolume = tape.filter(item => !item.buy).reduce((sum, item) => sum + item.sz, 0);
    const publicVolume = Math.max(1, buyVolume + sellVolume);
    const buyRatio = Math.round(buyVolume / publicVolume * 100);
    const sellRatio = 100 - buyRatio;
    const largeBuyVolume = tape.filter(item => item.big && item.buy).reduce((sum, item) => sum + item.sz, 0);
    const largeSellVolume = tape.filter(item => item.big && !item.buy).reduce((sum, item) => sum + item.sz, 0);
    return { asks, bids, tape, buyRatio, sellRatio, buyVolume, sellVolume, largeBuyVolume, largeSellVolume };
  }

  // 因子 / 回測體檢報告
  function backtest(sym) {
    return {
      score: 78,
      grade: 'B+',
      metrics: [
        { ml: '年化收益', mv: '+24.6%' },
        { ml: '夏普比率', mv: '1.84' },
        { ml: '最大回撤', mv: '-12.3%' },
        { ml: '勝率',     mv: '61.2%' },
        { ml: '卡瑪比率', mv: '2.00' },
        { ml: '盈虧比',   mv: '1.73' },
        { ml: '交易次數', mv: '142' },
        { ml: '波動率',   mv: '18.4%' },
      ],
      factors: [
        { name: '動量因子',   exp: 0.82, contrib: '+8.4%' },
        { name: '價值因子',   exp: 0.31, contrib: '+2.1%' },
        { name: '質量因子',   exp: 0.64, contrib: '+5.7%' },
        { name: '波動率因子', exp: -0.45, contrib: '-1.8%' },
        { name: '規模因子',   exp: 0.12, contrib: '+0.6%' },
      ],
      diagnosis: [
        { t: '策略在趨勢行情中表現優異，動量暴露偏高', lvl: 'ok' },
        { t: '震盪市回撤控制一般，建議加入波動率過濾', lvl: 'warn' },
        { t: '換手率偏高，港美股交易成本侵蝕約 2.3% 年化', lvl: 'warn' },
      ]
    };
  }

  // 篩選器結果
  function screener() {
    return symbols.map(s => ({
      code: s.code, name: s.name, mkt: s.mkt, last: s.last, chg: s.chg,
      pe: s.pe, cap: s.cap, sector: s.sector,
      factor: (50 + s.chg * 8 + Math.random() * 20).toFixed(0),
    })).sort((a, b) => b.factor - a.factor);
  }

  // 圖表類型
  const chartTypes = [
    { id: 'candle', n: '蠟燭圖', i: 'candle', d: '最常用 K 線' },
    { id: 'line',   n: '折線圖', i: 'line', d: '收盤價連線' },
    { id: 'area',   n: '面積圖', i: 'area', d: '收盤趨勢填充' },
  ];

  // 時間週期
  const timeframes = ['1m', '5m', '15m', '1h', '1d'];

  // 指標中心只承擔瀏覽、應用與移除；創建、編輯、回測等能力位於其他板塊。
  const indicatorCenter = {
    library: [
      { id: 'ai_momentum', name: '動量強弱 AI', icon: 'momentum', category: 'AI 智能指標', source: 'AI', ai: true, markets: ['us', 'hk'], desc: '判斷當前多空動能強弱，適合短線擇時。', scene: '短線動能確認與拐點觀察', display: 'sub', displayLabel: '副圖評分', recommend: '5m–1h', recommendedTF: ['5m', '15m', '1h'], params: '回看 20 · 平滑 5' },
      { id: 'ai_trend', name: '趨勢方向 AI', icon: 'trenddir', category: 'AI 智能指標', source: 'AI', ai: true, markets: ['us', 'hk'], desc: '綜合價格結構與量能，標記趨勢方向切換。', scene: '趨勢跟蹤與方向確認', display: 'signal', displayLabel: '主圖信號', recommend: '15m–1d', recommendedTF: ['15m', '1h', '1d'], params: '靈敏度 中 · 確認 2 根' },
      { id: 'ma', name: 'MA 移動平均', icon: 'line', category: '趨勢', source: '平台', markets: ['us', 'hk'], desc: '平滑價格波動，快速識別中短期趨勢方向。', scene: '趨勢判斷與動態支撐阻力', display: 'main', displayLabel: '主圖', recommend: '全周期', recommendedTF: ['1m', '5m', '15m', '1h', '1d'], params: '周期 5 / 20 / 60' },
      { id: 'ema', name: 'EMA 指數均線', icon: 'baseline', category: '趨勢', source: '平台', markets: ['us', 'hk'], desc: '提高近期價格權重，更快反映趨勢變化。', scene: '趨勢跟蹤與回踩確認', display: 'main', displayLabel: '主圖', recommend: '5m–1d', recommendedTF: ['5m', '15m', '1h', '1d'], params: '周期 20' },
      { id: 'rsi', name: 'RSI 相對強弱', icon: 'gauge', category: '動量與震盪', source: '平台', markets: ['us', 'hk'], desc: '衡量價格動量，輔助判斷超買、超賣與背離。', scene: '震盪市擇時與背離確認', display: 'sub', displayLabel: '副圖', recommend: '15m以上', recommendedTF: ['15m', '1h', '1d'], params: '周期 14 · 超買 70 · 超賣 30' },
      { id: 'macd', name: 'MACD', icon: 'bar', category: '動量與震盪', source: '平台', markets: ['us', 'hk'], desc: '觀察快慢均線差與動能柱，識別趨勢轉折。', scene: '趨勢拐點與動能確認', display: 'sub', displayLabel: '副圖', recommend: '15m–1d', recommendedTF: ['15m', '1h', '1d'], params: '12 / 26 / 9' },
      { id: 'atr', name: 'ATR 真實波幅', icon: 'activity', category: '波動率', source: '平台', markets: ['us', 'hk'], desc: '衡量一段時間內的真實波動，用於止損與倉位管理。', scene: '波動評估與風控參考', display: 'sub', displayLabel: '副圖', recommend: '15m以上', recommendedTF: ['15m', '1h', '1d'], params: '周期 14' },
      { id: 'boll', name: 'BOLL 布林帶', icon: 'target', category: '波動率', source: '平台', markets: ['us', 'hk'], desc: '以均線和標準差構建價格通道，觀察收縮與突破。', scene: '波動收縮、突破與均值回歸', display: 'main', displayLabel: '主圖', recommend: '15m–1d', recommendedTF: ['15m', '1h', '1d'], params: '周期 20 · 標準差 2' },
      { id: 'volume', name: '成交量 VOL', icon: 'bar', category: '成交量與資金', source: '平台', markets: ['us', 'hk'], desc: '展示每根 K 線成交量，確認價格運動是否有效。', scene: '量價配合與放量突破確認', display: 'sub', displayLabel: '副圖', recommend: '全周期', recommendedTF: ['1m', '5m', '15m', '1h', '1d'], params: '成交量 · 量均線 20' },
      { id: 'vwap', name: 'VWAP 成交量加權均價', icon: 'adjust', category: '成交量與資金', source: '平台', markets: ['us', 'hk'], desc: '以成交量加權計算平均成本，觀察價格相對機構成本。', scene: '日內交易與平均成本判斷', display: 'main', displayLabel: '主圖', recommend: '1m–1h', recommendedTF: ['1m', '5m', '15m', '1h'], params: '當日累計 · 典型價格' },
      { id: 'pivot', name: 'Pivot 樞軸點', icon: 'hline', category: '支撐阻力', source: '平台', markets: ['us', 'hk'], desc: '根據前期高低收計算常用支撐位與阻力位。', scene: '日內關鍵價位與突破觀察', display: 'main', displayLabel: '主圖', recommend: '5m–1h', recommendedTF: ['5m', '15m', '1h'], params: '經典樞軸 · 日內重算' },
      { id: 'supertrend', name: 'SuperTrend', icon: 'trend', category: '支撐阻力', source: '平台', markets: ['us', 'hk'], desc: '結合波動率形成趨勢跟蹤線與動態止損參考。', scene: '趨勢持有與移動止損', display: 'main', displayLabel: '主圖', recommend: '15m–1d', recommendedTF: ['15m', '1h', '1d'], params: 'ATR 10 · 倍數 3' },
      { id: 'premarket_gap', name: '盤前缺口追蹤', icon: 'ext', category: '美股專屬', source: '平台', markets: ['us'], desc: '標記美股盤前相對昨收的缺口及開盤後回補狀態。', scene: '財報季與盤前異動觀察', display: 'signal', displayLabel: '主圖信號', recommend: '1m–15m', recommendedTF: ['1m', '5m', '15m'], params: '缺口閾值 2%' },
      { id: 'option_skew', name: '期權偏斜情緒', icon: 'options', category: '美股專屬', source: '平台', markets: ['us'], desc: '將看漲與看跌期權偏斜轉換為情緒曲線。', scene: '事件前後的衍生品情緒確認', display: 'sub', displayLabel: '副圖', recommend: '1h–1d', recommendedTF: ['1h', '1d'], params: '25Δ Skew · 近月', failedDemo: true },
      { id: 'dark_pool_intensity', name: '暗池成交強度', icon: 'depth', category: '美股專屬', source: '平台', markets: ['us'], desc: '觀察場外大宗成交相對公開市場成交的強度。', scene: '機構成交活躍度輔助確認', display: 'sub', displayLabel: '副圖', recommend: '15m–1d', recommendedTF: ['15m', '1h', '1d'], params: '需要暗池逐筆數據', dataUnavailable: true },
      { id: 'southbound_flow', name: '南向資金流', icon: 'flow', category: '港股專屬', source: '平台', markets: ['hk'], desc: '展示南向資金淨流入強度與短期變化。', scene: '港股資金面與大盤共振觀察', display: 'sub', displayLabel: '副圖', recommend: '1h–1d', recommendedTF: ['1h', '1d'], params: '淨流入 · 5 期平滑' },
      { id: 'auction_pressure', name: '競價時段壓力', icon: 'depth', category: '港股專屬', source: '平台', markets: ['hk'], desc: '觀察開市前競價與收市競價的買賣盤壓力。', scene: '港股競價異動與開收盤確認', display: 'signal', displayLabel: '主圖信號', recommend: '1m–15m', recommendedTF: ['1m', '5m', '15m'], params: '不平衡閾值 18%' },
    ],
    mine: [
      { id: 'my_earnings_gap', name: '財報缺口延續指標', icon: 'calendar', source: '我的指標', markets: ['us'], desc: '用於觀察財報跳空後的價格延續。', scene: '美股財報後漂移與缺口回補', display: 'signal', displayLabel: '主圖信號', recommend: '1d', recommendedTF: ['1d'], params: '缺口 3% · 觀察 5 日', recent: true, filterTags: ['美股', '主圖指標', '最近使用'] },
      { id: 'my_southbound_accel', name: '南向資金加速指標', icon: 'flow', source: '我的指標', markets: ['hk'], desc: '用於觀察南向資金淨流入的加速變化。', scene: '港股資金流入加速確認', display: 'sub', displayLabel: '副圖', recommend: '1h以上', recommendedTF: ['1h', '1d'], params: '加速度 3 期 · 平滑 5', recent: true, filterTags: ['港股', '副圖指標', '最近使用'] },
      { id: 'my_opening_range', name: '開盤區間突破指標', icon: 'trend', source: '我的指標', markets: ['us'], desc: '標記開盤區間高低點與首次有效突破。', scene: '美股日內開盤突破', display: 'main', displayLabel: '主圖', recommend: '1m–15m', recommendedTF: ['1m', '5m', '15m'], params: '開盤區間 30 分鐘', filterTags: ['美股', '主圖指標'] },
      { id: 'my_hk_vwap_deviation', name: '港股 VWAP 偏離指標', icon: 'adjust', source: '我的指標', markets: ['hk'], desc: '觀察價格相對日內 VWAP 的偏離程度。', scene: '港股日內均值回歸', display: 'sub', displayLabel: '副圖', recommend: '5m–1h', recommendedTF: ['5m', '15m', '1h'], params: 'VWAP · 偏離標準化', filterTags: ['港股', '副圖指標'] },
    ],
  };

  const factorCenter = [
    {
      id: 'factor_earnings_gap', name: '財報缺口延續因子', icon: 'calendar', markets: ['us'], type: '事件因子', source: '自建因子',
      desc: '追蹤財報跳空後的價格延續性。', scene: '財報事件後的方向性機會', updated: '今天 09:18', score: 84,
      metrics: { stability: 81, separation: 88, timeliness: 86, adaptability: 79 },
      aiSummary: '近期對大型科技股財報後的正向缺口識別較穩定，最有價值的窗口集中在公告後 1–3 個交易日。',
      aiStrength: '事件邏輯清晰，對放量缺口的方向區分度高。',
      aiRisk: '小盤股與低流動性標的噪聲較大，缺口回補行情中容易失效。',
      aiAction: '建議優先用於日線驗證，並結合成交量放大與盤後延續條件。',
      events: [
        { date: '07/09', label: '財報上修後跳空', value: 91, impact: '+6.8%', result: '有效延續 3 日', tone: 'positive' },
        { date: '05/02', label: '盤後收入超預期', value: 83, impact: '+3.1%', result: '第 2 日動能衰減', tone: 'neutral' },
        { date: '02/01', label: '指引偏弱但價格高開', value: 38, impact: '-4.6%', result: '成功識別假突破', tone: 'negative' },
      ],
    },
    {
      id: 'factor_southbound_strength', name: '南向資金強度因子', icon: 'flow', markets: ['hk'], type: '資金因子', source: '自建因子',
      desc: '衡量南向資金淨流入強度及持續性。', scene: '港股資金因子與趨勢共振', updated: '昨天 16:30', score: 79,
      metrics: { stability: 86, separation: 74, timeliness: 71, adaptability: 85 },
      aiSummary: '对恒生科技成份股的中短期资金趋势解释力较好，但单日突发流入不宜直接作为方向信号。',
      aiStrength: '连续净流入阶段稳定性较高，对港股市场适配良好。',
      aiRisk: '北水节假日、指数调整和大额被动交易会扭曲短期读数。',
      aiAction: '建议使用 1 小时以上周期，并以 3 日持续性作为验证条件。',
      events: [
        { date: '07/14', label: '連續淨流入加速', value: 87, impact: '+4.2%', result: '資金與價格共振', tone: 'positive' },
        { date: '06/24', label: '單日大額流入', value: 76, impact: '-0.8%', result: '被動調倉噪聲', tone: 'negative' },
        { date: '05/19', label: '流入轉為流出', value: 29, impact: '-3.4%', result: '提前提示走弱', tone: 'positive' },
      ],
    },
    {
      id: 'factor_quality_momentum', name: '質量動量因子', icon: 'factor', markets: ['us', 'hk'], type: '價格因子', source: '平台因子',
      desc: '融合盈利質量與中期動量，識別可持續的相對強勢。', scene: '中線選股後的持有強度判斷', updated: '3 天前', score: 76,
      metrics: { stability: 78, separation: 82, timeliness: 68, adaptability: 77 },
      aiSummary: '跨市场表现均衡，适合中线排序，但对快速风格切换的响应速度一般。',
      aiStrength: '质量约束能减少纯动量因子的追高和基本面陷阱。',
      aiRisk: '在高波动主题行情中可能过早降低强势标的评分。',
      aiAction: '建议用日线做横截面验证，并按美股、港股分别观察评分分布。',
      events: [
        { date: '07/01', label: '質量與動量同步走強', value: 82, impact: '+5.5%', result: '相對基準持續走強', tone: 'positive' },
        { date: '04/11', label: '動量強但質量轉弱', value: 52, impact: '-2.2%', result: '降低追高風險', tone: 'positive' },
        { date: '01/17', label: '市場風格快速切換', value: 63, impact: '+0.4%', result: '反應略有滯後', tone: 'neutral' },
      ],
    },
    {
      id: 'factor_orderflow', name: '主動成交壓力因子', icon: 'depth', markets: ['us'], type: '資金因子', source: '平台因子',
      desc: '將主動買賣成交與大單方向合成壓力評分。', scene: '美股短線訂單流確認', updated: '5 天前', score: 72,
      metrics: { stability: 66, separation: 83, timeliness: 91, adaptability: 62 },
      aiSummary: '对流动性充足的大盘股短线转折较敏感，时效性高，但稳定性依赖逐笔数据质量。',
      aiStrength: '大单方向与主动成交同向时，短线区分度较高。',
      aiRisk: '盘前盘后和低流动性时段容易受到少量大单干扰。',
      aiAction: '建议限定在常规交易时段，并用 1–15 分钟周期验证。',
      events: [
        { date: '07/15 10:20', label: '主動買盤與大單共振', value: 89, impact: '+1.9%', result: '30 分鐘內延續', tone: 'positive' },
        { date: '07/11 15:48', label: '尾盤賣壓突增', value: 24, impact: '-0.7%', result: '次日低開', tone: 'positive' },
        { date: '07/08 08:16', label: '盤前單筆大額成交', value: 81, impact: '+0.1%', result: '低流動性假信號', tone: 'negative' },
      ],
    },
  ];

  const factorCatalog = {
    platform: [
      {
        id: 'platform_low_vol_quality', name: '低波質量因子', icon: 'activity', markets: ['us', 'hk'], type: '價格因子', source: '平台因子',
        desc: '结合低波动、盈利质量与现金流稳定性，识别防御型强势标的。', scene: '震荡或风险偏好下降阶段的稳健筛选', updated: '平台 · 今天 08:40', score: 82,
        metrics: { stability: 89, separation: 78, timeliness: 65, adaptability: 87 },
        aiSummary: '长期稳定性较好，适合观察组合防御能力，但对快速上涨行情响应偏慢。',
        aiStrength: '低波动与质量约束能降低高估值和盈利不确定性带来的回撤。',
        aiRisk: '风险偏好快速回升时可能明显落后高弹性标的。',
        aiAction: '建议按港美股分别验证，并结合日线和月度调仓观察。',
        events: [
          { date: '07/03', label: '市场波动快速上升', value: 88, impact: '+2.6%', result: '相对基准抗跌', tone: 'positive' },
          { date: '04/22', label: '风险偏好回升', value: 61, impact: '+0.7%', result: '表现落后成长股', tone: 'neutral' },
          { date: '02/27', label: '盈利质量改善', value: 84, impact: '+4.1%', result: '稳定走强 12 日', tone: 'positive' },
        ],
      },
      {
        id: 'platform_earnings_revision', name: '盈利预期修正因子', icon: 'trend', markets: ['us'], type: '事件因子', source: '平台因子',
        desc: '跟踪分析师一致预期的上调速度与覆盖面变化。', scene: '美股财报季与盈利预期变化验证', updated: '平台 · 昨天 18:20', score: 81,
        metrics: { stability: 77, separation: 86, timeliness: 83, adaptability: 76 },
        aiSummary: '对盈利预期持续上调的美股具有较好区分度，适合财报季后的中短期验证。',
        aiStrength: '能够过滤一次性超预期，更关注预期连续改善。',
        aiRisk: '分析师覆盖较少的中小盘股票评分可靠性偏低。',
        aiAction: '建议与成交量确认结合，并排除覆盖机构少于 5 家的标的。',
        events: [
          { date: '07/08', label: '一致预期连续上调', value: 92, impact: '+5.4%', result: '延续走强 8 日', tone: 'positive' },
          { date: '05/16', label: '目标价上调但盈利不变', value: 55, impact: '-0.9%', result: '未形成有效趋势', tone: 'neutral' },
          { date: '02/09', label: '盈利预期转为下修', value: 25, impact: '-4.3%', result: '成功提示走弱', tone: 'positive' },
        ],
      },
      {
        id: 'platform_hk_liquidity', name: '港股流动性改善因子', icon: 'flow', markets: ['hk'], type: '资金因子', source: '平台因子',
        desc: '综合成交额、买卖价差和盘口深度，评估港股流动性改善程度。', scene: '港股活跃度回升与资金承接验证', updated: '平台 · 2 天前', score: 75,
        metrics: { stability: 73, separation: 79, timeliness: 82, adaptability: 77 },
        aiSummary: '对成交持续放大且价差收窄的港股更有效，适合观察流动性拐点。',
        aiStrength: '同时考虑成交额和交易摩擦，比单看成交量更完整。',
        aiRisk: '指数调仓和大宗交易可能短暂抬高评分。',
        aiAction: '建议使用 1 小时以上周期，并观察至少三个交易时段。',
        events: [
          { date: '07/10', label: '成交额放大且价差收窄', value: 86, impact: '+3.7%', result: '流动性与价格共振', tone: 'positive' },
          { date: '06/13', label: '指数调仓成交放大', value: 78, impact: '+0.2%', result: '被动成交噪声', tone: 'negative' },
          { date: '04/29', label: '盘口深度持续改善', value: 81, impact: '+2.8%', result: '后续波动下降', tone: 'positive' },
        ],
      },
    ],
    custom: [
      {
        id: 'custom_gap_volume', name: '缺口量能确认因子', icon: 'bar', markets: ['us', 'hk'], type: '事件因子', source: '自建因子',
        desc: '结合跳空幅度、相对成交量和收盘位置验证缺口质量。', scene: '财报、公告及重大事件后的缺口验证', updated: '自建 · 今天 10:12', score: 78,
        metrics: { stability: 75, separation: 84, timeliness: 85, adaptability: 69 },
        aiSummary: '对放量缺口的质量区分较清晰，但跨市场阈值仍需分别校准。',
        aiStrength: '事件触发条件直观，便于解释有效缺口与假突破。',
        aiRisk: '港股和美股成交结构不同，共用阈值可能产生偏差。',
        aiAction: '建议分别使用美股 2 倍量能和港股 1.6 倍量能进行验证。',
        events: [
          { date: '07/12', label: '放量高开并收于高位', value: 90, impact: '+4.9%', result: '有效延续', tone: 'positive' },
          { date: '06/18', label: '缩量跳空', value: 44, impact: '-2.1%', result: '次日回补缺口', tone: 'positive' },
          { date: '03/21', label: '事件日巨量震荡', value: 68, impact: '+0.5%', result: '方向不明确', tone: 'neutral' },
        ],
      },
      {
        id: 'custom_intraday_reversal', name: '日内反转强度因子', icon: 'refresh', markets: ['us'], type: '价格因子', source: '自建因子',
        desc: '衡量开盘方向、VWAP 偏离和尾盘回归形成的日内反转强度。', scene: '美股日内均值回归验证', updated: '自建 · 昨天 14:05', score: 74,
        metrics: { stability: 69, separation: 80, timeliness: 90, adaptability: 58 },
        aiSummary: '对高流动性美股的日内过度反应较敏感，适合常规交易时段验证。',
        aiStrength: '响应速度快，能够量化价格偏离与回归力度。',
        aiRisk: '趋势日中容易连续逆势触发，需结合大盘方向过滤。',
        aiAction: '建议加入指数同向过滤，并排除财报发布当日。',
        events: [
          { date: '07/15 11:10', label: '跌破 VWAP 后快速回收', value: 85, impact: '+1.3%', result: '尾盘继续回升', tone: 'positive' },
          { date: '07/07 10:05', label: '趋势日逆势反转', value: 73, impact: '-1.8%', result: '反转失败', tone: 'negative' },
          { date: '06/28 14:20', label: '尾盘超跌回归', value: 81, impact: '+0.9%', result: '30 分钟内兑现', tone: 'positive' },
        ],
      },
      {
        id: 'custom_hk_auction', name: '港股竞价失衡因子', icon: 'depth', markets: ['hk'], type: '资金因子', source: '自建因子',
        desc: '根据竞价盘不平衡、参考价偏离和最终成交量识别竞价压力。', scene: '港股开市与收市竞价异常验证', updated: '自建 · 4 天前', score: 71,
        metrics: { stability: 64, separation: 76, timeliness: 93, adaptability: 72 },
        aiSummary: '对大型港股竞价压力响应及时，但历史样本数量仍偏少。',
        aiStrength: '聚焦竞价阶段，事件边界清晰且验证时点明确。',
        aiRisk: '样本稀疏，特殊调仓日会显著影响结果。',
        aiAction: '建议扩大样本区间，并单独标注指数调仓和半日市。',
        events: [
          { date: '07/05 09:20', label: '买盘失衡明显扩大', value: 88, impact: '+1.6%', result: '开盘后延续', tone: 'positive' },
          { date: '05/31 15:58', label: '收市竞价异常放量', value: 82, impact: '+0.1%', result: '指数调仓噪声', tone: 'negative' },
          { date: '03/08 09:22', label: '参考价持续下移', value: 27, impact: '-1.2%', result: '成功提示低开', tone: 'positive' },
        ],
      },
    ],
  };

  // 券商集成：已綁定 / 未綁定的實盤賬戶（金額一律以「分(cents)」整數存儲，符合資金規範）
  const brokers = [
    { id: 'futu',  name: '富途 moomoo', bound: true,  acct: 'MM-8821', region: '港美股', currency: 'HKD', latency: '12ms', equity: 12846022 },
    { id: 'tiger', name: '老虎 Tiger',  bound: true,  acct: 'TG-3390', region: '美股',   currency: 'USD', latency: '18ms', equity: 6421050 },
    { id: 'ibkr',  name: 'IBKR 盈透',   bound: false, region: '全球多市場', currency: 'USD', latency: '—', equity: 0 },
  ];

  // 工作流策略庫（已保存策略可被模擬盤/實盤調用）
  const agents = [
    { id: 'mom',  name: '動量突破策略',   market: '美股',   tag: '趨勢',   risk: '中',   winRate: 63, sharpe: 1.92, maxdd: '-9.8%',  saved: '3 天前', sym: 'NVDA',  symbolStates: [{ sym: 'NVDA', state: 'position' }, { sym: 'AAPL', state: 'signal' }, { sym: 'TSLA', state: 'signal' }, { sym: 'MSFT', state: 'signal' }], desc: 'AI 識別放量突破，動量確認後順勢入場，移動止盈、跌破均線離場。' },
    { id: 'rev',  name: '均值回歸策略',   market: '港美股', tag: '震盪',   risk: '中低', winRate: 58, sharpe: 1.54, maxdd: '-7.1%',  saved: '1 週前', sym: 'AAPL',  symbolStates: [{ sym: 'AAPL', state: 'position' }, { sym: 'MSFT', state: 'signal' }, { sym: '00700', state: 'signal' }], desc: '區間震盪中低買高賣，訂單流背離時離場，適合盤整行情。' },
    { id: 'flow', name: '訂單流跟單策略', market: '美股',   tag: '訂單流', risk: '高',   winRate: 55, sharpe: 2.10, maxdd: '-14.2%', saved: '2 天前', sym: 'TSLA',  symbolStates: [{ sym: 'TSLA', state: 'position' }, { sym: 'NVDA', state: 'signal' }, { sym: 'AAPL', state: 'signal' }], desc: '跟蹤公開市場主動成交與大單方向，買賣壓力同向時跟隨建倉，反向掃單即止損。' },
    { id: 'earn', name: '財報漂移策略',   market: '美股',   tag: '事件',   risk: '高',   winRate: 61, sharpe: 1.73, maxdd: '-12.6%', saved: '昨天',   sym: 'MSFT',  symbolStates: [{ sym: 'MSFT', state: 'position' }, { sym: 'META', state: 'signal' }, { sym: 'AAPL', state: 'signal' }], desc: '財報後順勢漂移，結合期權隱含波動與盤後量價建倉。' },
    { id: 'hk',   name: '港股窩輪對沖策略', market: '港股', tag: '對沖',   risk: '中',   winRate: 60, sharpe: 1.48, maxdd: '-6.4%',  saved: '5 天前', sym: '00700', symbolStates: [{ sym: '00700', state: 'position' }, { sym: '09988', state: 'signal' }, { sym: '01810', state: 'signal' }], desc: '正股 + 牛熊證組合對沖，控制回撤，賺取波動與時間價值。' },
  ];

  return {
    symbols, symbolMap, benchmarks, benchmarkMap, genCandles, genBenchmarkCandles, sma, news, stockInsights,
    optionChain, greeks, warrants, level2, backtest, screener,
    chartTypes, timeframes, indicatorCenter, factorCenter, factorCatalog, brokers, agents
  };
})();
