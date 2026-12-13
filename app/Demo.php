<?php
/**
 * 安装初始化数据：基础分类/板块 + 可选演示内容
 */
class Demo
{
    public const CATEGORIES = [
        ['UI / 设计素材', 'ui-kits', 'palette', '界面套件、图标、字体与插画资源', '#a78bfa'],
        ['开发工具', 'dev-tools', 'code', '效率插件、脚手架、调试与部署工具', '#38bdf8'],
        ['电子书库', 'ebooks', 'book', '编程、产品、设计与思维类电子书', '#34d399'],
        ['影视音效', 'media', 'film', '转场预设、音效包、配乐与视频模板', '#f472b6'],
        ['3D 模型', 'models-3d', 'cube', '模型、材质、HDRI 与环境场景', '#fbbf24'],
        ['AI 资源', 'ai-assets', 'sparkle', '模型权重、提示词库与工作流', '#22d3ee'],
        ['办公模板', 'office', 'sheet', 'PPT、表格、合同与效率模板', '#fb923c'],
        ['游戏资源', 'games', 'pad', '美术素材、引擎工程与独立游戏 Demo', '#f87171'],
    ];

    public const BOARDS = [
        ['综合讨论', 'general', 'chat', '技术、行业与生活，畅所欲言', '#a78bfa'],
        ['前端开发', 'frontend', 'code', 'React / Vue / 动效 / 工程化', '#38bdf8'],
        ['后端架构', 'backend', 'server', 'Node、Go、数据库与分布式', '#34d399'],
        ['设计美学', 'design', 'palette', '视觉、交互与设计灵感', '#f472b6'],
        ['资源求助', 'request', 'help', '找不到资源？在这里发帖求助', '#fbbf24'],
        ['站务公告', 'notice', 'megaphone', '站点规则、版本更新与活动', '#fb923c'],
    ];

    private const USERS = [
        ['admin', 'Nebula Hub 创始人 · 全栈工程师', '把复杂的事情做简单，把简单的事情做极致。', 9999],
        ['moderator', '社区版主 · 负责内容审核', '友善讨论，理性表达。', 3200],
        ['alice', '独立设计师 / 动效爱好者', '像素之间，皆是宇宙。', 860],
        ['bob', '前端工程师，正在折腾 WebGL', '能用 CSS 解决的，绝不上 JS。', 540],
        ['carol', '后端 / 数据库 / 性能优化', '先跑通，再跑快。', 1220],
        ['dave', 'AI 应用开发者，提示词收集癖', 'Prompt is the new code.', 390],
        ['erin', '产品设计师 · 电子书重度读者', '读万卷书，行万里路。', 275],
        ['astra', '视觉设计师 · 喜欢渐变与噪点', '少即是多。', 1980],
        ['nova', '独立开发者 · 做小工具为生', 'Build small, ship fast.', 1720],
        ['orion', '游戏客户端工程师', '帧率就是正义。', 1460],
        ['luna', '插画师 / 3D 爱好者', '把光画进画面里。', 1210],
        ['kepler', '数据工程师 · 喜欢可视化', '让数据自己说话。', 980],
        ['vega', '产品经理 · 关注增长', '先验证，再投入。', 860],
        ['atlas', '运维 / SRE', '稳定比什么都重要。', 790],
        ['echo', '音频工程师 · 也做播客', '好声音值得被听见。', 720],
        ['iris', 'UI 设计师 · 组件库收集癖', '细节决定质感。', 660],
        ['juno', '在校生 · 正在找实习', '每天进步一点点。', 540],
        ['mars', '全栈工程师 · 偏好 TypeScript', '类型是最好的注释。', 510],
        ['nero', '安全研究员', '先想清楚攻击面。', 480],
        ['opal', '品牌设计师', '一个好 Logo 能省一半广告费。', 455],
        ['quasar', '算法工程师', '从数据到决策。', 430],
        ['rhea', '技术写作者', '写清楚，才算想清楚。', 402],
        ['sol', '摄影师 / 后期', '光线是唯一的语言。', 380],
        ['titan', '架构师 · 分布式系统', '复杂是不得已的选择。', 355],
        ['umbra', '暗色主题爱好者', '深色不是黑。', 320],
        ['vera', '前端 · 动效方向', '动效服务于理解。', 288],
        ['wren', '自由职业者', '一个人也要有系统。', 254],
        ['xeno', 'AI 产品探索者', '先做出来，再想清楚。', 208],
        ['yuki', '插画 / 表情包作者', '可爱是一种生产力。', 162],
        ['zion', '刚毕业的前端', '多问，多写，多改。', 120],
    ];

