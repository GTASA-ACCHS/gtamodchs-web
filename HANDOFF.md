# 工作交接（HANDOFF）— GTAmod 中文组站点

> 给接手的 AI / 协作者：开始前先读完本文件，再动代码。每次完成部署或提交后，更新「当前状态」「待办」「最近提交」三节。
> 最后更新：2026-12-17 21:50（自定义下拉组件已实现并推送，待站长部署；资源版本 `74703f67`；下拉滚动条已修正为标准色；原生 select 展开弹层无法用 CSS 美化，现已用渐进增强叠加符合 WCAG 2.2 / APG select-only combobox 的自定义 UI）；此前下拉样式统一、后台侧栏重做、回复/私信/上传文件、移动端重做、WCAG 2.1/2.2 同样待部署

## 1. 项目速览

- 站点：GTAmod 中文组官网（GTA 资源分享 + 论坛 + VCS 20 周年下载页）
- 仓库：`GTASA-ACCHS/gtamodchs-web`，分支 `main`；本机同步目录 `_wip/gtamodchs-sync`
- 技术栈：PHP 8.2 原生 MVC（`api.php` 单入口 + `app/controllers/*`，`app/` 下为服务类），前端是静态 HTML + 原生 JS 模块（`js/*.js`）
- 域名：主站 `https://gtamodchs.cn`；VCS 子站 `https://vcs.gtamodchs.cn`；后台 `https://gtamodchs.cn/admin.html`
- 资源存储：Cloudflare R2 私有桶（S3 兼容）：浏览器拿预签名 URL 后**直接 PUT** 到 R2，不经过本站；下载走 PHP 600 秒预签名
- 部署方式：本地 `git push` → 后台点「立即部署」（`deploy.php` 从 GitHub 拉取）。部署会自动跑 `app/AssetStamp.php` 更新所有 css/js 引用的 `?v=` 资源指纹；上线后建议清一次 CDN 缓存
- 本地没有 PHP CLI（改完 PHP 只能靠线上验证或人工审查）；JS 语法检查：`node --input-type=module --check < js/xxx.js`

## 2. 当前线上状态（2026-12-17 13:30 复核）

- **主站维护模式：线上仍开启**（`GET api.php?p=site/meta` 带随机参数 + `Cache-Control: no-store` 返回 `maintenance.enabled=true`，文案仍是「主站正在内部测试，暂不对外开放，敬请期待。」；站长 12-17 曾确认要关闭，但线上未生效，需后台「设置 → 进阶」关开关并保存，再清 CDN 缓存）。
  - 普通访客访问主站会跳转到 `maintenance.html`；admin / moderator 登录后放行
  - VCS 路由（`vcs/*`）和 VCS 子站**不受维护模式影响**
  - 注册仍关闭（`flags.register=false`）
- 线上 PHP：8.2.36（fpm-fcgi）；`upload_max_filesize=50M`、`post_max_size=50M`、`max_execution_time=300s`、`memory_limit=128M`（决定**不改** php.ini；大文件只走 R2 直传）
- 站点目录：`/www/wwwroot/gtamodchs.cn`（来自线上 ping.php）
- 全部批次已部署（站长 12-16 确认部署完成；线上 `js/ui.js` 已含 `applyPageMeta`、`js/report.js` 已上线，含 `ca7d2d7` 起的私信改造、`36ae7e8` 草稿/@、`b200ef0`、`23d1709` C 批、`5c338da` G 批、`1ffc4f0` 邀请搜索、`f7bcdf5` D 批、`1f10d2d` F 批、`c82e0f5` E 批）；**之后新增 `7b97e7d` 表情包功能、`6fe680a` 引用/举报修复、`00f855e` 通知/私信红点分离、`7742b09` 表情包分组改名、`dc68f64` 创作中心模块、`8a066c9`/`f7757ca` 创作中心 P1 体验优化、`26e4f38` 全站体验优化、`9941bfb` 图片上传前端压缩、`542eee7` 移除「作品」内容类型（全站仅保留资源与帖子；创作中心保留资源/帖子工作台与 P1 能力，`creator_works` 表与作品页面/接口/样式已删除）、`a6e6a8e` 创作中心确认弹窗/批量分页/转回草稿修复、`7b384d6` 帖子收藏与浏览历史、`27922ae` 消息通知修复、`06881c3` 后台运营看板，以上均已部署（12-17 13:30 核验：线上 `js/admin.js` 含 `renderAnalytics`/`admin/analytics`、`css/pages.css` 含 `.an-` 样式、`js/messages.js` 含 `renderStickerText`、`js/resource.js` 含 `jumpToCommentFromHash`；本地资源版本 `3ff0ba4d`）**
  - `7b97e7d` 带数据库迁移：`stickers` 新表（`Stickers::ensureTable()` 幂等建表 + schema 文件已同步）；表情图片存本地 `uploads/stickers/`（需目录可写、静态可访问，`.htaccess` 只拦 `uploads/files` 不拦此处）；上线后到后台「素材库 → 表情包」批量导入图片或 ZIP；SVG 上传会经过白名单清洗（允许基础图形/渐变/裁剪，去掉脚本与外链）
  - 线上首页资源版本（12-17 13:30 核验）：**`f1508c4f`**（这是服务器部署时 `app/AssetStamp.php` 重新计算的结果，与本地 Python stamp 的 `3ff0ba4d` 不同，属正常；判断是否已部署以线上脚本内容为准）
  - `266aae2` 带数据库迁移：`org_follows` 新表（`Orgs::ensureSchema` 自动建表）与 `messages` 新列 `sender_type/receiver_type/actor_id`（`DmController::ensureSchema` 用 `ALTER TABLE` 自动加列；老库 MySQL 若无 ALTER 权限则相关功能回退旧行为）
  - `5c338da`（G 批）带数据库迁移：`org_announcements` 新表（`Orgs::ensureSchema` 幂等建表 + schema 文件已同步）；组织成员新增 `editor` 编辑身份（role 字段原为字符串，无需改表）
  - `f7bcdf5`（D 批）带数据库迁移：`reports` 新表（`ReportController::ensureSchema` 幂等建表 + schema 文件已同步，`api.php` 启动时自动建表）
  - `1f10d2d`（F 批）带数据库迁移：`messages` 新增 `msg_type/image_key/status/recalled_at` 列与 `dm_blocks` 新表（`DmController::ensureSchema` 自动建表 + `ALTER TABLE` 补列，schema 文件已同步）；`reports` 新增 `target_ref` 列（`ReportController::ensureSchema` 自动补列，用于私信账号举报）
  - `c82e0f5`（E 批）无数据库迁移，但依赖 `.htaccess` 重写：**12-16 22:56 线上复核发现 `/robots.txt`、`/sitemap.xml` 均为 CDN 返回的 404，`post.html?id=1` 返回静态页（无服务端注入的 canonical / ld+json），说明当前环境未生效 `.htaccess` 重写（源站大概率为 Nginx 或部署未带 `.htaccess`）**；因此 E 批的服务端列表页 meta、sitemap 修正、IndexNow 验证文件需在宝塔站点配置「伪静态」里补等价规则后才生效（见待办）。主动推送接口本身不依赖重写，但 IndexNow 验证文件依赖重写
- 线上静态资源版本：**`f1508c4f`**（12-17 13:30 核验；服务器部署时自动 AssetStamp；本地最新已推送待部署版本为 `74703f67`）
- 宝塔面板：旧地址（`114.134.185.13:40500/94104fd6...`）在 12-16 11:27 全部 404，入口可能已变更或限制了 IP；面板/Cdnfly/Cloudflare/R2 等凭据不入库，找站长要，**不要写进仓库**
- 诊断/测试文件 `check.php`、`ping.php`、`storage-test.html`、`reset-demo.php` 已从仓库删除（`a5d2074`）；部署只覆盖文件不删除旧文件。**12-17 13:35 复核：`check.php` / `ping.php` / `storage-test.html` 仍返回 200，`reset-demo.php` 返回 403**；需在宝塔手动删除或限制访问

## 3. 最近关键提交（新 → 旧）

