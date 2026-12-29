---
name: Celerova
description: 面向人和 Bot 的轻量任务协作工作台（基于 Pactor UI / Pactor Shell 的中性扁平操作台视觉体系）
colors:
  primary: "#171717"
  primary-foreground: "#fafafa"
  background: "#ffffff"
  surface-canvas: "#fafafa"
  foreground: "#0a0a0a"
  muted: "#f5f5f5"
  muted-foreground: "#737373"
  border: "#e5e5e5"
  input-border: "#cecece"
  ring: "#737373"
  destructive: "#e7000b"
  success: "#00bc7d"
  warning: "#fe9a00"
  info: "#2b7fff"
  tone-teal: "#17b6a8"
  tone-sky: "#2ea2e5"
  tone-violet: "#8c67f2"
  tone-rose: "#f4455d"
  tone-amber: "#ee9e10"
typography:
  display:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
  headline:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 500
    lineHeight: 1.5
  title:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  button-default:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    padding: "8px 16px"
  input:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.md}"
    height: "36px"
  card:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    padding: "16px"
  segmented-item:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.sm}"
    height: "32px"
---

# Design System: Celerova

## Overview

**Creative North Star: "The Quiet Ledger（克制的工程账本）"** *(候选命名，可按需替换)*

Celerova 的界面是一个高密度、可扫读的工程协作操作台（Operate 模式）。视觉信任感来自准确的信息层级与稳定的一致结构，而不是装饰：白色或近白画布上，以浅灰细线（`--border`）划分卡片、面板与分组，用近黑色（`--primary`）承担唯一的主行动按钮与关键选中态，把色彩留给真正需要一眼识别的业务信号——状态类别、标签、优先级、进度分段与运行结果（成功、警告、失败）。

底层完全继承 Pactor UI / Pactor Shell 的中性主题变量（`lab()` 色彩空间）与 Tailwind v4 工具类，同时通过 `@pactor-app/shell` 的 `/themes/[skin]` 提供 14 套东方传统色皮肤（如 `zhu-cao`、`jin-yun`、`qiu-xiang`）供用户在主题设置中切换。新增组件必须消费 Pactor 语义 CSS 变量（`var(--background)`、`var(--border)`、`var(--primary)`、`var(--muted-foreground)` 等）而非写死一套平行色板，才能与皮肤切换和暗色模式兼容。

**Key Characteristics:**
- 单色骨架 + 语义着色：黑白灰承担 90% 界面面积，状态色与 tone 色板只在状态徽标、标签、进度段和警示处出现。
- 细线分层而非阴影堆叠：默认卡片与面板无阴影（`--card-shadow: none`），靠 1px 浅灰边框与 `surface-canvas` / `background` 的明度差分层。
- 紧凑控件与明确行高：控件按 24 / 32 / 36 / 40px 四档高度组织，正文与按钮以 14px 为主字号，辅助说明与元信息用 12px。
- 组件优先使用 Pactor 与 Pactor Pro：优先复用 `@pactor-app/ui/components` 的纯 React 组件与 Pactor Pro 的 Kanban、DataGrid、ProgressBreakdownCard，避免自造平行组件。

## Colors

调色板是低饱和中性色（shadcn / Pactor neutral 刻度）加一组高纯度语义色与辅助 tone 色板；所有色值在前端变量中以 `lab()` 定义，下表与 frontmatter 同时列出可移植的 sRGB 等效值（规范值以 CSS 变量为准）。