    /** 演示资源：[标题, 简介, 正文, 分类slug, 作者, 演示文件名|null, 版本, 许可, 积分, 标签, 精选, 下载, 浏览, 点赞, 小时前] */
    private const RESOURCES = [
        ['Nebula UI Kit — 双主题组件库 v2.4', '128 个高保真组件 + 深浅色令牌，Figma 直接可用。',
            "## 为什么做这套组件库\n\n过去三年我把项目里重复画了无数遍的组件沉淀成一套系统：**一致的栅格、一致的圆角、一致的动效曲线**。\n\n### 特性\n- 自动布局，改一处全站同步\n- Design Token 双向同步（Figma ↔ 代码）\n- 无障碍对比度全部达到 AA 标准\n\n### 适用场景\n中后台、SaaS 产品、营销落地页。",
            'ui-kits', 'alice', 'nebula-ui-kit.md', 'v2.4.0', 'CC BY-NC 4.0', 0, 'Figma,组件库,UI,设计系统', 1, 1840, 3420, 96, 6],
        ['Dev Toolkit — 全栈效率脚本集 v3.1', '脚手架、体检、一键部署，Node 与 Go 双栈支持。',
            "## 包含什么\n\n`nb init` 生成带测试、Lint、CI 的项目骨架；`nb doctor` 检查 Node/端口/证书；`nb deploy` 推到边缘节点。\n\n```bash\nnpm i -g @nebula/dev-toolkit\nnb init my-app --template=fullstack\n```\n\n所有脚本零配置可跑，也可通过 `nb.config.json` 深度定制。",
            'dev-tools', 'carol', 'dev-toolkit-readme.md', 'v3.1.2', 'MIT', 10, 'Node.js,CLI,DevOps,效率', 0, 2210, 4120, 128, 20],
        ['《代码整洁之道》精读笔记 + 思维导图', '把 17 章内容压缩成 12 页可执行清单。',
            "## 如何读这本书\n\n第一遍通读建立框架，第二遍只挑「命名 / 函数 / 注释 / 错误处理」四章反复重读。\n\n### 我的三条实践\n1. 提交前跑一次「函数不超 20 行」自查\n2. Code Review 只看命名和边界\n3. 重构不夹带功能改动",
            'ebooks', 'erin', 'clean-code-notes.md', 'v1.0', '免费分享', 0, '读书笔记,代码质量,重构', 0, 1620, 2480, 88, 30],
        ['Nebula Motion Presets — 转场与文字动效包', '42 个转场 + 18 个文字动画，PR/AE 通用。',
            "## 预设清单\n\n- 无缝转场 ×42（推、拉、遮罩、光效）\n- 文字动画 ×18（逐字、打字机、弹跳）\n- 光效叠加 ×9（漏光、粒子、胶片颗粒）\n\n导入后可直接拖到时间线，支持 4K 60fps。",
            'media', 'alice', 'preset-pack-notes.txt', 'v1.8', '商用授权（禁止转售）', 15, 'Premiere,AfterEffects,转场,动效', 1, 986, 2260, 64, 44],
        ['AI 提示词库 1200 条（持续更新）', '写作 / 代码 / 设计 / 分析，含变量占位与示例。',
            "## 结构说明\n\n每条提示词格式统一：\n\n```\n【场景】...\n【提示词】...\n【变量】{{topic}}, {{tone}}\n【示例输出】...\n```\n\n### 使用建议\n先给模型角色与约束，再贴任务，最后给输出格式。",
            'ai-assets', 'dave', 'ai-prompt-library.txt', 'v2026.03', 'CC BY 4.0', 20, 'Prompt,LLM,ChatGPT,工作流', 1, 3340, 6120, 176, 58],
        ['3D 场景资产包 — 赛博街区 Vol.1', '12 个模块化建筑 + 夜间 HDRI 环境。',
            "## 资产规格\n\n- 模块化建筑 12 组（Blender / FBX / GLB）\n- PBR 材质 8 套（4K）\n- 夜间 HDRI 3 张（8K）\n- 总面数控制在 80 万以内，适合实时渲染",
            'models-3d', 'bob', null, 'v1.0', 'CC BY 4.0', 30, 'Blender,3D,赛博朋克,HDRI', 0, 762, 1890, 41, 70],
        ['年度总结 PPT 模板（24 页可编辑）', '深色渐变风，含图表占位与自动目录。',
            "## 页面结构\n\n1. 封面 / 目录\n2. 全年数据总览（4 页图表）\n3. 关键项目复盘（8 页）\n4. 团队与感谢（2 页）\n5. 明年规划（4 页）\n\n所有图形均为矢量，颜色取自主题令牌，改一处全篇统一。",
            'office', 'erin', 'office-templates.txt', 'v2.0', '商用授权', 5, 'PPT,年终总结,汇报,模板', 0, 1452, 2670, 73, 82],
        ['像素风游戏美术素材包', '32 个角色 + 6 套 TileSet + 120 枚图标。',
            "## 内容\n\n- 角色：32 个，含 4 向行走（每向 4 帧）\n- 场景：6 套 16×16 / 32×32 TileSet\n- UI：120 枚图标（SVG + PNG）\n\n授权允许商业项目使用，禁止转售素材本身。",
            'games', 'dave', 'game-art-sample.txt', 'v1.2', '商用授权', 10, '像素风,游戏美术,TileSet', 0, 623, 1320, 33, 96],
        ['Nebula Admin — 中后台管理模板', 'React 19 + Tailwind 的 40 页管理后台，含权限示例。',
            "基于 React 19 / Vite / Tailwind 4 的管理后台模板，包含 40 个页面、深浅色主题、权限路由与图表封装。\n\n运行：`npm i && npm run dev`。",
            'dev-tools', 'bob', null, 'v1.4', 'MIT', 25, 'React,后台模板,Tailwind', 0, 1320, 3050, 91, 110],
        ['字体组合灵感手册（36 组）', '中英混排的 36 组字体搭配方案与授权说明。',
            "## 手册内容\n\n36 组中英混排方案，每组给出：标题字 / 正文字 / 字号阶梯 / 使用场景 / 授权方式。\n\n全部使用开源或可商用字体，可直接落地。",
            'ui-kits', 'alice', null, 'v1.0', 'CC BY 4.0', 0, '字体,排版,中英混排', 0, 886, 1720, 57, 130],
        ['Go 微服务脚手架（含网关与可观测）', '开箱即用的 Go 服务骨架：gRPC + 网关 + Tracing。',
            "包含服务注册、配置中心、链路追踪、指标暴露、健康检查与优雅退出。\n\n```bash\ngo run ./cmd/gateway\n```",
            'dev-tools', 'carol', null, 'v0.9', 'Apache-2.0', 40, 'Go,gRPC,微服务,可观测', 1, 412, 1090, 29, 150],
        ['2026 设计趋势报告（中英双语）', '12 个视觉趋势 + 40 个真实案例拆解。',
            "从排版、色彩、动效、材质四个维度拆解 2026 年设计趋势，包含 40 个真实产品案例与可复用的设计策略。",
            'ebooks', 'erin', null, 'v1.0', 'CC BY-NC 4.0', 10, '设计趋势,报告,案例', 0, 701, 1540, 38, 170],
        ['渐变配色生成器 — 120 组精选色板', '含 CSS 变量导出与 Figma 色板同步。',
            "## 内容\n\n120 组经过对比度校验的渐变配色，每组提供：CSS 变量、Tailwind 配置、Figma 色板。\n\n### 适用\n落地页 Hero、数据可视化背景、海报。",
            'ui-kits', 'astra', null, 'v1.3', 'CC BY 4.0', 5, '配色,渐变,CSS,Figma', 0, 1120, 2100, 72, 18],
        ['轻量级 Node 定时任务框架', '零依赖、支持 cron 表达式与失败重试。',
            "一个 300 行的定时任务调度器，支持 cron 表达式、并发限制、失败重试与执行日志。\n\n```js\nschedule(\"0 3 * * *\", backup);\n```",
            'dev-tools', 'nova', null, 'v1.1.0', 'MIT', 15, 'Node.js,cron,调度,后端', 0, 640, 1180, 34, 34],
        ['像素字体 Nebula Mono（可商用）', '等宽像素字体，中英双语，含 4 个字重。',
            "专为代码编辑器与复古界面设计的等宽像素字体，覆盖常用中文字符 6800+，含 Light/Regular/Medium/Bold 四个字重。",
            'ui-kits', 'opal', null, 'v2.0', 'SIL OFL 1.1', 0, '字体,像素,等宽,可商用', 1, 2410, 3980, 118, 48],
        ['产品需求文档（PRD）模板合集', '6 套不同规模的 PRD 模板，含评审清单。',
            "从小功能到大版本，6 套结构不同的 PRD 模板，附带评审检查清单与常见驳回理由。",
            'office', 'vega', null, 'v3.0', '商用授权', 5, 'PRD,产品,模板,文档', 0, 1980, 3240, 96, 62],
        ['暗色主题设计规范（含对比度检测表）', '一套可直接落地的深色 UI 规范。',
            "## 目录\n\n1. 背景层级与表面色\n2. 文本对比度阶梯\n3. 强调色使用边界\n4. 阴影与描边\n5. 状态色（成功/警告/错误）\n\n附 Excel 对比度检测表。",
            'ui-kits', 'umbra', null, 'v1.2', 'CC BY-NC 4.0', 10, '暗色主题,设计规范,可访问性', 1, 1560, 2870, 84, 76],
        ['播客后期处理链预设（Audition / Reaper）', '降噪、EQ、压缩、响度标准化一条龙。',
            "两套后期处理链预设，把人声从\"能用\"做到\"好听\"，含参数说明与调试建议。",
            'media', 'echo', null, 'v1.0', '商用授权', 20, '播客,音频,后期,Audition', 0, 380, 920, 26, 104],
        ['Docker Compose 生产级模板（10 套）', '含 Nginx、Postgres、Redis、监控与备份。',
            "10 套可直接用于生产环境的 compose 模板：Web 应用、API、数据库主从、对象存储、监控栈、定时备份等。",
            'dev-tools', 'atlas', null, 'v2.2', 'MIT', 30, 'Docker,运维,部署,Nginx', 0, 890, 1760, 52, 128],
        ['Blender 材质节点预设 40 组', '金属、布料、石材、玻璃，一键调用。',
            "40 组 PBR 材质节点预设，含参数面板与说明，支持 Cycles / Eevee。",
            'models-3d', 'luna', null, 'v1.4', 'CC BY 4.0', 25, 'Blender,材质,PBR,3D', 0, 540, 1240, 31, 146],
        ['站点搭建实录：代码结构与部署笔记', '完整记录本站的技术选型、数据模型与部署过程。',
            "## 技术选型\n\n- 后端：PHP 8 + PDO（MySQL）\n- 前端：原生 ES Module，零构建\n- 部署：任意支持 PHP 的虚拟主机\n\n### 关键经验\n1. 所有查询走预处理，杜绝注入\n2. 列表接口只返回必要字段\n3. 计数与业务数据同事务更新",
            'dev-tools', 'admin', null, 'v1.0', 'MIT', 0, 'PHP,MySQL,全栈,实战', 0, 320, 1480, 44, 4],
    ];