| 提交 | 内容 | 状态 |
|---|---|---|
| `f3894b2` | **下拉滚动条修正**（`css/base.css` + `css/pages.css`，资源版本 `57f83653`→`74703f67`）：修复下拉列表滚动条显示成系统默认白条的问题。根因：新版 Chromium 中元素只要设了 `scrollbar-width: thin` 就切到标准滚动条模式并**忽略** `::-webkit-scrollbar-thumb`，而 `.dropdown`/`.cs-list`/`.invite-user-results`/`.mention-menu` 4 处只设了 `scrollbar-width` 没设 `scrollbar-color`，于是回退成系统白条（`.admin-nav` 因同时设了两者故正常）。修复：4 处统一补 `scrollbar-color: color-mix(in srgb, var(--text) 28%, transparent) transparent`，thumb 随 `--text` 自动翻转（深色主题浅灰细条、浅色主题深色细条、track 透明），并把对应 `::-webkit-scrollbar-thumb` 回退色也改成同一 `color-mix`；沿用 handmade 主题已在用的 `color-mix` 写法，各主题一致。验证：无头 Edge 构造 40 项长列表，实测 `scrollbar-color` 在深/浅主题分别解析为浅/深色 28% 透明且 `scrollbar-width:thin`、列表确实溢出，截图 `.workbuddy/shots/select/scrollbar-dark.png` / `scrollbar-light.png` 复核无白条；`wcag-audit` 0 项、`wcag22-audit` publish 桌面/320px 0 欠尺寸/0 焦点遮挡/0 溢出 | 已推送，**待站长部署** |
| `c3e7368` | **自定义下拉组件（WCAG 2.2 / APG select-only combobox）**（新文件 `js/select.js` + `css/base.css` + `js/ui.js`，资源版本 `9e01f4b1`→`57f83653`）：解决原生 `<select>` 展开弹层由浏览器/OS 绘制、CSS 无法统一展开态视觉的问题。①**渐进增强、数据流零改动**：保留原生 select 作为数据/表单载体（`value`/`name`/`required`/`change` 全不动，`checkValidity()` 正常），仅加 `.cs-native` 视觉隐藏 + `aria-hidden=true` + `tabindex=-1` 移出 Tab 与 AT 树；在其位置插入 `.cs`（控件 `.cs-control` + 列表 `.cs-list`），由 ui.js 自动 `initCustomSelects()` + MutationObserver 覆盖动态节点（发布页分类异步填充、后台筛选重绘均已验证重建列表）。②**视觉**：展开列表有边框/双层阴影/6px 内边距/行间距/缩放位移过渡，选中项品牌圆点，控件聚焦光环 + 箭头翻转，禁用态；圆角用 `var(--radius-sm)` 令牌（手工主题 handmade.css 的 `* {border-radius:0!important}` 会自动收敛为方角，符合站点设计语言，不要强行覆盖）；全部原生 select 自动增强，唯 `dm-identity-select`（头像+自绘 caret）与 `mini-select`（28px 内联）刻意保留原生。③**WCAG 2.2 / APG 合规**：`role=combobox` + `aria-expanded/aria-controls/aria-haspopup=listbox` + 可访问名（`label`/`aria-label`），DOM 焦点留在 combobox 用 `aria-activedescendant` 指向 option，option 用 `aria-selected` + 文本作可访问名（已核对 W3C APG combobox 与 select-only 示例页）；键盘：↓↑（收起态直接打开/展开态移动视觉焦点）、Home/End、PageUp/Down、Enter/Space/Alt+↑ 提交、Tab 提交并移焦、Escape 关闭保留原值、可打印字符跳转；**浏览只改视觉焦点不改 value**，切换时 `scrollIntoView({block:'nearest'})` 保证缩放下 active 项可见；触控目标控件 40/44px、选项 38/44px。④**验证**：无头 Edge 实测发布页分类 8 项展开/ARIA/键盘（↓不改值、Enter 提交、Escape 保留）、后台内容页 4/4 与资源页筛选全部增强可展开、全站 7 页 0 JS 错误无双重包装、表单 `required` 与联动正常、`wcag-audit` 0 项、`wcag22-audit` publish 桌面/320px 0 欠尺寸/0 焦点遮挡/0 横向溢出；截图见 `.workbuddy/shots/select/` | 已推送，**待站长部署** |
| `004aa63` | **全站下拉组件样式统一**（55 文件，资源版本 `a886d3db`→`9e01f4b1`）：覆盖导航用户菜单、移动导航、原生 select 筛选框、邀请成员候选、@提及候选、组织角色/私信身份下拉。①**用户菜单**：按钮补 `aria-expanded` 展开态（品牌描边 + 3px 光环、箭头 180° 翻转），下拉面板改不透明底 + `z-index:140` + `100dvh` 限高滚动 + 双层阴影 + 缩放位移过渡；条目补齐 hover/focus-visible/active/选中（`aria-current`/`is-active`/`aria-selected`，品牌浅底描边加粗）/禁用（半透明 + not-allowed）五态，分隔线/图标透明度联动。②**移动导航**：改透明度 + 位移过渡（收起态 `visibility:hidden`+`pointer-events:none` 不可聚焦）、条目 44px 触控高 + 选中态、禁态。③**原生 select**（`.select`/`select.input`）：去浏览器默认外观自绘箭头（四属性 `!important` 防主题 background 简写覆盖），补 hover/active/禁用/option 选中/optgroup 配色，`color-scheme` 跟随明暗主题，`.select.input-lg` 箭头适配。④**其它**：`pages.css` 后台筛选下拉与搜索框同高、邀请候选与 @提及菜单统一边框/阴影/层级/滚动/选中禁态；`org.css` mini-select、`dm.css` 身份下拉同步自绘箭头与选项配色；`mobile.css` 新增第 11 节（视口限高、safe-area、触控高度）；`ui.js` 退出登录按钮补 `type=button` 并去掉内联样式。⑤**验证**：`tools/wcag-audit.php` 0 项、`ui.js` Node 语法通过（此前无头 Edge 已逐项复核用户菜单/移动导航/select 各态、明暗主题、320px、候选菜单，改动未再触及交互逻辑） | 已推送，**待站长部署** |
| `c54955b` | **后台侧栏信息架构与界面重做**（4 文件，资源版本 `a097cfa9`→`a886d3db`）：①**分组重组**：原 6 组（总览 3 / 内容 11 / 配置 4 / 外观 2 / 系统 2）重排为 6 组——概览（数据概览/运营看板/下载统计）、内容与互动（内容管理/回复与评论/举报与审核/私信管理）、站点内容（资源分类/论坛板块/公告管理/页面管理/周年庆典包）、用户与组织（用户管理/组织管理）、外观与素材（外观设计/主题与品牌/素材库）、系统（站点设置/文件编辑/上传文件/代码部署/日志与审计）；22 个 data-nav 入口、全部 hash 路由与权限不变。②**命名与图标**：`操作日志`→`日志与审计`（与页面标题一致）、`主题与素材`→`主题与品牌`（导航与页面 h2 同步，避免与素材库混淆）；消除重复图标（用户/组织 `user`/`users`、外观/主题 `palette`/`sparkle`、上传/部署 `upload`/`server`、庆典包 `gift`），侧栏图标统一 `aria-hidden`。③**视觉层级**：侧栏宽 232→248px，拆为固定头部（Logo + 明暗开关，开关移出 Logo 链接避免嵌套可交互）、独立滚动导航区 `.admin-nav`（分组标题 + 细分隔线 + 6px 细滚动条）、固定底部（返回站点 + 账号卡片 `.admin-user-card`）；条目统一 38px 高/圆角 10px/图标 28px 底块，hover 与 active 全部改用主题令牌（去除硬编码 `#17171c`），active 为品牌浅底 + 描边 + 左侧 3px 竖条 + 加粗文字（不再用渐变文字）；手机抽屉沿用同结构（头部/导航/底部各自固定，44px 触控项，safe-area 适配）。④**路由高亮补全**：`syncNav()` 增加别名映射 `icons/stickers → assets`（与 `resources/topics → content` 一致），打开抽屉自动把当前项滚入可视区。⑤**验证**：Node 语法检查通过；无头 Edge 逐一点击 22 个入口无 JS 报错、active 同步正确、旧别名 `#icons/#stickers/#resources` 高亮正确；1440 桌面与 320/390 抽屉无横向溢出、当前项可见；明/暗模式截图复核；`tools/wcag-audit.php` 0 项、`wcag22-audit` 桌面/320px 0 溢出/0 欠尺寸/0 焦点遮挡 | 已推送，**待站长部署** |
| `317aa60` | **后台回复/私信/上传文件管理**（资源版本 `51f0e199`→`a097cfa9`）：①**回复与评论**（`AdminReplyController`）：`GET admin/replies` / `GET admin/comments` 支持关键词、状态（正常/隐藏/删除）、含图/无图、板块筛选与状态计数、分页；`POST .../status` 隐藏/恢复/删除（同步维护 `topics.reply_count` / `boards.post_count` / `users.reply_count` 与 `resources.comment_count` / `rating_sum` / `rating_count`，记录 `reply.*` / `comment.*` 审计日志）；`admin.js` 新增「回复与评论」视图：含图缩略图、全文详情弹窗、查看/隐藏/恢复/删除、跳转原帖/资源，保留手机卡片化与 24px 目标。②**私信管理（仅 admin）**（`AdminDmController`）：`GET admin/dm/conversations` 按账号对（个人/组织）聚合会话，支持消息内容/用户名/邮箱/组织名搜索、最近消息预览与隐藏计数；`GET admin/dm/thread` 查看完整对话（含图片消息、已撤回/已隐藏原文与状态标识，支持加载更早 50 条）；`POST admin/dm/messages/{id}/status` 隐藏/恢复（已撤回不可改）；新增视图会话列表 + 对话弹窗；`DmController` 未读统计排除非 `visible` 消息。③**上传文件管理**（`AdminUploadController` + `UploadInventory` + `Storage::listAllObjects`）：`GET admin/uploads` 合并本地 `uploads/` 扫描、对象存储 `ListObjectsV2`（最多 3 页×1000，缓存 300 秒，`refresh=1` 强制刷新）与数据库引用映射（用户/组织头像、资源封面横幅文件正文图、帖子/回复/评论/私信/页面/公告图片、图标/表情/背景/VCS/设置素材，兼容 Markdown 正文 `images/` 键）；每条返回引用来源、是否保护、缺失/待核对、预览与下载地址、大小/时间/存储；`GET admin/uploads/file` 后台预览/下载（staff，绕过 `uploads/files` 限制与私有桶）；`POST admin/uploads/delete` 仅 admin，仅允许删除无使用中引用的文件（409 列出引用），对象存储同步删除并清缓存；新增「上传文件」视图：统计、搜索、来源/状态/类型/存储筛选、缩略图、引用链接、下载/删除（引用中禁用并说明）；删除回复/评论后其图片自动失去保护可清理。④**验证**：PHP 语法全过；本地 PHP 服务 + 无头 Edge 端到端测通回复/评论隐藏恢复删除及计数复原、含图回复/评论/私信与引用映射、删除回复后图片转未引用并成功清理、私信会话/对话/隐藏恢复、上传文件列表/筛选/下载/删除、未登录 401；`tools/wcag-audit.php` 0 项；`wcag22-audit` 对 replies/dm/uploads 桌面与 320px 均 0 溢出、0 欠尺寸、0 焦点遮挡；新视图无 JS 报错。**限制**：本机为本地存储模式，对象存储 `ListObjectsV2` 仅验证代码路径与失败兜底，未连真实 R2/COS 实测；私信管理仅 admin，回复/评论 staff 可用 | 已推送，**待站长部署** |
| `cf23e46` | **后台移动端重做**（4 文件，资源版本 `f3daf599`→`51f0e199`）：①**导航**：`admin.html` 新增仅 ≤900px 显示的顶部栏 `.admin-mbar`（菜单按钮 + 品牌 + 当前版块名 + 查看站点）与遮罩 `.admin-scrim`、抽屉关闭按钮；`admin.js` 新增 `initAdminMobileNav()`（抽屉开合、`aria-expanded` 同步、Esc 关闭、遮罩点击、打开时 `main/.admin-mbar` `inert` 锁定焦点并聚焦当前导航项、关闭后焦点归还菜单按钮、点击导航项收起并回顶、宽屏自动复位）；`syncNav()` 同步顶栏当前版块名；`mobile.css` 原横向滚动侧栏条改为 `position:fixed` 抽屉（44px 触控条目、分组标题恢复显示、safe-area 适配）。②**表格卡片化**：`admin.js` 新增 `decorateTable/decorateAdminTables/queueTableDecorate`（MutationObserver 覆盖 main 子树与 body 弹窗），为每个单元格补 `data-label` 与 `.m-val` 包装，首列作卡片标题 `.m-title`、勾选框 `.m-check` 浮右上角（22px 自绘样式）、操作列 `.m-actions` 虚线分隔两列按钮且危险操作独占整行、空单元格 `.m-empty` 隐藏、输入控件撑满 16px；`mobile.css` ≤900px 表格转卡片（≤720px 工具条/标签/KPI 等全面适配），**≤720/900px 卡片覆盖手机竖屏、手机横屏与平板竖屏**，桌面端表格列宽不变；`ui.js markScrollRegion` 对 `.m-cards` 在 ≤900px 跳过横向滚动区域播报。③**组件适配**：筛选工具条（搜索整行/下拉两列自适应铺满/主按钮整行、`.admin-inline-filter` 页面管理筛选）；批量条、`.admin-tabs`/`.set-tabs`/`.as-tabs`/`.report-tabs`/`.log-tabs` 单行横向滚动胶囊；KPI 两列且奇数末张铺满；`.admin-section`/标题/间距收紧；设置页保存条底部 sticky、表单 16px、`repo-path` 仓库 owner/name 窄屏竖排；弹窗 ≤700px 改底部抽屉（抓手、圆角、按钮整行、`modal-actions-form` 吸底）。④**验证**：`tools/wcag-audit.php` 0 项；`wcag22-audit.mjs admin.html` 320/640 无横向溢出、目标尺寸 0 欠尺寸/0 过密、焦点 0 遮挡；无头 Edge 复核 390/768/844 横屏/900/320 各版块截图、抽屉开关/Esc/焦点归还/点击导航跳转、弹窗 `role=dialog`+`aria-labelledby`、JS 无报错 | 已推送，**待站长部署** |
| `622d2c3` | **后台界面 WCAG 2.2 补齐**（资源版本 `4fd1ed54`→`f3daf599`）：①**1.3.1/3.3.2/4.1.2 表单标注**：资源/帖子/用户/组织/举报/页面/日志/部署/设置/外观/素材库/图标弹窗等筛选与编辑控件全部补 `aria-label`；`settingRow` 补 `for/id`；图标弹窗多控件字段单独命名；`ui.js initA11yRuntime()` 扩展支持 `.set-row/.ap-field/.ap-row`、`contenteditable` 富文本与颜色输入自动命名；②**2.4.4/4.1.3**：后台当前导航项同步 `aria-current="page"`；③**1.3.1/2.4.6**：19 个视图标题改 `h2`、40 个卡片标题改 `h3`、下载统计/周年包补 sr-only `h2`；`admin.js` 用 MutationObserver 在每次视图重绘后恢复页面 `h1`（原先被 innerHTML 清掉）；④**2.1.1/4.1.2**：内容/组织/素材库/图标弹窗 `role=tablist` 补 `aria-controls/aria-selected/tabindex` 与 ←→/Home/End 方向键、panel 补 `role=tabpanel`；表格行复选框由 `initBatch` 自动命名（并给帖子列表补接批量操作 `initBatch`）；文件树 `.editor-item` 由 div 改 button；主题上传拖放区 `role=button`+Enter/Space；⑤**2.5.8**：`.mini-btn/.link-btn` 最小 24px，`.tbl-check` 复选框 18px 且 24px 间距合规；⑥**1.4.10**：修复 320px 下后台概览图表/运营看板指标条/部署 webhook/主题 code 横向溢出（`.chart-col{min-width:0}`、`.an-metrics` 换行、`.dl-note code` 断行、`min-width:min(320px,100%)` 与窄屏 padding/gap），19 个后台版块 320/640px 无页面级横向溢出 | 已推送，**待站长部署**（静态审计 0 项；无头 Edge：全版块未命名控件 0、19 版块 `h1×1` 且 `h2≥1`、方向键切 tab 与图标弹窗 tab 通过、弹窗 `role=dialog`+`aria-labelledby` 正常、320px 无溢出且溢出表格自动 `tabindex=0 role=region`） |
| `66ca4db` | **WCAG 2.2 AA 改造**（56 文件，资源版本 `68974a6d`→`4fd1ed54`）：①**1.4.10 Reflow / 1.4.4 缩放**：`mobile.css` ≤380px 品牌名视觉隐藏（保留读屏）给操作图标让位，修复顶栏菜单按钮在 320px 被挤出视口；`pages.css` `.admin-shell`、`messages.css` `.msg-shell` 媒体查询改 `minmax(0,1fr)`+子项 `min-width:0`，消除 320px 页面级横向滚动（320px≈1280px 宽 400% 缩放）；全部 27 页 640px/320px 无页面级溢出；②**2.4.11 焦点不被遮挡**：`base.css` `html` 加 `scroll-padding-top: calc(var(--nav-h) + 16px)`，`.nav-search .icon` `pointer-events:none`；固定导航下 80 个可聚焦元素 0 遮挡；③**2.5.7 拖拽替代 / 2.1.1 键盘**：`js/slide-verify.js` 滑块验证新增键盘（←→↑↓、Shift 10px 步进、Home/End、Enter/Space 提交）、点击轨道定位+「确认验证」，`role=slider`+`aria-valuenow/valuetext`、`role=dialog`+`aria-labelledby/describedby`、`aria-live` 状态；键盘与点击路径均端到端通过后端轨迹校验；④**1.3.1/3.3.2/4.1.2 表单标注**：forgot/reset/publish/org-apply 静态 label `for`+控件 `id`；首页/search/orgs 搜索框 `aria-label`；admin 人物对齐输入 `aria-label`；`js/ui.js` 新增 `initA11yRuntime()` 运行时给动态模板「`label.label` 无 `for`」自动配对（`auto-field-N`），并给横向溢出的 `.table-wrap` 设 `tabindex=0 role=region aria-label`；⑤**4.1.2 模态框**：`initModalA11y` 用 `.modal-title/.sv-title` 自动生成 `aria-labelledby`；⑥**4.1.3 状态消息**：`#s-desc` / `#total-text` / `#t-total` 加 `role=status aria-live=polite`；⑦**1.4.12 文本间距 / 2.5.8 目标尺寸**：`.rf-ann-d` 去掉 line-clamp 硬裁切，`.more-link`/`.dash-more`/`.crumbs a`/`.detail-author-name`/`.comment-actions button` 最小 24px | 已推送，**待站长部署**（静态审计 0 项；无头 Edge 验证 320px 无页面级横向溢出、焦点 0 遮挡、滑块键盘/点击通过） |
| `2f5e4eb` | **全站 WCAG 2.1 AA 无障碍改造**（54 文件）：①语义结构：27 个页面 body 后注入 `.skip-link`（跳主内容，键盘聚焦滑入），`<main>` 补 `id="main-content" tabindex="-1"`（admin 用 `#admin-main`）；404/maintenance/pack-preview 顶层容器改 `<main>`，forgot/reset 的 `.auth-panel` 改 `<main>` 且 `.auth-title` 改 `<h1>`，notifications 补内联 sr-only h1；admin/creator/org/user 补 sr-only h1（post/resource 的 h1 由 JS 渲染已有）。②焦点：`css/base.css` 新增 `.skip-link/.sr-only`、全局 `:where(...):focus-visible` 外框兜底、`prefers-reduced-motion` 全局降级。③键盘/ARIA：`js/ui.js` 导航加 `role=search`/`aria-label`、搜索框 aria-label、菜单按钮与用户下拉补 `aria-expanded/aria-controls` 并同步切换。④表单/错误：`js/api.js` toast 容器 `role=status`+`aria-live=polite`、错误 toast `role=alert`、图标 `aria-hidden`；`fieldError()` 生成 `role=alert` 提示并用 `aria-describedby` 关联、`clearFieldError()` 精确清理。⑤表单标注：creator/dm/login/register/org-apply/orgs/publish 等缺标注控件补 aria-label。⑥本地工具：`tools/wcag-audit.php`（可重复运行的静态审计，0 项）、`tools/wcag-fix.php`（幂等批量修复）。资源版本 `3ff0ba4d`→`68974a6d` | 已推送，**待站长部署**（本地审计 0 项 + 无头 Edge 运行时核验通过） |
| `06881c3` | 后台新增「运营看板」（侧栏总览组 `#analytics`）：①新接口 `GET admin/analytics?days=7\|30\|90`（`AdminController::analytics`），返回逐天序列（views / visitors / downloads / users / topics / replies / resources）、区间合计、上一周期合计（环比）、热门资源 TOP10、热门帖子 TOP10、板块活跃排行（新帖+新回复）；浏览统计取自 `view_stats`（`ViewStats::ensureTable()` 幂等建表）；②`admin.html` 新增导航项，`js/admin.js` 新增 `renderAnalytics()`：6+1 张 KPI 卡（含环比 ↑↓ 百分比）、SVG 折线/面积趋势图（7 个指标切换、hover 参考线 + 圆点 + 提示气泡、合计/日均/较上期）、三列 TOP 排行（点击跳详情）；③`css/pages.css` 新增 `.an-*` 样式与 `.mini-btn.active`；资源版本 `3ff0ba4d` | 已推送，**已线上部署**（12-17 13:30 核验） |
| `27922ae` | 修复消息通知与消息中心：①回复/引用回复/点赞回复/资源评论通知链接带 `#floor-N` / `#comment-ID` 锚点，`resource.js` 新增 hash 滚动定位+高亮评论（帖子页沿用 `handleHashJump`）；②`notify_mentions` 增加场景参数（帖子/回复/资源/资源评论），标题改为「在{场景}中 @ 了你」（不再重复用户名）；回复/点赞/关注通知标题与正文去重（如「帖子《标题》有新回复」「帖子《标题》中有人回复了你」「你的回复收到点赞」只留回复摘要、关注通知去掉副文案、点赞主题/资源正文只留《标题》）；③`notify()` 不再把 `[sticker:xxx]` 转成 `[表情]`，`messages.js` 引入 `renderStickerText` 渲染表情图，并兼容旧通知去重用户名前缀；④修复 `css/messages.css` `.msg-quote` 缺 `display:block` 导致引用块与副标题文字重叠遮挡；资源版本 `762fe8d6` | 已推送，**已线上部署**（12-17 13:30 核验 `js/messages.js`、`js/resource.js`） |
| `7b384d6` | 帖子收藏 + 本地浏览历史：新增 `topic_favorites` 表（`ForumController::ensureTopicFavorites()` 幂等建表 + mysql/sqlite schema 同步）；新增 `POST forum/topics/{id}/favorite`（`ForumController::favorite`）；`ForumController::show` 与 `mapTopic` 输出 `favorited`；`GET users/me/favorites?type=topic` 返回收藏帖子列表；`post.js` 帖子操作栏新增「收藏」按钮；`user.js` 个人中心「收藏」拆为「收藏的资源 / 收藏的帖子」子标签，新增「浏览历史」标签（`js/history.js`，localStorage 记录看过的资源/帖子，最多 30 条，含清空/单条移除）；`resource.js`/`post.js` 详情加载时记录浏览；资源版本 `eb580a7a` | 已推送，**已线上部署** |
| `a6e6a8e` | 修复创作中心三个问题：①`js/creator.js` 两处 `confirmDialog` 改传 `{ title, message, confirmText, danger }` 对象，评论删除与批量操作弹窗恢复标题/正文；②内容管理缓存接口真实 `total`（`lastTotal`），批量模式重绘列表时分页不再用估算值导致页数偏少；③批量操作栏新增「转回草稿」按钮（`#cd-batch-draft`）并绑定 `runBatch('draft')`；资源版本 `ea12369b` | 已推送，**已线上部署** |
| `542eee7` | **移除「作品」内容类型，全站内容仅保留资源与帖子**：删除 `creator-edit.html`、`work.html`、`js/creator-edit.js`、`js/work.js`；`CreatorController` 仅保留 `creator/mine/resources`、`creator/mine/topics` 与 `creator/batch`（仅 `resource/topic`，并修复批量转草稿误写不存在的 `published_at`）；移除 `creator/meta`、`creator/mine`、`creator/works` 系列、`creator/user/works` 与 `ensureSchema`；`CreatorDashboardController` 概览/趋势/Top 5 去掉作品；`ViewStats` 去掉 `work`；`Seo.php` sitemap 不再收录 `work.html`；`AdminController` 删除用户不再清理 `creator_works`；两份 schema 删除 `creator_works`；保留上游 P1、体验优化与图片压缩改动；`creator.html`/`js/creator.js` 默认内容 Tab 改为资源并修复首屏/游客态状态初始化顺序；`css/creator.css` 仅保留工作台与 P1 样式；`js/user.js` 移除个人主页「作品」Tab（保留头像压缩）；清理全站作品文案；资源版本 `ea12369b`。若线上曾部署旧版需手动执行 `DROP TABLE IF EXISTS creator_works; DELETE FROM view_stats WHERE target_type='work';` | 已推送，**已线上部署** |
| `9941bfb` | 图片上传前浏览器端压缩：新增 `js/image-compress.js`（按最长边缩放并优先转 WebP，GIF/SVG/小图原样返回），接入评论图片、发布页封面(1200)/横幅(1920)/正文图(1600)、私信图片、用户头像(512)、组织头像(512)/头图(1600)；资源统一版本 `1d6e0ae2` | 已推送，**已线上部署** |
| `26e4f38` | 全站体验优化：搜索页增加搜索历史（localStorage）、热门搜索词、关键词高亮、结果类型分组 Tab；排行榜无数据空状态；发布资源 / 发帖字段级错误提示（输入框标红 + 红字提示 + 滚动定位 + 修改后自动清除，`api.js` 新增 `fieldError/clearFieldError`）；资源统一版本 `dd143fdc` | 已推送，**已线上部署** |
| `f7757ca` | 创作中心工作台 P1：快捷发布去掉「作品」按钮；整体调大字号（侧栏/导航/标题/列表/评论/Top 排行等 +1px）；含 P1 前置提交 `8a066c9`（移动端抽屉+顶部 Tab、草稿/已发布状态胶囊、批量操作 `POST creator/batch`、趋势图 hover 气泡+月环比、概览 Top 5 排行、丰富空状态、评论跳转楼层/删除）；资源统一版本 `de3c6343` | 已推送，**已线上部署** |
| `dc68f64` | **创作中心模块**：后端新增 `app/controllers/CreatorController.php`（`creator/meta`、`creator/works` 列表/详情/新增/编辑（PATCH）/删除、`creator/mine`；新表 `creator_works` 由 `CreatorController::ensureSchema()` 幂等建表并同步 sqlite/mysql schema；本人或管理员/版主可管理，草稿仅作者与管理员可见；标题/摘要/标签/正文校验 + 敏感词过滤；浏览量接入 `ViewStats`（新增 `work` 类型，按访客每日去重）；`Seo.php` sitemap 收录已发布作品；`AdminController` 删除用户时清理其作品）；前端新增 `creator.html`（我的创作：统计/状态筛选/搜索/发布/撤回/删除；作品广场：分类筛选/关键词搜索/最新最热排序/分页）、`creator-edit.html`（标题/分类/标签/摘要/Markdown 正文，工具栏、实时预览、表情包、@ 提及、本地草稿 7 天恢复）、`work.html`（作品展示页 + 作者卡片 + SEO meta）；`js/creator.js`、`js/creator-edit.js`、`js/work.js`、`css/creator.css`；`js/ui.js` 顶栏/用户菜单/移动端/页脚新增创作中心入口；`css/base.css` 窄屏导航收紧与收起搜索框；本地测试数据已清理；`f8d54cd` 刷新资源指纹至 `63ade74d`；**上线后首次请求自动建表，无需手动 SQL** | 已推送，**已线上部署** |
| `7742b09` | 表情包分组改名：`Stickers::ensureTable()` 首次运行一次性将 `stickers.group_name` 为 `gta_trilogy_stickers` 的记录迁移为 `GTA三巨头`（写标记 `stickers.rename_gta_trilogy`）；`Stickers::normalizeGroup()` 同时映射该历史分组名，后续重新导入同一素材包也会归入 `GTA三巨头`；纯 PHP 改动，资源版本不变（`8bc0d690`） | 已推送，**已线上部署** |
| `00f855e` | 通知与私信红点分离：**通知和私信各自独立红点，私信未读不再显示在通知铃铛**；`AuthController::me` 拆分 `unread`（仅系统通知未读，供铃铛）与新增 `dmUnread`（个人私信 + 自己任负责人/管理员且 active 的组织私信未读，复用 `DmController::unreadForUser`）；导航铃铛与新增私信图标 `#nav-dm`（chat 图标，链接 `dm.html`）均由 `.icon-btn-ico` 包裹、红点锚定图标容器（`top:-1px;right:-1px;pointer-events:none`），320–1440 宽下不偏移不溢出；`js/ui.js` 拆 `setNavUnread` / `setNavDmUnread`（共用 `setNavDot`，归零隐藏并同步 `title/aria-label`），`refreshNavUnread` 用序号防过期、登录态每 15s / 回前台 / focus 同步；`dm.js` 标已读完成后再刷新，消息中心/通知/首页工作台标已读后刷新各自红点；同步更新 `私信与关注双账号验证说明.md` 的未读口径；资源版本 `adea21b3` | 已推送，**已线上部署** |
| `aa2c88e` | **论坛回复 + 资源评论支持图片附件**：`replies.images` / `resource_comments.images` 新增 TEXT 列（`bootstrap.php` 的 `ensure_comment_images_columns()` 幂等迁移并同步两份 schema，标记 `db.comment_images_v1`）；`helpers.php` 新增 `comment_image_key_valid/comment_images_parse/comment_images_view/comment_images_from_input/comment_images_encode`（只允许 `images/YYYY-MM/24位随机名.(png\|jpg\|jpeg\|webp\|gif\|avif)`，单条最多 9 张）；`UploadController` 新增 `POST upload/image`（本地存储落 `uploads/images/`，对象存储兜底，≤10MB，按真实图片内容识别类型）；论坛回复与资源评论创建/展示读写 `images`，允许纯图片评论（通知摘要显示 `[图片]`）；举报后台 reply / resource_comment 快照返回并展示被举报图片；前端新增 `js/comment-images.js` 通用组件（按钮多选、Ctrl+V 粘贴、拖拽、最多 9 张/单张 ≤10MB、传 R2 预签名直传/本地回退、预览移除），`post.js` 回复框接入并写入草稿，`resource.js` 评论框接入，`pages.css` 增加 `.comment-images/.rf-reply-images/.comment-img-preview/.ci-*/.report-images` 样式；资源版本 `8bc0d690` | 已推送，**已线上部署**（含自动加列迁移） |
| `6fe680a` | 修复三个问题：①帖子回复引用框 `@用户名` 无法跳转（去掉 `-webkit-box` 行数截断改为普通块高度裁剪、去掉 `<b>` 覆盖、引用内 `.mention-link` 恢复品牌色可点）；②后台举报“被举报内容”/私信摘要显示 `[表情]`（`plain_text()` 新增第三参 `$keepStickers` 保留 `[sticker:xxx]` 原标记并用占位符避开标点清洗；`ReportController::loadTargetsMap()` 5 处传 `true`；`admin.js` 引入 `loadStickers()`/`renderStickersInHtml()` 渲染为表情图并加 `.report-excerpt .sticker-inline` 尺寸限制）；③后台举报类型筛选下拉框文字被裁剪（`.report-toolbar #report-type` 覆盖全局 `.select` 的上下 padding 并设 `line-height:32px`/`font-size:13px`）；资源版本 `e0b544cc` | 已推送，**已线上部署** |
| `7b97e7d` | **表情包功能**：新增 `app/Stickers.php`（`stickers` 表幂等建表 + schema 同步；PNG/JPG/WEBP/GIF/SVG ≤5MB 上传校验；SVG 白名单清洗；文件名生成唯一标识；ZIP 压缩包批量导入 ≤38MB/300 项/自动按压缩包或目录分组；编辑/启停/删除/删文件）与 `app/controllers/StickerController.php`（前台 `GET site/stickers`；后台 `admin/stickers` 列表、`upload`、`import-zip`、`toggle`、`PATCH`、`DELETE`，写操作记审计日志），`api.php` 注册路由并把 `site/stickers` 加入维护模式白名单；后台 `js/admin.js` 素材库新增「表情包」tab（统计/搜索/分组筛选/卡片网格/编辑弹窗/批量导入弹窗支持多选图片或 ZIP 并展示跳过原因），`css/pages.css` 新增 `.stk-*` 与 `.sticker-*` 样式；新增 `js/stickers.js`（加载 `/api/site/stickers` 缓存、`renderStickersInHtml()`/`renderStickerText()` 把 `[sticker:标识]` 替换为站内图片且跳过链接/代码块、通用表情选择面板支持分组/搜索/光标插入）；前台接入：`post.js`（正文/引用/回复渲染 + 回复框按钮）、`resource.js`（说明/更新日志/评论渲染 + 评论框按钮）、`new-topic.js`（编辑器工具栏按钮 + 预览渲染）、`dm.js`（消息气泡渲染 + 输入栏按钮 + 会话预览 `[表情]`）；`helpers.php` 纯文本摘要与 `Auth.php` 通知正文把表情标记替换为 `[表情]`；资源版本 `e4ffe405` | 已推送，**已线上部署** |
| `c82e0f5` | E 批：**18 SEO 补强**（已部署，线上资源版本 `fbc43f08`；**服务端重写未生效，待补 Nginx 规则**）：新增 `app/Seo.php` 统一汇总公开 URL（修正 sitemap 分类 `?category=slug` 与板块 `?board=slug`、补充 `/orgs.html`、帖子 lastmod 用 `last_reply_at`），并提供 IndexNow（Key 校验 + `/<key>.txt` 验证文件路由）与百度普通收录推送；`seo.php` 列表页服务端 meta：资源库/论坛及分类/板块/标签页独立标题描述与 canonical，搜索 `?q=` 输出 `noindex,follow`，分页第 1 页 canonical 去 page 参数、第 2+ 页自指并输出 `rel=prev/next`，首页 canonical 指向根路径；详情页 JSON-LD 补全：帖子（DiscussionForumPosting + 评论数/浏览数/板块 + BreadcrumbList）、资源（DigitalDocument + 封面/版本/许可/关键词 + BreadcrumbList）、组织（Organization + logo/成立时间 + BreadcrumbList）、首页 WebSite+SearchAction；head 补 `og:site_name` 与 twitter 标签、默认分享图 `gta-logo.png`；`.htaccess` 增加列表页重写与 IndexNow 验证文件重写；`SettingsController::seoPush` + `POST admin/seo/push`，后台 SEO 设置新增 `seo.indexnow_key`/`seo.baidu_token` 与推送按钮；`js/ui.js` 新增 `applyPageMeta`，帖子/资源/组织页渲染后同步 description/og/twitter/canonical；资源版本 `16f3ecfc` | 已推送，**已线上部署** |
| `1f10d2d` | F 批：**16 私信增强 + 私信举报**：`messages` 新增 `msg_type/image_key/status/recalled_at` 与 `dm_blocks` 表（幂等建表+补列，schema 同步）；`DmController::send` 支持文字/图片（图片仅限 `images/` 上传键）与双向拉黑校验；`history` 返回最新 50 条 + `hasMore`/`before` 向上翻页及 `blocked/blockedByOther`；新增 `POST dm/recall`（2 分钟内撤回自己的消息，超时/非本人拦截）、`POST dm/block`、`POST dm/unblock`；`formatMessage` 输出 `msgType/imageUrl/status/recallable`，撤回/隐藏消息不返回正文；`ReportController` 扩展 `dm_message`（仅对话参与方且非本人消息，可忽略/隐藏/删除）与 `dm_account`（保存 `target_ref`，后台展示最近 5 条对话摘要，可忽略/警告账号并通知）、同目标待处理举报一并结案；后台举报页支持私信类型与警告按钮；`dm.html/js/css` 新增图片发送按钮与图片气泡、消息悬停撤回/举报操作、加载更早消息、拉黑/取消拉黑与提示条、已撤回/已违规隐藏占位；资源版本 `6d46746b` | 已推送，**已线上部署** |
| `f7bcdf5` | D 批：**17 举报 + 审核队列**：`reports` 新表（幂等建表 + schema 同步）；`ReportController` 提供 `POST reports`（登录提交，预设理由 spam/illegal/porn/abuse/piracy/other + 补充说明、目标存在与可见性校验、不能举报自己、同对象同举报人仅一条待处理、30 次/小时限频）、`GET admin/reports`（状态/类型筛选、目标快照批量查询、各状态计数）、`POST admin/reports/{id}/handle`（ignore/hide/delete，同内容多条待处理举报一并结案，可填处理说明并通知作者/举报人）；前台帖子/回复/资源/资源评论新增举报入口共用 `js/report.js` 弹窗；后台新增侧栏「举报与审核」（待处理/已处理/已忽略/全部 + 类型筛选、处理弹窗、待处理角标），`admin/stats` 增加 `pendingReports`；操作日志记录 `report.*`；资源版本 `addf2efb` | 已推送，**已线上部署** |
| `1ffc4f0` | 组织邀请成员优化：新增 `GET orgs/{slug}/invite-candidates`（负责人/管理员，按用户名部分匹配 + 精确/前缀优先，限频 90/分，返回头像/用户名/角色并标注「已是成员 / 已邀请」）；`js/org.js` 邀请弹窗改为输入即搜下拉（160ms 防抖 + 请求序号防乱序 + 本地缓存、键盘 ↑↓/Enter 选择、Esc 关闭下拉），仍兼容完整用户名直接提交与唯一模糊匹配自动识别，多匹配提示从下拉选择；`css/pages.css` 新增 `.invite-user-*` 样式；资源版本 `21837a9f` | 已推送，**已线上部署** |
| `5c338da` | G 批：**21 帖子阅读体验**：楼层锚点 `#floor-N`（点击楼层号复制本楼链接并高亮定位、URL hash 直达、跳楼输入框）、只看楼主（引用上下文仍按全量回复还原）、正序/倒序切换，提交/删除/点赞后状态保持；**19 后台日志与审计**：`admin/logs` 支持关键词/动作前缀/操作者/起止日期筛选，新增 `GET admin/logs/php`（只读 `storage/logs` 下 `php-error.log` / `app-YYYY-MM.log` 尾部，默认 32KB、最大 200KB，不暴露服务器绝对路径），后台「操作日志」改为「日志与审计」双 tab；**20 组织深化**：`org_announcements` 新表（幂等建表+schema 同步），组织公告列表/发布/编辑/置顶/删除接口（owner/admin/editor，敏感词过滤），发布公告通知有效成员与关注者（排除作者、上限 500），成员新增 `editor` 编辑角色（可管公告与发布，不可改资料/成员），组织主页新增「公告」tab、概览聚合展示最新公告与发布入口；资源版本 `17f3444e` | 已推送，**已线上部署** |
| `23d1709` | 资源页可信度 C 批：`resources` 新增 `file_sha256`/`changelog`/`mirror_urls` 列（`ensure_resource_meta_columns()` 一次性迁移，schema 同步）；发布页新增更新日志与备用下载链接字段，`js/sha256.js` 计算 SHA-256（≤64MB 走 WebCrypto，大文件 4MB 分块增量实现），本地存储模式服务端 `hash_file` 覆盖；`ResourceController` 新增校验/保存/输出（map 带 `sha256`/`changelog`/`mirrorUrls`），作者编辑与后台资源编辑均可维护；详情页新增「更新日志」区块、下载侧栏 SHA-256（带复制）与备用下载链接；已合并 `d8133f7` 侧栏修复；资源版本 `e48dcbff` | 已推送，**已线上部署** |
| `d8133f7` | 资源详情页右侧栏修复：原 `.download-box` 单独 `position:sticky`，滚动时吸顶的下载框会盖住下方发布者卡片导致作者名/按钮不可见不可点；改为 `aside.detail-aside` 整栏吸顶（仅 `min-width:1021px` 且 `min-height:760px` 生效，矮屏/移动端退回普通文档流），`.download-box` 取消 sticky；发布者卡片拆 `.detail-author-row/info/name/sub/actions`，长组织名/用户名 `overflow-wrap:anywhere` 换行、按钮允许换行不裁切；`js/resource.js` 渲染结构同步，其余为资源指纹刷新（`6c3752c1`） | 已推送，**已线上部署** |
| `6ea0272` | 上传白名单同步为 `zip,rar,7z,exe`：`Settings.php` 默认 `upload.ext`、`helpers.php` `allowed_upload_ext()` 兜底、`ResourceController::EXT_WHITELIST` 同步；`publish.js` 按 `/api/upload/storage` 返回的 `ext` 动态设置 `file-input` accept、更新拖拽区提示并做扩展名校验；`ResourceController::stream_file` 与 `AdminController::resourceFile` MIME 表补 `7z`/`exe`；`publish.html`/`help.html` 文案更新；资源版本 `6411ef9b` | 已推送，**已线上部署** |
| `20cf163` | 后台资源文件嗅探：新增 `app/FileSniffer.php`（魔数识别真实类型、扩展名一致性、PNG/JPEG/GIF/WebP/BMP 结构与尾部附加数据、PDF 脚本/内嵌/Launch、SVG 脚本；全文件特征扫描内嵌 PE/ELF/ZIP/RAR/7Z/PHP；大文件扫前 8MB+后 1MB 并标注未全量；R2 文件用预签名 URL + HTTP Range 读取，结果缓存 `storage/cache/probe_*.json` 1 天）；新增 `GET admin/resources/{id}/probe`（`AdminController::resourceProbe`，require_staff）；`admin.js` 资源编辑弹窗新增嗅探结果卡片（风险徽章/声明 vs 真实类型/证据列表）；`bootstrap.php` 引入 FileSniffer；`pages.css` 新增 `.res-probe*` 样式；资源版本 `93367703` | 已推送，**已线上部署** |
| `ae90961` | @ 提及修复：`resource.js` 评论框接入 `attachMention(#comment-text)`（提交后重建并销毁旧实例）；`api.js` 新增 `linkifyMentions()` / `linkifyMentionsHtml()`，把 `@用户名` 渲染为 `<a class="mention-link" href="user.html?u=...">`，应用于帖子正文、帖子回复、引用内容、资源详细说明、资源评论、发帖/发布预览与后台资源正文预览；`Auth.php` `notify_mentions` 改为 `LOWER(username)` 大小写不敏感匹配；`ForumController::reply` 与 `ResourceController::commentCreate` 不再跳过楼主/被回复者/资源作者，显式 @ 一定进「@我的」通知；`mention.js` 支持全角 ＠、接口失败显示具体错误；`pages.css` 新增 `.mention-link` 样式并将 `.mention-menu` 提到 z-index 3000；资源版本 `92384549` | 已推送，**已线上部署** |
| `b200ef0` | B 批次前端统一：`ui.js` 新增 `initModalA11y()`（MutationObserver 监听弹窗，焦点陷阱 + Esc 关闭（点击 data-x/data-close/.sv-cancel/data-ok）+ 关闭后焦点归还 + role=dialog/aria-modal，覆盖 `.modal-mask` 与 `.slide-verify-mask`）；`api.js` 请求 20s 超时、GET 遇网络错误/502/503/504 自动重试一次（维护模式 503 不重试）、统一离线/超时/5xx/429 文案；`home.js` 与 `orgs.js` 增加首屏骨架；`base.css` 补 `--ink-line` 等手工感令牌兜底（handmade 未加载也不缺变量）；`ui.js`/`org.js`/`admin.js` 图片补 lazy/decoding；CSS 变量审计仅剩运行时注入/自带 fallback 变量；资源版本 `2e053d8a` | 已推送，**已线上部署** |
| `f8fdadb` | 后台内容管理资源编辑弹窗增强：`AdminController::resources()` 返回 `fileType`/`coverImage`/`bannerImage`；新增 `GET admin/resources/{id}/file`（`AdminController::resourceFile`，`require_staff`，跳过积分/人机验证、不计下载数，`?inline=1` 仅安全类型内联预览，SVG/HTML 等强制附件）；`admin.js` 弹窗展示用户上传文件（图片/视频/音频预览 + 查看/下载按钮）、外链可点击、封面/横幅缩略图、详细说明 Markdown 渲染预览；`fieldBox` 新增 `html` 字段类型；`pages.css` 新增 `.res-*` 样式；资源版本 `588a1139` | 已推送，**已线上部署** |
| `b10e190` | @ 提及修复：`mention.js` 允许只输入 `@` 就弹出候选（后端 `users/search` q 为空返回最近登录活跃用户，最多 8 条）；发布资源页 `publish.js` 接入 `attachMention(#md-input)`，`ResourceController::create` 写入 `notify_mentions`；放宽 `@` 前边界（中文紧邻 `@` 也可触发/通知，`Auth.php` notify_mentions 同步）；资源版本 `09be0284` | 已推送，**已线上部署** |
| `3364821` | 修复发布页封面/横幅/Markdown 配图上传失败与预览裂图（含后续提交修复 `/api/image` 的 `key` 参数读取：`$p['key']` 恒为空，改为 `s_inp('key')`）：`Storage::makeKey($ext,'images')` 会带 `files/` 前缀导致 key 为 `files/images/...`，被 `/api/image` 与封面格式校验拒绝；新增 `Storage::makeImageKey()` 固定生成 `images/年-月/随机名.ext`，`Storage::isImageKey()` 兼容历史 `{prefix}/images/` 键；`UploadController::imageUrl()` 去掉 rawurlencode（`apiUrl()` 会再编码一次导致双重编码裂图）；`Storage::isRemoteKey()` 识别图片键便于远程删除 | 已推送，**已线上部署** |
| `36ae7e8` | 批次 A：发帖/回复草稿自动保存（`new-topic.js`/`post.js`，按账号/主题分键存 `localStorage`，7 天过期，恢复提示与清空、发布/回复成功清除）；`@` 提及自动补全（新增 `js/mention.js`，光标镜像定位 + 防抖 + 缓存 + 键盘↑↓/Enter/Tab/Esc + IME 处理；新增 `GET users/search` 登录接口，限频 60/分、最多 8 条、排除自己，复用 LIKE 转义）；`css/pages.css` 增加 `.mention-menu`/`.draft-note`；资源版本 `88f4d166` | 已推送，**已线上部署** |
| `96dae04` | 优化批次 8/9：`helpers.php` 新增 `json_cache_out()`（ETag + Cache-Control + If-None-Match 返回 304）；`site/meta` 30s、`site/announcements` 60s、`site/overview` 30s、`site/leaderboard` 60s 公开缓存，维护模式返回 `no-store`；`bootstrap.php` 新增 `ensure_db_indexes()`（`settings.db.indexes_v1` 一次性迁移，补 `topics(board_id,status)`/`topics(user_id,status)`/`replies(topic_id,floor)`/`resource_comments(resource_id,status,created_at)`/`resources(status,created_at)`/`resources(status,category_id)`/`downloads(user_id,resource_id)` 索引）；`schema.mysql.sql`、`schema.sqlite.sql` 同步补索引 | 已推送，**已线上部署** |
| `266aae2` | 组织账号支持关注/私信：新增 `app/Accounts.php` 统一账号抽象（`user`/`org`、`u:<id>`/`o:<id>`、`org:slug` 引用、`available`、`controlledBy`）；`org_follows` 表与 `Orgs::follow/unfollow/isFollowing/followerCount/followerList`；`messages` 加 `sender_type/receiver_type/actor_id` 迁移，`DmController` 重写支持 `as=org:slug` 身份（owner/admin 校验）、组织收件、未读合并、`accountRef` 会话去重、`searchAccounts` 混合搜索（个人 + active 组织）；新增接口 `orgs/{slug}/follow`、`orgs/{slug}/followers`、`dm/search`、`dm/accounts`（保留旧 `dm/users`）；未读 `auth/me` 合并管理中组织；`js/dm.js` 组织会话/身份切换/搜索混排高亮、`js/org.js` 关注按钮与私信入口、`js/user.js` 关注/粉丝列表支持组织项；`私信与关注双账号验证说明.md` | 已推送，**已线上部署**（含自动建表/加列迁移） |
| `dc3f5ad` | 私信搜索框优化：新增登录接口 `GET dm/users`（用户名部分匹配、大小写不敏感、`@` 前缀、精确/前缀优先、LIKE 通配符转义、排除自己/封禁、限 10 人）；`js/dm.js` 本地会话即时筛选 + 远端 200ms 防抖 + 序号防乱序 + 缓存；结果分组/关键词高亮/角色简介、↑↓ 选择 / Enter 打开 / Esc 或清除按钮恢复；空结果区分未找到 / 自己 / 接口失败并可重试，搜索失败或无效用户名不再破坏当前会话；新会话未发消息时在列表临时显示选中行；资源版本 `0eda6af0` | 已推送，**已线上部署** |
| `ca7d2d7` | 私信页视觉改版：页头说明/通知入口；左栏搜索 + 最近会话（时间、未读态、空态）；聊天气泡按天分隔、同人 10 分钟内共用头像与时间，修复历史消息头像显示问号；手机端选中会话自动定位聊天并支持返回列表，字数将满提示；仅 `dm.html` / `css/dm.css` / `js/dm.js` 行为改动，其余为指纹刷新；资源版本 `dc357be7` | 已推送，**已线上部署** |
| `a5d2074` | 优化批次 1/2/5/6/7：删除 `check.php`/`ping.php`/`storage-test.html`/`reset-demo.php`；`seo.php` 非管理员维护期返回 503；论坛板块计数分组查询、帖子列表/回复点赞批量查询消除 N+1；新增 `app/Search.php`（MySQL ngram 全文索引 + LIKE 回退）接入全站搜索/帖子列表/资源列表，`schema.mysql.sql` 补 `ft_resources`/`ft_topics`；`ViewStats`/`DownloadStats` 低频清理 90 天前记录；`FileController` 拒绝编辑清单补旧诊断文件 | 已推送，**已线上部署** |
| `b7dad4b` | 帖子与资源浏览量去重：新增 `app/ViewStats.php`（`view_stats` 表，同一访客每天最多计一次，登录按账号/游客按 IP 摘要，作者本人浏览不计）；`ForumController::show`、`ResourceController::show` 命中首次才 +1；删除资源/帖子/用户时清理对应去重记录 | 已推送，**已线上部署** |
| `a93c993` | 后台发布人选择器支持组织署名：搜索框混排用户与已认证组织，选组织后二级选择成员作为实际发布人；资源/帖子新建与编辑均写入 `org_id` 并校验组织已认证 + 发布人为成员；后台列表/帖子详情返回并展示组织信息 | 已推送，**已线上部署** |
| `bdc8e95` | 后台内容管理发布人选择器：资源编辑/帖子编辑/新建帖子的「作者 ID」数字框改为可搜索用户名选择器（复用 `/api/admin/users`）；资源更换发布人时事务内同步双方 `resource_count`；CSS 增加 `.user-picker` | 已推送，**已线上部署** |
| `c304e6e` | 私信 history 接口改用 `s_inp('with')` / `i_inp('page')` 取 query 参数（`$p` 只含路由占位参数） | 已推送，**已线上部署** |
| `d544192` | 私信会话列表改 PHP 分组（规避 MySQL `ONLY_FULL_GROUP_BY`）；`css/dm.css` 变量修正为项目规范 `--surface/--text/--border/--brand` | 已推送，**已线上部署** |
| `825a540` | 新增站内私信进阶版：`DmController`（send/conversations/history/read/unread）+ `messages` 表 + `dm.html/js/css`；顶部未读红点合并私信；个人页/下拉菜单加入口 | 已推送，**已线上部署** |
| `9243b54` | VCS 庆典包删除确认文案更新为「记录与存储桶文件一并清除」 | 已推送，**已线上部署** |
| `3794b3a` | VCS 庆典包删除时先 `Storage::deleteByPath()` 清理 R2/本地对象，再删 DB 记录 | 已推送，**已线上部署** |
| `17defae` | 背景包卡片悬浮交互：拆分背景裁切层 / 人物层，hover 时人物可向顶部与左右越界（底边固定不向下溢出）并置于暗角之上，暗角完整连续；同步 `js/packcard.js` 图层结构、`pack-preview.html` 演示数据与 `背景包与卡片说明.md`；资源版本 `a54b745d` | 已推送，**已线上部署** |
| `7a66ce0` | 后台组织管理新增「编辑」：可修改组织名称/类型/简介/详情/公告/官网/所在地/联系方式/成立年份/标签/主色，接口沿用前台组织编辑校验；资源版本 `4e60717b` | 已推送，**已线上部署** |
| `75e7be1` | 资源直传单文件上限放开到 4096MB（4GB）：`app/controllers/SettingsController.php` 校验 `[1,4096]`；`js/admin.js` 更新上限与签名 TTL 提示；资源版本 `3343cbfe` | 已推送，**已线上部署 + 后台设置** |
| `41143c2` | 维护页改版为「网站建设中」测试公告；`app/Settings.php` 旧默认维护文案自动迁移；`api.php` 兜底文案；`js/admin.js` 文案；版本 `2cdce973` | 已推送；线上维护页文案（已生效的是默认值或已部署） |
| `6109e4c` | VCS 捐赠区：微信收款码换成方形微信赞赏码，文案同步改「微信赞赏码」 | 已推送 |
| `a14038f` | VCS 下载页新增捐赠支持区（版本 A 文案，支付宝/微信二维码常驻） | 已推送 |
| `b10f336` | VCS 极简黑底页新增两个外链：modx 资源站下载、加入 QQ 交流群 | 已推送 |

