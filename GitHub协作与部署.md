# 用 GitHub 协作开发与自动部署

几个人的代码怎么合到一起、怎么安全地更新到线上。核心一句话：**代码走 GitHub，数据库和用户文件永远不进仓库。**

---

## 零、先确认服务器能不能连 GitHub

把 `ping.php` 传到站点根目录，访问 `你的域名/ping.php`，看最后一节「外网连通性」：

```
[通] GitHub API     HTTP 403 · 591 ms      ← 403 是正常的（缺 UA），能连上就行
[通] GitHub 下载    HTTP 200 · 1106 ms
[通] Gitee          HTTP 200 · 285 ms
```

- **GitHub 显示 [通]** → 按本文做，直接用 GitHub
- **GitHub 显示 [不通]** → 用文末「附录：GitHub 不通怎么办」，改用 Gitee 镜像

---

## 一、为什么不用网页版代码编辑器

「管理员能在网页上改 PHP」听起来方便，实际等于把服务器 root 交出去 —— 能改代码的人可以读 `config/config.php`（数据库密码）、导出用户数据、种后门，还能顺手删掉操作日志，你事后查不到是谁做的。

Git 给了网页编辑器给不了的东西：

| | 网页编辑器 | Git |
|---|---|---|
| 改了什么 | 说不清 | 每次提交有 diff |
| 改坏了 | 只能手动补 | `git reset` 回去 |
| 两人同时改 | 后保存的静默覆盖 | 冲突提示，不会丢 |
| 谁改的 | 靠日志（可删） | 提交记录（不可改） |

---

## 二、首次配置

### 第 1 步：本地装 Git

下载 https://git-scm.com/downloads ，一路默认安装即可。装完打开终端（Windows 搜「Git Bash」）验证：

```bash
git --version
```

### 第 2 步：把服务器上的代码拉到本地

用主机面板的**文件管理器打包下载**整个站点目录（或 FTP），解压到一个空文件夹，比如 `D:\nebula-hub`。

> 这次下载**包含 `config/config.php` 和 `storage/nebula.db`**，没关系 —— 下一步 `.gitignore` 会把它们排除在提交之外。

### 第 3 步：初始化仓库

```bash
cd D:\nebula-hub

git init
git config user.name "你的名字"
git config user.email "你的邮箱"

git add .
```

**停下来检查这一步**，运行：

```bash
git status
```

输出里**绝对不能出现**这三个：

```
config/config.php          ← 数据库密码
storage/nebula.db          ← 全部用户数据
uploads/...                ← 用户上传的文件
```

如果出现了，说明 `.gitignore` 没生效，**先别提交**，告诉我。

确认干净后：

```bash
git commit -m "初始化：站点代码"
```

### 第 4 步：建 GitHub 私有仓库

1. 打开 https://github.com/new
2. **Repository name**：`nebula-hub`（随便起）
3. **Visibility 必须选 Private**（公开的话你的代码就全公开了）
4. **不要**勾选 "Add a README file"、"Add .gitignore"、"Choose a license" —— 保持空仓库
5. 点 **Create repository**

创建后会显示一页命令，复制 `git remote add` 那几行。或者直接执行：

```bash
git remote add origin https://github.com/你的用户名/nebula-hub.git
git branch -M main
git push -u origin main
```

第一次 push 会弹登录窗口。**不要用账号密码**（GitHub 早已停用），要用 **Personal Access Token**：

1. GitHub 右上头像 → **Settings** → 左侧最下 **Developer settings**
2. **Personal access tokens** → **Tokens (classic)** → **Generate new token (classic)**
3. Note 随便写，Expiration 选 90 days 或 No expiration
4. **勾选 `repo`**（这一项就够，它包含私有仓库的读写）
5. 生成后**立刻复制**那串 `ghp_xxxxx`，页面关掉就再也看不到了

push 时用户名填 GitHub 用户名，**密码处粘贴这个 token**。

### 第 5 步：加协作者

仓库页 → **Settings** → 左侧 **Collaborators** → **Add people** → 输入对方的 GitHub 用户名。

对方会收到邮件邀请，接受后就能推代码了。

**权限说明**：只要给 `Write`（默认就是），对方能推代码但**不能**改仓库设置、不能删仓库、不能动 Webhook。这就够了 —— 别把仓库 Owner 转给别人。

### 第 6 步：生成部署令牌

再生成一个 token，这次给服务器用（和上面那个用途不同，分开更安全）：

- 同样的路径：Settings → Developer settings → Tokens (classic) → Generate new token
- Note 写 `nebula-deploy`
- **同样勾 `repo`**
- 复制这串 token

> 如果你更倾向最小权限，可以用 **Fine-grained tokens**：Repository access 选 Only select repositories → 选中这个仓库；Permissions → Contents 选 **Read-only**。我这个部署逻辑只需要读代码。