    private const TOPICS = [
        ['notice', 'admin', 1, 1, 4820, 210, '【必读】Nebula Hub 社区规则与积分说明',
            "## 欢迎来到 Nebula Hub\n\n这是一个「资源 + 讨论」双核心的社区，我们希望它既好用，也友好。\n\n### 一、基本规则\n1. 发帖前先搜索，避免重复内容\n2. 禁止发布破解、盗版与侵权资源\n3. 资源帖必须填写真实说明，禁止标题党\n4. 友善讨论，对事不对人\n\n### 二、积分体系\n| 行为 | 积分 |\n| --- | --- |\n| 注册 | +100 |\n| 每日签到 | +10 |\n| 发布主题 | +5 |\n| 回复 | +2 |\n| 资源审核通过 | +50 |\n| 被点赞 | +2 |\n\n下载他人资源会消耗对应积分，收益归创作者。", 168],
        ['frontend', 'bob', 0, 0, 1860, 42, 'React 19 的 useOptimistic 在真实项目里到底该怎么用？',
            "最近把评论区的点赞改成了 `useOptimistic`，本地体验确实顺滑，但遇到两个问题：\n\n1. 请求失败回滚时，列表会闪一下\n2. 和 SWR 的缓存合并有冲突\n\n有没有在生产环境用过的朋友，分享下你们的处理方式？", 40],
        ['backend', 'carol', 0, 1, 3240, 96, 'SQLite 真的能撑住中型项目吗？我们跑了 6 个月的数据',
            "先说结论：**能，但要守纪律**。\n\n我们是一个日活 1.2 万的工具站，数据量 4.7GB，全量跑在 SQLite + WAL 上。\n\n### 关键配置\n```sql\nPRAGMA journal_mode=WAL;\nPRAGMA synchronous=NORMAL;\n```\n\n### 踩过的坑\n- 长事务把 WAL 撑爆 → 所有事务控制在 50ms 内\n- 忘记加索引，列表页 P99 从 30ms 涨到 900ms", 96],
        ['design', 'alice', 0, 1, 2140, 88, '深色 UI 的对比度，到底怎么调才不刺眼？',
            "分享我的四个经验：\n\n1. **不要用纯黑背景**，#0b0d12 比 #000 舒服得多\n2. 正文亮度控制在 78%–88%，纯白会晕\n3. 分割线用 8% 白色叠加，不要用灰\n4. 强调色只用在「可交互」元素上", 26],
        ['request', 'dave', 0, 0, 960, 12, '求推荐：能离线跑的代码补全模型，7B 以内',
            "机器是 4060 8G，想找个本地跑的补全模型，平时写 Python 和 TS。\n\n试过几个都觉得补全质量一般，有没有实际用过的方案？最好能配合 VS Code 插件。", 9],
        ['general', 'erin', 0, 1, 1720, 64, '聊聊「工具理性」：我们是不是造了太多没人用的工具？',
            "这两年我做的内部工具里，大概有一半在上线三个月后活跃度掉到个位数。\n\n反思下来，问题往往不在技术，而在**没有真实的重复劳动**——我们以为的痛点，其实只是偶尔的不方便。\n\n判断标准也许很简单：这件事每周会发生 5 次以上吗？会，才值得自动化。", 22],
        ['frontend', 'alice', 0, 0, 1380, 51, 'CSS 2026：:has() 和锚点定位把布局代码砍掉了 40%',
            "把老项目里的 JS 布局逻辑重写了一遍，用 `:has()` + `anchor-name` 之后，代码量直接掉了一半。\n\n```css\n.card:has(img) { grid-template-columns: 120px 1fr; }\n```",
            30],
        ['general', 'bob', 0, 0, 820, 18, '你们团队 Code Review 平均多久？我们卡在 2 天',
            "PR 平均等待 2 天才有第一个人看，作者上下文都凉了。\n\n试过每日固定 Review 时段，效果一般。有没有更好的机制？", 44],
        ['design', 'iris', 0, 0, 1120, 36, '组件库到底该做多细？我们踩了「过度抽象」的坑',
            "一年前我们把按钮拆成了 14 个属性、9 种变体，结果设计师不用，开发也记不住。\n\n后来砍到 4 个变体 + 2 个尺寸，使用率反而翻倍。\n\n结论：**先有重复，再有抽象**。", 12],
        ['backend', 'titan', 0, 0, 760, 22, '接口设计：什么时候该用 PUT，什么时候用 PATCH？',
            "团队里为此争论了一下午。我的理解：\n\n- `PUT` 是「整体替换」，语义上幂等\n- `PATCH` 是「局部更新」，字段级合并\n\n但真正的坑不是语义，而是**并发更新时的覆盖问题**。你们怎么处理？", 16],
        ['frontend', 'vera', 0, 0, 640, 18, '动效做多了会不会拖慢感知性能？',
            "做了个实验：同一页面，一版有入场动画，一版没有。用户主观评价前者\"更快\"。\n\n但 LCP 数据反而更差。感知性能和真实性能，到底该优先哪个？", 24],
        ['general', 'juno', 0, 0, 980, 41, '大三在读，想进大厂前端，作品集该做什么？',
            "目前会 React + TS，做过两个课程项目。\n\n听说作品集要有\"深度\"，但不知道什么叫深度。有前辈能给点方向吗？", 8],
        ['request', 'yuki', 0, 0, 420, 6, '求一套可商用的中文手写字体',
            "做表情包和贴纸用，需要能商用、不限制衍生。找了一圈要么贵要么授权不清，求推荐。", 20],
    ];