更早的防刷改动（`b3f7d1e9` 一带）：资源下载限频、VCS 下载滑块拼图验证 + IP 限频、预签名 TTL 统一 600 秒、`RateLimit` 表与 `rate_limits` schema。

## 4. 待办（按优先级）

1. **关闭主站维护模式（待站长操作）**：12-17 13:30 复核线上仍 `maintenance.enabled=true`、文案仍是测试公告；到后台「设置 → 进阶」关闭「维护模式」并保存 → 清 CDN 缓存 → 无痕窗口确认不再跳 `maintenance.html`。注册开关 `flags.register=false` 是否重新开放另行确认。
2. 线上旧诊断文件（`check.php`、`ping.php`、`storage-test.html`、`reset-demo.php`）仓库已删，但部署只覆盖不删除；如线上仍能通过 URL 打开，需在宝塔手动删除。
3. 原待办（4GB 上限/签名 TTL 设置、敏感词词库、163 SMTP、维护模式关闭、凭据轮换、COS 缺失资源确认等）站长 12-17 确认已处理；运营看板 `06881c3`、通知修复 `27922ae` 已上线复核通过。
4. 创作中心后续可选功能（P2：作品点赞收藏、等级权益、积分明细、系列合集、定时发布/置顶、创作周报等）按需再排期。
5. **待部署与验收（站长操作）**：最新已推送（下拉滚动条修正，资源版本 `74703f67`）+ 自定义下拉组件（资源版本 `57f83653`）+ `004aa63`（全站下拉组件收起态样式统一，资源版本 `9e01f4b1`）+ `c54955b`（后台侧栏信息架构与界面重做，资源版本 `a886d3db`）+ `317aa60`（后台回复/私信/上传文件管理）+ `cf23e46`（后台移动端重做）+ `622d2c3`（后台补齐）+ `66ca4db`（前台 WCAG 2.2）+ `2f5e4eb`（前台 WCAG 2.1），到后台「立即部署」并清 CDN 缓存。上线后建议用 axe DevTools / 键盘 Tab 复验：Tab 首项应为「跳转到主内容」、焦点框清晰、toast 可被读屏播报、表单错误有 role=alert；后台建议逐版块键盘走查标签页（←→）、筛选控件与弹窗；手机版后台在真机复核顶部栏抽屉（菜单开合/Esc/焦点）、卡片列表勾选与批量操作、底部保存条与底部弹窗键盘输入不被遮挡（iOS Safari 100dvh 与 safe-area）；下拉组件复核：用户菜单/移动导航展开收起箭头与光环、原生 select 箭头在明暗主题及各主题皮肤下不被抹掉、禁用项不可点、320px 下拉不溢出视口。
6. **本地自动推送 hook 已启用**（`.git/hooks/post-commit`，不入库）：每次在 `main` 上 `git commit` 后自动 `git push origin main`（强制走 127.0.0.1:7890 代理 + `GIT_SSL_NO_VERIFY`），日志 `.git/auto-push.log`；非 main 分支只记录不推送；推送失败会记日志需手动处理。**注意：hook 不入库，换机需重装**。
7. **WCAG 本地工具（tools/，不入库）**：`php tools/wcag-audit.php` 静态审计（当前 0 项，`--json` 输出结构化）；`php tools/wcag-fix.php --dry-run` 预览批量修复、`php tools/wcag-fix.php` 实际写入（幂等、保持 CRLF）。改样式后仍需跑 `app/AssetStamp.php` 刷指纹。
8. **WCAG 2.2 待人工/辅助工具复核项**：部署后建议用 axe DevTools、NVDA/VoiceOver 复核：屏幕阅读器播报（dialog 名称、滑块 `aria-valuenow`、状态消息）、完整键盘走查（Tab/Shift+Tab、Esc 关窗、方向键）、1.4.11 非文本对比度（输入框边框、浅色主题/自定义主题下的对比度）、浏览器 200%/400% 缩放、移动端触控目标；本地 `.workbuddy/tools/wcag22-audit.mjs` 可复测 320px 重排/目标尺寸/焦点遮挡；后台移动端重点复核真机 320/390/768 宽下的导航抽屉、卡片表格、底部弹窗与文件编辑页（本地演示环境在线文件编辑开关关闭，文件树展开态未实测）。
9. **后台新管理模块复核（上线后）**：①「回复与评论」逐项验证帖子回复 / 资源评论的含图内容、隐藏→恢复、删除后计数（主题回复数 / 资源评论数与评分）与图片引用释放；②「私信管理」仅 admin 可见，确认会话搜索、对话弹窗图片消息、隐藏后前台不展示正文；③「上传文件」连接真实对象存储后点「刷新清单」核对列举、筛选、预览/下载与未引用文件删除；删除仅对无使用中引用的文件开放，引用中的文件需先在来源内容移除引用。

