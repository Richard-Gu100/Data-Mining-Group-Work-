/* =========================================================
   数据层
   - 统一数据结构：Tweet / User / Propagation
   - 内置演示集（按 PHEME 讨论线程结构合成，非真实事件）
   - JSON / CSV 导入、字段映射、校验与缺失字段补全
   ========================================================= */
window.RIL = window.RIL || {};

(function (RIL) {
  'use strict';

  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };

  function mulberry32(a) {
    return function () {
      a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function strSeed(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function pick(rnd, arr) { return arr[Math.floor(rnd() * arr.length) % arr.length]; }

  /* ---------------- 账号名池 ---------------- */
  var PEOPLE = [
    ['林间信使', 'lin_messenger'], ['夜班编辑', 'nightdesk'], ['阿岚', 'alan_zz'], ['城南旧事', 'southtown'],
    ['数据之眼', 'data_eye'], ['小满', 'xiaoman_5'], ['陈默', 'chenmo'], ['地铁通勤日记', 'commute_diary'],
    ['一只橘猫', 'orange_cat'], ['风过江面', 'wind_river'], ['老周看城', 'zhou_city'], ['南风', 'nanfeng'],
    ['阿列', 'alie_0'], ['白露', 'bailu_9'], ['三点半', 'halfpast3'], ['山海', 'shanhai'],
    ['林深见鹿', 'deerwood'], ['格子间', 'cubicle_life'], ['刘女士', 'ms_liu'], ['云端漫步', 'cloudwalk'],
    ['赵小北', 'zhao_north'], ['Nina', 'nina_ka'], ['路口观察', 'corner_view'], ['半糖', 'halfsugar'],
    ['老李头', 'old_li'], ['苏打水', 'soda_water'], ['夜航', 'nightflight'], ['秋分', 'qiufen'],
    ['小透明', 'tiny_voice'], ['保罗', 'paul_h'], ['城市漫游者', 'urban_walker'], ['北纬31', 'lat31'],
    ['阿遥', 'ayao_7'], ['番茄炒蛋', 'tomato_egg'], ['等风来', 'wait_wind'], ['周末不加班', 'weekend_off'],
    ['林一', 'lin_yi'], ['夏至', 'xiazhi'], ['江边散步', 'riverside'], ['K先生', 'mr_k'],
    ['补给站', 'supply_point'], ['阿禾', 'ahe_2'], ['路灯下', 'under_lamp'], ['陈小满', 'chen_xm']
  ];

  /* ---------------- 演示主题 ---------------- */
  var THEMES = {
    infra: {
      topics: ['#城西环线', '#地铁停运', '#信号故障'],
      source: '【突发】城西环线全线停运。现场工作人员称，信号系统疑似遭到外部攻击，恢复时间暂未确定。请乘客改乘地面公交。',
      amplify: [
        '刚从城西环线出来，全线停运，站内广播提到信号系统异常，人已经堵到出口了。',
        '朋友在站里上班，说这次不是普通故障，让家里人今晚都别坐这条线。',
        '转需：城西环线全线停运，赶时间的换地面公交，站外已经开始排队。',
        '信号系统被攻击？这也太吓人了，还好今天没坐地铁。',
        '内部消息：今晚都别坐城西环线，短时间恢复不了。',
        '群里都在传这条，有没有人知道到底什么时候能通？',
        '站台广播一直在重复“请乘客有序离站”，没说原因。',
        '城西这边打车已经打不到了，队伍排到马路对面。',
        '同事说他们公司提前下班了，就是因为这条线。'
      ],
      bot: [
        '太可怕了！！！大家快转！！！',
        '出大事了，赶紧告诉身边的人！！！',
        '这条必须转，越多人看到越好！！'
      ],
      debunk: [
        '等官方通报。目前只有“现场工作人员称”这一个信源，市交通委还没有发布任何停运原因说明。',
        '已联系地铁客服，答复是供电设备故障，不是网络攻击。未经证实的说法先别转。',
        '停运是真的，原因还没有结论。把“疑似被攻击”当成事实转出去，只会让抢修现场更乱。'
      ],
      sourceUser: ['城市速报', 'city_express'],
      label: 'rumor'
    },
    health: {
      topics: ['#食品安全', '#冷鲜虾', '#检测报告'],
      source: '【提醒】网传某连锁超市冷鲜虾检出重金属超标，一份检测报告截图在业主群里流传，涉事门店暂未回应。',
      amplify: [
        '家里刚买了两盒，看到这个直接扔了，太吓人了。',
        '这份报告我看了，数值确实超标，但不知道是不是同一批次。',
        '转给家里买菜的人，最近别买冷鲜虾了。',
        '超市那边电话打不通，客服一直占线。',
        '朋友在那个门店上班，说今天冷柜已经清空了。',
        '这种报告为什么总是先在群里传，不在官网公示？',
        '检测报告都出来了，应该不会有假吧。',
        '已转发到家族群，宁可信其有。'
      ],
      bot: [
        '千万别吃了！！！转给家里人！！！',
        '黑心商家，必须曝光，快转！！！',
        '这条要顶上去，让更多人看到！！'
      ],
      debunk: [
        '这份报告没有 CMA 编号，也没有采样日期和批次号，无法对应到任何一次抽检。',
        '市场监管部门今天的抽检公示里没有这一条，建议以官网通报为准。',
        '虾可以不吃，但别把一张来源不明的截图当成检测结论。'
      ],
      sourceUser: ['生活提醒站', 'life_alert'],
      label: 'rumor'
    },
    official: {
      topics: ['#城西环线', '#运营通告', '#公交接驳'],
      source: '【运营通告】城西环线因供电设备老化导致信号中断，抢修预计 90 分钟。已启动沿线公交接驳，乘客可凭票免费换乘。',
      amplify: [
        '转发周知，城西环线预计 90 分钟恢复，站外有接驳车。',
        '刚在站里看到公告，和这条一致，接驳车在 3 号口。',
        '通勤的朋友注意，接驳车免费，但要排队。',
        '供电故障，不是网传的攻击。以通告为准。',
        '已改乘接驳车，比预想快一些。',
        '这类通告建议直接看官方账号，别只看截图。'
      ],
      bot: ['快转！！！', '周知！！！'],
      debunk: [],
      sourceUser: ['市交通委发布', 'transport_cn'],
      label: 'non-rumor'
    }
  };

  var DATASETS = [
    {
      key: 'infra', name: '城西环线停运', code: 'DEMO-A',
      desc: '基础设施类传言 · 78 个账号 · 深度 5 · 含辟谣分支',
      seed: 20261118, nodes: 78, depthCap: 6, theme: 'infra',
      structure: { sourceCap: 6, capPool: [0, 1, 1, 1, 2, 2, 3, 3], botRate: 0.12, debunkCount: 3 }
    },
    {
      key: 'health', name: '冷鲜虾检测截图', code: 'DEMO-B',
      desc: '食品安全类传言 · 64 个账号 · 深度 4 · 报告类信源',
      seed: 77310291, nodes: 64, depthCap: 5, theme: 'health',
      structure: { sourceCap: 5, capPool: [0, 1, 1, 1, 2, 2, 3], botRate: 0.16, debunkCount: 3 }
    },
    {
      key: 'official', name: '城西环线运营通告', code: 'DEMO-C',
      desc: '可核验的官方通告 · 58 个账号 · 深度 4 · 用于对照',
      seed: 40518823, nodes: 58, depthCap: 5, theme: 'official',
      structure: { sourceCap: 5, capPool: [0, 1, 1, 1, 2, 2, 3], botRate: 0.05, debunkCount: 0 }
    }
  ];

  /* ---------------- 合成级联 ---------------- */
  function buildDemo(def) {
    var rnd = mulberry32(def.seed);
    var theme = THEMES[def.theme];
    var users = [], tweets = [], propagation = [];
    var nodes = [];
    var uid = 0;

    function makeUser(isSource, forceBot) {
      var person = PEOPLE[(uid + def.seed) % PEOPLE.length];
      var handle = person[1];
      if (uid > 0) handle = handle + (uid % 97);
      var ageDays = isSource
        ? 1200 + Math.floor(rnd() * 2200)
        : Math.floor(20 + rnd() * rnd() * 3600);
      var followers;
      if (isSource) followers = 120000 + Math.floor(rnd() * 260000);
      else if (forceBot) followers = 18 + Math.floor(rnd() * 160);
      else followers = Math.floor(40 + Math.pow(rnd(), 2.4) * 42000);
      var following = forceBot
        ? 700 + Math.floor(rnd() * 1400)
        : Math.floor(50 + Math.pow(rnd(), 2) * 1800);
      var u = {
        user_id: 'u' + (1000 + uid),
        username: handle,
        name: isSource ? theme.sourceUser[0] : person[0],
        profile: isSource ? '城市运行与公共交通信息' : '个人账号',
        followers_count: followers,
        following_count: following,
        account_created_at: ageFromDays(ageDays),
        verified: isSource || (!forceBot && rnd() > 0.94),
        age_days: ageDays,
        avatar_hue: Math.floor(rnd() * 360),
        bot_flag: !!forceBot,
        is_source: !!isSource
      };
      if (isSource) u.name = theme.sourceUser[0];
      uid++;
      users.push(u);
      return u;
    }

    var sourceUser = makeUser(true, false);
    var sourceNode = {
      id: sourceUser.user_id, user: sourceUser, time: 0, depth: 0,
      parent: null, children: [], community: 0, tie: 'none'
    };
    nodes.push(sourceNode);
    var queue = [sourceNode];
    var debunkLeft = def.structure.debunkCount;
    var debunkIds = {};

    while (nodes.length < def.nodes && queue.length) {
      var parent = queue.shift();
      var isSrc = parent.parent === null;
      var cap;
      if (isSrc) cap = def.structure.sourceCap;
      else {
        var pool = def.structure.capPool;
        cap = pool[Math.floor(rnd() * pool.length)];
      }
      if (parent.depth >= def.depthCap) cap = 0;

      for (var k = 0; k < cap && nodes.length < def.nodes; k++) {
        var bot = rnd() < def.structure.botRate;
        var childUser = makeUser(false, bot);
        var delay = drawDelay(rnd, parent.depth);
        var community = rnd() < 0.82 ? parent.community : Math.floor(rnd() * 5);
        var tieRoll = rnd();
        var tie = tieRoll < 0.74 ? 'retweet' : (tieRoll < 0.92 ? 'quote' : 'reply');
        var child = {
          id: childUser.user_id, user: childUser, time: parent.time + delay,
          depth: parent.depth + 1, parent: parent.id, children: [],
          community: community, tie: tie
        };
        nodes.push(child);
        parent.children.push(child.id);
        propagation.push({
          source_id: parent.id, target_id: child.id,
          timestamp: child.time, interaction_type: tie
        });
        if (child.depth <= def.depthCap) queue.push(child);
      }
    }

    // 队列提前结束时，把剩余名额补到仍可扩展的节点上，保证规模与描述一致
    var guard2 = 0;
    while (nodes.length < def.nodes && guard2++ < 400) {
      var pool2 = nodes.filter(function (n) { return n.depth < def.depthCap - 1; });
      if (!pool2.length) break;
      var par = pool2[Math.floor(rnd() * pool2.length)];
      var cu = makeUser(false, rnd() < def.structure.botRate);
      var ct = par.time + drawDelay(rnd, par.depth) + 6;
      var tr = rnd();
      var tie2 = tr < 0.74 ? 'retweet' : (tr < 0.92 ? 'quote' : 'reply');
      var ch = {
        id: cu.user_id, user: cu, time: ct, depth: par.depth + 1,
        parent: par.id, children: [], community: rnd() < 0.8 ? par.community : Math.floor(rnd() * 5), tie: tie2
      };
      nodes.push(ch);
      par.children.push(ch.id);
      propagation.push({ source_id: par.id, target_id: ch.id, timestamp: ch.time, interaction_type: tie2 });
    }

    // 指定辟谣分支：选最深的几个非源节点
    var byDepth = nodes.slice(1).sort(function (a, b) { return b.depth - a.depth; });
    for (var d = 0; d < debunkLeft && d < byDepth.length; d++) {
      debunkIds[byDepth[d].id] = true;
      byDepth[d].community = 4;
    }

    var tmaxRaw = 0;
    nodes.forEach(function (n) { tmaxRaw = Math.max(tmaxRaw, n.time); });

    nodes.forEach(function (n, i) {
      var u = n.user;
      var descendants = countDesc(nodes, n.id);
      var isDebunk = !!debunkIds[n.id];
      var text;
      if (n.depth === 0) text = theme.source;
      else if (isDebunk) text = theme.debunk[(i) % theme.debunk.length];
      else if (u.bot_flag) text = theme.bot[i % theme.bot.length];
      else if (n.depth <= 2) text = theme.amplify[i % theme.amplify.length];
      else text = theme.amplify[(i + 3) % theme.amplify.length];

      var label = 'unverified';
      if (isDebunk) label = 'non-rumor';
      else if (theme.label === 'non-rumor') label = 'non-rumor';
      else if (n.depth === 0) label = 'rumor';

      var baseRt = Math.max(1, Math.round(descendants * (1.6 + rnd() * 2.2)));
      var tweet = {
        tweet_id: 't' + (5000 + i),
        user_id: u.user_id,
        text: text,
        timestamp: Math.round(n.time * 10) / 10,
        reply_count: Math.floor(rnd() * 14) + (descendants > 4 ? Math.floor(rnd() * 26) : 0),
        retweet_count: n.depth === 0 ? Math.round(tmaxRaw * 2.1) : baseRt,
        favorite_count: Math.round(baseRt * (1.8 + rnd() * 2.6)) + 3,
        label: label,
        hashtags: theme.topics.slice(0, 1 + Math.floor(rnd() * 2))
      };
      n.tweet = tweet;
      tweets.push(tweet);
    });

    var tmax = Math.max(90, Math.ceil((tmaxRaw + 6) / 10) * 10);

    return {
      meta: {
        id: def.code.toLowerCase().replace(/[^a-z0-9]/g, '') + '-' + def.seed,
        code: def.code,
        title: def.name,
        dataset: def.name + ' · ' + def.code,
        source: 'demo',
        sourceLabel: 'DEMO · SYNTHETIC',
        label: theme.label,
        note: def.desc,
        seed: def.seed,
        theme: def.theme,
        tmax: tmax,
        topics: theme.topics,
        sourceId: sourceNode.id,
        createdAt: '2026-11-18'
      },
      users: users,
      tweets: tweets,
      propagation: propagation
    };
  }

  function drawDelay(rnd, depth) {
    var base = [9, 13, 17, 22, 27][Math.min(depth, 4)] || 24;
    var v = -Math.log(1 - rnd()) * base;
    if (rnd() < 0.12) v += 12 + rnd() * 28;
    return Math.max(0.8, Math.round(v * 10) / 10);
  }

  function countDesc(nodes, id) {
    var map = {}, n;
    for (var i = 0; i < nodes.length; i++) map[nodes[i].id] = nodes[i];
    n = map[id];
    if (!n) return 0;
    var total = 0, stack = n.children.slice();
    while (stack.length) {
      var c = map[stack.pop()];
      if (!c) continue;
      total++;
      for (var j = 0; j < c.children.length; j++) stack.push(c.children[j]);
    }
    return total;
  }

  function ageFromDays(days) {
    var base = new Date('2026-11-18T00:00:00Z').getTime();
    var d = new Date(base - days * 86400000);
    return d.toISOString().slice(0, 10);
  }

  /* ---------------- 归一化与校验 ---------------- */
  function normalize(raw, sourceMeta) {
    var msgs = [];
    var usersIn = Array.isArray(raw.users) ? raw.users : [];
    var tweetsIn = Array.isArray(raw.tweets) ? raw.tweets : [];
    var edgesIn = Array.isArray(raw.propagation) ? raw.propagation : [];

    if (!edgesIn.length) {
      return { ok: false, messages: [{ level: 'err', text: 'propagation[] 为空：至少需要一条传播边。' }] };
    }

    var userMap = {};
    var users = usersIn.map(function (u, i) {
      var id = String(u.user_id || u.id || ('u' + (i + 1)));
      var fol = Number(u.followers_count != null ? u.followers_count : u.followers) || 0;
      var item = {
        user_id: id,
        username: String(u.username || u.screen_name || id),
        name: String(u.name || u.username || id),
        profile: String(u.profile || u.description || ''),
        followers_count: fol,
        following_count: Number(u.following_count || u.friends_count || 0),
        account_created_at: String(u.account_created_at || u.created_at || ''),
        verified: !!u.verified,
        age_days: Number(u.age_days) || estimateAge(u.account_created_at || u.created_at),
        avatar_hue: hashHue(id),
        bot_flag: !!u.bot_flag,
        is_source: false
      };
      userMap[id] = item;
      return item;
    });

    var seenEdge = {};
    var edges = [];
    var missingUser = 0, fixedTime = 0, dropped = 0;
    var tMin = Infinity, tMax = -Infinity;
    edgesIn.forEach(function (e, i) {
      var s = String(e.source_id || e.source || e.parent_id || '');
      var t = String(e.target_id || e.target || e.child_id || '');
      if (!s || !t || s === t) { dropped++; return; }
      var key = s + '>' + t;
      if (seenEdge[key]) { dropped++; return; }
      seenEdge[key] = 1;
      var rawT = e.timestamp != null ? e.timestamp : (e.time != null ? e.time : e.created_at);
      var ts = toMinutes(rawT);
      if (ts === null) { ts = 0; fixedTime++; }
      tMin = Math.min(tMin, ts);
      tMax = Math.max(tMax, ts);
      [s, t].forEach(function (id) {
        if (!userMap[id]) {
          missingUser++;
          userMap[id] = {
            user_id: id, username: id, name: id, profile: '（导入数据未提供账号信息）',
            followers_count: 0, following_count: 0, account_created_at: '', verified: false,
            age_days: 0, avatar_hue: hashHue(id), bot_flag: false, is_source: false
          };
          users.push(userMap[id]);
        }
      });
      edges.push({
        source_id: s, target_id: t, timestamp: ts,
        interaction_type: String(e.interaction_type || e.type || 'retweet')
      });
    });

    if (!edges.length) {
      return { ok: false, messages: [{ level: 'err', text: '没有有效的传播边：请检查 source_id / target_id 列。' }] };
    }

    if (tMin !== 0 && isFinite(tMin)) {
      edges.forEach(function (e) { e.timestamp = Math.round((e.timestamp - tMin) * 10) / 10; });
      tMax -= tMin;
    }

    var childSet = {};
    edges.forEach(function (e) { childSet[e.target_id] = 1; });
    var rootId = edges[0].source_id;
    for (var i = 0; i < edges.length; i++) {
      if (!childSet[edges[i].source_id]) { rootId = edges[i].source_id; break; }
    }
    if (userMap[rootId]) userMap[rootId].is_source = true;

    var tweets = tweetsIn.map(function (tw, i) {
      return {
        tweet_id: String(tw.tweet_id || tw.id || ('t' + i)),
        user_id: String(tw.user_id || ''),
        text: String(tw.text || tw.content || ''),
        timestamp: toMinutes(tw.timestamp != null ? tw.timestamp : tw.time) || 0,
        reply_count: Number(tw.reply_count || 0),
        retweet_count: Number(tw.retweet_count || tw.retweets || 0),
        favorite_count: Number(tw.favorite_count || tw.likes || 0),
        label: String(tw.label || 'unverified'),
        hashtags: Array.isArray(tw.hashtags) ? tw.hashtags : []
      };
    });

    var textByUser = {};
    tweets.forEach(function (tw) { if (!textByUser[tw.user_id]) textByUser[tw.user_id] = tw; });
    users.forEach(function (u, i) {
      if (!textByUser[u.user_id]) {
        var tw = {
          tweet_id: 'auto-' + i, user_id: u.user_id,
          text: '（该条边未提供文本，仅参与传播结构分析）',
          timestamp: 0, reply_count: 0, retweet_count: 0, favorite_count: 0,
          label: 'unverified', hashtags: []
        };
        tweets.push(tw); textByUser[u.user_id] = tw;
      }
    });

    var tmax = Math.max(60, Math.ceil((tMax + 5) / 10) * 10);
    msgs.push({ level: 'ok', text: '传播边 ' + edges.length + ' 条，账号 ' + users.length + ' 个，时间跨度 ' + Math.round(tMax) + ' 分钟。' });
    if (dropped) msgs.push({ level: 'warn', text: '忽略 ' + dropped + ' 条重复或自环边。' });
    if (fixedTime) msgs.push({ level: 'warn', text: fixedTime + ' 条边缺少时间戳，已置为 0。' });
    if (missingUser) msgs.push({ level: 'warn', text: missingUser + ' 个节点未在 users[] 中出现，已按默认值补全。' });
    if (!tweetsIn.length) msgs.push({ level: 'warn', text: '未提供 tweets[]，文本特征将不可用。' });

    return {
      ok: true,
      event: {
        meta: {
          id: String(raw.event_id || raw.id || 'imported-' + Date.now()),
          code: 'IMPORT',
          title: String(raw.title || raw.event_id || '导入事件'),
          dataset: String(raw.title || '导入数据集'),
          source: (sourceMeta && sourceMeta.source) || 'import',
          sourceLabel: (sourceMeta && sourceMeta.label) || 'IMPORTED DATA',
          label: String(raw.label || 'unverified'),
          note: (sourceMeta && sourceMeta.note) || '由本地文件导入，字段经映射与校验。',
          seed: 0,
          theme: 'custom',
          tmax: tmax,
          topics: collectTopics(tweets),
          sourceId: rootId,
          createdAt: new Date().toISOString().slice(0, 10)
        },
        users: users, tweets: tweets, propagation: edges
      },
      messages: msgs
    };
  }

  function estimateAge(dateStr) {
    if (!dateStr) return 0;
    var t = Date.parse(dateStr);
    if (isNaN(t)) return 0;
    return Math.max(0, Math.round((Date.now() - t) / 86400000));
  }
  function hashHue(id) {
    var s = strSeed(String(id));
    return s % 360;
  }
  function collectTopics(tweets) {
    var set = {}, out = [];
    tweets.forEach(function (t) {
      (t.hashtags || []).forEach(function (h) {
        if (!set[h]) { set[h] = 1; out.push(h); }
      });
    });
    return out.slice(0, 8);
  }
  function toMinutes(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v).trim();
    if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    var t = Date.parse(s);
    if (isNaN(t)) return null;
    return t / 60000;
  }

  /* ---------------- CSV ---------------- */
  function parseCSV(text) {
    var rows = [], row = [], field = '', inQ = false;
    text = String(text).replace(/^\uFEFF/, '');
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQ) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQ = false;
        } else field += c;
      } else if (c === '"') inQ = true;
      else if (c === ',' || c === ';') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c === '\r') { /* skip */ }
      else field += c;
    }
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    if (!rows.length) return { headers: [], rows: [] };
    var headers = rows[0].map(function (h) { return String(h).trim(); });
    var out = [];
    for (var r = 1; r < rows.length; r++) {
      if (!rows[r].length || (rows[r].length === 1 && !rows[r][0].trim())) continue;
      var obj = {};
      headers.forEach(function (h, idx) { obj[h] = rows[r][idx] != null ? String(rows[r][idx]).trim() : ''; });
      out.push(obj);
    }
    return { headers: headers, rows: out };
  }

  var FIELD_CANDIDATES = {
    source: ['source', 'source_id', 'parent', 'parent_id', 'from', 'user', 'src'],
    target: ['target', 'target_id', 'child', 'child_id', 'to', 'dst'],
    time: ['timestamp', 'time', 'created_at', 'date', 'delay', 'minutes'],
    type: ['interaction_type', 'type', 'edge_type', 'relation', 'action'],
    text: ['text', 'content', 'tweet', 'message'],
    label: ['label', 'class', 'stance', 'veracity']
  };

  function guessMapping(headers) {
    var map = {};
    var lower = headers.map(function (h) { return h.toLowerCase().trim(); });
    Object.keys(FIELD_CANDIDATES).forEach(function (key) {
      var cands = FIELD_CANDIDATES[key];
      for (var i = 0; i < cands.length; i++) {
        var idx = lower.indexOf(cands[i]);
        if (idx >= 0) { map[key] = headers[idx]; break; }
      }
      if (!map[key]) {
        for (var j = 0; j < lower.length; j++) {
          if (lower[j].indexOf(key) >= 0) { map[key] = headers[j]; break; }
        }
      }
    });
    return map;
  }

  function fromCSV(csvText, mapping) {
    var parsed = parseCSV(csvText);
    if (!parsed.rows.length) return { ok: false, messages: [{ level: 'err', text: 'CSV 没有数据行。' }] };
    if (!mapping.source || !mapping.target) {
      return { ok: false, messages: [{ level: 'err', text: '请先指定 source 与 target 列。' }] };
    }
    var edges = [], tMin = Infinity;
    var usersMap = {};
    parsed.rows.forEach(function (r) {
      var s = String(r[mapping.source] || '').trim();
      var t = String(r[mapping.target] || '').trim();
      if (!s || !t) return;
      var ts = mapping.time ? toMinutes(r[mapping.time]) : 0;
      if (ts == null) ts = 0;
      tMin = Math.min(tMin, ts);
      if (!usersMap[s]) usersMap[s] = { user_id: s, username: s, name: s };
      if (!usersMap[t]) usersMap[t] = { user_id: t, username: t, name: t };
      var text = mapping.text ? String(r[mapping.text] || '') : '';
      if (text && !usersMap[t]._text) usersMap[t]._text = text;
      if (text && !usersMap[s]._text) usersMap[s]._text = text;
      edges.push({
        source_id: s, target_id: t,
        timestamp: ts,
        interaction_type: mapping.type ? String(r[mapping.type] || 'retweet') : 'retweet',
        _label: mapping.label ? String(r[mapping.label] || '') : ''
      });
    });
    if (!edges.length) return { ok: false, messages: [{ level: 'err', text: '没有解析出有效边，请检查列映射。' }] };
    if (isFinite(tMin) && tMin !== 0) edges.forEach(function (e) { e.timestamp -= tMin; });

    var raw = {
      event_id: 'csv-' + Date.now(),
      title: 'CSV 导入事件',
      users: Object.keys(usersMap).map(function (k) { return usersMap[k]; }),
      tweets: Object.keys(usersMap).map(function (k) {
        var u = usersMap[k];
        return {
          tweet_id: 'tw-' + k, user_id: k,
          text: u._text || '', timestamp: 0,
          label: (edges.find(function (e) { return e.target_id === k; }) || {})._label || 'unverified'
        };
      }),
      propagation: edges
    };
    var res = normalize(raw, {
      source: 'csv', label: 'CSV IMPORT',
      note: 'CSV 边表导入 · ' + parsed.rows.length + ' 行 · 字段按映射解析'
    });
    if (res.ok) res.summary = parsed.rows.length + ' 行';
    return res;
  }

  /* ---------------- 对外接口 ---------------- */
  RIL.data = {
    datasets: DATASETS.map(function (d) { return { key: d.key, name: d.name, code: d.code, desc: d.desc }; }),
    demo: function (key) {
      var def = DATASETS.filter(function (d) { return d.key === key; })[0] || DATASETS[0];
      return buildDemo(def);
    },
    normalize: normalize,
    fromCSV: fromCSV,
    parseCSV: parseCSV,
    guessMapping: guessMapping,
    toMinutes: toMinutes,
    util: { clamp: clamp, mulberry32: mulberry32, strSeed: strSeed, hashHue: hashHue }
  };
})(window.RIL);
