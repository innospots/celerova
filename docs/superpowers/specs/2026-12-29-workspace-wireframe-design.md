# 工作台页面（按用户低保真图）实现设计

**Goal:** 按用户提供的 `/workspace` 低保真图重做工作台：顶部空间/搜索/快捷新建/用户设置条；左侧范围导航；中间可直接编辑的任务表格（今日工作 / 我的任务 / 待审核 + 新建/筛选/排序 + 项目进度/风险摘要）；右侧与当前范围绑定的 AI Chat（计划预览在右栏内展示与编辑，**不覆盖主工作区**）；快捷新建一句标题、默认继承当前项目。数据全部走 SQLite 真实接口，UI 使用 Pactor 纯 React 组件。

## 1. 本地计划预览接口（纯预览、无副作用）
- `POST /api/v1/workspace/plan-preview`（根与 web-shell 双端各 1 个路由，shell 无 session cookie 返回 401；人类身份 `authError`）。
- body：`{ message: string, projectId?: string | null }`。`message` 去空白后非空且 ≤ 200 字否则 `ValidationError('invalid_message')`（400）；`projectId` 若提供须为该空间 active 项目且当前用户可读（否则 `ProjectNotFoundError` 404）。
- 返回 200 `{ reply, plan, scope, actorId }`：
  - `scope: { projectId: projectId ?? null, projectName }`（`projectId` 未传时 `projectName` 为 `'全部工作空间'`，并附 `defaultProjectId` 供确认创建时默认落到首个可读项目）。
  - 从 SQLite 读取该范围未归档且非 done/canceled 的任务数 `openCount`（上下文感知）。
  - `plan`: `{ title: '任务计划预览', summary, items: Array<{ title, estimateDays, dependsOn: number | null }> }`：
    - message 含分隔符（`, ， 、 ; ； \n`）拆出 ≥2 段：按用户分段作为任务标题（去重，最多 6 项），`summary` 取前 3 段短名箭头连接。
    - 含「发布」或「上线」：固定 3 步 `[需求范围与发布目标确认(2天), 开发联调与构建验证(3天, 依赖0), 测试验收与发布上线(2天, 依赖1)]`，`summary: '需求 → 开发 → 测试'`。
    - 其他目标：围绕主题（去首尾空白前 14 字）生成 3 步 `<主题> · 需求梳理` / `<主题> · 执行实现` / `<主题> · 测试验收`，`summary: '梳理 → 执行 → 验收'`。
  - `reply` 为简短中文说明（提及当前范围名称与已有未完成任务数、确认后才会写入主工作区）。**绝不 INSERT/UPDATE `task` 表**。

## 2. `WorkspaceWorkbench.tsx`（`packages/task-app`，注册进 `module/client.ts`）
props `{ fetcher?: FieldsFetcher; currentUserId?: string }`（`currentUserId` 默认 `'u-1'`）。
挂载并行拉取：`GET /api/v1/projects`（`projects`）、`GET /api/v1/members`（`members`）、`GET /api/v1/tasks?limit=200`（`rows`）、`GET /api/v1/milestones`（`milestones`）。各 Promise 错误统一收进 `role="alert"`。

### 顶部条（贴图结构）
- 左：`工作空间` 文本 + 当前空间 pill（选中项目名时带清除小按钮「×」重置为 null，回全部工作空间）。
- 中：`Input` `ariaLabel="搜索快捷命令"` `search` placeholder `"搜索 / 快捷命令"` 实时过滤任务标题。
- 右：`<span data-testid="top-quick-new">` 包 `Button`「+ 新建任务」（点击聚焦快捷新建输入框）+ `Button`「用户设置」（`window.location.href = '/profile'` 或调 `onNavigate`，测试环境给 `onNavigate?: (to: string) => void` 可选回调避免 jsdom 报错）。

### 三栏网格（遵循 DESIGN.md 的 minmax-zero 规则）
`display: grid; grid-template-columns: 200px minmax(0, 1fr) 330px; gap: 16px; align-items: start`（外层包 `<div data-testid="workspace-workbench">`，窄屏用媒体查询/CSS 自适应最小宽度，容器加 `min-width: 0`）。
- **左栏导航**：白卡 1px `--border` 圆角 10px，分组显示：
  - `工作台`（Button link/文本按钮，选中态高亮）→ `selectedProjectId = null`
  - `我的任务` → 切 `activeTab = 'mine'` 并清除项目限制（或保留项目内我的任务——定义为切 `activeTab='mine'`）
  - `消息中心` → `onNavigate?.('/messages') ?? (window.location.href = '/messages')`
  - 分组标题 `项目`：每个 project 渲染 `<div data-project-item={p.id}>` 可点击行（Button `variant="link"` text 项目名或行按钮），选中时左边框/背景高亮并显示选中态
  - `保存视图`（按钮 → `onNavigate('/tasks/board')`）、`成员`（→ `/members`）、`设置`（→ `/tasks/settings`）。