## 5. 关键实现与坑

### Nginx 伪静态规则（备查）
> 12-16 站长已在宝塔 `gtamodchs.cn` 站点伪静态粘贴规则并验证成功（源站为 Nginx 时 `.htaccess` 不生效）。Nginx 下正则含 `{}` 必须加双引号（如 `rewrite "^/([A-Za-z0-9-]{8,128})\.txt$" ...`），否则 nginx -t 会报 `directive "rewrite" is not terminated by ";"` / `} unexpected`。规则映射：
- `/sitemap.xml` → `/seo.php?type=sitemap`
- `/robots.txt` → `/seo.php?type=robots`
- `/resource.html?id=N` → `/seo.php?type=render&file=resource.html&id=N`
- `/post.html?id=N` → `/seo.php?type=render&file=post.html&id=N`
- `/org.html?o=slug` → `/seo.php?type=render&file=org.html&slug=slug`
- `/resources.html` → `/seo.php?type=render&file=resources.html`（保留 query）
- `/forum.html` → `/seo.php?type=render&file=forum.html`（保留 query）
- `/<8-128位字母数字短横线>.txt` → `/seo.php?type=indexnow-key&k=$1`（IndexNow 用，需放在 `robots.txt` 规则之后）
- 主动推送：后台 → 设置 → SEO 填 `IndexNow Key`、`百度普通收录 Token` 并保存，再点「提交 URL 到搜索引擎」（IndexNow 需先让 `/<key>.txt` 可访问）。

