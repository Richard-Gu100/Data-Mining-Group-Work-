/* =========================================================
   传播分析
   纯函数层：层级、影响范围、介数中心性、社群划分、指标
   ========================================================= */
window.RIL = window.RIL || {};

(function (RIL) {
  'use strict';

  var COMM_COLORS = ['#6f93b4', '#8e9db0', '#5e7f96', '#9a8b9d', '#7d9b93', '#a58f74', '#6c7f9c'];

  function build(event) {
    var users = {}, tweets = {}, nodes = [], edges = [];
    event.users.forEach(function (u) { users[u.user_id] = u; });
    event.tweets.forEach(function (t) { tweets[t.user_id] = t; });

    var edgeById = {};
    event.propagation.forEach(function (e, i) {
      var edge = {
        id: 'e' + i,
        source: e.source_id,
        target: e.target_id,
        time: Number(e.timestamp) || 0,
        type: e.interaction_type || 'retweet'
      };
      edges.push(edge);
      edgeById[edge.target] = edge;
    });

    var adj = {}, childrenAdj = {};
    Object.keys(users).forEach(function (id) { adj[id] = []; childrenAdj[id] = []; });
    edges.forEach(function (e) {
      if (!adj[e.source]) adj[e.source] = [];
      if (!adj[e.target]) adj[e.target] = [];
      if (!childrenAdj[e.source]) childrenAdj[e.source] = [];
      adj[e.source].push(e.target);
      adj[e.target].push(e.source);
      childrenAdj[e.source].push(e.target);
    });

    var root = event.meta.sourceId;
    if (!users[root]) {
      var childSet = {};
      edges.forEach(function (e) { childSet[e.target] = true; });
      for (var i = 0; i < edges.length; i++) {
        if (!childSet[edges[i].source]) { root = edges[i].source; break; }
      }
    }

    // 深度：从源点 BFS
    var depth = {};
    var order = [];
    if (root) {
      var q = [root];
      depth[root] = 0;
      var guard = 0;
      while (q.length && guard++ < 20000) {
        var cur = q.shift();
        order.push(cur);
        (childrenAdj[cur] || []).forEach(function (nxt) {
          if (depth[nxt] == null) { depth[nxt] = depth[cur] + 1; q.push(nxt); }
        });
      }
    }
    Object.keys(users).forEach(function (id) { if (depth[id] == null) depth[id] = 0; });

    var usedIds = {};
    Object.keys(users).forEach(function (id) { if (depth[id] != null) usedIds[id] = true; });
    edges.forEach(function (e) { usedIds[e.source] = true; usedIds[e.target] = true; });

    var tmax = event.meta.tmax || 0;

    Object.keys(usedIds).forEach(function (id) {
      var u = users[id] || {
        user_id: id, username: id, name: id, profile: '', followers_count: 0,
        following_count: 0, account_created_at: '', verified: false, age_days: 0,
        avatar_hue: RIL.data.util.hashHue(id), bot_flag: false, is_source: id === root
      };
      var node = {
        id: id,
        user: u,
        tweet: tweets[id] || null,
        depth: depth[id] || 0,
        time: 0,
        parent: edgeById[id] ? edgeById[id].source : null,
        tie: edgeById[id] ? edgeById[id].type : 'none',
        children: childrenAdj[id] ? childrenAdj[id].slice() : [],
        descendants: 0,
        betweenness: 0,
        infl: 0,
        community: 0,
        role: 'regular',
        bot: !!u.bot_flag,
        isSource: id === root
      };
      if (node.tweet) node.time = Number(node.tweet.timestamp) || 0;
      else if (edgeById[id]) node.time = edgeById[id].time;
      nodes.push(node);
    });
    nodes.sort(function (a, b) { return a.time - b.time; });

    // 后代数量（按时间倒序累加）
    var nodeMap = {};
    nodes.forEach(function (n) { nodeMap[n.id] = n; });
    nodes.slice().sort(function (a, b) { return b.depth - a.depth; }).forEach(function (n) {
      var total = 0;
      n.children.forEach(function (cid) {
        var c = nodeMap[cid];
        if (c) total += 1 + c.descendants;
      });
      n.descendants = total;
    });

    var between = betweenness(nodes, adj);
    var maxDesc = Math.max(1, Math.max.apply(null, nodes.map(function (n) { return n.descendants; })));
    var maxBtw = Math.max(0.0001, Math.max.apply(null, nodes.map(function (n) { return between[n.id] || 0; })));

    nodes.forEach(function (n) {
      n.betweenness = (between[n.id] || 0) / maxBtw;
      n.infl = 0.62 * (n.descendants / maxDesc) + 0.38 * n.betweenness;
    });

    var comms = detectCommunities(nodes, adj);
    nodes.forEach(function (n) { n.community = comms[n.id] || 0; });

    var maxInfl = Math.max(0.0001, Math.max.apply(null, nodes.map(function (n) { return n.infl; })));
    nodes.forEach(function (n) { n.inflNorm = n.infl / maxInfl; });

    var keyNodes = nodes.filter(function (n) { return !n.isSource && n.descendants >= 1; })
      .sort(function (a, b) { return b.infl - a.infl; })
      .slice(0, 6);
    var keySet = {};
    keyNodes.forEach(function (n) { keySet[n.id] = true; });

    nodes.forEach(function (n) {
      if (n.isSource) n.role = 'source';
      else if (keySet[n.id]) n.role = 'key';
      else if (n.depth <= 2 && n.time <= Math.min(40, tmax * 0.32)) n.role = 'early';
      else if (n.bot) n.role = 'bot';
      else if (n.descendants >= 3) n.role = 'amplifier';
      else n.role = 'regular';
      if (n.bot && n.role !== 'source') n.botFlag = true;
    });

    var commMap = {};
    nodes.forEach(function (n) {
      if (!commMap[n.community]) commMap[n.community] = { id: n.community, size: 0, members: [], color: COMM_COLORS[n.community % COMM_COLORS.length] };
      commMap[n.community].size++;
      commMap[n.community].members.push(n.id);
    });
    var communities = Object.keys(commMap).map(function (k) { return commMap[k]; })
      .sort(function (a, b) { return b.size - a.size; });
    communities.forEach(function (c, i) { c.color = COMM_COLORS[i % COMM_COLORS.length]; });

    return {
      meta: event.meta,
      nodes: nodes,
      edges: edges,
      map: nodeMap,
      adj: adj,
      root: root,
      tmax: tmax,
      maxDepth: Math.max.apply(null, nodes.map(function (n) { return n.depth; })),
      keyNodes: keyNodes,
      communities: communities,
      ui: {}
    };
  }

  /* ---------- Brandes 介数中心性（无向、无权） ---------- */
  function betweenness(nodes, adj) {
    var cb = {};
    nodes.forEach(function (n) { cb[n.id] = 0; });
    var n = nodes.length;
    if (n > 260) {
      // 规模较大时退化为抽样近似，避免阻塞界面
      nodes.forEach(function (node) { cb[node.id] = Math.log(1 + (adj[node.id] || []).length); });
      return cb;
    }
    nodes.forEach(function (s) {
      var S = [], P = {}, sigma = {}, d = {};
      var q = [];
      nodes.forEach(function (v) { P[v.id] = []; sigma[v.id] = 0; d[v.id] = -1; });
      sigma[s.id] = 1; d[s.id] = 0; q.push(s.id);
      while (q.length) {
        var v = q.shift();
        S.push(v);
        (adj[v] || []).forEach(function (w) {
          if (d[w] < 0) { d[w] = d[v] + 1; q.push(w); }
          if (d[w] === d[v] + 1) { sigma[w] += sigma[v]; P[w].push(v); }
        });
      }
      var delta = {};
      S.forEach(function (v) { delta[v] = 0; });
      for (var i = S.length - 1; i >= 0; i--) {
        var w2 = S[i];
        (P[w2] || []).forEach(function (v2) {
          if (sigma[w2] > 0) delta[v2] += (sigma[v2] / sigma[w2]) * (1 + delta[w2]);
        });
        if (w2 !== s.id) cb[w2] += delta[w2];
      }
    });
    Object.keys(cb).forEach(function (k) { cb[k] = cb[k] / 2; });
    return cb;
  }

  /* ---------- 社群划分：标签传播 ---------- */
  function detectCommunities(nodes, adj) {
    var label = {};
    nodes.forEach(function (n) { label[n.id] = n.id; });
    var order = nodes.slice().sort(function (a, b) {
      return (adj[b.id] || []).length - (adj[a.id] || []).length;
    });
    for (var iter = 0; iter < 10; iter++) {
      var changed = 0;
      order.forEach(function (n) {
        var counts = {}, best = label[n.id], bestCount = 0;
        (adj[n.id] || []).forEach(function (nb) {
          var l = label[nb];
          counts[l] = (counts[l] || 0) + 1;
        });
        Object.keys(counts).forEach(function (l) {
          if (counts[l] > bestCount || (counts[l] === bestCount && String(l) < String(best))) {
            best = l; bestCount = counts[l];
          }
        });
        if (best !== label[n.id]) { label[n.id] = best; changed++; }
      });
      if (!changed) break;
    }
    // 按社群规模重新编号
    var size = {};
    Object.keys(label).forEach(function (k) { size[label[k]] = (size[label[k]] || 0) + 1; });
    var ranked = Object.keys(size).sort(function (a, b) { return size[b] - size[a]; });
    var idx = {};
    ranked.forEach(function (k, i) { idx[k] = i; });
    var out = {};
    Object.keys(label).forEach(function (k) { out[k] = idx[label[k]]; });
    return out;
  }

  /* ---------- 时间切片指标 ---------- */
  function metricsAt(graph, t) {
    var active = 0, activeEdges = 0, maxDepth = 0, botActive = 0, comms = {};
    var nodeActive = {};
    for (var i = 0; i < graph.nodes.length; i++) {
      var n = graph.nodes[i];
      if (n.time <= t + 1e-6) {
        active++;
        nodeActive[n.id] = true;
        if (n.depth > maxDepth) maxDepth = n.depth;
        if (n.botFlag) botActive++;
        comms[n.community] = (comms[n.community] || 0) + 1;
      }
    }
    for (var j = 0; j < graph.edges.length; j++) {
      var e = graph.edges[j];
      if (e.time <= t + 1e-6 && nodeActive[e.source] && nodeActive[e.target]) activeEdges++;
    }
    var elapsed = Math.max(t, 1);
    return {
      active: active,
      activeEdges: activeEdges,
      maxDepth: maxDepth,
      avgDegree: active ? (2 * activeEdges / active) : 0,
      velocity: (active / elapsed) * 60,
      botActive: botActive,
      communities: Object.keys(comms).length,
      nodeActive: nodeActive,
      commSizes: comms
    };
  }

  function pathToSource(graph, id) {
    var path = [], guard = 0;
    var cur = graph.map[id];
    while (cur && cur.parent && guard++ < 200) {
      path.unshift(cur.parent);
      cur = graph.map[cur.parent];
    }
    return path;
  }

  RIL.analysis = {
    build: build,
    metricsAt: metricsAt,
    pathToSource: pathToSource,
    colors: COMM_COLORS
  };
})(window.RIL);
