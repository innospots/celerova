# Local Plugin Sources

这个目录是 Celerova 可选本地功能扩展工程的源码根目录，不是主工程 `packages/` 的一部分。

- 每个独立插件工程使用 `plugins/<name>/` 目录，拥有自己的 `extension.yaml`、`package.json`、契约、后端、客户端、页面和测试。
- 启用扩展前必须经过 Comlino 的 `validate → pack → install → plan → apply` 生命周期；安装制品进入根目录 `extensions/`，宿主不会直接加载 `plugins/` 源码。
- 当前仓库尚未放入产品插件。测试用的全栈插件夹具位于 `tests/fixtures/plugin-probe/`，仅用于验证扩展能力。
- 完整规范见 [`docs/extension-authoring.md`](../docs/extension-authoring.md)。
