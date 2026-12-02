/* =========================================================
   轻量折线图（原生 SVG，无外部依赖）
   支持悬停十字线、点击选中序列、容器尺寸自适应
   ========================================================= */
window.RIL = window.RIL || {};

(function (RIL) {
  'use strict';
  var SVGNS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function LineChart(svg, tipEl, wrapEl, opts) {
    this.svg = svg;
    this.tip = tipEl;
    this.wrap = wrapEl;
    this.opts = opts || {};
    this.data = null;
    this.hoverMin = null;
    this.w = 420;
    this.h = 240;
    this.pad = { l: 30, r: 12, t: 14, b: 24 };
    var self = this;
    svg.addEventListener('pointermove', function (e) { self._onMove(e); });
    svg.addEventListener('pointerleave', function () { self._onLeave(); });
    svg.addEventListener('click', function (e) { self._onClick(e); });
    this._onWinResize = function () { self.render(); };
    window.addEventListener('resize', this._onWinResize);
  }

  LineChart.prototype.setData = function (data) {
    this.data = data;
    this.hoverMin = null;
    this.render();
  };
  LineChart.prototype.clear = function () {
    this.data = null;
    this._drawn = false;
    this.svg.textContent = '';
  };

  LineChart.prototype.render = function () {
    var svg = this.svg;
    var wrap = this.wrap;
    if (!wrap || !wrap.clientWidth) return;
    var w = Math.max(240, wrap.clientWidth - 20);
    var h = Math.max(180, wrap.clientHeight - 18);
    if (this._lastW === w && this._lastH === h && this._drawn) return;
    this._lastW = w; this._lastH = h; this._drawn = true;
    this.w = w; this.h = h;
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    svg.textContent = '';
    if (!this.data) return;

    var d = this.data;
    var pad = this.pad;
    var iw = w - pad.l - pad.r;
    var ih = h - pad.t - pad.b;
    var tmax = Math.max(1, d.tmax);
    var yMax = Math.max(1, d.yMax);
    var self = this;

    var x = function (m) { return pad.l + (m / tmax) * iw; };
    var y = function (v) { return pad.t + ih - (v / yMax) * ih; };
    this._x = x; this._y = y; this._iw = iw; this._ih = ih; this._tmax = tmax;

    // 网格
    var gGrid = el('g', { stroke: '#1c232c', 'stroke-width': 1 });
    for (var i = 0; i <= 4; i++) {
      var yy = pad.t + (ih / 4) * i;
      gGrid.appendChild(el('line', { x1: pad.l, x2: w - pad.r, y1: yy, y2: yy, 'stroke-dasharray': i === 4 ? 'none' : '2 4' }));
    }
    svg.appendChild(gGrid);

    // y 轴刻度
    for (var k = 0; k <= 4; k++) {
      var val = Math.round(yMax - (yMax / 4) * k);
      var tx = el('text', { x: pad.l - 6, y: pad.t + (ih / 4) * k + 3, 'text-anchor': 'end', 'font-size': 7.5, fill: '#5b636e' });
      tx.textContent = val;
      svg.appendChild(tx);
    }
    // x 轴刻度
    var steps = 4;
    for (var s = 0; s <= steps; s++) {
      var mm = (tmax / steps) * s;
      var t2 = el('text', { x: x(mm), y: h - 7, 'text-anchor': s === 0 ? 'start' : (s === steps ? 'end' : 'middle'), 'font-size': 7.5, fill: '#5b636e' });
      t2.textContent = Math.round(mm) + 'm';
      svg.appendChild(t2);
    }

    // 干预时刻竖线
    if (d.interventionAt != null && d.interventionAt > 0) {
      var ix = x(d.interventionAt);
      svg.appendChild(el('line', { x1: ix, x2: ix, y1: pad.t, y2: pad.t + ih, stroke: '#3c4b5b', 'stroke-width': 1, 'stroke-dasharray': '3 3' }));
      var it = el('text', { x: ix + 4, y: pad.t + 9, 'font-size': 7, fill: '#7c8794', 'letter-spacing': '.06em' });
      it.textContent = 'T0 ' + Math.round(d.interventionAt) + 'm';
      svg.appendChild(it);
    }

    // 曲线
    var gLines = el('g');
    d.series.forEach(function (s) {
      if (s.hidden) return;
      var pts = [];
      for (var m = 0; m <= tmax; m += 1) {
        var v = s.values[Math.min(m, s.values.length - 1)] || 0;
        pts.push(x(m).toFixed(1) + ',' + y(v).toFixed(1));
      }
      if (s.selected) {
        var grad = el('linearGradient', { id: 'area-' + s.key, x1: 0, y1: 0, x2: 0, y2: 1 });
        grad.appendChild(el('stop', { offset: '0', 'stop-color': s.color, 'stop-opacity': .16 }));
        grad.appendChild(el('stop', { offset: '1', 'stop-color': s.color, 'stop-opacity': 0 }));
        var defs = el('defs'); defs.appendChild(grad); svg.appendChild(defs);
        var area = 'M' + x(0) + ',' + y(0) + 'L' + pts.join('L') + 'L' + x(tmax) + ',' + y(0) + 'Z';
        svg.appendChild(el('path', { d: area, fill: 'url(#area-' + s.key + ')' }));
      }
      svg.appendChild(el('polyline', {
        points: pts.join(' '), fill: 'none', stroke: s.color,
        'stroke-width': s.selected ? 2 : 1.3,
        'stroke-opacity': s.selected ? 1 : 0.75,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round'
      }));
    });

    // 悬停层
    var cross = el('g', { opacity: 0 });
    this._cross = cross;
    this._crossLine = el('line', { y1: pad.t, y2: pad.t + ih, stroke: '#5d6a78', 'stroke-width': 1, 'stroke-dasharray': '2 3' });
    cross.appendChild(this._crossLine);
    this._crossDots = el('g');
    cross.appendChild(this._crossDots);
    svg.appendChild(cross);

    this._hitRect = el('rect', { x: pad.l, y: pad.t, width: iw, height: ih, fill: 'transparent' });
    svg.appendChild(this._hitRect);

    if (this.hoverMin != null) this._drawHover(this.hoverMin);
  };

  LineChart.prototype._onMove = function (e) {
    if (!this.data) return;
    var r = this.svg.getBoundingClientRect();
    var px = e.clientX - r.left;
    var t = ((px - this.pad.l) / this._iw) * this._tmax;
    t = Math.max(0, Math.min(this._tmax, t));
    this.hoverMin = t;
    this._drawHover(t, e.clientX, e.clientY);
  };

  LineChart.prototype._drawHover = function (t, cx, cy) {
    if (!this._cross) return;
    var x = this._x(t);
    this._cross.setAttribute('opacity', 1);
    this._crossLine.setAttribute('x1', x);
    this._crossLine.setAttribute('x2', x);
    this._crossDots.textContent = '';
    var d = this.data;
    var rows = [];
    d.series.forEach(function (s) {
      if (s.hidden) return;
      var v = s.values[Math.min(Math.round(t), s.values.length - 1)] || 0;
      rows.push({ s: s, v: v });
      var c = el('circle', { cx: x, cy: this._y(v), r: s.selected ? 3 : 2.4, fill: s.color, stroke: '#0b0f14', 'stroke-width': 1 });
      this._crossDots.appendChild(c);
    }, this);

    if (this.tip) {
      var box = this.wrap.getBoundingClientRect();
      var rx = x + 16;
      if (rx > this.w - 150) rx = x - 150;
      var ry = 8;
      if (cy != null) {
        var py = cy - box.top - 30;
        ry = Math.max(6, Math.min(this.h - 130, py));
      }
      this.tip.style.left = rx + 'px';
      this.tip.style.top = ry + 'px';
      var html = '<div class="t-min">T + ' + Math.round(t) + ' MIN</div>';
      rows.sort(function (a, b) { return b.v - a.v; }).forEach(function (row) {
        html += '<div class="t-row"><span><i style="background:' + row.s.color + '"></i>' + row.s.short + '</span><b>' + Math.round(row.v) + '</b></div>';
      });
      this.tip.innerHTML = html;
      this.tip.classList.add('show');
    }
  };

  LineChart.prototype._onLeave = function () {
    this.hoverMin = null;
    if (this._cross) this._cross.setAttribute('opacity', 0);
    if (this.tip) this.tip.classList.remove('show');
  };

  LineChart.prototype._onClick = function (e) {
    if (!this.data || !this.opts.onPick) return;
    var r = this.svg.getBoundingClientRect();
    var t = ((e.clientX - r.left - this.pad.l) / this._iw) * this._tmax;
    t = Math.max(0, Math.min(this._tmax, t));
    var py = e.clientY - r.top;
    var best = null, bestDist = Infinity;
    this.data.series.forEach(function (s) {
      if (s.hidden) return;
      var v = s.values[Math.min(Math.round(t), s.values.length - 1)] || 0;
      var dist = Math.abs(this._y(v) - py);
      if (dist < bestDist) { bestDist = dist; best = s; }
    }, this);
    if (best) this.opts.onPick(best.key);
  };

  LineChart.prototype.destroy = function () {
    if (this._onWinResize) window.removeEventListener('resize', this._onWinResize);
  };

  RIL.LineChart = LineChart;
})(window.RIL);