    /** 帖子回复：[主题索引, 作者, 内容, 点赞, 小时前] */
    private const REPLIES = [
        [0, 'moderator', '补充一条：资源帖请务必在正文写清版本号与授权方式，方便他人判断。', 12, 166],
        [0, 'alice', '积分规则很清晰，建议再加一个「优质回复」的人工加分通道。', 8, 160],
        [1, 'carol', '失败回滚建议用 `startTransition` 包一层，另外别把乐观值和缓存写同一个 key，会打架。', 15, 36],
        [1, 'alice', '我们是失败时只回滚单个 item，不整列表重渲染，闪的问题就没了。', 9, 30],
        [2, 'bob', 'WAL 撑爆这个坑我们也踩过，后来把批量导入改成 500 条一批提交就好了。', 21, 88],
        [2, 'admin', '很扎实的复盘，已加精。备份那段建议补充一下定时任务的写法。', 18, 84],
        [3, 'bob', '同意第 4 点，强调色一多，界面立刻变廉价。', 6, 24],
        [3, 'erin', '我会再加一条：深色下的阴影几乎无效，改用 1px 内描边提层次。', 11, 20],
        [4, 'carol', '8G 显存跑 7B 的 Q4 量化刚好，配 Continue 插件体验还行，就是首字延迟偏高。', 7, 12],
        [5, 'alice', '「每周 5 次」这个标准很实用，我准备拿去筛需求。', 13, 18],
        [6, 'carol', '`:has()` 在长列表里的性能要注意，父选择器会让样式重算范围变大。', 10, 26],
        [7, 'admin', '我们做法是：PR 超过 4 小时无人认领就自动 @ 值班人，配合 24 小时 SLA。', 9, 40],
        [8, 'alice', '我们更狠，把 14 个属性砍到 3 个。设计师一开始骂，三个月后都说真香。', 12, 10],
        [8, 'umbra', '深色模式是不是也算一种"变体"？它也经常被做成无限可配置。', 7, 8],
        [9, 'carol', '并发覆盖建议加 `updated_at` 做乐观锁，冲突就返回 409，前端提示重新拉取。', 14, 14],
        [9, 'mars', 'PATCH + JSON Merge Patch 规范可以看看，语义比自定义字段清晰。', 8, 10],
        [10, 'iris', '感知性能优先。用户不会看 Lighthouse，但会感知"卡不卡"。', 9, 20],
        [10, 'vera', '但如果动画本身掉帧，感知也会变差，所以关键还是别让主线程忙。', 6, 18],
        [11, 'admin', '做两个"有真实用户"的小产品，比十个课程项目有用。深度 = 你解决过什么真实问题。', 24, 6],
        [11, 'nova', '同意，我当年就是靠一个 200 用户的工具拿到 offer 的。', 11, 4],
        [12, 'opal', '思源系列的衍生字体大多可商用，注意保留 OFL 声明，别改字体名。', 7, 16],
    ];