### 第 7 步：后台配置

后台 → **代码部署**：

1. 点「**生成部署密钥**」，页面会显示一串 Webhook 地址，**先复制存好**
2. 填仓库信息：

| 字段 | 填什么 |
|---|---|
| 平台 | **GitHub** |
| 仓库路径 | 你的用户名 / `nebula-hub` |
| 分支 | `main` |
| 访问令牌 | 第 6 步那串 `ghp_xxx` |

3. 点「**保存仓库配置**」

### 第 8 步：先手动部署一次

点「**立即部署**」。

- 显示「部署成功，更新 N 个文件」→ 通了，继续第 9 步
- 报「缺少 CA 证书」→ 见下方排错表
- 报「仓库或分支不存在」→ 检查仓库路径大小写、分支名、token

**这一步不依赖 Webhook**，是最稳的验证方式。**建议先用手动部署跑几天**，确认每次都对，再开自动化。

### 第 9 步：配 Webhook（自动部署）

GitHub 仓库 → **Settings** → **Webhooks** → **Add webhook**：

| 字段 | 填什么 |
|---|---|
| Payload URL | 第 7 步复制的那个地址（含 `?key=...`，一个字都不能少） |
| Content type | **application/json** |
| Secret | 留空（密钥已在 URL 里） |
| Which events | **Just the push event** |
| Active | 勾上 |

点 **Add webhook**。GitHub 会立刻发一个 ping 测试，在 **Recent Deliveries** 里能看到结果：

- `200` → 配好了，以后 push 自动部署
- `404` / `403` → URL 里的 key 不对，重新复制
- 超时 → 服务器挡了外部请求，退回手动部署

---

## 三、日常协作

### 对方怎么改代码

**方式一：网页直接改**（最简单，零安装）

在 GitHub 打开文件 → 右上铅笔图标 → 改 → 底部 **Commit changes**。

适合改 CSS 数值、文案、一两行逻辑。

**方式二：本地克隆**（正式开发，推荐）

```bash
git clone https://github.com/你的用户名/nebula-hub.git
cd nebula-hub

# 每次开工前先拉最新
git pull

# 改完
git add -A
git commit -m "把首页标题字号调大到 52px"
git push
```

用 VS Code 打开这个文件夹，有语法高亮和报错提示，比网页强得多。

### 几条约定（能省掉 90% 的冲突）

- **一人负责一块**：有人管 CSS、有人管 JS，别两人同时改同一个文件
- **每次 push 前先 pull**：不然会冲突
- **提交信息写清楚改了什么**：出问题时能快速定位
- **本地先跑通再推**：别把没测的代码推上去

---

## 四、部署时发生了什么

后台点「立即部署」和 Webhook 触发走的是两条入口，但**执行的是同一份 deploy.php**：

```
后台「立即部署」→ 后台 PHP 进程 include deploy.php（不发 HTTP 请求）
Webhook POST   → deploy.php?key=...（外部请求，走 HTTP）

                    ├─ 0. 拿并发锁：同时只允许一个部署（Webhook 与按钮撞车时后来的直接拒绝）
                    ├─ 1. 把当前代码备份到 storage/deploy-backups/时间戳/
                    ├─ 2. 下载仓库压缩包并解压覆盖
                    │   （服务器有 .git 且能执行命令时优先 git pull）
                    ├─ 3. 跳过 config/ storage/ uploads/ 三个目录
                    ├─ 4. 打资源指纹：改写 css/js 引用的 ?v=
                    ├─ 5. 语法自检：逐个解析 .php，有 ParseError 立即回滚
                    └─ 6. 接口自检：请求一次 /api.php?p=site/meta
                          500 或内容异常 → 自动回滚
                          401/403 → 记警告，不回滚
                          后台直调 → 跳过，因为已用第 5 步替代
```

**每一步都会写进 `storage/deploy-progress.log`**，后台的实时日志面板按字节偏移增量读取
（`GET api.php?p=admin/deploy/progress`）。所以点完按钮不用干等：备份多久、下载到百分之几、
覆盖了多少文件、卡在哪一步，都在页面上滚动显示；结束后同一块面板就是这次的完整记录，可一键复制。

**为什么后台不发 HTTP 自请求**：后台自己 curl 自己，在部分主机上会被「网站防火墙 / 防跨站」判成异常请求。
不过——**「点立即部署只弹『请求失败 (403)』」这个具体症状，真凶不是防火墙**，而是
`app/AssetStamp.php` 开头的网页守卫：它默认拒绝网页访问，`http_response_code(403) + exit('forbidden')`。
deploy.php 在 Webhook 和后台按钮下都是网页请求，于是每次都在「打资源指纹」这一步被自己人踢出去：
文件已经覆盖完了，但语法自检、自动回滚、部署记录全没跑 —— 表现出来就是「网站更新了，但部署报 403」。
v1.9.6 起 deploy.php 在调用前明确放行（此时已通过部署密钥校验），整条流程才能走到 100%。