### 维护模式
- 入口：`maintenance.html`（读 `api.php?p=site/meta` 的 `maintenance.message` 填文案，读不到就用默认文案）
- API 拦截：`api.php` 第 61-84 行：维护开启时除 `site/meta`、`site/icons`、`site/backgrounds`、`site/asset`、`vcs/*`、`auth/*`、`admin/*`、`install/*` 外，非 admin/moderator 返回 503 + `maintenance:true`
- 前端跳转：`js/ui.js` `initLayout()`（约 868 行）：`site/meta` 返回维护开启且 `!isStaff(me)` → `location.replace('maintenance.html')`
- 后台设置项在 `js/admin.js` 的「进阶」tab：`maintenance.enabled` / `maintenance.message`
- 默认文案与旧库迁移在 `app/Settings.php`（旧默认「站点正在升级维护，预计很快恢复。」会被当成未自定义替换为新测试公告）

### 图片对象键与签名地址（坑）
- 图片键必须是 `images/...`，**不能**用 `Storage::makeKey($ext,'images')`（会拼上 `storage.prefix` 变成 `files/images/...`）；要用 `Storage::makeImageKey($ext)`
- `imageUrl()` 传给 `apiUrl()` 的 query 值必须是未编码原始 key；`apiUrl()` 内部统一 `rawurlencode`，预先编码会双重编码导致 `/api/image` 404/403、图片裂图
- `/api/image` 只放行 `Storage::isImageKey()`（`images/` 或历史 `{prefix}/images/`）；`Storage::isRemoteKey()` 已包含图片键

