/* =========================================================
   STAGE 03 · INTERVENE
   干预控制台、反事实模拟、曲线对比、排名与实验报告
   ========================================================= */
window.RIL = window.RIL || {};
RIL.state = RIL.state || {};

(function (RIL) {
  'use strict';

  var esc = function (s) { return RIL.graphUtil.escapeHtml(s); };

  var els = {};
  var graph = null;
  var simView = null;
  var chart = null;
  var result = null;
  var selected = 'baseline';
  var targetNodes = [];
  var animRaf = 0;
  var animTimer = 0;

  function $(id) { return document.getElementById(id); }

  function init() {
    els.list = $('strategyList');
    els.ivTime = $('ivTime');
    els.ivTimeOut = $('ivTimeOut');
    els.ivInt = $('ivInt');
    els.ivIntOut = $('ivIntOut');
    els.ivTargets = $('ivTargets');
    els.ivTargetCount = $('ivTargetCount');
    els.run = $('runSim');
    els.status = $('runStatus');
    els.simSvg = $('simSvg');
    els.simNet = $('simNet');
    els.simViewport = $('simViewport');
    els.simEdges = $('simEdges');
    els.simNodes = $('simNodes');
    els.chart = $('simChart');
    els.chartWrap = $('simChartWrap');
    els.chartTip = $('chartTip');
    els.chartEmpty = $('chartEmpty');
    els.chartMeta = $('simChartMeta');
    els.rankRows = $('rankRows');
    els.netState = $('simNetState');

    simView = new RIL.NetworkView({
      svg: els.simSvg, stage: els.simNet, viewport: els.simViewport,
      edges: els.simEdges, nodes: els.simNodes, tip: null,
      showLabels: false, compact: true
    });
    chart = new RIL.LineChart(els.chart, els.chartTip, els.chartWrap, {
      onPick: function (key) { selectStrategy(key); }
    });

    Array.prototype.forEach.call(els.list.querySelectorAll('.strategy'), function (btn) {
      btn.addEventListener('click', function () { selectStrategy(btn.dataset.strategy); });
    });

    els.ivTime.addEventListener('input', function () {
      updateControls();
      if (result) markStale();
    });
    els.ivInt.addEventListener('input', function () {
      updateControls();
      if (result) markStale();
    });
    els.run.addEventListener('click', run);

    $('exportJson').addEventListener('click', exportJson);
    $('exportCsv').addEventListener('click', exportCsv);
  }

  function setEvent(event, g) {
    graph = g;
    result = null;
    RIL.state.simulated = false;
    cancelAnimationFrame(animRaf);
    clearTimeout(animTimer);
    els.ivTime.max = Math.max(20, Math.round(graph.tmax * 0.86));
    els.ivTime.value = Math.max(5, Math.round(quantile(graph, 0.3)));
    updateControls();
    simView.setGraph(graph);
    simView.setSimOverlay(null);
    chart.clear();
    if (els.chartEmpty) els.chartEmpty.style.display = 'grid';
    els.rankRows.innerHTML = '<div class="empty-side">尚未运行实验。</div>';
    els.chartMeta.textContent = '—';
    els.netState.textContent = 'BASELINE';
    resetReport();
    setStatus('idle', '尚未运行');
    if (RIL.state.handoff && RIL.state.handoff.eventId === event.meta.id) {
      els.ivTime.value = Math.max(5, Math.min(els.ivTime.max, Math.round(RIL.state.handoff.time)));
      selectStrategy('node', true);
      updateControls();
    } else {
      selectStrategy('node', true);
    }
  }

  // 到达时间分布的 30% 分位，作为默认预警时刻
  function quantile(g, q) {
    var times = g.nodes.map(function (n) { return n.time; }).sort(function (a, b) { return a - b; });
    var idx = Math.min(times.length - 1, Math.max(0, Math.floor(times.length * q)));
    return times[idx] || 30;
  }

  function updateControls() {
    var t = parseInt(els.ivTime.value, 10);
    var i = parseInt(els.ivInt.value, 10);
    els.ivTimeOut.innerHTML = t + '<small>min</small>';
    els.ivIntOut.innerHTML = i + '<small>%</small>';
    if (!graph) return;
    targetNodes = RIL.simulation.pickTargets(graph, t, i / 100);
    els.ivTargetCount.innerHTML = targetNodes.length + '<small>个</small>';
    els.ivTargets.innerHTML = targetNodes.map(function (n) {
      return '<span class="target-tag">@' + esc(n.user.username) + '</span>';
    }).join('') || '<span class="target-tag">此刻无可选节点</span>';

    var remain = 0;
    graph.edges.forEach(function (e) { if (e.time > t) remain++; });
    var hint = $('ivHint');
    if (hint) {
      hint.textContent = '此刻仍有 ' + remain + ' 条传播边尚未发生，约占全部 ' + Math.round(remain / Math.max(1, graph.edges.length) * 100) + '%';
      hint.className = 'control-hint' + (remain / Math.max(1, graph.edges.length) < 0.18 ? ' warn' : '');
    }
  }

  function selectStrategy(key, silent) {
    selected = key;
    Array.prototype.forEach.call(els.list.querySelectorAll('.strategy'), function (b) {
      var on = b.dataset.strategy === key;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    });
    if (result) {
      applyResultView();
    }
    if (!silent && result && key !== 'baseline' && !result.strategies.some(function (s) { return s.selected; })) return;
  }

  function setStatus(state, text) {
    els.status.className = 'run-status' + (state === 'idle' ? '' : ' ' + state);
    els.status.querySelector('span').textContent = text;
  }

  function run() {
    if (!graph) return;
    var t = parseInt(els.ivTime.value, 10);
    var i = parseInt(els.ivInt.value, 10) / 100;
    els.run.disabled = true;
    setStatus('running', '运行中 · 每个策略 240 次');
    setTimeout(function () {
      result = RIL.simulation.runAll(graph, { time: t, intensity: i });
      result.reveal = null;
      els.run.disabled = false;
      setStatus('done', '完成 · ' + result.runs + ' 次/策略 · 种子 ' + result.seed);
      if (els.chartEmpty) els.chartEmpty.style.display = 'none';
      applyResultView();
      renderChart();
      renderTable();
      renderReport();
      animateNetwork();
      RIL.state.simulated = true;
      document.dispatchEvent(new CustomEvent('ril:simulated', { detail: { key: selected } }));
    }, 80);
  }

  /* ---------------- 网络叠加 ---------------- */
  function currentResult() {
    if (!result) return null;
    return result.strategies.filter(function (s) { return s.key === selected; })[0] || result.strategies[0];
  }

  function applyResultView() {
    var r = currentResult();
    if (!r) return;
    var targets = {};
    if (selected === 'node') result.targets.forEach(function (n) { targets[n.id] = 1; });
    simView.setSimOverlay({
      prob: r.nodeP,
      edgeProb: r.edgeP,
      targets: targets,
      reveal: result.reveal
    });
    els.netState.textContent = r.short.toUpperCase() + ' · ' + Math.round(r.reach) + ' REACH';
    Array.prototype.forEach.call(els.list.querySelectorAll('.strategy'), function (b) {
      b.classList.toggle('is-active', b.dataset.strategy === selected);
      b.setAttribute('aria-checked', String(b.dataset.strategy === selected));
    });
    renderTable();
    renderReport();
  }

  function animateNetwork() {
    if (!result) return;
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    cancelAnimationFrame(animRaf);
    clearTimeout(animTimer);
    var r = currentResult();
    var targets = {};
    if (selected === 'node') result.targets.forEach(function (n) { targets[n.id] = 1; });
    var settled = false;
    var finish = function () {
      if (settled) return;
      settled = true;
      cancelAnimationFrame(animRaf);
      clearTimeout(animTimer);
      if (!result) return;
      result.reveal = null;
      simView.setSimOverlay({ prob: r.nodeP, edgeProb: r.edgeP, targets: targets, reveal: null });
    };
    if (reduce) { finish(); return; }
    var start = performance.now();
    var dur = 1750;
    var step = function (now) {
      if (settled || !result) return;
      var p = Math.min(1, (now - start) / dur);
      if (p >= 1) { finish(); return; }
      result.reveal = p * graph.tmax;
      simView.setSimOverlay({
        prob: r.nodeP, edgeProb: r.edgeP, targets: targets, reveal: result.reveal
      });
      animRaf = requestAnimationFrame(step);
    };
    animRaf = requestAnimationFrame(step);
    animTimer = setTimeout(finish, dur + 200);
  }

  /* ---------------- 图表 ---------------- */
  function renderChart() {
    if (!result) return;
    var maxReach = Math.max.apply(null, result.strategies.map(function (s) { return s.reach; }));
    var series = result.strategies.map(function (s) {
      return {
        key: s.key, short: s.short, color: s.color, values: s.values,
        selected: s.key === selected
      };
    });
    chart.setData({
      series: series,
      tmax: result.tmax,
      yMax: Math.max(4, Math.ceil(maxReach * 1.12)),
      interventionAt: result.T0
    });
    els.chartMeta.textContent = 'T0 ' + result.T0 + 'm · 强度 ' + Math.round(result.intensity * 100) + '%';
    renderLegend(series);
  }

  function renderLegend(series) {
    var legend = els.chartWrap.querySelector('.chart-legend');
    if (!legend) {
      legend = document.createElement('div');
      legend.className = 'chart-legend';
      els.chartWrap.insertBefore(legend, els.chartWrap.firstChild);
    }
    legend.innerHTML = series.map(function (s) {
      return '<span data-key="' + s.key + '" class="' + (s.key === selected ? '' : 'off') + '"><i style="background:' + s.color + '"></i>' + s.short + '</span>';
    }).join('');
    Array.prototype.forEach.call(legend.querySelectorAll('span'), function (sp) {
      sp.addEventListener('click', function () { selectStrategy(sp.dataset.key); });
    });
  }

  /* ---------------- 排名 ---------------- */
  function renderTable() {
    if (!result) return;
    var rows = result.strategies.filter(function (s) { return s.key !== 'baseline'; })
      .slice().sort(function (a, b) { return b.reduction - a.reduction; });
    var best = rows[0];
    var maxRed = Math.max(0.0001, best ? best.reduction : 0);
    els.rankRows.innerHTML = rows.map(function (s) {
      var active = s.key === selected;
      return '<div class="rank-row' + (active ? ' is-active' : '') + '" data-key="' + s.key + '" role="button" tabindex="0">' +
        '<span class="sname"><i style="background:' + s.color + '"></i>' + s.short + (s === best ? '<span class="best">BEST</span>' : '') + '</span>' +
        '<span class="num">' + Math.round(s.reach) + '</span>' +
        '<span class="num">' + (s.reduction * 100).toFixed(1) + '%</span>' +
        '<span class="num">' + s.efficiency.toFixed(2) + '</span>' +
        '<span class="bar-cell"><i style="--w:' + Math.round(s.reduction / maxRed * 100) + '%"></i></span>' +
        '</div>';
    }).join('');
    Array.prototype.forEach.call(els.rankRows.querySelectorAll('.rank-row'), function (row) {
      var go = function () { selectStrategy(row.dataset.key); };
      row.addEventListener('click', go);
      row.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
  }

  /* ---------------- 报告 ---------------- */
  function renderReport() {
    if (!result) return;
    var r = currentResult();
    var best = result.best;
    $('repStrategy').textContent = r.short;
    $('repTime').textContent = result.T0 + ' 分钟';
    $('repReduction').textContent = (r.reduction * 100).toFixed(1) + '%';
    $('repReduction').className = 'risk';
    $('repReach').textContent = '−' + Math.round(r.reachCut) + ' 人';
    var stamp = new Date();
    $('reportStamp').textContent = pad(stamp.getHours()) + ':' + pad(stamp.getMinutes()) + ' · N=' + result.runs;

    var txt;
    if (r.key === 'baseline') {
      txt = '未采取干预时，级联覆盖 <b>' + Math.round(r.reach) + '</b> 个账号。对照实验显示，' +
        '在同一启动时刻与强度下，<b>' + best.name + '</b> 的降幅最大，为 <b>' + (best.reduction * 100).toFixed(1) + '%</b>。';
    } else if (r.reduction < 0.02) {
      txt = '在当前参数下，<b>' + r.name + '</b> 的降幅不足 2%，与基线接近。可尝试提前启动时间或提高强度，观察曲线变化。';
    } else {
      txt = '在 <b>T0 ' + result.T0 + ' 分钟</b>、强度 <b>' + Math.round(result.intensity * 100) + '%</b> 时，' +
        '<b>' + r.name + '</b> 使最终覆盖从 ' + Math.round(result.baselineReach) + ' 降至 <b>' + Math.round(r.reach) +
        '</b>，降幅 <b>' + (r.reduction * 100).toFixed(1) + '%</b>。' +
        (best && best.key !== r.key ? '同一时刻下，<b>' + best.name + '</b> 的降幅更高（' + (best.reduction * 100).toFixed(1) + '%）。' : '这一时刻下，它是五个策略中降幅最高的一个。');
    }
    $('repText').innerHTML = txt;
  }

  function resetReport() {
    $('repStrategy').textContent = '—';
    $('repTime').textContent = '—';
    $('repReduction').textContent = '—';
    $('repReach').textContent = '—';
    $('reportStamp').textContent = '—';
    $('repText').innerHTML = '运行模拟后，将根据实际模拟输出生成实验总结。';
  }

  function markStale() {
    if (!result) return;
    els.run.animate && els.run.animate(
      [{ opacity: 1 }, { opacity: .55 }, { opacity: 1 }],
      { duration: 520, easing: 'ease-in-out' }
    );
    setStatus('idle', '参数已修改 · 需重新运行');
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  /* ---------------- 导出 ---------------- */
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1200);
  }

  function exportJson() {
    if (!result) { if (RIL.app) RIL.app.toast('请先运行一次模拟'); return; }
    var payload = {
      note: '截断式反事实回放模拟输出，非平台真实数据，也不构成对真实事件的结论。',
      event: graph.meta.id,
      dataset: graph.meta.sourceLabel,
      parameters: { intervention_time_min: result.T0, intensity: result.intensity, runs: result.runs, seed: result.seed },
      assumptions: '在观测级联上按策略概率重放每条传播边；仅影响启动时间之后的边；五策略共用随机数。',
      targets: result.targets.map(function (n) { return n.user.username; }),
      strategies: result.strategies.map(function (s) {
        return {
          key: s.key, name: s.name, final_reach: +(s.reach.toFixed(2)),
          reduction: +(s.reduction.toFixed(4)), efficiency: +(s.efficiency.toFixed(4)),
          peak_velocity_per_hour: +(s.velocity.toFixed(2)),
          series: s.values.map(function (v) { return +v.toFixed(1); })
        };
      })
    };
    download('ril-simulation-' + Date.now() + '.json', JSON.stringify(payload, null, 2));
    if (RIL.app) RIL.app.toast('实验记录已导出');
  }

  function exportCsv() {
    if (!result) { if (RIL.app) RIL.app.toast('请先运行一次模拟'); return; }
    var keys = result.strategies.map(function (s) { return s.key; });
    var lines = ['minute,' + keys.join(',')];
    for (var m = 0; m <= result.tmax; m++) {
      var row = [m];
      result.strategies.forEach(function (s) { row.push(s.values[m].toFixed(2)); });
      lines.push(row.join(','));
    }
    download('ril-curves-' + Date.now() + '.csv', lines.join('\n'), 'text/csv');
    if (RIL.app) RIL.app.toast('曲线数据已导出');
  }

  function refresh() {
    if (simView) {
      var tries = 0;
      var attempt = function () {
        if (!simView) return;
        simView._relayout();
        var cw = simView.stage.clientWidth, ch = simView.stage.clientHeight;
        var off = cw < 10 || ch < 10 || Math.abs(simView.w - cw) > 4 || Math.abs(simView.h - ch) > 4;
        if (off && tries++ < 20) setTimeout(attempt, 100);
      };
      attempt();
    }
    if (chart && result) chart.render();
  }

  RIL.Intervene = {
    init: init,
    setEvent: setEvent,
    refresh: refresh
  };
})(window.RIL);