**第 4 步是关键**：语法错误由 PHP 自己解析（`token_get_all` + `TOKEN_PARSE`）当场抓出来，
不依赖网络，所以主机防火墙再严也不会把「语法写错」误判成正常，或者反过来把「一切正常」误判成故障。

**第 5 步是补强**：能连上就再看一眼接口，连不上（比如主机禁止站内自请求、CDN 拦回源）时只记一条警告，
不会因此回滚——否则在那种主机上永远部署不成功。

**部署永远不动的东西**：数据库、用户上传的文件、站点设置、主题配置。

---

## 五、回滚

后台 → 代码部署 → 「可回滚的备份」，选一个时间点 → 「回滚到此」。

- 最多保留 8 份备份
- 只回滚代码，不动数据库和上传文件
- 备份包含 php/html/js/css 等代码，以及 **webp/png/jpg 图片与字体**（背景包、主题图标也能回滚）
- 回滚后刷新前台确认

也可以回滚到任意历史提交（在本地）：

```bash
git log --oneline          # 找到要回到的提交
git revert <提交号>        # 撤销某次改动（推荐，保留历史）
git push
```

---

## 六、排错

| 现象 | 原因与处理 |
|---|---|
| push 提示 `Authentication failed` | GitHub 不接受账号密码，密码处要填 **Personal Access Token** |
| push 提示 `Permission denied` | 对方没被加进 Collaborators，或 token 没勾 `repo` |
| 部署失败：缺少 CA 证书 | 到 `php.ini` 设 `openssl.cafile = /path/to/cacert.pem`。**不要关掉证书验证**，那等于允许别人替换你的代码 |
| 部署失败：仓库或分支不存在 | 仓库路径大小写、分支名（`main` / `master`）、token 是否有该仓库权限 |
| 部署失败：Token 无效 | classic token 要勾 `repo`；fine-grained 要选对仓库 + Contents 读取 |
| 部署成功但页面没变 | 浏览器缓存，`Ctrl+Shift+R`；或确认改动推到了配置的分支 |
| 部署后站点 500 | 自检应该自动回滚了。若没回滚，后台手动回滚，本地跑 `php -l 文件名` 查语法 |
| 点「立即部署」只弹一个「请求失败 (403)」 | 99% 是 `app/AssetStamp.php` 的网页守卫：`http_response_code(403) + exit('forbidden')`，部署在「打资源指纹」这步被中断（文件已覆盖，所以站点看着是更新了）。v1.9.6 起 deploy.php 会先 `define('STAMP_ASSETS_ALLOW_WEB', true)` 放行。**旧版站点必须手动覆盖 `deploy.php`** 才会生效。确认方法：打开 `storage/deploy-progress.log`，最后一条若是「部署意外中断」且停在 72%，就是它 |
| 后台提示「deploy.php 返回了非 JSON 内容（HTTP 403）」 | 同一条毛病：那是 AssetStamp 的守卫直接 `exit('forbidden')`，响应体只有 9 个字节的 `forbidden`，前端解析不出 JSON 就报这句。v1.9.6 的 deploy.php 已放行。若覆盖 deploy.php 后还报，再看「部署通道」里的原文判断是不是主机防火墙 |
| Webhook 显示 404 | Payload URL 里的 `?key=` 部分丢了，重新完整复制 |
| Webhook 显示超时 | 服务器不接受外部 POST，改用手动部署按钮 |

---

## 七、必须守住的四条

1. **`config/config.php` 永远不进仓库** —— 里面是数据库密码
2. **`storage/` 与 `uploads/` 不进仓库** —— 数据库和用户文件不该随代码回滚
3. **部署密钥不外传** —— 拿到它就能触发部署
4. **别在服务器上直接改代码** —— 下次部署会被覆盖，改动就丢了

---

## 附录：GitHub 不通怎么办

如果你的 `ping.php` 显示 GitHub `[不通]`，两个办法：

**办法一：Gitee 镜像（推荐）**

1. 在 https://gitee.com 建同名私有仓库
2. Gitee 仓库 → 管理 → **仓库镜像管理** → 新建镜像 → 源仓库填 GitHub 地址
3. 之后 GitHub 有 push，Gitee 自动同步
4. 后台「代码部署」里把**平台改成 Gitee**，仓库路径填 Gitee 的用户名/仓库名，token 换成 Gitee 的私人令牌（设置 → 私人令牌，勾 `projects` 只读）

这样：别人照常在 GitHub 协作，服务器从 Gitee 拉取，两边都稳。

**办法二：纯 Gitee**

把 GitHub 那套流程原样搬到 Gitee，只是把 `github.com` 换成 `gitee.com`、token 换成 Gitee 私人令牌。
