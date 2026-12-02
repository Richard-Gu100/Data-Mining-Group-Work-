/* =========================================================
   STAGE 02 · ANALYZE
   网络视图、时间演化、指标、传播者与社群侧栏
   ========================================================= */
window.RIL = window.RIL || {};
RIL.state = RIL.state || {};

(function (RIL) {
  'use strict';

  var esc = function (s) { return RIL.graphUtil.escapeHtml(s); };
  var fmt = function (n) { return RIL.graphUtil.fmt(n); };

  var els = {};
  var graph = null;
  var view = null;
  var playing = false;
  var raf = 0;
  var lastFrame = 0;
  var speed = 1;
  var currentT = 0;
  var lastMetricT = -1;
  var selectedId = null;

  function $(id) { return document.getElementById(id); }

  function init() {
    if (window.matchMedia && window.matchMedia('(pointer:coarse)').matches) {
      var hint = $('hudHint');
      if (hint) hint.textContent = '拖动节点 · 双指缩放 · 点按查看';
    }
    els.svg = $('netSvg');
    els.stage = $('graphStage');
    els.viewport = $('netViewport');
    els.edges = $('netEdges');
    els.nodes = $('netNodes');
    els.tip = $('netTip');
    els.clock = $('tlClock');
    els.total = $('tlTotal');
    els.range = $('tlRange');
    els.play = $('tlPlay');
    els.playIcon = $('tlPlayIcon');
    els.step = $('tlStep');
    els.speed = $('tlSpeed');
    els.active = $('tlActive');
    els.sideNode = $('sideNode');
    els.sideInfl = $('sideInfl');
    els.sideComm = $('sideComm');
    els.handoffCount = $('handoffCount');
    els.handoffEvent = $('handoffEvent');
    els.hudEvent = $('hudEvent');

    view = new RIL.NetworkView({
      svg: els.svg, stage: els.stage, viewport: els.viewport,
      edges: els.edges, nodes: els.nodes, tip: els.tip,
      onSelect: onSelect,
      onEdge: onEdge
    });

    Array.prototype.forEach.call(document.querySelectorAll('.view-tab'), function (btn) {
      btn.addEventListener('click', function () { setView(btn.dataset.view); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.side-tab'), function (btn) {
      btn.addEventListener('click', function () { setSide(btn.dataset.side); });
    });

    els.play.addEventListener('click', togglePlay);
    els.range.addEventListener('input', function () {
      stop();
      setTime(parseFloat(els.range.value), true);
    });
    els.step.addEventListener('click', function () {
      stop();
      setTime(Math.min(currentT + 1, graph ? graph.tmax : 0), true);
    });
    els.speed.addEventListener('change', function () { speed = parseFloat(els.speed.value) || 1; });
    $('zoomIn').addEventListener('click', function () { view.zoomBy(1.25); });
    $('zoomOut').addEventListener('click', function () { view.zoomBy(0.8); });
    $('zoomReset').addEventListener('click', function () { view.resetZoom(); });
    $('focusCore').addEventListener('click', function () {
      if (!graph) return;
      view.focusCore(graph.keyNodes.map(function (n) { return n.id; }));
    });
    $('toIntervene').addEventListener('click', function () {
      if (RIL.app) RIL.app.traceToIntervene();
    });
  }

  function setEvent(event, g) {
    graph = g;
    currentT = graph.tmax;
    selectedId = null;
    els.hudEvent.textContent = 'EVENT ' + event.meta.code + ' · ' + graph.nodes.length + 'N / ' + graph.edges.length + 'E';
    view.setGraph(graph);
    view.setTime(currentT);
    setView('overview', true);
    els.range.min = 0;
    els.range.max = graph.tmax;
    els.range.value = graph.tmax;
    els.total.textContent = graph.tmax + 'm';
    renderTicks();
    setTime(currentT, true);
    renderInfluencers();
    renderCommunities();
    clearNodePanel();
    setSide('infl');
    els.handoffCount.textContent = '0';
    els.handoffEvent.textContent = 'EVENT ' + event.meta.code + ' · 等待选择';
    stop();
  }

  function renderTicks() {
    var wrap = document.querySelector('.timeline .tl-ticks');
    if (!wrap || !graph) return;
    var parts = [];
    for (var i = 0; i <= 4; i++) parts.push('<span>' + Math.round((graph.tmax / 4) * i) + 'm</span>');
    wrap.innerHTML = parts.join('');
  }

  function refresh() {
    if (!view || !graph) return;
    var tries = 0;
    var attempt = function () {
      if (!view) return;
      view._relayout();
      var cw = view.stage.clientWidth, ch = view.stage.clientHeight;
      var off = cw < 10 || ch < 10 || Math.abs(view.w - cw) > 4 || Math.abs(view.h - ch) > 4;
      if (off && tries++ < 20) setTimeout(attempt, 100);
    };
    attempt();
  }

  /* ---------------- 时间 ---------------- */
  function setTime(t, force) {
    if (!graph) return;
    t = Math.max(0, Math.min(graph.tmax, t));
    currentT = t;
    els.range.value = t;
    els.clock.textContent = 'T+' + (t >= 100 ? Math.round(t) : t.toFixed(t % 1 ? 1 : 0)) + 'm';
    view.setTime(t);
    var m = RIL.analysis.metricsAt(graph, t);
    els.active.textContent = m.active + ' / ' + graph.nodes.length + ' 节点';
    if (force || Math.abs(t - lastMetricT) > 1.2 || t === graph.tmax) {
      lastMetricT = t;
      updateMetrics(m);
      updateHandoff(m);
    }
  }

  function updateMetrics(m) {
    els.byId = els.byId || {};
    setMetric('mCascade', m.active, ' 个');
    setMetric('mDepth', m.maxDepth, ' 层');
    setMetric('mDegree', m.avgDegree.toFixed(2), '');
    setMetric('mVelocity', m.velocity < 10 ? m.velocity.toFixed(1) : Math.round(m.velocity), '/h');
    var keysActive = graph.keyNodes.filter(function (n) { return n.time <= currentT; }).length;
    setMetric('mInfluencers', keysActive, ' 位');
    setMetric('mCommunities', m.communities, ' 个');
  }
  function setMetric(id, value, suffix) {
    var el = $(id);
    if (!el) return;
    el.innerHTML = value + (suffix ? '<small>' + suffix + '</small>' : '');
  }

  function updateHandoff(m) {
    var keys = graph.keyNodes.filter(function (n) { return n.time <= currentT; });
    els.handoffCount.textContent = keys.length;
    els.handoffEvent.textContent = 'EVENT ' + graph.meta.code + ' · T+' + Math.round(currentT) + 'm · ' + m.active + ' 个节点可见';
  }

  function togglePlay() {
    if (playing) { stop(); return; }
    if (!graph) return;
    if (currentT >= graph.tmax - 0.5) setTime(0, true);
    playing = true;
    els.playIcon.innerHTML = '<path d="M1 0h3v10H1zM6 0h3v10H6z"/>';
    els.play.setAttribute('aria-label', '暂停时间演化');
    lastFrame = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function tick(now) {
    if (!playing) return;
    var dt = Math.min(0.2, (now - lastFrame) / 1000);
    lastFrame = now;
    var next = currentT + dt * 26 * speed;
    if (next >= graph.tmax) {
      setTime(graph.tmax, true);
      stop();
      return;
    }
    setTime(next);
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    playing = false;
    cancelAnimationFrame(raf);
    els.playIcon.innerHTML = '<path d="M1 0l8 5-8 5z"/>';
    els.play.setAttribute('aria-label', '播放时间演化');
  }

  /* ---------------- 视图 ---------------- */
  function setView(name, silent) {
    Array.prototype.forEach.call(document.querySelectorAll('.view-tab'), function (b) {
      var active = b.dataset.view === name;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    view.setView(name);
    if (name === 'paths') {
      highlightTopPaths();
      setSide('infl');
    } else {
      view.clearHighlight();
      if (!silent) setSide('node');
    }
    if (name === 'influencers') { setSide('infl'); view.focusCore(graph.keyNodes.map(function (n) { return n.id; })); }
    if (name === 'community') { setSide('comm'); view.resetZoom(); }
    if (name === 'timeline') { view.resetZoom(); }
    if (name === 'overview' && !silent) view.resetZoom();
  }

  function highlightTopPaths() {
    if (!graph) return;
    var ids = graph.keyNodes.slice(0, 4);
    var nodeSet = {}, edgeSet = {};
    ids.forEach(function (n) {
      if (n.time > currentT) return;
      var path = RIL.analysis.pathToSource(graph, n.id);
      path.push(n.id);
      path.forEach(function (id, i) {
        nodeSet[id] = 1;
        if (i > 0) edgeSet[path[i - 1] + '>' + id] = 1;
      });
    });
    view.highlightNodes = nodeSet;
    view.highlightEdges = edgeSet;
    view.paint();
  }

  /* ---------------- 侧栏 ---------------- */
  function setSide(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.side-tab'), function (b) {
      var active = b.dataset.side === name;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    els.sideNode.hidden = name !== 'node';
    els.sideInfl.hidden = name !== 'infl';
    els.sideComm.hidden = name !== 'comm';
  }

  function onSelect(node) {
    if (!node) {
      selectedId = null;
      clearNodePanel();
      return;
    }
    selectedId = node.id;
    RIL.state.selectedNodeId = node.id;
    view.select(node.id);
    setSide('node');
    renderNode(node);
    if (view.view === 'paths') view.highlightPath(node.id);
  }

  function renderNode(n) {
    var u = n.user;
    var roleMap = { source: ['source', '来源帖账号'], key: ['core', '核心传播者'], early: ['early', '早期放大器'], amplifier: ['mid', '次级扩散'], bot: ['bot', '疑似自动化行为'], regular: ['mid', '一般参与者'] };
    var role = roleMap[n.role] || roleMap.regular;
    var comm = graph.communities[n.community];
    var timeLabel = n.time >= 60 ? Math.floor(n.time / 60) + ' 小时 ' + Math.round(n.time % 60) + ' 分' : Math.round(n.time) + ' 分钟';
    els.sideNode.innerHTML =
      '<div class="node-card">' +
      '<div class="n-head">' +
      '<span class="avatar' + (n.botFlag ? ' bot' : '') + '" style="background:hsl(' + (u.avatar_hue || 210) + ',18%,24%)">' + esc((u.name || u.username).slice(0, 1)) + '</span>' +
      '<span><b>' + esc(u.name || u.username) + '</b><span>@' + esc(u.username) + '</span>' +
      '<span class="role-chip ' + role[0] + '">' + role[1] + (n.botFlag && n.role !== 'bot' ? ' · 行为异常' : '') + '</span></span>' +
      '</div>' +
      '<div class="kv"><span>到达时间</span><b>' + timeLabel + '</b></div>' +
      '<div class="kv"><span>所在层级</span><b>第 ' + n.depth + ' 层</b></div>' +
      '<div class="kv"><span>下游节点</span><b>' + n.descendants + '</b></div>' +
      '<div class="kv"><span>介数中心性</span><b>' + n.betweenness.toFixed(3) + '</b></div>' +
      '<div class="kv"><span>粉丝 / 关注</span><b>' + fmt(u.followers_count) + ' / ' + fmt(u.following_count) + '</b></div>' +
      '<div class="kv"><span>注册天数</span><b>' + (u.age_days || '—') + '</b></div>' +
      '<div class="kv"><span>所属社群</span><b>' + (comm ? 'C' + (comm.id + 1) + ' · ' + comm.size + ' 人' : '—') + '</b></div>' +
      '<div class="kv" style="border-bottom:0"><span>与上游关系</span><b>' + ({ retweet: '转发', quote: '引用', reply: '回复', none: '源点' })[n.tie] + '</b></div>' +
      '<div class="node-actions">' +
      '<button class="lab-btn sm" data-act="path">高亮传播路径</button>' +
      '<button class="lab-btn sm" data-act="focus">聚焦该节点</button>' +
      '</div></div>';
    var btns = els.sideNode.querySelectorAll('[data-act]');
    if (btns[0]) btns[0].addEventListener('click', function () { view.highlightPath(n.id); view.setView && (view.view = view.view); });
    if (btns[1]) btns[1].addEventListener('click', function () { view.focusNode(n.id); });
    if (n.tweet) {
      var textEl = document.createElement('p');
      textEl.style.cssText = 'font-size:8.5px;line-height:1.75;color:#6f7783;margin:10px 0 0';
      textEl.textContent = n.tweet.text;
      els.sideNode.querySelector('.node-card').appendChild(textEl);
    }
  }

  function clearNodePanel() {
    els.sideNode.innerHTML = '<div class="empty-side">点击网络中的节点查看账号、到达时间与影响范围。</div>';
  }

  function renderInfluencers() {
    var list = graph.keyNodes.slice().sort(function (a, b) { return b.infl - a.infl; });
    els.sideInfl.innerHTML = list.map(function (n, i) {
      return '<div class="infl-row" data-id="' + esc(n.id) + '">' +
        '<span class="rank">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="avatar" style="background:hsl(' + (n.user.avatar_hue || 210) + ',18%,24%)">' + esc((n.user.name || n.user.username).slice(0, 1)) + '</span>' +
        '<span class="who"><b>' + esc(n.user.name) + '</b><span>' + (n.role === 'key' ? '核心传播者' : n.role === 'early' ? '早期放大器' : '次级扩散') + ' · ' + n.descendants + ' 下游</span></span>' +
        '<span class="val">' + Math.round(n.inflNorm * 100) + '%<small>INFLUENCE</small></span></div>';
    }).join('') + '<p class="side-note">影响度由下游节点数与介数中心性加权得到，用于排序，不是平台真实影响力。</p>';
    Array.prototype.forEach.call(els.sideInfl.querySelectorAll('.infl-row'), function (row) {
      row.addEventListener('click', function () {
        var n = graph.map[row.dataset.id];
        if (!n) return;
        onSelect(n);
        view.focusNode(n.id);
      });
    });
  }

  function renderCommunities() {
    var max = Math.max.apply(null, graph.communities.map(function (c) { return c.size; }));
    els.sideComm.innerHTML = graph.communities.map(function (c) {
      return '<div class="comm-row" data-comm="' + c.id + '">' +
        '<i style="background:' + c.color + '"></i>' +
        '<span><b>C' + (c.id + 1) + '</b><span>' + communityProfile(c) + '</span></span>' +
        '<strong>' + c.size + '</strong>' +
        '<span class="comm-bar"><i style="--w:' + Math.round(c.size / max * 100) + '%;background:' + c.color + '"></i></span>' +
        '</div>';
    }).join('') + '<p class="side-note">社群由标签传播算法划分，仅依据连边结构，未使用任何真实性标签。</p>';
    Array.prototype.forEach.call(els.sideComm.querySelectorAll('.comm-row'), function (row) {
      row.addEventListener('click', function () {
        setView('community');
        var c = graph.communities.filter(function (x) { return String(x.id) === row.dataset.comm; })[0];
        if (c) view.focusCore(c.members.slice(0, 14));
      });
    });
  }

  function communityProfile(c) {
    var members = c.members.map(function (id) { return graph.map[id]; }).filter(Boolean);
    var bots = members.filter(function (m) { return m.botFlag; }).length;
    var t0 = Math.min.apply(null, members.map(function (m) { return m.time; }));
    return '起始 T+' + Math.round(t0) + 'm · ' + bots + ' 个行为异常';
  }

  function onEdge(edge) {
    var a = graph.map[edge.source], b = graph.map[edge.target];
    if (!a || !b) return;
    setSide('node');
    els.sideNode.innerHTML =
      '<div class="node-card"><div class="n-head"><span class="avatar" style="background:hsl(' + (a.user.avatar_hue || 210) + ',18%,24%)">' + esc(a.user.name.slice(0, 1)) + '</span>' +
      '<span><b>@' + esc(a.user.username) + ' → @' + esc(b.user.username) + '</b><span>' + ({ retweet: '转发关系', quote: '引用关系', reply: '回复关系' })[edge.type] + '</span></span></div>' +
      '<div class="kv"><span>发生时间</span><b>T+' + Math.round(edge.time) + 'm</b></div>' +
      '<div class="kv"><span>时间差</span><b>+' + Math.max(0, Math.round(edge.time - a.time)) + ' 分钟</b></div>' +
      '<div class="kv" style="border-bottom:0"><span>接收方层级</span><b>第 ' + b.depth + ' 层</b></div>' +
      '<div class="node-actions"><button class="lab-btn sm" data-act="path">高亮该传播路径</button></div></div>';
    var btn = els.sideNode.querySelector('[data-act="path"]');
    if (btn) btn.addEventListener('click', function () { view.highlightPath(b.id); });
    view.select(b.id);
  }

  function getHandoff() {
    var keys = graph.keyNodes.filter(function (n) { return n.time <= currentT; }).map(function (n) { return n.id; });
    return {
      eventId: graph.meta.id,
      code: graph.meta.code,
      time: currentT,
      nodes: keys,
      active: RIL.analysis.metricsAt(graph, currentT).active
    };
  }

  RIL.Analyze = {
    init: init,
    setEvent: setEvent,
    refresh: refresh,
    getHandoff: getHandoff,
    stop: stop,
    setTime: setTime
  };
})(window.RIL);
