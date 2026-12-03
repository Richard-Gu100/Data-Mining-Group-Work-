# 传播研究｜虚假信息传播分析、溯源与干预

一个以本次实验研究海报为内容依据制作的单页研究展示网站，附带一个可交互的实验模块 **Rumor Intelligence Lab**。采用原生 HTML、CSS、JavaScript，无需构建工具，可直接部署到 GitHub Pages。

## 本地预览

直接打开 `index.html` 即可。

## 在线预览

打开 https://Richard-Gu100.github.io/Data-Mining-Group-Work-/ 网址即可。

## 文件结构

```text
.
├── index.html            页面结构（含 #lab 交互实验室）
├── css/
│   ├── style.css         站点原有样式
│   └── lab.css           交互实验室样式
├── js/
│   ├── main.js           站点原有脚本
│   └── lab/
│       ├── data.js       数据层：内置数据集、CSV/JSON 解析与字段归一化
│       ├── analysis.js   传播树构建、深度/后代、介数中心性、社群划分
│       ├── graph.js      网络视图：力导向布局、五种视图、缩放拖动、模拟叠加
│       ├── charts.js     SVG 折线图
│       ├── simulation.js 干预模拟：多次重复抽样与策略对比
│       ├── detect.js     阶段 01：信息流、特征抽取与判定面板
│       ├── analyze.js    阶段 02：时间轴、指标、节点与社群侧栏
│       ├── intervene.js  阶段 03：策略控制台、结果表与实验报告
│       └── app.js        总控：阶段切换、数据弹窗、跨阶段传递
└── README.md
```

## 交互实验室（#lab）

三个连续阶段共用同一个传播事件：阶段 01 选中的推文与判定结果传入阶段 02，阶段 02 的传播网络与关键节点传入阶段 03。

1. **01 DISCOVER · 谣言发现**：模拟信息流支持关键词、话题、时间窗筛选与排序；选中推文后依次展示文本特征、账号行为、传播特征、模型推断四个步骤，给出 Rumor / Non-rumor、置信度、风险分与风险等级，并列出判断依据。
2. **02 ANALYZE · 传播分析与溯源**：可拖动、缩放、点击的传播网络，节点大小按影响力、颜色按角色、边线区分转发/引用/回复；时间轴可播放、单步、调速，网络随时间演化；右侧给出级联规模、最大深度、平均度、传播速度、关键传播者与社群数量，并提供 Network Overview / Propagation Timeline / Key Influencers / Community Detection / Diffusion Paths 五种视图。
3. **03 INTERVENE · 干预与治理**：选择策略（Baseline / Warning Label / Downranking / Node Intervention / Fact-check），设置干预时刻与强度，运行模拟后网络重新演化、被干预节点与受阻边有明确视觉标记，折线图对比五种策略，并生成可直接引用的实验报告。结果可用 JSON / CSV 导出。

## 数据与算法口径

- **数据来源标注**：模块内所有数据集都带 `DEMO · SYNTHETIC` 标识，事件芯片显示事件编号（如 `DEMO-A · 城西环线停运`）。导入自定义数据后芯片改为 `IMPORT · <标题>`。
- **Demo Inference**：阶段 01 的判定为规则打分的演示推断——文本表述、账号行为、传播特征三部分加权（34% / 12% / 54%），经 logistic 映射为置信度，不涉及任何已训练的模型，界面固定显示 `DEMO INFERENCE`。
- **Simulation**：阶段 03 的曲线来自反事实回放：固定随机种子，每个策略重复抽样 240 次，逐边按概率判定是否继续传播，五种策略只改变干预时刻之后的传播概率。界面固定显示 `SIMULATION`，报告脚注写明抽样次数与随机种子，参数假设可在控制台底部的「模型假设与参数」中展开查看。
- **潜在机器人**：仅作为行为特征异常（注册时间、关注粉丝比、发布节奏等）的提示呈现，不认定为真实机器人账号。
- **社群划分**：使用标签传播算法，只依据连边结构，不使用任何真实性标签。

## 导入自己的数据

点击实验室右上角「数据来源」打开弹窗，支持三种方式：