### 发帖草稿与 @ 提及（前端）
- 草稿键：`nebula.draft.topic.<username>`（标题/正文/板块/组织，发布成功清空）、`nebula.draft.reply.<topicId>.<username>`（发送成功清空）；7 天过期，恢复时在表单顶部显示提示与「清空草稿」
- `@` 补全：`js/mention.js` `attachMention(textarea)` 挂在发帖正文 `#content`、帖子回复框 `#reply-content`、资源评论框 `#comment-text` 与发布资源说明 `#md-input`；只输入 `@` 也会弹出候选；接口 `GET users/search?q=`；正文/回复/评论里的 `@用户名` 经 `linkifyMentions/Html` 渲染成 `.mention-link` 跳用户主页（`UserController::search`，需登录，`RateLimit` 60 次/分钟，返回 id/username/avatar/role，最多 8 条，排除自己）
- 后端 `notify_mentions` 仍负责解析正文并通知，前端只做输入辅助

### 公开接口 JSON 缓存（`helpers.php` `json_cache_out`）
- `site/meta`（max-age 30）、`site/announcements`（60）、`site/overview`（30）、`site/leaderboard`（60）返回 `ETag` + `Cache-Control: public, max-age=N`，支持 `If-None-Match` 304
- 维护模式下这些接口改为 `Cache-Control: no-store` + `json_out`，避免管理员请求的 200 元信息被缓存后发给普通访客；改后台设置后最多 30~60 秒生效（或清 CDN）
- 登录态与响应体无关，未做 `private`/`Vary: Cookie`

