# BootStrap Scene Git 冲突解决

- Task ID: `DIRECT-20261126T163151Z-dd61fac5`
- 用户原话：允许修改 `/Users/aoo/Code/Game/aoo/Client` 并解决当前冲突，保留本地配置。
- Owner / Writer: `/root/aoo_runtime_lead`
- attempt: `bootstrap-scene-merge-conflict-r1`
- 状态：`DEV_SELF_CHECK / SAFE_CHECKPOINT`

## 目标与验收

只解决 `assets/Login/Scenes/BootStrap.scene` 的唯一 Git 文本冲突：保留本地 Gateway `http://127.0.0.1:8080` 与 `isClearLocalData=false`，同时保留 incoming 的全部无冲突场景序列化变更；清除冲突标记并仅对该文件执行 `git add`。验收为 Scene JSON 可解析、无冲突标记、Git 不再显示 `UU`，且 merge 仍保持未继续/未提交状态。

## 精确白名单与禁改

- 本卡及其 sidecar lock。
- `docs/05-当前状态/evidence/DIRECT-20261126T163151Z-dd61fac5-bootstrap-scene-merge-conflict-r1/**`。
- `assets/Login/Scenes/BootStrap.scene` 及其 sidecar lock。
- 禁止修改 `assets/Login/Scenes/BootStrap.scene.meta`、其他源码/项目、数据库和运行服务。
- 禁止 commit、push、merge --continue、rebase、reset、checkout、fetch 或改写历史。

## 锁与风险

- 本卡与 Scene 分别持有精确 sidecar Writer Lock；有效期见 lock.json。
- 先保存冲突现场可恢复副本及 SHA-256；不覆盖用户其他脏改动。
- 不启动 Creator、浏览器或测试 AI。

## Evidence / 状态记录

- 2026-11-26T16:31:51Z：用户明确授权；唯一冲突、三方内容及历史过期锁已完成只读核验。本卡白名单与锁闭合，进入 READY。
- 2026-11-26T16:32:15Z：已保存冲突现场与 stage 1/2/3 三方副本；冲突现场 SHA-256 `0ca4c82d39715ffb99b1599a7d7420d837bda701289af725440ecf8aa04fca6b`。
- 2026-11-26T16:33:00Z：已仅解决 Scene 冲突并执行该文件 `git add`。暂存结果与 incoming 相比仅保留本地 `isClearLocalData=false` 和 `http://127.0.0.1:8080`（另补文末换行），其他 incoming 序列化内容原样保留。
- 2026-11-26T16:33:00Z：JSON 解析、`git diff --check`、冲突标记扫描全部通过；`git diff --name-only --diff-filter=U` 与 `git ls-files -u` 均为空。暂存 Scene SHA-256 `ac9f707073dbfea2ac62ed2d67e400284e8534a942d0fb8ebdb05ea1d96bbfe2`。
- 2026-11-26T16:33:00Z：`.meta` 仍是开工前已有的未暂存修改，本轮未写入、未暂存。`MERGE_HEAD=e32d5727fb1881134dd95cf0c93f4296182a6198` 仍存在，未继续、未提交 merge。本轮 Writer Lock 释放。