    private const DEMO_FILES = [
        'nebula-ui-kit.md' => "# Nebula UI Kit 使用说明\n\n版本：v2.4.0 ｜ 作者：alice ｜ 许可：CC BY-NC 4.0\n\n## 包含内容\n- 128 个组件（按钮 / 表单 / 导航 / 数据展示）\n- 深色 & 浅色双主题令牌（Design Token）\n- Figma 变量同步文件\n\n## 快速开始\n1. 解压资源包，导入 `nebula-ui-kit.fig`\n2. 在 Figma 中启用 Local Variables\n3. 通过 Theme 切换深浅色\n",
        'dev-toolkit-readme.md' => "# Dev Toolkit v3.1\n\n一套面向 Node.js / Go 的开发效率脚本集合。\n\n## 安装\n```bash\nnpm i -g @nebula/dev-toolkit\n```\n\n## 命令\n| 命令 | 说明 |\n| --- | --- |\n| `nb init` | 初始化项目脚手架 |\n| `nb doctor` | 环境体检 |\n| `nb deploy` | 一键部署到边缘节点 |\n",
        'clean-code-notes.md' => "# 《代码整洁之道》精读笔记\n\n## 命名的三条铁律\n1. 名副其实：名字要回答「它是什么、为什么存在、怎么用」\n2. 可搜索：避免魔法数字与单字母变量\n3. 一种语言：同一概念只用一个词\n\n## 函数的四个标准\n- 短小（< 20 行）\n- 只做一件事\n- 抽象层级一致\n- 无副作用\n",
        'preset-pack-notes.txt' => "Nebula Motion Presets v1.8\n\n适用：Premiere Pro 2022+ / After Effects 2020+\n包含：42 个转场预设、18 个文字动画、9 个光效叠加\n使用方法：将 .prfpset 导入预设面板即可。\n",
        'ai-prompt-library.txt' => "AI 提示词库（1200 条）\n\n分类：写作 / 代码 / 设计 / 数据分析 / 角色扮演\n每条提示词均包含：场景说明、变量占位符、示例输出。\n",
        'office-templates.txt' => "Nebula 办公模板合集\n\n- 年度总结 PPT（24 页，可编辑）\n- 项目排期甘特图（Excel）\n- 需求评审纪要模板（Word）\n- OKR 季度对齐表（Excel）\n",
        'game-art-sample.txt' => "Nebula Game Art Sample\n\n像素风角色 32 个（含 4 向行走动画）\n场景 TileSet 6 套（16x16 / 32x32）\nUI 图标 120 枚（SVG + PNG 双格式）\n",
    ];