### Primary
- **墨黑 Ink（`--primary`）** (#171717)：唯一的主行动按钮底色、主导航选中指示、分段进度主段。在默认中性主题下是深墨色而非彩色，保证多入口后台页面不被单一品牌色污染。
- **墨白字 Ink On Light（`--primary-foreground`）** (#fafafa)：墨黑底色上的文字与图标。

### Secondary
- **浅石灰 Mist（`--secondary` / `--muted` / `--accent`）** (#f5f5f5)：次级按钮悬停背景、分段控件（Segmented）轨道底色、导航项悬停与选中底色、输入占位与浅底标签容器。
- **石灰字 Muted Ink（`--muted-foreground`）** (#737373)：说明文字、描述、时间戳、次要元数据与分组标题；也是焦点环 `--ring` 的颜色。

### Tertiary（业务信号色，仅用于状态而非装饰）
- **成功青绿 Signal Green（`--success`）** (#00bc7d)：审核通过、标签成功色、进度条完成段；深色文字场景使用 `--alert-success-fg` 压暗版本保证对比度。
- **警示琥珀 Signal Amber（`--warning`）** (#fe9a00)：租约即将到期、晚到事件提示（Tag `color="warning"`）等需关注信号；深字场景用 `--alert-warning-fg`。
- **信息蓝 Signal Blue（`--info`）** (#2b7fff)：信息性提示与「持有租约」类中性偏技术标签（Tag `color="info"`）。
- **失败朱红 Signal Red（`--destructive`）** (#e7000b)：失败、失联、危险操作（`Button` `danger`）、阻塞/逾期强调；浅色底文字用 `--alert-destructive-fg`。
- **辅助 Tone 色板**（Kanban `labels.tone` 与多标签分组）：`--tone-teal` (#17b6a8)、`--tone-sky` (#2ea2e5)、`--tone-violet` (#8c67f2)、`--tone-rose` (#f4455d)、`--tone-amber` (#ee9e10)。映射到 Pactor Pro `KanbanTone`（如 `sky` / `rose` / `amber` / `green` / `violet`），只用于标签圆点/色块，不做整卡背景。

### Neutral
- **纸白 Paper（`--background` / `--card` / `--popover`）** (#ffffff)：卡片、面板、输入框、弹层底色。
- **画布灰 Canvas（body 背景）** (#fafafa)：页面整体底色，使纯白卡片靠 1px 浅灰边自然浮现。
- **近黑正文 Ink Body（`--foreground`）** (#0a0a0a)：标题与主要正文（实测部分全局字体计算值略偏 `#1f1f1f`，均以 `--foreground` 为准）。
- **细线灰 Hairline（`--border`）** (#e5e5e5)：卡片边框、面板分隔、表格分割线、次级按钮边框；比 `--border` 更深的输入描边用 `--input-border` (#cecece)。

### Named Rules
**The Quiet Skeleton Rule.** 中性骨架规则：主按钮、主选中态一律使用 `--primary` 墨黑，不要用鲜艳品牌色铺满按钮或卡片；彩色只从语义状态与标签系统里出来。换肤与暗色模式依赖这一约定才能正确工作。
**The Hairline Surface Rule.** 细线优先于阴影：新面板默认白底（`--background`）+ 1px `var(--border, #e5e5e5)` 边框 + `10px` 圆角，不额外加投影。

## Typography

**Display Font:** `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`（中文回落系统苹方 / Noto Sans CJK，与 `--font-sans` 一致）
**Body Font:** 同 `--font-sans` 系统无衬线栈
**Label/Mono Font:** 等宽场景（Token secret、runId 等凭据与 ID）用原生 `<code>` 或等宽系统字体，配合 `word-break: break-all`

**Character:** 纯工具型系统无衬线字体，追求小字号下的清晰度与跨平台一致。全站基本不用字重跳跃制造花哨对比，主要靠字号层级（20px 标题 → 16px 卡片标题 → 14px 正文与控件 → 12px 辅助说明）和 `--muted-foreground` 次级色分层。

### Hierarchy
- **Display** (600, 24px / 1.5rem, line-height 1.25)：整页主标题或大号指标数字；常规业务面板内极少用，优先交给 Pactor `Statistic` 自带大数字样式。
- **Headline** (500, 20px / 1.25rem, line-height 1.5)：页面级标题（如「任务视图」`h1`，实测 `20px` / `30px` 行高）。
- **Title** (600, 16px / 1rem, line-height 1.4)：卡片标题（Pactor `Card` 的 `card-title`）与区块小标题。
- **Body** (400, 14px / 0.875rem, line-height 1.5 ≈ 20px)：按钮文字（weight 500）、表单控件、列表项正文、任务标题。面板内长说明建议控制在 60–80 字内换行。
- **Label** (400, 12px / 0.75rem, line-height 1.5)：辅助说明、元数据、Run 事件流时间/attempt 标签、Token 前缀与 scope 列表；按钮内小标签用 12px weight 500。

### Named Rules
**The Two-Size Detail Rule.** 详情区双字号规则：详情面板与事件流列表只用 14px 正文与 12px 辅助字两档，避免在同一屏里混入 13px、15px、18px 等零碎字号（现有卡片内联 `fontSize: 13` 仅作过渡，新写组件统一收敛到 12 或 14）。

## Layout

采用「左侧壳导航 + 二级筛选栏 + 主工作区」的后台三段式空间模型：

- **壳骨架**：最左为窄图标导航轨（白色圆角浮轨，宽度随档位 `--navigation-width-*` 12–19rem、折叠轨 `--navigation-rail-width-*` 3–6rem；实测折叠图标轨约 64px 宽、圆角约 16px 并带浅边框），配 `admin` 布局承载各模块菜单（工作台、项目、任务视图、里程碑、消息、成员、设置）。
- **主内容外框**：`.shell-root` 固定 `width: 100%; max-width: 100vw; overflow: hidden`；`.shell-content` 内边距为 `16px 24px 24px 12px`，内部用 `min-width: 0` 防止横向撑破。
- **看板页网格**：`TaskBoardView` 外层为两列网格 `270px minmax(0, 1fr)`、列间距 `16px`（`--grid-gap`）：左列放 `SavedQueryNavPanel`（过滤标签与导航），右列放视图按钮条、标签筛选、`ProgressBreakdownCard` 汇总、Kanban 与详情抽屉，最底部 `DataGrid`（`maxHeight: 360`）。
- **卡片与表单内部节奏**：基础间距刻度 `--flex-gap` 12px（半档 8px，大档 24px）；详情容器用 `display: grid; gap: 12px; padding: 16px`（或内联 `padding: 12px`、`gap: 8–12px`），状态属性小格用 `repeat(auto-fit, minmax(160px, 1fr))` 自适应网格，操作按钮行 `display: flex; flex-wrap: wrap; gap: 8px`。
- **响应式行为**：主看板在窄屏依赖网格 `minmax(0, 1fr)` 收缩与 Kanban 内部横向滚动（截图实测 3+ 列横向排布），指标卡与元信息网格用 `repeat(auto-fit, minmax(..., 1fr))` 换行；详情区所有兄弟组件使用稳定唯一的 React `key` 前缀避免重挂载错配。

### Named Rules
**The Minmax-Zero Rule.** 弹性列不撑屏规则：任何多列网格里的内容列必须写成 `minmax(0, 1fr)` 并给内部容器 `min-width: 0`，禁止裸写 `1fr` 导致 Kanban 或长 Token 字符串把整页撑出横向滚动。

## Elevation & Depth

默认是**扁平无阴影（Flat by default）**体系：`--card-shadow: none`、`--navigation-panel-shadow: none`，组件级 `box-shadow` 实测均为 `none`。深度通过三种非投影手段传达：
1. 画布（#fafafa）与白卡（#ffffff）的微弱明度差 + 1px `var(--border)` 描边；
2. 选中/聚焦态的边框加深（例如 Kanban 选中卡片出现更深的近黑描边）与背景色填充（`--muted`）；
3. 真正浮起的层（登录面板、弹窗、抽屉、菜单覆盖层）才允许使用阴影，底色用 `--overlay-background`（半透明黑遮罩）衬托。

### Shadow Vocabulary (if applicable)
- **浮层环境阴影 Ambient Overlay** (`box-shadow: 0 20px 25px -5px #0000001a, 0 8px 10px -6px #0000001a`)：变量 `--login-panel-shadow`，用于登录卡片等少数脱离文档流的悬浮容器；禁止用于常规业务卡片。

### Named Rules
**The No-Routine-Shadow Rule.** 常规零阴影规则：业务卡片、Run 条目、表单容器一律保持 `box-shadow: none`；若视觉层次不够，先检查边框与留白，而不是加阴影。

## Shapes

形状语言克制圆润，以基准圆角变量 `--radius: 0.625rem`（10px）派生各档圆角：
- 按钮、输入框等 36px 级控件圆角为 8px（`--radius` 减 2px，`rounded-lg`）；
- 卡片与详情外容器圆角为 10px（`--radius`，`rounded-xl`）；
- Segmented 内部选项圆角为 6px，外层轨道圆角与 `sm/md` 配合；
- 小徽标 `Badge` 与状态标签 `Tag` 为小圆角矩形/胶囊形态，由 Pactor 组件内置，不自造尖锐直角标签；
- 左侧图标轨顶部的品牌方块（`C`）与头像为圆角方形/圆形对比点，是导航区唯一的几何锚点。

## Components

### Buttons
- **Character:** 克制、厚实、无阴影的工具按钮，字重统一 500（medium）。
- **Shape:** 圆角矩形（8px）。
- **Primary:** `--primary` 墨黑底（#171717）+ `--primary-foreground` 近白字（#fafafa），标准档内边距 `8px 16px`、字号 `14px` / 行高 `20px`，中档高度约 36px（`--pactor-control-height-md`）。
- **Default / Secondary:** 白底（#ffffff）+ 1px `var(--border)`（#e5e5e5）边框 + `--foreground` 字（#0a0a0a），与主按钮同高同内边距。
- **Hover / Focus / States:** 悬停与颜色切换由 Pactor 内置过渡处理（颜色过渡约百毫秒级——做截图或视觉对比断言前需等待过渡结束，否则会抓到中间灰帧）。危险动作用 `danger` 属性（红字/红底），纯跳转或轻量展开用 `variant="link"`。
- **Variant 与尺寸约束（代码事实）：** 项目 Pactor `Button` 的 `variant` 仅支持 `default | primary | dashed | link | text`，`size` 仅支持 `small | middle | large`；**没有** `outline` / `secondary` / `sm` 写法。透传定位属性时 `aria-label` / `data-testid` 不会落到原生 button 上，测试定位用外层 `<span data-testid>` 或按钮文本。

### Chips (Segmented 与 Badge / Tag)
- **Segmented：** 浅灰轨道（`--muted` #f5f5f5）承载一组单选按钮；内部选项高度 32px、左右内边距 12px、圆角 6px、字号 14px weight 500，选中项白底浮起，未选项透明底。
- **Badge：** 用于 Run 九态与审核状态。语义映射固定：运行中/成功用实心近黑或 `default` 强化，`failed` / `lost` 用 `destructive`（#e7000b 系），`queued` / `canceled` 用 `secondary`，等待/暂停用 `outline`。
- **Tag：** 用于轻量属性与提示（`color` 仅支持 `default | success | warning | error | info`），如「Bot 摘要」（secondary Badge 或默认 Tag）、「晚到结果·未生效」（`warning`）、「持有租约」（`info`）。

### Cards / Containers
- **Corner Style:** 圆润直角（10px，`--radius`）。
- **Background:** 纸白 `--card`（#ffffff），说明文字用 `--muted-foreground`（#737373）。
- **Shadow Strategy:** 零阴影（见 Elevation），用 1px `--border`（#e5e5e5）描边。
- **Internal Padding:** 遵循 Pactor 卡片内边距 `--pactor-card-padding`（16px）；卡片内部网格 `gap: 12px`，标题与描述区用 `Card` 的 `title` / `description` 属性而非手写外部标题。
- **详情内嵌条目卡：** Run 卡片、事件行容器用外层普通 `div` 包裹（`1px solid var(--border, #e5e5e5)`、`border-radius: 8px` 或 `10px`、`padding: 10px`），并加稳定的语义属性（如 `data-run-id`、`data-token-id`）便于检索与自动化验证。

### Inputs / Fields
- **Style:** 白底（`--input-background` #ffffff）、1px `--input-border`（#cecece）描边、8px 圆角、标准高度 36px（`--pactor-control-height-md`）、字号 14px、常规内边距左 12px。
- **Focus:** 由 Pactor 控件接管焦点环（`--ring` #737373），不手写冲突的外发光。
- **Error / Disabled:** 表单错误统一收敛到面板顶部一个 `<div role="alert">` 文本条展示后端 `reason`（如 `agent_profile_disabled`、`max_attempts_exceeded`），不在每个字段下堆叠错误框；操作进行中给相关按钮设 `disabled` 防重入。
- **Props 注意（代码事实）：** Pactor `Input` 无障碍标签 prop 是驼峰 `ariaLabel`，`onChange` 直接回传字符串值而非 event；`Textarea` 独立使用时要配原生 `<label htmlFor>`；`Checkbox` 用 `label` + 布尔 `value` + `onChange(checked)`。

### Navigation
- **Style:** 窄图标浮轨（左侧圆角白底浮块）+ 应用菜单项，图标使用 Lucide（`gauge` / `folder` / `list` / `flag` / `inbox` / `users` / `settings`），菜单默认/hover/active 全部消费 `--navigation-*` 变量（hover 与 active 背景均为 `--navigation-item-*` 的浅灰 #f5f5f5，active 指示条为 `--primary`）。
- **二级面板：** 页面内的 `SavedQueryNavPanel` 等二级面板作为 270px 定宽白卡出现在主内容列左侧，不在里面堆砌与全局导航重复的入口。
- **文案语言：** 业务导航与按钮文案使用简体中文；避免遗留英文脚手架标题（如登录页默认的 `Pactor Shell` 文案属待替换项）。

### 签名面板（Signature Pattern）
- **Agent 执行面板 / 负载视图：** 采用「状态 Badge + 关键数字/attempt + 状态标签行 → 一句话摘要（`lastMessage` / `goal`）→ 紧凑操作按钮行（小尺寸 `Button`）→ 可展开事件明细流」的固定垂直节奏。事件明细每条一行，左侧 `第 N 次` 12px 灰字 + `type` Tag + 描述文本，`isStale` 晚到事件在行尾追加 `warning` 色「晚到结果·未生效」标签，做到结果可追溯但视觉不吵闹。

## Do's and Don'ts

### Do:
- **Do** 新增界面优先使用 Pactor（`@pactor-app/ui/components`）与 Pactor Pro（`@pactor-app/blocks` / `@pactor-pro/components`）已有纯 React 组件，尤其是 `Card / Button / Input / Textarea / Checkbox / Segmented / Badge / Tag / Statistic`；`Table / Dialog / Tabs / Drawer` 等内部依赖 DSL renderer 的组件不要脱离 DSL 直接裸用。
- **Do** 所有颜色、边框、圆角通过 `var(--border)`、`var(--primary)`、`var(--muted-foreground)`、`var(--radius)` 等 Pactor 语义变量消费，确保 `/settings/themes` 换肤与暗色模式不脱节。
- **Do** 多列布局统一写 `minmax(0, 1fr)` 与 `min-width: 0`，长 ID、长 secret、长 URL 配 `word-break: break-all` 或 `flex-wrap: wrap`。
- **Do** 状态徽标文案与颜色映射保持集中字典管理（如 Run 九态中文映射：排队中/运行中/等待输入/等待审批/已暂停/执行成功/执行失败/已取消/已失联），业务状态与执行 Run 状态文案在视觉上明确区分。
- **Do** 截图验收或 E2E 文案断言前等待约 250–400ms 或明确条件等待，避开按钮 variant 切换的颜色过渡中间帧。

### Don't:
- **Don't** 给业务卡片、详情容器或 Run 条目添加自定义投影阴影（保持 `--card-shadow: none` 的细线扁平感）。
- **Don't** 引入新的品牌强调色（如亮紫、渐变蓝紫背景）替代 `--primary` 墨黑主按钮；也避免使用紫蓝渐变文字、发光装饰球等通用模板装饰。
- **Don't** 写死浅色 hex（如 `color: '#333'`、`background: '#fff'` 不带变量回退）导致换肤或暗色模式失效；内联样式中允许 `var(--border, #e5e5e5)` 这种带兜底的语义变量写法。
- **Don't** 使用 Pactor `Button` 不支持的 variant/size（`outline`、`secondary`、`sm`）或指望 `Button` 透传 `data-testid` / `aria-label`。
- **Don't** 把 Bot 的高频运行日志直接渲染进普通评论流区域；摘要走带「Bot 摘要」标识的摘要卡，详细日志放在 Run 面板可折叠的事件流里。
