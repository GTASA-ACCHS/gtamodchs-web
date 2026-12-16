---
description: GTAmod 中文组站点项目交接与工作约束
alwaysApply: true
---

# 项目交接规则（Trae）

开始任务前：**先读项目根目录的 `HANDOFF.md` 和 `AGENTS.md`**，再开始操作。

- HANDOFF.md 里有：当前线上状态（主站维护模式“网站建设中”测试公告、VCS 子站正常）、最近提交、待办清单（上线 `75e7be1` 4GB 上限、敏感词、163 SMTP、清理 check.php/ping.php、凭据轮换等）、关键实现与坑。
- 不把密码、密钥、token 写入仓库或输出；不提交 `config/config.php`、`storage/` 数据库、`uploads/`。
- 改完代码：中文 commit → `git push origin main` → 提醒用户到后台「立即部署」并清 CDN 缓存；不要把已推送说成已上线。
- 改 css/js 后更新资源版本指纹（线上部署自动跑 `app/AssetStamp.php`）；当前仓库期望的资源版本见 HANDOFF.md（部署 `75e7be1` 后应为 `3343cbfe`）。
- 当前阶段验证维护模式：用无痕窗口/未登录状态访问主站，应看到“网站建设中”；管理员登录后正常。
- 宝塔等外部凭据不可用时如实说明并给操作步骤，不要猜测或虚构结果；完成任何上线/配置动作后更新 `HANDOFF.md`。