    /** 写入分类、板块、欢迎公告（安装时始终执行） */
    public static function installBase(): void
    {
        foreach (self::CATEGORIES as $i => $c) {
            if (DB::val('SELECT 1 FROM resource_categories WHERE slug = ?', [$c[1]])) continue;
            DB::insert('resource_categories', [
                'name' => $c[0], 'slug' => $c[1], 'icon' => $c[2], 'description' => $c[3],
                'color' => $c[4], 'sort' => $i, 'resource_count' => 0,
            ]);
        }
        foreach (self::BOARDS as $i => $b) {
            if (DB::val('SELECT 1 FROM boards WHERE slug = ?', [$b[1]])) continue;
            DB::insert('boards', [
                'name' => $b[0], 'slug' => $b[1], 'icon' => $b[2], 'description' => $b[3],
                'color' => $b[4], 'sort' => $i, 'topic_count' => 0, 'post_count' => 0,
            ]);
        }
        if (!DB::val("SELECT 1 FROM announcements WHERE title LIKE '%欢迎%'")) {
            $site = $GLOBALS['__cfg']['site']['name'] ?? 'Nebula Hub';
            DB::insert('announcements', [
                'title' => '欢迎来到 ' . $site,
                'content' => '站点已安装完成，注册即送 100 积分。可在管理后台配置分类、板块与公告。',
                'level' => 'success', 'active' => 1, 'created_at' => now_str(),
            ]);
        }
    }