- **中栏**：
  - Tab 行：`Segmented` 或三个按钮「今日工作」「我的任务」「待审核」（贴图文字 `今日工作 / 我的任务 / 待审核`，用三个 Button 并排 variant primary/default 保证按钮名精确匹配测试与图）。
  - 工具行：`+ 新建`（聚焦快捷输入框）、`筛选`（toggle 显示状态类别 Segmented：全部/todo/active/waiting/review/blocked）、`排序`（循环 `更新时间` → `优先级` → `截止日期`，按钮文本 `排序：<当前>`）。
  - 快捷新建行（常显）：`<Input ariaLabel="快捷新建任务标题" placeholder="输入一句任务标题，回车创建（默认继承当前项目）" value={quickTitle} onChange onSearch={quickCreate} />` + `Button`「创建」。下方小字提示 `默认继承当前项目：{targetProjectName}`。
  - 任务表（原生 `<table>` 语义 + 每行 `<tr data-task-row={r.id}>`）：
    - 表头 `<th>任务</th><th>负责人</th><th>状态</th>`。
    - 标题格：`<Input size="small" ariaLabel={`任务标题-${r.id}`} value={drafts[r.id]?.title ?? r.title} onChange onSearch={() => saveTitle(r)} />` + `<Button size="small" variant="link" text="保存" onClick={() => saveTitle(r)} />`。草稿用 dirty map 管理，刷新列表时**不覆盖未保存草稿**；保存调 `PATCH /api/v1/tasks/${r.id}` `{ expectedVersion: r.version, title: trimmed }` 成功后只更新该行（version 与标题）并提示「已保存标题」，失败入 `role="alert"`。
    - 负责人格：原生 `<select aria-label={`任务负责人-${r.id}`} value={r.assigneeId ?? ''} onChange>`（样式对齐 36px/8px 圆角输入框），选项 `未分配` + members，改变即 `PATCH` `{ assigneeId: value || null }`。
    - 状态格：原生 `<select aria-label={`任务状态-${r.id}`} value={r.statusCategory} onChange>`（7 类别中文选项），改变调 `POST /api/tasks/commands` `{ type: 'task.move', itemId: r.id, targetColumnKey: category, expectedVersion: r.version }`；失败（如未审核不能完成 422）显示 `role="alert"` 原因并 reload 任务行恢复原状态；成功刷新该行 version 与状态。
  - 下方 `项目进度 / 风险摘要` 卡（`Card title="项目进度 / 风险摘要"`）：
    - 指标小格：有效任务数、`待审核 N`、`阻塞 N`、里程碑数（过滤范围内 milestone 关联数无则全量数）。
    - 自动摘要段落 `<div data-testid="risk-summary-text">` 根据当前范围名称、未完成任务数、待审核、阻塞/逾期数生成中文摘要与一句行动建议。
- **右栏 AI Chat**（白卡，`<div data-testid="workspace-ai-chat">`）：
  - 头部：`AI 对话 · 当前空间`（当 `selectedProjectId` 非空时显示项目名，但仍含「AI 对话 · 」前缀；另起一行小字显示当前绑定项目名）。满足贴图「AI 对话 · 当前空间」字样在默认态精确出现。
  - 消息列表 `<div data-testid="workspace-chat-messages">`（`maxHeight: 420px; overflow-y: auto`），初始含一条本地说明 assistant 消息（提示输出仅在右栏预览、确认后才创建任务）。
  - 每条消息 `<div data-chat-msg={m.id}>`：用户消息显示 `用户：{text}`；AI 计划消息渲染预览卡（`AI：任务计划预览` 标题、`plan.summary` 箭头行、各 item 行：普通态标题 + `负责人待定 · {estimateDays}天 · {dependsOn === null ? '无依赖' : '依赖上一步'}`，编辑态 `Input ariaLabel={`预览标题-${idx}`}`；已应用时显示 Tag「已创建」，否则显示 `编辑` / `完成编辑`（编辑态切换）与 `确认` 按钮）。纯文本回复用文本/`Markdown`。
  - 底部 `<Input ariaLabel="AI对话输入" placeholder="输入消息…" onSearch={sendChat} />` + `Button`「发送」。
  - 发送：push 用户消息 → `POST /api/v1/workspace/plan-preview` `{ message, projectId: selectedProjectId }` → push AI plan 消息。**不触碰中间任务 rows**。
  - 确认 `confirmPlan`：以当前（可能被编辑过的）items 逐个 `POST /api/v1/tasks` `{ title, projectId: targetProjectId, typeId: 'Task', estimate: item.estimateDays, description: '由工作台 AI 计划预览确认创建' }`（顺序 await 保证创建顺序），成功后刷新任务列表、把该 plan 标为 `applied: true`（防重复创建）并 push 一条 AI 消息说明已追加到 `<项目名>`（明确提示未覆盖原有任务）。

## 3. 挂载与构建
- `packages/task-app/module/client.ts` 导出组件注册 `WorkspaceWorkbench`（import 模块内相对路径）。
- `apps/web-shell/src/shell/pages/workspace.yaml` 的 `body` 简化为 `type: WorkspaceWorkbench`（去掉旧 `Table` DSL），`page` 保持 `id: workspace, title: 工作台`。
- `pnpm build:module`（task-app）→ `web-shell pnpm build`（自动 assemble/validate + next build）。

## 4. 测试与验证
- store/路由测试：preview 纯函数无副作用（预览前后 `task` 表行数与内容不变）、含分隔符/发布/通用三种分支、projectId 校验 404、空 message 400、shell 无 cookie 401。
- jsdom 测试：快捷新建默认继承选中项目（先选项目再建，断言 POST body projectId 与创建后出现在表格）；内联标题修改点保存 PATCH `expectedVersion`；状态 select 改类别发 `task.move`、后端 422 时显示 alert 且状态回退；发送 AI 对话后中间任务行数与标题完全不变（不覆盖主工作区）；编辑预览标题后点确认按当前项目 POST 创建并在表格追加；切换项目时右栏标题与 plan-preview 请求 projectId 同步变化。
- 全量 `pnpm test`、三包 `tsc`、`build:module`、双端 `next build`。
- 重启 3000 端口服务，用真实 Chrome 登录后打开 `/workspace`，截图对照低保真图目检三栏/编辑表/右栏 AI 预览交互，确认 0 console error。
