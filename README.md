# Aoo 棋牌游戏前端目录规范

业务和资源分类目录统一使用首字母大写：Common、Login、Lobby、Club、Games，以及 Code、Prefab、Atlas、Audio、Spine、Font、Config。

稳定技术标识继续小写：gameId、Bundle ID、协议字段、地区玩法编码和下载路径。iOS、Android、Linux 构建机与 CDN 必须共用完全一致的路径大小写，不采用运行时临时转换。

注意：此前整理时认证目录文件丢失且没有找到本地副本，必须从原始来源补回后才能认定登录框架完整。

## Creator 预览

- 普通预览：在 Creator 中点击预览，入口不要携带 `aooPreviewBootstrap=1`。不需要运行 `local-preview-login`。
- 普通预览使用登录场景的网关配置；测试环境未配置网关时，才推导为预览页面同主机的 `8080`。本地网关、版本服务和账号等依赖需另行启动；普通网关不要启用 `GATEWAY_PREVIEW_PROFILE`。固定版本测试凭据仅用于隔离的本地开发环境。
- 特殊预览：启动现有票据启动器及对应网关后，打开 `http://localhost:7456/?aooPreviewBootstrap=1`。此入口要求临时票据；启动器不可用时会阻止加载，不自动回退到普通预览。当前启动器尚未适配 Windows。

入口回归检查：`node --test tests/infrastructure/creator-preview-entry.test.mjs`。
