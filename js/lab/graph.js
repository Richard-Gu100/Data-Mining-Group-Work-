/* =========================================================
   传播网络视图
   SVG 渲染 + 自写力导向布局 + 五种视图 + 缩放拖动 + 路径高亮
   ========================================================= */
window.RIL = window.RIL || {};

(function (RIL) {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var ROLE_COLOR = {
    source: '#e99b68',
    key: '#cfe2f3',
    early: '#7fa8cf',
    amplifier: '#7d9bb5',
    bot: '#c06a5e',
    regular: '#5a636e'
  };
  var ROLE_LABEL = {
    source: '来源帖账号',
    key: '核心传播者',
    early: '早期放大器',
    amplifier: '次级扩散',
    bot: '疑似自动化行为',
    regular: '一般参与者'
  };

  function el(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function ease(t) { return 1 - Math.pow(1 - t, 3); }

  function NetworkView(opts) {
    this.svg = opts.svg;
    this.stage = opts.stage;
    this.viewport = opts.viewport;
    this.edgeLayer = opts.edges;
    this.nodeLayer = opts.nodes;
    this.tip = opts.tip || null;
    this.onSelect = opts.onSelect || function () {};
    this.onEdge = opts.onEdge || function () {};
    this.showLabels = opts.showLabels !== false;
    this.compact = opts.compact === true;

    this.graph = null;
    this.t = 0;
    this.view = 'overview';
    this.zoom = { k: 1, x: 0, y: 0 };
    this.pos = {};
    this.layouts = {};
    this.nodeEls = {};
    this.edgeEls = [];
    this.selected = null;
    this.highlightNodes = null;
    this.highlightEdges = null;
    this.sim = null;
    this.w = 0;
    this.h = 0;
    this._raf = 0;
    this._drag = null;
    this._pan = null;
    this._pinch = null;
    this._pts = {};
    this._viewToken = 0;
    this._bind();
    this._onWinResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onWinResize);
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(this._onWinResize);
      this._ro.observe(this.stage);
    }
  }

  NetworkView.prototype._bind = function () {
    var self = this;
    this.svg.addEventListener('wheel', function (e) {
      if (!self.graph) return;
      e.preventDefault();
      var p = self._toSvg(e.clientX, e.clientY);
      var factor = Math.exp(-e.deltaY * 0.0012);
      var k2 = clamp(self.zoom.k * factor, 0.45, 4.5);
      var ratio = k2 / self.zoom.k;
      self.zoom.x = p.x - (p.x - self.zoom.x) * ratio;
      self.zoom.y = p.y - (p.y - self.zoom.y) * ratio;
      self.zoom.k = k2;
      self._applyTransform();
    }, { passive: false });

    function ptIds() { return Object.keys(self._pts); }
    function pinchState() {
      var ids = ptIds();
      var a = self._pts[ids[0]], b = self._pts[ids[1]];
      var dx = a.x - b.x, dy = a.y - b.y;
      return { d: Math.sqrt(dx * dx + dy * dy) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }

    this.stage.addEventListener('pointerdown', function (e) {
      self._pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (ptIds().length === 2) { startPinch(); return; }
      if (e.button !== 0) return;
      if (e.target.closest('.node')) return;
      var start = { x: e.clientX, y: e.clientY, tx: self.zoom.x, ty: self.zoom.y };
      self._pan = start;
      self.stage.classList.add('is-panning');
      try { self.stage.setPointerCapture(e.pointerId); } catch (err) {}
    });

    var startPinch = function () {
      var info = pinchState();
      var p = self._toSvg(info.cx, info.cy);
      self._pinch = {
        d: info.d, k: self.zoom.k,
        gp: { x: (p.x - self.zoom.x) / self.zoom.k, y: (p.y - self.zoom.y) / self.zoom.k }
      };
      self._pan = null;
      self._drag = null;
      self.stage.classList.remove('is-panning');
      self.stage.classList.add('is-pinching');
    };
    self._pinchStart = startPinch;

    this.stage.addEventListener('pointermove', function (e) {
      if (self._pts[e.pointerId]) { self._pts[e.pointerId].x = e.clientX; self._pts[e.pointerId].y = e.clientY; }
      if (self._pinch && ptIds().length >= 2) {
        var info = pinchState();
        var k2 = clamp(self._pinch.k * (info.d / self._pinch.d), 0.45, 4.5);
        var p2 = self._toSvg(info.cx, info.cy);
        self.zoom.k = k2;
        self.zoom.x = p2.x - self._pinch.gp.x * k2;
        self.zoom.y = p2.y - self._pinch.gp.y * k2;
        self._applyTransform();
        return;
      }
      if (self._pan) {
        self.zoom.x = self._pan.tx + (e.clientX - self._pan.x);
        self.zoom.y = self._pan.ty + (e.clientY - self._pan.y);
        self._applyTransform();
      }
    });

    var endPan = function (e) {
      delete self._pts[e.pointerId];
      if (ptIds().length < 2) { self._pinch = null; self.stage.classList.remove('is-pinching'); }
      if (self._pan) {
        var moved = Math.abs(e.clientX - self._pan.x) + Math.abs(e.clientY - self._pan.y);
        self._pan = null;
        self.stage.classList.remove('is-panning');
        if (moved < 4) {
          self.select(null);
          self.onSelect(null);
        }
      }
    };
    this.stage.addEventListener('pointerup', endPan);
    this.stage.addEventListener('pointercancel', function (e) {
      delete self._pts[e.pointerId];
      self._pinch = null;
      self._pan = null;
      self.stage.classList.remove('is-panning');
      self.stage.classList.remove('is-pinching');
    });
  };

  NetworkView.prototype._toSvg = function (cx, cy) {
    var r = this.svg.getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  };
  NetworkView.prototype._toGraph = function (cx, cy) {
    var p = this._toSvg(cx, cy);
    return { x: (p.x - this.zoom.x) / this.zoom.k, y: (p.y - this.zoom.y) / this.zoom.k };
  };
  NetworkView.prototype._applyTransform = function () {
    this.viewport.setAttribute('transform', 'translate(' + this.zoom.x + ',' + this.zoom.y + ') scale(' + this.zoom.k + ')');
  };

  NetworkView.prototype._onResize = function () {
    if (!this.graph) return;
    var self = this;
    cancelAnimationFrame(this._resizeRaf);
    this._resizeRaf = requestAnimationFrame(function () { self._relayout(); });
  };

  NetworkView.prototype._relayout = function () {
    if (!this.graph) return;
    // 面板未完成布局时不写入尺寸，避免用最小值覆盖真实画布
    if (this.stage.clientWidth < 10 || this.stage.clientHeight < 10) return;
    var w = Math.max(240, this.stage.clientWidth);
    var h = Math.max(220, this.stage.clientHeight);
    if (Math.abs(w - this.w) < 4 && Math.abs(h - this.h) < 4) return;
    // 尺寸变了，正在跑的视图切换动画和它的收尾回调都要作废，否则会把旧坐标写回来
    this._viewToken++;
    cancelAnimationFrame(this._raf);
    this.w = w; this.h = h;
    this.stage.classList.toggle('is-narrow', w < 430);
    this.svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    this._computeLayouts();
    this.pos = this.layouts[this.view] || this.layouts.overview;
    this._place();
    this.paint();
  };

  /* ---------------- 数据与 DOM ---------------- */
  NetworkView.prototype.setGraph = function (graph) {
    this._viewToken++;
    cancelAnimationFrame(this._raf);
    this.graph = graph;
    this.w = Math.max(240, this.stage.clientWidth || 640);
    this.h = Math.max(220, this.stage.clientHeight || 430);
    this.svg.setAttribute('viewBox', '0 0 ' + this.w + ' ' + this.h);
    this.edgeLayer.textContent = '';
    this.nodeLayer.textContent = '';
    this.nodeEls = {};
    this.edgeEls = [];
    this.selected = null;
    this.highlightNodes = null;
    this.highlightEdges = null;
    this.sim = null;
    this.zoom = { k: 1, x: 0, y: 0 };
    this._applyTransform();
    this._computeLayouts();
    this.pos = this.layouts[this.view] || this.layouts.overview;
    this._build();
    this.t = graph.tmax;
    this._place();
    this.paint();
  };

  NetworkView.prototype._build = function () {
    var self = this;
    this.graph.edges.forEach(function (e) {
      var p = el('path', { 'class': 'edge', 'data-id': e.id, fill: 'none', 'vector-effect': 'non-scaling-stroke' });
      var hit = el('path', { 'class': 'edge-hit', fill: 'none', stroke: 'transparent', 'stroke-width': 12, 'stroke-linecap': 'round', style: 'cursor:pointer' });
      hit.addEventListener('pointerenter', function (ev) { self._edgeTip(e, ev); });
      hit.addEventListener('pointermove', function (ev) { self._edgeTip(e, ev); });
      hit.addEventListener('pointerleave', function () { self._hideTip(); });
      hit.addEventListener('click', function (ev) {
        ev.stopPropagation();
        self.onEdge(e);
        self._edgeTip(e, ev);
      });
      self.edgeLayer.appendChild(p);
      self.edgeLayer.appendChild(hit);
      self.edgeEls.push({ e: e, path: p, hit: hit });
    });

    this.graph.nodes.forEach(function (n, ni) {
      n._labelBelow = ni % 3 === 1;
      var g = el('g', { 'class': 'node', 'data-id': n.id, tabindex: '0', role: 'button' });
      var halo = el('circle', { 'class': 'halo', fill: 'none', stroke: 'transparent' });
      var dot = el('circle', { 'class': 'n-dot' });
      var ring = el('circle', { 'class': 'bot-ring', fill: 'none', stroke: '#c2554a', 'stroke-width': 1, 'stroke-dasharray': '2 2' });
      var label = el('text', {
        'class': 'lbl', 'text-anchor': 'middle', 'font-size': 8.5, fill: '#aab4c0',
        stroke: '#080b10', 'stroke-width': 2.6, 'paint-order': 'stroke'
      });
      label.textContent = n.isSource ? '@' + n.user.username : n.user.name;
      g.appendChild(halo); g.appendChild(dot); g.appendChild(ring); g.appendChild(label);

      g.addEventListener('pointerenter', function (ev) { self._nodeTip(n, ev); });
      g.addEventListener('pointermove', function (ev) { self._nodeTip(n, ev); });
      g.addEventListener('pointerleave', function () { self._hideTip(); });
      g.addEventListener('focus', function () { self._nodeTip(n, self._centerOf(n)); });
      g.addEventListener('blur', function () { self._hideTip(); });
      g.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); self.select(n.id); self.onSelect(n); }
      });
      g.addEventListener('pointerdown', function (ev) {
        self._pts[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
        if (Object.keys(self._pts).length === 2 && self._pinchStart) { self._pinchStart(); return; }
        if (ev.button !== 0) return;
        ev.stopPropagation();
        var gp = self._toGraph(ev.clientX, ev.clientY);
        var cur = self.pos[n.id];
        self._drag = { id: n.id, dx: cur.x - gp.x, dy: cur.y - gp.y, moved: false, sx: ev.clientX, sy: ev.clientY };
        try { g.setPointerCapture(ev.pointerId); } catch (err) {}
        self.stage.style.cursor = 'grabbing';
      });
      g.addEventListener('pointermove', function (ev) {
        if (self._pinch) return;
        if (!self._drag || self._drag.id !== n.id) return;
        var gp = self._toGraph(ev.clientX, ev.clientY);
        if (Math.abs(ev.clientX - self._drag.sx) + Math.abs(ev.clientY - self._drag.sy) > 3) self._drag.moved = true;
        self.pos[n.id] = { x: gp.x + self._drag.dx, y: gp.y + self._drag.dy };
        self._place();
      });
      g.addEventListener('pointerup', function (ev) {
        delete self._pts[ev.pointerId];
        if (Object.keys(self._pts).length < 2) { self._pinch = null; self.stage.classList.remove('is-pinching'); }
        var wasDrag = self._drag ? self._drag.moved : false;
        self._drag = null;
        self.stage.style.cursor = '';
        if (!wasDrag) { self.select(n.id); self.onSelect(n); }
      });
      self.nodeLayer.appendChild(g);
      self.nodeEls[n.id] = { g: g, dot: dot, halo: halo, ring: ring, label: label };
    });
  };

  /* ---------------- 布局 ---------------- */
  NetworkView.prototype._computeLayouts = function () {
    var g = this.graph;
    if (!g) return;
    var W = this.w, H = this.h;
    var n = g.nodes.length;
    // 松弛在固定虚拟画布上进行，形状与容器尺寸无关，最后再整体缩放到实际面板
    var VW = 900, VH = 620;

    // 社群中心
    var comms = g.communities;
    var cx = VW / 2, cy = VH / 2;
    var R = Math.min(VW, VH) * 0.3;
    var centers = {};
    comms.forEach(function (c, i) {
      var a = (i / Math.max(1, comms.length)) * Math.PI * 2 - Math.PI / 2;
      centers[c.id] = { x: cx + Math.cos(a) * R, y: cy + Math.sin(a) * R };
    });
    this.commCenters = centers;

    var pos = {};
    g.nodes.forEach(function (nd, i) {
      var c = centers[nd.community] || { x: cx, y: cy };
      var a = (i * 2.399963) % (Math.PI * 2);
      var rr = 18 + (i % 7) * 9;
      pos[nd.id] = { x: c.x + Math.cos(a) * rr, y: c.y + Math.sin(a) * rr };
    });

    // 力导向松弛
    var seed = 20260214;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    var adjPairs = [];
    g.edges.forEach(function (e) {
      if (pos[e.source] && pos[e.target]) adjPairs.push([e.source, e.target, e.type]);
    });
    var k = 0.92 * Math.sqrt((VW * VH) / Math.max(12, n));
    var invN = 1 / Math.max(1, n - 1);
    var alpha = 1;
    for (var iter = 0; iter < 520; iter++) {
      var disp = {};
      g.nodes.forEach(function (nd) { disp[nd.id] = { x: 0, y: 0 }; });
      for (var i = 0; i < g.nodes.length; i++) {
        for (var j = i + 1; j < g.nodes.length; j++) {
          var a = g.nodes[i], b = g.nodes[j];
          var pa = pos[a.id], pb = pos[b.id];
          var dx = pa.x - pb.x, dy = pa.y - pb.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 0.01) { dx = (rnd() - 0.5); dy = (rnd() - 0.5); d2 = dx * dx + dy * dy; }
          var d = Math.sqrt(d2);
          var f = (k * k) / d * invN * 1.7;
          var ux = dx / d, uy = dy / d;
          disp[a.id].x += ux * f; disp[a.id].y += uy * f;
          disp[b.id].x -= ux * f; disp[b.id].y -= uy * f;
          var minD = (a.isSource ? 15 : 6) + (b.isSource ? 15 : 6) + 8;
          if (d < minD) {
            var push = (minD - d) * 0.5;
            disp[a.id].x += ux * push; disp[a.id].y += uy * push;
            disp[b.id].x -= ux * push; disp[b.id].y -= uy * push;
          }
        }
      }
      adjPairs.forEach(function (pair) {
        var pa = pos[pair[0]], pb = pos[pair[1]];
        if (!pa || !pb) return;
        var dx = pa.x - pb.x, dy = pa.y - pb.y;
        var d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        var L = pair[2] === 'reply' ? k * 0.52 : k * 0.78;
        var f = (d - L) * 0.17;
        var ux = dx / d, uy = dy / d;
        disp[pair[0]].x -= ux * f; disp[pair[0]].y -= uy * f;
        disp[pair[1]].x += ux * f; disp[pair[1]].y += uy * f;
      });
      g.nodes.forEach(function (nd) {
        var c = centers[nd.community] || { x: cx, y: cy };
        var p = pos[nd.id];
        disp[nd.id].x += (c.x - p.x) * 0.05;
        disp[nd.id].y += (c.y - p.y) * 0.05;
        disp[nd.id].x += (cx - p.x) * 0.015;
        disp[nd.id].y += (cy - p.y) * 0.015;
        var len = Math.sqrt(disp[nd.id].x * disp[nd.id].x + disp[nd.id].y * disp[nd.id].y);
        var cap = 8 * alpha + 0.8;
        if (len > cap) { disp[nd.id].x *= cap / len; disp[nd.id].y *= cap / len; }
        p.x += disp[nd.id].x;
        p.y += disp[nd.id].y;
      });
      alpha *= 0.986;
    }

    // 松弛结束后整体缩放并居中，避免节点被硬边界压成一排
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    g.nodes.forEach(function (nd) {
      var p = pos[nd.id];
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    });
    if (!isFinite(minX)) { minX = 0; maxX = W; minY = 0; maxY = H; }
    var bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
    var narrow = this.stage.classList.contains('is-narrow') && !this.compact;
    var padX = narrow ? 40 : 46, padT = narrow ? 56 : 34, padB = narrow ? 74 : 42;
    var scale = Math.min((W - padX * 2) / bw, (H - padT - padB) / bh, 2.4);
    var offX = (W - bw * scale) / 2 - minX * scale;
    var offY = padT + (H - padT - padB - bh * scale) / 2 - minY * scale;
    // 画布通常比图更宽，按高度贴合后两侧会留空，这里做一点有上限的横向铺展
    var usableW = W - padX * 2;
    var usedW = bw * scale;
    var stretch = (usedW > 1 && usedW < usableW * 0.8) ? Math.min(usableW / usedW, 1.3) : 1;
    var midX = W / 2;
    g.nodes.forEach(function (nd) {
      var p = pos[nd.id];
      p.x = midX + (p.x * scale + offX - midX) * stretch;
      p.y = p.y * scale + offY;
    });
    this.layouts.overview = pos;

    // 时间轴视图：x = 时间，y = 层级
    var tpos = {};
    var maxDepth = Math.max(1, g.maxDepth);
    var top = 54, bottom = H - 42;
    var left = 54, right = W - 40;
    var tmax = Math.max(1, g.tmax);
    g.nodes.forEach(function (nd, i) {
      var t = clamp(nd.time / tmax, 0, 1);
      var y = top + (nd.depth / maxDepth) * (bottom - top);
      y += ((i * 37) % 15 - 7) * 0.9;
      tpos[nd.id] = { x: left + t * (right - left) + ((i % 5) - 2) * 3.2, y: clamp(y, 30, H - 24) };
    });
    this.layouts.timeline = tpos;

    // 社群视图：每个社群一个圆
    var cpos = {};
    var bigR = Math.min(W, H) * 0.31;
    var ccx = W / 2, ccy = H / 2;
    comms.forEach(function (c, ci) {
      var a = (ci / Math.max(1, comms.length)) * Math.PI * 2 - Math.PI / 2;
      var center = { x: ccx + Math.cos(a) * bigR, y: ccy + Math.sin(a) * bigR };
      var inner = 16 + Math.sqrt(c.size) * 9;
      c.members.forEach(function (id, mi) {
        var aa = (mi / Math.max(1, c.size)) * Math.PI * 2 + ci;
        var rr = inner * (0.55 + ((mi % 5) / 9));
        cpos[id] = { x: center.x + Math.cos(aa) * rr, y: center.y + Math.sin(aa) * rr };
      });
    });
    this.layouts.community = cpos;

    // 扩散路径：按深度同心环
    var ppos = {};
    var rings = Math.min(W, H) / 2 - 46;
    var ringStep = rings / Math.max(1, maxDepth);
    var kids = {};
    g.nodes.forEach(function (nd) { kids[nd.id] = []; });
    g.nodes.forEach(function (nd) { if (nd.parent && kids[nd.parent]) kids[nd.parent].push(nd.id); });
    var self = this;
    function place(id, a0, a1, depth) {
      var nd = g.map[id];
      if (!nd) return;
      var r = depth === 0 ? 0 : 40 + (depth - 0.35) * ringStep;
      var mid = (a0 + a1) / 2;
      ppos[id] = { x: W / 2 + Math.cos(mid) * r, y: H / 2 + Math.sin(mid) * r };
      var ch = (kids[id] || []).slice().sort(function (x, y) {
        return (g.map[x] ? g.map[x].time : 0) - (g.map[y] ? g.map[y].time : 0);
      });
      var span = a1 - a0;
      ch.forEach(function (cid, i) {
        var s = a0 + span * (i / Math.max(1, ch.length));
        var e = a0 + span * ((i + 1) / Math.max(1, ch.length));
        var shrink = Math.min(0.22, span * 0.08);
        place(cid, s + shrink, e - shrink, depth + 1);
      });
    }
    place(g.root, -Math.PI / 2, Math.PI * 1.5, 0);
    g.nodes.forEach(function (nd, i) {
      if (!ppos[nd.id]) ppos[nd.id] = { x: W / 2 + Math.cos(i) * 80, y: H / 2 + Math.sin(i) * 80 };
    });
    this.layouts.paths = ppos;
    this.layouts.influencers = this.layouts.overview;
  };

  NetworkView.prototype._place = function () {
    var self = this;
    var g = this.graph;
    if (!g) return;
    this.edgeEls.forEach(function (item) {
      var a = self.pos[item.e.source], b = self.pos[item.e.target];
      if (!a || !b) return;
      var d;
      if (item.e.type === 'quote') {
        var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        var dx = b.x - a.x, dy = b.y - a.y;
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        var off = 13;
        d = 'M' + a.x + ',' + a.y + 'Q' + (mx - dy / len * off) + ',' + (my + dx / len * off) + ' ' + b.x + ',' + b.y;
      } else {
        d = 'M' + a.x + ',' + a.y + 'L' + b.x + ',' + b.y;
      }
      item.path.setAttribute('d', d);
      item.hit.setAttribute('d', d);
    });
    g.nodes.forEach(function (n) {
      var p = self.pos[n.id];
      var e = self.nodeEls[n.id];
      if (!p || !e) return;
      e.g.setAttribute('transform', 'translate(' + p.x + ',' + p.y + ')');
    });
  };

  NetworkView.prototype._radius = function (n) {
    var base = 4 + 8.2 * Math.sqrt(n.inflNorm || 0);
    if (n.isSource) base = 14;
    if (this.compact) base *= 0.86;
    return base;
  };

  /* ---------------- 状态与重绘 ---------------- */
  NetworkView.prototype.setTime = function (t) {
    this.t = t;
    this.paint();
  };

  NetworkView.prototype.setView = function (name) {
    if (!this.layouts[name]) name = 'overview';
    var from = this.pos;
    var to = this.layouts[name];
    var self = this;
    this.view = name;
    this._viewToken++;
    var token = this._viewToken;
    var done = false;
    var settle = function () {
      if (done || token !== self._viewToken) return;
      done = true;
      var target = self.layouts[name] || to;
      self.pos = {};
      Object.keys(target).forEach(function (id) { self.pos[id] = { x: target[id].x, y: target[id].y }; });
      self._place();
      self.paint();
    };
    if (!this._reduce()) {
      var start = performance.now();
      var dur = 620;
      cancelAnimationFrame(this._raf);
      var step = function (now) {
        if (done || token !== self._viewToken) return;
        var p = clamp((now - start) / dur, 0, 1);
        var e = ease(p);
        Object.keys(to).forEach(function (id) {
          if (!from[id]) return;
          self.pos[id] = {
            x: from[id].x + (to[id].x - from[id].x) * e,
            y: from[id].y + (to[id].y - from[id].y) * e
          };
        });
        self._place();
        if (p < 1) self._raf = requestAnimationFrame(step);
        else { done = true; self.paint(); }
      };
      this._raf = requestAnimationFrame(step);
      setTimeout(settle, dur + 140);
    } else {
      settle();
    }
    this.paint();
  };

  NetworkView.prototype._reduce = function () {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  };

  NetworkView.prototype.setSimOverlay = function (overlay) {
    this.sim = overlay;
    this.paint();
  };

  NetworkView.prototype.select = function (id) {
    this.selected = id;
    if (id) {
      this.highlightNodes = null;
      this.highlightEdges = null;
    }
    this.paint();
  };

  NetworkView.prototype.highlightPath = function (id) {
    var g = this.graph;
    if (!g) return;
    var path = RIL.analysis.pathToSource(g, id);
    path.push(id);
    var nodeSet = {}, edgeSet = {};
    path.forEach(function (nid, i) {
      nodeSet[nid] = 1;
      if (i > 0) edgeSet[path[i - 1] + '>' + nid] = 1;
    });
    this.highlightNodes = nodeSet;
    this.highlightEdges = edgeSet;
    this.selected = id;
    this.paint();
  };

  NetworkView.prototype.clearHighlight = function () {
    this.highlightNodes = null;
    this.highlightEdges = null;
    this.paint();
  };

  NetworkView.prototype.focusNode = function (id) {
    var p = this.pos[id];
    if (!p) return;
    var k = clamp(Math.min(this.w, this.h) / 200, 1.25, 2.2);
    this.zoom.k = k;
    this.zoom.x = this.w / 2 - p.x * k;
    this.zoom.y = this.h / 2 - p.y * k;
    this._applyTransform();
  };

  NetworkView.prototype.focusCore = function (ids) {
    var self = this;
    var pts = (ids || []).map(function (id) { return self.pos[id]; }).filter(Boolean);
    if (!pts.length) return;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    pts.forEach(function (p) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    });
    var bw = Math.max(48, maxX - minX), bh = Math.max(48, maxY - minY);
    var k = clamp(Math.min((this.w * 0.66) / bw, (this.h * 0.66) / bh), 0.7, 2.4);
    this.zoom.k = k;
    this.zoom.x = this.w / 2 - ((minX + maxX) / 2) * k;
    this.zoom.y = this.h / 2 - ((minY + maxY) / 2) * k;
    this._applyTransform();
  };

  NetworkView.prototype.resetZoom = function () {
    this.zoom = { k: 1, x: 0, y: 0 };
    this._applyTransform();
  };

  NetworkView.prototype.zoomBy = function (factor) {
    var k2 = clamp(this.zoom.k * factor, 0.45, 4.5);
    var ratio = k2 / this.zoom.k;
    this.zoom.x = this.w / 2 - (this.w / 2 - this.zoom.x) * ratio;
    this.zoom.y = this.h / 2 - (this.h / 2 - this.zoom.y) * ratio;
    this.zoom.k = k2;
    this._applyTransform();
  };

  NetworkView.prototype.paint = function () {
    var g = this.graph;
    if (!g) return;
    var self = this;
    var t = this.t;
    var view = this.view;
    var sim = this.sim;
    var sel = this.selected;
    var hn = this.highlightNodes;
    var he = this.highlightEdges;

    var maxInfl = 0;
    g.nodes.forEach(function (n) { maxInfl = Math.max(maxInfl, n.inflNorm || 0); });

    g.nodes.forEach(function (n) {
      var e = self.nodeEls[n.id];
      if (!e) return;
      var active = sim ? (sim.reveal == null || n.time <= sim.reveal + 1e-6) : n.time <= t + 1e-6;
      var r = self._radius(n);
      var p = n.inflNorm || 0;
      var fill = ROLE_COLOR[n.role] || ROLE_COLOR.regular;
      var opacity = active ? 1 : 0.1;
      var stroke = 'rgba(7,9,12,.85)';
      var sw = 1.2;

      if (view === 'community') fill = (g.communities[n.community] || {}).color || '#6f93b4';
      if (view === 'influencers' && !n.isSource) {
        opacity *= (n.role === 'key') ? 1 : 0.28;
      }
      if (hn) {
        opacity = hn[n.id] ? 1 : 0.14;
        if (hn[n.id]) { stroke = '#e99b68'; sw = 1.6; }
      }

      if (sim) {
        var prob = sim.prob && sim.prob[n.id] != null ? sim.prob[n.id] : 1;
        var revealing = sim.reveal != null;
        if (prob < 0.02 || !active) {
          e.dot.setAttribute('fill', 'none');
          e.dot.setAttribute('stroke', '#6b3a33');
          e.dot.setAttribute('stroke-width', 1);
          e.dot.setAttribute('stroke-dasharray', '2 2');
          opacity = revealing ? 0 : 0.5;
        } else {
          e.dot.setAttribute('fill', fill);
          e.dot.setAttribute('stroke', stroke);
          e.dot.setAttribute('stroke-width', sw);
          e.dot.setAttribute('stroke-dasharray', 'none');
          opacity = 0.3 + 0.7 * prob;
        }
        if (sim.targets && sim.targets[n.id]) {
          e.halo.setAttribute('stroke', '#e99b68');
          e.halo.setAttribute('stroke-width', 1.1);
          e.halo.setAttribute('r', r + 5);
          e.halo.setAttribute('opacity', 1);
        } else {
          e.halo.setAttribute('opacity', 0);
        }
      } else {
        e.dot.setAttribute('fill', fill);
        e.dot.setAttribute('stroke', stroke);
        e.dot.setAttribute('stroke-width', sw);
        e.dot.setAttribute('stroke-dasharray', 'none');
        e.halo.setAttribute('opacity', sel === n.id ? 1 : 0);
        e.halo.setAttribute('stroke', '#e99b68');
        e.halo.setAttribute('stroke-width', 1);
        e.halo.setAttribute('r', r + 4);
      }

      e.dot.setAttribute('r', r);
      e.g.setAttribute('opacity', opacity);
      e.dot.setAttribute('style', active ? '' : 'filter:none');

      // 自动化行为标记
      var showRing = n.botFlag && !sim;
      e.ring.setAttribute('r', r + 3.5);
      e.ring.setAttribute('opacity', showRing ? (active ? 0.85 : 0.15) : 0);

      // 标签
      var showLabel = self.showLabels && active && (n.isSource || n.role === 'key' || sel === n.id);
      if (view === 'influencers') showLabel = self.showLabels && active && (n.isSource || n.role === 'key');
      if (hn) showLabel = showLabel && !!hn[n.id];
      e.label.setAttribute('opacity', showLabel ? (sel === n.id ? 1 : 0.78) : 0);
      e.label.setAttribute('y', (n._labelBelow ? r + 12 : -(r + 7)));
      e.label.setAttribute('fill', sel === n.id ? '#ffffff' : '#a7b1bd');
    });

    g.edges.forEach(function (edge, i) {
      var item = self.edgeEls[i];
      if (!item) return;
      var a = self.pos[edge.source], b = self.pos[edge.target];
      if (!a || !b) return;
      var sourceNode = g.map[edge.source];
      var targetNode = g.map[edge.target];
      var active = sim ? (sim.reveal == null || edge.time <= sim.reveal + 1e-6) : (edge.time <= t + 1e-6);
      var baseColor = edge.type === 'quote' ? '#b5855f' : (edge.type === 'reply' ? '#6a7a8a' : '#6e86a0');
      var w = edge.type === 'retweet' ? (edge.time < 30 ? 1.1 : 0.9) : 0.8;
      var op = active ? (edge.type === 'quote' ? 0.34 : 0.26) : 0.03;
      var dash = edge.type === 'quote' ? '3 3' : (edge.type === 'reply' ? '1 3' : 'none');

      if (he) {
        var key = edge.source + '>' + edge.target;
        if (he[key]) { op = 0.95; w = 1.8; baseColor = '#e9b083'; dash = 'none'; }
        else { op = 0.05; }
      }
      if (view === 'timeline') { op = active ? 0.2 : 0.02; }
      if (view === 'paths' && !he) { op = active ? 0.08 : 0.015; }

      if (sim) {
        var pr = sim.edgeProb && sim.edgeProb[edge.id] != null ? sim.edgeProb[edge.id] : 1;
        op = 0.03 + 0.2 * pr;
        if (pr < 0.15) { baseColor = '#7a3f37'; dash = '2 4'; op = 0.28; }
        if (!active) op = 0;
      }

      item.path.setAttribute('stroke', baseColor);
      item.path.setAttribute('stroke-width', w);
      item.path.setAttribute('stroke-opacity', op);
      item.path.setAttribute('stroke-dasharray', dash);
    });
  };

  /* ---------------- 提示 ---------------- */
  NetworkView.prototype._nodeTip = function (n, ev) {
    if (!this.tip) return;
    var role = ROLE_LABEL[n.role] || '参与者';
    var desc = n.descendants;
    var t = Math.floor(n.time);
    this.tip.innerHTML =
      '<div class="tip-role">' + role + (n.botFlag ? ' · 行为特征异常' : '') + '</div>' +
      '<b>@' + escapeHtml(n.user.username) + '</b>' +
      '<span>' + escapeHtml(n.user.name) + ' · 粉丝 ' + fmt(n.user.followers_count) + '</span>' +
      '<span>到达 ' + (t >= 60 ? Math.floor(t / 60) + ' 小时 ' + (t % 60) + ' 分' : t + ' 分钟') + ' · 影响 ' + desc + ' 个下游节点</span>';
    this._moveTip(ev.clientX, ev.clientY);
    this.tip.classList.add('show');
  };
  NetworkView.prototype._edgeTip = function (edge, ev) {
    if (!this.tip) return;
    var typeMap = { retweet: '转发', quote: '引用', reply: '回复' };
    this.tip.innerHTML =
      '<div class="tip-role">' + (typeMap[edge.type] || edge.type) + '</div>' +
      '<b>@' + escapeHtml((this.graph.map[edge.source] || {}).user ? this.graph.map[edge.source].user.username : edge.source) +
      ' → @' + escapeHtml((this.graph.map[edge.target] || {}).user ? this.graph.map[edge.target].user.username : edge.target) + '</b>' +
      '<span>发生时间 ' + Math.round(edge.time) + ' 分钟</span>';
    this._moveTip(ev.clientX, ev.clientY);
    this.tip.classList.add('show');
  };
  NetworkView.prototype._centerOf = function (n) {
    var p = this.pos[n.id] || { x: this.w / 2, y: this.h / 2 };
    var r = this.svg.getBoundingClientRect();
    return { clientX: r.left + p.x * this.zoom.k + this.zoom.x, clientY: r.top + p.y * this.zoom.k + this.zoom.y };
  };
  NetworkView.prototype._moveTip = function (cx, cy) {
    var box = this.stage.getBoundingClientRect();
    var x = cx - box.left + 14;
    var y = cy - box.top + 14;
    var w = this.tip.offsetWidth || 180;
    var h = this.tip.offsetHeight || 80;
    if (x + w > box.width - 8) x = cx - box.left - w - 12;
    if (y + h > box.height - 8) y = cy - box.top - h - 12;
    this.tip.style.left = x + 'px';
    this.tip.style.top = y + 'px';
  };
  NetworkView.prototype._hideTip = function () {
    if (this.tip) this.tip.classList.remove('show');
  };

  function fmt(n) {
    n = Number(n) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  NetworkView.prototype.destroy = function () {
    if (this._ro) this._ro.disconnect();
    if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
    cancelAnimationFrame(this._raf);
  };

  RIL.NetworkView = NetworkView;
  RIL.graphUtil = { fmt: fmt, escapeHtml: escapeHtml, ROLE_COLOR: ROLE_COLOR, ROLE_LABEL: ROLE_LABEL };
})(window.RIL);