### 复合索引迁移（`bootstrap.php` `ensure_db_indexes`）
- 一次性迁移：`settings.db.indexes_v1=1` 后跳过；老库首次请求 API 时自动检查并 `ADD INDEX`，失败只记 `app_log` 不阻断
- 补齐：`topics(board_id,status)`、`topics(user_id,status)`、`replies(topic_id,floor)`、`resource_comments(resource_id,status,created_at)`、`resources(status,created_at)`、`resources(status,category_id)`、`downloads(user_id,resource_id)`；`notifications(user_id,is_read)` 原 schema 已有
- 新库安装由 `schema.mysql.sql` / `schema.sqlite.sql` 直接建好，无需再迁移

### 搜索全文索引（`app/Search.php`）
- MySQL 下首次搜索时自动检查/创建 ngram 全文索引：`resources(title, summary, tags)` 的 `ft_resources`、`topics(title, content)` 的 `ft_topics`；`ALTER TABLE ... WITH PARSER ngram` 需要 MySQL 5.7.6+（MariaDB/旧版本会失败）
- 建索引失败会写 `settings.search.fulltext=0` 并永久回退 `LIKE`，搜索功能不受影响；关键词长度 < 2 也走 `LIKE`
- 全站搜索（`SiteController::search`）、帖子列表 `q`、资源列表 `q` 三处接入；SQLite 直接走 `LIKE`

