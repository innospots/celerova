# `@celerova/core` — Formal Backend Structure Placeholder

本目录保留目标架构中正式后端核心模块的目录骨架，便于后续在不改变工程结构的前提下接入领域服务。

当前阶段只交付内存 Mock 产品原型，因此这里仅包含占位文件：

- 不创建 `package.json`、`extension.yaml`、`tsconfig` 或可执行 TypeScript 源码；
- 不注册 Cordis 组件、HTTP 端点或资源；
- 不包含数据库表、ORM、迁移或生产业务规则。

正式后端阶段启用时，再按 `docs/task-factor-refactoring-design.md` 第 5.9 节补齐领域模型、仓储、服务、迁移和测试，并移除本阶段占位说明。