    /** 写入演示用户与内容 */
    public static function installDemo(): void
    {
        $hash = password_hash('Demo@123456', PASSWORD_BCRYPT);
        $uid = [];

        foreach (self::USERS as $i => $u) {
            $exists = DB::val('SELECT id FROM users WHERE username = ?', [$u[0]]);
            if ($exists) { $uid[$u[0]] = (int) $exists; continue; }
            $id = DB::insert('users', [
                'username'   => $u[0],
                'email'      => $u[0] . '@demo.local',
                'password'   => $hash,
                'bio'        => $u[1],
                'signature'  => $u[2],
                // 演示账号不授予 admin（避免出现第二个管理员）；moderator 保留版主身份用于演示审核权限
                'role'       => $u[0] === 'moderator' ? 'moderator' : 'user',
                'points'     => $u[3],
                'status'     => 'active',
                'created_at' => days_ago(max(1, 150 - $i * 4)),
            ]);
            $uid[$u[0]] = $id;
        }

        // 演示文件
        $demoDir = upload_dir('demo');
        foreach (self::DEMO_FILES as $name => $body) {
            $p = $demoDir . '/' . $name;
            if (!is_file($p)) @file_put_contents($p, $body);
        }

        $catId = [];
        foreach (DB::all('SELECT id, slug FROM resource_categories') as $c) $catId[$c['slug']] = (int) $c['id'];

        $resIds = [];
        foreach (self::RESOURCES as $r) {
            [$title, $summary, $content, $cat, $author, $file, $version, $license, $points, $tags, $featured, $dl, $views, $likes, $hours] = $r;
            $filePath = $file ? 'demo/' . $file : null;
            $size = $file ? (int) (@filesize($demoDir . '/' . $file) ?: 0) : 0;
            $type = $file ? strtolower(pathinfo($file, PATHINFO_EXTENSION)) : '';

            $rid = DB::insert('resources', [
                'title' => $title, 'summary' => $summary, 'content' => $content,
                'category_id' => $catId[$cat] ?? 1, 'user_id' => $uid[$author] ?? 1,
                'file_path' => $filePath, 'file_name' => $file, 'file_size' => $size, 'file_type' => $type,
                'external_url' => null, 'version' => $version, 'license' => $license,
                'points' => $points, 'tags' => $tags, 'status' => 'approved',
                'is_featured' => $featured, 'download_count' => $dl, 'view_count' => $views,
                'like_count' => $likes, 'comment_count' => 0, 'rating_sum' => 0, 'rating_count' => 0,
                'created_at' => hours_ago($hours), 'updated_at' => hours_ago($hours),
            ]);
            $resIds[] = $rid;
        }

        // 待审核投稿
        DB::insert('resources', [
            'title' => 'Mac 效率工具合集（投稿）', 'summary' => '12 款小众效率工具，附配置脚本。',
            'content' => '整理了我日常在用的 12 款工具，含配置文件与快捷键映射。',
            'category_id' => $catId['dev-tools'], 'user_id' => $uid['dave'],
            'points' => 5, 'tags' => 'Mac,效率,工具', 'status' => 'pending', 'created_at' => hours_ago(2),
        ]);
        DB::insert('resources', [
            'title' => '极简主义摄影图集 200 张', 'summary' => 'CC0 授权，可用于任何场景。',
            'content' => '200 张高分辨率极简摄影作品，全部 CC0。',
            'category_id' => $catId['media'], 'user_id' => $uid['erin'],
            'points' => 0, 'tags' => '摄影,CC0,图库', 'status' => 'pending', 'created_at' => hours_ago(5),
        ]);

        // 资源评论
        $comments = [
            [0, 'bob', '组件库质量很高，暗色主题的对比度处理得很舒服，已经用在新项目里了。', 5, 3],
            [0, 'carol', '希望后面能加上表格的虚拟滚动版本，长列表场景会更好用。', 4, 12],
            [1, 'alice', 'nb doctor 帮我排查出了一个端口占用问题，省了不少时间。', 5, 8],
            [1, 'dave', '部署命令的日志输出可以再精简一点，其余都很顺。', 4, 26],
            [2, 'carol', '笔记整理得很清楚，尤其是「函数只做一件事」那节的例子。', 5, 30],
            [4, 'alice', '提示词模板的结构非常统一，拿来就能改，赞。', 5, 20],
            [4, 'bob', '建议补充一版针对代码评审的提示词，会更实用。', 4, 40],
            [6, 'alice', '模板的图表占位设计得很聪明，替换数据不动版式。', 4, 50],
            [8, 'carol', '权限路由的示例写得干净，直接抄作业了。', 5, 60],
        ];
        foreach ($comments as [$ri, $un, $body, $rating, $h]) {
            if (!isset($resIds[$ri])) continue;
            DB::insert('resource_comments', [
                'resource_id' => $resIds[$ri], 'user_id' => $uid[$un],
                'content' => $body, 'rating' => $rating, 'status' => 'visible',
                'created_at' => hours_ago($h),
            ]);
        }
        foreach ($resIds as $rid) {
            $agg = DB::one(
                "SELECT COUNT(*) AS cnt, COALESCE(SUM(rating),0) AS rs, COUNT(rating) AS rc
                 FROM resource_comments WHERE resource_id = ? AND status = 'visible'",
                [$rid]
            );
            DB::update('resources', [
                'comment_count' => (int) $agg['cnt'],
                'rating_sum'    => (int) $agg['rs'],
                'rating_count'  => (int) $agg['rc'],
            ], 'id = ?', [$rid]);
        }

        // 分类 / 用户计数
        DB::exec("UPDATE resource_categories SET resource_count = (SELECT COUNT(*) FROM resources r WHERE r.category_id = resource_categories.id AND r.status = 'approved')");
        DB::exec("UPDATE users SET resource_count = (SELECT COUNT(*) FROM resources r WHERE r.user_id = users.id AND r.status = 'approved')");

        // 主题
        $boardId = [];
        foreach (DB::all('SELECT id, slug FROM boards') as $b) $boardId[$b['slug']] = (int) $b['id'];

        $topicIds = [];
        foreach (self::TOPICS as $t) {
            [$board, $author, $pinned, $digest, $views, $likes, $title, $content, $hours] = $t;
            $topicIds[] = DB::insert('topics', [
                'board_id' => $boardId[$board] ?? 1,
                'user_id'  => $uid[$author] ?? 1,
                'title'    => $title,
                'content'  => $content,
                'status'   => 'published',
                'pinned'   => $pinned, 'digest' => $digest, 'locked' => 0,
                'views'    => $views, 'like_count' => $likes, 'reply_count' => 0,
                'last_reply_at' => hours_ago($hours),
                'created_at' => hours_ago($hours), 'updated_at' => hours_ago($hours),
            ]);
        }
        // 置顶帖保持最新
        if ($topicIds) {
            DB::update('topics', [
                'created_at' => hours_ago(2), 'updated_at' => hours_ago(2), 'last_reply_at' => hours_ago(1),
            ], 'id = ?', [$topicIds[0]]);
        }

        // 回复（楼层自增）
        $floors = [];
        foreach (self::REPLIES as [$ti, $un, $body, $likes, $h]) {
            if (!isset($topicIds[$ti])) continue;
            $floors[$ti] = ($floors[$ti] ?? 0) + 1;
            DB::insert('replies', [
                'topic_id' => $topicIds[$ti], 'user_id' => $uid[$un] ?? 1,
                'content' => $body, 'floor' => $floors[$ti], 'like_count' => $likes,
                'status' => 'visible', 'created_at' => hours_ago($h),
            ]);
        }

        DB::exec("UPDATE topics SET reply_count = (SELECT COUNT(*) FROM replies r WHERE r.topic_id = topics.id AND r.status = 'visible')");
        DB::exec("UPDATE boards SET
            topic_count = (SELECT COUNT(*) FROM topics t WHERE t.board_id = boards.id AND t.status = 'published'),
            post_count = (SELECT COUNT(*) FROM topics t WHERE t.board_id = boards.id AND t.status = 'published')
                       + (SELECT COUNT(*) FROM replies r JOIN topics t2 ON t2.id = r.topic_id WHERE t2.board_id = boards.id AND r.status = 'visible')");
        DB::exec("UPDATE users SET
            topic_count = (SELECT COUNT(*) FROM topics t WHERE t.user_id = users.id AND t.status = 'published'),
            reply_count = (SELECT COUNT(*) FROM replies r WHERE r.user_id = users.id AND r.status = 'visible')");

        // 点赞 / 收藏 / 下载记录
        if ($resIds) {
            foreach ([['bob', 'resource', $resIds[0]], ['carol', 'resource', $resIds[0]], ['alice', 'resource', $resIds[0]]] as [$un, $type, $tid]) {
                if (DB::val('SELECT 1 FROM likes WHERE user_id = ? AND target_type = ? AND target_id = ?', [$uid[$un], $type, $tid])) continue;
                DB::insert('likes', ['user_id' => $uid[$un], 'target_type' => $type, 'target_id' => $tid, 'created_at' => now_str()]);
            }
            foreach ([['alice', $topicIds[2] ?? 0], ['dave', $topicIds[2] ?? 0]] as [$un, $tid]) {
                if (!$tid) continue;
                if (DB::val('SELECT 1 FROM likes WHERE user_id = ? AND target_type = ? AND target_id = ?', [$uid[$un], 'topic', $tid])) continue;
                DB::insert('likes', ['user_id' => $uid[$un], 'target_type' => 'topic', 'target_id' => $tid, 'created_at' => now_str()]);
            }
            DB::insert('favorites', ['user_id' => $uid['bob'], 'resource_id' => $resIds[0], 'created_at' => now_str()]);
            DB::insert('favorites', ['user_id' => $uid['bob'], 'resource_id' => $resIds[1], 'created_at' => now_str()]);

            $sampleUsers = ['alice', 'bob', 'carol', 'dave', 'erin', 'astra', 'nova', 'orion', 'luna', 'kepler', 'vega', 'iris', 'mars', 'juno'];
            foreach ($resIds as $i => $rid) {
                $n = 2 + ($i % 4);
                for ($j = 0; $j < $n; $j++) {
                    $uname = $sampleUsers[($i * 3 + $j) % count($sampleUsers)];
                    DB::insert('downloads', [
                        'resource_id' => $rid, 'user_id' => $uid[$uname], 'points' => 0,
                        'ip' => '127.0.0.1', 'created_at' => hours_ago(3 + (($i * 7 + $j * 11) % 200)),
                    ]);
                }
            }
        }

        // 积分流水（注册奖励 + 发帖），仅首次写入
        if ((int) DB::val('SELECT COUNT(*) FROM point_logs') === 0) {
        foreach (DB::all('SELECT id, points, created_at FROM users') as $u) {
            DB::insert('point_logs', [
                'user_id' => (int) $u['id'], 'amount' => 100, 'balance' => (int) $u['points'],
                'reason' => '注册奖励', 'created_at' => $u['created_at'],
            ]);
        }
        DB::exec("INSERT INTO point_logs (user_id, amount, balance, reason, created_at)
                  SELECT user_id, 5, 0, '发布主题', created_at FROM topics");
        }

        // 签到示例
        DB::insert('checkins', [
            'user_id' => $uid['alice'], 'day' => today_str(), 'points' => 10, 'created_at' => now_str(),
        ]);

        // 通知
        notify($uid['alice'], 'like', '你的资源收到了新点赞', 'bob 赞了你的《Nebula UI Kit》', '/resource.html?id=' . ($resIds[0] ?? 1));
        notify($uid['alice'], 'reply', '有人回复了你的帖子', 'carol 回复了你的主题', '/post.html?id=' . ($topicIds[6] ?? 1));
        notify($uid['admin'], 'system', '有 2 个资源待审核', '请前往管理后台处理', '/admin.html#resources');

        // 公告补充
        if (!DB::val("SELECT 1 FROM announcements WHERE title LIKE '%审核时效%'")) {
            DB::insert('announcements', [
                'title' => '资源审核时效说明',
                'content' => '投稿资源将在 24 小时内完成审核，节假日顺延。',
                'level' => 'info', 'active' => 1, 'created_at' => now_str(),
            ]);
        }
    }
}
