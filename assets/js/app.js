/* ============================================================
   app.js — 交互編排
   把所有子模塊（搜索/對比/週期/類型/指標/警報/佈局/
   自選/窩輪/盤口/策略復盤/交易）
   接成可點擊、可打開的高保真原型
   ============================================================ */

const App = (() => {
  let cur = 'AAPL';
  let watchlistIntroDone = false; // 自選徽標僅首次掛載時做交錯淡入，避免每次選股重渲染都閃動
  let curType = 'candle';
  let curTF = '1d';
  const extendedHoursStorageKey = 'tqx.extendedHours.v1';
  let extOn = localStorage.getItem(extendedHoursStorageKey) !== 'regular';
  let tzLocal = false;
  let adjustMode = 'forward';
  let addedIndicators = [];
  let appliedStudies = [];
  let alertMessages = [{
    id: 1, eventId: 'EVT-AAPL-0942', symbol: 'AAPL', alertKind: 'symbol', ruleType: 'price', type: '價格預警', title: 'AAPL 上穿 228.00',
    detail: '最新價 228.52，已突破設定價格 228.00', time: '09:42 ET', createdAt: Date.now() - 60000, status: 'unread', riskStatus: 'triggered',
  }];
  let alertRules = [];
  let alertBuilderState = { scope: 'symbol', symbolType: 'price', strategyAgentUid: null, strategyCondition: 'drawdown' };
  const D = PandaData;
  const indicatorItems = [...D.indicatorCenter.library, ...D.indicatorCenter.mine];
  const indicatorById = Object.fromEntries(indicatorItems.map(item => [item.id, item]));
  const initialStudyIds = ['ma', 'volume'];
  appliedStudies = initialStudyIds.map(id => ({ ...indicatorById[id], visible: true, appliedMode: indicatorById[id].display }));
  addedIndicators = appliedStudies.map(item => item.name);
  let maLayerItems = [
    { id: 'ma5', name: 'MA5', period: 5, color: '#ffb547', width: 1.3, visible: true, showPrice: true, showName: true },
    { id: 'ma20', name: 'MA20', period: 20, color: '#4d9fff', width: 1.3, visible: true, showPrice: true, showName: true },
    { id: 'ma60', name: 'MA60', period: 60, color: '#b3a9ff', width: 1.3, visible: true, showPrice: true, showName: true },
  ];
  const expandedLayerGroups = new Set();
  let layerSettingsTarget = null;
  let indicatorCenterState = {
    view: 'library',
    category: 'AI 智能指標',
    market: null,
    query: '',
    appliedOnly: false,
    detailId: null,
    loadingId: null,
    pendingApply: null,
  };
  let factorValidationState = {
    selectedId: D.factorCenter[0].id,
    query: '',
    market: null,
    validating: false,
    validatedAt: '今天 09:26',
    selectedEvent: 0,
  };
  let factorAddState = {
    open: false,
    source: 'platform',
    query: '',
    market: 'all',
  };
  let factorPanelOpen = false;
  const indicatorFailedIds = new Set(['option_skew']);
  const favoriteStorageKey = 'tqx.favoriteSymbols.v1';
  const defaultFavoriteSymbols = ['AAPL', 'NVDA', '00700', '09988'];
  let favoriteSymbols = (() => {
    try {
      const saved = localStorage.getItem(favoriteStorageKey);
      const codes = saved === null ? defaultFavoriteSymbols : JSON.parse(saved);
      return new Set(Array.isArray(codes) ? codes.filter(code => D.symbolMap[code]) : defaultFavoriteSymbols);
    } catch (e) {
      return new Set(defaultFavoriteSymbols);
    }
  })();
  let watchlistScope = 'favorites';
  let watchlistQuery = '';
  const workflowFactors = [
    { id: 'ai_momentum_flow', n: 'AI 動量+訂單流因子', d: '結合價格動量、公開市場主動成交與大單方向，適合短中線趨勢確認。' },
    { id: 'earnings_gap', n: '財報缺口延續因子', d: '追蹤財報後跳空、量能與盤前盤後延續性，適合美股財報季復盤。' },
    { id: 'hk_warrant_heat', n: '港股衍生品熱度因子', d: '結合窩輪/牛熊街貨、正股量價與資金溫度，適合港股短線觀察。' },
  ];
  let selectedFactorId = 'ai_momentum_flow';
  const curFactor = () => workflowFactors.find(f => f.id === selectedFactorId) || workflowFactors[0];
  let benchmarkComparison = null;
  let comparisonDraftMode = 'percent';

  /* ---------- 工具函數 ---------- */
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const fmtChg = v => (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
  const cls = v => v >= 0 ? 'up-c' : 'down-c';
  const cur$ = () => D.symbolMap[cur];
  const adjustmentLabel = (symbol = cur) => {
    const s = typeof symbol === 'string' ? D.symbolMap[symbol] : symbol;
    if (!s || s.mkt !== 'hk') return '原始價格';
    return adjustMode === 'forward' ? '前復權' : adjustMode === 'backward' ? '後復權' : '不復權';
  };
  const isLargeTimeframe = (timeframe = curTF) => String(timeframe).toLowerCase() === '1d';
  let demoUsMinutes = 4 * 60 + 32;

  function symbolMarketProfile(symbol = cur) {
    const s = typeof symbol === 'string' ? (D.symbolMap[symbol] || D.symbolMap[cur]) : symbol;
    const isHK = s && s.mkt === 'hk';
    const marketMinutes = isHK ? (demoUsMinutes + 12 * 60) % (24 * 60) : demoUsMinutes;
    let phase = '休市';
    if (isHK) {
      if (marketMinutes >= 9 * 60 && marketMinutes < 9.5 * 60) phase = '開市前時段';
      else if (marketMinutes < 12 * 60 && marketMinutes >= 9.5 * 60) phase = '早市';
      else if (marketMinutes >= 12 * 60 && marketMinutes < 13 * 60) phase = '午休';
      else if (marketMinutes >= 13 * 60 && marketMinutes < 16 * 60) phase = '午市';
      else if (marketMinutes >= 16 * 60 && marketMinutes < 16 * 60 + 10) phase = '收市競價';
    } else {
      if (marketMinutes >= 4 * 60 && marketMinutes < 9.5 * 60) phase = '盤前';
      else if (marketMinutes >= 9.5 * 60 && marketMinutes < 16 * 60) phase = '常規交易';
      else if (marketMinutes >= 16 * 60 && marketMinutes < 20 * 60) phase = '盤後';
    }
    const hour = Math.floor(marketMinutes / 60), minute = marketMinutes % 60;
    const price = Number((s || {}).last || 0);
    const hkTick = price < 10 ? .01 : price < 20 ? .02 : price < 100 ? .05 : price < 200 ? .10 : price < 500 ? .20 : .50;
    return {
      market: isHK ? 'hk' : 'us', label: isHK ? '港股' : '美股', exchange: isHK ? 'HKEX' : 'NASDAQ',
      currency: (s || {}).currency || (isHK ? 'HKD' : 'USD'), boardLot: Number((s || {}).boardLot || 1),
      tickSize: isHK ? hkTick : .01, timezone: isHK ? '香港 HKT' : '美東 ET', phase,
      exchangeTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${isHK ? 'HKT' : 'ET'}`,
    };
  }

  function remapEventBarIndices(remap) {
    if (typeof remap !== 'function') return;
    const remapItem = item => {
      if (item && Number.isFinite(Number(item.barIndex))) item.barIndex = remap(item.barIndex);
    };
    runningAgents.forEach(agent => { remapItem(agent); remapItem(agent.alert); });
    tradeEvents.forEach(remapItem);
    alertMessages.forEach(remapItem);
  }

  function toast(msg, kind = '') {
    const now = Date.now();
    if (toast.last && toast.last.msg === msg && now - toast.last.at < 1400) return;
    toast.last = { msg, at: now };
    $$('#toastWrap .toast').forEach(item => item.remove());
    const t = el('div', 'toast ' + kind, `<span class="ic">${IC(kind === 'ai' ? 'ai' : kind === 'warn' ? 'warn' : 'check', 15)}</span><span>${msg}</span>`);
    $('#toastWrap').appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = '.3s'; setTimeout(() => t.remove(), 300); }, 2600);
  }
  function demoToast(msg, kind = 'warn') { toast('原型演示：' + msg, kind); }

  function isFavorite(code) { return favoriteSymbols.has(code); }
  function favoriteButton(code, compact = false) {
    const on = isFavorite(code);
    const label = on ? '取消收藏' : '加入自選';
    return `<button class="favorite-btn ${on ? 'on' : ''} ${compact ? 'compact' : ''}" type="button" data-favorite-code="${code}" aria-pressed="${on}" aria-label="${label} ${code}" title="${label}" onclick="event.stopPropagation();App.toggleFavorite('${code}',event)">${IC('star', compact ? 14 : 16)}</button>`;
  }
  function syncFavoriteButtons(code) {
    const on = isFavorite(code);
    $$(`.favorite-btn[data-favorite-code="${code}"]`).forEach(button => {
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-label', `${on ? '取消收藏' : '加入自選'} ${code}`);
      button.title = on ? '取消收藏' : '加入自選';
    });
  }
  function toggleFavorite(code, event) {
    if (event) event.stopPropagation();
    const symbol = D.symbolMap[code]; if (!symbol) return;
    const adding = !isFavorite(code);
    if (adding) favoriteSymbols.add(code); else favoriteSymbols.delete(code);
    try { localStorage.setItem(favoriteStorageKey, JSON.stringify([...favoriteSymbols])); } catch (e) {}
    if (curTab === 'watchlist') renderWatchlist();
    syncFavoriteButtons(code);
    toast(adding ? `${code} 已加入自選` : `${code} 已從自選移除`);
  }

  function updateAlertSignal() {
    const signal = $('#alertSignal');
    const button = $('#alertCenterBtn');
    if (!signal || !button) return;
    const unread = alertMessages.some(a => a.status === 'unread');
    signal.classList.toggle('on', unread);
    button.classList.toggle('has-alert', unread);
    button.setAttribute('aria-label', unread ? '有未讀預警消息' : '預警消息');
  }

  function nextAlertEventId(symbol, now = Date.now()) {
    return `EVT-${symbol}-${String(now).slice(-6)}`;
  }

  function symbolAlertImpact(symbol) {
    const positions = [];
    Object.entries(positionBook).forEach(([accountId, items]) => {
      const position = (items || []).find(item => item.sym === symbol && Number(item.qty) !== 0);
      if (!position) return;
      const account = accountByAnyId(accountId);
      positions.push({
        accountId, accountName: account ? account.name : accountId,
        qty: Number(position.qty), avg: Number(position.avg || 0), mode: brokerById(accountId) ? 'live' : 'sim',
      });
    });
    const strategies = runningAgents
      .filter(agent => agent.sym === symbol && !accountHalted(agent.account))
      .map(agent => {
        const account = accountByAnyId(agent.account);
        return {
          uid: agent.uid, name: agent.name, accountId: agent.account,
          accountName: account ? account.name : agent.accountName, mode: agent.mode,
          conditionTriggered: Boolean(agent.alert),
        };
      });
    const accountIds = [...new Set(positions.map(item => item.accountId).concat(strategies.map(item => item.accountId)))];
    return { symbol, positions, strategies, accountIds, accountCount: accountIds.length, strategyCount: strategies.length };
  }

  function alertImpact(a) {
    if (a && a.impact) return a.impact;
    return symbolAlertImpact(a ? a.symbol : cur);
  }

  function relatedAlertMessages(a) {
    if (!a) return [];
    const eventId = a.eventId || `legacy-${a.id}`;
    return alertMessages.filter(item => (item.eventId || `legacy-${item.id}`) === eventId);
  }

  function alertEventGroups() {
    const groups = new Map();
    alertMessages.forEach(item => {
      const eventId = item.eventId || `legacy-${item.id}`;
      if (!groups.has(eventId)) groups.set(eventId, []);
      groups.get(eventId).push(item);
    });
    return [...groups.entries()].map(([eventId, items]) => ({ eventId, items }));
  }

  function alertImpactSummary(impact, strategyTriggered = false) {
    if (!impact || (!impact.accountCount && !impact.strategyCount)) return '未影響當前賬戶持倉或運行策略';
    const parts = [];
    if (impact.accountCount) parts.push(`影響 ${impact.accountCount} 個賬戶`);
    if (impact.positions.length) parts.push(`${impact.positions.length} 筆持倉`);
    if (impact.strategyCount) parts.push(`${impact.strategyCount} 個運行策略`);
    if (impact.strategyCount) parts.push(strategyTriggered ? '已觸發策略條件' : '策略條件尚未觸發');
    return parts.join(' · ');
  }

  function openAlertMessages() {
    const userStatusText = { unread: '未確認', acknowledged: '已知曉' };
    const riskStatusText = { active: '觸發中', triggered: '已觸發', recovered: '已恢復' };
    const groups = alertEventGroups();
    const content = groups.length ? groups.map(group => {
      const explicitSymbolMessage = group.items.find(item => item.alertKind !== 'strategy' && !item.agentUid) || null;
      const symbolMessage = explicitSymbolMessage || group.items[0];
      const strategyMessages = group.items.filter(item => item.alertKind === 'strategy' || item.agentUid);
      const primary = strategyMessages[0] || symbolMessage;
      const userStatus = group.items.some(item => item.status === 'unread') ? 'unread' : 'acknowledged';
      const riskStatus = strategyMessages.length ? 'active' : (primary.riskStatus || (primary.status === 'resolved' ? 'recovered' : 'triggered'));
      const impact = alertImpact(symbolMessage);
      const upgraded = strategyMessages.length > 0;
      const sourceLabel = upgraded && explicitSymbolMessage ? '標的事件 · 已升級策略' : upgraded ? '策略運行事件' : '標的事件';
      const strategyDetail = upgraded && explicitSymbolMessage ? `<div class="triggered-alert-upgrade">${IC('charttype', 11)} ${strategyMessages.map(item => item.title).join(' · ')}</div>` : '';
      return `
      <div class="triggered-alert ${userStatus} risk-${riskStatus}">
        <div class="triggered-alert-icon ${upgraded ? 'strategy' : 'symbol'}">${IC(upgraded ? 'charttype' : 'alert', 16)}</div>
        <div class="triggered-alert-main">
          <div class="row-sb"><b>${symbolMessage.title}</b><span class="triggered-alert-statuses"><span class="triggered-alert-kind ${upgraded ? 'strategy' : 'symbol'}">${sourceLabel}</span><span class="triggered-alert-risk ${riskStatus}">${riskStatusText[riskStatus] || '已觸發'}</span><span class="triggered-alert-status ${userStatus}">${userStatusText[userStatus]}</span></span></div>
          <p>${symbolMessage.detail}</p>
          ${strategyDetail}
          <div class="triggered-alert-impact">${IC('target', 11)} ${alertImpactSummary(impact, upgraded)}</div>
          <div class="triggered-alert-foot"><div class="triggered-alert-meta"><span>${symbolMessage.type}</span><span>${symbolMessage.time}</span><span>${group.eventId}</span></div><div class="triggered-alert-actions"><button onclick="App.locateAlert('${String(primary.id)}')">查看詳情</button>${userStatus === 'unread' ? `<button class="primary" onclick="App.alertStatus('${String(primary.id)}','acknowledged')">確認知曉</button>` : ''}</div></div>
        </div>
      </div>`;
    }).join('') : `<div class="empty"><div class="ei">${IC('alert', 30)}</div>暫無已觸發預警</div>`;
    const unread = groups.filter(group => group.items.some(item => item.status === 'unread')).length;
    const acknowledged = groups.length - unread;
    const activeRules = alertRules.filter(rule => rule.active && (
      rule.alertKind === 'symbol'
      || runningAgents.some(agent => agent.uid === rule.agentUid && !accountHalted(agent.account))
    ));
    const symbolRuleCount = activeRules.filter(rule => rule.alertKind === 'symbol').length;
    const strategyRuleCount = activeRules.filter(rule => rule.alertKind === 'strategy').length;
    const suspendedRuleCount = alertRules.length - activeRules.length;
    const ruleSummary = alertRules.length ? `<div class="alert-rule-summary"><span>${IC('ok', 12)} 監控中 ${activeRules.length}</span><small>標的 ${symbolRuleCount} · 策略 ${strategyRuleCount}${suspendedRuleCount ? ` · 已暫停 ${suspendedRuleCount}` : ''}</small></div>` : '';
    modal(IC('alert', 17) + ' 預警消息', `
      <div class="alert-message-summary"><span>未確認 ${unread} · 已知曉 ${acknowledged} · 事件 ${groups.length}</span><span>行情事件自動關聯賬戶與策略</span></div>
      ${ruleSummary}
      <div class="triggered-alert-list">${content}</div>`,
      [{ t: '關閉' }, ...(unread ? [{ t: '全部知曉', onclick: "App.ackAllAlerts()" }] : []), { t: '創建新警報', cls: 'primary', onclick: "App.closeModal();App.open('alert')" }]);
  }

  function setAlertStatus(id, status) {
    const a = alertMessages.find(x => String(x.id) === String(id));
    if (!a || status !== 'acknowledged') return;
    relatedAlertMessages(a).forEach(item => {
      item.status = 'acknowledged';
      const strategy = item.agentUid ? runningAgents.find(x => x.uid === item.agentUid) : null;
      if (strategy && strategy.alert) strategy.alert.status = 'acknowledged';
    });
    updateAlertSignal(); if (tradeOpen) renderTrade(); openAlertMessages();
    toast('已確認知曉；風險是否恢復將由系統狀態更新');
  }

  function acknowledgeAllAlerts() {
    alertMessages.forEach(a => { if (a.status === 'unread') a.status = 'acknowledged'; });
    runningAgents.forEach(a => { if (a.alert && a.alert.status === 'unread') a.alert.status = 'acknowledged'; });
    updateAlertSignal(); if (tradeOpen) renderTrade(); openAlertMessages(); toast('全部未確認預警已標記為已知曉');
  }

  let alertLocateTimer = null;
  function showAlertLocateFeedback(title, detail) {
    const stage = $('.chart-stage'); if (!stage) return;
    const previous = stage.querySelector('.alert-locate-feedback');
    if (previous) previous.remove();
    const feedback = el('div', 'alert-locate-feedback', `<span class="ic">${IC('target', 14)}</span><span><b>${title}</b><small>${detail}</small></span>`);
    feedback.setAttribute('role', 'status');
    stage.appendChild(feedback);
    stage.classList.remove('locating-alert'); void stage.offsetWidth; stage.classList.add('locating-alert');
    clearTimeout(alertLocateTimer);
    alertLocateTimer = setTimeout(() => { feedback.remove(); stage.classList.remove('locating-alert'); }, 3200);
  }

  function highlightStrategyAlert() {
    requestAnimationFrame(() => {
      const target = $('.strategy-monitor-alert'); if (!target) return;
      target.classList.remove('locate'); void target.offsetWidth; target.classList.add('locate');
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      setTimeout(() => target.classList.remove('locate'), 2200);
    });
  }

  function alertImpactDetail(impact, strategyTriggered = false) {
    if (!impact || (!impact.positions.length && !impact.strategies.length)) return `
      <div class="event-state-card"><span>${IC('info', 18)}</span><div><b>未影響當前賬戶或策略</b><p>本次只記錄標的行情事件；目前沒有相關持倉或以該標的為運行對象的策略。</p></div></div>`;
    const positionRows = impact.positions.map(item => `
      <div class="alert-impact-row"><span>${IC(item.mode === 'live' ? 'zap' : 'charttype', 12)}</span><div><b>${item.accountName}</b><small>${item.mode === 'live' ? '實盤' : '模擬盤'} · 持倉 ${item.qty} 股 · 成本 ${item.avg.toFixed(2)}</small></div><em>持倉影響</em></div>`).join('');
    const strategyRows = impact.strategies.map(item => `
      <div class="alert-impact-row strategy"><span>${IC('charttype', 12)}</span><div><b>${item.name}</b><small>${item.accountName} · 運行標的 ${impact.symbol}</small></div><em class="${strategyTriggered ? 'triggered' : ''}">${strategyTriggered ? '策略條件已觸發' : '尚未觸發策略條件'}</em></div>`).join('');
    return `<section class="alert-impact-detail"><header><b>自動影響分析</b><span>${alertImpactSummary(impact, strategyTriggered)}</span></header>${positionRows}${strategyRows}</section>`;
  }

  function locateAlert(id) {
    const a = alertMessages.find(x => String(x.id) === String(id)); if (!a) return;
    const related = relatedAlertMessages(a);
    const strategyAlert = related.find(item => item.agentUid && runningAgents.some(agent => agent.uid === item.agentUid));
    closeModal();
    if (strategyAlert) {
      const strategy = runningAgents.find(x => x.uid === strategyAlert.agentUid);
      if (strategy) {
        locateStrategyChart(strategy.uid, 'alert');
        return;
      }
    }
    if (a.symbol && D.symbolMap[a.symbol]) select(a.symbol);
    PandaChart.focusBar(Math.max(0, PandaChart.candles.length - 1), 48);
    showAlertLocateFeedback(`${a.symbol || '相關標的'} · ${a.type}`, a.detail || '已切換至相關圖表');
    const impact = alertImpact(a);
    modal(IC('alert', 17) + ` 事件解釋 · ${a.symbol || '預警'}`, `
      <div class="event-context-banner alert"><span>${IC('alert', 14)}</span><div><b>${a.title}</b><small>${a.detail}</small></div><em>${a.time}</em></div>
      <div class="alert-event-id">${IC('link', 11)} 統一事件 ${a.eventId || `legacy-${a.id}`}</div>
      ${alertImpactDetail(impact, false)}
      <div class="event-state-card"><span>${IC('info', 18)}</span><div><b>${impact.strategyCount ? '已關聯策略，但尚未觸發策略條件' : '此事件沒有策略執行鏈路'}</b><p>${impact.strategyCount ? '行情事件只作为策略影响背景展示；只有回撤、保护价、滑点等策略内部条件达到阈值，才会升级为策略预警。' : '没有信号、风控、订单或成交链路，因此不生成虚构的交易解释。'}</p></div></div>`,
      [{ t: '關閉', cls: 'primary' }]);
  }

  const symbolAlertTypeMeta = {
    price: { label: '價格', icon: 'target' },
    change: { label: '漲跌幅', icon: 'trending-up' },
    indicator: { label: '指標交叉', icon: 'indicators' },
    flow: { label: '訂單流大單', icon: 'flow' },
  };

  function activeAlertStrategyAgents() {
    return runningAgents.filter(agent => !accountHalted(agent.account));
  }

  function alertStrategyAgent() {
    const agents = activeAlertStrategyAgents();
    let agent = agents.find(item => item.uid === alertBuilderState.strategyAgentUid);
    if (!agent) {
      agent = agents.find(item => item.account === acctId()) || agents[0] || null;
      alertBuilderState.strategyAgentUid = agent ? agent.uid : null;
    }
    return agent;
  }

  function openAlertBuilder() {
    alertBuilderState = { scope: 'symbol', symbolType: 'price', strategyAgentUid: null, strategyCondition: 'drawdown' };
    modal(IC('alert', 17) + ' 創建警報', `<div id="alertBuilder"></div>`,
      [{ t: '取消' }, { t: '創建警報', cls: 'primary', onclick: 'App.createAlert()' }]);
    renderAlertBuilder();
  }

  function setAlertScope(scope) {
    if (!['symbol', 'strategy'].includes(scope)) return;
    alertBuilderState.scope = scope;
    renderAlertBuilder();
  }

  function setSymbolAlertType(type) {
    if (!symbolAlertTypeMeta[type]) return;
    alertBuilderState.symbolType = type;
    renderAlertBuilder();
  }

  function setStrategyAlertAgent(uid) {
    alertBuilderState.strategyAgentUid = uid;
    renderAlertBuilder();
  }

  function setStrategyAlertCondition(condition) {
    alertBuilderState.strategyCondition = condition;
    renderAlertBuilder();
  }

  function symbolAlertConditionFields() {
    const s = cur$();
    const market = symbolMarketProfile(cur);
    const type = alertBuilderState.symbolType;
    if (type === 'change') return `
      <div class="field-row"><div class="field"><label>漲跌條件</label><select id="alertChangeCondition"><option value="rise">當日漲幅達到</option><option value="fall">當日跌幅達到</option><option value="absolute">當日振幅達到</option></select></div>
      <div class="field"><label>百分比</label><div class="field-unit"><input id="alertChangeValue" type="number" min="0.1" step="0.1" value="5.0"><span>%</span></div></div></div>
      <div class="alert-condition-help">按交易所當日基準價計算；港股與美股分別使用各自交易日。</div>`;
    if (type === 'indicator') return `
      <div class="field-row"><div class="field"><label>交叉對象</label><select id="alertIndicatorPair"><option value="MA5 / MA20">MA5 / MA20</option><option value="MA20 / MA60">MA20 / MA60</option><option value="價格 / MA20">價格 / MA20</option><option value="MACD / 信號線">MACD / 信號線</option></select></div>
      <div class="field"><label>方向</label><select id="alertIndicatorDirection"><option value="上穿">上穿</option><option value="下穿">下穿</option></select></div></div>
      <div class="alert-condition-help">按當前圖表週期 ${curTF} 判定，只在 K 線收盤確認後觸發一次。</div>`;
    if (type === 'flow') {
      const defaultAmount = market.market === 'hk' ? 2000000 : 500000;
      return `<div class="field-row"><div class="field"><label>大單條件</label><select id="alertFlowCondition"><option value="主動買入單筆達到">主動買入單筆達到</option><option value="主動賣出單筆達到">主動賣出單筆達到</option><option value="任一方向單筆達到">任一方向單筆達到</option><option value="5 分鐘淨主動買入達到">5 分鐘淨主動買入達到</option></select></div>
      <div class="field"><label>成交金額</label><div class="field-unit"><input id="alertFlowValue" type="number" min="10000" step="10000" value="${defaultAmount}"><span>${market.currency}</span></div></div></div>
      <div class="alert-condition-help">基於可獲得的公開市場逐筆成交與主動方向推斷，不包含非公開流動性。</div>`;
    }
    return `<div class="field-row"><div class="field"><label>價格條件</label><select id="alertPriceCondition"><option value="上穿">價格上穿</option><option value="下穿">價格下穿</option><option value="高於">持續高於</option><option value="低於">持續低於</option></select></div>
      <div class="field"><label>觸發價</label><div class="field-unit"><input id="alertPriceValue" type="number" min="${market.tickSize}" step="${market.tickSize}" value="${(s.last * 1.03).toFixed(2)}"><span>${market.currency}</span></div></div></div>
      <div class="alert-condition-help">最新價 ${s.last.toFixed(2)} ${market.currency} · 最小價位 ${market.tickSize.toFixed(2)}</div>`;
  }

  function strategyAlertConditionFields(agent) {
    if (!agent) return `<div class="alert-strategy-empty">${IC('charttype', 22)}<b>暫無運行中的策略</b><span>策略預警必須綁定運行實例及其標的，啟動策略後才能創建。</span></div>`;
    const market = symbolMarketProfile(agent.sym);
    const condition = alertBuilderState.strategyCondition;
    const input = condition === 'execution'
      ? `<div class="field"><label>滑點閾值</label><div class="field-unit"><input id="alertStrategyValue" type="number" min="0.01" step="0.01" value="0.15"><span>%</span></div></div>`
      : condition === 'stop'
        ? `<div class="field"><label>保護價類型</label><select id="alertStrategyValue"><option value="止損價 ${Number(agent.sl).toFixed(2)}">觸及止損價 ${Number(agent.sl).toFixed(2)}</option><option value="止盈價 ${Number(agent.tp).toFixed(2)}">觸及止盈價 ${Number(agent.tp).toFixed(2)}</option><option value="移動止損 ${Number(agent.trail).toFixed(2)}">觸及移動止損 ${Number(agent.trail).toFixed(2)}</option></select></div>`
        : `<div class="field"><label>${condition === 'drawdown' ? '回撤閾值' : condition === 'pnl_gain' ? '浮盈閾值' : '浮虧閾值'}</label><div class="field-unit"><input id="alertStrategyValue" type="number" min="0.1" step="0.1" value="${condition === 'drawdown' ? '2.0' : '3.0'}"><span>%</span></div></div>`;
    return `<div class="field-row"><div class="field"><label>策略條件</label><select id="alertStrategyCondition" onchange="App.alertStrategyCondition(this.value)">
        <option value="drawdown" ${condition === 'drawdown' ? 'selected' : ''}>策略最大回撤達到</option>
        <option value="pnl_loss" ${condition === 'pnl_loss' ? 'selected' : ''}>持倉浮虧達到</option>
        <option value="pnl_gain" ${condition === 'pnl_gain' ? 'selected' : ''}>持倉浮盈達到</option>
        <option value="stop" ${condition === 'stop' ? 'selected' : ''}>觸及策略保護價</option>
        <option value="execution" ${condition === 'execution' ? 'selected' : ''}>訂單執行滑點超限</option>
      </select></div>${input}</div>
      <div class="strategy-alert-snapshot"><span><small>運行標的</small><b>${agent.sym} · ${market.label}</b></span><span><small>入場價</small><b>${Number(agent.entry).toFixed(2)} ${market.currency}</b></span><span><small>止損 / 止盈</small><b>${Number(agent.sl).toFixed(2)} / ${Number(agent.tp).toFixed(2)}</b></span></div>
      <div class="alert-condition-help">條件只監測「${agent.name}」在 ${agent.sym} 上的運行實例；策略停止後規則自動失效。</div>`;
  }

  function renderAlertBuilder() {
    const root = $('#alertBuilder'); if (!root) return;
    const strategyAgents = activeAlertStrategyAgents();
    const strategy = alertStrategyAgent();
    const symbolMode = alertBuilderState.scope === 'symbol';
    const currentImpact = symbolAlertImpact(cur);
    root.innerHTML = `
      <div class="alert-builder-label">監控對象</div>
      <div class="alert-scope-tabs" role="tablist">
        <button class="${symbolMode ? 'on' : ''}" onclick="App.alertScope('symbol')">${IC('alert', 13)}<span><b>當前標的</b><small>觸發後自動分析賬戶與策略影響</small></span></button>
        <button class="${!symbolMode ? 'on strategy' : ''}" onclick="App.alertScope('strategy')">${IC('charttype', 13)}<span><b>運行策略</b><small>監測策略自身風控與執行條件</small></span></button>
      </div>
      ${symbolMode ? `
        <div class="alert-context-card"><span>當前標的</span><b>${cur} · ${cur$().name}</b><em>${symbolMarketProfile(cur).label} · ${curTF}</em></div>
        <div class="alert-impact-preview">${IC('target', 12)} <span>觸發後將自動檢查</span><b>${currentImpact.accountCount} 個賬戶 · ${currentImpact.positions.length} 筆持倉 · ${currentImpact.strategyCount} 個運行策略</b></div>
        <div class="field"><label>警報類型</label><div class="alert-type-grid">${Object.entries(symbolAlertTypeMeta).map(([id, item]) => `<button class="${alertBuilderState.symbolType === id ? 'on' : ''}" onclick="App.alertSymbolType('${id}')">${IC(item.icon, 13)}<span>${item.label}</span></button>`).join('')}</div></div>
        <div class="alert-condition-panel">${symbolAlertConditionFields()}</div>` : `
        ${strategyAgents.length ? `<div class="field"><label>運行中的策略與標的</label><select id="alertStrategyAgent" onchange="App.alertStrategyAgent(this.value)">${strategyAgents.map(agent => {
          const account = accountByAnyId(agent.account);
          return `<option value="${agent.uid}" ${strategy && strategy.uid === agent.uid ? 'selected' : ''}>${agent.name} · ${agent.sym} · ${(account || {}).name || agent.accountName}</option>`;
        }).join('')}</select></div>` : ''}
        <div class="alert-condition-panel strategy">${strategyAlertConditionFields(strategy)}</div>`}
      <div class="field alert-notify-field"><label>通知方式</label><div class="pill-grp"><span class="pill on">站內信推送</span><span class="pill on">郵件</span></div></div>`;
  }

  function symbolAlertRulePayload() {
    const s = cur$();
    const type = alertBuilderState.symbolType;
    if (type === 'change') {
      const condition = ($('#alertChangeCondition') || {}).value || 'rise';
      const value = Number(($('#alertChangeValue') || {}).value || 5);
      const map = { rise: '當日漲幅達到', fall: '當日跌幅達到', absolute: '當日振幅達到' };
      return { type: '漲跌幅預警', title: `${cur} ${map[condition]} ${value.toFixed(1)}%`, detail: `最新漲跌幅 ${fmtChg(s.chg)}，監測條件為${map[condition]} ${value.toFixed(1)}%`, ruleType: type };
    }
    if (type === 'indicator') {
      const pair = ($('#alertIndicatorPair') || {}).value || 'MA5 / MA20';
      const direction = ($('#alertIndicatorDirection') || {}).value || '上穿';
      return { type: '指標交叉預警', title: `${cur} · ${pair} ${direction}`, detail: `${curTF} 週期收盤確認：${pair} 已${direction}`, ruleType: type };
    }
    if (type === 'flow') {
      const condition = ($('#alertFlowCondition') || {}).value || '主動買入單筆達到';
      const value = Number(($('#alertFlowValue') || {}).value || 500000);
      const currency = symbolMarketProfile(cur).currency;
      return { type: '訂單流大單預警', title: `${cur} · ${condition}`, detail: `公開市場訂單流達到 ${value.toLocaleString()} ${currency} 閾值`, ruleType: type };
    }
    const condition = ($('#alertPriceCondition') || {}).value || '上穿';
    const value = Number(($('#alertPriceValue') || {}).value || s.last);
    const currency = symbolMarketProfile(cur).currency;
    return { type: '價格預警', title: `${cur} 價格${condition} ${value.toFixed(2)}`, detail: `最新價 ${s.last.toFixed(2)} ${currency}，監測條件為價格${condition} ${value.toFixed(2)}`, ruleType: 'price' };
  }

  function strategyAlertRulePayload(agent) {
    const condition = alertBuilderState.strategyCondition;
    const rawValue = ($('#alertStrategyValue') || {}).value;
    const labels = { drawdown: '策略最大回撤', pnl_loss: '持倉浮虧', pnl_gain: '持倉浮盈', stop: '策略保護價', execution: '訂單執行滑點' };
    const conditionText = condition === 'stop' ? rawValue : `${labels[condition]}達到 ${Number(rawValue || 0).toFixed(2)}%`;
    return {
      type: '策略預警', title: `${agent.name} · ${agent.sym} · ${labels[condition]}`,
      detail: `${conditionText}；僅監測該運行實例及其標的`, ruleType: condition,
    };
  }

  function recentSymbolAlert(symbol, now = Date.now()) {
    return alertMessages.find(item =>
      item.symbol === symbol
      && item.alertKind !== 'strategy'
      && !item.agentUid
      && now - Number(item.createdAt || 0) <= 5 * 60 * 1000
    ) || null;
  }

  function createAlert() {
    const strategy = alertBuilderState.scope === 'strategy' ? alertStrategyAgent() : null;
    if (alertBuilderState.scope === 'strategy' && !strategy) {
      toast('暫無運行中的策略，無法創建策略預警', 'warn');
      return;
    }
    const payload = strategy ? strategyAlertRulePayload(strategy) : symbolAlertRulePayload();
    const alertKind = strategy ? 'strategy' : 'symbol';
    const symbol = strategy ? strategy.sym : cur;
    const rule = {
      id: `rule_${Date.now()}`, alertKind, agentUid: strategy ? strategy.uid : null,
      account: strategy ? strategy.account : null, symbol, createdAt: Date.now(), active: true, ...payload,
    };
    alertRules.unshift(rule);
    closeModal();
    toast(`${alertKind === 'strategy' ? '策略' : '標的'}警報已創建 · ${symbol}`);
    setTimeout(() => {
      const triggeredAt = Date.now();
      const activeStrategy = rule.agentUid ? runningAgents.find(item => item.uid === rule.agentUid && !accountHalted(item.account)) : null;
      if (!rule.active || (rule.alertKind === 'strategy' && !activeStrategy)) return;
      const relatedSymbolEvent = activeStrategy ? recentSymbolAlert(rule.symbol, triggeredAt) : null;
      const impact = symbolAlertImpact(rule.symbol);
      const message = {
        id: `alert_${triggeredAt}`, eventId: relatedSymbolEvent ? relatedSymbolEvent.eventId : nextAlertEventId(rule.symbol, triggeredAt),
        symbol: rule.symbol, alertKind: rule.alertKind, ruleType: rule.ruleType,
        type: rule.type, title: rule.title, detail: rule.detail, time: '剛剛', status: 'unread',
        riskStatus: rule.alertKind === 'strategy' ? 'active' : 'triggered',
        account: rule.account, agentUid: rule.agentUid, impact, createdAt: triggeredAt,
      };
      alertMessages.unshift(message);
      if (activeStrategy) {
        message.price = activeStrategy.entry;
        message.barIndex = Math.max(0, PandaChart.candles.length - 1);
        activeStrategy.alert = { title: message.title, detail: message.detail, time: message.time, status: message.status, riskStatus: message.riskStatus, price: message.price, barIndex: message.barIndex, eventId: message.eventId };
        logStrategyRuntime('warn', message.title, message.detail, activeStrategy.account, activeStrategy.uid);
        surfaceStrategyAlerts([activeStrategy]);
      } else {
        updateAlertSignal();
        toast(`${rule.symbol} 標的預警已觸發，已發送站內信`, 'warn');
      }
    }, 900);
  }

  /* ============================================================
     圖表頭部 + 圖例
     ============================================================ */
  function renderHead() {
    const s = cur$();
    const extToggle = $('#extToggle');
    if (extToggle) {
      const available = s.mkt === 'us' && !isLargeTimeframe();
      extToggle.hidden = !available;
      extToggle.classList.toggle('on', extOn);
      extToggle.setAttribute('aria-pressed', String(extOn));
      extToggle.setAttribute('aria-label', extOn ? '切換為僅常規時段' : '切換為包含盤前盤後');
      extToggle.title = extOn ? '目前包含美股盤前與盤後成交；點擊切換為僅常規時段' : '目前只顯示美股常規交易；點擊加入盤前盤後';
      extToggle.innerHTML = `<span class="ic">${IC('ext', 16)}</span><span>${extOn ? '含盤前盤後' : '僅常規時段'}</span>`;
    }
    const o = (s.last * 0.992).toFixed(2), h = (s.last * 1.006).toFixed(2), l = (s.last * 0.988).toFixed(2);
    $('#chartHead').innerHTML = `
      <div class="ch-price">
        <span class="last ${cls(s.chg)}">${s.last.toFixed(2)}</span>
        <span class="chg ${cls(s.chg)}">${(s.chg >= 0 ? '+' : '') + (s.last * s.chg / 100).toFixed(2)} (${fmtChg(s.chg)})</span>
      </div>
      <div class="ch-ohlc">
        <span>開<b>${o}</b></span><span>高<b class="up-c">${h}</b></span>
        <span>低<b class="down-c">${l}</b></span><span>量<b>${s.vol}</b></span>
        <span>${s.mkt === 'us' ? '盤前' : '昨收'}<b>${s.pp.toFixed(2)}</b></span>
      </div>
      <div class="ch-tags">
        <span class="ch-tag">${tzLocal ? '本地時區' : (s.mkt === 'us' ? '美東 ET' : '香港 HKT')}</span>
        ${s.mkt === 'us' && !isLargeTimeframe() ? `<span class="ch-tag session-state ${extOn ? 'extended' : 'regular'}">${extOn ? '含延長時段' : '僅常規時段'}</span>` : ''}
        ${benchmarkComparison ? `<button class="ch-tag compare-active-tag" type="button" onclick="App.open('compare')" title="修改基準對比">${IC('compare', 10)} ${cur} / ${benchmarkComparison.code} · ${benchmarkComparison.mode === 'ratio' ? '比值' : '相對%'}</button>` : ''}
        <span class="ch-tag">市值 ${s.cap}</span>
        <span class="ch-tag">PE ${s.pe}</span>
        ${s.mkt === 'hk' ? `<span class="ch-tag">${adjustmentLabel(s)}</span>` : ''}
      </div>`;
    renderTradingContext();
    renderChartState();
  }

  function renderLegend() {
    const groups = chartLayerGroups();
    let h = `<section class="layer-manager">
      <header class="layer-manager-head"><span>${IC('indicators', 13)}<b>指標</b><em>${groups.length}</em></span></header>
      <div class="layer-manager-groups">${groups.length ? groups.map(renderChartLayerGroup).join('') : `
        <div class="layer-manager-empty">${IC('indicators', 19)}<b>暫無指標</b><span>點擊「指標」添加。</span></div>`}</div>
    </section>`;
    const selectedOrderId = selectedTradeContext && String(selectedTradeContext.id || '').startsWith('order_') ? String(selectedTradeContext.id).slice(6) : '';
    const hasOrderException = orderRecords.some(order => order.account === acctId() && order.sym === cur && ['partial', 'rejected'].includes(order.status));
    const selectedOrder = selectedOrderId ? orderRecords.find(order => order.id === selectedOrderId && order.account === acctId() && order.sym === cur) : null;
    if ((markerLayerState.critical && hasOrderException) || selectedOrder) h += `<div class="layer-runtime-hint"><span class="legend-trade-marker process">${selectedOrder && selectedOrder.status === 'pending' ? 'O' : '!'}</span><span>${selectedOrder && !['partial', 'rejected'].includes(selectedOrder.status) ? '定位訂單' : '訂單異常'}</span></div>`;
    if (selectedTradeContext && selectedTradeContext.agentUid && selectedTradeContext.source !== 'order-process' && runningAgents.some(agent => agent.uid === selectedTradeContext.agentUid && agent.sym === cur)) h += `<div class="layer-runtime-hint"><span class="legend-trade-marker risk">R</span><span>當前策略止盈止損</span></div>`;
    $('#legend').innerHTML = h;
  }

  const typeName = id => (D.chartTypes.find(t => t.id === id) || {}).n || '蠟燭圖';
  const isIndicatorMarketCompatible = item => !item || item.markets.includes(cur$().mkt);
  const studyColor = id => {
    const palette = ['#4d9fff', '#b3a9ff', '#ffb547', '#4fb477', '#e58aa0', '#55c2a3'];
    return palette[String(id).split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];
  };
  function maLayerValue(item) {
    const candles = PandaChart.candles || [];
    const values = D.sma(candles, item.period);
    const value = [...values].reverse().find(Number.isFinite);
    return Number.isFinite(value) ? value.toFixed(2) : cur$().last.toFixed(2);
  }

  function layerStudyValue(study) {
    if (study.value) return study.value;
    const mode = study.appliedMode || study.display;
    if (mode === 'sub') return `${Math.round(48 + Math.sin(study.id.length) * 16)}`;
    if (mode === 'signal') return '信號';
    if (mode === 'background') return '背景';
    return (cur$().last * (.985 + (study.id.length % 4) * .006)).toFixed(2);
  }

  function chartLayerGroups() {
    const groups = [];
    const maStudy = appliedStudies.find(item => item.id === 'ma' && isIndicatorMarketCompatible(item));
    if (maStudy && maLayerItems.length) {
      groups.push({
        id: 'ma', kind: 'ma-group', name: 'MA', icon: 'line', count: maLayerItems.length,
        visible: maStudy.visible !== false && maLayerItems.some(item => item.visible !== false),
        children: maLayerItems.map(item => ({ ...item, kind: 'ma-child', value: maLayerValue(item) })),
      });
    }
    if (benchmarkComparison) {
      const relative = benchmarkComparison.mode === 'ratio'
        ? `${(cur$().last / Math.max(1, cur$().last * .98)).toFixed(4)}`
        : `${cur$().chg >= 0 ? '+' : ''}${cur$().chg.toFixed(2)}%`;
      groups.push({
        id: 'compare', kind: 'compare', name: '相對走勢', icon: 'compare',
        visible: benchmarkComparison.visible !== false, value: `${benchmarkComparison.code} · ${relative}`,
        color: benchmarkComparison.color,
      });
    }
    appliedStudies
      .filter(item => item.id !== 'ma' && item.id !== 'volume' && isIndicatorMarketCompatible(item))
      .forEach(study => {
        const layerType = study.layerType || (study.ai ? 'ai' : study.source === '因子' ? 'factor' : 'overlay');
        groups.push({
          id: study.id, kind: 'study', layerType, name: study.name,
          icon: study.icon || (layerType === 'factor' ? 'factor' : layerType === 'ai' ? 'sparkles' : 'line'),
          visible: study.visible !== false, value: layerStudyValue(study), color: study.color || studyColor(study.id),
        });
      });
    return groups;
  }

  function layerControls(kind, id, visible) {
    return `<span class="layer-row-actions">
      <button onclick="event.stopPropagation();App.layerToggle('${kind}','${id}')" title="${visible ? '隱藏' : '顯示'}">${IC(visible ? 'eye' : 'hide', 11)}</button>
      <button onclick="event.stopPropagation();App.layerSettings('${kind}','${id}')" title="設置">${IC('settings', 11)}</button>
      <button class="remove" onclick="event.stopPropagation();App.layerRemove('${kind}','${id}')" title="刪除">×</button>
    </span>`;
  }

  function renderChartLayerGroup(group) {
    const expandable = Array.isArray(group.children) && group.children.length;
    const expanded = expandable && expandedLayerGroups.has(group.id);
    const layerTypeClass = group.layerType ? ` ${group.layerType}` : '';
    return `<article class="layer-group ${expanded ? 'expanded' : ''} ${group.visible ? '' : 'hidden-layer'}">
      <div class="layer-group-row${layerTypeClass}" ${expandable ? `onclick="App.layerGroup('${group.id}')"` : ''}>
        <span class="layer-status">${group.visible ? '✓' : '—'}</span>
        <span class="layer-type-icon" style="${group.color ? `color:${group.color}` : ''}">${IC(group.icon, 12)}</span>
        <span class="layer-row-name">${group.name}${group.count ? `<em>（${group.count}）</em>` : ''}</span>
        ${group.value ? `<span class="layer-row-value">${group.visible ? group.value : '已隱藏'}</span>` : ''}
        ${layerControls(group.kind, group.id, group.visible)}
        ${expandable ? `<span class="layer-row-caret">${IC('caret', 10)}</span>` : ''}
      </div>
      ${expandable ? `<div class="layer-children">${group.children.map(child => `
        <div class="layer-child-row ${child.visible === false ? 'hidden-layer' : ''}">
          <span class="layer-child-line" style="background:${child.color}"></span>
          <span class="layer-row-name">${child.showName === false ? `周期 ${child.period}` : child.name}</span>
          <span class="layer-row-value" style="color:${child.color}">${child.visible === false ? '已隱藏' : child.showPrice === false ? '—' : child.value}</span>
          ${layerControls(child.kind, child.id, child.visible !== false)}
        </div>`).join('')}</div>` : ''}
    </article>`;
  }

  function toggleLayerGroup(id) {
    expandedLayerGroups.has(id) ? expandedLayerGroups.delete(id) : expandedLayerGroups.add(id);
    renderLegend();
  }

  function syncLayerVisuals() {
    PandaChart.setMA(maLayerItems);
    syncAppliedStudiesToChart();
    PandaChart.setBenchmarkComparison(benchmarkComparison && benchmarkComparison.visible !== false
      ? { ...benchmarkComparison, showValue: benchmarkComparison.showPercent !== false }
      : null);
  }

  function toggleChartLayer(kind, id) {
    if (kind === 'ma-group') {
      const study = appliedStudies.find(item => item.id === 'ma');
      if (study) {
        const hasVisibleChild = maLayerItems.some(item => item.visible !== false);
        if (study.visible === false) study.visible = true;
        else if (!hasVisibleChild) maLayerItems.forEach(item => { item.visible = true; });
        else study.visible = false;
      }
    } else if (kind === 'ma-child') {
      const item = maLayerItems.find(layer => layer.id === id);
      if (item) item.visible = item.visible === false;
    } else if (kind === 'compare') {
      if (benchmarkComparison) benchmarkComparison.visible = benchmarkComparison.visible === false;
    } else {
      const study = appliedStudies.find(item => item.id === id);
      if (study) study.visible = study.visible === false;
    }
    syncLayerVisuals();
    if (kind === 'compare') renderHead();
    renderLegend();
  }

  function removeChartLayer(kind, id) {
    if (kind === 'ma-child') {
      maLayerItems = maLayerItems.filter(item => item.id !== id);
      if (!maLayerItems.length) appliedStudies = appliedStudies.filter(item => item.id !== 'ma');
    } else if (kind === 'ma-group') {
      appliedStudies = appliedStudies.filter(item => item.id !== 'ma');
      maLayerItems = [];
    } else if (kind === 'compare') {
      benchmarkComparison = null;
      updateComparisonButton();
      renderHead();
    } else {
      appliedStudies = appliedStudies.filter(item => item.id !== id);
      renderIndicatorCenter();
    }
    syncLayerVisuals();
    renderIndicatorCenter();
    renderLegend();
    closeLayerSettings();
  }

  function syncAppliedStudiesToChart() {
    addedIndicators = appliedStudies.map(item => item.name);
    PandaChart.setAppliedStudies(appliedStudies.filter(item => isIndicatorMarketCompatible(item)));
  }

  /* ============================================================
     右側面板路由
     ============================================================ */
  const panels = {
    watchlist: renderWatchlist,
    news: renderNews,
    options: renderOptions,
    warrants: renderWarrants,
    flow: renderFlow,
    factor: renderFactor,
  };
  let curTab = 'watchlist';
  let curGroup = 'watch';
  const rightGroups = {
    watch: {
      n: '自選', i: 'watchlist', d: '自選標的與個股資訊',
      tabs: [
        { id: 'watchlist', n: '自選', i: 'watchlist' },
      ],
    },
    market: {
      n: '盤口', i: 'flow', d: '訂單流、逐筆、窩輪',
      tabs: [
        { id: 'flow', n: '盤口綜合', i: 'flow' },
        { id: 'warrants', n: '窩輪', i: 'warrants' },
      ],
    },
    smart: {
      n: '策略', i: 'factor', d: '策略監測、復盤分析',
      tabs: [
        { id: 'factor', n: '策略復盤', i: 'factor' },
      ],
    },
  };
  const tabGroup = name => Object.keys(rightGroups).find(g => rightGroups[g].tabs.some(t => t.id === name)) || 'watch';
  const visibleTabs = name => {
    const tabs = rightGroups[name].tabs;
    if (name !== 'market') return tabs;
    return cur$().mkt === 'us' ? tabs.filter(t => t.id !== 'warrants') : tabs;
  };

  function renderRightNav() {
    const nav = $('#rightTabs'), main = $('#rightMainTabs'), sub = $('#rightSubTabs');
    if (!nav || !main || !sub) return;
    const tabs = visibleTabs(curGroup);
    const showSub = tabs.length > 1;
    main.innerHTML = Object.entries(rightGroups).map(([id, g]) => `
      <button class="rg ${curGroup === id ? 'on' : ''}" data-group="${id}" title="${g.d}">
        <span class="ic">${IC(g.i, 14)}</span>${g.n}
      </button>`).join('');
    nav.classList.toggle('has-sub', showSub);
    sub.hidden = !showSub;
    sub.innerHTML = showSub ? tabs.map(t => `
      <button class="rt ${curTab === t.id ? 'on' : ''}" data-tab="${t.id}">
        <span class="ic">${IC(t.i, 14)}</span>${t.n}
      </button>`).join('') : '';
  }

  function renderPanel(name) {
    const body = $('#rightBody');
    body.classList.toggle('flow-mode', name === 'flow');
    panels[name]();
  }

  function tab(name, preservePanel = false) {
    if (name !== 'factor') focusedReviewAgentUid = null;
    curTab = name;
    curGroup = tabGroup(name);
    renderRightNav();
    renderPanel(name);
    syncAgentMarkers();
    syncReviewChartFocus();
    if (!preservePanel) setRightPanelCollapsed(false);
  }

  function group(name) {
    curGroup = name;
    const tabs = visibleTabs(name);
    const preferred = tabs.find(t => t.id === curTab) || tabs[0];
    tab(preferred.id);
  }

  /* ---------- 自選 ---------- */
  function setWatchlistScope(scope) {
    if (!['favorites', 'us', 'hk'].includes(scope)) return;
    watchlistScope = scope;
    renderWatchlist();
  }

  function renderWatchlist() {
    const body = $('#rightBody');
    const scopeSymbols = watchlistScope === 'favorites'
      ? D.symbols.filter(s => isFavorite(s.code))
      : D.symbols.filter(s => s.mkt === watchlistScope);
    const favoriteCount = D.symbols.filter(s => isFavorite(s.code)).length;
    const usCount = D.symbols.filter(s => s.mkt === 'us').length;
    const hkCount = D.symbols.filter(s => s.mkt === 'hk').length;
    let h = `<div class="panel on">
      <div class="wl-search"><span class="ic">${IC('search', 15)}</span><input placeholder="搜索港美股代碼 / 名稱…  AAPL · 00700" id="wlSearch"></div>
      <div class="wl-tabs">
        <button type="button" class="wl-tab ${watchlistScope === 'favorites' ? 'on' : ''}" onclick="App.watchlistScope('favorites')">自選 <b>${favoriteCount}</b></button>
        <button type="button" class="wl-tab ${watchlistScope === 'us' ? 'on' : ''}" onclick="App.watchlistScope('us')">美股 <b>${usCount}</b></button>
        <button type="button" class="wl-tab ${watchlistScope === 'hk' ? 'on' : ''}" onclick="App.watchlistScope('hk')">港股 <b>${hkCount}</b></button>
      </div><div class="watchlist-list">`;
    const intro = !watchlistIntroDone; watchlistIntroDone = true;
    scopeSymbols.forEach((s, i) => {
      h += `<div class="wl-row watchlist-row ${s.code === cur ? 'on' : ''}" data-search="${s.code} ${s.name} ${s.sector}" onclick="App.select('${s.code}')">
        <div class="wl-cell">
          ${favoriteButton(s.code)}
          ${TQXLogo.html(s.code, 28, intro ? i * 28 : null)}
          <div>
            <div class="wl-sym">${s.code}<span class="mkt ${s.mkt}">${s.mkt.toUpperCase()}</span></div>
            <div class="wl-name">${s.name}</div>
          </div>
        </div>
        <div>
          <div class="wl-last">${s.last.toFixed(2)}</div>
          ${s.mkt === 'us' ? `<div class="wl-pp">盤前 ${s.pp.toFixed(2)}</div>` : `<div class="wl-pp">${s.mkt === 'hk' ? 'HKD' : ''}</div>`}
        </div>
        <div class="wl-chg ${cls(s.chg)}">${fmtChg(s.chg)}</div>
      </div>`;
    });
    if (!scopeSymbols.length) h += `<div class="watchlist-empty">${IC('star', 24)}<b>還沒有自選股票</b><span>前往美股或港股列表，點亮星標即可加入。</span><div><button type="button" onclick="App.watchlistScope('us')">瀏覽美股</button><button type="button" onclick="App.watchlistScope('hk')">瀏覽港股</button></div></div>`;
    h += `<div class="watchlist-no-results" hidden>${IC('search', 20)}<span>沒有匹配的股票</span></div>`;
    h += `</div>${renderStockInsights()}</div>`;
    body.innerHTML = h;
    const input = body.querySelector('#wlSearch');
    const applyQuery = () => {
      const q = watchlistQuery.trim().toLowerCase();
      let visible = 0;
      body.querySelectorAll('.watchlist-row').forEach(row => {
        const match = !q || row.dataset.search.toLowerCase().includes(q);
        row.style.display = match ? '' : 'none';
        if (match) visible++;
      });
      const noResults = body.querySelector('.watchlist-no-results');
      if (noResults) noResults.hidden = !scopeSymbols.length || visible > 0;
    };
    input.value = watchlistQuery;
    input.addEventListener('input', e => { watchlistQuery = e.target.value; applyQuery(); });
    applyQuery();
  }

  function renderStockInsights() {
    const s = cur$();
    const info = D.stockInsights(cur);
    const f = info.financials;
    const c = info.consensus;
    const o = info.ownership;
    const maxRevenue = Math.max(...f.quarters.map(q => q.revenue));
    const buyPct = c.buy / c.total * 100;
    const holdPct = c.hold / c.total * 100;
    const sellPct = Math.max(0, 100 - buyPct - holdPct);
    return `<section class="stock-insights">
      <div class="stock-section-divider"><span>當前標的詳情</span></div>
      <header class="stock-detail-head">
        <div>${TQXLogo.html(s.code, 32)}<span><b>${s.code} · ${s.name}</b><small>${info.exchange} · ${s.sector}</small></span></div>
        <span class="stock-detail-price"><b>${s.last.toFixed(2)}</b><small class="${cls(s.chg)}">${fmtChg(s.chg)}</small></span>
      </header>

      <section class="stock-info-section key-events">
        <h3>${IC('calendar', 13)} 關鍵事件 <small>未來 90 日</small></h3>
        ${info.events.map(e => `<div class="stock-event ${e.high ? 'high' : ''}"><time>${e.date}</time><span><i>${e.type}</i><b>${e.title}</b></span></div>`).join('')}
      </section>

      <section class="stock-info-section">
        <h3>${IC('bar', 13)} 盈利與估值 <small>最新披露</small></h3>
        <div class="stock-metric-grid">
          <div><span>市盈率</span><b>${f.pe}x</b><small>行業 ${f.sectorPe}x</small></div>
          <div><span>每股收益</span><b>${f.eps}</b><small>${info.currency}</small></div>
          <div><span>收入增長</span><b class="up-c">+${f.revenueGrowth}%</b><small>同比</small></div>
          <div><span>ROE</span><b>${f.roe}%</b><small>淨利率 ${f.margin}%</small></div>
        </div>
        <div class="quarter-chart" aria-label="季度收入與淨利趨勢">
          ${f.quarters.map(q => `<div><span class="quarter-bars"><i class="revenue" style="height:${Math.max(10, q.revenue / maxRevenue * 58)}px"></i><i class="profit" style="height:${Math.max(5, q.profit / maxRevenue * 58)}px"></i></span><small>${q.label}</small></div>`).join('')}
        </div>
        <div class="quarter-legend"><span><i class="revenue"></i>收入</span><span><i class="profit"></i>淨利</span><em>${f.unit}</em></div>
      </section>

      <section class="stock-info-section">
        <h3>${IC('target', 13)} 一致預期 <small>${c.total} 家機構</small></h3>
        <div class="consensus-head"><span><b>${c.rating}</b><small>分析師建議</small></span><span><b>${c.target.toFixed(2)}</b><small>目標價 · <i class="up-c">+${c.upside}%</i></small></span></div>
        <div class="consensus-bar"><i class="buy" style="width:${buyPct}%"></i><i class="hold" style="width:${holdPct}%"></i><i class="sell" style="width:${sellPct}%"></i></div>
        <div class="consensus-labels"><span>買入 ${c.buy}</span><span>持有 ${c.hold}</span><span>賣出 ${c.sell}</span></div>
      </section>

      <section class="stock-info-section">
        <h3>${IC('watchlist', 13)} 持股結構 <small>最新報告期</small></h3>
        <div class="ownership-summary"><span>機構持股<b>${o.institution}%</b></span><span>前 20 投資者<b>${o.top20}%</b></span></div>
        <div class="investor-list">${o.investors.map((x, i) => `<div><i>${i + 1}</i><span>${x.name}</span><b>${x.pct}%</b></div>`).join('')}</div>
        <div class="insider-status ${o.insiderTone}">${IC(o.insiderTone === 'up' ? 'trending-up' : o.insiderTone === 'down' ? 'trending-down' : 'minus', 12)}<span>內部人活動</span><b>${o.insider}</b></div>
      </section>

      <details class="stock-basic">
        <summary>${IC('info', 13)} 基本資料 ${IC('caret', 11)}</summary>
        <div><span>交易所</span><b>${info.exchange}</b></div><div><span>行業</span><b>${s.sector}</b></div>
        <div><span>市值</span><b>${s.cap}</b></div><div><span>財年截止</span><b>${info.fiscalYearEnd}</b></div>
        <div><span>網站</span><b>${info.website}</b></div>
      </details>
    </section>`;
  }

  /* ---------- 新聞 ---------- */
  function renderNews() {
    let h = `<div class="panel on"><div class="panel-title">關聯資訊 · ${cur} <span class="act">全部 →</span></div>`;
    const rel = D.news.filter(n => n.sym === cur);
    const list = rel.length ? rel.concat(D.news.filter(n => n.sym !== cur)) : D.news;
    list.forEach(n => {
      const s = D.symbolMap[n.sym];
      h += `<div class="news-item" onclick="App.openNews('${n.t.replace(/'/g, '')}')">
        <div class="nt">${n.t}</div>
        <div class="nm">
          <span class="news-tag ${n.tag}">${n.tagText}</span>
          <span>${s ? s.code + ' ' + s.name : ''}</span><span>·</span><span>${n.src}</span><span>${n.time}</span>
        </div>
      </div>`;
    });
    h += `</div>`;
    $('#rightBody').innerHTML = h;
  }
  function openNews(t) { modal(IC('news', 17) + ' 新聞詳情', `<p style="line-height:1.7;font-size:14px">${t}</p>
    <div class="divider"></div>
    <p class="muted" style="line-height:1.7">（演示正文）市場人士指出，該消息對短期股價情緒影響顯著。TQX 的 AI 情緒引擎已將其標註，並聯動至個股頁與訂單流監控。建議結合盤前盤後成交與期權隱含波動綜合判斷。</p>
    <div class="divider"></div>
    <div class="row-sb"><span class="muted">AI 情緒評分</span><b class="up-c">偏正面 +0.68</b></div>`, [{ t: '加入自選', cls: '' }, { t: '設為新聞警報', cls: 'primary' }]); }

  /* ---------- 期權鏈 ---------- */
  function renderOptions() {
    const s = cur$();
    const oc = D.optionChain(cur);
    const g = D.greeks(cur);
    let h = `<div class="panel on">
      <div class="panel-title">${s.mkt === 'hk' ? '港股期權' : '期權鏈'} · ${cur} <span class="act" onclick="App.open('optStrategy')">策略構建 →</span></div>
      <div class="opt-tabs">${oc.expiries.map((e, i) => `<span class="opt-exp ${i === 0 ? 'on' : ''}">${e}</span>`).join('')}</div>
      <div class="greeks">
        <div class="greek"><div class="gv">${g.delta}</div><div class="gl">Delta</div></div>
        <div class="greek"><div class="gv">${g.gamma}</div><div class="gl">Gamma</div></div>
        <div class="greek"><div class="gv">${g.theta}</div><div class="gl">Theta</div></div>
        <div class="greek"><div class="gv">${g.vega}</div><div class="gl">Vega</div></div>
      </div>
      <div class="row-sb" style="margin:8px 2px"><span class="muted" style="font-size:11px">隱含波動率 IV <b style="color:var(--warn)">${g.iv}</b></span><span class="muted" style="font-size:11px">未平倉 OI ${g.oi}</span></div>
      <table class="opt-table">
        <thead><tr><th colspan="3" style="color:var(--up)">CALL 認購</th><th class="strike">行權價</th><th colspan="3" style="color:var(--down)">PUT 認沽</th></tr>
        <tr><th>權利金</th><th>OI</th><th>Vol</th><th class="strike">Strike</th><th>權利金</th><th>OI</th><th>Vol</th></tr></thead><tbody>`;
    oc.rows.forEach(r => {
      h += `<tr>
        <td class="${r.call.itm ? 'call-itm' : ''} ${r.call.unusual ? 'unusual' : ''}">${r.call.bid}${r.call.unusual ? ' ' + IC('flame', 11) : ''}</td>
        <td class="${r.call.itm ? 'call-itm' : ''}">${(r.call.oi / 1000).toFixed(1)}K</td>
        <td class="${r.call.itm ? 'call-itm' : ''}">${(r.call.vol / 1000).toFixed(1)}K</td>
        <td class="strike">${r.strike}</td>
        <td class="${r.put.itm ? 'put-itm' : ''} ${r.put.unusual ? 'unusual' : ''}">${r.put.bid}${r.put.unusual ? ' ' + IC('flame', 11) : ''}</td>
        <td class="${r.put.itm ? 'put-itm' : ''}">${(r.put.oi / 1000).toFixed(1)}K</td>
        <td class="${r.put.itm ? 'put-itm' : ''}">${(r.put.vol / 1000).toFixed(1)}K</td>
      </tr>`;
    });
    h += `</tbody></table>
      <div class="card" style="margin-top:12px;border-color:rgba(255,181,71,.3)">
        <h4><span class="ic" style="color:var(--warn)">${IC('flame', 15)}</span> 異常期權活動 Unusual Options</h4>
        <p class="muted" style="font-size:11.5px;line-height:1.5">偵測到 ${oc.atm + 10} CALL 成交量異常放大（量/OI 比 3.2x），結合訂單流大單流入，AI 判定為<b style="color:var(--warn)">看漲押注</b>。</p>
      </div>
    </div>`;
    $('#rightBody').innerHTML = h;
    $$('.opt-exp').forEach(e => e.onclick = () => { $$('.opt-exp').forEach(x => x.classList.remove('on')); e.classList.add('on'); });
  }

  /* ---------- 港股窩輪/牛熊證 ---------- */
  function renderWarrants() {
    const s = cur$();
    if (s.mkt !== 'hk') {
      $('#rightBody').innerHTML = `<div class="panel on"><div class="empty"><div class="ei">${IC('warrants', 34)}</div>窩輪/牛熊證為<b>港股</b>專屬<br><span class="muted">當前為美股標的，請查看「期權」標籤</span><br><br><button class="btn primary" onclick="App.select('00700')">切到 00700 看窩輪</button></div></div>`;
      return;
    }
    const ws = D.warrants(cur);
    let h = `<div class="panel on">
      <div class="panel-title">窩輪 / 牛熊證 · ${cur} <span class="act">篩選器 →</span></div>
      <div class="pill-grp" style="margin-bottom:10px">
        <span class="pill on">全部</span><span class="pill">認購證</span><span class="pill">認沽證</span><span class="pill">牛證</span><span class="pill">熊證</span>
      </div>`;
    ws.forEach(w => {
      const isCall = w.type.includes('認購') || w.type === '牛證';
      h += `<div class="card">
        <div class="row-sb">
          <h4 style="margin:0">${w.code} <span style="font-size:11px;color:${isCall ? 'var(--up)' : 'var(--down)'}">${w.type}</span></h4>
          <span class="muted" style="font-size:11px">${w.issuer} · ${w.expiry}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-top:8px;font-size:11px">
          <div><div class="muted">行權價</div><b>${w.strike}</b></div>
          <div><div class="muted">溢價</div><b>${w.premium}</b></div>
          <div><div class="muted">${w.iv === '—' ? '收回價/打靶' : '引伸波幅'}</div><b style="color:var(--warn)">${w.dist}</b></div>
        </div>
        <div class="row-sb" style="margin-top:6px"><span class="muted" style="font-size:11px">街貨量 ${w.street}</span><span class="news-tag" style="cursor:pointer" onclick="App.demo('窩輪關鍵位疊加入口已接通，當前不落圖')">疊加正股圖 →</span></div>
      </div>`;
    });
    h += `</div>`;
    $('#rightBody').innerHTML = h;
  }

  /* ---------- 盤口綜合：訂單流 + 逐筆 ---------- */
  function renderFlow() {
    const s = cur$();
    const l2 = D.level2(cur);
    const pressureGap = l2.buyRatio - l2.sellRatio;
    const largeGap = l2.largeBuyVolume - l2.largeSellVolume;
    const pressureState = Math.abs(pressureGap) < 8 ? '均衡' : pressureGap > 0 ? '買方佔優' : '賣方佔優';
    const pressureClass = Math.abs(pressureGap) < 8 ? 'muted' : pressureGap > 0 ? 'up-c' : 'down-c';
    const largeDirection = largeGap === 0 ? '大單方向暫無明顯差異' : largeGap > 0 ? '大單成交偏買方' : '大單成交偏賣方';
    const pressureReading = Math.abs(pressureGap) < 8
      ? `公開市場主動買賣力量接近，${largeDirection}；短線方向尚未形成一致。`
      : `公開市場${pressureGap > 0 ? '主動買入' : '主動賣出'}佔優，${largeDirection}；當前成交壓力${pressureState}。`;
    let h = `<div class="panel flow-panel on">
      <div class="panel-title">盤口綜合 · ${cur} <span class="badge-ai">執行輔助</span></div>
      <div class="flow-source"><span>${s.mkt === 'us' ? '美股公開市場成交' : '港股逐筆成交'} · 5 分鐘</span><span>虛擬演示數據</span></div>
      <div class="flow-card">
        <div class="row-sb"><b>資金買賣壓力</b><span class="flow-scope">公開市場口徑</span></div>
        <div class="flow-bars">
          <div class="b-buy" style="width:${l2.buyRatio}%"></div>
          <div class="b-sell" style="width:${l2.sellRatio}%"></div>
        </div>
        <div class="row-sb" style="font-size:11px">
          <span class="up-c">主動買 ${l2.buyRatio}%</span>
          <span class="down-c">主動賣 ${l2.sellRatio}%</span>
        </div>
        <div class="flow-coverage"><span><i></i>資料覆蓋正常</span><small>逐筆成交 · 主動方向 · 大單標記</small></div>
        <p class="flow-method">買賣佔比按可獲得的公開市場成交重新歸一化；不包含非公開流動性，不代表完整機構資金方向。</p>
      </div>
      <div class="card" style="border-color:${pressureGap < -8 ? 'rgba(229,107,120,.34)' : Math.abs(pressureGap) < 8 ? 'var(--line-strong)' : 'rgba(79,180,119,.34)'}">
        <h4><span class="ic" style="color:var(--panda)">${IC('flow', 15)}</span> 盤口解讀</h4>
        <p class="muted" style="font-size:11.5px;line-height:1.55">${pressureReading} <b class="${pressureClass}">${pressureState}</b>僅用於執行觀察，不單獨構成交易結論。</p>
        <div class="flow-decision"><span>適用：入場確認 / 持倉觀察 / 離場過濾</span></div>
      </div>
      <div class="panel-title" style="margin-top:12px">逐筆成交 <span class="muted" style="font-weight:400">大單高亮</span></div><div class="tape">`;
    l2.tape.forEach(t => h += `<div class="tape-row ${t.big ? 'big' : ''}"><span class="muted">${t.time}</span><span class="${t.buy ? 'up-c' : 'down-c'}">${t.px}</span><span class="${t.buy ? 'up-c' : 'down-c'}">${t.sz}</span><span class="${t.big ? '' : t.buy ? 'up-c' : 'down-c'}" style="display:inline-flex;align-items:center">${t.big ? '<span style="color:var(--warn)">' + IC('flame', 12) + '</span>' : t.buy ? 'B' : 'S'}</span></div>`);
    h += `</div></div>`;
    $('#rightBody').innerHTML = h;
  }

  /* ---------- 策略應用 / 復盤分析 ---------- */
  function reviewStrategyInstances(mode = strategyReviewMode) {
    return runningAgents
      .filter(a => a.mode === mode)
      .slice()
      .sort((a, b) => Number(!!b.alert) - Number(!!a.alert) || Number(String(b.uid).replace(/\D/g, '')) - Number(String(a.uid).replace(/\D/g, '')));
  }

  function reviewModeTabs() {
    const counts = runningAgents.reduce((result, agent) => {
      result[agent.mode] += 1;
      return result;
    }, { sim: 0, live: 0 });
    return `<div class="strategy-monitor-modes" role="tablist" aria-label="策略監測環境">
      <button class="${strategyReviewMode === 'sim' ? 'on' : ''}" role="tab" aria-selected="${strategyReviewMode === 'sim'}" onclick="App.reviewMode('sim')">模擬盤 <span>${counts.sim}</span></button>
      <button class="${strategyReviewMode === 'live' ? 'on live' : ''}" role="tab" aria-selected="${strategyReviewMode === 'live'}" onclick="App.reviewMode('live')">實盤 <span>${counts.live}</span></button>
    </div>`;
  }

  function setReviewMode(mode) {
    if (!['sim', 'live'].includes(mode) || mode === strategyReviewMode) return;
    strategyReviewMode = mode;
    selectedReviewAgentUid = null;
    focusedReviewAgentUid = null;
    clearStrategyReviewRange(true);
    renderFactor();
    syncAgentMarkers();
    syncReviewChartFocus();
  }

  function reviewAgentStatus(agent) {
    const health = strategyRuntimeHealth(agent);
    return { text: health.text, cls: health.cls };
  }

  function strategyTrace(agent) {
    const suffix = String(agent.uid || 'unknown').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return {
      strategyInstanceId: agent.strategyInstanceId || `SI-${suffix}`,
      signalId: agent.signalId || `SG-${suffix}`,
      riskDecisionId: agent.riskDecisionId || `RK-${suffix}`,
      orderId: agent.orderId || '—',
      executionId: agent.executionId || `EX-${suffix}`,
      dataVersion: agent.dataVersion || 'TQX-20260715-R1',
    };
  }

  function strategyOrders(agent) {
    return orderRecords.filter(item => item.agentUid === agent.uid || item.id === agent.orderId);
  }

  const strategySymbolStateMeta = {
    alert: { label: '預警', priority: 0 },
    order: { label: '待成交', priority: 1 },
    position: { label: '持倉', priority: 2 },
    trade: { label: '近期成交', priority: 3 },
    signal: { label: '近期信號', priority: 4 },
  };

  function strategyAffectedSymbols(agent) {
    if (!agent) return [];
    const states = new Map();
    const apply = (sym, state, detail = '') => {
      if (!D.symbolMap[sym] || !strategySymbolStateMeta[state]) return;
      const next = { sym, state, detail, ...strategySymbolStateMeta[state] };
      const current = states.get(sym);
      if (!current || next.priority < current.priority) states.set(sym, next);
    };
    (agent.symbolStates || [{ sym: agent.sym, state: 'position' }]).forEach(item => apply(item.sym, item.state || 'signal', item.detail || ''));
    apply(agent.sym, 'position');
    strategyOrders(agent).forEach(order => {
      if (['pending', 'partial'].includes(order.status)) apply(order.sym, 'order', order.id);
      else if (order.status === 'filled') apply(order.sym, 'trade', order.id);
    });
    tradeEvents.filter(item => item.agentUid === agent.uid).forEach(item => apply(item.sym, 'trade', item.orderId || ''));
    if (agent.alert) apply(agent.alert.symbol || agent.sym, 'alert', agent.alert.title || '');
    return [...states.values()].sort((a, b) => a.priority - b.priority || Number(b.sym === agent.sym) - Number(a.sym === agent.sym) || a.sym.localeCompare(b.sym));
  }

  function reviewSymbolFor(agent) {
    if (!agent) return cur;
    const affected = strategyAffectedSymbols(agent);
    const saved = reviewSymbolByAgent[agent.uid];
    if (affected.some(item => item.sym === saved)) return saved;
    if (affected.some(item => item.sym === cur)) return cur;
    return agent.sym;
  }

  function renderStrategySymbolSwitcher(agent) {
    const items = strategyAffectedSymbols(agent);
    if (items.length <= 1) return '';
    const selected = reviewSymbolFor(agent);
    return `<div class="strategy-symbol-switcher">
      <div class="strategy-symbol-switcher-head"><span>涉及標的 <b>${items.length}</b></span><small>切換圖表 · 策略匯總不變</small></div>
      <div class="strategy-symbol-list">${items.map(item => `<button class="${item.sym === selected ? 'on' : ''} ${item.state}" onclick="App.reviewSymbol('${agent.uid}','${item.sym}')" title="查看 ${item.sym} 圖表 · ${item.label}"><b>${item.sym}</b><span>${item.label}</span></button>`).join('')}</div>
    </div>`;
  }

  function strategyExecutionDeviation(agent) {
    const orders = strategyOrders(agent);
    const primary = orders.find(order => order.id === agent.orderId) || orders[orders.length - 1] || {};
    const signalPrice = Number(agent.signalPrice || (agent.entry ? agent.entry * .9996 : 0));
    const fillPrice = Number(primary.price || agent.entry || 0);
    const slippagePct = signalPrice ? (fillPrice / signalPrice - 1) * 100 : null;
    const targetQty = Number(agent.targetQty || agent.qty || 0);
    const filledQty = Number(primary.filled == null ? agent.qty : primary.filled);
    const qtyMatch = targetQty > 0 && targetQty === filledQty;
    const orderDelay = Number(agent.orderLatencyMs == null ? 62 : agent.orderLatencyMs);
    const fillDelay = Number(agent.fillLatencyMs == null ? 774 : agent.fillLatencyMs);
    const rejected = orders.filter(order => order.status === 'rejected').length;
    const partial = orders.filter(order => order.status === 'partial').length;
    const reconcile = agent.mode === 'live' ? (reconciliationState[agent.account] || {}).status : 'matched';
    const checks = [
      { key: 'slippage', label: '成交偏差', value: slippagePct == null ? '數據不足' : `${slippagePct >= 0 ? '+' : ''}${slippagePct.toFixed(2)}%`, detail: `信號價 ${signalPrice ? signalPrice.toFixed(2) : '—'} · 成交價 ${fillPrice ? fillPrice.toFixed(2) : '—'}`, state: slippagePct == null ? 'unknown' : Math.abs(slippagePct) > .1 ? 'attention' : 'normal' },
      { key: 'latency', label: '執行延遲', value: `${orderDelay + fillDelay}ms`, detail: `信號→委託 ${orderDelay}ms · 委託→成交 ${fillDelay}ms`, state: orderDelay + fillDelay > 1500 ? 'attention' : 'normal' },
      { key: 'quantity', label: '數量一致性', value: targetQty ? `${filledQty}/${targetQty}` : '數據不足', detail: rejected ? `${rejected} 筆拒單` : partial ? `${partial} 筆部分成交` : '目標數量與實際成交一致', state: rejected ? 'abnormal' : partial || !qtyMatch ? 'attention' : 'normal' },
      { key: 'position', label: '持倉對賬', value: reconcile === 'matched' ? '一致' : '待確認', detail: agent.mode === 'live' ? '策略持倉與券商持倉核對' : '策略持倉與模擬賬戶核對', state: reconcile === 'matched' ? 'normal' : 'abnormal' },
    ];
    return { checks, attention: checks.filter(item => item.state !== 'normal').length, slippagePct, orderDelay, fillDelay, targetQty, filledQty };
  }

  function strategyRuntimeHealth(agent) {
    if (!agent) return { text: '數據不足', cls: 'unknown', level: 'unknown', summary: '尚無可監測策略', items: [] };
    const halted = accountHalted(agent.account);
    const deviation = strategyExecutionDeviation(agent);
    const broker = agent.mode === 'live' ? brokerById(agent.account) : null;
    const latency = Number(agent.dataLatencyMs == null ? (broker ? parseInt(broker.latency, 10) || 18 : 18) : agent.dataLatencyMs);
    const reconciliation = agent.mode === 'live' ? (reconciliationState[agent.account] || {}).status : 'matched';
    const items = [
      { key: 'data', label: '行情數據', value: latency > 1000 ? '延遲' : '正常', detail: `TQX Consolidated · ${latency}ms · K線完整`, state: latency > 1000 ? 'attention' : 'normal' },
      { key: 'process', label: '策略進程', value: halted ? '已暫停' : '運行中', detail: halted ? '賬戶風控已暫停策略' : `心跳正常 · 已運行 ${agent.ticks || 0} 個週期`, state: halted ? 'paused' : 'normal' },
      { key: 'account', label: '賬戶同步', value: reconciliation === 'matched' ? '一致' : '異常', detail: agent.mode === 'live' ? `${agent.accountName} · 券商持倉已核對` : `${agent.accountName} · 模擬賬戶已核對`, state: reconciliation === 'matched' ? 'normal' : 'abnormal' },
      { key: 'execution', label: '訂單執行', value: deviation.attention ? `${deviation.attention} 項關注` : '正常', detail: deviation.attention ? '存在執行偏差，可在下方運行明細查看' : '成交、數量與延遲均在閾值內', state: deviation.checks.some(item => item.state === 'abnormal') ? 'abnormal' : deviation.attention ? 'attention' : 'normal' },
    ];
    let level = halted ? 'paused' : items.some(item => item.state === 'abnormal') ? 'abnormal' : agent.alert || items.some(item => item.state === 'attention') ? 'attention' : 'normal';
    const text = level === 'paused' ? '已暫停' : level === 'abnormal' ? '異常' : level === 'attention' ? '關注' : '正常';
    const cls = level === 'paused' ? 'paused' : level === 'normal' ? 'running' : 'warn';
    const issueCount = items.filter(item => !['normal'].includes(item.state)).length + (agent.alert ? 1 : 0);
    const summary = level === 'normal' ? '數據、進程、賬戶與執行均正常' : agent.alert ? agent.alert.detail : `${issueCount} 項狀態需要查看`;
    return { text, cls, level, summary, items, issueCount };
  }

  function renderStrategyRuntimeHealth(agent) {
    const health = strategyRuntimeHealth(agent);
    return `<details class="strategy-runtime-health ${health.level}" id="strategyRuntimeHealth" ${health.level !== 'normal' ? 'open' : ''}>
      <summary><div class="runtime-health-title"><i></i><span><b>當前狀態 · ${health.text}</b><small>${health.summary}</small></span></div><time>剛剛更新</time>${IC('caret', 12)}</summary>
      <div class="runtime-health-grid">${health.items.map(item => `<div class="${item.state}" title="${item.detail}"><span>${item.label}</span><b>${item.value}</b></div>`).join('')}</div>
    </details>`;
  }

  function renderStrategyPrimaryAction(agent) {
    const health = strategyRuntimeHealth(agent);
    const hasIssue = health.level !== 'normal' || Boolean(agent.alert);
    const issueTitle = agent.alert ? agent.alert.title : health.level === 'paused' ? '策略執行已暫停' : health.level === 'normal' ? '當前無主要異常' : health.summary;
    const issueDetail = agent.alert ? agent.alert.detail : health.level === 'normal' ? '數據、進程、賬戶與訂單執行均在正常範圍內。' : '下方運行明細已展示異常來源、執行偏差與完整追溯信息。';
    const action = agent.alert
      ? `App.locateStrategy('${agent.uid}','alert')`
      : hasIssue ? 'App.openStrategyDetails()' : `App.locateStrategy('${agent.uid}','position')`;
    return `<section class="strategy-primary-action ${hasIssue ? 'attention' : 'normal'}">
      <span class="strategy-primary-action-icon">${IC(hasIssue ? 'warn' : 'ok', 16)}</span>
      <div><small>${hasIssue ? '主要異常' : '主要異常 · 無'}</small><b>${issueTitle}</b><p>${issueDetail}</p></div>
      <button onclick="${action}"><span>下一步</span>${agent.alert ? '查看事件解釋' : hasIssue ? '定位運行明細' : '定位當前持倉'} ${IC('arrow', 12)}</button>
    </section>`;
  }

  function openStrategyDetails() {
    const details = $('#strategyExpandedDetails'); if (!details) return;
    requestAnimationFrame(() => { drawStrategyExpandedDetails(); details.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  }

  function drawStrategyExpandedDetails() {
    const details = $('#strategyExpandedDetails');
    if (!details || activeStrategyReviewRange(activeReviewAgent().agent)) return;
    requestAnimationFrame(() => drawBTCurve(activeReviewAgent().agent));
  }

  function renderStrategyDeviation(agent) {
    const deviation = strategyExecutionDeviation(agent);
    const state = deviation.checks.some(item => item.state === 'abnormal') ? 'abnormal' : deviation.attention ? 'attention' : 'normal';
    const label = state === 'normal' ? '4/4 一致' : `${deviation.attention} 項需查看`;
    return `<details class="strategy-deviation ${state}" ${state !== 'normal' ? 'open' : ''}>
      <summary><span>${IC('compare', 13)}<b>運行偏差</b><small>本次實際運行</small></span><em>${label}</em>${IC('caret', 12)}</summary>
      <div class="strategy-deviation-list">${deviation.checks.map(item => `<div class="${item.state}"><i></i><span><b>${item.label}</b><small>${item.detail}</small></span><strong>${item.value}</strong></div>`).join('')}</div>
    </details>`;
  }

  function renderStrategyTraceChain(agent) {
    const trace = strategyTrace(agent);
    return `<div class="strategy-trace-chain" aria-label="策略事件追溯鏈">
      <div><i></i><span>信號<small>${trace.signalId}</small></span></div>
      <div><i></i><span>風控通過<small>${trace.riskDecisionId}</small></span></div>
      <div><i></i><span>委託<small>${trace.orderId}</small></span></div>
      <div><i></i><span>成交<small>${trace.executionId}</small></span></div>
    </div>`;
  }

  function activeReviewAgent() {
    const list = reviewStrategyInstances();
    let agent = list.find(a => a.uid === selectedReviewAgentUid);
    if (!agent) {
      agent = list[0] || null;
      selectedReviewAgentUid = agent ? agent.uid : null;
    }
    if (!agent || focusedReviewAgentUid !== agent.uid) focusedReviewAgentUid = null;
    return { list, agent };
  }

  function reviewTradeCount(agent) {
    return reviewTradeItems(agent).length;
  }

  function activeStrategyReviewRange(agent) {
    return strategyReviewRange && agent && strategyReviewRange.symbol === reviewSymbolFor(agent) ? strategyReviewRange : null;
  }

  function rangeIncludesBar(range, barIndex) {
    if (!range) return true;
    const index = Number(barIndex);
    return Number.isFinite(index) && index >= range.start && index <= range.end;
  }

  function reviewTradeItems(agent) {
    const range = activeStrategyReviewRange(agent);
    const entry = { uid: 'entry_' + agent.uid, agentUid: agent.uid, sym: agent.sym, side: agent.side, mode: agent.mode, px: agent.entry, signalPrice: agent.signalPrice, qty: agent.qty, pnl: agent.pnl, barIndex: agent.barIndex, source: 'strategy', strategy: agent.name };
    return [entry].concat(tradeEvents.filter(item => item.agentUid === agent.uid)).filter(item => (!range || item.sym === reviewSymbolFor(agent)) && rangeIncludesBar(range, item.barIndex));
  }

  function formatReviewRangeDate(time) {
    if (!time) return '—';
    const date = new Date(time);
    return `${String(date.getFullYear()).slice(-2)}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
  }

  function strategyAttribution(agent) {
    const range = activeStrategyReviewRange(agent);
    const trades = reviewTradeItems(agent);
    const slippageCost = trades.reduce((sum, item) => {
      const signalPrice = Number(item.signalPrice || item.px || 0);
      return sum + Math.round(Math.abs(Number(item.px || 0) - signalPrice) * Number(item.qty || 0) * 100);
    }, 0);
    const feeCost = trades.reduce((sum, item) => {
      const perShare = item.mode === 'live' ? .005 : .0035;
      return sum + Math.max(item.mode === 'live' ? 100 : 35, Math.round(Number(item.qty || 0) * perShare * 100));
    }, 0);
    const exits = trades.filter(item => item.side === 'sell');
    const hasEntry = trades.some(item => item.side !== 'sell');
    const netPnl = !trades.length ? 0 : range
      ? (exits.length ? exits.reduce((sum, item) => sum + Number(item.pnl || 0), 0) : hasEntry ? Number(agent.pnl || 0) : 0)
      : Number(agent.pnl || 0);
    const grossPnl = netPnl + slippageCost + feeCost;
    const market = D.symbolMap[range ? reviewSymbolFor(agent) : agent.sym] || {};
    const session = market.mkt === 'hk' ? '港股連續交易時段' : '美股常規交易時段';
    const entryTypes = trades.some(item => item.side !== 'sell') ? '策略信號入場' : '區間內無入場';
    const exitTypes = exits.length ? (exits.some(item => item.source === 'account-close') ? '賬戶風控平倉' : '策略退出') : '持倉中';
    return { range, scoped: Boolean(range), trades, netPnl, grossPnl, slippageCost, feeCost, session, entryTypes, exitTypes };
  }

  function formatCostImpact(cents) {
    return cents ? fmtMoney(-Math.abs(cents), true) : '$0.00';
  }

  function renderStrategyAttribution(agent) {
    const attribution = strategyAttribution(agent);
    const scope = attribution.range ? `${formatReviewRangeDate(attribution.range.startTime)}–${formatReviewRangeDate(attribution.range.endTime)}` : '全部運行區間';
    return `<section class="strategy-attribution" id="strategyAttribution">
      <header><span>${IC('charttype', 13)}<b>基礎策略歸因</b></span><small>${scope} · ${attribution.trades.length} 筆成交</small></header>
      <div class="strategy-attribution-money">
        <div><span>${attribution.scoped ? '區間毛收益' : '策略毛收益'}</span><b class="${attribution.grossPnl >= 0 ? 'up-c' : 'down-c'}">${fmtMoney(attribution.grossPnl, true)}</b></div>
        <div><span>滑點影響</span><b class="down-c">${formatCostImpact(attribution.slippageCost)}</b></div>
        <div><span>手續費</span><b class="down-c">${formatCostImpact(attribution.feeCost)}</b></div>
        <div class="net"><span>淨收益</span><b class="${attribution.netPnl >= 0 ? 'up-c' : 'down-c'}">${fmtMoney(attribution.netPnl, true)}</b></div>
      </div>
      <div class="strategy-attribution-dimensions"><div><span>交易時段</span><b>${attribution.session}</b></div><div><span>入場類型</span><b>${attribution.entryTypes}</b></div><div><span>退出類型</span><b>${attribution.exitTypes}</b></div></div>
      <footer>${IC('info', 10)} 滑點按信號價與成交價計算；手續費使用當前${agent.mode === 'live' ? '實盤費率' : '模擬費用模型'}。</footer>
    </section>`;
  }

  function renderReviewRangeControl(agent) {
    const range = activeStrategyReviewRange(agent);
    const label = range ? `${formatReviewRangeDate(range.startTime)}–${formatReviewRangeDate(range.endTime)}` : '全部運行區間';
    return `<div class="review-range-control ${range ? 'active' : ''} ${strategyReviewRangeSelecting ? 'selecting' : ''}">
      <span>${IC('clock', 12)}<b>${strategyReviewRangeSelecting ? '在圖表拖拽選擇' : label}</b>${range ? `<small>${range.bars} 根 K 線 · ${reviewTradeItems(agent).length} 筆成交</small>` : '<small>AI 分析與歸因範圍</small>'}</span>
      ${range ? `<button onclick="App.clearReviewRange()" title="恢復全部運行區間">清除</button>` : `<button class="${strategyReviewRangeSelecting ? 'on' : ''}" onclick="App.selectReviewRange()" ${strategyReviewRangeSelecting ? 'disabled' : ''}>${strategyReviewRangeSelecting ? '選擇中' : '選擇區間'}</button>`}
    </div>`;
  }

  function startStrategyReviewRange() {
    const agent = activeReviewAgent().agent; if (!agent) return;
    const symbol = reviewSymbolFor(agent);
    selectedReviewAgentUid = agent.uid;
    if (cur !== symbol) select(symbol, true);
    strategyReviewRange = null;
    strategyReviewRangeSelecting = true;
    PandaChart.clearReviewRange();
    $$('.tool-btn[data-tool]').forEach(button => button.classList.toggle('active', button.dataset.tool === 'cursor'));
    PandaChart.setRangeSelectMode(true);
    renderFactor();
    toast(`已進入 ${symbol} 區間選擇`);
  }

  function clearStrategyReviewRange(silent = false) {
    const hadRange = Boolean(strategyReviewRange || strategyReviewRangeSelecting);
    strategyReviewRange = null;
    strategyReviewRangeSelecting = false;
    PandaChart.clearReviewRange();
    if (curTab === 'factor' && hadRange) renderFactor();
    if (!silent && hadRange) toast('已恢復全部運行區間');
  }

  function handleStrategyReviewRange(range) {
    const hadRange = Boolean(strategyReviewRange || strategyReviewRangeSelecting);
    strategyReviewRange = range;
    strategyReviewRangeSelecting = false;
    if (curTab === 'factor' && (range || hadRange)) renderFactor();
    if (range) toast(`已選擇 ${range.bars} 根 K 線，智能分析已按區間更新`);
  }

  function reviewMarkerIds(agent, symbol = reviewSymbolFor(agent)) {
    const ids = tradeEvents.filter(t => t.agentUid === agent.uid && t.sym === symbol).map(t => String(t.uid));
    if (agent.sym === symbol) ids.unshift('entry_' + agent.uid);
    return ids;
  }

  function reviewChartAction(agent) {
    const symbol = reviewSymbolFor(agent);
    const hasTrades = Boolean(agent && reviewMarkerIds(agent, symbol).length);
    if (!hasTrades) return { text: '暫無交易點', disabled: true, focused: false, title: '首筆成交後即可在圖表查看' };
    const focused = focusedReviewAgentUid === agent.uid && symbol === cur && curTab === 'factor';
    if (focused) return { text: '交易點已高亮', disabled: true, focused: true, title: '將鼠標移到 B/S 點查看成交信息' };
    if (symbol === cur) return { text: '高亮交易點', disabled: false, focused: false, title: `高亮 ${symbol} 的實際 B/S 成交點` };
    return { text: '查看交易點', disabled: false, focused: false, title: `切換至 ${symbol} 並高亮實際 B/S 成交點` };
  }

  function syncReviewChartFocus() {
    const agent = curTab === 'factor' ? activeReviewAgent().agent : null;
    const symbol = agent ? reviewSymbolFor(agent) : null;
    PandaChart.focusAlertMarkerIds([]);
    PandaChart.focusTradeMarkers([]);
    PandaChart.focusTradeMarkerIds(agent && focusedReviewAgentUid === agent.uid && symbol === cur ? reviewMarkerIds(agent, symbol) : []);
  }

  function selectReviewStrategy(uid) {
    const agent = runningAgents.find(a => a.uid === uid);
    if (!agent) return;
    strategyReviewMode = agent.mode;
    selectedReviewAgentUid = uid;
    focusedReviewAgentUid = null;
    clearStrategyReviewRange(true);
    renderFactor();
    syncAgentMarkers();
    PandaChart.focusAlertMarkerIds([]);
    PandaChart.focusTradeMarkers([]); PandaChart.focusTradeMarkerIds([]);
  }

  function selectReviewSymbol(uid, symbol) {
    const agent = runningAgents.find(item => item.uid === uid);
    if (!agent || !strategyAffectedSymbols(agent).some(item => item.sym === symbol)) return;
    const preservedRange = strategyReviewRange ? { ...strategyReviewRange } : null;
    strategyReviewMode = agent.mode;
    selectedReviewAgentUid = agent.uid;
    reviewSymbolByAgent[agent.uid] = symbol;
    focusedReviewAgentUid = null;
    if (cur !== symbol) select(symbol, true);
    else renderFactor();
    if (preservedRange) {
      const startCandle = PandaChart.candles[preservedRange.start];
      const endCandle = PandaChart.candles[preservedRange.end];
      strategyReviewRange = { ...preservedRange, symbol, startTime: startCandle ? startCandle.time : preservedRange.startTime, endTime: endCandle ? endCandle.time : preservedRange.endTime };
      PandaChart.setReviewRange(strategyReviewRange);
      renderFactor();
    }
    syncAgentMarkers();
    syncReviewChartFocus();
    toast(`已切換至 ${symbol} · 保留 ${agent.name} 監測上下文`);
  }

  function openStrategyMonitor(uid, focusChart = false) {
    const agent = runningAgents.find(item => item.uid === uid); if (!agent) return;
    strategyReviewMode = agent.mode;
    selectedReviewAgentUid = agent.uid;
    reviewSymbolByAgent[agent.uid] = agent.sym;
    focusedReviewAgentUid = null;
    clearStrategyReviewRange(true);
    if (cur !== agent.sym) select(agent.sym, true);
    tab('factor');
    if (focusChart) focusReviewAgentChart();
  }

  function locateAnalysisEvent(agentUid, eventId) {
    const agent = runningAgents.find(item => item.uid === agentUid); if (!agent) return;
    const event = (strategyAnalysisEvents[agentUid] || []).find(item => item.id === eventId);
    openTradeMarkerDetail(event && event.markerId ? event.markerId : 'entry_' + agent.uid, {
      type: '策略事件', title: event ? event.title : agent.name,
      detail: event ? `${event.fact} · ${event.analysis}` : '策略運行事件',
      barIndex: event ? event.barIndex : agent.barIndex,
    });
  }

  function focusReviewAgentChart() {
    const agent = activeReviewAgent().agent; if (!agent) return;
    const symbol = reviewSymbolFor(agent);
    const markerIds = reviewMarkerIds(agent, symbol);
    if (!markerIds.length) { toast(`${symbol} 暫無實際交易點`, 'warn'); return; }
    selectedReviewAgentUid = agent.uid;
    if (cur !== symbol) select(symbol, true);
    focusedReviewAgentUid = agent.uid;
    syncAgentMarkers();
    PandaChart.focusAlertMarkerIds([]);
    PandaChart.focusTradeMarkers([]); PandaChart.focusTradeMarkerIds(markerIds);
    renderFactor();
    toast(`已在 ${symbol} 圖表高亮 ${agent.name} 的實際交易點，可懸停查看成交信息`);
  }

  function strategyAnalysisTime() {
    return new Date().toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function recordStrategyAnalysisEvent(agent, type, payload = {}) {
    if (!agent) return;
    const list = strategyAnalysisEvents[agent.uid] || (strategyAnalysisEvents[agent.uid] = []);
    const trace = strategyTrace(agent);
    const source = agent.mode === 'live' ? '券商訂單與成交回報' : '模擬撮合記錄';
    const orderId = payload.orderId || agent.orderId || '—';
    const side = payload.side || agent.side || 'buy';
    const sideLabel = side === 'sell' ? '賣出' : '買入';
    const qty = Number(payload.qty || agent.qty || 0);
    const price = Number(payload.price || agent.entry || 0);
    let event;
    if (type === 'signal') {
      event = {
        title: '策略信號已產生', fact: `${sideLabel} ${agent.sym} · ${trace.signalId}`,
        analysis: `${agent.name} 使用數據版本 ${trace.dataVersion} 完成本次計算，信號價格為 ${Number(agent.signalPrice || price).toFixed(2)}。`,
        confidence: '高', evidence: '策略快照 + 行情數據版本', traceId: trace.signalId, orderId: null,
      };
    } else if (type === 'risk') {
      event = {
        title: '賬戶風控已通過', fact: `目標數量 ${qty} 股 · ${trace.riskDecisionId}`,
        analysis: `賬戶資金、單筆風險 ${agent.riskPct || 1}% 與最大回撤限制 ${agent.drawdownLimit || 8}% 均通過校驗，未縮減目標數量。`,
        confidence: '高', evidence: '賬戶快照 + 風險預算', traceId: trace.riskDecisionId, orderId: null,
      };
    } else if (type === 'submitted') {
      event = {
        title: '策略委託已提交', fact: `${sideLabel} ${agent.sym} ${qty} 股 · 訂單 ${orderId}`,
        analysis: `信號產生後 ${Number(agent.orderLatencyMs == null ? 62 : agent.orderLatencyMs)}ms 提交委託；本次資金分配為賬戶淨值的 ${agent.allocPct || 2}%。`,
        confidence: '高', evidence: '策略快照 + 風控校驗', traceId: orderId, markerId: 'entry_' + agent.uid,
      };
    } else if (type === 'filled') {
      const signalPrice = Number(payload.signalPrice || price * .9996);
      const slippage = signalPrice ? (price / signalPrice - 1) * 100 : 0;
      event = {
        title: payload.first ? '首筆成交分析已生成' : '成交行為分析', fact: `${sideLabel} ${agent.sym} ${quantityLabel(agent.sym, qty)} @ ${price.toFixed(2)} ${symbolCurrency(agent.sym)} · 全部成交`,
        analysis: `成交價相對策略信號價偏差 ${slippage >= 0 ? '+' : ''}${slippage.toFixed(2)}%，本次成交數量與委託數量一致，未出現部分成交或重複委託。`,
        confidence: '高', evidence: '信號價 + 成交回報', traceId: trace.executionId, markerId: 'entry_' + agent.uid,
      };
    } else if (type === 'position') {
      const returnPct = agent.cost ? agent.pnl / agent.cost * 100 : 0;
      event = {
        title: '持倉行為快照', fact: `${agent.sym} × ${agent.qty} · 運行 ${agent.ticks} 個更新週期`,
        analysis: `快照時策略盈虧為 ${fmtSymbolMoney(agent.pnl, agent.sym, true)}（${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}%），運行最大回撤 ${Number(agent.maxDrawdownPct || 0).toFixed(2)}%。該描述只反映當前持倉狀態。`,
        confidence: '中', evidence: '持倉快照 + 實時盈虧', traceId: trace.strategyInstanceId, orderId: null,
      };
    } else if (type === 'alert') {
      event = {
        title: '策略預警事件分析', fact: agent.alert ? agent.alert.title : '策略預警已觸發',
        analysis: payload.detail || (agent.alert ? agent.alert.detail : '策略運行條件達到預警閾值。'),
        confidence: '高', evidence: '策略風控規則 + 持倉快照', traceId: trace.strategyInstanceId, orderId: null,
      };
    } else {
      const pnl = Number(payload.pnl || 0);
      event = {
        title: '平倉成交分析', fact: `${sideLabel} ${agent.sym} ${quantityLabel(agent.sym, qty)} @ ${price.toFixed(2)} ${symbolCurrency(agent.sym)} · 訂單 ${orderId}`,
        analysis: `本次平倉實現盈虧 ${fmtSymbolMoney(pnl, agent.sym, true)}，持有期間共記錄 ${agent.ticks || 0} 個更新週期；退出來源為${payload.reason || '策略停止'}。`,
        confidence: '高', evidence: '退出訂單 + 成交回報', traceId: payload.executionId || `EX-${String(orderId).replace(/[^a-zA-Z0-9]/g, '')}`, markerId: payload.markerId || null,
      };
    }
    list.unshift({ id: 'ae' + (++strategyAnalysisEventSeq), type, time: strategyAnalysisTime(), barIndex: payload.barIndex == null ? Math.max(0, PandaChart.candles.length - 1) : payload.barIndex, source, orderId: event.orderId === null ? null : orderId, ...event });
    if (list.length > 30) list.length = 30;
    refreshStrategyAnalysisPanel(agent, type);
  }

  function ensureStrategyAnalysis(agent) {
    const events = strategyAnalysisEvents[agent.uid];
    if (events && events.length) return;
    const order = orderRecords.find(item => item.id === agent.orderId);
    if (!order) return;
    recordStrategyAnalysisEvent(agent, 'signal', { side: order.side, qty: order.qty, price: agent.signalPrice || order.price });
    recordStrategyAnalysisEvent(agent, 'risk', { side: order.side, qty: order.qty, price: order.price });
    recordStrategyAnalysisEvent(agent, 'submitted', { orderId: order.id, side: order.side, qty: order.qty, price: order.price });
    if (order.filled) recordStrategyAnalysisEvent(agent, 'filled', { orderId: order.id, side: order.side, qty: order.filled, price: order.price, first: true });
  }

  function renderStrategyAnalysis(agent) {
    ensureStrategyAnalysis(agent);
    const range = activeStrategyReviewRange(agent);
    const allEvents = strategyAnalysisEvents[agent.uid] || [];
    const events = allEvents.filter(event => rangeIncludesBar(range, event.barIndex));
    const orders = orderRecords.filter(item => item.agentUid === agent.uid || item.id === agent.orderId);
    const analyzedOrders = new Set(events.filter(event => event.orderId).map(event => event.orderId));
    const coveredOrders = orders.filter(order => analyzedOrders.has(order.id)).length;
    const coverage = orders.length ? Math.round(coveredOrders / orders.length * 100) : 0;
    const attribution = strategyAttribution(agent);
    const returnPct = agent.cost ? attribution.netPnl / agent.cost * 100 : 0;
    const drawdownPct = Number(agent.maxDrawdownPct || Math.min(0, returnPct));
    const environment = agent.mode === 'live' ? '實盤' : '模擬盤';
    const chartAction = reviewChartAction(agent);
    const scopeText = range ? `${formatReviewRangeDate(range.startTime)}–${formatReviewRangeDate(range.endTime)}（${range.bars} 根 K 線）` : '全部運行區間';
    const performanceAnalysis = !attribution.trades.length
      ? `所選區間沒有實際成交，不生成收益或成本歸因。統計範圍為 ${scopeText}。`
      : returnPct >= 0
        ? `${scopeText} 歸屬淨收益 ${fmtMoney(attribution.netPnl, true)}，其中滑點影響 ${formatCostImpact(attribution.slippageCost)}、手續費 ${formatCostImpact(attribution.feeCost)}。收益方向為正。`
        : `${scopeText} 歸屬淨收益 ${fmtMoney(attribution.netPnl, true)}，其中滑點影響 ${formatCostImpact(attribution.slippageCost)}、手續費 ${formatCostImpact(attribution.feeCost)}。負收益只代表該統計範圍。`;
    const rangeAlert = events.find(event => event.type === 'alert');
    const riskAnalysis = rangeAlert
      ? `策略在所選範圍內記錄預警：${rangeAlert.fact || rangeAlert.analysis}。分析僅陳述觸發條件和當時狀態。`
      : `${scopeText} 未記錄策略預警；全程運行最大回撤為 ${drawdownPct.toFixed(2)}%。兩者統計口徑已分開展示。`;
    const timeline = events.length ? events.map(event => `<article class="strategy-analysis-event ${event.type} ${event.markerId ? 'locatable' : ''}" ${event.markerId ? `onclick="App.locateAnalysisEvent('${agent.uid}','${event.id}')" title="定位相關成交點"` : ''}>
      <i></i><div class="analysis-event-body"><header><b>${event.title}</b><time>${event.time}</time></header><strong>${event.fact}</strong><p>${event.analysis}</p><footer><span>${event.source}</span><span>證據：${event.evidence}</span><span>置信度 ${event.confidence}</span>${event.traceId ? `<span>${event.traceId}</span>` : ''}${event.markerId ? `<span class="event-locate">${IC('target', 9)} 定位成交</span>` : ''}</footer></div>
    </article>`).join('') : `<div class="analysis-waiting">${IC('clock', 18)}<b>${range ? '所選區間暫無策略事件' : '等待首筆成交'}</b><span>${range ? 'AI 不會引用區間外的交易行為。' : '首筆訂單成交後將自動生成分析。'}</span></div>`;
    return `<div class="ai-analysis-scope"><span>${IC('ai', 13)} ${environment}策略分析 · ${range ? '區間復盤' : agent.aiAnalysisEnabled ? '關鍵事件更新' : '已暫停更新'}</span><button class="${chartAction.focused ? 'is-focused' : ''}" onclick="App.focusReviewChart()" ${chartAction.disabled ? 'disabled' : ''} title="${chartAction.title}">${IC(chartAction.focused ? 'ok' : 'target', 11)} ${chartAction.text}</button></div>
      <div class="analysis-trust-strip"><div><b>${coverage}%</b><span>訂單分析覆蓋</span></div><div><b>${events.length}</b><span>可追溯事件</span></div><div><b>${agent.mode === 'live' ? '券商回報' : '模擬撮合'}</b><span>主要數據源</span></div></div>
      ${renderStrategyTraceChain(agent)}
      <div class="ai-strategy-analysis">
        <section><b>表現歸因</b><p>${performanceAnalysis}</p></section>
        <section><b>執行行為</b><p>${scopeText} 記錄 ${attribution.trades.length} 筆實際成交；交易時段為${attribution.session}，入場類型為${attribution.entryTypes}，退出類型為${attribution.exitTypes}。不包含區間外事件和未成交訊號。</p></section>
        <section><b>風險狀態</b><p>${riskAnalysis}</p></section>
      </div>
      <div class="panel-title analysis-timeline-title">交易分析時間線 <span class="badge-ai">${events.length} 條</span></div>
      <div class="strategy-analysis-timeline">${timeline}</div>
      <div class="ai-analysis-disclaimer">${IC('info', 12)} AI 僅分析 ${scopeText} 內已發生的策略行為；不提供買賣推薦、不修改策略，也不觸發任何交易。</div>
      <div class="data-provenance">${IC('info', 12)} ${agent.name} · ${agent.sym} · ${agent.accountName} · ${agent.mode === 'live' ? '券商成交回報' : '模擬撮合'} · TQX Consolidated ${agent.dataLatencyMs || 18}ms · ${strategyTrace(agent).dataVersion} · ${adjustmentLabel(agent.sym)}</div>`;
  }

  function renderAIAnalysisGate(agent) {
    const blocked = !hasTradingMembership() ? '需要 Basic / Pro 會員權限' : !hasCompute() ? '算力已耗盡，暫不能生成分析' : '';
    return `<div class="ai-analysis-gate">
      <span class="ai-analysis-gate-icon">${IC('ai', 20)}</span>
      <b>${blocked || 'AI 策略分析尚未開啟'}</b>
      <p>策略運行、風控、盈虧和成交記錄保持正常；開啟後將調用 AI 生成歸因與診斷，並消耗平台算力。</p>
      <button onclick="App.toggleStrategyAI('${agent.uid}')" ${blocked ? 'disabled' : ''}>${IC('ai', 12)} ${blocked ? '暫不可用' : '開啟並生成分析'}</button>
      <small>${!hasCompute() ? '補充算力後可重新開啟；已生成的歷史結果不會刪除。' : '僅在成交、預警、平倉或重新選擇分析區間時更新，不隨每個行情 Tick 調用。'}</small>
    </div>`;
  }

  function strategyAIAnalysisContent(agent) {
    if (!agent.aiAnalysisGenerated) return renderAIAnalysisGate(agent);
    if (agent.aiAnalysisEnabled || !agent.aiAnalysisSnapshot) {
      agent.aiAnalysisGeneratedAt = strategyAnalysisTime();
      agent.aiAnalysisSnapshot = renderStrategyAnalysis(agent);
    }
    return agent.aiAnalysisSnapshot;
  }

  function renderAIAnalysisControl(agent) {
    const generated = Boolean(agent.aiAnalysisGenerated);
    const blocked = !hasTradingMembership() ? '需要會員權限' : !hasCompute() ? '算力已耗盡' : '';
    const state = agent.aiAnalysisEnabled ? '算力消耗中' : blocked || (generated ? '已暫停更新' : '未開啟');
    const detail = agent.aiAnalysisEnabled
      ? '關鍵事件將自動更新分析並消耗算力'
      : blocked
        ? `${blocked}，已生成結果保留`
      : generated
        ? `已生成結果保留${agent.aiAnalysisGeneratedAt ? ` · ${agent.aiAnalysisGeneratedAt}` : ''}`
        : '開啟後生成分析並消耗算力';
    return `<div class="ai-analysis-control ${agent.aiAnalysisEnabled ? 'on' : ''} ${blocked ? 'blocked' : ''}">
      <div><span>${IC('ai', 13)}<b>AI 策略分析</b><em>${state}</em></span><small>${detail}</small></div>
      <button role="switch" aria-checked="${Boolean(agent.aiAnalysisEnabled)}" onclick="App.toggleStrategyAI('${agent.uid}')" ${blocked && !agent.aiAnalysisEnabled ? 'disabled' : ''} title="${blocked || (agent.aiAnalysisEnabled ? '關閉後停止新增 AI 分析算力消耗' : '開啟 AI 策略分析，將消耗算力')}"><i></i><span>${agent.aiAnalysisEnabled ? '已開啟' : blocked ? '不可用' : '開啟'}</span></button>
    </div>`;
  }

  function toggleStrategyAI(uid) {
    const agent = runningAgents.find(item => item.uid === uid); if (!agent) return;
    if (agent.aiAnalysisEnabled) {
      agent.aiAnalysisEnabled = false;
      if (agent.aiAnalysisSnapshot) agent.aiAnalysisSnapshot = agent.aiAnalysisSnapshot.replace('關鍵事件更新', '已暫停更新');
      renderFactor();
      toast('已關閉 AI 策略分析；停止新增分析算力消耗，已生成結果保留');
      return;
    }
    if (!hasTradingMembership()) { showTradeMembershipRequired('AI 策略分析'); return; }
    if (!hasCompute()) { toast('算力已耗盡，無法開啟 AI 策略分析', 'warn'); return; }
    agent.aiAnalysisEnabled = true;
    agent.aiAnalysisGenerated = true;
    agent.aiAnalysisGeneratedAt = strategyAnalysisTime();
    agent.aiAnalysisSnapshot = null;
    renderFactor();
    logAudit('AI 分析', `${agent.name} 已開啟 AI 策略分析`, '將在成交、預警、平倉與分析區間變更時更新，並消耗平台算力', agent.account);
    toast('AI 策略分析已開啟並生成結果，將消耗平台算力', 'ai');
  }

  function refreshStrategyAnalysisPanel(agent, eventType = '') {
    if (!agent.aiAnalysisEnabled || !hasCompute() || !['filled', 'alert', 'exit'].includes(eventType)) return;
    agent.aiAnalysisGeneratedAt = strategyAnalysisTime();
    agent.aiAnalysisSnapshot = renderStrategyAnalysis(agent);
    if (curTab !== 'factor' || selectedReviewAgentUid !== agent.uid) return;
    const panel = $('#aiAnalysisBody');
    if (!panel) return;
    panel.innerHTML = agent.aiAnalysisSnapshot;
  }

  function renderFactor() {
    const { list, agent } = activeReviewAgent();
    if (!agent) {
      $('#rightBody').innerHTML = `<div class="panel on">
        <div class="panel-title">策略監測 · 復盤分析</div>
        ${reviewModeTabs()}
        <div class="strategy-monitor-empty explicit-state">
          <span class="strategy-monitor-empty-icon">${IC('charttype', 24)}</span>
          <b>暫無${strategyReviewMode === 'live' ? '實盤' : '模擬盤'}運行策略</b>
          <small>${strategyReviewMode === 'live' ? '實盤' : '模擬盤'} · 0 個應用實例 · 此處不顯示空白報表</small>
          <button onclick="${hasTradingMembership() ? "App.open('trade')" : "App.subscribeMembership()"}">${hasTradingMembership() ? '前往交易面板選擇策略' : '查看 Basic / Pro 權益'}</button>
        </div>
      </div>`;
      PandaChart.focusTradeMarkerIds([]);
      return;
    }
    const status = reviewAgentStatus(agent);
    const attribution = strategyAttribution(agent);
    const returnPct = agent.cost ? attribution.netPnl / agent.cost * 100 : 0;
    const drawdownPct = Number(agent.maxDrawdownPct || Math.min(0, returnPct));
    const tradeCount = reviewTradeCount(agent);
    const alertCount = list.filter(a => a.alert).length;
    let h = `<div class="panel on">
      <div class="panel-title">策略監測 · 復盤分析 <span class="badge-ai">${list.length} 個策略${alertCount ? ` · ${alertCount} 預警` : ''}</span></div>
      ${reviewModeTabs()}
      <div class="strategy-monitor-switch">
        <label for="strategyReviewSelect">監測策略</label>
        <select id="strategyReviewSelect" onchange="App.reviewStrategy(this.value)">
          ${list.map(a => {
            const itemStatus = reviewAgentStatus(a);
            const symbols = strategyAffectedSymbols(a);
            return `<option value="${a.uid}" ${a.uid === agent.uid ? 'selected' : ''}>${a.name} · ${symbols.length > 1 ? `${symbols.length} 個標的` : a.sym} · ${a.accountName} · ${itemStatus.text}</option>`;
          }).join('')}
        </select>
        <div class="strategy-monitor-context">
          <span class="strategy-monitor-status ${status.cls}" id="reviewStatus">${status.text}</span>
          <span>${agent.accountName} · ${agent.mode === 'live' ? '實盤資金' : '模擬盤'} · ${agent.orderId}</span>
        </div>
      </div>
      ${renderStrategyRuntimeHealth(agent)}
      <div class="metric-grid strategy-core-metrics">`;
    const coreMetrics = attribution.scoped ? [
      { id: 'reviewPnl', mv: fmtMoney(attribution.netPnl, true), ml: '區間淨收益', cls: attribution.netPnl >= 0 ? 'up-c' : 'down-c' },
      { id: 'reviewReturn', mv: `${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}%`, ml: '區間收益率', cls: returnPct >= 0 ? 'up-c' : 'down-c' },
      { id: 'reviewDrawdown', mv: `${drawdownPct.toFixed(2)}%`, ml: '運行最大回撤', cls: drawdownPct < 0 ? 'down-c' : '' },
    ] : [
      { id: 'reviewPnl', mv: fmtSymbolMoney(agent.pnl, agent.sym, true), ml: `運行盈虧 · ${symbolCurrency(agent.sym)}`, cls: agent.pnl >= 0 ? 'up-c' : 'down-c' },
      { id: 'reviewReturn', mv: `${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}%`, ml: '運行收益率', cls: returnPct >= 0 ? 'up-c' : 'down-c' },
      { id: 'reviewDrawdown', mv: `${drawdownPct.toFixed(2)}%`, ml: '運行最大回撤', cls: drawdownPct < 0 ? 'down-c' : '' },
    ];
    coreMetrics.forEach(m => h += `<div class="metric"><div class="mv ${m.cls || ''}" id="${m.id}">${m.mv}</div><div class="ml" id="${m.id}Label">${m.ml}</div></div>`);
    h += `</div>
      ${renderStrategyPrimaryAction(agent)}
      <section class="strategy-expanded-details" id="strategyExpandedDetails">
        <header><span>${IC('layers', 14)}<b>運行明細、來源與完整歸因</b><small>${tradeCount} 筆成交 · ${strategyAffectedSymbols(agent).length} 個涉及標的</small></span></header>
        <div class="strategy-expanded-details-body">
          ${renderStrategySymbolSwitcher(agent)}
          ${renderReviewRangeControl(agent)}
          ${renderStrategyDeviation(agent)}
          ${attribution.scoped ? '' : '<div class="bt-curve" id="btCurve"></div>'}
          <div class="strategy-analysis-validation"><span>${IC('ok', 11)} ${agent.name}</span><span>${IC('charttype', 11)} ${reviewSymbolFor(agent)} 圖表 · ${strategyAffectedSymbols(agent).length} 個涉及標的</span><span>${IC('ok', 11)} ${attribution.scoped ? `${attribution.range.bars} 根 K 線區間` : '策略匯總區間'}</span></div>
          ${renderStrategyAttribution(agent)}
          ${renderAIAnalysisControl(agent)}
          <div id="aiAnalysisBody">${strategyAIAnalysisContent(agent)}</div>
        </div>
      </section></div>`;
    $('#rightBody').innerHTML = h;
    requestAnimationFrame(drawStrategyExpandedDetails);
  }

  function drawBTCurve(agent = activeReviewAgent().agent) {
    const box = $('#btCurve'); if (!box) return;
    box.innerHTML = '';
    const c = el('canvas'); c.width = box.clientWidth * 2; c.height = box.clientHeight * 2;
    c.style.width = '100%'; c.style.height = '100%'; box.appendChild(c);
    const x = c.getContext('2d'); x.scale(2, 2);
    const W = box.clientWidth, H = box.clientHeight;
    const raw = agent && Array.isArray(agent.pnlHistory) && agent.pnlHistory.length ? agent.pnlHistory : [0];
    const values = (raw.length > 1 ? raw : [0, raw[0]]).map(v => v / 100);
    const min = Math.min(0, ...values), max = Math.max(0, ...values);
    const pad = Math.max(1, (max - min) * .15);
    const lo = min - pad, hi = max + pad;
    const py = value => H - 12 - (value - lo) / Math.max(1, hi - lo) * (H - 28);
    x.beginPath(); x.moveTo(5, py(0)); x.lineTo(W - 5, py(0)); x.strokeStyle = '#2a3a4f'; x.lineWidth = 1; x.stroke();
    const drawC = (arr, color, fill) => {
      x.beginPath();
      arr.forEach((v, i) => { const px = i / Math.max(1, arr.length - 1) * (W - 10) + 5; i === 0 ? x.moveTo(px, py(v)) : x.lineTo(px, py(v)); });
      x.strokeStyle = color; x.lineWidth = 1.6; x.stroke();
      if (fill) { x.lineTo(W - 5, py(0)); x.lineTo(5, py(0)); x.fillStyle = 'rgba(79,180,119,.13)'; x.fill(); }
    };
    drawC(values, agent && agent.pnl < 0 ? '#e56b78' : '#4fb477', true);
    x.fillStyle = '#94a3b8'; x.font = '9px sans-serif';
    x.fillText('● 啟動以來策略盈虧', 8, 14);
    x.textAlign = 'right'; x.fillText(agent ? fmtSymbolMoney(agent.pnl, agent.sym, true) : '$0.00 USD', W - 8, 14);
  }

  function refreshReviewMonitor() {
    if (curTab !== 'factor') return;
    const { agent } = activeReviewAgent();
    if (!agent || !$('#strategyReviewSelect')) return;
    const attribution = strategyAttribution(agent);
    const scoped = attribution.scoped;
    const pnlValue = scoped ? attribution.netPnl : agent.pnl;
    const returnPct = agent.cost ? pnlValue / agent.cost * 100 : 0;
    const drawdownPct = Number(agent.maxDrawdownPct || Math.min(0, returnPct));
    const status = reviewAgentStatus(agent);
    const pnl = $('#reviewPnl'), ret = $('#reviewReturn'), drawdown = $('#reviewDrawdown'), trades = $('#reviewTrades'), statusEl = $('#reviewStatus');
    if (pnl) { pnl.textContent = fmtMoney(pnlValue, true); pnl.className = 'mv ' + (pnlValue >= 0 ? 'up-c' : 'down-c'); }
    if (ret) { ret.textContent = `${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}%`; ret.className = 'mv ' + (returnPct >= 0 ? 'up-c' : 'down-c'); }
    if (drawdown) { drawdown.textContent = scoped ? formatCostImpact(attribution.slippageCost) : `${drawdownPct.toFixed(2)}%`; drawdown.className = 'mv ' + (scoped || drawdownPct < 0 ? 'down-c' : ''); }
    if (trades) trades.textContent = `${reviewTradeCount(agent)} 筆`;
    if (statusEl) { statusEl.textContent = status.text; statusEl.className = `strategy-monitor-status ${status.cls}`; }
    const attributionPanel = $('#strategyAttribution');
    if (attributionPanel) attributionPanel.outerHTML = renderStrategyAttribution(agent);
    if (!scoped) drawBTCurve(agent);
    refreshStrategyAnalysisPanel(agent);
  }

  function addIndicator(name) {
    const item = indicatorItems.find(indicator => indicator.name === name);
    if (item && !isStudyApplied(item.id)) {
      appliedStudies.push({ ...item, visible: true, appliedMode: item.display });
      if (item.id === 'ma' && !maLayerItems.length) {
        maLayerItems = [
          { id: 'ma5', name: 'MA5', period: 5, color: '#ffb547', width: 1.3, visible: true, showPrice: true, showName: true },
          { id: 'ma20', name: 'MA20', period: 20, color: '#4d9fff', width: 1.3, visible: true, showPrice: true, showName: true },
          { id: 'ma60', name: 'MA60', period: 60, color: '#b3a9ff', width: 1.3, visible: true, showPrice: true, showName: true },
        ];
      }
      syncLayerVisuals();
      renderLegend();
    }
  }

  /* ============================================================
     下拉菜單
     ============================================================ */
  function dropdown(anchor, content) {
    const dd = $('#dropdown');
    dd.innerHTML = content;
    dd.classList.add('on');
    const r = anchor.getBoundingClientRect();
    dd.style.left = Math.min(r.left, window.innerWidth - dd.offsetWidth - 10) + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
  }
  function closeDropdown() { $('#dropdown').classList.remove('on'); }

  const dropdowns = {
    tf(a) {
      dropdown(a, `<div class="dd-head">時間週期</div>` + D.timeframes.map(t => `<div class="dd-item ${t === curTF ? 'on' : ''}" onclick="App.setTF('${t}')">${t}${t === curTF ? '<span class="ck">✓</span>' : ''}</div>`).join(''));
    },
    type(a) {
      let h = `<div class="dd-head">常用圖表類型</div><div class="dd-grid" style="width:340px">`;
      D.chartTypes.forEach(t => h += `<div class="dd-item ${t.id === curType ? 'on' : ''}" onclick="App.setType('${t.id}')"><span class="ic">${IC(t.i, 18)}</span><div><div>${t.n}</div><div class="desc">${t.d}</div></div></div>`);
      h += `</div>`;
      dropdown(a, h);
    },
  };

  /* ============================================================
     模態
     ============================================================ */
  function modal(title, body, actions = []) {
    $('#modal').className = 'modal' + (title.includes('指標庫') || title.includes('指標中心') || title.includes('回測報告') || title.includes('復盤報告') || title.includes('組合風險') || title.includes('實盤賬戶管理') || title.includes('數據與券商連接') || title.includes('交易解釋') || title.includes('事件解釋') ? ' lg' : '') + (title.includes('指標中心') ? ' indicator-center-modal' : '');
    $('#modal').innerHTML = `
      <div class="modal-head"><h3>${title}</h3><button class="x" onclick="App.closeModal()">✕</button></div>
      <div class="modal-body">${body}</div>
      ${actions.length ? `<div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" onclick="${a.onclick || 'App.closeModal()'}">${a.t}</button>`).join('')}</div>` : ''}`;
    $('#modalMask').classList.add('on');
  }
  function closeModal() { $('#modalMask').classList.remove('on'); }

  function refreshConnectionSurface() {
    const label = $('#connState');
    const button = $('.status-health');
    if (!label || !button) return;
    const broker = tradeMode === 'live' && activeBroker ? brokerById(activeBroker) : null;
    const sync = broker ? (reconciliationState[broker.id] || { status: 'pending' }) : null;
    const feed = marketDataSnapshot(cur);
    const attention = feed.status !== 'connected' || (sync && sync.status !== 'matched');
    const feedLabel = feed.status === 'loading' ? '行情載入中'
      : feed.status === 'disconnected' ? `${symbolMarketProfile(cur).label}行情已斷線`
      : feed.status === 'stale' ? `${symbolMarketProfile(cur).label}行情陳舊 · ${feed.lastTick}`
      : `${symbolMarketProfile(cur).label}行情正常 · ${feed.latencyMs}ms · ${feed.integrity}`;
    label.textContent = broker
      ? `${feedLabel} · ${broker.name} ${sync.status === 'matched' ? '已對賬' : sync.status === 'syncing' ? '對賬中' : '待對賬'}`
      : feedLabel;
    button.classList.toggle('attention', Boolean(attention));
    button.title = '查看行情源、券商連接、訂單回報與賬戶對賬狀態';
    renderTradingContext();
    renderChartState();
  }

  function currentSymbolTradingContext() {
    const selectedUid = selectedTradeContext && selectedTradeContext.agentUid;
    const agents = runningAgents.filter(agent => agent.sym === cur || strategyAffectedSymbols(agent).some(item => item.sym === cur));
    const selectedAgent = agents.find(agent => agent.uid === selectedUid);
    const reviewAgent = curTab === 'factor' ? activeReviewAgent().agent : null;
    const agent = selectedAgent || (reviewAgent && agents.some(item => item.uid === reviewAgent.uid) ? reviewAgent : null) || agents[0] || null;
    const positionAccountIds = Object.entries(positionBook)
      .filter(([, positions]) => positions.some(position => position.sym === cur && Number(position.qty) !== 0))
      .map(([id]) => id);
    const orderAccountIds = orderRecords
      .filter(order => order.sym === cur && (['pending', 'partial'].includes(order.status) || (order.status === 'filled' && Number(order.filled) > 0)))
      .map(order => order.account);
    const selectedAccountId = selectedTradeContext && (selectedTradeContext.sym === cur || selectedTradeContext.symbol === cur)
      ? selectedTradeContext.account : null;
    const accountIds = [...new Set([
      selectedAccountId,
      ...agents.map(item => item.account),
      ...positionAccountIds,
      ...orderAccountIds,
    ].filter(Boolean))].filter(id => accountByAnyId(id)).sort((a, b) => {
      if (a === selectedAccountId) return -1;
      if (b === selectedAccountId) return 1;
      const agentA = agents.findIndex(item => item.account === a);
      const agentB = agents.findIndex(item => item.account === b);
      if (agentA >= 0 || agentB >= 0) {
        if (agentA < 0) return 1;
        if (agentB < 0) return -1;
        if (agentA !== agentB) return agentA - agentB;
      }
      return Number(Boolean(brokerById(b))) - Number(Boolean(brokerById(a)));
    });
    const accounts = accountIds.map(id => accountByAnyId(id));
    const hasLive = accountIds.some(id => Boolean(brokerById(id))) || agents.some(item => item.mode === 'live');
    const hasSim = accountIds.some(id => Boolean(simAccountById(id))) || agents.some(item => item.mode === 'sim');
    const modeText = hasLive && hasSim ? '實盤 + 模擬盤' : hasLive ? '實盤' : hasSim ? '模擬盤' : '未交易';
    const accountText = accounts.length === 0 ? '無關聯賬戶'
      : accounts.length === 1 ? `${accounts[0].name} · ${accounts[0].acct}`
      : `${accounts.slice(0, 2).map(item => item.name).join(' + ')}${accounts.length > 2 ? ` · 共 ${accounts.length} 個` : ''}`;
    return {
      agent, agents, accountIds, accounts, hasLive, hasSim, modeText, accountText,
      accountTitle: accounts.length ? accounts.map(item => `${item.name} · ${item.acct}`).join('；') : '當前標的沒有持倉、運行策略或有效訂單',
    };
  }

  function currentContextAgent() {
    return currentSymbolTradingContext().agent;
  }

  function contextAnomalies(context = currentSymbolTradingContext()) {
    const ids = context.accountIds;
    const anomalies = [];
    const feed = marketDataSnapshot(cur);
    const market = symbolMarketProfile(cur);
    if (feed.status === 'disconnected') anomalies.push({ kind: 'data', cls: '', icon: 'link', text: `${market.label}行情已斷線` });
    else if (feed.status === 'stale') anomalies.push({ kind: 'data', cls: 'warn', icon: 'clock', text: `${market.label}數據陳舊 · ${feed.lastTick}` });
    else if (feed.status === 'loading') anomalies.push({ kind: 'data', cls: 'warn', icon: 'clock', text: '行情正在載入' });
    const haltedId = ids.find(id => accountHalted(id));
    if (haltedId) anomalies.push({ kind: 'account', id: haltedId, cls: '', icon: 'warn', text: `${(accountByAnyId(haltedId) || {}).name || '關聯賬戶'}策略已停止` });
    else if (ids.some(id => auditRecords.some(record => record.account === id && record.type === '策略停止'))) anomalies.push({ kind: 'audit', cls: 'warn', icon: 'history', text: '關聯賬戶最近有策略停止' });
    const unmatchedLiveId = ids.find(id => brokerById(id) && (reconciliationState[id] || {}).status !== 'matched');
    if (unmatchedLiveId) {
      const sync = reconciliationState[unmatchedLiveId] || { status: 'pending' };
      anomalies.push({ kind: 'reconcile', id: unmatchedLiveId, cls: '', icon: 'compare', text: sync.status === 'syncing' ? '關聯持倉對賬中' : '關聯持倉不一致' });
    }
    const abnormalOrder = orderRecords.find(order => order.sym === cur && ids.includes(order.account) && order.filled > 0 && Number(order.signalPrice) && Math.abs((Number(order.price) / Number(order.signalPrice) - 1) * 100) > .05);
    if (abnormalOrder) anomalies.push({ kind: 'order', id: abnormalOrder.id, cls: 'warn', icon: 'trending-up', text: `${abnormalOrder.id} 滑點異常` });
    const riskAccountId = ids.find(id => {
      const account = accountByAnyId(id);
      if (!account) return false;
      const risk = riskSnapshotForAccount(account, brokerById(id) ? 'live' : 'sim');
      return risk.usage > risk.budget.usage || risk.stressPct > risk.budget.stress;
    });
    if (riskAccountId) {
      anomalies.push({ kind: 'risk', id: riskAccountId, cls: '', icon: 'gauge', text: `${(accountByAnyId(riskAccountId) || {}).name || '關聯賬戶'}風險超限` });
    }
    return anomalies;
  }

  function renderTradingContext() {
    const bar = $('#tradeContextBar'); if (!bar) return;
    const s = cur$();
    const market = symbolMarketProfile(s);
    const feed = marketDataSnapshot(s.code);
    const context = currentSymbolTradingContext();
    const agent = context.agent;
    const app = $('#app'); if (app) app.classList.toggle('live-environment', context.hasLive);
    const anomalies = contextAnomalies(context);
    const anomalyHtml = anomalies.length
      ? anomalies.map(item => `<button class="context-anomaly ${item.cls}" onclick="App.contextAction('${item.kind}'${item.id ? `,'${item.id}'` : ''})">${IC(item.icon, 11)} ${item.text}</button>`).join('')
      : '';
    const layerButton = (id, label, critical = false) => `<button class="${markerLayerState[id] ? 'on' : ''} ${critical ? 'critical' : ''}" onclick="App.markerLayer('${id}')" aria-pressed="${markerLayerState[id]}">${label}</button>`;
    const strategyText = context.agents.length > 1 ? `${agent.name} 等 ${context.agents.length} 個` : agent ? `${agent.name} · ${strategyTrace(agent).strategyInstanceId}` : '未運行';
    bar.innerHTML = `<div class="trade-context-core">
        <span class="context-item market-time"><span>交易所時間</span><b>${market.exchangeTime} · ${market.phase}</b></span>
        <span class="context-item strategy" title="${context.agents.length ? context.agents.map(item => `${item.name} · ${strategyTrace(item).strategyInstanceId}`).join('；') : '當前標的沒有運行策略'}"><span>策略</span><b>${strategyText}</b></span>
        <span class="context-item ${context.hasLive ? 'live' : ''}"><span>模式</span><b>${context.modeText}</b></span>
        <span class="context-item account" title="${context.accountTitle}"><span>賬戶</span><b>${context.accountText}</b></span>
      </div><span class="context-divider"></span><div class="trade-context-alerts">${anomalyHtml}</div>
      <div class="trade-layer-controls">${layerButton('fills', '成交')}${layerButton('critical', '嚴重異常', true)}${layerButton('signals', '信號')}<button class="marker-density-control" onclick="App.markerDensity()" title="切換標記密度：精簡 / 標準 / 完整">密度 ${markerDensityLabel()}</button></div>`;
  }

  function toggleMarkerLayer(layer) {
    if (!(layer in markerLayerState)) return;
    markerLayerState[layer] = !markerLayerState[layer];
    syncAgentMarkers();
    renderTradingContext();
  }

  function markerDensityLabel() {
    return ({ compact: '精簡', standard: '標準', full: '完整' })[markerDensity] || '標準';
  }

  function cycleMarkerDensity() {
    const levels = ['compact', 'standard', 'full'];
    markerDensity = levels[(levels.indexOf(markerDensity) + 1) % levels.length];
    localStorage.setItem('tqx.markerDensity.v1', markerDensity);
    PandaChart.setMarkerDensity(markerDensity);
    syncAgentMarkers();
    toast(`圖表標記密度：${markerDensityLabel()} · ${markerDensity === 'compact' ? '優先聚合並減少輔助標籤' : markerDensity === 'full' ? '放寬拆分並顯示完整歸因' : '平衡主圖清晰度與追溯信息'}`);
  }

  function openContextAction(kind, id = '') {
    if (kind === 'data' || kind === 'reconcile') { openDataConnectionCenter(); return; }
    if (kind === 'order' && id) { openOrderDetail(id); return; }
    if (kind === 'risk') {
      if (id && accountByAnyId(id)) {
        portfolioRiskMode = brokerById(id) ? 'live' : 'sim';
        showNormalRiskAccounts = true;
        openPortfolioRisk();
      } else openPortfolioRisk(true);
      return;
    }
    if (kind === 'account') {
      if (id && brokerById(id)) { tradeMode = 'live'; activeBroker = id; }
      else if (id && simAccountById(id)) { tradeMode = 'sim'; activeSimAccount = id; }
      if (!tradeOpen) toggleTrade(true); else renderTrade();
      syncAgentMarkers(); refreshConnectionSurface(); renderHead();
      return;
    }
    if (kind === 'audit') { positionView = 'audit'; if (!tradeOpen) toggleTrade(true); else renderTrade(); }
  }

  function renderChartState() {
    const layer = $('#chartStateLayer'); if (!layer) return;
    const feed = marketDataSnapshot(cur);
    if (feed.status === 'connected') { layer.className = 'chart-state-layer'; layer.innerHTML = ''; return; }
    const config = feed.status === 'loading'
      ? { cls: 'loading', icon: 'clock', title: '行情正在載入', detail: '正在校驗權限、K 線完整性与最新 Tick。', action: '' }
      : feed.status === 'stale'
        ? { cls: 'warn', icon: 'clock', title: `${symbolMarketProfile(cur).label}數據已陳舊`, detail: `最後 Tick ${feed.lastTick}；下單前請先恢復實時行情。`, action: '<button onclick="App.retryData()">重新同步</button>' }
        : { cls: 'error', icon: 'link', title: '行情連接已中斷', detail: '圖表保留最後快照，策略不會基於斷線數據產生新委託。', action: '<button onclick="App.retryData()">重新連接</button>' };
    layer.className = `chart-state-layer on ${feed.status === 'stale' ? 'banner' : ''}`;
    layer.innerHTML = `<div class="chart-state-card ${config.cls}"><span class="state-icon">${IC(config.icon, 17)}</span><span><b>${config.title}</b><small>${config.detail}</small></span>${config.action}</div>`;
  }

  function retryMarketData() {
    marketDataStatusByMarket.us = null; marketDataStatusByMarket.hk = null;
    marketDataState.status = 'loading'; marketDataState.integrity = '校驗中'; marketDataState.lastTick = '載入中';
    refreshConnectionSurface(); renderHead();
    setTimeout(() => {
      marketDataState.status = 'connected'; marketDataState.latencyMs = 18; marketDataState.integrity = '完整'; marketDataState.lastTick = '剛剛';
      refreshConnectionSurface(); renderHead(); toast('行情連接已恢復，數據完整性校驗通過');
    }, 800);
  }

  function brokerConnectionState(broker) {
    const sync = reconciliationState[broker.id] || {
      status: 'pending', last: '待首次對賬', positions: (positionBook[broker.id] || []).length,
      orders: orderRecords.filter(o => o.account === broker.id).length, executions: 0, cashDiff: 0,
    };
    const connected = broker.bound;
    return {
      sync, connected,
      state: !connected ? '未連接' : sync.status === 'matched' ? '連接正常' : sync.status === 'syncing' ? '正在同步' : '需要對賬',
      cls: !connected ? 'offline' : sync.status === 'matched' ? 'normal' : 'attention',
    };
  }

  function openDataConnectionCenter() {
    const s = cur$();
    const bound = boundBrokers();
    const currentFeed = marketDataSnapshot(s.code);
    const usFeed = marketDataSnapshot('AAPL'), hkFeed = marketDataSnapshot('00700');
    const feedOk = currentFeed.status === 'connected';
    const feedLabel = feedOk ? '連接正常' : currentFeed.status === 'loading' ? '正在載入' : currentFeed.status === 'stale' ? '數據陳舊' : '連接中斷';
    const feedCls = feedOk ? 'normal' : currentFeed.status === 'loading' || currentFeed.status === 'stale' ? 'attention' : 'offline';
    const brokerRows = bound.length ? bound.map(b => {
      const state = brokerConnectionState(b);
      const sync = state.sync;
      return `<article class="connection-broker-card ${state.cls} ${activeBroker === b.id && tradeMode === 'live' ? 'selected' : ''}">
        <div class="connection-broker-head"><span class="connection-state-dot"></span><div><b>${b.name}</b><small>${b.acct} · ${b.region}</small></div><span class="connection-state-label">${state.state}</span></div>
        <div class="connection-channel-grid"><div><span>交易通道</span><b>${state.connected ? '已授權' : '未授權'}</b></div><div><span>訂單回報</span><b>${state.connected ? '推送正常' : '—'}</b></div><div><span>持倉同步</span><b>${sync.status === 'matched' ? '一致' : sync.status === 'syncing' ? '同步中' : '待確認'}</b></div><div><span>通道延時</span><b>${b.latency}</b></div></div>
        <div class="connection-reconcile-row"><span>${IC(sync.status === 'matched' ? 'ok' : 'warn', 12)} 持倉 ${sync.positions || 0} · 訂單 ${sync.orders || 0} · 成交 ${sync.executions || 0} · 資金差額 ${fmtAccountMoney(sync.cashDiff || 0, b, true)}</span><button ${sync.status === 'syncing' ? 'disabled' : ''} onclick="App.reconcileConnection('${b.id}')">${sync.status === 'syncing' ? '對賬中…' : '立即對賬'}</button></div>
        <footer>最後同步 ${sync.last} · 券商回報為賬戶狀態最終依據</footer>
      </article>`;
    }).join('') : `<div class="connection-empty">${IC('warn', 18)}<b>尚未綁定實盤券商</b><span>行情研究仍可使用；實盤下單、持倉同步與成交回報暫不可用。</span></div>`;
    modal(IC(feedOk ? 'ok' : 'warn', 17) + ' 數據與券商連接中心', `
      <div class="connection-context-strip"><span><b>${cur}</b> · ${curTF} · ${s.mkt === 'us' ? '美股' : '港股'} · ${adjustmentLabel(s)}</span><span class="${tradeMode === 'live' ? 'live-env' : 'up-c'}">${tradeMode === 'live' ? `實盤${activeBroker ? ' · ' + brokerById(activeBroker).name : ' · 未選賬戶'}` : `模擬盤 · ${activeAcct().name}`}</span></div>
      <section class="connection-section"><header><div><b>行情數據</b><small>策略計算與圖表顯示使用同一數據上下文</small></div><span class="connection-health-badge ${feedCls}">${IC(feedOk ? 'ok' : 'warn', 11)} ${feedLabel}</span></header>
        <div class="connection-market-summary"><div class="connection-provider"><span class="connection-provider-mark">${s.mkt === 'hk' ? 'HK' : 'US'}</span><div><b>${currentFeed.provider}</b><small>${currentFeed.feed} · 當前標的</small></div></div><div><span>行情延時</span><b>${currentFeed.latencyMs}ms</b></div><div><span>最後 Tick</span><b>${currentFeed.lastTick}</b></div><div><span>行情權限</span><b>${currentFeed.entitlement}</b></div></div>
        <div class="connection-quality-grid"><div><span>美股行情</span><b class="${usFeed.status === 'connected' ? 'up-c' : 'down-c'}">${usFeed.providerShort} · ${usFeed.latencyMs}ms · ${usFeed.integrity}</b></div><div><span>港股行情</span><b class="${hkFeed.status === 'connected' ? 'up-c' : 'down-c'}">${hkFeed.providerShort} · ${hkFeed.latencyMs}ms · ${hkFeed.integrity}</b></div><div><span>異常價格</span><b>${currentFeed.abnormalPrices}</b></div><div><span>當前完整性</span><b class="${feedOk ? 'up-c' : 'down-c'}">${currentFeed.integrity}</b></div><div><span>備援狀態</span><b>${currentFeed.failover}</b></div></div>
        ${feedOk ? '' : `<div class="connection-recovery-state">${IC('warn', 12)}<span>${currentFeed.status === 'stale' ? '圖表保留最後快照，策略暫停產生新委託。' : currentFeed.status === 'loading' ? '正在取得行情快照並校驗數據完整性。' : '斷線期間不使用舊數據產生新策略委託。'}</span><button onclick="App.retryData()">${currentFeed.status === 'stale' ? '重新同步' : '重新連接'}</button></div>`}
        <div class="data-provenance">${IC('info', 12)} ${currentFeed.dataVersion} · ${cur} · ${tzLocal ? '本地時區' : s.mkt === 'us' ? '美東 ET' : '香港 HKT'} · ${adjustmentLabel(s)} · 各市場行情狀態獨立顯示</div>
      </section>
      <section class="connection-section"><header><div><b>券商與賬戶回報</b><small>授權、訂單推送、持倉和資金對賬集中監控</small></div><span>${bound.length} 個已綁定</span></header><div class="connection-broker-list">${brokerRows}</div></section>`,
      [{ t: '關閉' }, { t: '管理實盤賬戶', onclick: 'App.accountManager()' }]);
    refreshConnectionSurface();
  }

  function reconcileFromConnection(id) {
    const acc = brokerById(id); if (!acc || !acc.bound) return;
    const current = reconciliationState[id] || {};
    reconciliationState[id] = { ...current, status: 'syncing', last: '正在拉取券商快照' };
    openDataConnectionCenter(); refreshConnectionSurface();
    setTimeout(() => {
      reconciliationState[id] = {
        status: 'matched', last: '剛剛', positions: (positionBook[id] || []).length,
        orders: orderRecords.filter(o => o.account === id).length,
        executions: orderRecords.filter(o => o.account === id && o.filled > 0).length, cashDiff: 0,
      };
      logAudit('賬戶對賬', `${acc.name} 對賬一致`, '持倉、訂單、成交回報與資金餘額均已核對', id);
      const connectionStillOpen = $('#modalMask').classList.contains('on') && (($('#modal .modal-head h3') || {}).textContent || '').includes('數據與券商連接中心');
      if (connectionStillOpen) openDataConnectionCenter();
      refreshConnectionSurface();
      if (tradeOpen) renderTrade();
      toast(`${acc.name} 對賬完成 · 4 類賬戶狀態一致`);
    }, 850);
  }

  function openWorkflow(kind = 'strategy') {
    const url = `workflow.html?from=superchart&type=${encodeURIComponent(kind)}&symbol=${encodeURIComponent(cur)}`;
    const w = window.open(url, '_blank');
    if (!w) location.href = url;
  }

  function updateComparisonButton() {
    const button = $('[data-open="compare"]'); if (!button) return;
    button.classList.toggle('active', Boolean(benchmarkComparison));
    button.setAttribute('aria-pressed', String(Boolean(benchmarkComparison)));
    button.title = benchmarkComparison ? `${cur} / ${benchmarkComparison.name} · 點擊修改對比` : '選擇基準指數進行相對比較';
    button.innerHTML = `<span class="ic">${IC('compare', 16)}</span>${benchmarkComparison ? `對比 ${benchmarkComparison.code}` : '對比'}`;
  }

  function setComparisonDraftMode(mode, button) {
    comparisonDraftMode = mode === 'ratio' ? 'ratio' : 'percent';
    $$('#modal .compare-mode-pill').forEach(item => item.classList.toggle('on', item.dataset.mode === comparisonDraftMode));
    if (button) button.classList.add('on');
    const note = $('#compareModeNote');
    if (note) note.innerHTML = comparisonDraftMode === 'ratio'
      ? `<b>相對強弱比值</b><span>逐根計算「${cur} 價格 ÷ 基準指數點位」，適合觀察相對強弱趨勢與拐點。</span>`
      : `<b>相對百分比</b><span>把可視區起點設為 0%，展示 ${cur} 相對基準超額走強或走弱的百分比。</span>`;
  }

  function applyBenchmarkComparison() {
    const code = ($('#cmpSel') || {}).value || (cur$().mkt === 'hk' ? 'HSI' : 'SPX');
    const benchmark = D.benchmarkMap[code]; if (!benchmark) return;
    benchmarkComparison = { code: benchmark.code, name: benchmark.name, market: benchmark.market, mode: comparisonDraftMode, color: benchmark.color, width: 2, visible: true, showPercent: true, showPrice: false };
    PandaChart.setBenchmarkComparison({ ...benchmarkComparison, showValue: true });
    updateComparisonButton(); renderHead(); renderLegend(); closeModal();
    toast(`已加入 ${cur} / ${benchmark.name} · ${comparisonDraftMode === 'ratio' ? '相對強弱比值' : '相對百分比'}`);
  }

  function clearBenchmarkComparison() {
    if (!benchmarkComparison) return;
    const name = benchmarkComparison.name;
    benchmarkComparison = null;
    PandaChart.setBenchmarkComparison(null);
    updateComparisonButton(); renderHead(); renderLegend();
    if ($('#modalMask').classList.contains('on') && (($('#modal .modal-head h3') || {}).textContent || '').includes('對比')) closeModal();
    toast(`已移除 ${name} 基準對比`);
  }

  /* ---- 各功能模態內容 ---- */
  const modals = {
    search() {
      const contextAgent = curTab === 'factor' ? activeReviewAgent().agent : null;
      const contextItems = contextAgent ? strategyAffectedSymbols(contextAgent) : [];
      const contextRows = contextAgent && contextItems.length > 1 ? `<section class="strategy-symbol-search">
        <div class="strategy-symbol-search-head"><span>${IC('ai', 13)} 當前策略涉及</span><small>${contextAgent.name} · ${contextItems.length} 個標的</small></div>
        <div class="strategy-symbol-search-list">${contextItems.map((item, i) => {
          const s = D.symbolMap[item.sym];
          return `<div class="wl-row strategy-context-row ${item.sym === cur ? 'on' : ''}" data-market="${s.mkt}" data-search="${s.code} ${s.name} ${item.label}" onclick="App.reviewSymbol('${contextAgent.uid}','${item.sym}');App.closeModal()"><div class="wl-cell">${favoriteButton(s.code, true)}${TQXLogo.html(s.code, 28, i * 24)}<div><div class="wl-sym">${s.code}<span class="mkt ${s.mkt}">${s.mkt.toUpperCase()}</span></div><div class="wl-name">${s.name} · ${item.label}</div></div></div><span class="strategy-symbol-search-state ${item.state}">${item.label}</span></div>`;
        }).join('')}</div>
      </section>` : '';
      let rows = D.symbols.map((s, i) => `<div class="wl-row" data-market="${s.mkt}" data-search="${s.code} ${s.name} ${s.sector}" onclick="App.select('${s.code}');App.closeModal()"><div class="wl-cell">${favoriteButton(s.code)}${TQXLogo.html(s.code, 28, i * 24)}<div><div class="wl-sym">${s.code}<span class="mkt ${s.mkt}">${s.mkt.toUpperCase()}</span></div><div class="wl-name">${s.name} · ${s.sector}</div></div></div><div class="wl-last">${s.last.toFixed(2)}</div><div class="wl-chg ${cls(s.chg)}">${fmtChg(s.chg)}</div></div>`).join('');
      modal(IC('search', 17) + ' 商品搜索 · 港美股全市場', `
        <div class="wl-search" style="margin-bottom:14px"><span class="ic">${IC('search', 15)}</span><input autofocus placeholder="代碼 / 名稱 / 拼音：AAPL 蘋果 · 00700 騰訊" id="mSearch"></div>
        <div class="pill-grp search-market-filter" style="margin-bottom:12px"><button type="button" class="pill on" data-market="all">全部</button><button type="button" class="pill" data-market="us">美股</button><button type="button" class="pill" data-market="hk">港股</button></div>
        ${contextRows}
        <div class="flow-hint" style="margin-bottom:8px">${IC('star', 12)} 點亮星標加入自選；點擊股票行切換主圖</div>
        <div id="mResults">${rows}</div>`);
      const inp = $('#mSearch'); inp.focus();
      let market = 'all';
      const filterRows = () => {
        const q = inp.value.trim().toLowerCase();
        $$('#modal .strategy-context-row, #mResults .wl-row').forEach(row => {
          const marketMatch = market === 'all' || row.dataset.market === market;
          const textMatch = !q || row.dataset.search.toLowerCase().includes(q);
          row.style.display = marketMatch && textMatch ? '' : 'none';
        });
      };
      inp.addEventListener('input', filterRows);
      $$('#modal .search-market-filter .pill').forEach(button => button.onclick = () => {
        $$('#modal .search-market-filter .pill').forEach(item => item.classList.remove('on'));
        button.classList.add('on'); market = button.dataset.market; filterRows();
      });
    },
    compare() {
      const defaultCode = benchmarkComparison ? benchmarkComparison.code : cur$().mkt === 'hk' ? 'HSI' : 'SPX';
      comparisonDraftMode = benchmarkComparison ? benchmarkComparison.mode : 'percent';
      modal(IC('compare', 17) + ' 對比 / 疊加品種', `
        <div class="compare-current-context"><span>當前標的</span><b>${cur} · ${cur$().name}</b><small>只與基準指數比較，不支持疊加第二隻股票</small></div>
        <div class="field"><label>基準指數</label><select id="cmpSel">
          ${D.benchmarks.map(item => `<option value="${item.code}" ${item.code === defaultCode ? 'selected' : ''}>${item.name} (${item.code}) · ${item.market}</option>`).join('')}
        </select></div>
        <div class="field"><label>對比方式</label><div class="pill-grp">
          <button type="button" class="pill compare-mode-pill ${comparisonDraftMode === 'percent' ? 'on' : ''}" data-mode="percent" onclick="App.compareMode('percent',this)">相對百分比</button>
          <button type="button" class="pill compare-mode-pill ${comparisonDraftMode === 'ratio' ? 'on' : ''}" data-mode="ratio" onclick="App.compareMode('ratio',this)">相對強弱比值</button>
        </div></div>
        <div class="compare-method-note" id="compareModeNote">${comparisonDraftMode === 'ratio'
          ? `<b>相對強弱比值</b><span>逐根計算「${cur} 價格 ÷ 基準指數點位」，適合觀察相對強弱趨勢與拐點。</span>`
          : `<b>相對百分比</b><span>把可視區起點設為 0%，展示 ${cur} 相對基準超額走強或走弱的百分比。</span>`}</div>
        <div class="data-provenance">${IC('info', 12)} 對比曲線使用獨立相對尺度，不改變主圖價格軸；切換標的或週期後會沿用當前基準重新計算。</div>`,
        [{ t: '取消' }, ...(benchmarkComparison ? [{ t: '移除對比', cls: 'danger', onclick: 'App.clearComparison()' }] : []), { t: benchmarkComparison ? '更新對比' : '疊加到圖表', cls: 'primary', onclick: 'App.applyComparison()' }]);
    },
    indicators() {
      indicatorCenterState = {
        view: 'library',
        category: 'AI 智能指標',
        market: cur$().mkt,
        query: '',
        appliedOnly: false,
        detailId: null,
        loadingId: null,
        pendingApply: null,
      };
      modal(IC('indicators', 17) + ' 指標中心', `
        <div class="indicator-center-shell">
          <div class="indicator-center-tabs">
            <button data-indicator-view="library" onclick="App.indicatorView('library')">指標庫</button>
            <button data-indicator-view="mine" onclick="App.indicatorView('mine')">我的指標</button>
          </div>
          <div class="indicator-context" id="indicatorContext"></div>
          <div class="indicator-toolbar">
            <label class="indicator-search"><span>${IC('search', 15)}</span><input id="indicatorSearch" placeholder="搜索指標……" oninput="App.indicatorSearch(this.value)"><button type="button" onclick="App.indicatorSearch('')" title="清空搜索">×</button></label>
            <div class="indicator-market-filter" id="indicatorMarketFilter"></div>
          </div>
          <div class="indicator-content">
            <aside class="indicator-sidebar" id="indicatorSidebar"></aside>
            <section class="indicator-results" id="indicatorResults"></section>
          </div>
          <aside class="indicator-detail-drawer" id="indicatorDetailDrawer" hidden></aside>
          <div class="indicator-confirm-layer" id="indicatorConfirmLayer" hidden></div>
        </div>`);
      renderIndicatorCenter();
    },
    factors() {
      if (factorPanelOpen) {
        closeFactorPanel();
        return;
      }
      factorValidationState = {
        ...factorValidationState,
        market: cur$().mkt,
        query: '',
        validating: false,
        selectedEvent: 0,
      };
      factorAddState = { open: false, source: 'platform', query: '', market: 'all' };
      const compatible = D.factorCenter.find(item => item.markets.includes(cur$().mkt));
      if (compatible) factorValidationState.selectedId = compatible.id;
      const panel = $('#factorPanel');
      panel.innerHTML = `
        <header class="factor-panel-head">
          <div><span>${IC('factor', 16)}</span><span><b>我的因子</b><small>当前标的验证分析</small></span></div>
          <div><span class="factor-follow-chip">${IC('link', 11)} 跟随图表</span><button onclick="App.closeFactorPanel()" aria-label="关闭因子面板">×</button></div>
        </header>
        <div class="factor-panel-body"><div class="factor-validation-shell">
          <header class="factor-validation-context">
            <div id="factorValidationContext"></div>
            <div class="factor-validation-actions">
              <button class="primary" onclick="App.openFactorAdd()">${IC('plus', 12)} 添加因子</button>
            </div>
          </header>
          <div class="factor-validation-toolbar">
            <label><span>${IC('search', 14)}</span><input id="factorValidationSearch" placeholder="搜索我的因子……" oninput="App.factorValidationSearch(this.value)"><button onclick="App.factorValidationSearch('')" title="清空">×</button></label>
            <div id="factorValidationMarket"></div>
          </div>
          <div class="factor-validation-layout">
            <aside id="factorValidationList"></aside>
            <section id="factorValidationResult"></section>
          </div>
          <aside class="factor-add-drawer" id="factorAddDrawer" hidden></aside>
        </div></div>`;
      factorPanelOpen = true;
      $('#factorPanelBackdrop').classList.add('on');
      $('#factorPanelBackdrop').setAttribute('aria-hidden', 'false');
      $('#factorEntry').classList.add('on');
      $('#factorEntry').setAttribute('aria-expanded', 'true');
      renderFactorValidationContext();
      renderFactorValidation();
    },
    alert() {
      openAlertBuilder();
    },
    layout() {
      modal(IC('layout', 17) + ' 多圖表佈局與工作區', `
        <p class="muted" style="margin-bottom:14px">同時盯多個港美標的或同標的多週期；佈局/自選/指標隨賬號雲端同步。</p>
        <div class="layout-grid">
          <div class="layout-opt on" onclick="App.pickLayout(this,1)" style="grid-template:1fr/1fr"><div></div></div>
          <div class="layout-opt" onclick="App.pickLayout(this,2)" style="grid-template:1fr/1fr 1fr"><div></div><div></div></div>
          <div class="layout-opt" onclick="App.pickLayout(this,2)" style="grid-template:1fr 1fr/1fr"><div></div><div></div></div>
          <div class="layout-opt" onclick="App.pickLayout(this,4)" style="grid-template:1fr 1fr/1fr 1fr"><div></div><div></div><div></div><div></div></div>
        </div>
        <div class="divider"></div>
        <div class="field"><label>聯動設置</label><div class="pill-grp"><span class="pill on">品種聯動</span><span class="pill on">週期聯動</span><span class="pill">畫線同步</span><span class="pill on">十字光標聯動</span></div></div>
        <div class="row-sb"><span class="muted" style="font-size:11.5px">工作區雲端同步：跨設備一致</span><span class="switch on"></span></div>`,
        [{ t: '取消' }, { t: '應用佈局', cls: 'primary', onclick: "App.demo('多圖佈局入口已接通，當前保持單圖');App.closeModal()" }]);
    },
    settings() {
      modal(IC('settings', 17) + ' 偏好設置 · 港美股適配', `
        <div class="settings-section-title">圖表數據</div>
        <div class="field"><label>圖表時區</label><div class="pill-grp">
          <button class="pill ${!tzLocal ? 'on' : ''}" onclick="App.setTimezone('exchange')">交易所時區 · ${cur$().mkt === 'us' ? '美東 ET' : '香港 HKT'}</button>
          <button class="pill ${tzLocal ? 'on' : ''}" onclick="App.setTimezone('local')">本地時區</button>
        </div></div>
        ${cur$().mkt === 'hk' ? `<div class="field"><label>歷史價格處理</label><div class="pill-grp">
          <button class="pill ${adjustMode === 'forward' ? 'on' : ''}" onclick="App.setAdjustment('forward')">前復權</button>
          <button class="pill ${adjustMode === 'backward' ? 'on' : ''}" onclick="App.setAdjustment('backward')">後復權</button>
          <button class="pill ${adjustMode === 'none' ? 'on' : ''}" onclick="App.setAdjustment('none')">不復權</button>
        </div><div class="hint" style="margin-top:7px">復權方式影響長週期走勢、策略回測和收益計算口徑。</div></div>` : ''}
        <div class="divider"></div>
        <div class="settings-section-title">顯示偏好</div>
        <div class="field"><label>語言</label><div class="pill-grp"><span class="pill on">繁體（港）</span><span class="pill">English（美）</span></div></div>
        <div class="field"><label>貨幣顯示</label><div class="pill-grp"><span class="pill on">原幣種</span><span class="pill">USD</span><span class="pill">HKD</span><span class="pill">CNY 換算</span></div></div>
        <div class="row-sb" style="padding:8px 0"><span style="display:inline-flex;align-items:center;gap:7px">${IC('ext', 14)} 夜盤深色護眼模式</span><span class="switch on"></span></div>
        <div class="row-sb" style="padding:8px 0"><span>移除漲跌停線（去 A 股化）</span><span class="switch on"></span></div>
        <div class="row-sb" style="padding:8px 0"><span>T+0 當日多次買賣標註</span><span class="switch on"></span></div>`,
        [{ t: '完成', cls: 'primary', onclick: 'App.closeModal()' }]);
    },
    dataStatus() {
      openDataConnectionCenter();
    },
    help() {
      const secs = [
        { ic: 'rocket', t: '5 分鐘快速上手', d: '找標的 → 調畫法 → 加指標 → 畫分析 → 設預警', a: 'sec1' },
        { ic: 'trenddir', t: '界面總覽（四區結構）', d: '頂/左/中/右/底 五區職責一覽', a: 'sec2' },
        { ic: 'book', t: '功能詳解', d: '12 個模塊逐項説明（含 AI/訂單流/期權/窩輪）', a: 'sec3' },
        { ic: 'globe', t: '港美股專屬適配', d: '盤前盤後/時區/ADR/期權窩輪/三語 速查', a: 'sec4' },
        { ic: 'gem', t: '核心價值', d: '不再跳轉 · AI 看得懂 · 更懂港美股 · 10 分鐘驗證', a: 'sec5' },
        { ic: 'map', t: '未來規劃與迭代', d: '四期路線圖：能用 → 專業 → 壁壘 → 閉環生態', a: 'sec6' },
        { ic: 'faq', t: '常見問題 FAQ', d: '數據真實性 / AI 是否薦股 / 預警 / 配置同步', a: 'sec7' },
      ];
      modal(IC('help', 17) + ' 幫助中心 · TQX 超級圖表', `
        <div class="card" style="border-color:rgba(0,208,156,.3);background:linear-gradient(135deg,rgba(0,208,156,.07),rgba(123,108,246,.06))">
          <h4 style="font-size:14px"><span class="ic" style="color:var(--panda)">${IC('hand', 16)}</span> 歡迎使用 TQX 超級圖表</h4>
          <p class="muted" style="font-size:12.5px;line-height:1.6;margin-top:4px">在一個界面完成「看盤 — 分析 — 預警 — 驗證 — 交易」。右側策略復盤用於查看策略表現、迭代方案與模擬盤驗證結果。</p>
        </div>
        <div class="panel-title" style="margin-top:6px">手冊目錄 · 點擊查看</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:9px">
          ${secs.map(s => `<div class="card" style="margin:0;cursor:pointer;padding:11px" onclick="App.openHelp('${s.a}')">
            <h4 style="font-size:13px;margin:0;display:flex;align-items:center;gap:7px"><span class="ic" style="color:var(--panda)">${IC(s.ic, 15)}</span> ${s.t}</h4>
            <p class="muted" style="font-size:11px;line-height:1.45;margin-top:5px">${s.d}</p>
          </div>`).join('')}
        </div>
        <div class="card" style="margin-top:12px">
          <h4 style="font-size:13px;display:flex;align-items:center;gap:7px"><span class="ic">${IC('keyboard', 15)}</span> 快捷提示</h4>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;margin-top:7px;font-size:12px" class="muted">
            <span>· 頂部代碼框：搜索港美股 / ADR 切換</span><span>· 左側工具欄：畫線與標註</span>
            <span>· ${IC('ext', 13)} 盤前盤後：美股延時段開關</span><span>· ${IC('alert', 13)} 警報：含 AI 信號 / 訂單流大單</span>
            <span>· 右側主模塊：自選 / 盤口 / 策略</span><span>· 頂部分析：指標應用 / 因子驗證分析</span>
          </div>
        </div>`,
        [{ t: IC('download', 14) + ' 下載 PDF 手冊', onclick: "App.downloadPDF()" }, { t: IC('book', 14) + ' 打開完整手冊', cls: 'primary', onclick: "App.openHelp()" }]);
    },
    screener() {
      const data = D.screener();
      modal(IC('screener', 17) + ' 選股篩選器 · 港美股化', `
        <div class="scr-filters">
          <span class="scr-chip">市場: 港美股 <span class="x">✕</span></span>
          <span class="scr-chip">市值 > 100億 <span class="x">✕</span></span>
          <span class="scr-chip">PE < 50 <span class="x">✕</span></span>
          <span class="scr-chip">52周高 -15%內 <span class="x">✕</span></span>
          <span class="scr-chip factor">${IC('ai', 13)} TQX 動量因子 > 70 <span class="x">✕</span></span>
          <span class="scr-chip add">＋ 添加條件</span>
        </div>
        <table class="data-table">
          <thead><tr><th>代碼</th><th>名稱</th><th>市場</th><th>現價</th><th>漲跌</th><th>PE</th><th>市值</th><th>因子分</th><th></th></tr></thead>
          <tbody>${data.map((r, i) => `<tr>
            <td class="sym-cell" onclick="App.select('${r.code}');App.closeModal()"><span class="sym-cell-in">${TQXLogo.html(r.code, 22, i * 22)}${r.code}</span></td>
            <td style="font-family:var(--font)">${r.name}</td>
            <td><span class="mkt ${r.mkt}" style="font-size:9px">${r.mkt.toUpperCase()}</span></td>
            <td>${r.last.toFixed(2)}</td>
            <td class="${cls(r.chg)}">${fmtChg(r.chg)}</td>
            <td>${r.pe}</td><td>${r.cap}</td>
            <td style="color:var(--panda);font-weight:700">${r.factor}</td>
            <td><span class="news-tag" style="cursor:pointer" onclick="App.select('${r.code}');App.closeModal()">看圖→</span></td>
          </tr>`).join('')}</tbody>
        </table>
        <p class="muted" style="font-size:11px;margin-top:12px">共 ${data.length} 只 · 加入 TQX 因子條件做差異化 · 結果一鍵加入自選或在超級圖表打開（選股—看圖閉環）</p>`,
        [{ t: '導出', onclick: "App.demo('篩選結果導出入口已接通，當前不生成文件')" }, { t: '全部加入自選', cls: 'primary', onclick: "App.demo('批量加入自選入口已接通，當前不持久化');App.closeModal()" }]);
    },
    optStrategy() {
      modal(IC('options', 17) + ' 期權策略構建', `
        <div class="field"><label>策略模板</label><div class="pill-grp"><span class="pill on">買入認購</span><span class="pill">備兌開倉</span><span class="pill">牛市價差</span><span class="pill">鐵鷹</span><span class="pill">跨式</span></div></div>
        <div class="greeks"><div class="greek"><div class="gv up-c">+$420</div><div class="gl">最大盈利</div></div><div class="greek"><div class="gv down-c">-$180</div><div class="gl">最大虧損</div></div><div class="greek"><div class="gv">228.5</div><div class="gl">盈虧平衡</div></div><div class="greek"><div class="gv">2.3:1</div><div class="gl">盈虧比</div></div></div>
        <div class="bt-curve" style="height:120px"></div>
        <p class="muted" style="font-size:11.5px">組合希臘字母：Δ +0.48 · Γ +0.03 · Θ -0.22 · 與正股訂單流聯動，資金流透視</p>`,
        [{ t: '關閉' }, { t: '模擬下單', cls: 'primary', onclick: "App.demo('期權策略模擬下單入口已接通，當前不生成持倉');App.closeModal()" }]);
    },
    agentLib() {
      modal(IC('ai', 17) + ' 策略庫 · 來自工作流', `
        <div class="workflow-card">
          <div class="wf-icon">${IC('ai', 18)}</div>
          <div class="wf-main"><b>策略創建在工作流，交易應用在超級圖表</b><p>選擇已保存策略後，可綁定模擬盤 / 實盤賬戶啟動，並在圖上跟蹤盈虧、止盈止損與復盤結果。</p></div>
          <button class="mini-btn primary" onclick="App.workflow('strategy')">創建策略</button>
        </div>
        ${D.agents.map(a => `<div class="card">
          <div class="row-sb"><h4 style="margin:0;display:flex;align-items:center;gap:7px"><span class="ic">${IC('ai', 14)}</span>${a.name} <span class="ag-tag sim">${a.tag}</span></h4>
            <span class="muted" style="font-size:11px">保存於 ${a.saved}</span></div>
          <p class="muted" style="font-size:11.5px;margin:6px 0;line-height:1.5">${a.desc}</p>
          <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;font-size:11px;margin-bottom:9px">
            <div><div class="muted">市場</div><b>${a.market}</b></div>
            <div><div class="muted">勝率</div><b class="up-c">${a.winRate}%</b></div>
            <div><div class="muted">夏普</div><b>${a.sharpe}</b></div>
            <div><div class="muted">最大回撤</div><b class="down-c">${a.maxdd}</b></div>
          </div>
          <div class="row-sb"><span class="muted" style="font-size:11px">風險等級：${a.risk} · 主標的 ${a.sym}</span>
            <button class="btn ai" style="padding:6px 12px" onclick="App.launchAgentById('${a.id}')"><span class="ic">${IC('ai', 13)}</span>調用到交易</button></div>
        </div>`).join('')}
        <button class="btn" style="width:100%;border-style:dashed;margin-top:4px" onclick="App.workflow('strategy')">＋ 去工作流新建策略</button>`);
    },
  };

  /* ---- 指標中心：瀏覽 / 應用 / 移除 ---- */
  function setIndicatorView(view) {
    if (!['library', 'mine'].includes(view)) return;
    indicatorCenterState.view = view;
    indicatorCenterState.category = indicatorCategories(view)[0];
    indicatorCenterState.detailId = null;
    renderIndicatorCenter();
  }

  function indicatorCategories(view = indicatorCenterState.view) {
    if (view === 'mine') return ['全部', '美股', '港股', '主圖指標', '副圖指標', '最近使用'];
    return ['AI 智能指標', '趨勢', '動量與震盪', '波動率', '成交量與資金', '支撐阻力', '美股專屬', '港股專屬'];
  }

  function indicatorViewItems(view = indicatorCenterState.view) {
    return view === 'mine' ? D.indicatorCenter.mine : D.indicatorCenter.library;
  }

  function indicatorMarketLabel(item) {
    return item.markets.length > 1 ? '通用' : item.markets[0] === 'us' ? '美股' : '港股';
  }

  function isIndicatorRecommended(item) {
    return !item.recommendedTF || item.recommendedTF.includes(curTF);
  }

  function isStudyApplied(id) {
    return appliedStudies.some(item => item.id === id);
  }

  function indicatorMatchesCategory(item) {
    const category = indicatorCenterState.category;
    if (indicatorCenterState.view === 'library') return item.category === category;
    if (category === '全部') return true;
    if (category === '美股') return item.markets.includes('us');
    if (category === '港股') return item.markets.includes('hk');
    return (item.filterTags || []).includes(category);
  }

  function filteredIndicatorItems() {
    const query = indicatorCenterState.query.trim().toLowerCase();
    return indicatorViewItems().filter(item => {
      const marketMatch = indicatorCenterState.market === 'all' || item.markets.includes(indicatorCenterState.market);
      const categoryMatch = query ? true : indicatorMatchesCategory(item);
      const appliedMatch = !indicatorCenterState.appliedOnly || isStudyApplied(item.id);
      const haystack = [item.name, item.desc, item.scene, item.source, indicatorMarketLabel(item), item.category, ...(item.filterTags || [])].filter(Boolean).join(' ').toLowerCase();
      return marketMatch && categoryMatch && appliedMatch && (!query || haystack.includes(query));
    });
  }

  function indicatorActionButton(item, inDrawer = false) {
    const applied = isStudyApplied(item.id);
    const compatible = isIndicatorMarketCompatible(item);
    const loading = indicatorCenterState.loadingId === item.id;
    const failed = indicatorFailedIds.has(item.id);
    if (!compatible) return `<button class="indicator-apply unavailable" disabled>${inDrawer ? '當前市場不可用' : '市場不可用'}</button>`;
    if (item.dataUnavailable) return `<button class="indicator-apply unavailable" disabled>數據不可用</button>`;
    if (loading) return `<button class="indicator-apply loading" disabled><i></i>應用中…</button>`;
    if (applied) return `<button class="indicator-apply applied" onclick="event.stopPropagation();App.removeStudy('${item.id}')"><span>✓ 已應用</span><span>移除</span></button>`;
    if (failed) return `<button class="indicator-apply failed" onclick="event.stopPropagation();App.indicatorApply('${item.id}','${item.display}')">應用失敗 · 重試</button>`;
    return `<button class="indicator-apply" onclick="event.stopPropagation();App.indicatorApply('${item.id}','${item.display}')">＋ 應用</button>`;
  }

  function renderIndicatorCenter() {
    if (!$('#indicatorResults')) return;
    const profile = symbolMarketProfile(cur);
    const compatibleApplied = appliedStudies.filter(item => isIndicatorMarketCompatible(item));
    $$('[data-indicator-view]').forEach(button => button.classList.toggle('on', button.dataset.indicatorView === indicatorCenterState.view));
    $('#indicatorContext').innerHTML = `
      <div><span>當前圖表</span><b>${cur$().mkt === 'hk' ? `${cur$().name} ${cur}.HK` : cur} · ${profile.exchange} · ${curTF}</b></div>
      <button class="${indicatorCenterState.appliedOnly ? 'on' : ''}" onclick="App.indicatorAppliedOnly()">${IC('circle-check', 13)} 已應用 ${compatibleApplied.length} 項</button>`;
    $('#indicatorMarketFilter').innerHTML = ['all', 'us', 'hk'].map(market => `<button class="${indicatorCenterState.market === market ? 'on' : ''}" onclick="App.indicatorMarket('${market}')">${market === 'all' ? '全部' : market === 'us' ? '美股' : '港股'}</button>`).join('');
    const search = $('#indicatorSearch');
    if (search && search.value !== indicatorCenterState.query) search.value = indicatorCenterState.query;
    const clear = search && search.parentElement.querySelector('button');
    if (clear) clear.hidden = !indicatorCenterState.query;
    $('#indicatorSidebar').innerHTML = indicatorCategories().map(category => `<button class="${!indicatorCenterState.query && indicatorCenterState.category === category ? 'on' : ''}" onclick="App.indCat('${category}')">${category}</button>`).join('');

    const items = filteredIndicatorItems();
    const intro = indicatorCenterState.view === 'mine'
      ? '這裡展示你已在其他板塊創建並保存的指標，可直接應用到當前圖表。'
      : '選擇平台預置指標並立即查看圖表效果；參數可在應用後於圖表中管理。';
    const createEntry = indicatorCenterState.view === 'mine'
      ? `<button class="indicator-create-entry" onclick="App.workflow('indicator')">${IC('arrow-up-right', 12)} 前往指標開發</button>`
      : '';
    const rows = items.map(item => {
      const compatible = isIndicatorMarketCompatible(item);
      const recommended = isIndicatorRecommended(item);
      return `<article class="indicator-item ${compatible ? '' : 'incompatible'}" onclick="App.indicatorDetail('${item.id}')">
        <div class="indicator-item-icon ${item.ai ? 'ai' : ''}">${IC(item.icon, 19)}</div>
        <div class="indicator-item-main">
          <div class="indicator-item-title"><b>${item.name}</b><span class="${item.ai ? 'ai' : ''}">${item.source}</span><span>${indicatorMarketLabel(item)}</span></div>
          <p>${item.desc}</p>
          <div class="indicator-item-meta"><span>${item.displayLabel}</span><i></i><span>推薦 ${item.recommend}</span>${!compatible ? `<em>${cur$().mkt === 'us' ? '僅支持港股' : '僅支持美股'}</em>` : !recommended ? `<em class="period-warn">${IC('warn', 11)} 當前周期非推薦</em>` : ''}</div>
        </div>
        ${indicatorActionButton(item)}
      </article>`;
    }).join('');
    $('#indicatorResults').innerHTML = `<div class="indicator-results-head"><p>${intro}</p><div>${createEntry}<span>${items.length} 項結果</span></div></div>${rows || indicatorEmptyState()}`;
    renderIndicatorDetail();
  }

  function indicatorEmptyState() {
    if (indicatorCenterState.query) return `<div class="indicator-empty">${IC('search', 28)}<b>未找到相關內容</b><p>請嘗試其他關鍵詞，或清空搜索條件。</p><button onclick="App.indicatorSearch('')">清空搜索</button></div>`;
    if (indicatorCenterState.appliedOnly) return `<div class="indicator-empty">${IC('circle-check', 28)}<b>當前分類暫無已應用內容</b><p>關閉「僅查看已應用」後可繼續瀏覽。</p><button onclick="App.indicatorAppliedOnly()">查看全部內容</button></div>`;
    return `<div class="indicator-empty">${IC('indicators', 28)}<b>暫無已創建指標</b><p>請前往「指標開發」板塊創建並保存。</p><button onclick="App.workflow('indicator')">前往指標開發</button></div>`;
  }

  function renderIndicatorDetail() {
    const drawer = $('#indicatorDetailDrawer');
    if (!drawer) return;
    const item = indicatorById[indicatorCenterState.detailId];
    if (!item) { drawer.hidden = true; return; }
    const compatible = isIndicatorMarketCompatible(item);
    drawer.hidden = false;
    drawer.innerHTML = `
      <div class="indicator-drawer-head"><div class="indicator-item-icon ${item.ai ? 'ai' : ''}">${IC(item.icon, 19)}</div><div><b>${item.name}</b><span>${item.source} · ${indicatorMarketLabel(item)}</span></div><button onclick="App.indicatorDetail()">×</button></div>
      <p class="indicator-drawer-desc">${item.desc}</p>
      ${!compatible ? `<div class="indicator-compat-warning">${IC('warn', 14)} <span><b>當前市場不可用</b>「${item.name}」僅支持${indicatorMarketLabel(item)}，當前圖表為${cur$().mkt === 'us' ? '美股' : '港股'}標的 ${cur}。</span></div>` : item.dataUnavailable ? `<div class="indicator-compat-warning">${IC('warn', 14)} <span><b>當前標的缺少所需數據</b>行情源暫未提供「${item.name}」所需的暗池逐筆數據，因此不能應用。</span></div>` : ''}
      <dl class="indicator-detail-grid">
        <div><dt>適用場景</dt><dd>${item.scene}</dd></div>
        <div><dt>推薦周期</dt><dd>${item.recommend}</dd></div>
        <div><dt>展示位置</dt><dd>${item.displayLabel}</dd></div>
        ${item.updated ? `<div><dt>最近更新</dt><dd>${item.updated}</dd></div>` : ''}
      </dl>
      <div class="indicator-preview ${item.display}"><span></span><span></span><span></span><svg viewBox="0 0 280 86" preserveAspectRatio="none"><path d="M0 61 C28 55 36 69 63 48 S105 28 129 44 S172 70 198 38 S243 18 280 31"></path>${item.display === 'sub' ? '<path class="secondary" d="M0 48 C36 20 68 74 104 45 S168 22 201 53 S248 69 280 42"></path>' : ''}</svg><b>簡單圖表預覽</b></div>
      <div class="indicator-params"><span>默認參數摘要</span><b>${item.params}</b><small>只讀 · 應用後可回到超級圖表管理顯示與樣式</small></div>
      <div class="indicator-drawer-action">${indicatorActionButton(item, true)}</div>`;
  }

  function setIndicatorCategory(category) {
    if (!indicatorCategories().includes(category)) return;
    indicatorCenterState.category = category;
    indicatorCenterState.detailId = null;
    renderIndicatorCenter();
  }

  function setIndicatorMarket(market) {
    if (!['all', 'us', 'hk'].includes(market)) return;
    indicatorCenterState.market = market;
    renderIndicatorCenter();
  }

  function searchIndicatorCenter(query) {
    indicatorCenterState.query = String(query || '');
    renderIndicatorCenter();
    const input = $('#indicatorSearch');
    if (input && query) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  }

  function toggleIndicatorAppliedOnly() {
    indicatorCenterState.appliedOnly = !indicatorCenterState.appliedOnly;
    renderIndicatorCenter();
  }

  function openIndicatorDetail(id) {
    indicatorCenterState.detailId = id || null;
    renderIndicatorDetail();
  }

  function requestIndicatorApply(id, mode) {
    const item = indicatorById[id];
    if (!item || !isIndicatorMarketCompatible(item) || item.dataUnavailable) return;
    if (isStudyApplied(id)) { removeAppliedStudy(id); return; }
    if (indicatorFailedIds.has(id)) indicatorFailedIds.delete(id);
    const appliedMode = mode || item.display;
    if (!isIndicatorRecommended(item)) {
      indicatorCenterState.pendingApply = { id, mode: appliedMode };
      const layer = $('#indicatorConfirmLayer');
      if (!layer) return;
      layer.hidden = false;
      layer.innerHTML = `<div class="indicator-period-confirm"><span>${IC('warn', 22)}</span><h4>當前周期非推薦</h4><p>「${item.name}」推薦使用 <b>${item.recommend}</b>，當前周期為 <b>${curTF}</b>，應用後可能產生較多噪聲。</p><div><button onclick="App.indicatorCancelApply()">取消</button><button class="primary" onclick="App.indicatorConfirmApply()">仍然應用</button></div></div>`;
      return;
    }
    performIndicatorApply(id, appliedMode);
  }

  function cancelIndicatorApply() {
    indicatorCenterState.pendingApply = null;
    const layer = $('#indicatorConfirmLayer');
    if (layer) layer.hidden = true;
  }

  function confirmIndicatorApply() {
    const pending = indicatorCenterState.pendingApply;
    cancelIndicatorApply();
    if (pending) performIndicatorApply(pending.id, pending.mode);
  }

  function performIndicatorApply(id, mode) {
    const item = indicatorById[id];
    if (!item) return;
    indicatorCenterState.loadingId = id;
    renderIndicatorCenter();
    setTimeout(() => {
      if (!isStudyApplied(id)) appliedStudies.push({ ...item, visible: true, appliedMode: mode || item.display });
      if (id === 'ma' && !maLayerItems.length) {
        maLayerItems = [
          { id: 'ma5', name: 'MA5', period: 5, color: '#ffb547', width: 1.3, visible: true, showPrice: true, showName: true },
          { id: 'ma20', name: 'MA20', period: 20, color: '#4d9fff', width: 1.3, visible: true, showPrice: true, showName: true },
          { id: 'ma60', name: 'MA60', period: 60, color: '#b3a9ff', width: 1.3, visible: true, showPrice: true, showName: true },
        ];
      }
      indicatorCenterState.loadingId = null;
      syncLayerVisuals();
      renderLegend();
      renderIndicatorCenter();
      toast(`${item.name} 已應用到 ${cur} ${curTF} 圖`);
    }, 420);
  }

  function removeAppliedStudy(id) {
    const item = appliedStudies.find(study => study.id === id) || indicatorById[id];
    if (!item) return;
    appliedStudies = appliedStudies.filter(study => study.id !== id);
    if (id === 'ma') maLayerItems = [];
    syncLayerVisuals();
    renderLegend();
    renderIndicatorCenter();
    toast(`${item.name} 已從當前圖表移除`);
  }

  function toggleAppliedStudy(id) {
    const item = appliedStudies.find(study => study.id === id);
    if (!item) return;
    item.visible = !item.visible;
    syncLayerVisuals();
    renderLegend();
    toast(`${item.name} 已${item.visible ? '顯示' : '隱藏'}`);
  }

  function showStudySettings(id) {
    if (appliedStudies.some(study => study.id === id)) openLayerSettings('study', id);
  }

  function layerDisplayOptions(selected, layerType) {
    const options = layerType === 'factor'
      ? [['signal', '信號點'], ['background', '背景'], ['sub', '副圖']]
      : [['signal', '信號點'], ['background', '背景'], ['main', '線條']];
    return options.map(([value, label]) => `<option value="${value}" ${selected === value ? 'selected' : ''}>${label}</option>`).join('');
  }

  function renderLayerSettings() {
    const drawer = $('#layerSettingsDrawer');
    if (!drawer || !layerSettingsTarget) return;
    const { kind, id } = layerSettingsTarget;
    let title = '指標設置';
    let subtitle = '修改後立即刷新圖表';
    let body = '';
    if (kind === 'ma-child') {
      const item = maLayerItems.find(layer => layer.id === id);
      if (!item) { closeLayerSettings(); return; }
      title = item.name;
      body = `
        <label class="layer-setting-field"><span>周期</span><input id="layerSettingPeriod" type="number" min="1" max="500" value="${item.period}"></label>
        <label class="layer-setting-field"><span>顏色</span><div><input id="layerSettingColor" type="color" value="${item.color}"><b>${item.color.toUpperCase()}</b></div></label>
        <label class="layer-setting-field"><span>線寬</span><input id="layerSettingWidth" type="range" min="1" max="4" step=".5" value="${item.width}"><em>${item.width}</em></label>
        <label class="layer-setting-check"><input id="layerSettingShowPrice" type="checkbox" ${item.showPrice !== false ? 'checked' : ''}><span>顯示價格標籤</span></label>
        <label class="layer-setting-check"><input id="layerSettingShowName" type="checkbox" ${item.showName !== false ? 'checked' : ''}><span>顯示名稱</span></label>`;
    } else if (kind === 'ma-group') {
      title = `MA（${maLayerItems.length}）`;
      body = `
        <div class="layer-setting-summary">${maLayerItems.map(item => `<span><i style="background:${item.color}"></i>${item.name}<b>${item.visible === false ? '已隱藏' : maLayerValue(item)}</b></span>`).join('')}</div>
        <label class="layer-setting-field"><span>統一線寬</span><input id="layerSettingWidth" type="range" min="1" max="4" step=".5" value="${maLayerItems[0]?.width || 1.5}"><em>${maLayerItems[0]?.width || 1.5}</em></label>
        <label class="layer-setting-check"><input id="layerSettingShowPrice" type="checkbox" ${maLayerItems.every(item => item.showPrice !== false) ? 'checked' : ''}><span>顯示價格標籤</span></label>
        <label class="layer-setting-check"><input id="layerSettingShowName" type="checkbox" ${maLayerItems.every(item => item.showName !== false) ? 'checked' : ''}><span>顯示名稱</span></label>`;
    } else if (kind === 'compare') {
      if (!benchmarkComparison) { closeLayerSettings(); return; }
      title = `相對走勢 · ${benchmarkComparison.code}`;
      body = `
        <label class="layer-setting-field"><span>顏色</span><div><input id="layerSettingColor" type="color" value="${benchmarkComparison.color}"><b>${benchmarkComparison.color.toUpperCase()}</b></div></label>
        <label class="layer-setting-field"><span>線寬</span><input id="layerSettingWidth" type="range" min="1" max="4" step=".5" value="${benchmarkComparison.width || 2}"><em>${benchmarkComparison.width || 2}</em></label>
        <label class="layer-setting-field"><span>對比方式</span><select id="layerSettingMode"><option value="percent" ${benchmarkComparison.mode === 'percent' ? 'selected' : ''}>相對百分比</option><option value="ratio" ${benchmarkComparison.mode === 'ratio' ? 'selected' : ''}>相對強弱比值</option></select></label>
        <label class="layer-setting-check"><input id="layerSettingShowPrice" type="checkbox" ${benchmarkComparison.showPercent !== false ? 'checked' : ''}><span>顯示百分比 / 比值標籤</span></label>
        <label class="layer-setting-check"><input id="layerSettingShowName" type="checkbox" ${benchmarkComparison.showPrice ? 'checked' : ''}><span>顯示基準價格</span></label>`;
    } else {
      const study = appliedStudies.find(item => item.id === id);
      if (!study) { closeLayerSettings(); return; }
      const layerType = study.layerType || (study.ai ? 'ai' : study.source === '因子' ? 'factor' : 'overlay');
      title = study.name;
      subtitle = `${layerType === 'ai' ? 'AI 指標' : layerType === 'factor' ? '因子指標' : 'Overlay 指標'} · 修改後立即刷新圖表`;
      body = `
        <label class="layer-setting-field"><span>顏色</span><div><input id="layerSettingColor" type="color" value="${study.color || studyColor(study.id)}"><b>${(study.color || studyColor(study.id)).toUpperCase()}</b></div></label>
        <label class="layer-setting-field"><span>線寬</span><input id="layerSettingWidth" type="range" min="1" max="4" step=".5" value="${study.width || 2}"><em>${study.width || 2}</em></label>
        <label class="layer-setting-field"><span>顯示方式</span><select id="layerSettingMode">${layerDisplayOptions(study.appliedMode || study.display, layerType)}</select></label>
        ${layerType === 'ai' ? `<label class="layer-setting-field"><span>靈敏度</span><select id="layerSettingSensitivity"><option value="low" ${study.sensitivity === 'low' ? 'selected' : ''}>低</option><option value="medium" ${!study.sensitivity || study.sensitivity === 'medium' ? 'selected' : ''}>中</option><option value="high" ${study.sensitivity === 'high' ? 'selected' : ''}>高</option></select></label>` : ''}
        <label class="layer-setting-check"><input id="layerSettingShowPrice" type="checkbox" ${study.showPrice !== false ? 'checked' : ''}><span>顯示數值</span></label>
        <label class="layer-setting-check"><input id="layerSettingShowName" type="checkbox" ${study.showName !== false ? 'checked' : ''}><span>顯示名稱</span></label>`;
    }
    drawer.innerHTML = `
      <header><div><b>${title}</b><span>${subtitle}</span></div><button onclick="App.closeLayerSettings()">×</button></header>
      <div class="layer-settings-body">${body}</div>
      <footer><button onclick="App.closeLayerSettings()">取消</button><button class="primary" onclick="App.saveLayerSettings()">保存並刷新</button></footer>`;
    const range = $('#layerSettingWidth');
    if (range) range.addEventListener('input', () => { const value = range.parentElement.querySelector('em'); if (value) value.textContent = range.value; });
    const color = $('#layerSettingColor');
    if (color) color.addEventListener('input', () => { const value = color.parentElement.querySelector('b'); if (value) value.textContent = color.value.toUpperCase(); });
  }

  function openLayerSettings(kind, id) {
    closeFactorPanel();
    layerSettingsTarget = { kind, id };
    renderLayerSettings();
    const backdrop = $('#layerSettingsBackdrop');
    backdrop.classList.add('on');
    backdrop.setAttribute('aria-hidden', 'false');
  }

  function closeLayerSettings() {
    layerSettingsTarget = null;
    const backdrop = $('#layerSettingsBackdrop');
    if (!backdrop) return;
    backdrop.classList.remove('on');
    backdrop.setAttribute('aria-hidden', 'true');
  }

  function handleLayerSettingsBackdrop(event) {
    if (event.target && event.target.id === 'layerSettingsBackdrop') closeLayerSettings();
  }

  function saveLayerSettings() {
    if (!layerSettingsTarget) return;
    const { kind, id } = layerSettingsTarget;
    const width = Number(($('#layerSettingWidth') || {}).value) || 2;
    const color = ($('#layerSettingColor') || {}).value;
    const showPrice = ($('#layerSettingShowPrice') || {}).checked;
    const showName = ($('#layerSettingShowName') || {}).checked;
    if (kind === 'ma-child') {
      const item = maLayerItems.find(layer => layer.id === id);
      if (item) {
        item.period = Math.max(1, Math.min(500, Number(($('#layerSettingPeriod') || {}).value) || item.period));
        item.name = `MA${item.period}`;
        if (color) item.color = color;
        item.width = width; item.showPrice = showPrice; item.showName = showName;
      }
    } else if (kind === 'ma-group') {
      maLayerItems.forEach(item => { item.width = width; item.showPrice = showPrice; item.showName = showName; });
    } else if (kind === 'compare' && benchmarkComparison) {
      if (color) benchmarkComparison.color = color;
      benchmarkComparison.width = width;
      benchmarkComparison.mode = ($('#layerSettingMode') || {}).value || benchmarkComparison.mode;
      benchmarkComparison.showPercent = showPrice;
      benchmarkComparison.showPrice = showName;
      comparisonDraftMode = benchmarkComparison.mode;
      renderHead();
    } else {
      const study = appliedStudies.find(item => item.id === id);
      if (study) {
        if (color) study.color = color;
        study.width = width;
        study.appliedMode = ($('#layerSettingMode') || {}).value || study.appliedMode;
        study.sensitivity = ($('#layerSettingSensitivity') || {}).value || study.sensitivity;
        study.showPrice = showPrice; study.showName = showName;
        if (study.layerType === 'ai' || study.ai) {
          study.value = study.appliedMode === 'background' ? '多頭' : study.appliedMode === 'signal' ? '強度 82' : '趨勢線';
        }
      }
    }
    syncLayerVisuals();
    renderLegend();
    closeLayerSettings();
    toast('指標設置已保存並刷新圖表');
  }

  /* ---- 我的因子：验证分析，不应用到图表 ---- */
  const factorMarketLabel = factor => factor.markets.length > 1 ? '港美股' : factor.markets[0] === 'us' ? '美股' : '港股';
  const selectedValidationFactor = () => D.factorCenter.find(item => item.id === factorValidationState.selectedId) || D.factorCenter[0];
  const isFactorMarketCompatible = factor => factor.markets.includes(cur$().mkt);

  function renderFactorValidationContext() {
    const root = $('#factorValidationContext');
    if (!root) return;
    const symbol = cur$();
    const profile = symbolMarketProfile(cur);
    root.innerHTML = `
      <span>当前分析标的</span>
      <b>${cur} · ${symbol.name}</b>
      <small><em class="${symbol.mkt}">${profile.label}</em>${profile.exchange} · ${curTF} · ${adjustmentLabel(cur)} · 切换标的或周期后自动更新</small>`;
  }

  function closeFactorPanel() {
    factorPanelOpen = false;
    factorAddState.open = false;
    const backdrop = $('#factorPanelBackdrop');
    if (backdrop) {
      backdrop.classList.remove('on');
      backdrop.setAttribute('aria-hidden', 'true');
    }
    const entry = $('#factorEntry');
    if (entry) {
      entry.classList.remove('on');
      entry.setAttribute('aria-expanded', 'false');
    }
  }

  function handleFactorPanelBackdrop(event) {
    if (event.target && event.target.id === 'factorPanelBackdrop') closeFactorPanel();
  }

  function syncFactorPanelContext(reason = 'symbol') {
    if (!factorPanelOpen) return;
    if (reason === 'symbol') {
      factorValidationState.market = cur$().mkt;
      factorValidationState.selectedEvent = 0;
      const selected = selectedValidationFactor();
      if (!selected || !isFactorMarketCompatible(selected)) {
        const compatible = D.factorCenter.find(item => item.markets.includes(cur$().mkt));
        if (compatible) factorValidationState.selectedId = compatible.id;
      }
    }
    renderFactorValidationContext();
    renderFactorValidation();
    if (reason === 'symbol') toast(`因子分析已跟随切换至 ${cur} · ${symbolMarketProfile(cur).label}`, 'ai');
  }

  function filteredValidationFactors() {
    const query = factorValidationState.query.trim().toLowerCase();
    return D.factorCenter.filter(factor => {
      const marketMatch = factorValidationState.market === 'all' || factor.markets.includes(factorValidationState.market);
      const text = [factor.name, factor.type, factor.desc, factor.scene, factorMarketLabel(factor)].join(' ').toLowerCase();
      return marketMatch && (!query || text.includes(query));
    });
  }

  function renderFactorValidation() {
    const listRoot = $('#factorValidationList');
    const resultRoot = $('#factorValidationResult');
    if (!listRoot || !resultRoot) return;
    const factors = filteredValidationFactors();
    if (!factors.some(item => item.id === factorValidationState.selectedId) && factors.length) {
      factorValidationState.selectedId = factors[0].id;
      factorValidationState.selectedEvent = 0;
    }
    $('#factorValidationMarket').innerHTML = ['all', 'us', 'hk'].map(market => `<button class="${factorValidationState.market === market ? 'on' : ''}" onclick="App.factorValidationMarket('${market}')">${market === 'all' ? '全部' : market === 'us' ? '美股' : '港股'}</button>`).join('');
    const search = $('#factorValidationSearch');
    if (search && search.value !== factorValidationState.query) search.value = factorValidationState.query;
    const clear = search && search.parentElement.querySelector('button');
    if (clear) clear.hidden = !factorValidationState.query;
    listRoot.innerHTML = factors.length ? `
      <div class="factor-validation-list-head"><span>我的因子</span><b>${factors.length}</b></div>
      ${factors.map(factor => {
        const compatible = isFactorMarketCompatible(factor);
        return `<button class="factor-validation-item ${factor.id === factorValidationState.selectedId ? 'on' : ''} ${compatible ? '' : 'incompatible'}" onclick="App.factorValidationSelect('${factor.id}')">
          <span class="factor-validation-icon">${IC(factor.icon, 16)}</span>
          <span><b>${factor.name}</b><small>${factor.source} · ${factor.type} · ${factorMarketLabel(factor)}</small><em>${factor.updated} 更新</em></span>
          <strong>${factor.score}</strong>
        </button>`;
      }).join('')}` : `<div class="factor-validation-empty">${IC('search', 24)}<b>未找到相关因子</b><p>请尝试其他关键词或市场筛选。</p></div>`;
    renderFactorValidationResult();
    renderFactorAddDrawer();
  }

  function renderFactorValidationResult() {
    const root = $('#factorValidationResult');
    if (!root) return;
    const factor = selectedValidationFactor();
    const compatible = isFactorMarketCompatible(factor);
    const score = factor.score;
    const event = factor.events[Math.min(factorValidationState.selectedEvent, factor.events.length - 1)];
    const metricLabels = { stability: '稳定性', separation: '区分度', timeliness: '时效性', adaptability: '市场适配' };
    const markerPositions = [
      { left: 19, top: 58 }, { left: 52, top: 30 }, { left: 82, top: 48 },
    ];
    root.innerHTML = `
      <div class="factor-validation-result-head">
        <div><span class="factor-validation-icon">${IC(factor.icon, 17)}</span><span><b>${factor.name}</b><small>${factor.type} · ${factorMarketLabel(factor)} · ${factor.updated} 更新</small></span></div>
        <button class="${factorValidationState.validating ? 'loading' : ''}" ${compatible && !factorValidationState.validating ? `onclick="App.runFactorValidation()"` : 'disabled'}>
          ${factorValidationState.validating ? '<i></i>验证中…' : compatible ? `${IC('refresh', 12)} 验证当前标的` : '当前市场不可验证'}
        </button>
      </div>
      ${!compatible ? `<div class="factor-validation-warning">${IC('warn', 14)} 该因子仅支持${factorMarketLabel(factor)}，当前图表为${cur$().mkt === 'us' ? '美股' : '港股'}标的 ${cur}。可查看历史验证结果，但不能运行当前标的验证。</div>` : ''}
      <div class="factor-score-section">
        <div class="factor-score-ring" style="--score:${score}"><span><b>${score}</b><small>因子评分</small></span></div>
        <div class="factor-score-summary"><span>最近验证</span><b>${cur} · ${curTF} · ${factorValidationState.validatedAt}</b><p>${factor.aiSummary}</p><div><em>样本事件 ${factor.events.length * 8}</em><em>有效事件 ${factor.events.filter(item => item.tone !== 'negative').length * 7}</em><em>结论可信度 ${Math.min(94, score + 6)}%</em></div></div>
      </div>
      <div class="factor-metric-grid">
        ${Object.entries(factor.metrics).map(([key, value]) => `<div><span>${metricLabels[key]}</span><b>${value}</b><i><em style="width:${value}%"></em></i></div>`).join('')}
      </div>
      <section class="factor-ai-explanation">
        <header><span>${IC('ai', 14)} AI 解释</span><small>基于当前验证样本生成</small></header>
        <div><article class="strength"><b>主要优势</b><p>${factor.aiStrength}</p></article><article class="risk"><b>注意风险</b><p>${factor.aiRisk}</p></article><article class="action"><b>验证建议</b><p>${factor.aiAction}</p></article></div>
      </section>
      <section class="factor-event-analysis">
        <header><div><b>因子事件标记</b><span>点击标记查看触发时刻、评分与后续表现</span></div><small>${factor.events.length} 个代表事件</small></header>
        <div class="factor-event-chart">
          <svg viewBox="0 0 600 150" preserveAspectRatio="none"><path class="grid" d="M0 30H600 M0 75H600 M0 120H600"></path><path class="price" d="M0 112 C48 106 70 123 112 88 S176 44 218 69 S288 110 336 73 S404 28 454 55 S530 94 600 42"></path></svg>
          ${factor.events.map((item, index) => {
            const pos = markerPositions[index] || markerPositions[0];
            return `<button class="${index === factorValidationState.selectedEvent ? 'on' : ''} ${item.tone}" style="left:${pos.left}%;top:${pos.top}%" onclick="App.factorValidationEvent(${index})"><i>F</i><span>${item.date}</span></button>`;
          }).join('')}
        </div>
        <div class="factor-event-detail ${event.tone}">
          <div><span>事件</span><b>${event.label}</b></div><div><span>触发评分</span><b>${event.value}</b></div><div><span>后续价格</span><b>${event.impact}</b></div><div><span>验证结果</span><b>${event.result}</b></div>
        </div>
      </section>
      <div class="factor-validation-footnote">${IC('info', 11)} 验证分析不会向当前图表添加因子曲线或信号点，也不会改变策略和交易状态。</div>`;
  }

  function setFactorValidationMarket(market) {
    if (!['all', 'us', 'hk'].includes(market)) return;
    factorValidationState.market = market;
    renderFactorValidation();
  }

  function searchFactorValidation(query) {
    factorValidationState.query = String(query || '');
    renderFactorValidation();
    const input = $('#factorValidationSearch');
    if (input && query) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  }

  function selectFactorValidation(id) {
    if (!D.factorCenter.some(item => item.id === id)) return;
    factorValidationState.selectedId = id;
    factorValidationState.selectedEvent = 0;
    renderFactorValidation();
  }

  function selectFactorValidationEvent(index) {
    factorValidationState.selectedEvent = Math.max(0, Math.min(2, Number(index) || 0));
    renderFactorValidationResult();
  }

  function runFactorValidation() {
    const factor = selectedValidationFactor();
    if (!isFactorMarketCompatible(factor) || factorValidationState.validating) return;
    factorValidationState.validating = true;
    renderFactorValidationResult();
    setTimeout(() => {
      factorValidationState.validating = false;
      factorValidationState.validatedAt = '刚刚';
      renderFactorValidationResult();
      toast(`${factor.name} 已完成 ${cur} · ${curTF} 验证分析`, 'ai');
    }, 720);
  }

  function factorCatalogItems() {
    const sourceItems = factorAddState.source === 'custom' ? D.factorCatalog.custom : D.factorCatalog.platform;
    const query = factorAddState.query.trim().toLowerCase();
    return sourceItems.filter(factor => {
      const marketMatch = factorAddState.market === 'all' || factor.markets.includes(factorAddState.market);
      const text = [factor.name, factor.type, factor.desc, factor.scene, factorMarketLabel(factor)].join(' ').toLowerCase();
      return marketMatch && (!query || text.includes(query));
    });
  }

  function renderFactorAddDrawer() {
    const drawer = $('#factorAddDrawer');
    if (!drawer) return;
    drawer.hidden = !factorAddState.open;
    if (!factorAddState.open) return;
    const items = factorCatalogItems();
    drawer.innerHTML = `
      <header class="factor-add-head"><div><b>添加因子</b><span>添加到“我的因子”后即可进行评分与验证分析</span></div><button onclick="App.closeFactorAdd()">×</button></header>
      <div class="factor-add-source-tabs">
        <button class="${factorAddState.source === 'platform' ? 'on' : ''}" onclick="App.factorAddSource('platform')">平台因子库</button>
        <button class="${factorAddState.source === 'custom' ? 'on' : ''}" onclick="App.factorAddSource('custom')">自建因子</button>
      </div>
      <div class="factor-add-toolbar">
        <label><span>${IC('search', 13)}</span><input id="factorAddSearch" placeholder="搜索因子名称、类型或场景……" value="${factorAddState.query.replaceAll('"', '&quot;')}" oninput="App.factorAddSearch(this.value)"><button onclick="App.factorAddSearch('')" ${factorAddState.query ? '' : 'hidden'}>×</button></label>
        <div>${['all', 'us', 'hk'].map(market => `<button class="${factorAddState.market === market ? 'on' : ''}" onclick="App.factorAddMarket('${market}')">${market === 'all' ? '全部' : market === 'us' ? '美股' : '港股'}</button>`).join('')}</div>
      </div>
      <div class="factor-add-list">${items.length ? items.map(factor => {
        const added = D.factorCenter.some(item => item.id === factor.id);
        return `<article class="factor-add-item">
          <span class="factor-validation-icon">${IC(factor.icon, 16)}</span>
          <div><div><b>${factor.name}</b><span>${factor.type}</span><span>${factorMarketLabel(factor)}</span></div><p>${factor.desc}</p><small>${factor.scene} · 参考评分 ${factor.score}</small></div>
          <button class="${added ? 'added' : ''}" ${added ? 'disabled' : `onclick="App.addFactorToMine('${factor.id}')"`}>${added ? '✓ 已添加' : '＋ 添加'}</button>
        </article>`;
      }).join('') : `<div class="factor-add-empty">${IC('search', 23)}<b>未找到相关因子</b><p>请尝试其他关键词或市场筛选。</p></div>`}</div>
      <footer>${factorAddState.source === 'platform' ? '平台因子由 TQX 提供统一定义与验证样本。' : '自建因子来自你在因子研究板块中已保存的内容。'}</footer>`;
  }

  function openFactorAdd() {
    factorAddState.open = true;
    factorAddState.query = '';
    factorAddState.market = 'all';
    renderFactorAddDrawer();
  }

  function closeFactorAdd() {
    factorAddState.open = false;
    renderFactorAddDrawer();
  }

  function setFactorAddSource(source) {
    factorAddState.source = source === 'custom' ? 'custom' : 'platform';
    factorAddState.query = '';
    factorAddState.market = 'all';
    renderFactorAddDrawer();
  }

  function searchFactorAdd(query) {
    factorAddState.query = String(query || '');
    renderFactorAddDrawer();
    const input = $('#factorAddSearch');
    if (input && query) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  }

  function setFactorAddMarket(market) {
    if (!['all', 'us', 'hk'].includes(market)) return;
    factorAddState.market = market;
    renderFactorAddDrawer();
  }

  function addFactorToMine(id) {
    const factor = [...D.factorCatalog.platform, ...D.factorCatalog.custom].find(item => item.id === id);
    if (!factor || D.factorCenter.some(item => item.id === id)) return;
    D.factorCenter.push({ ...factor, updated: factor.updated.replace(/^平台 · |^自建 · /, '') });
    factorValidationState.selectedId = id;
    factorValidationState.selectedEvent = 0;
    if (factorValidationState.market !== 'all' && !factor.markets.includes(factorValidationState.market)) factorValidationState.market = 'all';
    renderFactorValidation();
    toast(`${factor.name} 已添加到“我的因子”`, 'ai');
  }

  function setTimezone(mode) {
    tzLocal = mode === 'local';
    renderHead();
    modals.settings();
    toast(tzLocal ? '圖表時區已切換為本地時區' : `圖表時區已切換為${cur$().mkt === 'us' ? '美東 ET' : '香港 HKT'}`);
  }

  function setAdjustment(mode) {
    if (cur$().mkt !== 'hk') return;
    if (!['forward', 'backward', 'none'].includes(mode)) return;
    adjustMode = mode;
    renderHead();
    syncFactorPanelContext('timeframe');
    modals.settings();
    const label = mode === 'forward' ? '前復權' : mode === 'backward' ? '後復權' : '不復權';
    toast(`歷史價格已切換為${label} · 原型演示暫不重算 K 線`);
  }

  const indCat = setIndicatorCategory;

  /* ============================================================
     交易抽屜
     ============================================================ */
  let tradeOpen = false;
  let tradeMode = 'sim';        // 'sim' 模擬 | 'live' 實盤
  const savedTradeDrawerRatio = Number(localStorage.getItem('tqx.tradeDrawerRatio.v2'));
  let tradeDrawerRatio = Number.isFinite(savedTradeDrawerRatio) && savedTradeDrawerRatio > 0
    ? Math.min(.94, Math.max(.42, savedTradeDrawerRatio))
    : .64;
  const savedRightPanelWidthRaw = localStorage.getItem('tqx.rightPanelWidth.v1');
  const savedRightPanelWidth = savedRightPanelWidthRaw == null ? NaN : Number(savedRightPanelWidthRaw);
  let rightPanelWidth = Number.isFinite(savedRightPanelWidth) ? Math.min(520, Math.max(280, savedRightPanelWidth)) : 300;
  let rightPanelAutoCollapsed = false;
  let activeBroker = null;      // 實盤調用的已綁定券商 id
  const haltedAccounts = new Set(); // 賬戶級停止：暫停該賬戶策略執行與新部署
  const computeHaltedAccounts = new Set(); // 算力耗盡造成的系統暫停，算力恢復後仍需用戶手動恢復
  const membershipHaltedAccounts = new Set(); // 會員資格或並發上限造成的系統暫停
  const platformParams = new URLSearchParams(location.search);
  const initialMembership = String(platformParams.get('member') || 'pro').toLowerCase();
  const initialCompute = platformParams.has('compute') ? Number(platformParams.get('compute')) : NaN;
  let platformUser = {
    membership: ['basic', 'pro'].includes(initialMembership) ? initialMembership : 'free',
    computeBalance: Number.isFinite(initialCompute) ? Math.max(0, initialCompute) : 128,
  };
  let runningAgents = [];       // 運行中策略：{uid,id,name,sym,qty,side,mode,cost(分),pnl(分),ticks}
  let tradeEvents = [];         // 策略執行與復盤成交點，落在圖表上供分析
  let strategyHistoryTradeMarkers = []; // 當前可見運行策略的歷史 B/S 記錄，與賬戶實際成交分層展示
  let agentSeq = 0;
  let strategyLaunchCount = 0;  // 僅第 3 個部署實例觸發演示預警
  let tradeSeq = 0;
  let pnlTimer = null;
  let strategyEquityView = 'dynamic';
  let strategyLogFilter = 'all';
  let strategyRuntimeCollapsed = true;
  const markerLayerState = { fills: true, critical: false, signals: false };
  const initialMarkerDensity = localStorage.getItem('tqx.markerDensity.v1');
  let markerDensity = ['compact', 'standard', 'full'].includes(initialMarkerDensity) ? initialMarkerDensity : 'standard';
  let runtimeLogSeq = 0;
  let selectedTradeContext = null;
  let selectedReviewAgentUid = null;
  let focusedReviewAgentUid = null;
  const reviewSymbolByAgent = {};
  let strategyReviewRange = null;
  let strategyReviewRangeSelecting = false;
  let strategyReviewMode = 'sim';
  let strategyAnalysisEventSeq = 0;
  const strategyAnalysisEvents = {};
  let tradeMarkerPopoverPayload = null;
  let tradeMarkerPopoverPinned = false;
  let tradeMarkerPopoverIndex = 0;
  let tradeMarkerShowTimer = null;
  let tradeMarkerHideTimer = null;
  let tradeMarkerPendingKey = '';
  let positionView = 'positions';
  let selectedAgentId = 'mom';
  let tradeSymbol = 'AAPL';
  let pendingStrategyId = null;
  let pendingDeployMarket = 'us';
  let orderSeq = 1042;
  const accountEquitySeries = {};
  const strategyEquityViewports = {};
  const strategyRuntimeLogs = [];
  let portfolioRiskMode = 'live';
  let showNormalRiskAccounts = false;
  const SIM_BASE = 12846022;    // 模擬賬戶基礎權益（分）
  let simAccountSeq = 1;
  let activeSimAccount = 'paper1';
  let simCashSide = 'deposit';
  const simAccounts = [
    { id: 'paper1', name: '模擬賬戶 1', acct: 'SIM-0001', currency: 'USD', markets: ['us', 'hk'], equity: SIM_BASE },
  ];
  const accountRiskBudgets = {
    paper1: { usage: 75, strategyRisk: 2, stress: 8 },
    futu: { usage: 300, strategyRisk: 1.5, stress: 7 },
    tiger: { usage: 300, strategyRisk: 1.5, stress: 6 },
  };
  const reconciliationState = {
    futu: { status: 'matched', last: '剛剛', positions: 3, orders: 1, executions: 1, cashDiff: 0 },
    tiger: { status: 'matched', last: '1 分鐘前', positions: 2, orders: 0, executions: 0, cashDiff: 0 },
  };
  const initialDataScenario = String(platformParams.get('data') || '').toLowerCase();
  const marketDataStatusByMarket = {
    us: ['stale-us', 'disconnected-us'].includes(initialDataScenario) ? initialDataScenario.split('-')[0] : null,
    hk: ['stale-hk', 'disconnected-hk'].includes(initialDataScenario) ? initialDataScenario.split('-')[0] : null,
  };
  const marketDataState = {
    provider: 'TQX Consolidated', providerShort: 'TQX', feed: 'Nasdaq Basic + 港交所 BMP',
    status: initialDataScenario === 'loading' ? 'loading' : initialDataScenario === 'disconnected' ? 'disconnected' : initialDataScenario === 'stale' ? 'stale' : 'connected',
    latencyMs: initialDataScenario === 'disconnected' ? 0 : 18,
    lastTick: initialDataScenario === 'stale' ? '8 分鐘前' : initialDataScenario === 'disconnected' ? '連接中斷' : initialDataScenario === 'loading' ? '載入中' : '剛剛',
    integrity: initialDataScenario === 'disconnected' ? '不可用' : initialDataScenario === 'stale' ? '數據陳舊' : initialDataScenario === 'loading' ? '校驗中' : '完整',
    missingBars: 0, duplicateBars: 0, abnormalPrices: 0,
    entitlement: '美股實時 · 港股 BMP', failover: '備援行情待命', dataVersion: 'TQX-20260716-R1',
  };
  function marketDataSnapshot(symbol = cur) {
    const profile = symbolMarketProfile(symbol);
    const status = marketDataStatusByMarket[profile.market] || marketDataState.status;
    const base = profile.market === 'hk'
      ? { provider: 'HKEX BMP', providerShort: 'HKEX', feed: '港交所 BMP', latencyMs: 68, entitlement: '港股 BMP' }
      : { provider: 'TQX US', providerShort: 'TQX US', feed: 'Nasdaq Basic', latencyMs: 18, entitlement: '美股實時' };
    return {
      ...marketDataState, ...base, status,
      latencyMs: status === 'disconnected' ? 0 : base.latencyMs,
      lastTick: status === 'stale' ? '8 分鐘前' : status === 'disconnected' ? '連接中斷' : status === 'loading' ? '載入中' : '剛剛',
      integrity: status === 'disconnected' ? '不可用' : status === 'stale' ? '數據陳舊' : status === 'loading' ? '校驗中' : '完整',
    };
  }
  const positionBook = {
    paper1: [
      { sym: 'AAPL', qty: 120, avg: 211.40 },
      { sym: 'NVDA', qty: 80, avg: 136.50 },
      { sym: '00700', qty: 50, avg: 410.00 },
    ],
    futu: [
      { sym: 'AAPL', qty: 300, avg: 218.65 },
      { sym: '00700', qty: 500, avg: 403.80 },
      { sym: 'TSLA', qty: 60, avg: 425.30 },
    ],
    tiger: [
      { sym: 'NVDA', qty: 150, avg: 138.10 },
      { sym: 'MSFT', qty: 80, avg: 425.60 },
    ],
  };
  const orderRecords = [
    { id: 'SO-1042', account: 'paper1', sym: 'AAPL', side: 'sell', qty: 60, filled: 0, price: 232.80, signalPrice: 232.74, type: '策略限價', status: 'pending', source: '均值回歸策略', time: '今日 09:35', updated: '09:35:12', submittedAt: '09:35:12', validity: '當日有效', route: '模擬撮合', note: '價格尚未觸及 232.80，60 股賣出委託掛單中', signalId: 'SG-SIM1042', riskDecisionId: 'RK-SIM1042', executionId: '未生成', dataVersion: 'TQX-20260716-R1', factor: '均值偏離因子' },
    { id: 'SO-1040', account: 'futu', sym: 'AAPL', side: 'buy', qty: 300, filled: 300, price: 218.65, signalPrice: 218.58, type: '策略限價', status: 'filled', source: '動量突破策略', time: '今日 09:30', updated: '09:30:01', note: '券商回報全部成交，持倉與資金對賬一致', signalId: 'SG-LIVE1040', riskDecisionId: 'RK-LIVE1040', executionId: 'EX-LIVE1040', dataVersion: 'TQX-20260716-R1', factor: 'AI 動量+訂單流因子' },
    { id: 'SO-1041', account: 'paper1', sym: 'AAPL', side: 'buy', qty: 120, filled: 120, price: 211.40, type: '策略限價', status: 'filled', source: '均值回歸策略', time: '今日 09:32', updated: '09:32:04', note: '策略信號觸發，全部成交，平均滑點 +0.01%' },
    { id: 'SO-1038', account: 'paper1', sym: 'NVDA', side: 'buy', qty: 40, filled: 20, price: 142.20, type: '策略限價', status: 'partial', source: '動量突破策略', time: '今日 09:28', updated: '09:28:16', submittedAt: '09:28:04', validity: '當日有效', route: '模擬撮合', note: '部分成交，剩餘 20 股掛單中' },
    { id: 'SO-1036', account: 'paper1', sym: 'TSLA', side: 'sell', qty: 80, filled: 0, price: 410.00, type: '策略限價', status: 'rejected', source: '財報漂移策略', time: '昨日 15:51', updated: '昨日 15:51', note: '可賣持倉不足，策略訂單已被風控拒絕' },
  ];
  const auditRecords = [
    { account: 'futu', time: '今日 09:30:02', type: '券商對賬', title: 'SO-1040 成交與持倉已核對', detail: '富途 moomoo · AAPL 300 股 · 訂單、成交、持倉與資金差額均一致' },
    { account: 'paper1', time: '今日 09:32:04', type: '成交回報', title: 'SO-1041 全部成交', detail: '均值回歸策略 · AAPL 買入 120 股 @ 211.40 · 券商回報已確認' },
    { account: 'paper1', time: '今日 09:28:16', type: '訂單更新', title: 'SO-1038 部分成交', detail: 'NVDA 已成交 20/40 股 · 剩餘訂單仍有效' },
    { account: 'paper1', time: '今日 09:20:00', type: '數據狀態', title: '行情與賬戶同步正常', detail: '行情源 TQX Consolidated · 賬戶延時 0ms' },
  ];

  // 金額一律以「分」整數處理，僅在展示時 /100，避免浮點誤差（資金規範）
  const fmtMoney = (cents, sign) => {
    const v = Math.abs(cents) / 100;
    const str = '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (cents < 0 ? '-' : (sign ? '+' : '')) + str;
  };
  const FX_USD_HKD = 7.80;
  const accountCurrency = account => (account || {}).currency || 'USD';
  const symbolCurrency = symbol => symbolMarketProfile(symbol).currency;
  function convertCurrencyCents(cents, from, to) {
    if (!Number.isFinite(Number(cents)) || !from || !to || from === to) return Math.round(Number(cents) || 0);
    if (from === 'USD' && to === 'HKD') return Math.round(cents * FX_USD_HKD);
    if (from === 'HKD' && to === 'USD') return Math.round(cents / FX_USD_HKD);
    return Math.round(cents);
  }
  function fmtCurrency(cents, currency = 'USD', sign = false) {
    const amount = Number(cents) || 0;
    const prefix = currency === 'HKD' ? 'HK$' : '$';
    const value = Math.abs(amount) / 100;
    const formatted = value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${amount < 0 ? '-' : sign ? '+' : ''}${prefix}${formatted} ${currency}`;
  }
  const fmtAccountMoney = (cents, account = activeAcct(), sign = false) => fmtCurrency(cents, accountCurrency(account), sign);
  const fmtSymbolMoney = (cents, symbol, sign = false) => fmtCurrency(cents, symbolCurrency(symbol), sign);
  const valueInAccountCurrency = (cents, symbol, account) => convertCurrencyCents(cents, symbolCurrency(symbol), accountCurrency(account));
  function quantityLabel(symbol, qty, compact = false) {
    const p = symbolMarketProfile(symbol);
    if (p.market === 'hk') return `${qty} 股${compact ? '' : ` · ${(qty / p.boardLot).toFixed(Number.isInteger(qty / p.boardLot) ? 0 : 1)} 手`}`;
    return `${qty} 股`;
  }
  function strategyPnlLabel(agent, includePct = true) {
    const account = accountByAnyId(agent.account);
    const local = fmtSymbolMoney(agent.pnl, agent.sym, true);
    const converted = account && symbolCurrency(agent.sym) !== accountCurrency(account)
      ? ` · ≈ ${fmtAccountMoney(valueInAccountCurrency(agent.pnl, agent.sym, account), account, true)}` : '';
    const pct = includePct && agent.cost ? ` (${agent.pnl >= 0 ? '+' : ''}${(agent.pnl / agent.cost * 100).toFixed(2)}%)` : '';
    return local + converted + pct;
  }
  function deploymentQuantity(symbol, account, capitalInAccountCurrency, price) {
    const profile = symbolMarketProfile(symbol);
    const localCapital = convertCurrencyCents(capitalInAccountCurrency, accountCurrency(account), profile.currency);
    const raw = Math.floor((localCapital / 100) / Math.max(.01, price));
    const qty = profile.market === 'hk' ? Math.floor(raw / profile.boardLot) * profile.boardLot : Math.max(1, raw);
    return { qty, localCapital, profile };
  }
  function strategyMarketIds(strategy) {
    if (!strategy) return [];
    if (strategy.market === '港美股') return ['us', 'hk'];
    return strategy.market === '港股' ? ['hk'] : ['us'];
  }
  function accountMarketIds(account) {
    if (Array.isArray((account || {}).markets) && account.markets.length) {
      return [...new Set(account.markets.filter(market => ['us', 'hk'].includes(market)))];
    }
    const region = String((account || {}).region || '');
    if (region.includes('港美') || region.includes('全球')) return ['us', 'hk'];
    return region.includes('港股') ? ['hk'] : ['us'];
  }
  function marketIdsLabel(markets) {
    const ids = [...new Set((markets || []).filter(market => ['us', 'hk'].includes(market)))];
    if (ids.includes('us') && ids.includes('hk')) return '港美股';
    return ids.includes('hk') ? '港股' : '美股';
  }
  const accountMarketLabel = account => marketIdsLabel(accountMarketIds(account));
  function deployMarketChoices(strategy, account = activeAcct()) {
    const accountMarkets = accountMarketIds(account);
    return strategyMarketIds(strategy).filter(market => accountMarkets.includes(market));
  }
  function deploySymbolFor(strategy, market = pendingDeployMarket) {
    const candidates = (strategy.symbolStates || []).map(item => item.sym).filter(symbol => (D.symbolMap[symbol] || {}).mkt === market);
    if ((D.symbolMap[cur] || {}).mkt === market && strategyMarketIds(strategy).includes(market)) return cur;
    if ((D.symbolMap[strategy.sym] || {}).mkt === market) return strategy.sym;
    return candidates[0] || D.symbols.find(symbol => symbol.mkt === market)?.code || strategy.sym;
  }
  function estimatedTradingCosts(symbol, qty, price, side = 'buy') {
    const profile = symbolMarketProfile(symbol);
    const value = qty * price;
    if (profile.market === 'hk') {
      const commission = Math.max(3, value * .0003);
      const stamp = value * .001;
      const levies = value * .00005;
      return { total: commission + stamp + levies, detail: `佣金 ${fmtCurrency(Math.round(commission * 100), 'HKD')} · 印花稅/徵費 ${fmtCurrency(Math.round((stamp + levies) * 100), 'HKD')}` };
    }
    const commission = Math.max(.35, qty * .005);
    const regulatory = side === 'sell' ? Math.max(.01, value * .0000278) : 0;
    return { total: commission + regulatory, detail: `佣金 ${fmtCurrency(Math.round(commission * 100), 'USD')} · 監管費 ${fmtCurrency(Math.round(regulatory * 100), 'USD')}` };
  }
  const brokerById = id => D.brokers.find(b => b.id === id);
  const boundBrokers = () => D.brokers.filter(b => b.bound);
  const simAccountById = id => simAccounts.find(a => a.id === id);
  // 當前交易賬戶：模擬盤為用戶選中的虛擬賬戶；實盤為已選中的券商賬戶
  const acctId = () => tradeMode === 'live' ? activeBroker : activeSimAccount;
  const activeAcct = () => tradeMode === 'live' ? brokerById(activeBroker) : simAccountById(activeSimAccount);
  const accountHalted = id => !!id && haltedAccounts.has(id);
  const activeAccountHalted = () => accountHalted(acctId());
  const hasTradingMembership = () => ['basic', 'pro'].includes(platformUser.membership);
  const membershipName = () => platformUser.membership === 'pro' ? 'Pro' : platformUser.membership === 'basic' ? 'Basic' : '未開通';
  const simStrategyLimit = () => platformUser.membership === 'pro' ? 3 : platformUser.membership === 'basic' ? 1 : 0;
  const hasCompute = () => Number(platformUser.computeBalance) > 0;
  const computeBalanceLabel = value => Number(value == null ? platformUser.computeBalance : value).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  const activeSimStrategies = () => runningAgents.filter(a => a.mode === 'sim' && !accountHalted(a.account));
  const simLimitReached = () => tradeMode === 'sim' && activeSimStrategies().length >= simStrategyLimit();
  const accountPauseReason = id => computeHaltedAccounts.has(id)
    ? '算力耗盡'
    : membershipHaltedAccounts.has(id)
      ? '會員限制'
      : accountHalted(id) ? '用戶暫停' : '';
  const accountRiskBudget = id => accountRiskBudgets[id] || (accountRiskBudgets[id] = { usage: brokerById(id) ? 300 : 75, strategyRisk: 2, stress: 8 });
  const baseEquity = () => { const a = activeAcct(); return a ? a.equity : 0; };
  const positionsForAccount = () => positionBook[acctId()] || [];
  const positionPnl = (p) => {
    const s = D.symbolMap[p.sym];
    return s ? Math.round((s.last - p.avg) * p.qty * 100) : 0;
  };
  const acctPnl = () => {
    const account = activeAcct(); if (!account) return 0;
    const positions = positionsForAccount().reduce((sum, p) => sum + valueInAccountCurrency(positionPnl(p), p.sym, account), 0);
    const strategies = runningAgents.filter(a => a.account === acctId()).reduce((sum, a) => sum + valueInAccountCurrency(a.pnl, a.sym, account), 0);
    return positions + strategies;
  };

  function updateRightPanelToggle() {
    const button = $('#rightPanelToggle');
    const collapsed = window.matchMedia('(max-width: 900px)').matches
      ? !$('#app').classList.contains('right-overlay-open')
      : $('#app').classList.contains('right-collapsed');
    if (!button) return;
    const label = collapsed ? '展開右側功能區' : '收起右側功能區';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.setAttribute('aria-expanded', String(!collapsed));
  }

  function applyRightPanelWidth() {
    const maxWidth = Math.max(280, Math.min(520, window.innerWidth - 52 - 440));
    rightPanelWidth = Math.min(maxWidth, Math.max(280, rightPanelWidth));
    $('#app').style.setProperty('--right-panel-width', `${Math.round(rightPanelWidth)}px`);
  }

  function startRightPanelResize(event) {
    if (event.button !== 0 || window.innerWidth <= 900 || $('#app').classList.contains('right-collapsed')) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = $('#right').getBoundingClientRect().width;
    const maxWidth = Math.max(280, Math.min(520, window.innerWidth - 52 - 440));
    document.body.classList.add('right-panel-resizing');
    const move = e => {
      rightPanelWidth = Math.min(maxWidth, Math.max(280, startWidth + startX - e.clientX));
      $('#app').style.setProperty('--right-panel-width', `${Math.round(rightPanelWidth)}px`);
      if (PandaChart.resize) PandaChart.resize();
    };
    const stop = () => {
      document.body.classList.remove('right-panel-resizing');
      localStorage.setItem('tqx.rightPanelWidth.v1', String(Math.round(rightPanelWidth)));
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop);
      if (PandaChart.resize) PandaChart.resize();
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop);
  }

  function setRightPanelCollapsed(collapsed, auto = false) {
    $('#app').classList.toggle('right-collapsed', collapsed);
    $('#app').classList.toggle('right-overlay-open', window.matchMedia('(max-width: 900px)').matches && !collapsed);
    rightPanelAutoCollapsed = collapsed && auto;
    updateRightPanelToggle();
    const redraw = () => {
      if (PandaChart.resize) PandaChart.resize();
      if (tradeOpen) drawStrategyEquity();
    };
    requestAnimationFrame(redraw);
    setTimeout(redraw, 220);
  }

  function toggleRightPanel() {
    const collapsed = window.matchMedia('(max-width: 900px)').matches
      ? !$('#app').classList.contains('right-overlay-open')
      : $('#app').classList.contains('right-collapsed');
    setRightPanelCollapsed(!collapsed);
  }

  function showTradeMembershipRequired(feature = '交易模塊') {
    modal(IC('warn', 17) + ' 會員權限不足', `
      <p style="line-height:1.7">您當前的會員權限無法使用<b style="color:var(--panda)">${feature}</b>，訂閱 Basic 或 Pro 會員後即可使用。</p>
      <div class="order-detail-summary" style="margin-top:12px"><div><span>Basic</span><b>同時 1 個模擬策略</b></div><div><span>Pro</span><b>同時 3 個模擬策略</b></div></div>
      <div class="hint" style="margin-top:12px">完成訂閱並返回後，系統會同步最新會員狀態。</div>`,
      [{ t: '暫不訂閱' }, { t: '前往訂閱會員', cls: 'primary', onclick: 'App.subscribeMembership()' }]);
  }

  function openMembershipSubscription() {
    closeModal();
    const payload = { source: 'superchart', feature: 'trading', requiredPlans: ['basic', 'pro'], returnUrl: location.href };
    if (window.TQXMembership && typeof window.TQXMembership.openSubscription === 'function') {
      window.TQXMembership.openSubscription(payload);
      return;
    }
    const event = new CustomEvent('tqx:open-membership-subscription', { detail: payload, cancelable: true });
    window.dispatchEvent(event);
    if (event.defaultPrevented) return;
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'tqx-open-membership-subscription', ...payload }, location.origin);
      return;
    }
    toast('已發起會員訂閱；獨立原型由主平台會員中心承接', 'ai');
  }

  function deploymentBlockReason() {
    if (!hasTradingMembership()) return '交易模塊僅限 Basic / Pro 會員';
    const strategy = D.agents.find(a => a.id === (pendingStrategyId || selectedAgentId)) || D.agents[0];
    const account = activeAcct();
    const availableMarkets = account ? deployMarketChoices(strategy, account) : strategyMarketIds(strategy);
    if (account && !availableMarkets.length) return `${account.name} 的${accountMarketLabel(account)}權限與「${strategy.market}」策略沒有共同市場`;
    const checkMarket = availableMarkets.includes((D.symbolMap[cur] || {}).mkt) ? (D.symbolMap[cur] || {}).mkt : availableMarkets[0];
    const checkSymbol = deploySymbolFor(strategy, checkMarket);
    const feed = marketDataSnapshot(checkSymbol);
    if (feed.status !== 'connected') return feed.status === 'stale' ? `${symbolMarketProfile(checkSymbol).label}行情數據已陳舊，重新同步後才能部署` : feed.status === 'loading' ? '行情仍在載入與校驗' : '行情連接已中斷，恢復後才能部署';
    if (!hasCompute()) return '算力已耗盡，無法啟動策略';
    if (activeAccountHalted()) return `${accountPauseReason(acctId()) || '本賬戶已停止'}，請先恢復賬戶`;
    if (runningAgents.some(a => a.account === acctId())) return '當前賬戶已有運行策略；一個賬戶只能對應 1 個策略';
    if (simLimitReached()) return `${membershipName()} 會員最多同時運行 ${simStrategyLimit()} 個模擬策略`;
    return '';
  }

  function pauseAIAnalysis(agent) {
    if (!agent.aiAnalysisEnabled) return;
    agent.aiAnalysisEnabled = false;
    if (agent.aiAnalysisSnapshot) agent.aiAnalysisSnapshot = agent.aiAnalysisSnapshot.replace('關鍵事件更新', '已暫停更新');
  }

  function applyPlatformRestrictions() {
    const accounts = [...new Set(runningAgents.map(a => a.account))];
    if (!hasTradingMembership()) {
      accounts.forEach(id => { haltedAccounts.add(id); membershipHaltedAccounts.add(id); });
      runningAgents.forEach(pauseAIAnalysis);
      if (tradeOpen) toggleTrade(false);
    } else {
      membershipHaltedAccounts.clear();
      const allowed = simStrategyLimit();
      activeSimStrategies().slice(allowed).forEach(agent => {
        haltedAccounts.add(agent.account);
        membershipHaltedAccounts.add(agent.account);
        pauseAIAnalysis(agent);
      });
    }
    if (!hasCompute()) {
      accounts.forEach(id => { haltedAccounts.add(id); computeHaltedAccounts.add(id); });
      runningAgents.forEach(pauseAIAnalysis);
    } else {
      computeHaltedAccounts.clear();
    }
  }

  function setPlatformUser(next = {}) {
    if (next.membership != null) {
      const level = String(next.membership).toLowerCase();
      platformUser.membership = ['basic', 'pro'].includes(level) ? level : 'free';
    }
    if (next.computeBalance != null && Number.isFinite(Number(next.computeBalance))) {
      platformUser.computeBalance = Math.max(0, Number(next.computeBalance));
    }
    applyPlatformRestrictions();
    if (tradeOpen) renderTrade();
    if (curTab === 'factor') renderFactor();
    const state = hasCompute() ? `剩餘算力 ${computeBalanceLabel()}` : '算力已耗盡';
    toast(`平台狀態已更新：${membershipName()} · ${state}`, hasTradingMembership() && hasCompute() ? 'ai' : 'warn');
    return { ...platformUser, tradingEnabled: hasTradingMembership(), simStrategyLimit: simStrategyLimit() };
  }

  function toggleTrade(force) {
    const opening = force != null ? Boolean(force) : !tradeOpen;
    if (opening && !hasTradingMembership()) { showTradeMembershipRequired('交易模塊'); return; }
    const wasOpen = tradeOpen;
    tradeOpen = force != null ? force : !tradeOpen;
    const d = $('#tradeDrawer');
    if (tradeOpen) {
      if (!wasOpen) {
        tradeSymbol = cur;
        const rightPanelVisible = window.matchMedia('(max-width: 900px)').matches
          ? $('#app').classList.contains('right-overlay-open')
          : !$('#app').classList.contains('right-collapsed');
        if (rightPanelVisible) setRightPanelCollapsed(true, true);
      }
      renderTrade(); d.classList.add('on'); applyTradeDrawerHeight(); startPnlTick();
    } else {
      d.classList.remove('on'); d.style.height = '0px';
      if (rightPanelAutoCollapsed) setRightPanelCollapsed(false);
    }
  }

  function tradeDrawerBounds(d) {
    const available = d.parentElement.getBoundingClientRect().height;
    const minHeight = Math.min(360, Math.max(300, available * .42));
    const chartHeadHeight = $('#chartHead')?.getBoundingClientRect().height || 52;
    const bottomOffset = parseFloat(getComputedStyle(d).bottom) || 0;
    return { available, minHeight, maxHeight: Math.max(minHeight, available - chartHeadHeight - bottomOffset) };
  }

  function applyTradeDrawerHeight() {
    const d = $('#tradeDrawer');
    if (!d || !tradeOpen) return;
    const { available, minHeight, maxHeight } = tradeDrawerBounds(d);
    const height = Math.min(maxHeight, Math.max(minHeight, available * tradeDrawerRatio));
    d.style.height = `${Math.round(height)}px`;
    requestAnimationFrame(() => { drawStrategyEquity(); if (PandaChart.resize) PandaChart.resize(); });
  }

  function startTradeResize(event) {
    if (event.button !== 0) return;
    const d = $('#tradeDrawer'); if (!d) return;
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = d.getBoundingClientRect().height;
    const { available, minHeight, maxHeight } = tradeDrawerBounds(d);
    d.classList.add('resizing'); document.body.classList.add('trade-resizing');
    const move = e => {
      const height = Math.min(maxHeight, Math.max(minHeight, startHeight + startY - e.clientY));
      tradeDrawerRatio = height / available;
      d.style.height = `${Math.round(height)}px`;
      drawStrategyEquity();
      if (PandaChart.resize) PandaChart.resize();
    };
    const stop = () => {
      d.classList.remove('resizing'); document.body.classList.remove('trade-resizing');
      localStorage.setItem('tqx.tradeDrawerRatio.v2', tradeDrawerRatio.toFixed(4));
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); window.removeEventListener('pointercancel', stop);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop); window.addEventListener('pointercancel', stop);
  }

  function renderTrade() {
    const d = $('#tradeDrawer'); if (!d) return;
    const live = tradeMode === 'live';
    const acc = activeAcct();
    const hasAcct = !!acc;
    const accountStrategies = runningAgents.filter(a => a.account === acctId());
    const hasRunningStrategies = accountStrategies.length > 0;
    const halted = activeAccountHalted();
    const tp = acctPnl(), base = baseEquity();
    const tpPct = base ? (tp / base * 100) : 0;
    const simActive = activeSimStrategies().length;

    d.innerHTML = `<div class="trade-wrap">
      <div class="trade-resizer" onpointerdown="App.resizeTrade(event)" title="拖動調整交易面板高度"><i></i></div>
      <div class="trade-top ${live ? 'live-mode' : ''} ${halted ? 'halted' : ''}">
        <button class="mini-btn trade-collapse" onclick="App.closeTrade()" title="收起整個交易面板">${IC('caret', 12)} 收起</button>
        <div class="seg">
          <button class="${!live ? 'on' : ''}" onclick="App.tradeMode('sim')">模擬盤</button>
          <button class="${live ? 'on live' : ''}" onclick="App.tradeMode('live')">實盤</button>
        </div>
        <div class="platform-entitlement ${hasCompute() ? '' : 'depleted'}" title="會員與算力狀態由平台賬戶系統同步">
          <span class="member-level">${membershipName()}</span>
          <span id="platformComputeState">${IC('ai', 10)} ${hasCompute() ? `剩餘算力 ${computeBalanceLabel()}` : '算力已耗盡'}</span>
          <span>模擬策略 ${simActive}/${simStrategyLimit()}</span>
        </div>
        <div class="spacer" style="flex:1"></div>
        <div class="acct-stat ${hasAcct ? '' : 'no-account'}">
          <div><div class="lbl">${live ? '實盤' : '模擬'}賬戶權益 · ${hasAcct ? accountCurrency(acc) : '—'}</div><b id="acctEquity">${hasAcct ? fmtAccountMoney(base + tp, acc) : '—'}</b></div>
          <div><div class="lbl">今日盈虧 · 已按本位幣折算</div><b id="todayPnl" class="${tp >= 0 ? 'up-c' : 'down-c'}">${hasAcct ? fmtAccountMoney(tp, acc, true) + ' (' + (tp >= 0 ? '+' : '') + tpPct.toFixed(2) + '%)' : '—'}</b></div>
        </div>
        <div class="trade-risk-actions" aria-label="賬戶風控操作">
          <button class="kill ${halted ? 'on' : ''}" onclick="App.riskHalt()" title="暫停當前賬戶全部策略執行與新部署"><span class="ic">${IC(halted ? 'ok' : 'warn', 14)}</span>${halted ? '恢復本賬戶' : '停止本賬戶'}</button>
          <button class="btn danger" onclick="App.closeAll()" title="平掉當前賬戶全部可交易持倉"><span class="ic">${IC('clear', 14)}</span>平掉本賬戶</button>
        </div>
      </div>

      ${hasRunningStrategies ? renderStrategyEquityMonitor() : ''}
      <div class="trade-cols ${hasRunningStrategies ? 'with-strategy-monitor' : ''}">
        <div class="tcol position-col ${hasRunningStrategies ? 'has-runtime-log' : ''}">${hasRunningStrategies ? `<div class="position-main">${renderPositions()}</div>${renderStrategyRuntimeLogs()}` : renderPositions()}</div>
        <div class="tcol decision-col" id="acctCol">
          <div class="decision-account">${renderAccountCol()}</div>
          <div class="strategy-only-pane">${renderStrategyApplication()}</div>
        </div>
      </div>
    </div>`;
    d.classList.toggle('on', tradeOpen);
    if (hasRunningStrategies) requestAnimationFrame(drawStrategyEquity);
    renderTradingContext();
  }

  // 決策側欄：賬戶選擇保持緊湊，策略應用作為主要執行區域
  function renderAccountCol() {
    const sim = activeAcct();
    const atLimit = simAccounts.length >= 10;
    const bound = boundBrokers();
    const accountSection = tradeMode !== 'live' ? `<div class="tcol-h">交易賬戶 <span class="muted">${simAccounts.length}/10 個模擬賬戶</span></div>
        <div class="sim-account-tools">
          <select class="sim-account-select" onchange="App.selectSimAccount(this.value)">
            ${simAccounts.map(a => `<option value="${a.id}" ${a.id === activeSimAccount ? 'selected' : ''}>${a.name} · ${a.acct} · ${accountMarketLabel(a)} · ${accountCurrency(a)}</option>`).join('')}
          </select>
          <button class="mini-btn" onclick="App.adjustSimCash()">${IC('adjust', 11)} 出入金</button>
          <button class="mini-btn primary" ${atLimit ? 'disabled' : ''} onclick="App.addSimAccount()">＋ 添加</button>
          <button class="mini-btn sim-account-delete" ${simAccounts.length <= 1 ? 'disabled title="至少保留一個模擬賬戶"' : 'title="刪除當前模擬賬戶"'} onclick="App.deleteSimAccount()">${IC('clear', 11)} 刪除</button>
        </div>
        <div class="account-context-note">${IC('ok', 11)} ${sim.acct} · ${accountMarketLabel(sim)}權限 · 本位幣 ${accountCurrency(sim)}${accountMarketIds(sim).length > 1 ? ' · 跨市場盈虧自動折算' : ''}</div>` : `<div class="tcol-h">交易賬戶 <span class="muted">${bound.length} 個已綁定</span></div>
      <div class="live-account-tools">
        <select class="live-account-select ${activeBroker ? '' : 'is-empty'}" onchange="App.selectBroker(this.value)" ${bound.length ? '' : 'disabled'}>
          <option value="" ${activeBroker ? '' : 'selected'} disabled>${bound.length ? '選擇已綁定賬戶' : '暫無已綁定賬戶'}</option>
          ${bound.map(b => `<option value="${b.id}" ${activeBroker === b.id ? 'selected' : ''}>${b.name} · ${b.acct} · ${accountMarketLabel(b)} · ${accountCurrency(b)}</option>`).join('')}
        </select>
        <button class="mini-btn account-manage-btn" onclick="App.accountManager()">${IC('settings', 11)} 賬戶管理</button>
      </div>
      ${activeBroker ? (() => { const sync = reconciliationState[activeBroker] || { status: 'pending', last: '待對賬' }; return `<div class="live-account-summary"><span><i class="${sync.status}"></i>券商對賬${sync.status === 'matched' ? '一致' : '待確認'} · ${sync.last}</span><small>前往賬戶管理對賬</small></div>`; })() : `<div class="live-account-empty">請先選擇交易賬戶，持倉與策略將按賬戶隔離。</div>`}`;
    return accountSection;
  }

  function renderStrategyApplication() {
    const strategy = D.agents.find(a => a.id === selectedAgentId) || D.agents[0];
    const halted = activeAccountHalted();
    const running = runningAgents.filter(a => a.account === acctId());
    const blocked = deploymentBlockReason();
    const launchLabel = !hasCompute() ? '算力已耗盡' : simLimitReached() ? `已達 ${simStrategyLimit()} 個上限` : halted ? '已停止' : '部署啟動';
    const deployForm = `<div class="strategy-deploy-form">
      <div class="strategy-deploy-primary"><select id="agentSel" class="agent-sel strategy-select" onchange="App.selectStrategy(this.value)">${D.agents.map(a => `<option value="${a.id}" ${a.id === strategy.id ? 'selected' : ''}>${a.name}</option>`).join('')}</select>
      <button class="btn ai strategy-launch" ${blocked ? 'disabled' : ''} onclick="App.launchAgent()" title="${blocked || '啟動策略後持續消耗平台算力'}">${IC('ai', 13)} ${launchLabel}</button></div>
      <div class="strategy-compact-meta"><span>適用市場 <b>${strategy.market}</b></span><span>歷史勝率 <b>${strategy.winRate}%</b></span><span>風險 ${strategy.risk}</span></div>
      <div class="strategy-validation"><span>${IC('ok', 11)} 樣本外已通過</span><span>風控已校驗</span><span>數據更新 今日 09:20</span></div>
      ${blocked ? `<div class="strategy-access-note ${!hasCompute() ? 'danger' : ''}">${IC(!hasTradingMembership() ? 'lock' : 'info', 11)} <span>${blocked}</span>${!hasTradingMembership() ? '<button onclick="App.subscribeMembership()">查看會員權益</button>' : ''}</div>` : ''}
    </div>`;
    if (running.length) return `<section class="strategy-application running-first">
      <div class="strategy-application-head">
        <div><span class="strategy-icon">${IC('charttype', 14)}</span><span><b>運行中策略</b><small>${running.filter(a => a.alert).length ? `${running.filter(a => a.alert).length} 個異常需要處理` : '當前賬戶運行正常'}</small></span></div>
        <button class="strategy-library-link" onclick="App.open('agentLib')">工作流策略庫 →</button>
      </div>
      <div class="agent-running" id="agentRunning">${renderRunningAgents()}</div>
    </section>`;
    return `<section class="strategy-application">
      <div class="strategy-application-head">
        <div><span class="strategy-icon">${IC('ai', 14)}</span><span><b>策略應用</b><small>選擇工作流策略並部署</small></span></div>
        <button class="strategy-library-link" onclick="App.open('agentLib')">工作流策略庫 →</button>
      </div>
      ${deployForm}
    </section>`;
  }

  function selectStrategy(id) {
    if (!D.agents.some(a => a.id === id)) return;
    selectedAgentId = id;
    pendingStrategyId = null;
    renderTrade();
    syncAgentMarkers();
  }
  function selectSimAccount(id) {
    if (!simAccountById(id)) return;
    activeSimAccount = id;
    renderTrade(); syncAgentMarkers();
    toast(`已切換到「${activeAcct().name}」，持倉與策略已同步更新`);
  }

  function openAddSimAccount() {
    if (simAccounts.length >= 10) { toast('最多只能添加 10 個模擬賬戶', 'warn'); return; }
    const next = simAccounts.length + 1;
    modal(IC('plus', 17) + ' 添加模擬賬戶', `
      <div class="field"><label>賬戶名稱</label><input id="simAcctName" value="模擬賬戶 ${next}" maxlength="20"></div>
      <div class="field-row sim-account-create-fields"><div class="field"><label>可交易市場</label><select id="simAcctMarkets"><option value="us,hk">港美股</option><option value="us">美股</option><option value="hk">港股</option></select></div><div class="field"><label>賬戶本位幣</label><select id="simAcctCurrency"><option value="USD">USD · 美元</option><option value="HKD">HKD · 港元</option></select></div><div class="field"><label>初始資金</label><input id="simAcctEquity" type="number" min="1000" step="1000" value="100000"></div></div>
      <div class="card" style="margin-top:12px"><p class="muted" style="font-size:11.5px;line-height:1.6">可交易市場決定該賬戶能部署哪些策略；部署時只顯示「策略支持市場 × 賬戶市場權限」的交集。策略的標的範圍由策略自身定義。新賬戶初始為空倉，持倉、策略訂單與運行狀態均獨立記錄。當前已創建 ${simAccounts.length}/10 個。</p></div>`,
      [{ t: '取消' }, { t: '創建並切換', cls: 'primary', onclick: 'App.confirmAddSimAccount()' }]);
  }

  function confirmAddSimAccount() {
    if (simAccounts.length >= 10) { closeModal(); toast('最多只能添加 10 個模擬賬戶', 'warn'); return; }
    const nameInput = $('#simAcctName');
    const equityInput = $('#simAcctEquity');
    const currency = ($('#simAcctCurrency') || {}).value === 'HKD' ? 'HKD' : 'USD';
    const markets = String(($('#simAcctMarkets') || {}).value || 'us,hk').split(',').filter(market => ['us', 'hk'].includes(market));
    const name = nameInput ? nameInput.value.trim() : '';
    const equity = Number(equityInput ? equityInput.value : 0);
    if (!name) { toast('請輸入模擬賬戶名稱', 'warn'); return; }
    if (!Number.isFinite(equity) || equity < 1000) { toast(`初始資金不能低於 1,000 ${currency}`, 'warn'); return; }
    simAccountSeq += 1;
    const id = 'paper' + simAccountSeq;
    const account = { id, name, acct: 'SIM-' + String(simAccountSeq).padStart(4, '0'), currency, markets: markets.length ? markets : ['us'], equity: Math.round(equity * 100) };
    simAccounts.push(account);
    positionBook[id] = [];
    accountRiskBudgets[id] = { usage: 75, strategyRisk: 2, stress: 8 };
    activeSimAccount = id;
    closeModal(); renderTrade(); syncAgentMarkers();
    toast(`已創建並切換到「${name}」· ${accountMarketLabel(account)} · ${simAccounts.length}/10 個模擬賬戶`);
  }

  function requestDeleteSimAccount() {
    const account = simAccountById(activeSimAccount); if (!account) return;
    if (simAccounts.length <= 1) { toast('至少需要保留一個模擬賬戶', 'warn'); return; }
    const strategies = runningAgents.filter(agent => agent.account === account.id);
    const positions = positionBook[account.id] || [];
    const orders = orderRecords.filter(order => order.account === account.id);
    const openOrders = orders.filter(order => ['pending', 'partial'].includes(order.status));
    modal(IC('warn', 17) + ' 刪除模擬賬戶', `
      <div class="event-context-banner alert"><span>${IC('warn', 15)}</span><div><b>將永久刪除「${account.name}」</b><small>${account.acct} · ${accountMarketLabel(account)} · 本位幣 ${accountCurrency(account)}；此操作不可撤銷。</small></div><em>高風險操作</em></div>
      <div class="order-detail-summary sim-delete-impact"><div><span>運行 / 暫停策略</span><b>${strategies.length} 個</b></div><div><span>持倉標的</span><b>${positions.length} 個</b></div><div><span>全部委託記錄</span><b>${orders.length} 筆</b></div><div><span>未完成委託</span><b class="${openOrders.length ? 'warn-c' : ''}">${openOrders.length} 筆</b></div></div>
      <div class="risk-impact-preserved"><b>${IC('ok', 11)} 保留範圍</b><span>其他 ${simAccounts.length - 1} 個模擬賬戶</span><span>全部實盤賬戶</span><span>策略庫與策略定義</span></div>
      <div class="hint">刪除後將停止該賬戶策略，清除其持倉、委託、成交、預警、運行日誌和權益記錄；不會向市場提交平倉訂單。</div>`,
      [{ t: '取消' }, { t: '確認刪除賬戶', cls: 'danger', onclick: 'App.confirmDeleteSimAccount()' }]);
  }

  function confirmDeleteSimAccount() {
    const account = simAccountById(activeSimAccount); if (!account) { closeModal(); return; }
    if (simAccounts.length <= 1) { closeModal(); toast('至少需要保留一個模擬賬戶', 'warn'); return; }
    const accountId = account.id;
    const index = simAccounts.findIndex(item => item.id === accountId);
    const agentUids = new Set(runningAgents.filter(agent => agent.account === accountId).map(agent => agent.uid));
    const removeWhere = (list, predicate) => {
      for (let i = list.length - 1; i >= 0; i -= 1) if (predicate(list[i])) list.splice(i, 1);
    };

    runningAgents = runningAgents.filter(agent => agent.account !== accountId);
    tradeEvents = tradeEvents.filter(event => event.account !== accountId && !agentUids.has(event.agentUid));
    strategyHistoryTradeMarkers = strategyHistoryTradeMarkers.filter(marker => !agentUids.has(marker.agentUid));
    alertRules = alertRules.filter(rule => rule.account !== accountId && !agentUids.has(rule.agentUid));
    alertMessages = alertMessages.filter(message => message.account !== accountId && !agentUids.has(message.agentUid));
    removeWhere(orderRecords, order => order.account === accountId || agentUids.has(order.agentUid));
    removeWhere(auditRecords, record => record.account === accountId);
    removeWhere(strategyRuntimeLogs, log => log.account === accountId || agentUids.has(log.agentUid));
    agentUids.forEach(uid => {
      delete reviewSymbolByAgent[uid];
      delete strategyAnalysisEvents[uid];
    });
    delete positionBook[accountId];
    delete accountRiskBudgets[accountId];
    delete accountEquitySeries[accountId];
    haltedAccounts.delete(accountId);
    computeHaltedAccounts.delete(accountId);
    membershipHaltedAccounts.delete(accountId);
    simAccounts.splice(index, 1);
    activeSimAccount = simAccounts[Math.min(index, simAccounts.length - 1)].id;
    if (agentUids.has(selectedReviewAgentUid)) selectedReviewAgentUid = null;
    if (agentUids.has(focusedReviewAgentUid)) focusedReviewAgentUid = null;
    if (selectedTradeContext && (selectedTradeContext.account === accountId || agentUids.has(selectedTradeContext.agentUid))) selectedTradeContext = null;

    closeModal();
    renderTrade();
    syncAgentMarkers();
    if (curTab === 'factor') renderFactor();
    toast(`已刪除「${account.name}」，已切換到「${activeAcct().name}」`, 'warn');
  }

  function openSimCashAdjustment() {
    const account = simAccountById(activeSimAccount); if (!account) return;
    simCashSide = 'deposit';
    modal(IC('adjust', 17) + ' 模擬賬戶出入金', `
      <div class="cash-account-head">
        <div><span>當前賬戶</span><b>${account.name} · ${account.acct}</b></div>
        <div><span>當前餘額 · ${accountCurrency(account)}</span><b>${fmtAccountMoney(account.equity, account)}</b></div>
      </div>
      <div class="field"><label>調整類型</label><div class="seg sim-cash-seg">
        <button class="on" data-cash-side="deposit" onclick="App.simCashSide('deposit')">入金</button>
        <button data-cash-side="withdraw" onclick="App.simCashSide('withdraw')">出金</button>
      </div></div>
      <div class="field"><label>金額（${accountCurrency(account)}）</label><input id="simCashAmount" type="number" min="1" step="100" value="10000" oninput="App.previewSimCash()"></div>
      <div class="cash-preview">
        <span>調整後餘額</span><b id="simCashPreview">${fmtAccountMoney(account.equity + 1000000, account)}</b>
      </div>
      <div class="hint" style="margin-top:9px">僅調整當前模擬賬戶餘額；持倉、成交記錄與策略狀態保持不變。</div>`,
      [{ t: '取消' }, { t: '確認入金', cls: 'primary', onclick: 'App.confirmSimCash()' }]);
  }

  function setSimCashSide(side) {
    simCashSide = side === 'withdraw' ? 'withdraw' : 'deposit';
    $$('.sim-cash-seg button').forEach(b => b.classList.toggle('on', b.dataset.cashSide === simCashSide));
    const confirm = $$('#modal .modal-foot .btn').at(-1);
    if (confirm) { confirm.textContent = simCashSide === 'deposit' ? '確認入金' : '確認出金'; confirm.className = 'btn ' + (simCashSide === 'deposit' ? 'primary' : 'danger'); }
    previewSimCash();
  }

  function previewSimCash() {
    const account = simAccountById(activeSimAccount); if (!account) return;
    const input = $('#simCashAmount');
    const amount = Number(input ? input.value : 0);
    const delta = Number.isFinite(amount) ? Math.round(amount * 100) * (simCashSide === 'deposit' ? 1 : -1) : 0;
    const next = account.equity + delta;
    const preview = $('#simCashPreview');
    if (preview) { preview.textContent = next >= 0 ? fmtAccountMoney(next, account) : '餘額不足'; preview.className = next >= 0 ? '' : 'down-c'; }
  }

  function confirmSimCash() {
    const account = simAccountById(activeSimAccount); if (!account) return;
    const input = $('#simCashAmount');
    const amount = Number(input ? input.value : 0);
    if (!Number.isFinite(amount) || amount <= 0) { toast('請輸入有效的出入金金額', 'warn'); return; }
    const cents = Math.round(amount * 100);
    if (simCashSide === 'withdraw' && cents > account.equity) { toast('出金金額不能超過當前賬戶餘額', 'warn'); return; }
    account.equity += simCashSide === 'deposit' ? cents : -cents;
    recordAccountEquity(account.id);
    const action = simCashSide === 'deposit' ? '入金' : '出金';
    logAudit('資金調整', `${account.name} 已${action}`, `${action} ${fmtAccountMoney(cents, account)} · 調整後餘額 ${fmtAccountMoney(account.equity, account)}`, account.id);
    closeModal(); renderTrade();
    toast(`${account.name} 已${action} ${fmtAccountMoney(cents, account)} · 當前餘額 ${fmtAccountMoney(account.equity, account)}`);
  }

  function logAudit(type, title, detail, account = acctId()) {
    auditRecords.unshift({ account, time: '剛剛', type, title, detail });
    if (auditRecords.length > 80) auditRecords.length = 80;
  }

  const runtimeTime = () => new Date().toLocaleTimeString('zh-HK', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const accountByAnyId = id => simAccountById(id) || brokerById(id);
  function accountPnlById(id) {
    const account = accountByAnyId(id); if (!account) return 0;
    const positionPnlTotal = (positionBook[id] || []).reduce((sum, p) => sum + valueInAccountCurrency(positionPnl(p), p.sym, account), 0);
    const strategyPnlTotal = runningAgents.filter(a => a.account === id).reduce((sum, a) => sum + valueInAccountCurrency(a.pnl, a.sym, account), 0);
    return positionPnlTotal + strategyPnlTotal;
  }
  function accountEquityById(id) {
    const account = accountByAnyId(id);
    return account ? account.equity + accountPnlById(id) : 0;
  }
  function ensureAccountEquitySeries(id) {
    if (accountEquitySeries[id]) return accountEquitySeries[id];
    const account = accountByAnyId(id);
    const base = account ? account.equity + accountPnlById(id) : 10000000;
    const seed = [...String(id)].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    const endWave = Math.sin((47 + seed) * .46) * .006 + Math.cos((47 + seed) * .19) * .004;
    const history = Array.from({ length: 48 }, (_, i) => {
      const progress = i / 47;
      const wave = Math.sin((i + seed) * .46) * .006 + Math.cos((i + seed) * .19) * .004;
      return Math.round(base * (.945 + progress * .055 + wave - endWave * progress));
    });
    accountEquitySeries[id] = {
      dynamic: [{ value: base, label: '啟動' }, { value: base, label: runtimeTime() }],
      history: history.map((value, i) => ({ value, label: i % 8 === 0 ? `T-${47 - i}` : '' })),
    };
    return accountEquitySeries[id];
  }
  function recordAccountEquity(id) {
    if (!id || !accountByAnyId(id)) return;
    const series = ensureAccountEquitySeries(id).dynamic;
    series.push({ value: accountEquityById(id), label: runtimeTime() });
    if (series.length > 80) series.splice(0, series.length - 80);
  }
  function logStrategyRuntime(level, title, detail, account, agentUid) {
    const normalizedLevel = ['warn', 'error'].includes(level) ? level : 'info';
    strategyRuntimeLogs.unshift({
      id: 'runtime_' + (++runtimeLogSeq), level: normalizedLevel, title, detail,
      account: account || acctId(), agentUid: agentUid || null, time: runtimeTime(),
    });
    if (strategyRuntimeLogs.length > 120) strategyRuntimeLogs.length = 120;
    if (tradeOpen && (account || acctId()) === acctId() && normalizedLevel !== 'info') strategyLogFilter = normalizedLevel;
    refreshStrategyRuntimeLogs();
  }
  function setStrategyEquityView(view) {
    strategyEquityView = view === 'history' ? 'history' : 'dynamic';
    renderTrade();
  }
  function setStrategyLogFilter(filter) {
    strategyLogFilter = ['info', 'warn', 'error'].includes(filter) ? filter : 'all';
    refreshStrategyRuntimeLogs();
  }
  function toggleStrategyRuntimeLogs() {
    strategyRuntimeCollapsed = !strategyRuntimeCollapsed;
    refreshStrategyRuntimeLogs();
  }
  function runtimeLogListHtml() {
    const account = acctId();
    const list = strategyRuntimeLogs.filter(log => log.account === account && (strategyLogFilter === 'all' || log.level === strategyLogFilter));
    if (!list.length) return `<div class="strategy-runtime-empty">${IC('history', 16)}<span>當前篩選下暫無記錄</span></div>`;
    return list.slice(0, 8).map(log => `<div class="strategy-runtime-row ${log.level} ${log.agentUid ? 'clickable' : ''}" ${log.agentUid ? `onclick="App.locateRuntimeLog('${log.id}')" title="定位到策略與圖表"` : ''}>
      <time>${log.time}</time><span class="runtime-level">${log.level === 'warn' ? 'WARN' : log.level === 'error' ? 'ERROR' : 'INFO'}</span>
      <div><b>${log.title}</b><small>${log.detail}</small></div>
    </div>`).join('');
  }
  function renderStrategyRuntimeLogs() {
    const accountLogs = strategyRuntimeLogs.filter(log => log.account === acctId());
    const count = level => accountLogs.filter(log => log.level === level).length;
    const anomalyCount = count('warn') + count('error');
    const tab = (id, label, n) => `<button class="${strategyLogFilter === id ? 'on' : ''} ${id}" onclick="App.strategyLogFilter('${id}')">${label}<b>${n}</b></button>`;
    return `<section class="strategy-runtime-panel ${strategyRuntimeCollapsed ? 'collapsed' : ''}" id="strategyRuntimePanel">
      <header class="${anomalyCount ? 'has-anomaly' : ''}"><div><b>策略運行日誌</b><small>${anomalyCount ? `${anomalyCount} 個異常需要處理` : '當前賬戶 · 最新 8 條'}</small></div><div class="runtime-head-actions"><span class="runtime-live"><i></i>${anomalyCount ? '需處理' : '實時'}</span><button onclick="App.toggleStrategyLogs()" aria-expanded="${!strategyRuntimeCollapsed}" title="${strategyRuntimeCollapsed ? '展開策略運行日誌' : '收起策略運行日誌'}"><span>${strategyRuntimeCollapsed ? '展開' : '收起'}</span>${IC('caret', 12)}</button></div></header>
      ${strategyRuntimeCollapsed ? '' : `<div class="strategy-runtime-tabs">${tab('all', '全部', accountLogs.length)}${tab('info', '日誌', count('info'))}${tab('warn', '預警', count('warn'))}${tab('error', '報錯', count('error'))}</div>
      <div class="strategy-runtime-list" id="strategyRuntimeList">${runtimeLogListHtml()}</div>`}
    </section>`;
  }
  function refreshStrategyRuntimeLogs() {
    const panel = $('#strategyRuntimePanel');
    if (panel) panel.outerHTML = renderStrategyRuntimeLogs();
  }
  function locateRuntimeLog(id) {
    const log = strategyRuntimeLogs.find(item => item.id === id); if (!log) return;
    if (!log.agentUid) return;
    const agent = runningAgents.find(item => item.uid === log.agentUid);
    const completed = tradeEvents.find(item => item.agentUid === log.agentUid);
    if (!agent && !completed) return;
    openTradeMarkerDetail(agent ? 'entry_' + agent.uid : completed.uid, { type: log.level === 'info' ? '運行日誌' : '運行異常', title: log.title, detail: log.detail, barIndex: agent ? agent.barIndex : completed.barIndex });
  }
  function equityDrawdown(points) {
    let peak = points.length ? points[0].value : 0;
    let max = 0;
    points.forEach(p => { peak = Math.max(peak, p.value); if (peak) max = Math.max(max, (peak - p.value) / peak * 100); });
    return max;
  }
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const equityViewportKey = (id, view = strategyEquityView) => `${id}:${view}`;
  function equityViewport(points, id, view = strategyEquityView) {
    const state = strategyEquityViewports[equityViewportKey(id, view)];
    if (!state || state.size == null || state.size >= points.length) return { start: 0, end: points.length - 1, size: points.length };
    const minSize = Math.min(points.length, view === 'history' ? 8 : 2);
    const size = clamp(Math.round(state.size), minSize, points.length);
    const end = clamp(points.length - 1 - Math.max(0, state.endOffset || 0), size - 1, points.length - 1);
    return { start: end - size + 1, end, size };
  }
  function equityRangeLabel(points, range, view = strategyEquityView) {
    if (range.start === 0 && range.end === points.length - 1) return view === 'history' ? `近 ${points.length} 個交易日` : '賬戶實時權益';
    const label = index => points[index].label || (view === 'history' ? `T-${points.length - 1 - index}` : String(index + 1));
    return `${label(range.start)} 至 ${label(range.end)}`;
  }
  function setEquityViewport(id, points, size, end) {
    strategyEquityViewports[equityViewportKey(id)] = {
      size: clamp(Math.round(size), Math.min(points.length, strategyEquityView === 'history' ? 8 : 2), points.length),
      endOffset: Math.max(0, points.length - 1 - Math.round(end)),
    };
  }
  function bindStrategyEquityInteractions(canvas) {
    if (canvas.dataset.rangeBound === 'true') return;
    canvas.dataset.rangeBound = 'true';
    canvas.addEventListener('wheel', event => {
      const id = acctId();
      if (!id) return;
      const points = ensureAccountEquitySeries(id)[strategyEquityView];
      if (points.length < 3) return;
      event.preventDefault();
      const range = equityViewport(points, id);
      const minSize = Math.min(points.length, strategyEquityView === 'history' ? 8 : 2);
      const nextSize = clamp(Math.round(range.size * (event.deltaY < 0 ? .8 : 1.25)), minSize, points.length);
      if (nextSize === range.size) return;
      const rect = canvas.getBoundingClientRect();
      const anchor = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const anchorIndex = range.start + anchor * Math.max(0, range.size - 1);
      const nextStart = clamp(Math.round(anchorIndex - anchor * Math.max(0, nextSize - 1)), 0, points.length - nextSize);
      setEquityViewport(id, points, nextSize, nextStart + nextSize - 1);
      drawStrategyEquity();
    }, { passive: false });
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      const id = acctId();
      if (!id) return;
      const points = ensureAccountEquitySeries(id)[strategyEquityView];
      const range = equityViewport(points, id);
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('dragging');
      canvas._equityDrag = { id, view: strategyEquityView, x: event.clientX, range, length: points.length };
    });
    canvas.addEventListener('pointermove', event => {
      const drag = canvas._equityDrag;
      if (!drag || drag.view !== strategyEquityView || drag.id !== acctId()) return;
      const points = ensureAccountEquitySeries(drag.id)[drag.view];
      if (points.length !== drag.length || drag.range.size >= points.length) return;
      const width = Math.max(1, canvas.getBoundingClientRect().width - 20);
      const shift = Math.round((drag.x - event.clientX) / width * drag.range.size);
      const start = clamp(drag.range.start + shift, 0, points.length - drag.range.size);
      setEquityViewport(drag.id, points, drag.range.size, start + drag.range.size - 1);
      drawStrategyEquity();
    });
    canvas.addEventListener('pointermove', event => {
      if (canvas._equityDrag) { canvas._equityHoverX = null; return; }
      const rect = canvas.getBoundingClientRect();
      canvas._equityHoverX = clamp(event.clientX - rect.left, 10, Math.max(10, rect.width - 10));
      drawStrategyEquity();
    });
    canvas.addEventListener('pointerleave', () => { canvas._equityHoverX = null; drawStrategyEquity(); });
    const stopDrag = event => {
      if (!canvas._equityDrag) return;
      canvas._equityDrag = null;
      canvas.classList.remove('dragging');
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    canvas.addEventListener('pointerup', stopDrag);
    canvas.addEventListener('pointercancel', stopDrag);
    canvas.addEventListener('dblclick', () => {
      const id = acctId();
      if (!id) return;
      delete strategyEquityViewports[equityViewportKey(id)];
      drawStrategyEquity();
    });
  }
  function renderStrategyEquityMonitor() {
    const id = acctId();
    const account = activeAcct();
    const strategies = runningAgents.filter(a => a.account === id);
    const state = ensureAccountEquitySeries(id);
    const current = accountEquityById(id);
    const pnl = accountPnlById(id);
    const drawdown = equityDrawdown(state[strategyEquityView]);
    return `<section class="strategy-equity-monitor">
      <div class="strategy-equity-head">
        <div class="strategy-equity-tabs"><button class="${strategyEquityView === 'dynamic' ? 'on' : ''}" onclick="App.strategyEquityView('dynamic')">動態權益</button><button class="${strategyEquityView === 'history' ? 'on' : ''}" onclick="App.strategyEquityView('history')">歷史權益</button></div>
        <span class="equity-scope">${account ? account.name : '當前賬戶'} · ${strategies.length} 個策略運行中</span>
      </div>
      <div class="strategy-equity-body">
        <div class="strategy-equity-chart"><canvas id="strategyEquityCanvas" title="滾輪縮放，拖動平移，雙擊重置"></canvas><div class="equity-hover-card" id="equityHoverCard"></div><div class="equity-chart-legend"><span><i class="equity-line"></i><b id="equityRangeLabel">${strategyEquityView === 'dynamic' ? '賬戶實時權益' : '近 48 個交易日'}</b></span><small>${tradeMode === 'live' ? '券商回報' : '模擬撮合'} · USD</small></div></div>
        <div class="strategy-equity-metrics">
          <div><span>當前權益 · ${accountCurrency(activeAcct())}</span><b id="strategyCurrentEquity">${fmtAccountMoney(current)}</b></div>
          <div><span>累計盈虧 · 本位幣折算</span><b id="strategyEquityPnl" class="${pnl >= 0 ? 'up-c' : 'down-c'}">${fmtAccountMoney(pnl, activeAcct(), true)}</b></div>
          <div><span>最大回撤</span><b id="strategyEquityDrawdown" class="${drawdown > 3 ? 'down-c' : ''}">${drawdown ? '-' : ''}${drawdown.toFixed(2)}%</b></div>
          <div><span>運行環境</span><b class="${tradeMode === 'live' ? 'live-env' : 'up-c'}">${tradeMode === 'live' ? '實盤資金' : '模擬盤'}</b></div>
        </div>
      </div>
    </section>`;
  }
  function drawStrategyEquity() {
    const canvas = $('#strategyEquityCanvas');
    const id = acctId();
    if (!canvas || !id) return;
    const allPoints = ensureAccountEquitySeries(id)[strategyEquityView];
    if (!allPoints.length) return;
    bindStrategyEquityInteractions(canvas);
    const range = equityViewport(allPoints, id);
    const points = allPoints.slice(range.start, range.end + 1);
    const rangeLabel = $('#equityRangeLabel');
    if (rangeLabel) rangeLabel.textContent = equityRangeLabel(allPoints, range);
    const drawdown = equityDrawdown(points);
    const drawdownEl = $('#strategyEquityDrawdown');
    if (drawdownEl) { drawdownEl.textContent = `${drawdown ? '-' : ''}${drawdown.toFixed(2)}%`; drawdownEl.className = drawdown > 3 ? 'down-c' : ''; }
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width, h = rect.height, pad = { l: 10, r: 10, t: 10, b: 18 };
    const values = points.map(p => p.value); let lo = Math.min(...values), hi = Math.max(...values);
    const gap = Math.max((hi - lo) * .18, Math.max(1, hi) * .002); lo -= gap; hi += gap;
    const x = i => pad.l + i / Math.max(1, points.length - 1) * (w - pad.l - pad.r);
    const y = value => pad.t + (hi - value) / Math.max(1, hi - lo) * (h - pad.t - pad.b);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(94,110,130,.22)'; ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) { const gy = pad.t + i / 3 * (h - pad.t - pad.b); ctx.beginPath(); ctx.moveTo(pad.l, gy); ctx.lineTo(w - pad.r, gy); ctx.stroke(); }
    const gradient = ctx.createLinearGradient(0, pad.t, 0, h - pad.b); gradient.addColorStop(0, 'rgba(123,108,246,.28)'); gradient.addColorStop(1, 'rgba(123,108,246,0)');
    ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(x(i), y(p.value)) : ctx.moveTo(x(i), y(p.value)));
    ctx.lineTo(x(points.length - 1), h - pad.b); ctx.lineTo(x(0), h - pad.b); ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
    ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(x(i), y(p.value)) : ctx.moveTo(x(i), y(p.value)));
    ctx.strokeStyle = '#7b6cf6'; ctx.lineWidth = 2; ctx.stroke();
    const last = points[points.length - 1]; ctx.fillStyle = '#4fb477'; ctx.beginPath(); ctx.arc(x(points.length - 1), y(last.value), 3.2, 0, Math.PI * 2); ctx.fill();
    const hoverCard = $('#equityHoverCard');
    if (Number.isFinite(canvas._equityHoverX)) {
      const hoverIndex = clamp(Math.round((canvas._equityHoverX - pad.l) / Math.max(1, w - pad.l - pad.r) * Math.max(0, points.length - 1)), 0, points.length - 1);
      const hoverPoint = points[hoverIndex]; const hx = x(hoverIndex), hy = y(hoverPoint.value);
      ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(148,163,184,.55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, h - pad.b); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#0a1019'; ctx.beginPath(); ctx.arc(hx, hy, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#4fb477'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(hx, hy, 3.5, 0, Math.PI * 2); ctx.stroke();
      if (hoverCard) {
        const first = points[0].value; const change = first ? (hoverPoint.value / first - 1) * 100 : 0;
        const peak = Math.max(...points.slice(0, hoverIndex + 1).map(p => p.value)); const dd = peak ? (hoverPoint.value / peak - 1) * 100 : 0;
        const absoluteIndex = range.start + hoverIndex;
        const label = allPoints[absoluteIndex].label || (strategyEquityView === 'history' ? `T-${allPoints.length - 1 - absoluteIndex}` : String(absoluteIndex + 1));
        hoverCard.innerHTML = `<b>${label}</b><span>權益 ${fmtAccountMoney(hoverPoint.value)}</span><span class="${change >= 0 ? 'up-c' : 'down-c'}">區間 ${change >= 0 ? '+' : ''}${change.toFixed(2)}%</span><span class="${dd < 0 ? 'down-c' : ''}">回撤 ${dd.toFixed(2)}%</span>`;
        hoverCard.style.left = hx > w * .58 ? '10px' : `${Math.min(w - 178, hx + 10)}px`;
        hoverCard.classList.add('on');
      }
    } else if (hoverCard) hoverCard.classList.remove('on');
    const pointLabel = index => allPoints[index].label || (strategyEquityView === 'history' ? `T-${allPoints.length - 1 - index}` : String(index + 1));
    ctx.fillStyle = '#5e6e82'; ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'left'; ctx.fillText((hi / 100).toLocaleString('en-US', { maximumFractionDigits: 0 }), pad.l, 9); ctx.fillText(pointLabel(range.start), pad.l, h - 4);
    ctx.textAlign = 'right'; ctx.fillText(pointLabel(range.end), w - pad.r, h - 4);
  }
  function refreshStrategyEquityMonitor() {
    const current = $('#strategyCurrentEquity'); if (!current) return;
    const id = acctId(); const state = ensureAccountEquitySeries(id); const pnl = accountPnlById(id); const drawdown = equityDrawdown(state[strategyEquityView]);
    const account = accountByAnyId(id);
    current.textContent = fmtAccountMoney(accountEquityById(id), account);
    const pnlEl = $('#strategyEquityPnl'); if (pnlEl) { pnlEl.textContent = fmtAccountMoney(pnl, account, true); pnlEl.className = pnl >= 0 ? 'up-c' : 'down-c'; }
    const ddEl = $('#strategyEquityDrawdown'); if (ddEl) { ddEl.textContent = `${drawdown ? '-' : ''}${drawdown.toFixed(2)}%`; ddEl.className = drawdown > 3 ? 'down-c' : ''; }
    drawStrategyEquity();
  }

  function activeRiskSnapshot() {
    const acc = activeAcct();
    const positions = positionsForAccount();
    const equity = acc ? acc.equity + accountPnlById(acc.id) : 0;
    const rows = positions.map(p => {
      const s = D.symbolMap[p.sym];
      const localValue = s ? Math.round(s.last * p.qty * 100) : 0;
      return { ...p, marketValue: valueInAccountCurrency(localValue, p.sym, acc), market: s ? s.mkt : 'us' };
    });
    runningAgents.filter(a => a.account === acctId()).forEach(a => rows.push({ sym: a.sym, marketValue: Math.max(0, valueInAccountCurrency(a.cost + a.pnl, a.sym, acc)), market: (D.symbolMap[a.sym] || {}).mkt || 'us', strategy: a.name }));
    const exposure = rows.reduce((sum, p) => sum + p.marketValue, 0);
    const top = rows.slice().sort((a, b) => b.marketValue - a.marketValue)[0];
    return {
      equity, exposure, rows,
      exposurePct: equity ? exposure / equity * 100 : 0,
      concentration: exposure && top ? top.marketValue / exposure * 100 : 0,
      topSymbol: top ? top.sym : '—',
      estimatedLoss: rows.reduce((sum, p) => sum + Math.round(p.marketValue * .05), 0),
    };
  }

  function setPositionView(view) {
    if (!['positions', 'entrusts', 'orders', 'audit'].includes(view)) return;
    positionView = view;
    renderTrade();
  }

  const orderStatus = status => ({ filled: '全部成交', partial: '部分成交', pending: '待成交', canceled: '已撤單', rejected: '已拒絕' }[status] || status);

  function renderOrderBook() {
    const list = orderRecords.filter(o => o.account === acctId());
    if (!list.length) return `<div class="trade-view-empty explicit-state">${IC('history', 22)}<span><b>該賬戶暫無訂單或成交</b><small>策略產生委託後，會在這裡顯示提交、拒絕、部分成交與成交回報。</small></span></div>`;
    return `<div class="order-table-wrap"><table class="order-table">
      <thead><tr><th>訂單 / 時間</th><th>標的 / 方向</th><th>類型</th><th>委託 / 成交</th><th>價格</th><th>狀態</th><th></th></tr></thead>
      <tbody>${list.map(o => { const market = symbolMarketProfile(o.sym); return `<tr>
        <td><b>${o.id}</b><small>${o.time} · ${o.source}</small></td><td><b>${o.sym} <i class="market-mini ${market.market}">${market.label}</i></b> <span class="position-side ${o.side === 'buy' ? 'buy' : 'sell'}">${o.side === 'buy' ? '買入' : '賣出'}</span></td>
        <td>${o.type}<small>${market.exchange} · ${market.phase}</small></td><td>${quantityLabel(o.sym, o.qty, true)} / ${quantityLabel(o.sym, o.filled, true)}${market.market === 'hk' ? `<small>${(o.qty / market.boardLot).toFixed(1).replace('.0', '')} 手</small>` : ''}</td><td>${Number(o.price).toFixed(2)}<small>${market.currency}</small></td>
        <td><span class="order-status ${o.status}">${orderStatus(o.status)}</span></td>
        <td class="order-actions"><button class="mini-btn" onclick="App.orderDetail('${o.id}')">詳情</button>${['pending', 'partial'].includes(o.status) ? `<button class="mini-btn danger-lite" onclick="App.cancelOrder('${o.id}')">撤單</button>` : ''}</td>
      </tr>`; }).join('')}</tbody>
    </table></div>`;
  }

  function renderEntrustBook() {
    const account = activeAcct();
    const list = orderRecords.filter(order => order.account === acctId() && ['pending', 'partial'].includes(order.status));
    if (!list.length) return `<div class="trade-view-empty explicit-state">${IC('history', 22)}<span><b>當前沒有活動委託</b><small>待成交和部分成交的掛單會持续显示在这里；成交、撤单或拒绝后移入订单记录。</small></span></div>`;
    const remainingQty = list.reduce((sum, order) => sum + Math.max(0, Number(order.qty) - Number(order.filled)), 0);
    const pendingValue = list.reduce((sum, order) => {
      const localValue = Math.round(Math.max(0, Number(order.qty) - Number(order.filled)) * Number(order.price) * 100);
      return sum + valueInAccountCurrency(localValue, order.sym, account);
    }, 0);
    const buyCount = list.filter(order => order.side === 'buy').length;
    const sellCount = list.length - buyCount;
    const rows = list.map(order => {
      const market = symbolMarketProfile(order.sym);
      const symbol = D.symbolMap[order.sym];
      const last = Number((symbol || {}).last || order.price);
      const distance = last ? (Number(order.price) / last - 1) * 100 : 0;
      const remaining = Math.max(0, Number(order.qty) - Number(order.filled));
      const hangingStatus = order.status === 'partial' ? `已成 ${order.filled} · 掛 ${remaining}` : `掛單 ${remaining}`;
      return `<tr class="entrust-row">
        <td><b>${order.id}</b><small>提交 ${order.submittedAt || order.time} · 更新 ${order.updated}</small></td>
        <td><b>${order.sym} <i class="market-mini ${market.market}">${market.label}</i></b> <span class="position-side ${order.side === 'buy' ? 'buy' : 'sell'}">${order.side === 'buy' ? '買入' : '賣出'}</span></td>
        <td>${order.type}<small>${order.validity || '當日有效'} · ${order.route || (tradeMode === 'live' ? '券商通道' : '模擬撮合')}</small></td>
        <td><b>${Number(order.price).toFixed(2)} ${market.currency}</b><small class="entrust-distance ${distance >= 0 ? 'above' : 'below'}">最新 ${last.toFixed(2)} · ${distance >= 0 ? '+' : ''}${distance.toFixed(2)}%</small></td>
        <td><b>${hangingStatus}</b><small>原委託 ${quantityLabel(order.sym, order.qty, true)}</small></td>
        <td><span class="order-status ${order.status}">${order.status === 'partial' ? '部分成交 · 掛單中' : '掛單中'}</span></td>
        <td class="order-actions"><button class="mini-btn" onclick="App.orderDetail('${order.id}')">詳情</button><button class="mini-btn danger-lite" onclick="App.cancelOrder('${order.id}')">撤單</button></td>
      </tr>`;
    }).join('');
    return `<div class="entrust-summary">
        <div><span>活動委託</span><b>${list.length} 筆</b></div>
        <div><span>方向</span><b>買 ${buyCount} · 賣 ${sellCount}</b></div>
        <div><span>掛單數量</span><b>${remainingQty} 股</b></div>
        <div><span>掛單名義金額 · ${accountCurrency(account)}</span><b>${fmtAccountMoney(pendingValue, account)}</b></div>
      </div>
      <div class="order-table-wrap entrust-table-wrap"><table class="order-table entrust-table">
        <thead><tr><th>委託 / 時間</th><th>標的 / 方向</th><th>類型 / 有效期</th><th>委託價 / 距現價</th><th>成交 / 掛單</th><th>狀態</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
  }

  function renderAuditLog() {
    const list = auditRecords.filter(a => !a.account || a.account === acctId());
    const sync = tradeMode === 'live' ? reconciliationState[acctId()] : null;
    return `<div class="audit-source"><span>${IC(sync && sync.status !== 'matched' ? 'warn' : 'ok', 12)} ${sync ? `券商對賬${sync.status === 'matched' ? '一致' : '待確認'} · ${sync.last}` : '模擬賬戶狀態正常'}</span><span>TQX Consolidated · ${tradeMode === 'live' ? ((activeAcct() || {}).latency || '12ms') : '0ms'} · ${adjustmentLabel()}</span></div>
      <div class="audit-list">${list.map(a => `<div class="audit-row"><span class="audit-time">${a.time}</span><span class="audit-type">${a.type}</span><div><b>${a.title}</b><p>${a.detail}</p></div></div>`).join('')}</div>`;
  }

  function openOrderDetail(id) {
    const o = orderRecords.find(x => x.id === id); if (!o) return;
    openTradeMarkerDetail(`order_${o.id}`, {
      type: '訂單', title: `${o.id} · ${orderStatus(o.status)}`, detail: o.note || '訂單狀態與成交回報',
      barIndex: Math.max(0, PandaChart.candles.length - 1), orderDetail: true, keepTradeOpen: true,
    });
  }

  function cancelOrder(id) {
    const o = orderRecords.find(x => x.id === id); if (!o || !['pending', 'partial'].includes(o.status)) return;
    o.status = 'canceled'; o.updated = '剛剛'; o.note = `已撤銷剩餘 ${o.qty - o.filled} 股`;
    logAudit('訂單更新', `${o.id} 已撤單`, `${o.sym} 已成交 ${o.filled}/${o.qty} 股 · 剩餘委託已撤銷`, o.account);
    renderTrade(); syncAgentMarkers(); toast(`${o.id} 撤單成功 · 已撤銷剩餘 ${o.qty - o.filled} 股，已成交部分不受影響`);
  }

  function riskSnapshotForAccount(account, mode) {
    const positions = positionBook[account.id] || [];
    const rows = positions.map(p => {
      const s = D.symbolMap[p.sym];
      const localValue = s ? Math.round(s.last * p.qty * 100) : 0;
      return { sym: p.sym, market: s ? s.mkt : 'us', value: valueInAccountCurrency(localValue, p.sym, account) };
    });
    runningAgents.filter(a => a.account === account.id).forEach(a => rows.push({ sym: a.sym, market: (D.symbolMap[a.sym] || {}).mkt || 'us', value: Math.max(0, valueInAccountCurrency(a.cost + a.pnl, a.sym, account)) }));
    const exposure = rows.reduce((sum, r) => sum + r.value, 0);
    const equity = (account.equity || 0) + accountPnlById(account.id);
    const bySymbol = {};
    rows.forEach(r => { bySymbol[r.sym] = (bySymbol[r.sym] || 0) + r.value; });
    const ranked = Object.entries(bySymbol).sort((a, b) => b[1] - a[1]);
    const budget = accountRiskBudget(account.id);
    const usage = equity ? exposure / equity * 100 : 0;
    const stressLoss = exposure * .05;
    const stressPct = equity ? stressLoss / equity * 100 : 0;
    const status = usage > budget.usage || stressPct > budget.stress ? '超限' : usage > budget.usage * .85 ? '關注' : accountHalted(account.id) ? '已停止' : '正常';
    return { account, mode, rows, equity, exposure, usage, stressLoss, stressPct, ranked, budget, status };
  }

  function openPortfolioRisk(resetMode = false) {
    if (resetMode) { portfolioRiskMode = 'live'; showNormalRiskAccounts = false; }
    const mode = portfolioRiskMode;
    const list = mode === 'live'
      ? boundBrokers().map(a => riskSnapshotForAccount(a, 'live'))
      : simAccounts.map(a => riskSnapshotForAccount(a, 'sim'));
    const summary = {
      equity: list.reduce((s, x) => s + convertCurrencyCents(x.equity, accountCurrency(x.account), 'USD'), 0),
      exposure: list.reduce((s, x) => s + convertCurrencyCents(x.exposure, accountCurrency(x.account), 'USD'), 0),
      stress: list.reduce((s, x) => s + convertCurrencyCents(x.stressLoss, accountCurrency(x.account), 'USD'), 0),
    };
    const bySymbol = {};
    list.forEach(x => x.rows.forEach(row => { bySymbol[row.sym] = (bySymbol[row.sym] || 0) + convertCurrencyCents(row.value, accountCurrency(x.account), 'USD'); }));
    const ranked = Object.entries(bySymbol).sort((a, b) => b[1] - a[1]);
    const usage = summary.equity ? summary.exposure / summary.equity * 100 : 0;
    const topConcentration = summary.exposure && ranked[0] ? ranked[0][1] / summary.exposure * 100 : 0;
    const attention = list.filter(x => x.status !== '正常');
    const normal = list.filter(x => x.status === '正常');
    const normalCount = normal.length;
    const visible = attention.concat(showNormalRiskAccounts ? normal : []);
    const highest = attention.slice().sort((a, b) => (b.usage / b.budget.usage) - (a.usage / a.budget.usage))[0];
    const label = mode === 'live' ? '實盤' : '模擬盤';
    const riskRows = `<section class="risk-account-section"><div class="panel-title">${label}賬戶風險 <span>需處理 ${attention.length} · 全部 ${list.length}</span></div>${visible.length ? visible.map(x => `
      <div class="risk-account-row ${x.status === '超限' ? 'danger' : x.status === '關注' ? 'warn' : ''}">
        <div class="risk-account-name"><b>${x.account.name}</b><span>${x.account.acct}${accountHalted(x.account.id) ? ' · 已停止' : ''}</span></div>
        <div><span>資金使用率</span><b>${x.usage.toFixed(1)}% / ${x.budget.usage}%</b></div>
        <div><span>最大集中</span><b>${x.ranked[0] ? x.ranked[0][0] + ' ' + (x.ranked[0][1] / Math.max(1, x.exposure) * 100).toFixed(1) + '%' : '—'}</b></div>
        <div><span>-5% 壓力損失 · ${accountCurrency(x.account)}</span><b class="down-c">${fmtAccountMoney(-Math.round(x.stressLoss), x.account, true)}</b></div>
        <span class="risk-account-status ${x.status}">${x.status}</span>
        <div class="risk-account-actions"><button onclick="App.riskBudget('${x.account.id}')">設置預算</button><button onclick="App.focusRiskAccount('${x.account.id}','${x.mode}')">進入賬戶</button></div>
      </div>`).join('') : `<div class="risk-all-clear">${IC('ok', 13)} ${list.length ? '當前無需處理的風險賬戶' : `暫無${label}賬戶`}</div>`}</section>`;
    modal(IC('gauge', 17) + ` 組合風險 · ${label}`, `
      <div class="portfolio-mode-tabs"><button class="${mode === 'live' ? 'on live' : ''}" onclick="App.portfolioRiskMode('live')">實盤</button><button class="${mode === 'sim' ? 'on' : ''}" onclick="App.portfolioRiskMode('sim')">模擬盤</button></div>
      <div class="risk-scope-note">${IC('info', 12)} 當前僅統計${label}賬戶；單賬戶保留本位幣，跨賬戶組合按 USD 報告匯率折算，不直接混加 USD/HKD。</div>
      <div class="portfolio-risk-head"><div><span>${label}組合權益 · USD 折算</span><b>${fmtCurrency(summary.equity, 'USD')}</b></div><div><span>資金使用率</span><b class="${usage > (mode === 'live' ? 300 : 75) ? 'down-c' : ''}">${usage.toFixed(1)}%</b></div><div><span>最大集中度</span><b>${ranked[0] ? ranked[0][0] + ' ' + topConcentration.toFixed(1) + '%' : '—'}</b></div><div><span>-5% 壓力損失 · USD</span><b class="down-c">${fmtCurrency(-Math.round(summary.stress), 'USD', true)}</b></div></div>
      ${riskRows}
      ${normalCount ? `<button class="risk-normal-toggle" onclick="App.toggleNormalRisk()">${showNormalRiskAccounts ? '收起' : '顯示'}正常賬戶 ${normalCount}</button>` : ''}
      <div class="risk-action ${highest ? 'warn' : ''}">${IC(highest ? 'warn' : 'ok', 14)}<span><b>${highest ? `優先檢查：${highest.account.name}` : `${label}賬戶均在風險預算內`}</b><small>${highest ? `資金使用率 ${highest.usage.toFixed(1)}%，預算上限 ${highest.budget.usage}%；建議先處理最大風險賬戶，再部署新策略。` : '正常賬戶已折疊，需要時可展開查看和調整預算。'}</small></span></div>`,
      [{ t: '關閉' }, { t: `停止全部${label}策略`, cls: 'danger', onclick: mode === 'live' ? 'App.stopAllLive()' : 'App.stopAllSim()' }]);
  }

  function setPortfolioRiskMode(mode) {
    portfolioRiskMode = mode === 'sim' ? 'sim' : 'live';
    showNormalRiskAccounts = false;
    openPortfolioRisk();
  }

  function toggleNormalRiskAccounts() {
    showNormalRiskAccounts = !showNormalRiskAccounts;
    openPortfolioRisk();
  }

  function openRiskBudget(id) {
    const account = simAccountById(id) || brokerById(id); if (!account) return;
    const b = accountRiskBudget(id);
    modal(IC('gauge', 17) + ` 風險預算 · ${account.name}`, `
      <div class="field-row"><div class="field"><label>資金使用率上限</label><input id="budgetUsage" type="number" min="20" max="300" value="${b.usage}"></div><div class="field"><label>單策略風險上限</label><input id="budgetStrategy" type="number" min="0.5" max="5" step="0.5" value="${b.strategyRisk}"></div></div>
      <div class="field"><label>壓力損失上限（佔淨值）</label><input id="budgetStress" type="number" min="1" max="20" value="${b.stress}"></div>
      <div class="hint">風險預算會在策略部署前自動校驗；超過上限時禁止新部署，但不會自動平倉。</div>`,
      [{ t: '取消', onclick: 'App.portfolioRiskCurrent()' }, { t: '保存預算', cls: 'primary', onclick: `App.saveRiskBudget('${id}')` }]);
  }

  function saveRiskBudget(id) {
    const usage = Number(($('#budgetUsage') || {}).value), strategyRisk = Number(($('#budgetStrategy') || {}).value), stress = Number(($('#budgetStress') || {}).value);
    if (!(usage >= 20 && usage <= 300 && strategyRisk >= .5 && strategyRisk <= 5 && stress >= 1 && stress <= 20)) { toast('請輸入有效的風險預算', 'warn'); return; }
    accountRiskBudgets[id] = { usage, strategyRisk, stress };
    logAudit('風險預算', '賬戶風險預算已更新', `資金使用率 ${usage}% · 單策略 ${strategyRisk}% · 壓力損失 ${stress}%`, id);
    openPortfolioRisk(); toast('風險預算已保存，後續策略部署將按新上限校驗');
  }

  function focusRiskAccount(id, mode) {
    if (mode === 'live') { const b = brokerById(id); if (!b || !b.bound) return; tradeMode = 'live'; activeBroker = id; }
    else { if (!simAccountById(id)) return; tradeMode = 'sim'; activeSimAccount = id; }
    closeModal(); if (!tradeOpen) toggleTrade(true); else renderTrade(); syncAgentMarkers();
    toast(`已進入「${activeAcct().name}」處理風險`, 'warn');
  }

  function requestStopAllLive() {
    const strategies = runningAgents.filter(a => a.mode === 'live');
    const pending = orderRecords.filter(order => boundBrokers().some(account => account.id === order.account) && ['pending', 'partial'].includes(order.status));
    const positions = boundBrokers().reduce((sum, account) => sum + (positionBook[account.id] || []).length, 0) + strategies.length;
    modal(IC('warn', 17) + ' 停止全部實盤策略', `
      <div class="risk-impact-title">本次操作影響範圍</div><div class="order-detail-summary"><div><span>作用賬戶</span><b>${boundBrokers().length} 個實盤賬戶</b></div><div><span>暫停策略</span><b>${strategies.length} 個</b></div><div><span>撤銷委託</span><b>${pending.length} 筆</b></div><div><span>現有持倉</span><b>${positions} 個 · 全部保留</b></div></div>
      <div class="risk-impact-preserved"><b>${IC('ok', 12)} 明確保留</b><span>不自動平倉</span><span>所有模擬賬戶不受影響</span><span>可按賬戶單獨恢復</span></div>`,
      [{ t: '取消', onclick: 'App.portfolioRisk()' }, { t: '確認停止全部實盤策略', cls: 'danger', onclick: 'App.confirmStopAllLive()' }]);
  }

  function confirmStopAllLive() {
    const ids = boundBrokers().map(b => b.id);
    ids.forEach(id => haltedAccounts.add(id));
    orderRecords.filter(o => ids.includes(o.account) && ['pending', 'partial'].includes(o.status)).forEach(o => { o.status = 'canceled'; o.updated = '剛剛'; o.note = '跨賬戶風控停止，剩餘委託已撤銷'; });
    logAudit('組合風控', '全部實盤策略已停止', `${ids.length} 個實盤賬戶 · 模擬盤不受影響`, null);
    closeModal(); if (tradeOpen) renderTrade(); toast(`已停止 ${ids.length} 個實盤賬戶的策略執行`, 'warn');
  }

  function requestStopAllSim() {
    const ids = simAccounts.map(a => a.id);
    const strategies = runningAgents.filter(a => a.mode === 'sim' && ids.includes(a.account));
    const pending = orderRecords.filter(order => ids.includes(order.account) && ['pending', 'partial'].includes(order.status));
    const positions = ids.reduce((sum, id) => sum + (positionBook[id] || []).length, 0) + strategies.length;
    modal(IC('warn', 17) + ' 停止全部模擬盤策略', `
      <div class="risk-impact-title">本次操作影響範圍</div><div class="order-detail-summary"><div><span>作用賬戶</span><b>${ids.length} 個模擬賬戶</b></div><div><span>暫停策略</span><b>${strategies.length} 個</b></div><div><span>撤銷委託</span><b>${pending.length} 筆</b></div><div><span>現有持倉</span><b>${positions} 個 · 全部保留</b></div></div>
      <div class="risk-impact-preserved"><b>${IC('ok', 12)} 明確保留</b><span>不平倉</span><span>所有實盤賬戶不受影響</span><span>可按賬戶單獨恢復</span></div>`,
      [{ t: '取消', onclick: 'App.portfolioRiskCurrent()' }, { t: '確認停止全部模擬盤策略', cls: 'danger', onclick: 'App.confirmStopAllSim()' }]);
  }

  function confirmStopAllSim() {
    const ids = simAccounts.map(a => a.id);
    ids.forEach(id => haltedAccounts.add(id));
    orderRecords.filter(o => ids.includes(o.account) && ['pending', 'partial'].includes(o.status)).forEach(o => { o.status = 'canceled'; o.updated = '剛剛'; o.note = '模擬盤組合風控停止，剩餘委託已撤銷'; });
    logAudit('組合風控', '全部模擬盤策略已停止', `${ids.length} 個模擬賬戶 · 實盤不受影響`, null);
    ids.forEach(id => logStrategyRuntime('warn', '模擬盤組合風控已停止策略', '策略計算與新委託已暫停，持倉保持不變', id));
    closeModal(); if (tradeOpen) renderTrade(); toast(`已停止 ${ids.length} 個模擬賬戶的策略執行`, 'warn');
  }

  function reconcileBroker(id) {
    const acc = brokerById(id); if (!acc || !acc.bound) return;
    reconciliationState[id] = { status: 'syncing', last: '對賬中', positions: (positionBook[id] || []).length, orders: orderRecords.filter(o => o.account === id).length, executions: orderRecords.filter(o => o.account === id && o.filled > 0).length, cashDiff: 0 };
    refreshConnectionSurface();
    openAccountManager();
    setTimeout(() => {
      reconciliationState[id] = { status: 'matched', last: '剛剛', positions: (positionBook[id] || []).length, orders: orderRecords.filter(o => o.account === id).length, executions: orderRecords.filter(o => o.account === id && o.filled > 0).length, cashDiff: 0 };
      logAudit('賬戶對賬', `${acc.name} 對賬一致`, '券商持倉、訂單與成交回報均與平台狀態一致', id);
      refreshConnectionSurface(); openAccountManager(); toast(`${acc.name} 對賬完成`);
    }, 700);
  }

  function renderPositions() {
    const acc = activeAcct();
    const positions = positionsForAccount();
    if (!acc) return `<div class="tcol-h">賬戶持倉</div><div class="agent-empty">${IC('depth', 23)}<div>請先選擇實盤賬戶<br><span class="muted">選中賬戶後展示該賬戶的持倉、成本與浮動盈虧</span></div></div>`;
    const unrealized = positions.reduce((sum, p) => sum + valueInAccountCurrency(positionPnl(p), p.sym, acc), 0);
    const tradeValue = positions.reduce((sum, p) => sum + valueInAccountCurrency(Math.round(p.avg * p.qty * 100), p.sym, acc), 0);
    const available = Math.max(0, acc.equity - tradeValue);
    const rows = positions.length ? positions.map(p => {
      const s = D.symbolMap[p.sym];
      const pnl = positionPnl(p);
      const mv = Math.round(s.last * p.qty * 100);
      const profile = symbolMarketProfile(p.sym);
      const convertedMv = valueInAccountCurrency(mv, p.sym, acc);
      const convertedPnl = valueInAccountCurrency(pnl, p.sym, acc);
      const pct = p.avg ? (s.last / p.avg - 1) * 100 : 0;
      return `<tr class="position-row ${selectedTradeContext && selectedTradeContext.type === 'position' && selectedTradeContext.symbol === p.sym ? 'selected' : ''}" onclick="App.focusPosition('${p.sym}')">
        <td class="position-symbol-cell"><b>${p.sym} <i class="market-mini ${profile.market}">${profile.label}</i></b><span>${s.name} · ${profile.currency}</span></td>
        <td>${quantityLabel(p.sym, p.qty, true)}${profile.market === 'hk' ? `<small>${(p.qty / profile.boardLot).toFixed(Number.isInteger(p.qty / profile.boardLot) ? 0 : 1)} 手</small>` : ''}</td><td>${p.avg.toFixed(2)} ${profile.currency}</td><td>${s.last.toFixed(2)} ${profile.currency}</td><td><b>${fmtSymbolMoney(mv, p.sym)}</b>${profile.currency !== accountCurrency(acc) ? `<small>≈ ${fmtAccountMoney(convertedMv, acc)}</small>` : ''}</td>
        <td class="${pnl >= 0 ? 'up-c' : 'down-c'}"><b>${fmtSymbolMoney(pnl, p.sym, true)}</b><small>${pnl >= 0 ? '+' : ''}${pct.toFixed(2)}%${profile.currency !== accountCurrency(acc) ? ` · ≈ ${fmtAccountMoney(convertedPnl, acc, true)}` : ''}</small></td>
        <td class="position-detail-cell"><button class="icon-btn" title="查看持倉詳情" onclick="event.stopPropagation();App.positionDetail('${p.sym}')">${IC('info', 13)}</button></td>
      </tr>`;
    }).join('') : `<tr><td colspan="7"><div class="agent-empty">${IC('depth', 23)}<div>該賬戶暫無持倉<br><span class="muted">可在右側選擇工作流策略並部署</span></div></div></td></tr>`;
    const activeEntrusts = orderRecords.filter(order => order.account === acctId() && ['pending', 'partial'].includes(order.status));
    const content = positionView === 'entrusts' ? renderEntrustBook() : positionView === 'orders' ? renderOrderBook() : positionView === 'audit' ? renderAuditLog() : `<div class="position-table-wrap"><table class="position-table">
        <thead><tr><th>標的</th><th>數量</th><th>成本</th><th>最新價</th><th>市值</th><th>浮動盈虧</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>`;
    const sync = tradeMode === 'live' ? reconciliationState[acctId()] : null;
    return `<div class="position-head"><div class="tcol-h">持倉與訂單 <span class="muted">${acc.name} · ${positions.length} 個標的</span></div><button class="mini-btn risk-center-btn" onclick="App.portfolioRisk()">${IC('gauge', 11)} 組合風險</button></div>
      <div class="position-account-summary">
        <div><span>持倉市值 · ${accountCurrency(acc)} 折算</span><b>${fmtAccountMoney(positions.reduce((sum, p) => sum + valueInAccountCurrency(Math.round(D.symbolMap[p.sym].last * p.qty * 100), p.sym, acc), 0), acc)}</b></div>
        <div><span>未實現損益 · ${accountCurrency(acc)}</span><b class="${unrealized >= 0 ? 'up-c' : 'down-c'}">${fmtAccountMoney(unrealized, acc, true)}</b></div>
        <div><span>可用資金 · ${accountCurrency(acc)}</span><b>${fmtAccountMoney(available, acc)}</b></div>
      </div>
      ${sync ? `<div class="reconciliation-strip ${sync.status}"><span>${IC(sync.status === 'matched' ? 'ok' : 'warn', 12)} 券商對賬${sync.status === 'matched' ? '一致' : '待確認'} · 持倉 ${sync.positions} · 訂單 ${sync.orders} · ${sync.last}</span></div>` : ''}
      <div class="position-view-tabs"><button class="${positionView === 'positions' ? 'on' : ''}" onclick="App.positionView('positions')">持倉 <b>${positions.length}</b></button><button class="${positionView === 'entrusts' ? 'on' : ''}" onclick="App.positionView('entrusts')">委託 <b class="${activeEntrusts.length ? 'attention' : ''}">${activeEntrusts.length}</b></button><button class="${positionView === 'orders' ? 'on' : ''}" onclick="App.positionView('orders')">訂單 <b>${orderRecords.filter(o => o.account === acctId()).length}</b></button><button class="${positionView === 'audit' ? 'on' : ''}" onclick="App.positionView('audit')">操作記錄</button></div>
      ${content}`;
  }

  function openPositionDetail(sym) {
    const p = positionsForAccount().find(x => x.sym === sym); const s = D.symbolMap[sym];
    if (!p || !s) return;
    const market = symbolMarketProfile(sym); const account = activeAcct();
    const pnl = positionPnl(p), pct = p.avg ? (s.last / p.avg - 1) * 100 : 0;
    modal(IC('depth', 17) + ` 持倉詳情 · ${sym}`, `
      <div class="order-detail-summary"><div><span>市場 / 交易時段</span><b>${market.label} · ${market.exchangeTime} · ${market.phase}</b></div><div><span>方向 / 數量</span><b>多 · ${quantityLabel(sym, p.qty)}</b></div><div><span>成本 / 最新</span><b>${p.avg.toFixed(2)} / ${s.last.toFixed(2)} ${market.currency}</b></div><div><span>市值</span><b>${fmtSymbolMoney(Math.round(s.last * p.qty * 100), sym)}</b></div><div><span>浮動盈虧</span><b class="${pnl >= 0 ? 'up-c' : 'down-c'}">${fmtSymbolMoney(pnl, sym, true)} · ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%</b></div><div><span>賬戶本位幣折算</span><b>${fmtAccountMoney(valueInAccountCurrency(pnl, sym, account), account, true)}</b></div></div>
      <div class="marker-detail-grid"><div><span>參考止盈</span><b>${(p.avg * 1.08).toFixed(2)} ${market.currency}</b></div><div><span>參考止損</span><b>${(p.avg * .95).toFixed(2)} ${market.currency}</b></div><div><span>最小價位 / 每手</span><b>${market.tickSize.toFixed(2)} / ${market.boardLot} 股</b></div></div>
      <div class="hint" style="margin-top:12px">持倉詳情以券商或模擬賬戶最新回報為準。</div>`,
      [{ t: '關閉', cls: 'primary' }]);
  }

  function focusPosition(sym) {
    if (!D.symbolMap[sym]) return;
    selectedTradeContext = { type: 'position', symbol: sym };
    select(sym, true);
    PandaChart.focusTradeMarkers([]); PandaChart.focusTradeMarkerIds([]);
    if (tradeOpen) renderTrade();
  }

  function renderRunningAgents() {
    const list = runningAgents.filter(a => a.account === acctId());
    if (!list.length) return `<div class="agent-empty">${IC('ai', 22)}<div>該賬戶暫無運行中的策略<br><span class="muted">選擇工作流策略並啟動後，交易點、盈虧與預警將同步更新</span></div></div>`;
    return list.slice().sort((a, b) => Number(!!b.alert) - Number(!!a.alert)).map(a => {
      const pct = a.cost ? (a.pnl / a.cost * 100) : 0;
      const market = symbolMarketProfile(a.sym);
      const feed = marketDataSnapshot(a.sym);
      const runtimeSeconds = Math.max(0, Math.floor((Date.now() - (a.traceStartedAt || Date.now())) / 1000));
      const riskUsed = a.maxLoss ? Math.min(999, Math.max(0, -a.pnl / a.maxLoss * 100)) : 0;
      const riskState = a.alert ? '已預警' : riskUsed >= 70 ? '接近上限' : '正常';
      const paused = accountHalted(a.account);
      const pauseReason = accountPauseReason(a.account);
      const computeState = pauseReason === '算力耗盡' ? '算力耗盡已暫停' : pauseReason === '會員限制' ? '會員限制已暫停' : paused ? '算力已暫停' : '算力消耗中';
      return `<div class="agent-card ${a.alert ? 'alerted' : ''} ${paused ? 'paused' : ''} ${selectedTradeContext && selectedTradeContext.agentUid === a.uid ? 'selected' : ''}" id="agcard_${a.uid}" onclick="App.locateStrategyChart('${a.uid}')">
        ${a.alert ? `<div class="agent-alert">
          <span class="agent-alert-icon">${IC('alert', 14)}</span>
          <div><b>${a.alert.title}</b><span>${a.alert.detail}</span></div>
          <button onclick="event.stopPropagation();App.openAlerts()">查看</button>
        </div>` : ''}
        <div class="row-sb"><b>${a.name} <span class="market-badge ${market.market}">${market.label}</span> <span class="ag-tag ${a.mode}">${a.mode === 'live' ? '實盤' : '模擬'}</span></b>
          <span class="apnl ${a.pnl >= 0 ? 'up-c' : 'down-c'}" id="ap_${a.uid}">${strategyPnlLabel(a)}</span></div>
        <div class="strategy-market-context"><span>${market.exchange} · ${market.exchangeTime}</span><b>${market.phase}</b><span>${feed.providerShort} ${feed.latencyMs}ms · ${feed.integrity}</span></div>
        <div class="ag-meta">${a.side === 'buy' ? '多' : '空'} ${a.sym} · ${quantityLabel(a.sym, a.qty)} · ${market.currency} · 分配 ${a.allocPct || 10}% · <span class="ag-live">● ${paused ? '執行暫停' : '實時跟蹤'}</span> · <span class="compute-running ${paused ? 'paused' : ''}" title="${paused ? `${pauseReason || '賬戶停止'}：策略不再按運行時長新增算力消耗` : '策略運行按 10 算力 / 小時扣除，不足 1 小時按比例計算'}">${IC('ai', 10)} ${computeState}${paused ? '' : ' · 10/小時'}</span></div>
        <div class="strategy-lifecycle"><span class="done">已部署</span><i></i><span class="${a.alert ? 'warn' : paused ? 'paused' : 'on'}">${a.alert ? '已預警' : paused ? '已暫停' : '運行中'}</span><i></i><span>待復盤</span></div>
        <div class="agent-risk-grid"><div><span>風險狀態</span><b class="${riskState !== '正常' ? 'down-c' : 'up-c'}">${riskState}</b></div><div><span>止損距離</span><b>${a.entry ? Math.abs((a.sl / a.entry - 1) * 100).toFixed(1) : '—'}%</b></div><div><span>單筆上限</span><b>${a.riskPct || 1}%</b></div><div><span>回撤停止</span><b>${a.drawdownLimit || 8}%</b></div></div>
        <div class="row-sb strategy-card-actions"><span class="muted">運行 <span id="agt_${a.uid}">${runtimeSeconds}</span>s · ${paused ? `<span class="down-c">${pauseReason || '賬戶風控'}暫停</span>` : '策略執行中'} · AI分析${a.aiAnalysisEnabled ? '<span class="up-c">已開啟</span>' : '關閉'}</span><span><button class="mini-btn ${a.alert ? 'alert-locate' : ''}" onclick="event.stopPropagation();App.locateStrategyChart('${a.uid}')">${IC(a.alert ? 'alert' : 'charttype', 11)} ${a.alert ? '查看預警' : '查看交易點'}</button><button class="mini-btn" onclick="event.stopPropagation();App.stopAgent('${a.uid}')"><span class="ic">${IC('clear', 11)}</span>停止並平倉</button></span></div>
      </div>`;
    }).join('');
  }

  function renderAccountManagerRow(b) {
    const activeStrategies = runningAgents.filter(a => a.mode === 'live' && a.account === b.id).length;
    const sync = reconciliationState[b.id] || { status: 'pending', last: '待對賬' };
    return `<div class="account-management-row ${b.bound ? 'bound' : ''}">
      <span class="account-management-status ${b.bound ? 'on' : ''}"></span>
      <div class="account-management-main">
        <div><b>${b.name}</b><span class="${b.bound ? 'bbound' : 'bunbound'}">${b.bound ? '已綁定' : '未綁定'}</span>${activeStrategies ? `<span class="account-strategy-count">${activeStrategies} 個策略運行中</span>` : ''}</div>
        <p>${b.bound ? `${b.acct} · ${b.region} · 延時 ${b.latency} · 對賬${sync.status === 'matched' ? '一致' : '待確認'} ${sync.last}` : `${b.region} · 綁定後可用於實盤交易`}</p>
      </div>
      ${b.bound ? `<div class="account-management-equity"><span>賬戶權益 · ${accountCurrency(b)}</span><b>${fmtAccountMoney(b.equity, b)}</b></div><div class="account-management-actions"><button class="mini-btn" onclick="App.reconcileBroker('${b.id}')">對賬</button><button class="mini-btn account-unbind" onclick="App.unbindBroker('${b.id}')">解除綁定</button></div>` : `<button class="mini-btn primary" onclick="App.bindBroker('${b.id}')">綁定賬戶</button>`}
    </div>`;
  }

  function openAccountManager() {
    const bound = boundBrokers();
    modal(IC('settings', 17) + ' 實盤賬戶管理', `
      <div class="account-management-summary">
        <div><span>已綁定賬戶</span><b>${bound.length}</b></div>
        <div><span>運行中實盤策略</span><b>${runningAgents.filter(a => a.mode === 'live').length}</b></div>
        <p>綁定和解除綁定只管理 TQX 的交易連接，不會改變券商賬戶中的真實持倉。</p>
      </div>
      <div class="account-management-list">${D.brokers.map(renderAccountManagerRow).join('')}</div>`,
      [{ t: '關閉' }, { t: '＋ 綁定其他賬戶', cls: 'primary', onclick: 'App.bindBroker()' }]);
  }

  function requestUnbindBroker(id) {
    const b = brokerById(id); if (!b || !b.bound) return;
    const activeStrategies = runningAgents.filter(a => a.mode === 'live' && a.account === id);
    if (activeStrategies.length) {
      modal(IC('warn', 17) + ' 暫不能解除綁定', `
        <p style="line-height:1.7">賬戶「<b>${b.name}</b>」仍有 <b style="color:var(--warn)">${activeStrategies.length} 個實盤策略</b>正在運行。請先停止相關策略，避免失去風控和執行連接。</p>`,
        [{ t: '返回賬戶管理', cls: 'primary', onclick: 'App.accountManager()' }]);
      return;
    }
    modal(IC('warn', 17) + ' 解除實盤賬戶綁定', `
      <p style="line-height:1.7">確認解除「<b>${b.name} · ${b.acct}</b>」的交易連接？解除後該賬戶將不再出現在交易面板的賬戶下拉中。</p>
      <div class="hint" style="margin-top:10px">此操作不會平倉，也不會修改券商賬戶中的資產。</div>`,
      [{ t: '取消', onclick: 'App.accountManager()' }, { t: '確認解除綁定', cls: 'danger', onclick: `App.confirmUnbindBroker('${id}')` }]);
  }

  function confirmUnbindBroker(id) {
    const b = brokerById(id); if (!b) return;
    b.bound = false;
    if (activeBroker === id) activeBroker = null;
    renderTrade(); syncAgentMarkers(); refreshConnectionSurface(); renderHead(); openAccountManager();
    toast(`已解除實盤賬戶綁定：${b.name}`);
  }

  /* ---- 實時盈虧跟蹤（運行中的策略持倉，按賬戶模式聚合） ---- */
  function triggerStrategyAlert(a) {
    const triggeredAt = Date.now();
    const pct = a.cost ? a.pnl / a.cost * 100 : 0;
    const alertPrice = +(a.entry + a.pnl / (Math.max(1, a.qty) * 100)).toFixed(2);
    const alertBarIndex = Math.max(0, PandaChart.candles.length - 1);
    const relatedSymbolEvent = recentSymbolAlert(a.sym, triggeredAt);
    const eventId = relatedSymbolEvent ? relatedSymbolEvent.eventId : nextAlertEventId(a.sym, triggeredAt);
    const impact = symbolAlertImpact(a.sym);
    const detail = a.pnl < 0
      ? `${a.sym} 浮動回撤 ${pct.toFixed(2)}%，已達策略風控觀察條件`
      : `${a.sym} 波動與訂單流條件達到閾值，請檢查持倉與止盈位置`;
    a.alert = { title: '策略預警已觸發', detail, time: '剛剛', status: 'unread', riskStatus: 'active', price: alertPrice, barIndex: alertBarIndex, eventId };
    alertMessages.unshift({
      id: `strategy_${a.uid}_${triggeredAt}`, eventId, symbol: a.sym, alertKind: 'strategy', ruleType: 'runtime', type: '策略預警',
      title: `${a.name} · 預警已觸發`, detail, time: '剛剛', createdAt: triggeredAt, status: 'unread', riskStatus: 'active',
      account: a.account, agentUid: a.uid, price: alertPrice, barIndex: alertBarIndex, impact,
    });
    logStrategyRuntime('warn', `${a.name} · 觸發策略預警`, detail, a.account, a.uid);
    recordStrategyAnalysisEvent(a, 'alert', { detail, price: alertPrice, barIndex: alertBarIndex });
  }

  function surfaceStrategyAlerts(triggered) {
    if (!triggered.length) return;
    updateAlertSignal();
    renderTrade();
    if (curTab === 'factor') renderFactor();
    setTimeout(() => {
      const card = document.getElementById('agcard_' + triggered[0].uid);
      if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 40);
    toast(`${triggered[0].name} 已觸發策略預警，請查看策略卡`, 'warn');
  }

  function scheduleDemoStrategyAlert(agent) {
    agent.demoAlertTimer = setTimeout(() => {
      agent.demoAlertTimer = null;
      const activeAgent = runningAgents.find(item => item.uid === agent.uid);
      if (!activeAgent || activeAgent.alert) return;
      triggerStrategyAlert(activeAgent);
      surfaceStrategyAlerts([activeAgent]);
    }, 5000);
  }

  function startPnlTick() {
    if (pnlTimer) return;
    pnlTimer = setInterval(() => {
      if (!runningAgents.length) return;
      const updatedAccounts = new Set();
      let computeChanged = false;
      runningAgents.forEach(a => {
        if (accountHalted(a.account)) return;
        const now = Date.now();
        const chargeFrom = Number(a.computeChargedAt || now);
        const computeCharge = Math.max(0, now - chargeFrom) / 3600000 * Number(a.computeRatePerHour || 10);
        if (computeCharge > 0) {
          platformUser.computeBalance = Math.max(0, Number(platformUser.computeBalance) - computeCharge);
          a.computeChargedAt = now;
          computeChanged = true;
        }
        a.lastHeartbeatAt = now;
        const ag = D.agents.find(x => x.id === a.id) || { winRate: 52 };
        const drift = (ag.winRate - 49) * 26;                  // 勝率越高越偏正向漂移
        const delta = Math.round((Math.random() * 8200 - 4000) + drift);
        a.pnl += delta; a.ticks += 1;
        a.peakPnl = Math.max(Number(a.peakPnl || 0), a.pnl);
        const currentDrawdown = a.cost ? (a.pnl - a.peakPnl) / a.cost * 100 : 0;
        a.maxDrawdownPct = Math.min(Number(a.maxDrawdownPct || 0), currentDrawdown);
        if (!Array.isArray(a.pnlHistory)) a.pnlHistory = [0];
        a.pnlHistory.push(a.pnl);
        if (a.pnlHistory.length > 60) a.pnlHistory.shift();
        updatedAccounts.add(a.account);
        if (a.ticks % 8 === 0) logStrategyRuntime('info', `${a.name} · 信號掃描完成`, `${a.sym} · 行情、因子與風控狀態正常 · 未產生重複委託`, a.account, a.uid);
        if (a.ticks === 4 || a.ticks % 8 === 0) recordStrategyAnalysisEvent(a, 'position');
        if (a.ticks === 8 && !a.runtimeErrorLogged) {
          a.runtimeErrorLogged = true;
          logStrategyRuntime('error', `${a.name} · 行情訂閱短暫超時`, `${a.sym} 延遲 1.8s，已自動重連；期間未觸發訂單`, a.account, a.uid);
        }
        // 移動止盈止損：由實時盈虧反推現價，止損/止盈隨價上移、只升不降（鎖定利潤）
        if (a.entry && a.trail) {
          const curPx = a.entry + a.pnl / (a.qty * 100);
          a.sl = Math.max(a.sl, +(curPx - a.trail).toFixed(2));
          a.tp = Math.max(a.tp, +(curPx + a.trail * 1.4).toFixed(2));
        }
        if (a.account === acctId()) {
          const span = document.getElementById('ap_' + a.uid);
          if (span) { span.textContent = strategyPnlLabel(a); span.className = 'apnl ' + (a.pnl >= 0 ? 'up-c' : 'down-c'); }
          const ts = document.getElementById('agt_' + a.uid);
          if (ts) ts.textContent = Math.max(0, Math.floor((Date.now() - (a.traceStartedAt || Date.now())) / 1000));
        }
      });
      if (computeChanged) {
        const computeState = $('#platformComputeState');
        if (computeState) computeState.innerHTML = `${IC('ai', 10)} ${hasCompute() ? `剩餘算力 ${computeBalanceLabel()}` : '算力已耗盡'}`;
        if (!hasCompute()) {
          applyPlatformRestrictions();
          renderTrade();
          toast('算力已耗盡，運行中策略計算已暫停；現有持倉保持不變', 'warn');
        }
      }
      updatedAccounts.forEach(recordAccountEquity);
      updateAcct(); refreshStrategyEquityMonitor(); refreshReviewMonitor(); syncAgentMarkers();
    }, 1300);
  }
  function stopPnlTick() { if (pnlTimer) { clearInterval(pnlTimer); pnlTimer = null; } }
  function updateAcct() {
    const tp = acctPnl(), base = baseEquity();
    const account = activeAcct();
    const eq = $('#acctEquity'); if (eq) eq.textContent = fmtAccountMoney(base + tp, account);
    const t = $('#todayPnl'); if (t) { const pct = base ? tp / base * 100 : 0; t.textContent = fmtAccountMoney(tp, account, true) + ' (' + (tp >= 0 ? '+' : '') + pct.toFixed(2) + '%)'; t.className = tp >= 0 ? 'up-c' : 'down-c'; }
  }

  /* ---- 交易模式 / 風控 / 策略 / 平倉 / 券商 動作 ---- */
  function setTradeMode(mode) {
    if (mode === tradeMode) return;
    if (mode === 'live') {
      if (!boundBrokers().length) { toast('尚無已綁定的實盤賬戶，請先在賬戶管理中完成綁定', 'warn'); openAccountManager(); return; }
      modal(IC('warn', 17) + ' 切換到實盤交易', `
        <div class="card" style="border-color:rgba(255,86,103,.35);background:rgba(255,86,103,.06)">
          <p style="line-height:1.7;font-size:13px">您即將切換到<b style="color:var(--down)">實盤交易</b>，運行策略將<b>動用真實資金</b>，盈虧自負。</p>
        </div>
        <ul class="muted" style="font-size:12px;line-height:1.95;margin:10px 0 0 18px">
          <li>切換後請在交易面板下拉中<b style="color:var(--txt-1)">選擇一個已綁定賬戶</b>，再部署策略</li>
          <li>所有策略訂單<b>先校驗後執行</b>，支持冪等去重，防止重複提交</li>
          <li>「停止本賬戶」只暫停當前賬戶策略；跨賬戶停止位於組合風險</li>
          <li><b style="color:var(--warn)">本原型為演示，未真實連接交易所、不會動用真實資金</b></li>
        </ul>`,
        [{ t: '取消（留在模擬盤）' }, { t: IC('ok', 14) + ' 確認切換實盤', cls: 'danger', onclick: 'App.confirmLive()' }]);
      return;
    }
    tradeMode = 'sim'; renderTrade(); syncAgentMarkers(); toast(`已切換為模擬盤 · ${activeAcct().name} · 零風險練手`);
    refreshConnectionSurface(); renderHead();
  }
  function confirmLive() {
    tradeMode = 'live';
    if (activeBroker && !(brokerById(activeBroker) || {}).bound) activeBroker = null;  // 失效則清空，強制重新選賬戶
    closeModal(); renderTrade(); syncAgentMarkers();
    refreshConnectionSurface(); renderHead();
    toast(activeBroker ? '已切換為實盤 · 請謹慎操作（演示）' : '已切換為實盤 · 請先選擇券商賬戶再交易', 'warn');
  }

  function launchAgent(id) {
    if (!hasTradingMembership()) { showTradeMembershipRequired('交易模塊'); return; }
    const acc = activeAcct();
    if (!acc) { toast('請先選擇交易賬戶，再啟動策略', 'warn'); flashAcctCol(); return; }
    const aid = id || selectedAgentId || D.agents[0].id;
    pendingStrategyId = aid;
    const blocked = deploymentBlockReason();
    if (blocked) { toast(blocked, 'warn'); return; }
    const ag = D.agents.find(a => a.id === aid); if (!ag) return;
    const marketChoices = deployMarketChoices(ag, acc);
    if (!marketChoices.length) { toast(`${acc.name} 不支持「${ag.market}」策略所需市場`, 'warn'); return; }
    const currentMarket = (D.symbolMap[cur] || {}).mkt;
    pendingDeployMarket = marketChoices.includes(currentMarket) ? currentMarket : marketChoices[0];
    const deploySym = deploySymbolFor(ag);
    const px = (D.symbolMap[deploySym] || cur$()).last;
    const market = symbolMarketProfile(deploySym);
    const feed = marketDataSnapshot(deploySym);
    const budget = accountRiskBudget(acctId());
    const marketOptions = marketChoices.map(id => `<option value="${id}" ${id === pendingDeployMarket ? 'selected' : ''}>${id === 'us' ? '美股' : '港股'}${tradeMode === 'live' ? ` · ${acc.name} 已授權` : ''}</option>`).join('');
    const marketControl = marketChoices.length > 1
      ? `<select id="deployMarket" onchange="App.deployMarket(this.value)">${marketOptions}</select>`
      : `<b class="deploy-market-readonly">${pendingDeployMarket === 'hk' ? '港股' : '美股'}</b><small>策略與賬戶唯一共同市場</small>`;
    modal(IC('ai', 17) + ` 策略部署校驗 · ${ag.name}`, `
      <div class="deploy-context"><div><span>賬戶 / 本位幣</span><b>${acc.name} · ${accountCurrency(acc)}</b><small>${accountMarketLabel(acc)}交易權限</small></div><div class="deploy-market-context"><span>交易市場 · 策略 × 賬戶權限</span>${marketControl}</div><div><span>交易所時間</span><b id="deployTimeContext">${market.exchangeTime} · ${market.phase}</b></div><div><span>運行環境</span><b class="${tradeMode === 'live' ? 'live-env' : 'up-c'}">${tradeMode === 'live' ? '實盤資金' : '模擬盤'}</b></div></div>
      <div class="field-row deploy-fields"><div class="field"><label>資金分配</label><select id="deployAllocation" onchange="App.previewStrategyDeploy()"><option value="2" selected>賬戶淨值 2%</option><option value="5">賬戶淨值 5%</option><option value="10">賬戶淨值 10%</option><option value="25">賬戶淨值 25%</option><option value="50">賬戶淨值 50%</option></select></div><div class="field"><label>單筆風險上限</label><select id="deployRisk" onchange="App.previewStrategyDeploy()">${[.5, 1, 1.5, 2].map(v => `<option value="${v}" ${v === Math.min(1, budget.strategyRisk) ? 'selected' : ''} ${v > budget.strategyRisk ? 'disabled' : ''}>${v.toFixed(1)}% 淨值</option>`).join('')}</select></div><div class="field"><label>策略最大回撤停止</label><select id="deployDrawdown"><option value="5">5%</option><option value="8" selected>8%</option><option value="10">10%</option></select></div></div>
      <div class="deploy-preview"><div><span>分配資金</span><b id="deployCapital">—</b></div><div><span>計劃止損損失</span><b id="deployMaxLoss">—</b></div></div>
      <div class="preflight-list"><div class="pass">${IC('ok', 13)}<span id="deployMarketRule"><b>${market.label}交易規則已載入</b><small>${market.market === 'hk' ? `每手 ${market.boardLot} 股` : '最小 1 股'} · 最小價位 ${market.tickSize.toFixed(2)} ${market.currency} · ${market.timezone}</small></span></div><div class="pass">${IC('ok', 13)}<span id="deployMarketPermission"><b>市場行情與權限已校驗</b><small>${feed.provider} · ${feed.entitlement} · ${feed.latencyMs}ms · ${feed.integrity}</small></span></div><div class="pass">${IC('ok', 13)}<span id="deployFxRule"><b>費用與匯率口徑已載入</b><small>訂單按 ${market.currency} 結算；賬戶彙總按 ${accountCurrency(acc)} 折算 · USD/HKD 7.80 演示匯率</small></span></div><div class="pass">${IC('ok', 13)}<span><b>賬戶風險預算已載入</b><small>資金使用率上限 ${budget.usage}% · 單策略風險上限 ${budget.strategyRisk}% · 壓力損失上限 ${budget.stress}%</small></span></div></div>
      <div class="compute-consumption-note">${IC('info', 13)}<span><b>策略運行算力 · 10 算力 / 1 小時</b><small>啟動後按實際運行時長扣除，當前剩餘 ${computeBalanceLabel()} 算力；不足 1 小時按比例計算。算力耗盡時策略計算自動暫停，持倉不會自動平倉。AI 策略分析另行消耗算力，默認關閉。</small></span></div>
      ${tradeMode === 'sim' ? `<div class="strategy-membership-note">${membershipName()} 會員 · 模擬策略並發 ${activeSimStrategies().length}/${simStrategyLimit()}；本次啟動後為 ${activeSimStrategies().length + 1}/${simStrategyLimit()}</div>` : ''}
      ${tradeMode === 'live' ? `<label class="live-deploy-confirm"><input id="liveDeployConfirm" type="checkbox">我已確認策略規則、資金分配和最大損失，允許使用真實資金</label>` : ''}
      <div class="data-provenance" id="deployProvenance">${IC('info', 12)} 策略快照 · ${feed.provider} · ${market.exchange} ${market.timezone} · 今日 09:20 更新 · ${adjustmentLabel(deploySym)} · 費用與匯率為原型估算</div>`,
      [{ t: '取消' }, { t: tradeMode === 'live' ? '確認實盤部署' : '啟動模擬策略', cls: tradeMode === 'live' ? 'danger' : 'ai', onclick: 'App.confirmLaunchAgent()' }]);
    setTimeout(previewStrategyDeploy, 20);
  }

  function previewStrategyDeploy() {
    const ag = D.agents.find(a => a.id === pendingStrategyId); const acc = activeAcct();
    if (!ag || !acc) return;
    const deploySym = deploySymbolFor(ag);
    const px = (D.symbolMap[deploySym] || cur$()).last;
    const allocPct = Number($('#deployAllocation') ? $('#deployAllocation').value : 2);
    const riskPct = Number($('#deployRisk') ? $('#deployRisk').value : 1);
    const capital = Math.round((acc.equity + acctPnl()) * allocPct / 100);
    const { localCapital, profile } = deploymentQuantity(deploySym, acc, capital, px);
    const maxLoss = Math.min(Math.round((acc.equity + acctPnl()) * riskPct / 100), Math.round(capital * .025));
    if ($('#deployCapital')) $('#deployCapital').textContent = `${fmtAccountMoney(capital, acc)}${profile.currency !== accountCurrency(acc) ? ` · ≈ ${fmtCurrency(localCapital, profile.currency)}` : ''}`;
    if ($('#deployMaxLoss')) $('#deployMaxLoss').textContent = fmtAccountMoney(-maxLoss, acc, true);
  }

  function setDeployMarket(marketId) {
    const ag = D.agents.find(a => a.id === pendingStrategyId); const acc = activeAcct();
    if (!ag || !acc || !deployMarketChoices(ag, acc).includes(marketId)) return;
    pendingDeployMarket = marketId;
    const deploySym = deploySymbolFor(ag);
    const market = symbolMarketProfile(deploySym);
    const feed = marketDataSnapshot(deploySym);
    if ($('#deployTimeContext')) $('#deployTimeContext').textContent = `${market.exchangeTime} · ${market.phase}`;
    if ($('#deployMarketRule')) $('#deployMarketRule').innerHTML = `<b>${market.label}交易規則已載入</b><small>${market.market === 'hk' ? `每手 ${market.boardLot} 股` : '最小 1 股'} · 最小價位 ${market.tickSize.toFixed(2)} ${market.currency} · ${market.timezone}</small>`;
    if ($('#deployMarketPermission')) $('#deployMarketPermission').innerHTML = `<b>市場行情與權限已校驗</b><small>${feed.provider} · ${feed.entitlement} · ${feed.latencyMs}ms · ${feed.integrity}</small>`;
    if ($('#deployFxRule')) $('#deployFxRule').innerHTML = `<b>費用與匯率口徑已載入</b><small>訂單按 ${market.currency} 結算；賬戶彙總按 ${accountCurrency(acc)} 折算 · USD/HKD 7.80 演示匯率</small>`;
    if ($('#deployProvenance')) $('#deployProvenance').innerHTML = `${IC('info', 12)} 策略快照 · ${feed.provider} · ${market.exchange} ${market.timezone} · 今日 09:20 更新 · ${adjustmentLabel(deploySym)} · 費用與匯率為原型估算`;
    previewStrategyDeploy();
  }

  function confirmLaunchAgent() {
    const ag = D.agents.find(a => a.id === pendingStrategyId); const acc = activeAcct();
    if (!ag || !acc) return;
    if (!hasTradingMembership()) { closeModal(); showTradeMembershipRequired('交易模塊'); return; }
    const blocked = deploymentBlockReason();
    if (blocked) { closeModal(); toast(blocked, 'warn'); renderTrade(); return; }
    if (tradeMode === 'live' && !($('#liveDeployConfirm') || {}).checked) { toast('請先確認實盤資金風險', 'warn'); return; }
    const deploySym = deploySymbolFor(ag);
    const px = (D.symbolMap[deploySym] || cur$()).last;
    const allocPct = Number($('#deployAllocation') ? $('#deployAllocation').value : 2);
    const riskPct = Number($('#deployRisk') ? $('#deployRisk').value : 1);
    const drawdownLimit = Number($('#deployDrawdown') ? $('#deployDrawdown').value : 8);
    const capital = Math.round((acc.equity + acctPnl()) * allocPct / 100);
    const market = symbolMarketProfile(deploySym);
    const feed = marketDataSnapshot(deploySym);
    const snap = activeRiskSnapshot();
    const budget = accountRiskBudget(acctId());
    const available = Math.max(0, snap.equity - snap.exposure);
    if (tradeMode !== 'live' && capital > available) { toast(`可用資金不足，當前最多可分配 ${fmtAccountMoney(available, acc)}`, 'warn'); return; }
    if (riskPct > budget.strategyRisk) { toast(`單策略風險超過賬戶預算上限 ${budget.strategyRisk}%`, 'warn'); return; }
    if (snap.equity && (snap.exposure + capital) / snap.equity * 100 > budget.usage) { toast(`部署後資金使用率將超過賬戶上限 ${budget.usage}%`, 'warn'); return; }
    const { qty } = deploymentQuantity(deploySym, acc, capital, px);
    if (!qty) { toast(`分配資金不足 ${market.boardLot} 股（1 手），請提高資金分配`, 'warn'); return; }
    const cost = Math.round(px * 100) * qty;
    const maxLossAccount = Math.min(Math.round((acc.equity + acctPnl()) * riskPct / 100), Math.round(capital * .025));
    const maxLoss = convertCurrencyCents(maxLossAccount, accountCurrency(acc), market.currency);
    const slPct = Math.max(.008, Math.min(.035, maxLoss / Math.max(1, cost)));
    const tpPct = slPct * 1.8;
    const uid = 'ag' + (++agentSeq);
    const orderId = 'SO-' + (++orderSeq);
    const traceSuffix = uid.toUpperCase();
    const signalPrice = +(px * .9996).toFixed(2);
    const dataLatencyMs = feed.latencyMs;
    const traceStartedAt = Date.now();
    strategyLaunchCount += 1;
    const shouldScheduleDemoAlert = strategyLaunchCount === 3;
    runningAgents.push({ uid, orderId, id: ag.id, name: ag.name, status: 'running', sym: deploySym, market: market.market, currency: market.currency, boardLot: market.boardLot, symbolStates: [{ sym: deploySym, state: 'position' }].concat((ag.symbolStates || []).filter(item => item.sym !== deploySym).map(item => ({ ...item }))), qty, targetQty: qty, side: 'buy', mode: tradeMode, account: acctId(), accountName: acc.name, accountCurrency: accountCurrency(acc), entry: px, signalPrice, cost, capital, allocPct, riskPct, maxLoss, maxLossAccount, drawdownLimit, pnl: 0, peakPnl: 0, maxDrawdownPct: 0, pnlHistory: [0], ticks: 0, alert: null, aiAnalysisEnabled: false, aiAnalysisGenerated: false, aiAnalysisGeneratedAt: null, aiAnalysisSnapshot: null, tp: +(px * (1 + tpPct)).toFixed(2), sl: +(px * (1 - slPct)).toFixed(2), trail: +(px * slPct).toFixed(2), factor: curFactor().n, barIndex: Math.max(0, PandaChart.candles.length - 1), strategyInstanceId: `SI-${traceSuffix}`, signalId: `SG-${traceSuffix}`, riskDecisionId: `RK-${traceSuffix}`, executionId: `EX-${traceSuffix}`, dataVersion: feed.dataVersion, dataLatencyMs, orderLatencyMs: 62, fillLatencyMs: 774, traceStartedAt, lastHeartbeatAt: traceStartedAt, computeRatePerHour: 10, computeChargedAt: traceStartedAt });
    const launchedAgent = runningAgents[runningAgents.length - 1];
    if (shouldScheduleDemoAlert) scheduleDemoStrategyAlert(launchedAgent);
    strategyReviewMode = tradeMode; selectedReviewAgentUid = uid;
    ensureAccountEquitySeries(acctId());
    recordAccountEquity(acctId());
    orderRecords.unshift({ id: orderId, agentUid: uid, account: acctId(), sym: deploySym, market: market.market, currency: market.currency, boardLot: market.boardLot, side: 'buy', qty, filled: qty, price: px, signalPrice, type: '策略市價', status: 'filled', source: ag.name, time: '剛剛', updated: '剛剛', note: '部署校驗通過，策略首筆訂單全部成交', signalId: `SG-${traceSuffix}`, riskDecisionId: `RK-${traceSuffix}`, executionId: `EX-${traceSuffix}`, dataVersion: feed.dataVersion });
    recordStrategyAnalysisEvent(launchedAgent, 'signal', { side: 'buy', qty, price: signalPrice });
    recordStrategyAnalysisEvent(launchedAgent, 'risk', { side: 'buy', qty, price: px });
    recordStrategyAnalysisEvent(launchedAgent, 'submitted', { orderId, side: 'buy', qty, price: px });
    recordStrategyAnalysisEvent(launchedAgent, 'filled', { orderId, side: 'buy', qty, price: px, signalPrice, first: true });
    logAudit('策略部署', `${ag.name} 已啟動`, `${tradeMode === 'live' ? '實盤' : '模擬盤'} · ${market.label} · 分配 ${allocPct}% · 單筆風險 ${riskPct}% · 回撤 ${drawdownLimit}% 停止`);
    logStrategyRuntime('info', `${ag.name} · 進程已啟動`, `${tradeMode === 'live' ? '實盤' : '模擬盤'} · ${market.label} · 資金分配 ${allocPct}% · 算力 10/小時`, acctId(), uid);
    logStrategyRuntime('info', '風控與行情訂閱正常', `單筆風險 ${riskPct}% · 最大回撤 ${drawdownLimit}% · ${feed.provider} ${feed.latencyMs}ms`, acctId(), uid);
    logStrategyRuntime('info', `${orderId} · 首筆委託已成交`, `${deploySym} 買入 ${quantityLabel(deploySym, qty)} @ ${px.toFixed(2)} ${market.currency} · 策略市價`, acctId(), uid);
    closeModal(); renderTrade(); startPnlTick(); syncAgentMarkers();
    if (curTab === 'factor') renderFactor();
    toast(`已部署「${ag.name}」· 風險預算與交易點已同步`, 'ai');
  }
  function strategyHistoryBasis(agent, side) {
    const rules = {
      mom: side === 'buy' ? '放量突破區間高點，動量與趨勢過濾同時通過' : '動量衰減並跌破移動止盈線',
      rev: side === 'buy' ? '價格進入均值回歸區間，訂單流背離確認' : '價格回歸均值上沿，達到策略退出條件',
      flow: side === 'buy' ? '主動買盤與大單方向一致，壓力閾值通過' : '反向掃單增加，訂單流退出條件觸發',
      earn: side === 'buy' ? '財報後量價延續，波動率條件通過' : '漂移動能回落，事件窗口退出',
      hk: side === 'buy' ? '正股與衍生品價差達到對沖建倉閾值' : '價差收斂，組合對沖退出條件觸發',
    };
    return rules[agent.id] || (side === 'buy' ? '策略入場規則與風控條件同時通過' : '策略退出規則觸發');
  }

  function formatStrategyHistoryTime(time) {
    if (!time) return '—';
    const date = new Date(time);
    const datePart = `${String(date.getFullYear()).slice(-2)}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
    if (String(curTF).toLowerCase() === '1d') return datePart;
    return `${datePart} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }

  function buildStrategyHistoryMarkers(agent) {
    const candles = PandaChart.candles || [];
    if (agent.sym !== cur || candles.length < 36) return [];
    const end = Math.max(28, Math.min(candles.length - 8, Number(agent.barIndex == null ? candles.length - 1 : agent.barIndex) - 5));
    const start = Math.max(5, end - 105);
    const count = 6;
    const indexes = Array.from({ length: count }, (_, i) => Math.round(start + (end - start) * (i + 1) / (count + 1)));
    const points = indexes.map((barIndex, i) => {
      const candle = candles[barIndex];
      const side = i % 2 === 0 ? 'buy' : 'sell';
      const spread = Math.max(.01, candle.high - candle.low);
      const px = side === 'buy' ? candle.low + spread * .3 : candle.high - spread * .3;
      return { barIndex, candle, side, px: +px.toFixed(2) };
    });
    return points.map((point, i) => {
      const pairBuy = point.side === 'buy' ? point : points[i - 1];
      const pairSell = point.side === 'sell' ? point : points[i + 1];
      const returnPct = pairBuy && pairSell && pairBuy.px ? (pairSell.px / pairBuy.px - 1) * 100 : null;
      return {
        uid: `history_${agent.uid}_${i}`, agentUid: agent.uid, sym: agent.sym, side: point.side, mode: 'history',
        px: point.px, qty: agent.qty, barIndex: point.barIndex, source: 'strategy-history', strategy: agent.name,
        factor: agent.factor, time: formatStrategyHistoryTime(point.candle.time),
        triggerBasis: strategyHistoryBasis(agent, point.side), result: returnPct == null ? '等待後續退出記錄' : `本輪 ${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}%`,
        returnPct, dataVersion: agent.dataVersion, accountName: '策略歷史記錄',
      };
    });
  }

  function buildDemoSignalMarkers() {
    const candles = PandaChart.candles || [];
    if (candles.length < 48) return [];
    const configs = [
      { ratio: .56, side: 'buy', confidence: 86, basis: '趋势突破与成交量扩张同时通过' },
      { ratio: .76, side: 'sell', confidence: 79, basis: '短期动量转弱并跌破移动保护线' },
    ];
    return configs.map((config, index) => {
      const barIndex = Math.max(8, Math.min(candles.length - 8, Math.round((candles.length - 1) * config.ratio)));
      const candle = candles[barIndex];
      const spread = Math.max(.01, candle.high - candle.low);
      const px = config.side === 'buy' ? candle.low + spread * .22 : candle.high - spread * .22;
      return {
        uid: `demo_signal_${cur}_${curTF}_${index}`, sym: cur, side: config.side, mode: 'demo',
        px: +px.toFixed(2), qty: 0, barIndex, source: 'strategy-signal', strategy: 'AI 趨勢信號',
        factor: '動量 + 趨勢一致性', time: formatStrategyHistoryTime(candle.time),
        triggerBasis: config.basis, confidence: config.confidence, statusText: '僅演示 · 尚未下單',
        signalId: `SG-DEMO-${cur}-${index + 1}`, dataVersion: marketDataSnapshot(cur).dataVersion,
      };
    });
  }

  function buildDemoCriticalMarkers() {
    const candles = PandaChart.candles || [];
    if (candles.length < 36) return [];
    const barIndex = Math.max(12, Math.min(candles.length - 6, Math.round((candles.length - 1) * .86)));
    const candle = candles[barIndex];
    const spread = Math.max(.01, candle.high - candle.low);
    return [{
      uid: `demo_critical_${cur}_${curTF}`, sym: cur, px: +(candle.high + spread * .16).toFixed(2), barIndex,
      strategy: '風險監控', title: '波動與滑點同時超限', detail: '短时波动扩大，预估滑点超过策略阈值；系统暂停新增委托。',
      severity: 'critical', demo: true,
    }];
  }

  // 把策略、因子與復盤成交同步到 K 線圖（圖表按當前標的過濾顯示）
  function syncAgentMarkers() {
    const accountAgents = runningAgents.filter(a => a.account === acctId());
    const accountTrades = tradeEvents.filter(t => !t.account || t.account === acctId());
    const reviewAgent = curTab === 'factor' ? activeReviewAgent().agent : null;
    const visibleAgents = reviewAgent ? [reviewAgent] : accountAgents;
    const visibleTrades = reviewAgent ? tradeEvents.filter(t => t.agentUid === reviewAgent.uid) : accountTrades;
    const runningHistoryAgents = visibleAgents.filter(agent => !accountHalted(agent.account));
    strategyHistoryTradeMarkers = runningHistoryAgents.flatMap(buildStrategyHistoryMarkers).concat(buildDemoSignalMarkers());
    const selectedRiskAgent = selectedTradeContext && selectedTradeContext.agentUid && selectedTradeContext.source !== 'order-process'
      ? visibleAgents.find(a => a.uid === selectedTradeContext.agentUid)
      : null;
    PandaChart.setAgentMarkers(selectedRiskAgent ? [{
      uid: selectedRiskAgent.uid, sym: selectedRiskAgent.sym, name: selectedRiskAgent.name, side: selectedRiskAgent.side, entry: selectedRiskAgent.entry, pnl: selectedRiskAgent.pnl,
      mode: selectedRiskAgent.mode, tp: selectedRiskAgent.tp, sl: selectedRiskAgent.sl, strategy: selectedRiskAgent.name, factor: selectedRiskAgent.factor
    }] : []);
    const fillMarkers = markerLayerState.fills ? visibleTrades.concat(visibleAgents.map(a => ({
      uid: 'entry_' + a.uid, sym: a.sym, side: a.side, mode: a.mode, px: a.entry,
      qty: a.qty, barIndex: a.barIndex, source: 'strategy', strategy: a.name,
      orderId: a.orderId, account: a.account, accountName: a.accountName, factor: a.factor, pnl: a.pnl,
      signalId: a.signalId, riskDecisionId: a.riskDecisionId, executionId: a.executionId,
      signalPrice: a.signalPrice, dataVersion: a.dataVersion, agentUid: a.uid,
      traceStartedAt: a.traceStartedAt,
      dataLatencyMs: a.dataLatencyMs, orderLatencyMs: a.orderLatencyMs, fillLatencyMs: a.fillLatencyMs,
      riskPct: a.riskPct, allocPct: a.allocPct, drawdownLimit: a.drawdownLimit
    }))) : [];
    const orderProcessMarkers = orderRecords.filter(order => order.account === acctId() && (
      (markerLayerState.critical && ['partial', 'rejected'].includes(order.status))
      || (selectedTradeContext && selectedTradeContext.id === `order_${order.id}`)
    )).map(order => ({
      uid: `order_${order.id}`, orderId: order.id, sym: order.sym, side: order.side, mode: tradeMode,
      px: Number(order.price), qty: order.qty, barIndex: Math.max(0, PandaChart.candles.length - 1),
      source: 'order-process', processStatus: order.status, strategy: order.source, account: order.account,
      signalPrice: order.signalPrice || order.price, signalId: order.signalId, riskDecisionId: order.riskDecisionId,
      executionId: order.executionId, dataVersion: order.dataVersion, agentUid: order.agentUid,
    }));
    PandaChart.setTradeMarkers((markerLayerState.signals ? strategyHistoryTradeMarkers : []).concat(fillMarkers, orderProcessMarkers));
    const runtimeAlerts = visibleAgents.filter(a => a.alert).map(a => ({
      uid: 'alert_' + a.uid, sym: a.sym, px: Number(a.alert.price || a.entry),
      barIndex: a.alert.barIndex == null ? Math.max(0, PandaChart.candles.length - 1) : a.alert.barIndex,
      strategy: a.name, detail: a.alert.detail, agentUid: a.uid
    }));
    PandaChart.setAlertMarkers(markerLayerState.critical ? runtimeAlerts.concat(buildDemoCriticalMarkers()) : []);
    renderLegend();
    renderTradingContext();
  }
  // 點擊圖上持倉徽標 → 切到該策略所屬賬戶並高亮其卡片
  function locateAgent(uid) {
    const a = runningAgents.find(x => x.uid === uid); if (!a) return;
    selectedTradeContext = { type: 'strategy', agentUid: a.uid, symbol: a.sym, markerId: 'entry_' + a.uid };
    strategyReviewMode = a.mode;
    tradeMode = a.mode;
    if (a.mode === 'live') activeBroker = a.account;
    else activeSimAccount = a.account;
    select(a.sym, true);
    PandaChart.focusAlertMarkerIds([]);
    PandaChart.focusTradeMarkers([]); PandaChart.focusTradeMarkerIds(['entry_' + a.uid]);
    if (!tradeOpen) toggleTrade(true); else { renderTrade(); }
    setTimeout(() => {
      const card = document.getElementById('agcard_' + uid);
      if (card) { card.classList.add('locate'); card.scrollIntoView({ block: 'nearest' }); setTimeout(() => card.classList.remove('locate'), 1700); }
    }, 40);
  }
  function locateStrategyChart(uid, preferred = '') {
    const a = runningAgents.find(x => x.uid === uid); if (!a) return;
    const locateAlert = preferred === 'alert' || Boolean(a.alert);
    if (locateAlert && a.alert) {
      openTradeMarkerDetail('entry_' + a.uid, { type: '策略預警', title: a.alert.title, detail: `${a.alert.detail}${a.alert.eventId ? ` · 統一事件 ${a.alert.eventId}` : ''}`, alert: true, barIndex: a.alert.barIndex });
      return;
    }
    openTradeMarkerDetail('entry_' + a.uid, { type: '策略卡', title: a.name, detail: `運行狀態 ${strategyRuntimeHealth(a).text} · 點位與解釋使用同一事件上下文`, barIndex: a.barIndex });
  }
  function tradeMarkerItem(uid) {
    const id = String(uid);
    const history = strategyHistoryTradeMarkers.find(item => String(item.uid) === id);
    const trade = tradeEvents.find(t => String(t.uid) === id);
    const processOrder = id.startsWith('order_') ? orderRecords.find(order => `order_${order.id}` === id) : null;
    const agent = id.startsWith('entry_') ? runningAgents.find(a => 'entry_' + a.uid === id) : null;
    return history || trade || (processOrder ? { uid: id, orderId: processOrder.id, account: processOrder.account, sym: processOrder.sym, side: processOrder.side, mode: brokerById(processOrder.account) ? 'live' : 'sim', px: processOrder.price, qty: processOrder.qty, filled: processOrder.filled, status: processOrder.status, source: 'order-process', strategy: processOrder.source, accountName: (accountByAnyId(processOrder.account) || {}).name || '當前賬戶', time: processOrder.time, signalPrice: processOrder.signalPrice || processOrder.price, signalId: processOrder.signalId, riskDecisionId: processOrder.riskDecisionId, executionId: processOrder.executionId, dataVersion: processOrder.dataVersion, agentUid: processOrder.agentUid } : agent ? { uid: id, orderId: agent.orderId, account: agent.account, sym: agent.sym, side: agent.side, mode: agent.mode, px: agent.entry, qty: agent.qty, pnl: agent.pnl, source: 'strategy', strategy: agent.name, factor: agent.factor, accountName: agent.accountName, stop: agent.sl, time: '策略啟動時', agentUid: agent.uid, signalId: agent.signalId, riskDecisionId: agent.riskDecisionId, executionId: agent.executionId, signalPrice: agent.signalPrice, dataVersion: agent.dataVersion, traceStartedAt: agent.traceStartedAt, dataLatencyMs: agent.dataLatencyMs, orderLatencyMs: agent.orderLatencyMs, fillLatencyMs: agent.fillLatencyMs, riskPct: agent.riskPct, allocPct: agent.allocPct, drawdownLimit: agent.drawdownLimit } : null);
  }
  function tradeMarkerSourceName(item) {
    return item.source === 'order-process' ? (['partial', 'rejected'].includes(item.status) ? '訂單異常' : '定位訂單') : item.source === 'strategy-signal' ? '策略信號' : item.source === 'strategy-history' ? '策略歷史 B/S' : item.source === 'account-close' ? '賬戶風控平倉' : item.source === 'strategy' ? '賬戶實際成交' : '策略成交';
  }
  function tradeMarkerMetrics(item) {
    const signalPx = Number(item.signalPrice || +(item.px * (item.side === 'sell' ? 1.0004 : .9996)).toFixed(2));
    const slippage = item.px ? (item.px / signalPx - 1) * 100 : 0;
    return { signalPx, slippage };
  }
  function positionTradeMarkerPopover(payload, pop = $('#tradeMarkerPop')) {
    if (!pop || !payload) return;
    const r = pop.getBoundingClientRect();
    const bounds = payload.bounds || { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
    const gap = 14;
    let left = payload.x + gap;
    if (left + r.width > bounds.right - 8) left = payload.x - r.width - gap;
    const minLeft = Math.max(8, bounds.left + 8);
    const maxLeft = Math.max(minLeft, bounds.right - r.width - 8);
    left = Math.max(minLeft, Math.min(left, maxLeft));
    let top = payload.y - r.height / 2;
    const canFitVertically = bounds.bottom - bounds.top >= r.height + 16;
    const minTop = canFitVertically ? bounds.top + 8 : 8;
    const maxTop = canFitVertically ? bounds.bottom - r.height - 8 : window.innerHeight - r.height - 8;
    top = Math.max(minTop, Math.min(top, maxTop));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }
  function renderTradeMarkerPopover() {
    const pop = $('#tradeMarkerPop');
    const payload = tradeMarkerPopoverPayload;
    if (!pop || !payload) return;
    const ids = payload.ids.filter(id => tradeMarkerItem(id));
    if (!ids.length) { hideTradeMarkerPopover(true); return; }
    tradeMarkerPopoverIndex = Math.max(0, Math.min(tradeMarkerPopoverIndex, ids.length - 1));
    payload.ids = ids;
    const item = tradeMarkerItem(ids[tradeMarkerPopoverIndex]);
    const { signalPx, slippage } = tradeMarkerMetrics(item);
    const buy = item.side !== 'sell';
    const historical = item.source === 'strategy-history';
    const signalDemo = item.source === 'strategy-signal';
    const process = item.source === 'order-process';
    const market = symbolMarketProfile(item.sym);
    const strategyLabel = item.strategy || '—';
    const pnl = Number.isFinite(Number(item.pnl)) ? Number(item.pnl) : null;
    const confirmStatus = process ? `${orderStatus(item.status)} · ${['partial', 'rejected'].includes(item.status) ? '已併入嚴重異常' : '由訂單詳情臨時定位'}` : signalDemo ? '策略計算已完成 · 尚未生成訂單' : historical ? '歷史策略記錄 · 非當前賬戶成交' : item.mode === 'live' ? '券商成交回報已確認' : '模擬撮合已完成';
    pop.innerHTML = `
      <div class="trade-pop-head">
        <span class="trade-pop-side ${buy ? 'buy' : 'sell'} ${historical ? 'history' : ''} ${signalDemo ? 'signal' : ''} ${process ? 'process' : ''}">${process ? 'O' : signalDemo ? (buy ? '↑' : '↓') : buy ? 'B' : 'S'}</span>
        <div class="trade-pop-title"><b>${item.sym} · ${tradeMarkerSourceName(item)}</b><span>${item.time || '剛剛'} · ${signalDemo ? '圖表演示事件' : historical ? '歷史策略運行記錄' : process ? orderStatus(item.status) : item.mode === 'live' ? '實盤資金' : '模擬盤'}</span></div>
        ${tradeMarkerPopoverPinned ? `<span class="trade-pop-pin" title="浮層已固定">${IC('lock', 12)}</span><button class="trade-pop-close" onclick="App.unpinTradeMarker()" aria-label="取消固定並關閉" title="取消固定並關閉">×</button>` : ''}
      </div>
      ${signalDemo ? `<div class="trade-pop-grid history-grid">
        <div><span>信號價格</span><b class="${buy ? 'up' : 'down'}">${Number(item.px).toFixed(2)} ${market.currency}</b></div>
        <div><span>信號方向</span><b>${buy ? '看多 ↑' : '看空 ↓'}</b></div>
        <div><span>策略</span><b>${strategyLabel}</b></div>
        <div><span>置信度</span><b>${item.confidence}%</b></div>
        <div class="wide"><span>觸發依據</span><b>${item.triggerBasis}</b></div>
        <div><span>後續狀態</span><b>${item.statusText}</b></div>
      </div>
      <div class="trade-history-proof">${IC('info', 11)} 蓝色菱形表示策略信号，仅用于演示信号层；它不代表订单或成交。</div>` : historical ? `<div class="trade-pop-grid history-grid">
        <div><span>歷史信號價</span><b class="${buy ? 'up' : 'down'}">${Number(item.px).toFixed(2)} ${market.currency}</b></div>
        <div><span>信號方向</span><b>${buy ? 'B · 策略買入' : 'S · 策略賣出'}</b></div>
        <div><span>策略</span><b title="${strategyLabel}">${strategyLabel}</b></div>
        <div><span>信號時間</span><b>${item.time || '—'}</b></div>
        <div class="wide"><span>觸發依據</span><b title="${item.triggerBasis || '策略規則觸發'}">${item.triggerBasis || '策略規則觸發'}</b></div>
        <div><span>該輪結果</span><b class="${Number(item.returnPct) >= 0 ? 'up' : 'down'}">${item.result || '—'}</b></div>
      </div>
      <div class="trade-history-proof">${IC('info', 11)} 來自該策略的歷史運行記錄，用於核對策略行為；空心圓標不同於當前賬戶的實心三角成交點。</div>` : process ? `<div class="trade-pop-grid">
        <div><span>訂單狀態</span><b class="${item.status === 'rejected' ? 'down' : ''}">${orderStatus(item.status)}</b></div>
        <div><span>委託 / 成交</span><b>${quantityLabel(item.sym, item.qty, true)} / ${quantityLabel(item.sym, item.filled || 0, true)}</b></div>
        <div><span>委託價格</span><b>${Number(item.px).toFixed(2)} ${market.currency}</b></div>
        <div><span>訂單編號</span><b>${item.orderId}</b></div>
        <div><span>交易賬戶</span><b>${item.accountName || '當前賬戶'}</b></div>
        <div><span>策略</span><b>${strategyLabel}</b></div>
      </div>` : `<div class="trade-pop-grid">
        <div><span>實際成交</span><b class="${buy ? 'up' : 'down'}">${Number(item.px).toFixed(2)} ${market.currency}</b></div>
        <div><span>成交數量</span><b>${quantityLabel(item.sym, item.qty)}</b></div>
        <div><span>交易賬戶</span><b>${item.accountName || '復盤對比'}</b></div>
        <div><span>策略</span><b title="${strategyLabel}">${strategyLabel}</b></div>
        <div><span>信號價格</span><b>${signalPx.toFixed(2)} ${market.currency}</b></div>
        <div><span>成交滑點</span><b class="${Math.abs(slippage) > .05 ? 'down' : ''}">${slippage >= 0 ? '+' : ''}${slippage.toFixed(2)}%</b></div>
        <div><span>訂單編號</span><b title="${item.orderId || '—'}">${item.orderId || '—'}</b></div>
        <div><span>${item.side === 'sell' ? '實現盈虧' : '持倉浮盈虧'}</span><b class="${pnl == null ? '' : pnl >= 0 ? 'up' : 'down'}">${pnl == null ? '—' : fmtSymbolMoney(pnl, item.sym, true)}</b></div>
      </div>`}
      ${!historical && item.signalId ? `<div class="trade-pop-trace"><span title="${item.signalId}">信號</span><i></i><span title="${item.riskDecisionId}">風控${item.status === 'rejected' ? '拒絕' : '通過'}</span><i></i><span title="${item.orderId}">委託</span><i></i><span title="${item.executionId}">${item.status === 'rejected' ? '未成交' : '成交確認'}</span></div>` : ''}
      <div class="trade-pop-foot">
        ${ids.length > 1 ? `<div class="trade-pop-page"><button onclick="App.stepTradeMarker(-1)" aria-label="上一筆成交">‹</button><span>${tradeMarkerPopoverIndex + 1} / ${ids.length}</span><button onclick="App.stepTradeMarker(1)" aria-label="下一筆成交">›</button></div>` : ''}
        ${signalDemo ? '' : `<button class="trade-pop-detail" onclick="App.tradeMarkerDetail('${String(item.uid)}')">查看事件解釋 ${IC('caret', 10)}</button>`}
        <span class="trade-pop-source">${tradeMarkerSourceName(item)} · ${confirmStatus}</span>
      </div>`;
    pop.classList.add('on');
    positionTradeMarkerPopover(payload);
  }
  function hideTradeMarkerPopover(force = false) {
    clearTimeout(tradeMarkerShowTimer);
    clearTimeout(tradeMarkerHideTimer);
    tradeMarkerPendingKey = '';
    if (tradeMarkerPopoverPinned && !force) return;
    const pop = $('#tradeMarkerPop');
    if (pop) pop.classList.remove('on');
    tradeMarkerPopoverPayload = null;
    tradeMarkerPopoverIndex = 0;
    if (force) tradeMarkerPopoverPinned = false;
  }
  function scheduleTradeMarkerHide() {
    if (tradeMarkerPopoverPinned) return;
    clearTimeout(tradeMarkerHideTimer);
    tradeMarkerHideTimer = setTimeout(() => hideTradeMarkerPopover(), 150);
  }
  function hoverTradeMarker(payload, meta = {}) {
    if (!payload) {
      clearTimeout(tradeMarkerShowTimer);
      tradeMarkerPendingKey = '';
      if (meta.immediate) hideTradeMarkerPopover(true);
      else scheduleTradeMarkerHide();
      return;
    }
    if (tradeMarkerPopoverPinned) return;
    clearTimeout(tradeMarkerHideTimer);
    const key = payload.ids.join('|');
    const currentKey = tradeMarkerPopoverPayload ? tradeMarkerPopoverPayload.ids.join('|') : '';
    if (key === currentKey && $('#tradeMarkerPop').classList.contains('on')) return;
    if (key === tradeMarkerPendingKey) return;
    clearTimeout(tradeMarkerShowTimer);
    tradeMarkerPendingKey = key;
    tradeMarkerShowTimer = setTimeout(() => {
      tradeMarkerPendingKey = '';
      tradeMarkerPopoverPayload = { ids: payload.ids.slice(), x: payload.x, y: payload.y, bounds: payload.bounds };
      tradeMarkerPopoverIndex = 0;
      renderTradeMarkerPopover();
    }, 90);
  }
  function toggleTradeMarkerPin(payload) {
    if (!payload) { hideTradeMarkerPopover(true); clearTradeContext(); return; }
    clearTimeout(tradeMarkerShowTimer);
    clearTimeout(tradeMarkerHideTimer);
    const key = payload.ids.join('|');
    const currentKey = tradeMarkerPopoverPayload ? tradeMarkerPopoverPayload.ids.join('|') : '';
    if (tradeMarkerPopoverPinned && key === currentKey) {
      tradeMarkerPopoverPinned = false;
      renderTradeMarkerPopover();
      return;
    }
    tradeMarkerPopoverPinned = true;
    tradeMarkerPopoverPayload = { ids: payload.ids.slice(), x: payload.x, y: payload.y, bounds: payload.bounds };
    tradeMarkerPopoverIndex = 0;
    renderTradeMarkerPopover();
  }
  function unpinTradeMarker() { hideTradeMarkerPopover(true); }
  function stepTradeMarker(delta) {
    if (!tradeMarkerPopoverPayload || tradeMarkerPopoverPayload.ids.length < 2) return;
    const total = tradeMarkerPopoverPayload.ids.length;
    tradeMarkerPopoverIndex = (tradeMarkerPopoverIndex + delta + total) % total;
    renderTradeMarkerPopover();
  }

  function traceClock(base, offset = 0) {
    if (!Number.isFinite(Number(base))) return offset < 50 ? '09:31:04.120' : offset < 100 ? '09:31:04.182' : offset < 500 ? '09:31:04.244' : '09:31:05.018';
    const d = new Date(Number(base) + offset);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}.${String(d.getMilliseconds()).padStart(3, '0')}`;
  }

  function executionExplanation(item, order = null, options = {}) {
    const agent = item.agentUid ? runningAgents.find(a => a.uid === item.agentUid) : null;
    const resolvedOrder = order || orderRecords.find(o => o.id === item.orderId) || {};
    const status = resolvedOrder.status || 'filled';
    const accountId = item.account || resolvedOrder.account || (agent || {}).account || acctId();
    const budget = accountRiskBudget(accountId || activeSimAccount);
    const { signalPx, slippage } = tradeMarkerMetrics(item);
    const qty = Number(item.qty || resolvedOrder.qty || 0);
    const px = Number(item.px || resolvedOrder.price || 0);
    const market = symbolMarketProfile(item.sym || resolvedOrder.sym || (agent || {}).sym || cur);
    const feed = marketDataSnapshot(item.sym || resolvedOrder.sym || (agent || {}).sym || cur);
    const signalId = item.signalId || resolvedOrder.signalId || `SG-${String(item.orderId || item.uid).replace(/[^a-zA-Z0-9]/g, '')}`;
    const riskId = item.riskDecisionId || resolvedOrder.riskDecisionId || `RK-${String(item.orderId || item.uid).replace(/[^a-zA-Z0-9]/g, '')}`;
    const orderId = item.orderId || resolvedOrder.id || '—';
    const executionId = item.executionId || resolvedOrder.executionId || (status === 'rejected' ? '未生成' : `EX-${String(orderId).replace(/[^a-zA-Z0-9]/g, '')}`);
    const dataVersion = item.dataVersion || resolvedOrder.dataVersion || feed.dataVersion;
    const base = item.traceStartedAt || (agent || {}).traceStartedAt;
    const orderLatency = Number(item.orderLatencyMs || (agent || {}).orderLatencyMs || 62);
    const fillLatency = Number(item.fillLatencyMs || (agent || {}).fillLatencyMs || 774);
    const dataLatency = Number(item.dataLatencyMs || (agent || {}).dataLatencyMs || feed.latencyMs);
    const rejected = status === 'rejected';
    const partial = status === 'partial';
    const filled = status === 'filled' || partial;
    const manualAction = item.source === 'account-close';
    const basis = manualAction ? '用戶發起賬戶級平倉，跳過策略信號規則' : agent ? strategyHistoryBasis(agent, item.side) : '策略入場條件、因子閾值與交易時段條件同時滿足';
    const factorName = item.factor || (agent || {}).factor || '策略核心因子';
    const riskPct = Number(item.riskPct || (agent || {}).riskPct || 1);
    const accountName = item.accountName || (agent || {}).accountName || (simAccountById(accountId) || brokerById(accountId) || {}).name || '當前賬戶';
    const costs = estimatedTradingCosts(item.sym || resolvedOrder.sym || (agent || {}).sym || cur, qty, px, item.side || resolvedOrder.side || 'buy');
    const dataFresh = feed.status === 'connected' && dataLatency <= 500;
    const channelReady = feed.status === 'connected' && (item.mode !== 'live' || ((reconciliationState[accountId] || {}).status === 'matched'));
    const steps = [
      {
        n: manualAction ? '操作指令' : options.orderDetail ? '訂單來源' : '策略信號',
        id: signalId, t: traceClock(base, 0), state: 'done',
        d: manualAction ? '用戶確認平倉範圍' : options.orderDetail ? `${resolvedOrder.source || item.strategy || '策略'} · 已生成本次委託` : `${basis}`,
      },
      { n: '賬戶風控', id: riskId, t: traceClock(base, 62), state: rejected ? 'fail' : 'done', d: rejected ? (resolvedOrder.note || '風控拒絕本次委託') : `單筆風險 ${riskPct.toFixed(1)}% ≤ ${budget.strategyRisk}%` },
      { n: '委託提交', id: orderId, t: rejected ? '未提交' : traceClock(base, 124), state: rejected ? 'blocked' : 'done', d: rejected ? '風控未通過，未發往券商' : `${resolvedOrder.type || '策略市價'} · ${quantityLabel(item.sym || resolvedOrder.sym, qty)} · ${market.currency}` },
      { n: rejected ? '未成交' : partial ? '部分成交' : '成交確認', id: executionId, t: rejected ? '—' : traceClock(base, 124 + fillLatency), state: rejected ? 'blocked' : filled ? 'done' : 'waiting', d: rejected ? '無券商成交回報' : `${quantityLabel(item.sym || resolvedOrder.sym, resolvedOrder.filled ?? qty, true)}/${quantityLabel(item.sym || resolvedOrder.sym, resolvedOrder.qty ?? qty, true)} @ ${px.toFixed(2)} ${market.currency}` },
    ];
    const orderChecks = [
      { n: '行情新鮮度', v: feed.status === 'connected' ? `${feed.providerShort} ${dataLatency}ms / 上限 500ms` : `${feed.integrity} · 最後 Tick ${feed.lastTick}`, pass: dataFresh },
      { n: '交易時段', v: `${market.exchangeTime} · ${market.phase} · ${market.timezone}`, pass: true },
      { n: '數量與價位規則', v: `${quantityLabel(item.sym || resolvedOrder.sym, qty)} · 最小價位 ${market.tickSize.toFixed(2)} ${market.currency}${market.market === 'hk' ? ` · 每手 ${market.boardLot} 股` : ''}`, pass: true },
    ];
    const rules = manualAction ? [
      { n: '操作權限', v: '賬戶持有人已確認', pass: true },
      { n: '持倉可用量', v: `${quantityLabel(item.sym || resolvedOrder.sym, qty)}可平`, pass: true },
      { n: '撤單與平倉順序', v: '先撤未成交委託，再提交平倉', pass: true },
    ] : options.orderDetail ? orderChecks : [
      { n: '策略入場規則', v: basis, pass: true },
      { n: '因子快照', v: `${factorName} · 78.4 / 閾值 70`, pass: true },
      ...orderChecks,
    ];
    const riskChecks = [
      { n: '賬戶與通道', v: item.mode === 'live' ? `${accountName} · ${channelReady ? '券商連接與對賬正常' : '連接或對賬需要處理'}` : `${accountName} · ${channelReady ? '模擬撮合正常' : '行情連接需要處理'}`, pass: channelReady },
      { n: '單筆風險', v: `${riskPct.toFixed(1)}% / 上限 ${budget.strategyRisk}%`, pass: riskPct <= budget.strategyRisk },
      { n: '資金使用率', v: `${Math.min(budget.usage - 4.8, 68.2).toFixed(1)}% / 上限 ${budget.usage}%`, pass: true },
      { n: '持倉與重複訂單', v: rejected ? (resolvedOrder.note || '校驗未通過') : '一致 · 未發現重複委託', pass: !rejected },
      { n: '結算與匯率', v: `${market.currency} 結算${accountByAnyId(accountId) && accountCurrency(accountByAnyId(accountId)) !== market.currency ? ` · 折算為 ${accountCurrency(accountByAnyId(accountId))}（USD/HKD 7.80）` : ' · 與賬戶本位幣一致'}`, pass: true },
    ];
    return `<div class="explain-chain">${steps.map((step, index) => `<div class="explain-chain-step ${step.state}"><span class="explain-step-index">${step.state === 'done' ? IC('ok', 12) : index + 1}</span><div><header><b>${step.n}</b><time>${step.t}</time></header><strong title="${step.id}">${step.id}</strong><p>${step.d}</p></div></div>`).join('')}</div>
      ${options.orderDetail ? '' : `<div class="explain-columns"><section class="explain-section"><header><b>${manualAction ? '操作條件' : '信號規則與因子快照'}</b><span>觸發時刻</span></header><div class="explain-check-list">${rules.map(rule => `<div class="${rule.pass ? 'pass' : 'fail'}"><i>${IC(rule.pass ? 'ok' : 'warn', 11)}</i><span><b>${rule.n}</b><small>${rule.v}</small></span></div>`).join('')}</div></section>
      <section class="explain-section"><header><b>風控判斷</b><span>${rejected ? '拒絕' : '通過'}</span></header><div class="explain-check-list">${riskChecks.map(rule => `<div class="${rule.pass ? 'pass' : 'fail'}"><i>${IC(rule.pass ? 'ok' : 'warn', 11)}</i><span><b>${rule.n}</b><small>${rule.v}</small></span></div>`).join('')}</div></section></div>`}
      <section class="explain-section execution-section"><header><b>訂單與成交差異</b><span>${market.label} · ${resolvedOrder.type || '策略市價'}</span></header><div class="execution-metrics"><div><span>信號價</span><b>${signalPx.toFixed(2)} ${market.currency}</b></div><div><span>委託價</span><b>${px.toFixed(2)} ${market.currency}</b></div><div><span>成交均價</span><b>${rejected ? '—' : `${px.toFixed(2)} ${market.currency}`}</b></div><div><span>滑點</span><b class="${Math.abs(slippage) > .05 ? 'down-c' : ''}">${rejected ? '—' : `${slippage >= 0 ? '+' : ''}${slippage.toFixed(2)}%`}</b></div><div><span>預估費用</span><b title="${costs.detail}">${rejected ? fmtCurrency(0, market.currency) : fmtCurrency(Math.round(costs.total * 100), market.currency)}</b></div><div><span>信號→委託</span><b>${rejected ? '—' : orderLatency + 'ms'}</b></div><div><span>委託→成交</span><b>${rejected ? '—' : fillLatency + 'ms'}</b></div><div><span>成交來源</span><b>${item.mode === 'live' ? '券商回報' : '模擬撮合'}</b></div></div><div class="data-provenance">${IC('info', 12)} 費用原型估算：${costs.detail}；實際以交易所、券商與賬戶費率回報為準。</div></section>
      <div class="trace-id-grid"><span><b>策略實例</b>${item.agentUid || resolvedOrder.agentUid || '歷史策略'}</span><span><b>數據版本</b>${dataVersion}</span><span><b>信號 ID</b>${signalId}</span><span><b>風控 ID</b>${riskId}</span><span><b>訂單 ID</b>${orderId}</span><span><b>成交 ID</b>${executionId}</span></div>
      <div class="data-provenance">${IC('info', 12)} 所有結論均來自策略快照、風控結果、訂單狀態與${item.mode === 'live' ? '券商成交回報' : '模擬撮合記錄'}；原型數據僅供交互演示。</div>`;
  }

  function focusEventItem(item, options = {}) {
    if (!item) return;
    if (item.mode === 'live' && item.account) { tradeMode = 'live'; activeBroker = item.account; }
    else if (item.account && simAccountById(item.account)) { tradeMode = 'sim'; activeSimAccount = item.account; }
    if (item.source !== 'order-process') markerLayerState.fills = true;
    if (options.alert) markerLayerState.critical = true;
    if (item.sym && D.symbolMap[item.sym] && cur !== item.sym) select(item.sym, true);
    if (tradeOpen && !options.keepTradeOpen) toggleTrade(false);
    syncAgentMarkers();
    PandaChart.focusTradeMarkers([]);
    if (options.alert && item.agentUid) {
      PandaChart.focusTradeMarkerIds([]);
      PandaChart.focusAlertMarkerIds(['alert_' + item.agentUid]);
    } else {
      PandaChart.focusAlertMarkerIds([]);
      PandaChart.focusTradeMarkerIds([String(item.uid)]);
    }
    const fallbackAgent = item.agentUid ? runningAgents.find(agent => agent.uid === item.agentUid) : null;
    const barIndex = options.barIndex == null ? (item.barIndex == null ? (fallbackAgent ? fallbackAgent.barIndex : Math.max(0, PandaChart.candles.length - 1)) : item.barIndex) : options.barIndex;
    PandaChart.focusBar(barIndex == null ? Math.max(0, PandaChart.candles.length - 1) : barIndex, 48);
    showAlertLocateFeedback(`${item.sym} · ${options.type || tradeMarkerSourceName(item)}`, options.detail || `已定位同一事件 K 線 · ${Number(item.px).toFixed(2)}`);
  }

  function openTradeMarkerDetail(uid, options = {}) {
    const item = tradeMarkerItem(uid);
    if (!item) return;
    hideTradeMarkerPopover(true);
    const agent = item.agentUid ? runningAgents.find(a => a.uid === item.agentUid) : String(uid).startsWith('entry_') ? runningAgents.find(a => 'entry_' + a.uid === String(uid)) : null;
    selectedTradeContext = { type: 'event', id: String(uid), agentUid: agent ? agent.uid : null, symbol: item.sym, markerId: String(uid), source: item.source };
    focusEventItem(item, options);
    const sourceName = tradeMarkerSourceName(item);
    const { signalPx, slippage } = tradeMarkerMetrics(item);
    const order = orderRecords.find(o => o.id === item.orderId) || null;
    const contextBanner = options.title ? `<div class="event-context-banner ${options.alert ? 'alert' : ''}"><span>${IC(options.alert ? 'alert' : 'target', 14)}</span><div><b>${options.type || '事件'} · ${options.title}</b><small>${options.detail || '已定位到同一根 K 線与同一交易链路'}</small></div><em>${options.alert ? '嚴重異常' : '統一事件'}</em></div>` : '';
    const process = item.source === 'order-process';
    modal(IC(options.alert ? 'alert' : item.side === 'sell' ? 'trending-down' : 'trending-up', 17) + ` 事件解釋 · ${item.sym} ${process ? orderStatus(item.status) : item.side === 'sell' ? '賣出' : '買入'}`, `
      ${contextBanner}<div class="marker-detail-head"><div><span>來源</span><b>${sourceName}</b></div><div><span>環境</span><b class="${item.mode === 'live' ? 'live-env' : 'up-c'}">${item.mode === 'live' ? '實盤資金' : '模擬盤'}</b></div><div><span>${process ? '委託 / 成交' : '成交'}</span><b>${item.qty} / ${process ? item.filled || 0 : item.qty} 股 @ ${Number(item.px).toFixed(2)}</b></div><div><span>滑點</span><b>${process && item.status === 'rejected' ? '—' : `${slippage >= 0 ? '+' : ''}${slippage.toFixed(2)}%`}</b></div></div>
      ${executionExplanation(item, order, options)}`,
      [{ t: '關閉', cls: 'primary' }]);
  }
  function clearTradeContext() {
    if (!selectedTradeContext) return;
    selectedTradeContext = null;
    PandaChart.focusAlertMarkerIds([]);
    PandaChart.focusTradeMarkers([]); PandaChart.focusTradeMarkerIds([]);
    syncAgentMarkers();
    if (tradeOpen) renderTrade();
  }
  function flashAcctCol() {
    const c = document.getElementById('acctCol'); if (!c) return;
    c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash');
    setTimeout(() => { const e = document.getElementById('acctCol'); if (e) e.classList.remove('flash'); }, 1500);
  }
  function stopAgent(uid) {
    const a = runningAgents.find(agent => agent.uid === uid); if (!a) return;
    const account = accountByAnyId(a.account);
    const pendingOrders = orderRecords.filter(order => order.agentUid === uid && ['pending', 'partial'].includes(order.status));
    const otherStrategies = runningAgents.filter(agent => agent.account === a.account && agent.uid !== uid);
    const ordinaryPositions = (positionBook[a.account] || []).length;
    modal(IC('warn', 17) + ' 停止並平倉策略', `
      <div class="risk-confirm-context ${a.mode === 'live' ? 'live' : ''}"><span>作用賬戶</span><b>${account ? `${account.name} · ${account.acct}` : a.accountName}</b><em>${a.mode === 'live' ? '實盤資金' : '模擬環境'}</em></div>
      <div class="risk-impact-title">本次操作影響範圍</div>
      <div class="order-detail-summary"><div><span>停止策略</span><b>1 個 · ${a.name}</b></div><div><span>平倉持倉</span><b>${a.sym} ${quantityLabel(a.sym, a.qty)}</b></div><div><span>撤銷委託</span><b>${pendingOrders.length} 筆</b></div><div><span>預計結算 · ${symbolCurrency(a.sym)}</span><b class="${a.pnl >= 0 ? 'up-c' : 'down-c'}">${fmtSymbolMoney(a.pnl, a.sym, true)}</b></div></div>
      <div class="risk-impact-preserved"><b>${IC('ok', 12)} 明確保留</b><span>同賬戶其他 ${otherStrategies.length} 個策略繼續運行</span><span>${ordinaryPositions} 個普通持倉不受影響</span><span>其他賬戶不受影響</span></div>
      <div class="hint">确认后将按市价退出该策略持仓；成交后不可撤销。</div>`,
      [{ t: '取消' }, { t: '確認停止並平倉', cls: 'danger', onclick: `App.confirmStopAgent('${uid}')` }]);
  }
  function confirmStopAgent(uid) {
    const i = runningAgents.findIndex(a => a.uid === uid); if (i < 0) return;
    const a = runningAgents[i]; runningAgents.splice(i, 1);
    if (a.demoAlertTimer) { clearTimeout(a.demoAlertTimer); a.demoAlertTimer = null; }
    const settlementAccount = accountByAnyId(a.account);
    if (settlementAccount) settlementAccount.equity += valueInAccountCurrency(a.pnl, a.sym, settlementAccount);
    const orderId = 'SO-' + (++orderSeq);
    const markerId = 'tr' + (++tradeSeq);
    const exitExecutionId = `EX-${orderId.replace(/[^a-zA-Z0-9]/g, '')}`;
    tradeEvents.push({
      uid: markerId, orderId, sym: a.sym, market: a.market, currency: a.currency, side: 'sell', mode: a.mode,
      px: +(a.entry + a.pnl / (a.qty * 100)).toFixed(2), qty: a.qty,
      pnl: a.pnl,
      barIndex: Math.max(0, PandaChart.candles.length - 1), source: 'strategy',
      strategy: a.name, factor: a.factor, account: a.account, accountName: a.accountName, agentUid: a.uid,
      signalId: a.signalId, riskDecisionId: a.riskDecisionId, executionId: exitExecutionId, signalPrice: a.entry + a.pnl / (a.qty * 100), dataVersion: a.dataVersion
    });
    const exitPrice = +(a.entry + a.pnl / (a.qty * 100)).toFixed(2);
    orderRecords.filter(order => order.agentUid === uid && ['pending', 'partial'].includes(order.status)).forEach(order => { order.status = 'canceled'; order.updated = '剛剛'; order.note = '策略停止前已撤銷剩餘委託'; });
    orderRecords.unshift({ id: orderId, agentUid: a.uid, account: a.account, sym: a.sym, market: a.market, currency: a.currency, boardLot: a.boardLot, side: 'sell', qty: a.qty, filled: a.qty, price: exitPrice, type: '策略市價', status: 'filled', source: a.name, time: '剛剛', updated: '剛剛', note: '策略停止，退出訂單全部成交', signalId: a.signalId, riskDecisionId: a.riskDecisionId, executionId: exitExecutionId, dataVersion: a.dataVersion });
    recordStrategyAnalysisEvent(a, 'submitted', { orderId, side: 'sell', qty: a.qty, price: exitPrice });
    recordStrategyAnalysisEvent(a, 'exit', { orderId, side: 'sell', qty: a.qty, price: exitPrice, pnl: a.pnl, reason: '用戶停止策略', executionId: exitExecutionId, markerId });
    alertMessages.filter(x => x.agentUid === uid).forEach(x => { x.riskStatus = 'recovered'; });
    updateAlertSignal();
    logAudit('策略停止', `${a.name} 已平倉`, `${a.sym} ${quantityLabel(a.sym, a.qty)} · 結算 ${fmtSymbolMoney(a.pnl, a.sym, true)}`, a.account);
    logStrategyRuntime('info', `${a.name} · 已停止並平倉`, `${a.sym} ${quantityLabel(a.sym, a.qty)} · 結算 ${fmtSymbolMoney(a.pnl, a.sym, true)}`, a.account, a.uid);
    recordAccountEquity(a.account);
    closeModal(); renderTrade(); syncAgentMarkers();
    if (curTab === 'factor') renderFactor();
    toast(`已平倉「${a.name}」· 結算 ${fmtSymbolMoney(a.pnl, a.sym, true)}`, a.pnl >= 0 ? '' : 'warn');
  }
  function closeAll() {
    const acc = activeAcct();
    if (!acc) { toast('請先選擇賬戶', 'warn'); return; }
    const strategies = runningAgents.filter(a => a.account === acctId());
    const positions = positionsForAccount();
    if (!strategies.length && !positions.length) { toast('當前賬戶無持倉可平', 'warn'); return; }
    const total = strategies.reduce((s, a) => s + valueInAccountCurrency(a.pnl, a.sym, acc), 0) + positions.reduce((s, p) => s + valueInAccountCurrency(positionPnl(p), p.sym, acc), 0);
    const marketValue = positions.reduce((sum, p) => sum + valueInAccountCurrency(Math.round(D.symbolMap[p.sym].last * p.qty * 100), p.sym, acc), 0) + strategies.reduce((sum, a) => sum + valueInAccountCurrency(a.cost + a.pnl, a.sym, acc), 0);
    modal(IC('warn', 17) + ' 平掉本賬戶全部持倉', `
      <p style="line-height:1.7">將撤銷未成交訂單，並以<b>市價</b>平掉「<b style="color:var(--panda)">${acc.name} · ${acc.acct}</b>」下全部可交易持倉。</p>
      <div class="order-detail-summary" style="margin-top:12px"><div><span>普通持倉</span><b>${positions.length} 個標的</b></div><div><span>策略持倉</span><b>${strategies.length} 個策略</b></div><div><span>持倉市值 · ${accountCurrency(acc)}</span><b>${fmtAccountMoney(marketValue, acc)}</b></div><div><span>預計結算盈虧 · 本位幣折算</span><b class="${total >= 0 ? 'up-c' : 'down-c'}">${fmtAccountMoney(total, acc, true)}</b></div></div>
      <div class="hint">作用範圍僅限當前賬戶；其他模擬或實盤賬戶不受影響。平倉操作不可撤銷。</div>`,
      [{ t: '取消' }, { t: IC('clear', 14) + ' 確認平掉本賬戶', cls: 'danger', onclick: 'App.confirmCloseAll()' }]);
  }
  function confirmCloseAll() {
    const aid = acctId();
    const acc = activeAcct(); if (!aid || !acc) return;
    const strategies = runningAgents.filter(a => a.account === aid);
    const positions = [...positionsForAccount()];
    const total = strategies.reduce((s, a) => s + valueInAccountCurrency(a.pnl, a.sym, acc), 0) + positions.reduce((s, p) => s + valueInAccountCurrency(positionPnl(p), p.sym, acc), 0);
    strategies.forEach(a => {
      if (a.demoAlertTimer) { clearTimeout(a.demoAlertTimer); a.demoAlertTimer = null; }
      const orderId = 'SO-' + (++orderSeq); const exitPrice = +(a.entry + a.pnl / (a.qty * 100)).toFixed(2);
      const markerId = 'tr' + (++tradeSeq); const exitExecutionId = `EX-${orderId.replace(/[^a-zA-Z0-9]/g, '')}`;
      tradeEvents.push({ uid: markerId, orderId, sym: a.sym, market: a.market, currency: a.currency, side: 'sell', mode: a.mode, px: exitPrice, qty: a.qty, pnl: a.pnl, barIndex: Math.max(0, PandaChart.candles.length - 1), source: 'strategy', strategy: a.name, factor: a.factor, account: a.account, accountName: a.accountName, agentUid: a.uid, signalId: a.signalId, riskDecisionId: a.riskDecisionId, executionId: exitExecutionId, signalPrice: exitPrice, dataVersion: a.dataVersion });
      orderRecords.unshift({ id: orderId, agentUid: a.uid, account: a.account, sym: a.sym, market: a.market, currency: a.currency, boardLot: a.boardLot, side: 'sell', qty: a.qty, filled: a.qty, price: exitPrice, type: '策略市價', status: 'filled', source: a.name, time: '剛剛', updated: '剛剛', note: '賬戶平倉，策略退出訂單全部成交', signalId: a.signalId, riskDecisionId: a.riskDecisionId, executionId: exitExecutionId, dataVersion: a.dataVersion });
      recordStrategyAnalysisEvent(a, 'submitted', { orderId, side: 'sell', qty: a.qty, price: exitPrice });
      recordStrategyAnalysisEvent(a, 'exit', { orderId, side: 'sell', qty: a.qty, price: exitPrice, pnl: a.pnl, reason: '賬戶一鍵平倉', executionId: exitExecutionId, markerId });
      alertMessages.filter(x => x.agentUid === a.uid).forEach(x => { x.riskStatus = 'recovered'; });
    });
    positions.forEach(p => {
      const s = D.symbolMap[p.sym]; const orderId = 'SO-' + (++orderSeq);
      const market = symbolMarketProfile(p.sym);
      tradeEvents.push({ uid: 'tr' + (++tradeSeq), orderId, sym: p.sym, market: market.market, currency: market.currency, side: 'sell', mode: tradeMode, px: s.last, qty: p.qty, pnl: positionPnl(p), barIndex: Math.max(0, PandaChart.candles.length - 1), source: 'account-close', strategy: '賬戶風控平倉', account: aid, accountName: activeAcct().name, time: '剛剛' });
      orderRecords.unshift({ id: orderId, account: aid, sym: p.sym, market: market.market, currency: market.currency, boardLot: market.boardLot, side: 'sell', qty: p.qty, filled: p.qty, price: s.last, type: '風控市價', status: 'filled', source: '賬戶風控平倉', time: '剛剛', updated: '剛剛', note: '平掉本賬戶全部持倉，券商回報已確認' });
    });
    orderRecords.filter(o => o.account === aid && ['pending', 'partial'].includes(o.status)).forEach(o => { o.status = 'canceled'; o.updated = '剛剛'; o.note = '賬戶平倉前已撤銷剩餘委託'; });
    positionBook[aid] = [];
    runningAgents = runningAgents.filter(a => a.account !== aid);
    acc.equity += total;
    updateAlertSignal();
    logAudit('賬戶平倉', '本賬戶全部持倉已平倉', `${positions.length} 個普通持倉 · ${strategies.length} 個策略持倉 · 結算 ${fmtAccountMoney(total, acc, true)}`, aid);
    logStrategyRuntime('warn', '本賬戶全部策略已停止', `${strategies.length} 個策略持倉已平倉 · 結算 ${fmtAccountMoney(total, acc, true)}`, aid);
    recordAccountEquity(aid);
    closeModal(); renderTrade(); syncAgentMarkers();
    if (curTab === 'factor') renderFactor();
    toast(`已平掉本賬戶 ${positions.length + strategies.length} 個持倉 · 結算 ${fmtAccountMoney(total, acc, true)}`, total >= 0 ? '' : 'warn');
  }
  function toggleRiskHalt() {
    const aid = acctId(); const acc = activeAcct();
    if (!aid || !acc) { toast('請先選擇賬戶', 'warn'); return; }
    const stopping = !accountHalted(aid);
    if (stopping) {
      const strategies = runningAgents.filter(a => a.account === aid);
      const pendingOrders = orderRecords.filter(o => o.account === aid && ['pending', 'partial'].includes(o.status));
      modal(IC('warn', 17) + ` 停止${tradeMode === 'live' ? '實盤' : '模擬盤'}賬戶策略`, `
        <div class="risk-confirm-context ${tradeMode === 'live' ? 'live' : ''}"><span>作用賬戶</span><b>${acc.name} · ${acc.acct}</b><em>${tradeMode === 'live' ? '實盤資金' : '模擬環境'}</em></div>
        <div class="order-detail-summary"><div><span>運行中策略</span><b>${strategies.length} 個</b></div><div><span>待撤委託</span><b>${pendingOrders.length} 筆</b></div><div><span>現有持倉</span><b>${positionsForAccount().length + strategies.length} 個</b></div><div><span>操作結果</span><b>持倉保持不變</b></div></div>
        <div class="hint">停止後將暫停本賬戶全部策略計算、新策略部署和新委託，並撤銷未成交訂單；不会影响其他账户。</div>`,
        [{ t: '取消' }, { t: '確認停止本賬戶', cls: 'danger', onclick: 'App.confirmRiskHalt()' }]);
      return;
    }
    if (!hasTradingMembership()) { showTradeMembershipRequired('交易模塊'); return; }
    if (!hasCompute()) { toast('算力已耗盡，補充算力後才能恢復策略', 'warn'); return; }
    const accountSimCount = runningAgents.filter(a => a.account === aid && a.mode === 'sim').length;
    const otherActiveSimCount = activeSimStrategies().filter(a => a.account !== aid).length;
    if (accountSimCount && otherActiveSimCount + accountSimCount > simStrategyLimit()) {
      toast(`${membershipName()} 會員最多同時運行 ${simStrategyLimit()} 個模擬策略，請先停止其他策略`, 'warn');
      return;
    }
    computeHaltedAccounts.delete(aid);
    membershipHaltedAccounts.delete(aid);
    haltedAccounts.delete(aid);
    runningAgents.filter(agent => agent.account === aid).forEach(agent => { agent.computeChargedAt = Date.now(); });
    logAudit('風控操作', '本賬戶策略已恢復', '用戶已解除該賬戶停止狀態', aid);
    logStrategyRuntime('info', '賬戶風控已恢復策略', '策略進程恢復，重新訂閱行情與風控狀態', aid);
    renderTrade(); syncAgentMarkers();
    if (curTab === 'factor') renderFactor();
    toast(`已恢復「${acc.name}」策略執行`);
  }
  function confirmRiskHalt() {
    const aid = acctId(); const acc = activeAcct(); if (!aid || !acc) return;
    haltedAccounts.add(aid);
    orderRecords.filter(o => o.account === aid && ['pending', 'partial'].includes(o.status)).forEach(o => { o.status = 'canceled'; o.updated = '剛剛'; o.note = '本賬戶風控停止，剩餘委託已撤銷'; });
    logAudit('風控操作', '本賬戶策略已停止', '暫停全部策略執行與新策略部署，並撤銷未成交委託', aid);
    logStrategyRuntime('warn', '賬戶風控已暫停策略', '策略計算與新委託已暫停，持倉保持不變', aid);
    closeModal(); renderTrade(); syncAgentMarkers();
    if (curTab === 'factor') renderFactor();
    toast(`已停止「${acc.name}」：策略暫停，持倉保持不變`, 'warn');
  }
  function selectBroker(id) {
    const b = brokerById(id); if (!b) return;
    if (!b.bound) { openBindBroker(id); return; }
    activeBroker = id; renderTrade(); syncAgentMarkers(); refreshConnectionSurface(); renderHead();
    toast(tradeMode === 'live' ? `已調用實盤賬戶：${b.name}` : `已選擇實盤賬戶：${b.name}（切到實盤即可調用）`);
  }
  function openBindBroker(id) {
    const b = id ? brokerById(id) : null;
    modal(IC('settings', 17) + (b ? ' 綁定實盤賬戶 · ' + b.name : ' 新建綁定實盤賬戶'), `
      <div class="card" style="border-color:rgba(0,208,156,.25)"><p class="muted" style="font-size:12px;line-height:1.6">通過券商官方 OAuth 授權連接，<b style="color:var(--panda)">不接觸您的登錄密碼</b>；API 憑證僅本地加密存儲，絕不入庫、絕不進代碼。</p></div>
      <div class="field"><label>選擇券商</label><select id="bkSel">${D.brokers.map(x => `<option value="${x.id}" ${b && b.id === x.id ? 'selected' : ''}>${x.name} · ${x.region}</option>`).join('')}<option value="other">其他券商…</option></select></div>
      <div class="field"><label>資金賬戶號</label><input id="bkAcct" placeholder="例如 MM-0000"></div>
      <div class="field-row"><div class="field"><label>API Key</label><input placeholder="僅本地存儲" type="password"></div><div class="field"><label>API Secret</label><input placeholder="僅本地存儲" type="password"></div></div>
      <div class="field"><label>授權範圍</label><div class="pill-grp"><span class="pill on">行情</span><span class="pill on">下單</span><span class="pill on">查詢持倉</span><span class="pill">資金劃轉</span></div></div>
      <div class="hint">綁定後即可在實盤模式調用該賬戶交易。原型演示不會真實連接。</div>`,
      [{ t: '取消' }, { t: IC('ok', 14) + ' 完成綁定', cls: 'primary', onclick: 'App.confirmBind()' }]);
  }
  function confirmBind() {
    const sel = $('#bkSel');
    const id = sel ? sel.value : 'other';
    let b = brokerById(id);
    if (!b) { b = { id: 'br' + (++agentSeq), name: '自定義券商', bound: false, acct: '', region: '自定義', latency: '20ms', equity: 0 }; D.brokers.push(b); }
    b.bound = true;
    const acctI = $('#bkAcct');
    if (acctI && acctI.value) b.acct = acctI.value; else if (!b.acct) b.acct = (b.id.slice(0, 2).toUpperCase()) + '-' + (1000 + agentSeq);
    if (!b.equity) b.equity = 5000000 + agentSeq * 100000;   // 演示初始權益（分）
    accountRiskBudget(b.id);
    reconciliationState[b.id] = { status: 'matched', last: '剛剛', positions: (positionBook[b.id] || []).length, orders: 0, executions: 0, cashDiff: 0 };
    activeBroker = b.id;
    renderTrade(); refreshConnectionSurface(); renderHead(); openAccountManager();
    toast(`已綁定實盤賬戶：${b.name}（${b.acct}）`);
  }
  /* ============================================================
     市場時鐘（原型模擬動畫，非實時交易所時間）
     ============================================================ */
  function startClock() {
    const states = [
      { s: '美股盤前', c: 'pre', t: 'Pre-Market' },
      { s: '美股交易中', c: '', t: 'Regular' },
      { s: '美股盤後', c: 'pre', t: 'After-Hours' },
      { s: '美股休市', c: 'closed', t: 'Closed' },
    ];
    setInterval(() => {
      demoUsMinutes = (demoUsMinutes + 1) % (24 * 60);
      const h = Math.floor(demoUsMinutes / 60), m = demoUsMinutes % 60;
      $('#mktTime').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')} ET`;
      let st = demoUsMinutes < 9.5 * 60 ? states[0] : demoUsMinutes < 16 * 60 ? states[1] : demoUsMinutes < 20 * 60 ? states[2] : states[3];
      $('#mktState').textContent = st.s;
      $('#mktClock .dot').className = 'dot ' + st.c;
      if (tradeOpen) renderTradingContext();
    }, 1200);
  }

  /* ============================================================
     事件綁定
     ============================================================ */
  function selectDrawingTool(tool, label) {
    const realTools = ['cursor', 'trend', 'hline', 'rect', 'fib', 'channel', 'measure', 'circle', 'arrow', 'text'];
    if (tool === 'clear') {
      if (!PandaChart.drawingCount()) { toast('當前圖表沒有繪圖可清除', 'warn'); return; }
      PandaChart.clearDrawings(); toast('已清除全部繪圖'); return;
    }
    closeDropdown();
    if (!realTools.includes(tool)) { demoToast(`「${label}」工具入口已接通，當前不落圖`); return; }
    $$('.tool-btn[data-tool]').forEach(x => x.classList.remove('active'));
    const visible = $(`.tool-btn[data-tool="${tool}"]`);
    if (visible) visible.classList.add('active');
    PandaChart.setTool(tool);
    if (tool !== 'cursor') toast(`已選擇「${label}」工具，可直接在主圖落點`);
  }

  function bind() {
    window.addEventListener('resize', () => { applyRightPanelWidth(); if (tradeOpen) { applyTradeDrawerHeight(); drawStrategyEquity(); } if (PandaChart.resize) PandaChart.resize(); });

    // 頂欄 / 子欄 data-open
    document.body.addEventListener('click', e => {
      const t = e.target.closest('[data-open]');
      if (t) {
        open(t.dataset.open, t);
        return;
      }
      // 關閉下拉（點空白）
      if (!e.target.closest('#dropdown') && !e.target.closest('[data-open]')) closeDropdown();
    });

    // 右側主模塊 / 子 tab
    $('#rightTabs').addEventListener('click', e => {
      const g = e.target.closest('[data-group]');
      if (g) { group(g.dataset.group); return; }
      const t = e.target.closest('[data-tab]');
      if (t) tab(t.dataset.tab);
    });

    // 左側工具
    $$('.tool-btn[data-tool]').forEach(b => b.onclick = () => selectDrawingTool(b.dataset.tool, b.dataset.tip));

    // 左側工具欄懸浮提示（鼠標移上去顯示按鈕名稱）
    const tip = $('#floatTip');
    $('#tools').addEventListener('mouseover', e => {
      const b = e.target.closest('.tool-btn[data-tip]');
      if (!b) return;
      const r = b.getBoundingClientRect();
      tip.textContent = b.dataset.tip;
      tip.style.left = (r.right + 9) + 'px';
      tip.style.top = (r.top + r.height / 2) + 'px';
      tip.classList.add('on');
    });
    $('#tools').addEventListener('mouseout', e => {
      if (e.target.closest('.tool-btn[data-tip]')) tip.classList.remove('on');
    });

    const tradePop = $('#tradeMarkerPop');
    tradePop.addEventListener('mouseenter', () => clearTimeout(tradeMarkerHideTimer));
    tradePop.addEventListener('mouseleave', scheduleTradeMarkerHide);

    // 美股日內交易時段：切換時真正增刪延長時段 K 線，並保存偏好
    $('#extToggle').onclick = function () {
      if (isLargeTimeframe() || cur$().mkt !== 'us') return;
      extOn = !extOn;
      localStorage.setItem(extendedHoursStorageKey, extOn ? 'extended' : 'regular');
      remapEventBarIndices(PandaChart.setExt(extOn));
      renderHead();
      syncAgentMarkers();
      toast(extOn ? '已加入盤前與盤後 K 線 · 延長時段使用獨立區間標識' : '已隱藏盤前與盤後 K 線 · 現只顯示常規交易時段');
    };

    // 交易按鈕
    $('#alertCenterBtn').onclick = openAlertMessages;
    $('#tradeBtn').onclick = () => toggleTrade();
    $('#rightPanelToggle').onclick = toggleRightPanel;

    // 模態遮罩點擊關閉
    $('#modalMask').onclick = e => { if (e.target.id === 'modalMask') closeModal(); };
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && factorPanelOpen && !$('#modalMask').classList.contains('on')) closeFactorPanel();
      else if (e.key === 'Escape' && layerSettingsTarget && !$('#modalMask').classList.contains('on')) closeLayerSettings();
    });

    // 語言
    $$('.lang-pill button').forEach(b => b.onclick = () => { $$('.lang-pill button').forEach(x => x.classList.remove('on')); b.classList.add('on'); demoToast('語言切換入口已接通，當前界面文案不批量替換'); });
  }

  /* ---- 統一 open 路由：下拉 or 模態 ---- */
  function open(name, anchor) {
    closeDropdown();
    if (factorPanelOpen && !['factors', 'search', 'tf'].includes(name)) closeFactorPanel();
    if (layerSettingsTarget && !['search', 'tf'].includes(name)) closeLayerSettings();
    if (dropdowns[name]) { dropdowns[name](anchor || $(`[data-open="${name}"]`)); return; }
    if (name === 'trade') { toggleTrade(true); return; }
    if (modals[name]) { modals[name](); return; }
    demoToast('入口「' + name + '」已接通，當前無獨立頁面');
  }

  /* ============================================================
     選股切換
     ============================================================ */
  function select(code, preserveTradeContext = false) {
    hideTradeMarkerPopover(true);
    focusedReviewAgentUid = null;
    cur = code;
    if (tradeOpen) tradeSymbol = code;
    PandaChart.focusAlertMarkerIds([]);
    PandaChart.focusTradeMarkers([]);
    PandaChart.focusTradeMarkerIds([]);
    if (!preserveTradeContext) selectedTradeContext = null;
    PandaChart.load(code, curTF);
    syncAppliedStudiesToChart();
    renderHead(); renderLegend(); updateComparisonButton(); refreshConnectionSurface();
    syncAgentMarkers();
    // 同步子欄 symbol
    $('.sb-symbol').innerHTML = `${code} <span class="caret">${IC('caret', 11)}</span>`;
    // 按市場裁剪衍生品入口；若當前頁簽不適用則回到盤口綜合
    const tabs = visibleTabs(curGroup);
    if (!tabs.some(t => t.id === curTab)) curTab = tabs[0].id;
    renderRightNav();
    // 刷新當前右側面板
    renderPanel(curTab);
    syncAgentMarkers();
    syncReviewChartFocus();
    if (tradeOpen) renderTrade();
    syncFactorPanelContext('symbol');
  }

  function setTimeframe(timeframe) {
    curTF = timeframe;
    PandaChart.setTF(timeframe);
    $('.sb-tf').innerHTML = `${timeframe} <span class="caret">${IC('caret', 11)}</span>`;
    renderHead();
    syncAgentMarkers();
    renderIndicatorCenter();
    syncFactorPanelContext('timeframe');
    closeDropdown();
  }

  /* ============================================================
     初始化
     ============================================================ */
  function init() {
    applyPlatformRestrictions();
    applyRightPanelWidth();
    $('#app').classList.remove('right-overlay-open');
    updateRightPanelToggle();
    PandaChart.init($('#chart'));
    PandaChart.setExt(extOn);
    PandaChart.setMarkerDensity(markerDensity);
    syncLayerVisuals();
    PandaChart.setCrosshairCb(c => {
      if (!c) return;
      // 實時更新圖例的 OHLC（輕量）
    });
    PandaChart.setAgentClickCb(locateStrategyChart);
    PandaChart.setTradeHoverCb(hoverTradeMarker);
    PandaChart.setTradeClickCb(toggleTradeMarkerPin);
    PandaChart.setRangeSelectCb(handleStrategyReviewRange);
    select(cur);
    bind();
    tab('watchlist', window.matchMedia('(max-width: 900px)').matches);
    startClock();
    updateAlertSignal();
    refreshConnectionSurface();
    toast('TQX 超級圖表已就緒 · 數據為虛擬演示', 'ai');
  }

  /* ---- 暴露給內聯 onclick ---- */
  return {
    init, select, tab, open, closeDropdown, closeModal, toast, demo: demoToast, workflow: openWorkflow, createAlert,
    alertScope: setAlertScope, alertSymbolType: setSymbolAlertType, alertStrategyAgent: setStrategyAlertAgent, alertStrategyCondition: setStrategyAlertCondition,
    compareMode: setComparisonDraftMode, applyComparison: applyBenchmarkComparison, clearComparison: clearBenchmarkComparison,
    toggleFavorite, watchlistScope: setWatchlistScope,
    setTF: setTimeframe,
    setType: (id) => { curType = id; PandaChart.setType(id); $$('.sb-item').forEach(b => { if (b.dataset.open === 'type') b.innerHTML = `<span class="ic">${IC(id, 16)}</span>${typeName(id)} <span class="caret">${IC('caret', 11)}</span>`; }); renderHead(); renderLegend(); closeDropdown(); toast('圖表類型已切換：' + typeName(id)); },
    indCat, indicatorView: setIndicatorView, indicatorMarket: setIndicatorMarket, indicatorSearch: searchIndicatorCenter, indicatorAppliedOnly: toggleIndicatorAppliedOnly,
    indicatorDetail: openIndicatorDetail, indicatorApply: requestIndicatorApply, indicatorCancelApply: cancelIndicatorApply, indicatorConfirmApply: confirmIndicatorApply,
    factorValidationMarket: setFactorValidationMarket, factorValidationSearch: searchFactorValidation, factorValidationSelect: selectFactorValidation,
    factorValidationEvent: selectFactorValidationEvent, runFactorValidation,
    closeFactorPanel, factorPanelBackdrop: handleFactorPanelBackdrop,
    openFactorAdd, closeFactorAdd, factorAddSource: setFactorAddSource, factorAddSearch: searchFactorAdd, factorAddMarket: setFactorAddMarket, addFactorToMine,
    layerGroup: toggleLayerGroup, layerToggle: toggleChartLayer, layerRemove: removeChartLayer, layerSettings: openLayerSettings,
    closeLayerSettings, layerSettingsBackdrop: handleLayerSettingsBackdrop, saveLayerSettings,
    removeStudy: removeAppliedStudy, toggleStudy: toggleAppliedStudy, studySettings: showStudySettings, setTimezone, setAdjustment,
    pickLayout: (e, n) => { $$('.layout-opt').forEach(x => x.classList.remove('on')); e.classList.add('on'); },
    tradeMode: setTradeMode, confirmLive, launchAgent, confirmLaunchAgent, previewStrategyDeploy, deployMarket: setDeployMarket, setPlatformUser, subscribeMembership: openMembershipSubscription, platformStatus: () => ({ ...platformUser, tradingEnabled: hasTradingMembership(), simStrategyLimit: simStrategyLimit(), activeSimStrategies: activeSimStrategies().length }), launchAgentById: (id) => { closeModal(); if (!tradeOpen) toggleTrade(true); if (hasTradingMembership()) launchAgent(id); },
    stopAgent, confirmStopAgent, closeAll, confirmCloseAll, riskHalt: toggleRiskHalt, confirmRiskHalt, selectBroker, selectStrategy, reviewStrategy: selectReviewStrategy, reviewSymbol: selectReviewSymbol, reviewMode: setReviewMode, focusReviewChart: focusReviewAgentChart, selectReviewRange: startStrategyReviewRange, clearReviewRange: clearStrategyReviewRange, locateStrategy: locateStrategyChart, locateStrategyChart, toggleStrategyAI,
    accountManager: openAccountManager, dataConnectionCenter: openDataConnectionCenter, reconcileConnection: reconcileFromConnection, retryData: retryMarketData, markerLayer: toggleMarkerLayer, markerDensity: cycleMarkerDensity, contextAction: openContextAction,
    bindBroker: openBindBroker, confirmBind, unbindBroker: requestUnbindBroker, confirmUnbindBroker, reconcileBroker,
    openAlerts: openAlertMessages, locateAlert, alertStatus: setAlertStatus, ackAllAlerts: acknowledgeAllAlerts,
    closeTrade: () => toggleTrade(false),
    positionView: setPositionView, positionDetail: openPositionDetail, focusPosition,
    portfolioRisk: () => openPortfolioRisk(true), portfolioRiskCurrent: openPortfolioRisk, portfolioRiskMode: setPortfolioRiskMode,
    riskBudget: openRiskBudget, saveRiskBudget, focusRiskAccount,
    stopAllLive: requestStopAllLive, confirmStopAllLive, stopAllSim: requestStopAllSim, confirmStopAllSim,
    orderDetail: openOrderDetail, cancelOrder,
    selectSimAccount, addSimAccount: openAddSimAccount, confirmAddSimAccount, deleteSimAccount: requestDeleteSimAccount, confirmDeleteSimAccount,
    adjustSimCash: openSimCashAdjustment, simCashSide: setSimCashSide, previewSimCash, confirmSimCash,
    strategyEquityView: setStrategyEquityView, strategyLogFilter: setStrategyLogFilter, toggleStrategyLogs: toggleStrategyRuntimeLogs, locateRuntimeLog, locateAnalysisEvent, resizeTrade: startTradeResize, resizeRightPanel: startRightPanelResize, toggleRightPanel, openStrategyDetails, drawReviewDetails: drawStrategyExpandedDetails,
    unpinTradeMarker, stepTradeMarker, tradeMarkerDetail: openTradeMarkerDetail,
    drawTool: selectDrawingTool, toggleNormalRisk: toggleNormalRiskAccounts, openNews,
    openHelp: (anchor) => { closeModal(); const url = 'help.html' + (anchor ? '#' + anchor : ''); const w = window.open(url, '_blank'); if (!w) { location.href = url; } },
    downloadPDF: () => { toast('正在打開手冊打印視圖，選擇「另存為 PDF」即可下載', 'ai'); const w = window.open('help.html', '_blank'); if (w) { w.addEventListener('load', () => setTimeout(() => { try { w.print(); } catch (e) {} }, 400)); } else { location.href = 'help.html'; } },
  };
})();

document.addEventListener('DOMContentLoaded', App.init);
