/* =========================================================
   实验室总控
   阶段路由、事件接入、数据导入弹窗、轻提示
   ========================================================= */
window.RIL = window.RIL || {};
RIL.state = RIL.state || {};

(function (RIL) {
  'use strict';

  var els = {};
  var event = null;
  var graph = null;
  var stage = 1;
  var csvText = '';
  var csvMapping = {};
  var csvHeaders = [];
  var toastTimer = 0;

  function $(id) { return document.getElementById(id); }

  function init() {
    els.tabs = Array.prototype.slice.call(document.querySelectorAll('.stage-tab'));
    els.panels = Array.prototype.slice.call(document.querySelectorAll('.stage-panel'));
    els.dataBtn = $('dataBtn');
    els.modal = $('dataModal');
    els.modalClose = $('modalClose');
    els.toast = $('labToast');

    RIL.Discover.init();
    RIL.Analyze.init();
    RIL.Intervene.init();

    els.tabs.forEach(function (tab) {
      tab.addEventListener('click', function () { goStage(parseInt(tab.dataset.stage, 10), false); });
    });

    document.addEventListener('ril:simulated', function () {
      setState(document.querySelector('.stage-tab[data-stage="3"]'), '已模拟');
    });

    bindModal();
    loadDemo('infra');

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (stage === 2) RIL.Analyze.refresh();
        if (stage === 3) RIL.Intervene.refresh();
      }, 140);
    });
  }

  /* ---------------- 阶段 ---------------- */
  function goStage(n, scroll) {
    stage = n;
    els.tabs.forEach(function (t) {
      var on = parseInt(t.dataset.stage, 10) === n;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
    });
    els.panels.forEach(function (p) {
      p.classList.toggle('is-active', parseInt(p.dataset.stagePanel, 10) === n);
    });
    if (n === 2) {
      RIL.Analyze.stop();
      RIL.Analyze.refresh();
      if (RIL.state.handoff) setState(document.querySelector('.stage-tab[data-stage="2"]'), '已接入');
    }
    if (n === 3) RIL.Intervene.refresh();
    setTimeout(function () {
      if (n === 2) RIL.Analyze.refresh();
      if (n === 3) RIL.Intervene.refresh();
    }, 80);
    if (n === 3 && RIL.state.simulated) setState(document.querySelector('.stage-tab[data-stage="3"]'), '已模拟');
    if (scroll) {
      var bench = document.querySelector('.lab-workbench');
      if (bench) {
        var y = bench.getBoundingClientRect().top + window.scrollY - 78;
        window.scrollTo({ top: y, behavior: 'smooth' });
      }
    }
  }

  function setState(tab, text) {
    if (!tab || !text) return;
    var el = tab.querySelector('.stage-state');
    if (el) el.textContent = text;
  }

  /* ---------------- 事件 ---------------- */
  function loadDemo(key) {
    var ev = RIL.data.demo(key);
    RIL.state.datasetKey = key;
    applyEvent(ev, key);
  }

  function applyEvent(ev, key) {
    event = ev;
    graph = RIL.analysis.build(ev);
    RIL.state.event = ev;
    RIL.state.graph = graph;
    RIL.state.analyzed = false;
    RIL.state.handoff = null;
    RIL.state.selectedId = null;
    RIL.state.handoffNodes = null;

    RIL.Discover.setEvent(ev, graph);
    RIL.Analyze.setEvent(ev, graph);
    RIL.Intervene.setEvent(ev, graph);

    $('dataChipText').textContent = ev.meta.sourceLabel;
    $('eventChip').textContent = ev.meta.code + ' · ' + ev.meta.title;
    setState(document.querySelector('.stage-tab[data-stage="1"]'), '待分析');
    setState(document.querySelector('.stage-tab[data-stage="2"]'), '待接入');
    setState(document.querySelector('.stage-tab[data-stage="3"]'), '待模拟');
    if (key) {
      Array.prototype.forEach.call(document.querySelectorAll('.dataset-card'), function (c) {
        c.classList.toggle('is-active', c.dataset.key === key);
      });
    }
  }

  /* ---------------- 阶段之间的传递 ---------------- */
  function markAnalyzed(nodeId, res) {
    RIL.state.analyzed = true;
    RIL.state.detection = { nodeId: nodeId, verdict: res.verdict, confidence: res.confidence, risk: res.risk, time: graph.map[nodeId] ? graph.map[nodeId].time : 0 };
    RIL.state.handoffNode = nodeId;
    setState(document.querySelector('.stage-tab[data-stage="1"]'), '已分析');
    setState(document.querySelector('.stage-tab[data-stage="2"]'), '可进入');
  }

  function traceTo(nodeId) {
    if (!nodeId || !graph) return;
    var node = graph.map[nodeId];
    if (!node) return;
    var sc = RIL.Discover.score(node);
    RIL.state.handoff = {
      eventId: graph.meta.id,
      code: graph.meta.code,
      time: node.time,
      nodeId: nodeId,
      verdict: sc.verdict,
      confidence: sc.confidence
    };
    var t = Math.min(graph.tmax, Math.max(10, node.time + 14));
    goStage(2, true);
    setTimeout(function () { RIL.Analyze.setTime(t, true); }, 60);
    toast('已接入事件 ' + graph.meta.code + ' 的检测结果，时间轴定位在 T+' + Math.round(t) + 'm');
  }

  function traceToIntervene() {
    if (!graph) return;
    var h = RIL.Analyze.getHandoff();
    var det = RIL.state.detection;
    h.snapshot = h.time;
    h.time = det && det.time != null
      ? Math.min(graph.tmax * 0.35, Math.max(5, Math.round(det.time + 6)))
      : Math.max(5, Math.round(graph.tmax * 0.2));
    RIL.state.handoff = h;
    RIL.state.handoffNodes = h.nodes;
    RIL.Intervene.setEvent(event, graph);
    goStage(3, true);
    toast('已接入 ' + h.nodes.length + ' 个关键节点；干预起点按检测时刻设为 T+' + Math.round(h.time) + 'm');
    setState(document.querySelector('.stage-tab[data-stage="3"]'), '待运行');
  }

  /* ---------------- 数据弹窗 ---------------- */
  function bindModal() {
    els.dataBtn.addEventListener('click', openModal);
    els.modalClose.addEventListener('click', closeModal);
    els.modal.addEventListener('click', function (e) {
      if (e.target === els.modal) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && els.modal.classList.contains('open')) closeModal();
    });

    Array.prototype.forEach.call(document.querySelectorAll('.modal-tab'), function (tab) {
      tab.addEventListener('click', function () { setPane(tab.dataset.pane); });
    });

    renderDatasets();
    $('jsonApply').addEventListener('click', applyJson);
    $('csvApply').addEventListener('click', applyCsv);
    $('jsonFile').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (!f) return;
      readFile(f, function (text) {
        $('jsonText').value = text;
        log('jsonLog', [{ level: 'ok', text: '已读取 ' + f.name + '（' + Math.round(text.length / 1024) + ' KB）' }]);
      });
    });
    $('csvFile').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (f) readFile(f, handleCsvText);
    });
    setupDrop($('jsonDrop'), function (text) { $('jsonText').value = text; log('jsonLog', [{ level: 'ok', text: '文件已载入编辑框' }]); });
    setupDrop($('csvDrop'), handleCsvText);
  }

  function openModal() {
    els.modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    els.modalClose.focus();
  }
  function closeModal() {
    els.modal.classList.remove('open');
    document.body.style.overflow = '';
    els.dataBtn.focus();
  }
  function setPane(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.modal-tab'), function (t) {
      var on = t.dataset.pane === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
    });
    Array.prototype.forEach.call(document.querySelectorAll('.data-pane'), function (p) {
      p.classList.toggle('is-active', p.dataset.paneBody === name);
    });
  }

  function renderDatasets() {
    var list = $('datasetList');
    list.innerHTML = RIL.data.datasets.map(function (d) {
      return '<button class="dataset-card" data-key="' + d.key + '" type="button">' +
        '<span><b>' + d.name + '</b><span>' + d.desc + '</span></span>' +
        '<em>' + d.code + '</em></button>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('.dataset-card'), function (card) {
      card.addEventListener('click', function () {
        loadDemo(card.dataset.key);
        closeModal();
        toast('已切换到 ' + card.querySelector('b').textContent);
      });
    });
  }

  /* ---------------- 导入 ---------------- */
  function readFile(file, cb) {
    var reader = new FileReader();
    reader.onload = function () { cb(String(reader.result || '')); };
    reader.onerror = function () { toast('文件读取失败'); };
    reader.readAsText(file, 'utf-8');
  }

  function setupDrop(zone, cb) {
    ['dragenter', 'dragover'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove('over'); });
    });
    zone.addEventListener('drop', function (e) {
      var f = e.dataTransfer.files[0];
      if (f) readFile(f, cb);
    });
  }

  function applyJson() {
    var txt = $('jsonText').value.trim();
    if (!txt) { log('jsonLog', [{ level: 'err', text: '请先粘贴 JSON 或选择文件。' }]); return; }
    var obj;
    try { obj = JSON.parse(txt); }
    catch (err) { log('jsonLog', [{ level: 'err', text: 'JSON 解析失败：' + err.message }]); return; }
    var res = RIL.data.normalize(obj, { source: 'json', label: 'JSON IMPORT', note: '本地 JSON 事件导入' });
    log('jsonLog', res.messages);
    if (!res.ok) return;
    applyEvent(res.event, null);
    RIL.state.datasetKey = null;
    closeModal();
    toast('已载入导入事件：' + res.event.meta.title);
  }

  function handleCsvText(text) {
    csvText = text;
    var parsed;
    try { parsed = RIL.data.parseCSV(text); }
    catch (err) { log('csvLog', [{ level: 'err', text: 'CSV 解析失败：' + err.message }]); return; }
    if (!parsed.headers.length) { log('csvLog', [{ level: 'err', text: '没有识别到表头。' }]); return; }
    csvHeaders = parsed.headers;
    csvMapping = RIL.data.guessMapping(parsed.headers);
    renderMapping();
    renderPreview(parsed);
    log('csvLog', [
      { level: 'ok', text: '识别 ' + parsed.headers.length + ' 列、' + parsed.rows.length + ' 行数据。' },
      { level: 'warn', text: '请确认 source / target / time 三列的映射是否正确。' }
    ]);
    $('csvApply').disabled = !(csvMapping.source && csvMapping.target);
  }

  function renderMapping() {
    var fields = [
      { k: 'source', label: 'source（父节点）', required: true },
      { k: 'target', label: 'target（子节点）', required: true },
      { k: 'time', label: 'timestamp（时间）' },
      { k: 'type', label: 'interaction_type（关系）' },
      { k: 'text', label: 'text（文本，可选）' },
      { k: 'label', label: 'label（标签，可选）' }
    ];
    $('csvMapping').innerHTML = fields.map(function (f) {
      var opts = ['<option value="">— 不映射 —</option>'].concat(csvHeaders.map(function (h) {
        return '<option value="' + h.replace(/"/g, '&quot;') + '"' + (csvMapping[f.k] === h ? ' selected' : '') + '>' + h + '</option>';
      })).join('');
      return '<label class="map-field"><span>' + f.label + (f.required ? ' *' : '') + '</span>' +
        '<select class="lab-select" data-field="' + f.k + '">' + opts + '</select></label>';
    }).join('');
    Array.prototype.forEach.call($('csvMapping').querySelectorAll('select'), function (sel) {
      sel.addEventListener('change', function () {
        csvMapping[sel.dataset.field] = sel.value || null;
        $('csvApply').disabled = !(csvMapping.source && csvMapping.target);
      });
    });
  }

  function renderPreview(parsed) {
    var cols = parsed.headers.slice(0, 6);
    var rows = parsed.rows.slice(0, 4);
    var html = '<table class="preview-table"><thead><tr>' + cols.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr>' + cols.map(function (h) { return '<td title="' + String(r[h]).replace(/"/g, '&quot;') + '">' + (r[h] || '—') + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
    $('csvPreview').innerHTML = html;
  }

  function applyCsv() {
    if (!csvText) return;
    var res = RIL.data.fromCSV(csvText, csvMapping);
    log('csvLog', res.messages);
    if (!res.ok) return;
    applyEvent(res.event, null);
    RIL.state.datasetKey = null;
    closeModal();
    toast('已载入 CSV 事件：' + res.event.propagation.length + ' 条传播边');
  }

  function log(id, messages) {
    var el = $(id);
    if (!el) return;
    el.innerHTML = messages.map(function (m) {
      var cls = m.level === 'err' ? 'err' : m.level === 'ok' ? 'ok' : '';
      return '<div class="' + cls + '">' + m.text + '</div>';
    }).join('');
  }

  /* ---------------- 提示 ---------------- */
  function toast(text) {
    if (!els.toast) return;
    els.toast.textContent = text;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.remove('show'); }, 3200);
  }

  RIL.app = {
    goStage: goStage,
    traceTo: traceTo,
    traceToIntervene: traceToIntervene,
    markAnalyzed: markAnalyzed,
    toast: toast,
    loadDemo: loadDemo
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window.RIL);