### 浏览量 / 下载量统计表
- `view_stats`（`app/ViewStats.php`，帖子+资源浏览去重）与 `download_stats`（`app/DownloadStats.php`）每 200 次命中随机触发一次清理，删除 90 天前的去重记录；`rate_limits` 自身按 3 天清理

### 上传 / 对象存储
- `UploadController::sign`：登录用户 + `throttle` 30 次/分钟，生成对象键与预签名 PUT；`scope=image` 仅图片，走 `images/` 前缀；先 `upload/storage` 判断 `driver` 是否 `s3`
- 文件大小上限 `upload.max_mb`（Settings，存 MB，后台可配）；`SettingsController::save` 范围校验现在 `[1,4096]`；`js/publish.js` 用 `storageMode.maxMb` 做前端校验，`uploadToStorage()` 用 `XHR.send(file)` 直接 PUT（浏览器流式，不占内存）
- 上传签名 TTL：`Storage::config()['ttl']` = `min(3600, max(60, storage.presign_ttl))`；下载 `presignGet` 上限 900，实际资源下载 600；图片 `/api/image` 也 600
- 图片地址：`UploadController::imageUrl` → 远程且 `images/` 前缀走 `/api/image?key=...`（仅允许 `images/`，禁止穿越）
- 本地存储模式：文件经 PHP 上传落 `uploads/`，受 php.ini（现 50M）限制；R2 直传模式不受
- R2 注意事项：桶私有、CORS 要放行 gtamodchs.cn / www / vcs 域名与方法 GET/PUT/HEAD/POST，暴露 ETag/x-amz-request-id；浏览器 `xhr.onerror` 无 HTTP 状态码时先查 CORS/网络；R2 不支持路径风格，`storage.path_style=0`

### VCS 页面 / 下载
- `page.php` 负责 VCS 页面注入（`page_vcs_enhance` 等），模板 `gtavcs20th-teaser.html`，图片 `assets/vcs/*`（banner、支付宝/微信赞赏码）；改这里别动 VCS 区之外的逻辑
- VCS 下载：`VcsController::download` 校验滑块验证凭证（5 分钟有效、绑定 IP），再按 IP 限频（约 3 次/分、20 次/天）
- VCS 页面路径/域名：`vcs.gtamodchs.cn`；证书用宝塔 Let's Encrypt + Cdnfly 上传证书并绑定站点（具体 cert/site id 记在历史对话：cert `70728`、site `110289`；以面板现状为准）
- VCS 附加链接：`https://gtamodx.com/mods/YrFHAgZ9hc4D`（modx 资源站下载）、`https://qm.qq.com/q/O6HewoXC8i`（加入 QQ 交流群）

### 防刷 / 限流
- `app/RateLimit.php` + `rate_limits` 表（SQLite / MySQL schema 都已加），`app/bootstrap.php` 已加载
- 资源下载：`ResourceController` 每登录用户每小时 30 次（超限 429）
- VCS 下载限流见上；这些限流依赖 CDN 传回的真实 IP（`CDN-forwarded IP` 需留意）

### 改静态资源的规矩
- 改 `css/*.css`、`js/*.js` 后要更新 HTML/JS 内的 `?v=` 版本。线上部署会自动跑 `php app/AssetStamp.php`；本地无 PHP CLI 时可用 Python 复刻算法（收集 `css/*.css`、`js/*.js`、`appearance.php`，按 basename + 去 `?v=` 后内容 md5 汇总，取 8 位 hex，再替换 HTML 的 href/src 与 JS 的本地模块 import）
- `app/AssetStamp.php` 的写回会保留原文件 CRLF/LF 行尾；编辑本仓库文件时注意别把整个文件行尾翻掉造成大 diff
- 改完 HTML/JS 上线后记得清 CDN 缓存，否则访客仍拿旧版本
- **本机 PHP CLI**：`C:\Users\Lzh10\.workbuddy\binaries\php\php.exe`（不在 PATH），可直接跑 `php app/AssetStamp.php` / `php tools/wcag-audit.php`
- **自定义下拉组件**：`js/select.js` 由 `js/ui.js` 静态 import 并自动初始化，全站原生 select 渐进增强；新增/改动该文件后照常跑 AssetStamp 刷新版本号即可（import 里的 `?v=` 会自动更新），页面 JS 无需任何改动。个别 select 若要保留原生弹层，加 `data-native-select` 或 `class="native-select"`；`dm-identity-select`、`mini-select` 已内置排除

### 发帖敏感词
- 解析：`app/helpers.php` 的 `sensitive_filter()`：`preg_split('/[\r\n,，、|]+/')`，`trim`，UTF-8 校验，`mb_stripos` 不区分大小写子串匹配
- 两种动作：`block` 直接拒绝（提示“内容包含不允许的词语（首字**）”）；`replace` 用等长 `*` 替换
- 覆盖：发帖标题/正文、回复、资源投稿标题/简介/正文、资源评论（`ForumController`、`ResourceController`）

## 6. 文件地图（常改的）

- `api.php`：API 路由 + 维护模式拦截
- `app/Settings.php`：全部设置默认值（`upload.max_mb` 默认 500、`storage.presign_ttl` 默认 900/上限 3600、`maintenance.*`、`smtp.*`、`sensitive.*`）
- `app/controllers/SettingsController.php`：设置读取/保存/范围校验（最常改的上限校验在这里）、测试邮件 `testMail`
- `app/controllers/UploadController.php`：直传签名 + `/api/image`
- `app/Storage.php`：S3/R2 兼容客户端、预签名
- `app/controllers/ResourceController.php`：资源 CRUD、下载、本地上传兜底
- `app/controllers/VcsController.php`：VCS 页面/下载/滑块验证
- `app/RateLimit.php`、`app/schema.sqlite.sql`、`app/schema.mysql.sql`
- `js/publish.js`（资源发布直传）、`js/admin.js`（后台设置字段与布局，约 3250 行起是 SETTING_TABS）、`js/ui.js`（布局 + 维护跳转；通知铃铛 `#nav-bell` 与私信图标 `#nav-dm` 各自红点，由 `setNavUnread` / `setNavDmUnread` / `refreshNavUnread` 维护，红点锚定 `.icon-btn-ico`；`auth/me.unread` 仅通知、`dmUnread` 仅私信）
- `js/resource.js` / `resource.html` / `css/pages.css`：资源详情页；右侧栏 `.detail-aside` 整体吸顶（宽 ≥1021 且高 ≥760 才启用），发布者卡片 `.detail-author` 长名称自动换行
- `dm.html` / `css/dm.css` / `js/dm.js`：站内私信页（会话列表 + 聊天气泡 + 搜索框，接口 `dm/*`、`dm/users` 与 `dm/search`、`dm/accounts` 在 `app/controllers/DmController.php`）
- `app/Accounts.php`：个人/组织双账号抽象（类型、引用解析、公开字段、可用状态、管理权限），`app/Messages.php` 的关注/粉丝计数与列表也合并 active 组织（`org_follows` 表由 `app/Orgs.php` 建表与维护）
- `私信与关注双账号验证说明.md`：组织/个人账号在关注、私信、权限与异常边界上的口径与验证清单
- 协作规则：`AGENTS.md` 第 8 条（2026-12-16 站长设置）——前台界面 / 交互体验类同类修改验证通过并刷新指纹后直接提交推送 `origin main`，不再询问；凭据、配置、库结构、破坏性改动仍需先确认
- `page.php`、`maintenance.html`、`assets/vcs/*`
- `app/Mailer.php`（socket SMTP 客户端，AUTH LOGIN，支持 SSL 465 / STARTTLS 587 / 明文 25）

## 7. 本机环境备忘

- 本机没有 PHP CLI / composer；PHP 语法只能靠线上或人工核对；JS 用 `node --input-type=module --check < js/file.js` 可查语法
- 本机 Chrome 在 `C:\Program Files\Google\Chrome\Application\chrome.exe`，可无头截图静态页验证排版
- Git 推送如报 `schannel: CRYPT_E_NO_REVOCATION_CHECK`，用 `GIT_SSL_NO_VERIFY=true git push origin main`（本次已验证可用）；GitHub 访问需直连或正确代理
- 历史对话环境变量里出现过一些本地代理/MCP token，不要写进文件，也不要复述

## 8. 站外工作记录（2026-12-16~17，不属于本站仓库）

- **图标/Logo 素材**（工作区根目录）：`gtamod-icon-cn.png` / `gtamod-icon-chs.png`（1052×1010，紫粉渐变+棕榈叶+柔光双枪，白色 n=3 超椭圆 `|x|³+|y|³=1` 边框，下方手写体署名）；另有 `-crisp`（锐利字）、`-inner80` / `-text70` / `-both`、`-guns-only` / `-guns-nobottom` / `-guns-smallbottom` 等实验变体。
- **GTA 片头 Logo 工具**（`D:\Work Buddy\2026-12-11-21-26-49\gta-intro-tool\`）：Python + tkinter GUI，PyInstaller 单文件 exe（内置 ffmpeg）；分发副本 `GTAmod-LOGO动画修改工具.exe`（`GTA片头工具.exe` 是同内容旧名副本）。自动探测原 `movies/Logo.mpg` 分辨率/fps/音轨，生成 3 秒追加片段（时长/淡入淡出/缩放/高度/偏移可调），支持 GTA III / VC / SA（`Logo.mpg`）与 VCS 20 周年版（同时处理 `LogoW.mpg`）；安装前备份到 `movies/_gtamod_backup/`；中文目录用 ASCII 临时路径中转；安装已去掉生成 `START_GAME.bat` 的功能。
- **本机 VCS 片头改动**：`D:\GTA Vice City Stories 20th Anniversary Edition\Movies` 与 `D:\GTA VCS20th快速修复版（64位）\Movies` 曾用上述工具改片头，原文件备份在各自 `_gtamod_backup/`；VCS 20 周年版有防盗版启动器，改文件后启动器报 F02 文件校验失败，需直接运行 `gta_vcs.exe`（目录里遗留的 `START_GAME.bat` 为历史生成）；`manifest.bin` 的 Ed25519 签名不能重签，已保持原样。
