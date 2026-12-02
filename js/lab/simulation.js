/* =========================================================
   干预模拟
   在观测级联上做反事实回放：每条边按策略概率通过，蒙特卡洛平均
   策略之间共用随机数，差异来自策略而非抽样噪声
   ========================================================= */
window.RIL = window.RIL || {};

(function (RIL) {
  'use strict';

  var RUNS = 240;

  var STRATEGIES = [
    { key: 'baseline', name: 'Baseline', short: 'Baseline', color: '#8d949f', cost: 0, desc: '不干预' },
    { key: 'warning', name: 'Warning Label', short: 'Warning', color: '#7fa8cf', cost: 0.3, desc: '风险提示' },
    { key: 'downrank', name: 'Downranking', short: 'Downrank', color: '#9b8aa0', cost: 0.6, desc: '降低分发权重' },
    { key: 'node', name: 'Node Intervention', short: 'Node', color: '#e99b68', cost: 1.0, desc: '限制关键节点' },
    { key: 'factcheck', name: 'Fact-check', short: 'Fact-check', color: '#7d9b93', cost: 0.8, desc: '发布辟谣' }
  ];

  function ensureSeeds(graph) {
    if (graph._seeds) return graph._seeds;
    var rnd = RIL.data.util.mulberry32((graph.meta.seed || 91731) ^ 0x5f3a7);
    var arr = new Float32Array(RUNS * graph.edges.length);
    for (var i = 0; i < arr.length; i++) arr[i] = rnd();
    graph._seeds = arr;
    return arr;
  }

  // 可阻断量：该节点在 T0 之后仍可能发生的下游传播边数量
  function remainingMap(graph, T0) {
    var children = {};
    graph.nodes.forEach(function (n) { children[n.id] = []; });
    graph.edges.forEach(function (e) { if (children[e.source]) children[e.source].push(e); });
    var out = {};
    graph.nodes.forEach(function (n) {
      var count = 0, guard = 0;
      var stack = (children[n.id] || []).slice();
      while (stack.length && guard++ < 3000) {
        var e = stack.pop();
        if (e.time > T0) count++;
        (children[e.target] || []).forEach(function (x) { stack.push(x); });
      }
      out[n.id] = count;
    });
    return out;
  }

  // 贪心选点：每次取剩余可阻断边最多的账号，并排除已被覆盖的下游子树
  function pickTargets(graph, T0, intensity) {
    var k = Math.max(1, Math.min(6, 2 + Math.round(intensity * 5)));
    var remain = remainingMap(graph, T0);
    var children = {};
    graph.nodes.forEach(function (n) { children[n.id] = []; });
    graph.edges.forEach(function (e) { if (children[e.source]) children[e.source].push(e.target); });

    var covered = {};
    var picked = [];
    for (var i = 0; i < k; i++) {
      var best = null, bestVal = 0;
      graph.nodes.forEach(function (n) {
        if (n.isSource || n.time > T0 || covered[n.id]) return;
        var v = remain[n.id] || 0;
        if (v > bestVal) { bestVal = v; best = n; }
      });
      if (!best) break;
      picked.push(best);
      var stack = [best.id];
      var guard = 0;
      while (stack.length && guard++ < 4000) {
        var id = stack.pop();
        covered[id] = 1;
        (children[id] || []).forEach(function (c) { stack.push(c); });
      }
    }
    return picked;
  }

  function probability(strategy, ctx, edge) {
    var after = edge.time > ctx.T0;
    if (!after) return 1;
    var I = ctx.I;
    if (strategy === 'warning') return 1 - 0.22 * I;
    if (strategy === 'downrank') {
      var w = ctx.weight[edge.source] || 0;
      return 1 - I * (0.10 + 0.62 * w);
    }
    if (strategy === 'node') {
      // 限制账号后，其内容在该账号及其下游的继续扩散一并受限
      return ctx.quarantine[edge.source] ? 1 - 0.92 * I : 1;
    }
    if (strategy === 'factcheck') {
      var late = (ctx.timeOf[edge.source] || 0) > ctx.T0;
      return 1 - I * (late ? 0.40 : 0.10);
    }
    return 1;
  }

  /**
   * 运行五种策略的对照实验
   * @param {object} graph
   * @param {{time:number, intensity:number}} opts  time 单位分钟
   */
  function runAll(graph, opts) {
    var T0 = Math.max(0, Math.min(graph.tmax, opts.time));
    var I = Math.max(0.05, Math.min(1, opts.intensity));
    var edges = graph.edges.slice().sort(function (a, b) { return a.time - b.time; });
    var E = edges.length;
    var seeds = ensureSeeds(graph);
    var maxInfl = 1;
    graph.nodes.forEach(function (n) { maxInfl = Math.max(maxInfl, n.infl); });
    var weight = {}, timeOf = {};
    graph.nodes.forEach(function (n) {
      weight[n.id] = n.infl / maxInfl;
      timeOf[n.id] = n.time;
    });

    var targets = pickTargets(graph, T0, I);
    var targetSet = {}, quarantine = {};
    var kids = {};
    graph.nodes.forEach(function (n) { kids[n.id] = []; });
    graph.edges.forEach(function (e) { if (kids[e.source]) kids[e.source].push(e.target); });
    targets.forEach(function (t) {
      targetSet[t.id] = 1;
      var stack = [t.id], guard = 0;
      while (stack.length && guard++ < 5000) {
        var id = stack.pop();
        quarantine[id] = 1;
        (kids[id] || []).forEach(function (c) { stack.push(c); });
      }
    });

    var tmax = graph.tmax;
    var base = null;
    var results = STRATEGIES.map(function (strat) {
      var ctx = { T0: T0, I: I, weight: weight, timeOf: timeOf, targetSet: targetSet, quarantine: quarantine };
      var probs = new Float32Array(E);
      for (var i = 0; i < E; i++) probs[i] = probability(strat.key, ctx, edges[i]);

      var series = new Float32Array(tmax + 1);
      var nodeHits = {};
      var edgeHits = new Float32Array(E);
      graph.nodes.forEach(function (n) { nodeHits[n.id] = 0; });

      var actTime = {};
      for (var run = 0; run < RUNS; run++) {
        var active = {};
        active[graph.root] = 1;
        actTime = {};
        actTime[graph.root] = 0;
        var counts = new Uint16Array(tmax + 1);
        var count = 0;
        for (var ei = 0; ei < E; ei++) {
          var edge = edges[ei];
          if (!active[edge.source]) continue;
          if ((actTime[edge.source] || 0) > edge.time + 1e-6) continue;
          if (active[edge.target]) continue;
          var u = seeds[run * E + ei];
          if (u < probs[ei]) {
            active[edge.target] = 1;
            actTime[edge.target] = edge.time;
            count++;
            edgeHits[ei]++;
            var m = Math.min(tmax, Math.max(0, Math.round(edge.time)));
            counts[m]++;
          }
        }
        var cum = 0;
        for (var mi = 0; mi <= tmax; mi++) {
          cum += counts[mi];
          series[mi] += cum;
        }
        Object.keys(active).forEach(function (id) { if (nodeHits[id] != null) nodeHits[id]++; });
      }

      for (var s = 0; s <= tmax; s++) series[s] /= RUNS;
      var reach = series[tmax];
      var nodeP = {}, edgeP = {};
      graph.nodes.forEach(function (n) { nodeP[n.id] = nodeHits[n.id] / RUNS; });
      for (var q = 0; q < E; q++) edgeP[edges[q].id] = edgeHits[q] / RUNS;

      var res = {
        key: strat.key,
        name: strat.name,
        short: strat.short,
        color: strat.color,
        cost: strat.cost,
        desc: strat.desc,
        values: Array.prototype.slice.call(series),
        reach: reach,
        nodeP: nodeP,
        edgeP: edgeP,
        selected: false
      };
      if (strat.key === 'baseline') base = res;
      return res;
    });

    var baseReach = base ? base.reach : 1;
    results.forEach(function (r) {
      r.reduction = baseReach > 0 ? Math.max(0, 1 - r.reach / baseReach) : 0;
      r.efficiency = r.cost > 0 ? r.reduction / r.cost : 0;
      r.reachCut = Math.max(0, baseReach - r.reach);
      r.velocity = peakVelocity(r.values);
    });

    var ranked = results.slice(1).sort(function (a, b) { return b.reduction - a.reduction; });

    return {
      strategies: results,
      ranked: ranked,
      targets: targets,
      T0: T0,
      intensity: I,
      tmax: tmax,
      runs: RUNS,
      baselineReach: baseReach,
      best: ranked[0] || null,
      seed: graph.meta.seed || 0,
      generatedAt: new Date()
    };
  }

  function peakVelocity(values) {
    var win = 10;
    var best = 0;
    for (var i = win; i < values.length; i++) {
      var rate = (values[i] - values[i - win]) / win * 60;
      if (rate > best) best = rate;
    }
    return best;
  }

  RIL.simulation = {
    RUNS: RUNS,
    strategies: STRATEGIES,
    runAll: runAll,
    pickTargets: pickTargets
  };
})(window.RIL);