1. **内置数据**：三套演示数据集，可随时切换。
2. **JSON 事件**：粘贴或选择 `.json` 文件，结构如下：

```json
{
  "event_id": "ev-001",
  "title": "事件标题",
  "note": "备注（可选）",
  "users": [
    { "id": "u1", "username": "acc1", "name": "账号一", "followers_count": 1200, "following_count": 300, "created_at": "2021-05-01", "verified": false }
  ],
  "tweets": [
    { "id": "t1", "user_id": "u1", "text": "推文内容", "hashtags": ["话题"], "retweet_count": 12, "reply_count": 3, "favorite_count": 40, "created_at": "2024-05-01 09:12" }
  ],
  "propagation": [
    { "source": "u1", "target": "u2", "timestamp": 8, "interaction_type": "retweet" }
  ]
}
```

3. **CSV 传播边**：至少包含 `source`、`target` 两列，可选 `timestamp`、`interaction_type`、`text`、`label`。导入后会生成字段映射表，可手动调整列对应关系，确认后载入。时间戳按秒解析并自动归一到分钟。

导入过程会校验字段、补齐缺失用户、去重并丢弃自环，问题逐条写入弹窗内的日志；缺少文本时会生成占位说明，不会中断加载。


## 设计与交互

- 网络图支持鼠标滚轮缩放、双指缩放、拖拽节点与空白处平移，移动端点按节点查看详情。
- 固定导航、滚动进度条、移动端菜单。
- Intersection Observer 滚动显现。
- 全部图形为本地 SVG / CSS 绘制。
- 支持 `prefers-reduced-motion`：减少动效时跳过网络与曲线的过渡动画，直接呈现最终状态。

## 内容介绍

页面正文数据来自项目研究海报，未在海报中明确提供的数字不作推断。交互实验室中的数据为演示用途的合成数据，判定与模拟结果由页面内的算法实时计算，不代表对真实账号或真实事件的结论。

# Propagation Research | Misinformation Propagation Analysis, Source Tracing, and Intervention

A single-page research showcase website based on the research poster for this experiment, accompanied by an interactive experimental module, **Rumor Intelligence Lab**. Built with native HTML, CSS, and JavaScript, requiring no build tools, and can be deployed directly to GitHub Pages.

## Local Preview

Simply open `index.html` directly.

## Online Preview

Simply open `https://Richard-Gu100.github.io/Data-Mining-Group-Work-/` directly.

## File Structure

```text
.
├── index.html            Page structure (including the #lab interactive laboratory)
├── css/
│   ├── style.css         Original site styles
│   └── lab.css           Interactive laboratory styles
├── js/
│   ├── main.js           Original site scripts
│   └── lab/
│       ├── data.js       Data layer: built-in datasets, CSV/JSON parsing, and field normalization
│       ├── analysis.js   Propagation tree construction, depth/descendants, betweenness centrality, and community detection
│       ├── graph.js      Network view: force-directed layout, five views, zoom and drag, simulation overlay
│       ├── charts.js     SVG line charts
│       ├── simulation.js Intervention simulation: repeated sampling and strategy comparison
│       ├── detect.js     Stage 01: information stream, feature extraction, and judgment panel
│       ├── analyze.js    Stage 02: timeline, metrics, node and community sidebar
│       ├── intervene.js  Stage 03: strategy console, results table, and experiment report
│       └── app.js        Controller: stage switching, data modal, and cross-stage transfer
└── README.md
```

## Interactive Laboratory (#lab)

The three consecutive stages share the same propagation event: the tweet and judgment result selected in Stage 01 are passed to Stage 02, and the propagation network and key nodes from Stage 02 are passed to Stage 03.

