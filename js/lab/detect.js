/* =========================================================
   STAGE 01 · DISCOVER
   信息流筛选 + 检测流程演示（规则打分的 Demo Inference）
   ========================================================= */
window.RIL = window.RIL || {};
RIL.state = RIL.state || {};

(function (RIL) {
  'use strict';

  var esc = function (s) { return RIL.graphUtil.escapeHtml(s); };

  var LEX = ['突发', '紧急', '震惊', '速转', '快转', '转发', '转需', '内部消息', '据可靠', '疑似', '网传', '据传', '疯传', '停运', '中断', '攻击', '太可怕', '吓人',
    '千万别', '曝光', '必须', '都别', '马上', '立刻', '！！！', '出大事', '黑心', '顶上去', '越多人'];
  var SKEPTIC = ['等官方', '未证实', '不要转', '未经证实', '以官方', '无法核实', '没有编号', '建议以', '不是网络攻击', '别把', '存疑', '尚无', '回应'];

  var els = {};
  var graph = null;
  var event = null;
  var feedItems = [];
  var selectedId = null;
  var scoreCache = {};
  var timers = [];
  var propRiskCache = null;

  function $(id) { return document.getElementById(id); }

  function init() {
    els.search = $('feedSearch');
    els.topic = $('feedTopic');
    els.window = $('feedWindow');
    els.sort = $('feedSort');
    els.count = $('feedCount');
    els.list = $('feedList');
    els.empty = $('detectEmpty');
    els.body = $('detectBody');
    els.sel = $('selTweet');
    els.analyze = $('analyzeBtn');
    els.clear = $('clearBtn');
    els.pipeline = $('pipeline');
    els.result = $('detectResult');
    els.verdict = $('verdictValue');
    els.verdictSub = $('verdictSub');
    els.gaugeFill = $('gaugeFill');
    els.gaugeNum = $('gaugeNum');
    els.riskScore = $('riskScore');
    els.riskLevel = $('riskLevel');
    els.features = $('featureList');
    els.evidence = $('evidenceList');
    els.trace = $('traceBtn');
    els.traceEvent = $('traceEventId');

    var onFilter = function () { renderFeed(); };
    els.search.addEventListener('input', onFilter);
    els.topic.addEventListener('change', onFilter);
    els.window.addEventListener('change', onFilter);
    els.sort.addEventListener('change', onFilter);

    els.analyze.addEventListener('click', function () { analyze(); });
    els.clear.addEventListener('click', function () { select(null); });
    els.trace.addEventListener('click', function () {
      if (RIL.app) RIL.app.traceTo(selectedId);
    });
  }

  function setEvent(ev, g) {
    event = ev;
    graph = g;
    propRiskCache = null;
    scoreCache = {};
    selectedId = null;
    fillTopics();
    renderFeed();
    clearPanel();
    els.traceEvent.textContent = ev.meta.id;
  }

  function fillTopics() {
    var topics = (event.meta.topics || []).slice(0, 6);
    els.topic.innerHTML = '<option value="all">全部话题</option>' +
      topics.map(function (t) { return '<option value="' + esc(t) + '">' + esc(t) + '</option>'; }).join('');
  }

  /* ---------------- 事件级传播特征 ---------------- */
  function eventPropRisk() {
    if (propRiskCache != null) return propRiskCache;
    var n = graph.nodes.length;
    var sizeNorm = Math.min(1, Math.log(Math.max(2, n)) / Math.log(90));
    var depthNorm = Math.min(1, graph.maxDepth / 5);
    var velocity = n / Math.max(30, graph.tmax) * 60;
    var velNorm = Math.min(1, velocity / 30);
    var bots = graph.nodes.filter(function (x) { return x.botFlag; }).length / Math.max(1, n);
    var rt = 0, rp = 0;
    graph.nodes.forEach(function (x) {
      if (x.tweet) { rt += x.tweet.retweet_count || 0; rp += (x.tweet.reply_count || 0) + 1; }
    });
    var broadcast = Math.min(1, (rt / Math.max(1, rp)) / 8);
    var srcNode = graph.map[graph.root];
    var srcCue = srcNode && srcNode.tweet ? textScore(srcNode.tweet.text || '').risk : 0;
    propRiskCache = clamp(
      0.22 * sizeNorm + 0.16 * depthNorm + 0.18 * velNorm +
      0.10 * bots + 0.13 * broadcast + 0.21 * srcCue, 0, 1);
    return propRiskCache;
  }

  function textScore(text) {
    var hits = LEX.filter(function (w) { return text.indexOf(w) >= 0; });
    var skeptic = SKEPTIC.filter(function (w) { return text.indexOf(w) >= 0; });
    var hasLink = /https?:\/\/|www\./.test(text);
    var attribution = /(工作人员称|据称|据悉|网传|群里|朋友说|内部消息|有人称)/.test(text);
    return {
      risk: clamp(hits.length * 0.155 + (hasLink ? -0.20 : 0.08) + (attribution ? 0.13 : 0) - skeptic.length * 0.26, 0, 1),
      hits: hits, skeptic: skeptic, hasLink: hasLink, attribution: attribution
    };
  }

  // 单帖层面的传播风险：看这条帖自身带出的扩散规模、速度与结构位置
  function nodePropRisk(node) {
    if (!graph) return 0;
    var total = Math.max(12, graph.nodes.length);
    var desc = node.descendants || 0;
    var reachNorm = clamp(desc / Math.max(4, total * 0.28), 0, 1);
    var speed = desc / Math.max(6, node.time + 6);
    var speedNorm = clamp(speed / 0.2, 0, 1);
    var depthNorm = clamp((node.depth || 0) / Math.max(1, graph.maxDepth || 4), 0, 1);
    var btNorm = clamp((node.betweenness || 0) / 0.1, 0, 1);
    return clamp(0.46 * reachNorm + 0.26 * speedNorm + 0.14 * depthNorm + 0.14 * btNorm, 0, 1);
  }

  function score(node) {
    if (!node) return null;
    if (scoreCache[node.id]) return scoreCache[node.id];
    var u = node.user || {};
    var tw = node.tweet || {};
    var text = (tw.text || '') + ' ' + (tw.hashtags || []).join(' ');
    var own = textScore(text);
    var hits = own.hits, skeptic = own.skeptic, hasLink = own.hasLink, attribution = own.attribution;
    var srcNode = graph.map[graph.root];
    var srcScore = srcNode && srcNode.tweet ? textScore(srcNode.tweet.text || '') : { risk: 0, hits: [] };
    var srcRisk = srcScore.risk;
    var isCounter = skeptic.length > 0 && hits.length < 4;
    // 事件级判断：以源帖文本为锚点，叠加本帖自身文本；含核实表述的帖子单独计分
    var textRisk = isCounter ? own.risk : clamp(0.72 * srcRisk + 0.28 * own.risk, 0, 1);

    var age = u.age_days || 0;
    var ratio = (u.following_count || 0) / Math.max(1, u.followers_count || 1);
    var userRisk = clamp(
      (age > 0 && age < 90 ? 0.34 : (age > 0 && age < 365 ? 0.16 : 0)) +
      (ratio > 6 ? 0.32 : ratio > 2.4 ? 0.16 : 0) +
      (u.verified ? -0.22 : 0.04) +
      ((u.followers_count || 0) < 500 ? 0.12 : 0) +
      (u.bot_flag ? 0.26 : 0), 0, 1);

    var eventRisk = eventPropRisk();
    var nodeRisk = nodePropRisk(node);
    // 事件整体风险决定结论方向，单帖传播表现决定这条帖的风险高低
    var propRisk = clamp(0.45 * eventRisk + 0.55 * nodeRisk, 0, 1);
    var raw = clamp(0.46 * textRisk + 0.14 * userRisk + 0.40 * eventRisk, 0, 1);
    if (isCounter) raw = clamp(raw - 0.34, 0, 1);
    var riskRaw = clamp(0.34 * textRisk + 0.12 * userRisk + 0.54 * propRisk, 0, 1);
    if (isCounter) riskRaw = clamp(riskRaw - 0.30, 0, 1);

    var p = 1 / (1 + Math.exp(-(raw - 0.5) * 13));
    var confidence = Math.max(p, 1 - p);
    var verdict = raw >= 0.5 ? 'rumor' : 'non-rumor';
    var risk = Math.round(riskRaw * 100);
    var level = risk >= 63 ? 'critical' : risk >= 50 ? 'high' : risk >= 42 ? 'mid' : 'low';

    var out = {
      verdict: verdict,
      confidence: confidence,
      risk: risk,
      level: level,
      isCounter: isCounter,
      text: { risk: textRisk, hits: hits, skeptic: skeptic, hasLink: hasLink, attribution: attribution },
      user: { risk: userRisk, age: age, ratio: ratio },
      prop: { risk: propRisk, event: eventRisk, node: nodeRisk },
      evidence: buildEvidence(node, u, tw, hits, skeptic, hasLink, attribution, ratio, srcScore.hits),
      weights: { text: 0.34, user: 0.12, prop: 0.54 }
    };
    scoreCache[node.id] = out;
    return out;
  }

  function buildEvidence(node, u, tw, hits, skeptic, hasLink, attribution, ratio, srcHits) {
    var out = [];
    if (!skeptic.length) {
      out.push(srcHits && srcHits.length
        ? '源帖文本命中 ' + srcHits.length + ' 个紧迫或转述类表述：' + srcHits.slice(0, 4).join('、') + '。'
        : '源帖文本未出现明显的紧迫或转述类表述。');
    }
    if (skeptic.length) {
      out.push('文本包含质疑或核实类表述（' + skeptic.slice(0, 2).join('、') + '），判为反叙事内容而非传播未证实说法。');
    } else if (hits.length) {
      out.push('文本命中 ' + hits.length + ' 个紧迫或煽动性表述：' + hits.slice(0, 4).join('、') + '。');
    } else {
      out.push('文本未出现明显的紧迫、煽动或二手转述表述。');
    }
    out.push(hasLink
      ? '正文附带可核验链接，信源指向相对明确。'
      : '正文未附可核验链接' + (attribution ? '，且采用“' + (attribution ? '转述' : '') + '他人说法”的表述方式。' : '。'));
    out.push('账号注册 ' + (u.age_days || 0) + ' 天，粉丝 ' + fmt(u.followers_count) + '，关注 ' + fmt(u.following_count) +
      '，关注/粉丝比 ' + (ratio ? ratio.toFixed(1) : '0.0') + '。');
    out.push('传播层面：整条级联 ' + graph.nodes.length + ' 个账号、最大深度 ' + graph.maxDepth +
      '，该节点位于第 ' + node.depth + ' 层，下游 ' + node.descendants + ' 个节点。');
    return out;
  }

  function fmt(n) {
    n = Number(n) || 0;
    if (n >= 10000) return (n / 10000).toFixed(1) + ' 万';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  /* ---------------- 信息流 ---------------- */
  function renderFeed() {
    if (!event) return;
    var q = (els.search.value || '').trim().toLowerCase();
    var topic = els.topic.value;
    var win = els.window.value;
    var sort = els.sort.value;

    var items = graph.nodes.filter(function (n) {
      var tw = n.tweet || {};
      var text = (tw.text || '') + ' ' + (tw.hashtags || []).join(' ') + ' ' + n.user.username + ' ' + n.user.name;
      if (q && text.toLowerCase().indexOf(q) < 0) return false;
      if (topic !== 'all' && (tw.hashtags || []).indexOf(topic) < 0) return false;
      if (win !== 'all' && n.time > Number(win)) return false;
      return true;
    });

    items.forEach(function (n) {
      if (!n._score) n._score = score(n);
    });
    items.sort(function (a, b) {
      if (sort === 'retweet') return (b.tweet ? b.tweet.retweet_count : 0) - (a.tweet ? a.tweet.retweet_count : 0);
      if (sort === 'risk') return b._score.risk - a._score.risk;
      return b.time - a.time;
    });

    feedItems = items;
    els.count.textContent = items.length + ' / ' + graph.nodes.length + ' 条';

    if (!items.length) {
      els.list.innerHTML = '<div class="feed-empty">没有符合条件的推文。<br>尝试放宽时间范围或清除关键词。</div>';
      return;
    }

    var html = items.map(function (n) {
      var u = n.user, tw = n.tweet || {};
      var sc = n._score;
      var level = sc.level;
      var text = tw.text || '';
      if (n.depth >= 2 && n.tie === 'retweet' && n.parent && graph.map[n.parent]) {
        text = 'RT @' + graph.map[n.parent].user.username + ': ' + text;
      }
      var shown = q ? highlight(text, q) : esc(text);
      var tags = (tw.hashtags || []).slice(0, 2).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
      var initial = (u.name || u.username || '?').slice(0, 1);
      return '<button class="feed-item' + (n.id === selectedId ? ' is-selected' : '') + '" role="listitem" data-id="' + esc(n.id) + '" type="button">' +
        '<span class="avatar' + (n.botFlag ? ' bot' : '') + '" style="background:hsl(' + (u.avatar_hue || 210) + ',18%,24%)">' + esc(initial) + '</span>' +
        '<span class="feed-main">' +
        '<span class="feed-head"><b>' + esc(u.name || u.username) + '</b><span class="handle">@' + esc(u.username) + '</span>' +
        '<span class="time">T+' + Math.round(n.time) + 'm</span></span>' +
        '<span class="feed-body">' + shown + '</span>' +
        (tags ? '<span class="feed-tags">' + tags + '</span>' : '') +
        '<span class="feed-stats">' +
        icon('rt') + fmtCount(tw.retweet_count) +
        icon('rp') + fmtCount(tw.reply_count) +
        icon('lk') + fmtCount(tw.favorite_count) +
        '<span class="risk-pill" data-level="' + level + '">' + levelLabel(level) + '</span>' +
        '</span></span></button>';
    }).join('');

    els.list.innerHTML = html;
    Array.prototype.forEach.call(els.list.querySelectorAll('.feed-item'), function (btn) {
      btn.addEventListener('click', function () { select(btn.dataset.id); });
    });
  }

  function highlight(text, q) {
    var safe = esc(text);
    if (!q) return safe;
    var idx = safe.toLowerCase().indexOf(q.toLowerCase());
    if (idx < 0) return safe;
    return safe.slice(0, idx) + '<mark>' + safe.slice(idx, idx + q.length) + '</mark>' + safe.slice(idx + q.length);
  }

  function levelLabel(level) {
    return ({ low: 'LOW', mid: 'MEDIUM', high: 'HIGH', critical: 'CRIT' })[level] || 'LOW';
  }
  function fmtCount(n) {
    n = Number(n) || 0;
    if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }
  function icon(type) {
    if (type === 'rt') return '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4.5V8h6M10 7.5V4H4"/><path d="M8 2.5L10 4 8 5.5M4 6.5L2 8l2 1.5"/></svg>';
    if (type === 'rp') return '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2.5h8v5H5.5L3 10V7.5H2z"/></svg>';
    return '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 9.5C3 7.5 1.5 6 1.5 4.4 1.5 3 2.6 2 4 2c.9 0 1.6.4 2 1.1C6.4 2.4 7.1 2 8 2c1.4 0 2.5 1 2.5 2.4 0 1.6-1.5 3.1-4.5 5.1z"/></svg>';
  }

  /* ---------------- 选中与检测 ---------------- */
  function select(id) {
    selectedId = id;
    RIL.state.selectedId = id;
    Array.prototype.forEach.call(els.list.querySelectorAll('.feed-item'), function (b) {
      b.classList.toggle('is-selected', b.dataset.id === id);
    });
    if (!id) { clearPanel(); return; }
    var node = graph.map[id];
    if (!node) return;
    var u = node.user, tw = node.tweet || {};
    els.empty.hidden = true;
    els.body.hidden = false;
    els.sel.innerHTML =
      '<div class="row">' +
      '<span class="avatar' + (node.botFlag ? ' bot' : '') + '" style="background:hsl(' + (u.avatar_hue || 210) + ',18%,24%)">' + esc((u.name || u.username).slice(0, 1)) + '</span>' +
      '<span class="who"><b>' + esc(u.name || u.username) + '</b><span>@' + esc(u.username) + ' · T+' + Math.round(node.time) + 'm</span></span>' +
      '</div>' +
      '<p>' + esc(tw.text || '（此节点没有文本）') + '</p>' +
      '<div class="meta"><span>RT ' + fmtCount(tw.retweet_count) + '</span><span>REPLY ' + fmtCount(tw.reply_count) + '</span>' +
      '<span>LIKE ' + fmtCount(tw.favorite_count) + '</span><span>DEPTH ' + node.depth + '</span></div>';
    resetPipeline();
    els.result.hidden = true;
    els.trace.disabled = false;
    els.traceEvent.textContent = event.meta.id;
  }

  function clearPanel() {
    els.empty.hidden = false;
    els.body.hidden = true;
    els.result.hidden = true;
    resetPipeline();
  }

  function resetPipeline() {
    clearTimers();
    Array.prototype.forEach.call(els.pipeline.querySelectorAll('.pipe-step'), function (li) {
      li.classList.remove('is-running', 'is-done');
      var bar = li.querySelector('.bar');
      if (bar) bar.style.width = '0%';
    });
  }

  function clearTimers() {
    timers.forEach(function (t) { clearTimeout(t); });
    timers = [];
  }

  function analyze() {
    if (!selectedId) return;
    var node = graph.map[selectedId];
    if (!node) return;
    resetPipeline();
    els.result.hidden = true;
    els.analyze.disabled = true;

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var steps = Array.prototype.slice.call(els.pipeline.querySelectorAll('.pipe-step'));
    var durations = reduce ? [0, 0, 0, 0] : [420, 500, 540, 640];
    var acc = 0;
    var result = score(node);

    steps.forEach(function (li, i) {
      acc += durations[i];
      timers.push(setTimeout(function () {
        if (i > 0) {
          steps[i - 1].classList.remove('is-running');
          steps[i - 1].classList.add('is-done');
          var prevBar = steps[i - 1].querySelector('.bar');
          if (prevBar) prevBar.style.width = '100%';
        }
        li.classList.add('is-running');
      }, i === 0 ? 10 : acc - durations[i]));
    });

    var total = acc + 140;
    timers.push(setTimeout(function () {
      steps[steps.length - 1].classList.remove('is-running');
      steps[steps.length - 1].classList.add('is-done');
      var lastBar = steps[steps.length - 1].querySelector('.bar');
      if (lastBar) lastBar.style.width = '100%';
      els.analyze.disabled = false;
      renderResult(node, result);
      if (RIL.app) RIL.app.markAnalyzed(node.id, result);
    }, total));
  }

  function renderResult(node, r) {
    els.result.hidden = false;
    var rumor = r.verdict === 'rumor';
    els.verdict.textContent = rumor ? 'Rumor' : 'Non-rumor';
    els.verdict.className = 'verdict-value ' + (rumor ? 'is-rumor' : 'is-clean');
    els.verdictSub.innerHTML = 'Demo Inference · 事件级判断 · ' + (r.isCounter
      ? '该帖包含核实或质疑表述，按反叙事内容处理'
      : '文本 34% · 账号 12% · 传播 54% 的规则加权');

    // 置信度仪表
    var len = els.gaugeFill.getTotalLength ? els.gaugeFill.getTotalLength() : 163;
    els.gaugeFill.style.strokeDasharray = len;
    els.gaugeFill.style.strokeDashoffset = len;
    els.gaugeFill.style.stroke = rumor ? '#d65a4c' : '#7fa88f';
    requestAnimationFrame(function () {
      els.gaugeFill.style.strokeDashoffset = len * (1 - r.confidence);
    });
    countTo(els.gaugeNum, Math.round(r.confidence * 100), '%', 620);

    els.riskScore.innerHTML = r.risk + '<small>/100</small>';
    els.riskLevel.textContent = ({ low: 'Low', mid: 'Medium', high: 'High', critical: 'Critical' })[r.level];
    els.riskLevel.style.color = { low: '#8fb7a2', mid: '#c8a978', high: '#e2836f', critical: '#e0604f' }[r.level];

    var rows = [
      { name: '文本表达', v: r.text.risk, w: '34%' },
      { name: '账号行为', v: r.user.risk, w: '12%' },
      { name: '传播结构', v: r.prop.risk, w: '54%' }
    ];
    els.features.innerHTML = rows.map(function (row) {
      return '<div class="feature-row' + (row.v > 0.5 ? ' risk' : '') + '"><span>' + row.name + '</span>' +
        '<div class="track"><i style="width:0%"></i></div><b>' + row.w + '</b></div>';
    }).join('');
    requestAnimationFrame(function () {
      Array.prototype.forEach.call(els.features.querySelectorAll('.track i'), function (bar, i) {
        bar.style.width = Math.round(rows[i].v * 100) + '%';
      });
    });

    els.evidence.innerHTML = r.evidence.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('');
  }

  function countTo(el, target, suffix, dur) {
    var start = performance.now();
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      el.textContent = target + suffix;
    };
    setTimeout(finish, dur + 80);
    function step(now) {
      if (done) return;
      var p = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(target * p) + suffix;
      if (p < 1) requestAnimationFrame(step);
      else finish();
    }
    requestAnimationFrame(step);
  }

  RIL.Discover = {
    init: init,
    setEvent: setEvent,
    score: score,
    select: select,
    getSelected: function () { return selectedId; }
  };
})(window.RIL);
