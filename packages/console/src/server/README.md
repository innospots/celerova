# `@celerova/console` Server Structure Placeholder

本目录保留正式后端阶段基础产品 HTTP 适配层的目录骨架。当前原型由 `@celerova/prototype-api` 提供基础产品 Mock 端点，因此这里只包含占位文件：

- 不放置 TypeScript/JavaScript 实现，不注册路由或 Cordis 组件；
- 不被浏览器构建、Portal 或 `prototype-api` 导入；
- 不包含业务规则、数据表、ORM 或迁移。

正式后端阶段启用时，再按 `docs/task-factor-refactoring-design.md` 第 5.6 节实现同一批 `@celerova/contracts` 契约的端点绑定和响应映射，并调用 `@celerova/core` 的公开能力，随后替换并删除 `@celerova/prototype-api`。