1. **01 DISCOVER · Rumor Discovery**: The simulated information stream supports filtering and sorting by keyword, topic, and time window. After a tweet is selected, text features, account behavior, propagation features, and model inference are displayed in sequence, yielding Rumor / Non-rumor, confidence, risk score, and risk level, along with the reasons for the judgment.
2. **02 ANALYZE · Propagation Analysis and Source Tracing**: A draggable, zoomable, and clickable propagation network, where node size indicates influence, node color indicates role, and edge lines distinguish retweet/quote/reply; the timeline supports play, single-step, and speed adjustment, and the network evolves over time; the right side provides cascade size, maximum depth, average degree, propagation speed, key spreaders, and the number of communities, and offers five views: Network Overview / Propagation Timeline / Key Influencers / Community Detection / Diffusion Paths.
3. **03 INTERVENE · Intervention and Governance**: Select a strategy (Baseline / Warning Label / Downranking / Node Intervention / Fact-check), set the intervention time and intensity, and after running the simulation the network re-evolves, with intervened nodes and blocked edges clearly visually marked; a line chart compares the five strategies, and an experiment report that can be cited directly is generated. Results can be exported as JSON / CSV.

## Data and Algorithm Conventions

- **Data source labeling**: All datasets in the module are marked `DEMO · SYNTHETIC`, and the event chip displays the event ID (e.g., `DEMO-A · 城西环线停运`). After importing custom data, the chip changes to `IMPORT · <title>`.
- **Demo Inference**: The judgment in Stage 01 is a rule-based demonstration inference—text expression, account behavior, and propagation features are weighted (34% / 12% / 54%), then mapped to confidence via a logistic function. It does not involve any trained model, and the interface always displays `DEMO INFERENCE`.
- **Simulation**: The curves in Stage 03 come from counterfactual replay: with a fixed random seed, each strategy is repeatedly sampled 240 times, and each edge is probabilistically determined to continue propagating. The five strategies only change the propagation probability after the intervention time. The interface always displays `SIMULATION`, and the report footnote states the number of samples and the random seed; parameter assumptions can be expanded under "Model Assumptions and Parameters" at the bottom of the console.
- **Potential bots**: Presented only as hints of anomalous behavioral features (registration time, follower-to-following ratio, posting rhythm, etc.), and not identified as real bot accounts.
- **Community detection**: Uses the label propagation algorithm, based solely on edge structure, without using any truthfulness labels.

## Importing Your Own Data

Click "Data Source" in the upper-right corner of the laboratory to open the modal, which supports three methods:

1. **Built-in data**: Three demonstration datasets, which can be switched at any time.
2. **JSON event**: Paste or select a `.json` file with the following structure:

```json
{
  "event_id": "ev-001",
  "title": "Event title",
  "note": "Note (optional)",
  "users": [
    { "id": "u1", "username": "acc1", "name": "Account One", "followers_count": 1200, "following_count": 300, "created_at": "2021-05-01", "verified": false }
  ],
  "tweets": [
    { "id": "t1", "user_id": "u1", "text": "Tweet content", "hashtags": ["topic"], "retweet_count": 12, "reply_count": 3, "favorite_count": 40, "created_at": "2024-05-01 09:12" }
  ],
  "propagation": [
    { "source": "u1", "target": "u2", "timestamp": 8, "interaction_type": "retweet" }
  ]
}
```

3. **CSV propagation edges**: Must contain at least the `source` and `target` columns, with optional `timestamp`, `interaction_type`, `text`, and `label`. After import, a field mapping table is generated, allowing manual adjustment of column correspondences before confirmation and loading. Timestamps are parsed in seconds and automatically normalized to minutes.

The import process validates fields, fills in missing users, deduplicates, and discards self-loops, with issues written one by one to the log in the modal; when text is missing, a placeholder note is generated without interrupting loading.

## Design and Interaction

- The network graph supports mouse-wheel zoom, pinch zoom, dragging nodes, and panning on blank areas; on mobile, tap nodes to view details.
- Fixed navigation, scroll progress bar, and mobile menu.
- Intersection Observer for scroll-triggered reveal.
- All graphics are drawn locally with SVG / CSS.
- Supports `prefers-reduced-motion`: when motion is reduced, transition animations for the network and curves are skipped, and the final state is presented directly.

## Content Introduction

The data in the main text of the page comes from the project research poster; numbers not explicitly provided in the poster are not inferred. The data in the interactive laboratory are synthetic data for demonstration purposes, and the judgments and simulation results are computed in real time by the algorithms on the page; they do not represent conclusions about real accounts or real events.
