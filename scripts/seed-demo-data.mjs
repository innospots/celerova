import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let BASE_URL = process.env.SEED_BASE_URL || 'http://localhost:3000';

function resolveJsonDir() {
  if (process.env.TASK_JSON_DIR) return path.resolve(process.env.TASK_JSON_DIR);
  const dbPath = process.env.TASK_DB_PATH || path.join(ROOT, '.data', 'tasks.sqlite');
  return path.resolve(dbPath).replace(/\.(sqlite3?|db)$/i, '') + '-json';
}

const DAY_MS = 86_400_000;
function dayOffset(offset) {
  const d = new Date(Date.now() + offset * DAY_MS);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

let seedState = 20261231;
function rand() {
  seedState = (seedState * 1664525 + 1013904223) >>> 0;
  return seedState / 0x100000000;
}
function pick(arr) {
  return arr[Math.floor(rand() * arr.length)];
}
function randInt(min, max) {
  return min + Math.floor(rand() * (max - min + 1));
}
function sample(arr, count) {
  const copy = [...arr];
  const out = [];
  while (copy.length && out.length < count) {
    out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  }
  return out;
}

let sessionCookie = '';
async function login() {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: process.env.SEED_USERNAME || 'admin', password: process.env.SEED_PASSWORD || 'admin123' }),
  });
  if (!res.ok) throw new Error(`登录失败：HTTP ${res.status} ${await res.text()}`);
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/pactor_demo_session=[^;]+/);
  if (!match) throw new Error('登录响应未返回会话 Cookie');
  sessionCookie = match[0];
}

const stats = { warnings: 0, created: {}, skipped: {} };
function bump(bucket, key) {
  stats[bucket][key] = (stats[bucket][key] || 0) + 1;
}

async function api(method, urlPath, body, opts = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      Cookie: sessionCookie,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = `${method} ${urlPath} -> HTTP ${res.status}: ${text.slice(0, 240)}`;
    if (opts.allowFail) {
      stats.warnings += 1;
      console.warn(`  [跳过] ${msg}`);
      return null;
    }
    throw new Error(msg);
  }
  return json;
}

function versionOf(body, fallback) {
  return body?.task?.version ?? body?.milestone?.version ?? body?.version ?? fallback;
}

const HUMAN_MEMBERS = [
  { id: 'u-chen', name: '陈远', role: 'admin' },
  { id: 'u-lin', name: '林晓雨', role: 'member' },
  { id: 'u-wang', name: '王梓涵', role: 'member' },
  { id: 'u-zhao', name: '赵一鸣', role: 'member' },
  { id: 'u-sun', name: '孙嘉怡', role: 'member' },
  { id: 'u-li', name: '李慕白', role: 'member' },
  { id: 'u-zhou', name: '周正', role: 'member' },
  { id: 'u-wu', name: '吴思远', role: 'member' },
];
const HUMAN_IDS = ['u-1', 'u-demo-1', ...HUMAN_MEMBERS.map((m) => m.id)];

const LABEL_SPECS = [
  { name: '版本发布', colorToken: 'sky' },
  { name: '用户体验', colorToken: 'violet' },
  { name: '技术债', colorToken: 'amber' },
  { name: '安全合规', colorToken: 'rose' },
  { name: '客户交付', colorToken: 'green' },
  { name: '性能优化', colorToken: 'sky' },
  { name: '数据与报表', colorToken: 'violet' },
  { name: '稳定性', colorToken: 'amber' },
  { name: '自动化测试', colorToken: 'green' },
  { name: '设计走查', colorToken: 'rose' },
  { name: '紧急 Hotfix', colorToken: 'rose' },
  { name: '探索预研', colorToken: 'gray' },
];

const FIELD_SPECS = [
  {
    fieldId: 'customerTier',
    key: 'customer_tier',
    label: '客户层级',
    valueType: 'enum',
    options: [
      { value: 'strategic', label: '战略客户' },
      { value: 'growth', label: '成长客户' },
      { value: 'internal', label: '内部需求' },
    ],
  },
  {
    fieldId: 'sprint',
    key: 'sprint_code',
    label: '迭代周期',
    valueType: 'enum',
    options: [
      { value: 's01', label: 'Sprint 01' },
      { value: 's02', label: 'Sprint 02' },
      { value: 's03', label: 'Sprint 03' },
      { value: 'backlog', label: 'Backlog' },
    ],
  },
  {
    fieldId: 'businessValue',
    key: 'business_value',
    label: '业务价值分',
    valueType: 'number',
    settings: { min: 1, max: 10 },
  },
  {
    fieldId: 'externalDocUrl',
    key: 'external_doc_url',
    label: '方案文档链接',
    valueType: 'url',
  },
];

const PROJECT_SPECS = [
  {
    name: 'Alpha 2.4 版本发布',
    productLine: '核心平台',
    ownerId: 'u-1',
    visibility: 'public',
    tasks: [
      ['制定 Alpha 2.4 发布范围与冻结清单', 'Feature'],
      ['灰度发布配置中心接入与开关校验', 'Task'],
      ['全量回归测试用例自动化执行', 'Test'],
      ['升级引导页与新手任务浮层走查', 'Task'],
      ['修复版本号比较导致的升级误判', 'Bug'],
      ['发布说明文档自动生成与人工校对', 'Task'],
      ['核心链路压测与容量基线确认', 'Test'],
      ['回滚演练与应急预案评审签字', 'Review'],
      ['修复灰度批次重复推送通知问题', 'Bug'],
      ['客户端与服务端兼容性矩阵核对', 'Test'],
      ['发布审批流与企业微信通知联动', 'Feature'],
      ['梳理发布窗口期值班表与联系人', 'Task'],
      ['排查灰度环境配置漂移告警', 'Bug'],
      ['多语言文案冻结与翻译包合并', 'Task'],
      ['发布看板指标口径与实时大盘对齐', 'Request'],
      ['灰度用户反馈日报自动汇总', 'Feature'],
      ['验证数据库变更脚本向前兼容', 'Test'],
      ['清理发布流水线历史遗留临时凭证', 'Bug'],
      ['准备 GA 上线 Go/No-Go 评审材料', 'Review'],
      ['发布后 24 小时核心指标巡检', 'Task'],
      ['归档 Alpha 2.3 发布资产与复盘纪要', 'Task'],
      ['企业客户定制包构建参数支持', 'Feature'],
    ],
  },
  {
    name: '企业权限与审计升级',
    productLine: '商业化安全',
    ownerId: 'u-1',
    visibility: 'public',
    tasks: [
      ['角色权限模型 RBAC v2 领域建模', 'Feature'],
      ['字段级权限矩阵配置界面联调', 'Task'],
      ['审计日志导出 CSV 与合规水印', 'Feature'],
      ['OIDC 单点登录回调异常兜底', 'Bug'],
      ['会话超时与异地登录强制下线策略', 'Feature'],
      ['敏感操作二次确认与审批留痕', 'Task'],
      ['跨项目数据隔离渗透测试', 'Test'],
      ['修复只读成员可见导出按钮的问题', 'Bug'],
      ['权限变更实时失效缓存刷新机制', 'Feature'],
      ['审计日志检索支持多条件组合筛选', 'Feature'],
      ['管理员操作审计周报订阅', 'Task'],
      ['组织架构同步冲突合并策略评审', 'Review'],
      ['修复权限缓存穿透导致偶发 403', 'Bug'],
      ['Bot API Token 最小权限范围收敛', 'Task'],
      ['访客角色数据脱敏展示验收', 'Test'],
      ['权限配置变更对比 Diff 视图', 'Feature'],
      ['历史项目成员权限迁移脚本', 'Task'],
      ['审计存储分区与冷热归档方案', 'Review'],
      ['登录失败锁定阈值可配置化', 'Feature'],
      ['第三方应用授权撤回链路测试', 'Test'],
      ['默认权限模板初始化检查', 'Task'],
      ['合规白皮书安全章节素材整理', 'Task'],
    ],
  },
  {
    name: '智能报表 2.0',
    productLine: '数据智能',
    ownerId: 'u-wang',
    visibility: 'public',
    tasks: [
      ['拖拽式图表构建器画布交互原型', 'Feature'],
      ['语义层指标口径统一注册中心', 'Feature'],
      ['报表定时推送邮件与群机器人配置', 'Task'],
      ['指标异常波动自动预警规则引擎', 'Feature'],
      ['仪表盘交叉下钻与联动筛选', 'Feature'],
      ['修复大数据量透视表渲染卡顿', 'Bug'],
      ['报表导出 Excel 列宽与格式还原', 'Bug'],
      ['查询结果二级缓存命中率压测', 'Test'],
      ['仪表盘分享链接有效期与密码保护', 'Task'],
      ['预置周报模板设计与视觉走查', 'Review'],
      ['指标血缘关系图谱可视化', 'Feature'],
      ['SQL 数据集参数注入安全防护', 'Test'],
      ['修复时区切换后日报日期偏移', 'Bug'],
      ['自定义维度分组与排序配置', 'Task'],
      ['数据集字段权限继承逻辑验证', 'Test'],
      ['移动端报表卡片自适应布局', 'Feature'],
      ['数据更新延迟提示横幅展示', 'Task'],
      ['智能问数自然语言解析准确率评估', 'Review'],
      ['清理废弃报表数据集与僵尸任务', 'Task'],
      ['报表订阅成员批量管理弹层', 'Request'],
      ['图表配色无障碍对比度校验', 'Test'],
      ['指标平台 OpenAPI 查询接口封装', 'Feature'],
    ],
  },
  {
    name: '移动端体验焕新',
    productLine: '客户端',
    ownerId: 'u-lin',
    visibility: 'public',
    tasks: [
      ['底部 Tab 导航改版与状态记忆', 'Feature'],
      ['任务详情手势返回与转场动画优化', 'Task'],
      ['列表页骨架屏与空状态插画替换', 'Task'],
      ['离线草稿箱本地缓存与冲突合并', 'Feature'],
      ['消息推送深链直达任务详情页', 'Feature'],
      ['修复弱网下重复提交创建任务问题', 'Bug'],
      ['深色模式对比度与品牌色适配', 'Task'],
      ['长列表虚拟滚动帧率性能测试', 'Test'],
      ['iOS 安全区底部遮挡兼容修复', 'Bug'],
      ['语音快捷创建任务转文字能力', 'Feature'],
      ['移动端筛选抽屉手势拖拽关闭优化', 'Task'],
      [' Crash 监控符号表自动上传接入', 'Task'],
      [' Android 折叠屏分栏适配验收', 'Test'],
      ['扫码邀请成员加入项目流程', 'Feature'],
      ['触摸热区最小尺寸无障碍走查', 'Test'],
      ['修复后台切回后聊天消息闪烁', 'Bug'],
      ['应用内更新弹窗频次控制策略', 'Task'],
      ['新手指引蒙层跳过与重看逻辑', 'Task'],
      ['移动端设计稿标注还原度走查', 'Review'],
      ['蓝牙外设扫码枪输入兼容测试', 'Test'],
      ['清理旧版首页废弃原生模块代码', 'Task'],
      ['移动办公场景流量消耗基线测试', 'Test'],
    ],
  },
  {
    name: '客户交付与生态集成',
    productLine: '解决方案',
    ownerId: 'u-wu',
    visibility: 'public',
    tasks: [
      ['Webhook 事件订阅重试与签名验签', 'Feature'],
      ['钉钉群机器人消息卡片模板适配', 'Feature'],
      ['Slack 双向消息同步指令解析', 'Feature'],
      ['客户私有化环境迁移工具包整理', 'Task'],
      ['沙箱演示环境一键开通脚本', 'Feature'],
      ['修复 OpenAPI 分页游标重复返回问题', 'Bug'],
      ['合作伙伴 SDK 鉴权示例代码补全', 'Task'],
      ['企业客户专属域名 SSL 证书自动续期', 'Feature'],
      ['交付验收清单标准模板制定', 'Review'],
      ['大客户历史数据导入字段映射校验', 'Test'],
      ['飞书多维表格数据双向同步插件', 'Feature'],
      ['客户成功健康度评分模型指标定义', 'Task'],
      ['修复 Webhook 重放导致库存重复扣减', 'Bug'],
      ['API 限流阈值与错误码文档更新', 'Task'],
      ['生态集成市场详情页文案撰写', 'Task'],
      ['第三方 OAuth 授权过期自动提醒', 'Feature'],
      ['重点客户年度续费风险评估访谈', 'Task'],
      ['集成网关超时与熔断压测', 'Test'],
      ['交付实施顾问产品操作培训材料', 'Task'],
      ['客户工单转产品需求自动同步规则', 'Feature'],
      ['海外客户邮件发送域名 SPF 配置', 'Bug'],
      ['季度生态伙伴联合解决方案评审', 'Review'],
    ],
  },
  {
    name: '基础设施稳定性专项',
    productLine: '基础架构',
    ownerId: 'u-zhou',
    visibility: 'public',
    tasks: [
      ['SQLite 慢查询索引重建与执行计划分析', 'Bug'],
      ['Redis 热 Key 拆分与本地缓存兜底', 'Feature'],
      ['K8s HPA 弹性伸缩阈值压测调优', 'Test'],
      ['核心服务全链路 Trace 采样率调整', 'Task'],
      ['P0 告警电话值班升级策略配置', 'Task'],
      ['对象存储跨地域容灾备份恢复演练', 'Test'],
      ['清理未关闭文件句柄泄漏隐患', 'Bug'],
      ['网关限流熔断降级预案桌面推演', 'Review'],
      ['日志采集采样降噪与磁盘占用治理', 'Task'],
      ['镜像构建多阶段缓存加速改造', 'Feature'],
      ['CI 流水线并发构建资源争抢排查', 'Bug'],
      ['证书到期巡检机器人自动提醒', 'Feature'],
      ['核心数据库连接池耗尽压测演练', 'Test'],
      ['服务依赖拓扑自动发现与染色', 'Feature'],
      ['混沌工程可用区断网故障演练', 'Test'],
      ['内部 DNS 解析超时抖动根因排查', 'Bug'],
      ['灰度发布批次间健康检查门禁', 'Feature'],
      ['月度 SLO 达成率统计与误差预算评审', 'Review'],
      ['预发环境配置与生产环境对齐核查', 'Task'],
      ['容器镜像高危漏洞扫描与升级', 'Bug'],
      ['监控大盘核心 SLI 指标补齐', 'Request'],
      ['灾备切换 RTO 目标测量与记录', 'Test'],
    ],
  },
];

const EXTRA_DEFAULT_PROJECT_TASKS = [
  ['梳理跨项目全局搜索体验优化点', 'Feature'],
  ['任务详情页右侧动态流加载性能优化', 'Task'],
  ['修复快速切换工作区时列表闪烁', 'Bug'],
  ['全局快捷键操作面板交互设计走查', 'Review'],
  ['统一各模块空状态插画与引导文案', 'Task'],
  ['个人工作台常用视图自定义排序', 'Feature'],
  ['验证任务批量归档后筛选计数准确性', 'Test'],
  ['补齐 WebSocket 断线重连兜底轮询', 'Bug'],
  ['整理季度产品路线图优先级假设', 'Task'],
  ['客服反馈高频问题 Top10 归因分析', 'Request'],
  ['第三方回调证书过期阻塞联调验收', 'Bug', 'blocked'],
  ['预发数据库连接池耗尽阻塞发布', 'Bug', 'blocked'],
  ['外部支付沙箱签名校验失败', 'Bug', 'blocked'],
  ['消息队列积压阻塞库存扣减验证', 'Bug', 'blocked'],
  ['测试环境身份服务不可用导致用例阻塞', 'Bug', 'blocked'],
  ['跨区网络专线抖动阻塞灰度放量', 'Bug', 'blocked'],
];

const MILESTONE_SPECS = [
  { projectIdx: 0, title: 'M1 功能冻结与回归准入', offset: 3, goal: '锁定 Alpha 2.4 功能范围，完成核心用例回归准入', criteria: '核心 P0/P1 用例通过率 100%，无未关闭阻塞级缺陷', mode: 'manual', lifecycle: 'active' },
  { projectIdx: 0, title: 'M2 灰度放量至 30% 客户', offset: 10, goal: '按白名单与企业分层逐步放量验证稳定性', criteria: '灰度期间核心 SLI 无劣化，回滚演练验证通过', mode: 'manual', lifecycle: 'pending_acceptance' },
  { projectIdx: 0, title: 'M3 Alpha 2.4 正式 GA', offset: 21, goal: '完成全量客户升级与发布复盘归档', criteria: '全量发布完成且 24 小时无 P0/P1 事故', mode: 'manual', lifecycle: 'not_started' },
  { projectIdx: 1, title: '权限内核 v2 上线', offset: -4, goal: '完成 RBAC v2 内核切换与旧权限数据迁移', criteria: '权限模型评审通过，数据迁移校验零差异', mode: 'manual', lifecycle: 'achieved' },
  { projectIdx: 1, title: '审计与合规能力验收', offset: 8, goal: '交付审计导出、字段级权限与操作留痕', criteria: '安全团队渗透测试通过，审计字段完整可追溯', mode: 'manual', lifecycle: 'pending_acceptance' },
  { projectIdx: 1, title: 'SSO 生态兼容认证', offset: 24, goal: '完成主流 IdP 厂商对接互认测试', criteria: 'Okta / Azure AD / Keycloak 联调全部通过', mode: 'manual', lifecycle: 'active' },
  { projectIdx: 2, title: '指标语义层 Beta', offset: 5, goal: '统一核心业务指标口径并开放查询 API', criteria: 'Top 50 核心指标口径对齐并上线注册中心', mode: 'manual', lifecycle: 'active' },
  { projectIdx: 2, title: '智能报表 2.0 正式版', offset: 16, goal: '交付拖拽图表、下钻联动与定时订阅完整闭环', criteria: '仪表盘核心交互通过 UAT 验收，性能压测达标', mode: 'auto', lifecycle: 'active' },
  { projectIdx: 2, title: '自然语言问数预研结项', offset: -8, goal: '验证自然语言生成查询的可行性与准确率边界', criteria: '内部评测集准确率超过 85% 并输出预研报告', mode: 'manual', lifecycle: 'achieved' },
  { projectIdx: 3, title: '移动端 5.0 视觉焕新内测', offset: 6, goal: '面向内部员工开放新版首页与任务流内测', criteria: 'Crash 率低于 0.1%，核心交互走查问题清零', mode: 'manual', lifecycle: 'active' },
  { projectIdx: 3, title: '移动端离线能力公测', offset: 19, goal: '发布离线草稿与弱网增强能力公测版本', criteria: '弱网场景数据不丢失，应用商店审核通过', mode: 'manual', lifecycle: 'not_started' },
  { projectIdx: 4, title: 'Q1 重点客户集成交付', offset: 12, goal: '完成首批战略客户 Webhook 与 IM 集成上线', criteria: '客户签署交付确认单，线上同步准确率 99.99%', mode: 'manual', lifecycle: 'pending_acceptance' },
  { projectIdx: 4, title: '生态开放平台文档门户', offset: 28, goal: '上线开发者文档门户与 SDK 示例中心', criteria: '文档覆盖率 100%，示例代码全部可运行', mode: 'manual', lifecycle: 'active' },
  { projectIdx: 5, title: '春节前稳定性保障封网', offset: 15, goal: '完成稳定性专项治理并进入假期封网期', criteria: '高危漏洞清零，核心链路容灾演练达标', mode: 'manual', lifecycle: 'active' },
  { projectIdx: 5, title: '核心存储高可用改造一期', offset: -10, goal: '完成慢查询治理与热 Key 拆分专项验收', criteria: '慢查询数量下降 80%，缓存命中率稳定在 95% 以上', mode: 'manual', lifecycle: 'achieved' },
  { projectIdx: 5, title: '旧监控告警通道下线', offset: -2, goal: '停用历史告警通道并迁移至统一告警中心', criteria: '所有告警规则迁移完成且连续两周无漏报', mode: 'manual', lifecycle: 'canceled' },
];

const AGENT_SPECS = [
  { displayName: '代码审查 Bot', skills: ['code-review', 'static-analysis', 'pr-summary'], claimMode: 'manual' },
  { displayName: '回归测试 Bot', skills: ['e2e-test', 'regression', 'flaky-triage'], claimMode: 'auto_assign' },
  { displayName: '文档助手 Bot', skills: ['release-notes', 'api-doc', 'translation'], claimMode: 'manual' },
  { displayName: '数据分析 Bot', skills: ['sql-query', 'metric-report', 'anomaly-detect'], claimMode: 'auto_assign' },
  { displayName: '发布巡检 Bot', skills: ['health-check', 'canary-watch', 'alert-triage'], claimMode: 'auto_assign' },
];

const COMMENT_BODIES = [
  '这版的交互逻辑我过了一遍，主流程已经顺畅，建议补充一下异常态下的兜底文案。',
  '接口联调环境已经部署好了，文档见下方链接，有问题随时在评论区 @ 我。',
  '刚才在灰度环境复现了一次，初步定位是缓存失效时间不一致导致的，正在出修复补丁。',
  '客户侧反馈比较急，希望能赶在本周冻结前合入，优先级我这边先调高了。',
  '补充了边界条件的单元测试，覆盖了空值、超长字符和并发重复提交三个场景。',
  '设计稿里的间距和圆角已按设计系统 token 对齐，麻烦 @王梓涵 再走查一遍视觉。',
  '这个改动会影响导出模块的字段顺序，需要同步更新一下帮助中心的截图。',
  '压测数据出来了：P95 从 820ms 降到 310ms，可以满足上线门槛，报告我放到交付物里了。',
  '和架构组对齐过了，这块先保持现有协议不变，后续放到 2.5 版本做统一收敛。',
  '阻塞点在外部支付的回调证书更新，对方运维说明天上午处理，我先挂起等待反馈。',
  '已补充埋点事件，上线后可以直接在漏斗报表里观察转化率变化。',
  '代码已提交 MR !482，包含完整的自测录屏，辛苦帮忙安排评审。',
  '这里建议加一个操作二次确认，避免批量误触后不好恢复。',
  '已按评审意见修改完第 3 点，剩下两个非阻塞建议放到下个迭代跟进。',
  '权限这块我用只读账号验证过了，按钮隐藏和接口 403 都符合预期。',
  '数据迁移脚本在预发跑了 3 次全部幂等通过，回滚脚本也验证过可以正常执行。',
  '移动端小屏下表格横向滚动有点别扭，建议把操作列固定在右侧。',
  '这个需求背后的客户诉求我补充一下背景：对方有 200+ 门店，每天需要按区域汇总数据。',
];

const RUN_STEP_LOGS = [
  '拉取任务上下文与关联文档完成，开始拆解执行步骤',
  '检索代码仓库相关模块，定位到 4 个核心文件',
  '生成初版修改方案并通过静态规则预检',
  '执行子任务流水线，已完成依赖模块编译',
  '运行集成测试套件，核心用例全部通过',
  '整理变更 Diff 与影响面说明，准备生成交付摘要',
];

const ARTIFACT_DELIVERABLES = [
  { title: '实现方案与代码变更说明', summary: '已完成核心逻辑实现、单元测试补充与自测验证。变更涉及 5 个文件，新增 42 个测试断言，全量回归通过。', links: ['/tasks/board', 'https://example.com/mr/482'] },
  { title: '自动化测试执行报告', summary: '执行 E2E 用例 128 条，通过 126 条，2 条因测试环境数据依赖跳过；未发现新增阻塞缺陷。', links: ['/workspace', 'https://example.com/reports/e2e-2091'] },
  { title: '数据分析洞察与指标看板', summary: '过去 14 天核心转化率提升 4.6%，主要来自新手引导第二步的流失下降；详细分群数据已整理。', links: ['/workspace', 'https://example.com/reports/metric-cohort'] },
  { title: '发布说明草稿 v1', summary: '已按功能新增、体验优化、问题修复三类整理发布说明，包含升级注意事项与已知问题列表。', links: ['https://example.com/docs/release-notes'] },
];

const PATHS = {
  Task: { todo: [], active: ['active'], review: ['active', 'review'], done: ['active', 'review', 'done'], canceled: ['canceled'] },
  Test: { todo: [], active: ['active'], review: ['active', 'review'], done: ['active', 'review', 'done'], canceled: ['canceled'] },
  Feature: { todo: [], active: ['active'], review: ['active', 'review'], done: ['active', 'review', 'done'], canceled: ['canceled'] },
  Bug: { todo: [], active: ['active'], blocked: ['active', 'blocked'], done: ['active', 'done'], canceled: ['canceled'] },
  Request: { todo: [], active: ['active'], done: ['active', 'done'] },
  Review: { todo: [], review: ['review'], done: ['review', 'done'] },
};

const TARGET_PATTERN = [
  'active', 'active', 'review', 'active', 'done', 'todo', 'blocked', 'active', 'review', 'done', 'active',
  'todo', 'blocked', 'review', 'done', 'active', 'active', 'done', 'blocked', 'todo', 'active', 'canceled',
];

function pickTypeFor(category, idx) {
  const pools = {
    active: ['Task', 'Feature', 'Task', 'Test', 'Bug', 'Feature'],
    review: ['Task', 'Feature', 'Test', 'Review', 'Task'],
    done: ['Task', 'Feature', 'Test', 'Bug', 'Review', 'Request'],
    todo: ['Task', 'Feature', 'Bug', 'Task', 'Test'],
    blocked: ['Bug'],
    canceled: ['Task', 'Feature'],
  };
  const pool = pools[category] || ['Task'];
  return pool[idx % pool.length];
}

function dueOffsetFor(category) {
  if (category === 'done') return randInt(-28, -2);
  const r = rand();
  if (r < 0.16) return randInt(-10, -1);
  if (r < 0.36) return randInt(0, 2);
  if (r < 0.8) return randInt(3, 21);
  return randInt(22, 40);
}

export async function runSeed({ baseUrl, db } = {}) {
  if (!db) throw new Error('runSeed 需要传入已初始化的 JsonDatabase 实例 db');
  if (baseUrl) BASE_URL = baseUrl;
  const jsonDir = resolveJsonDir();
  if (fs.existsSync(jsonDir)) {
    const backupPath = `${jsonDir}-backup-before-seed-${Date.now()}`;
    fs.cpSync(jsonDir, backupPath, { recursive: true });
    console.log(`已备份 JSON 数据目录到：${backupPath}`);
  }

  await login();
  console.log('已登录本地服务');

  const nowIso = new Date().toISOString();
  const insertPrincipal = db.prepare('INSERT OR IGNORE INTO principal (id, kind, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
  const insertMembership = db.prepare('INSERT INTO membership (workspace_id, principal_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(workspace_id, principal_id) DO UPDATE SET role = excluded.role');
  for (const m of HUMAN_MEMBERS) {
    insertPrincipal.run(m.id, 'user', m.name, 'active', nowIso, nowIso);
    insertMembership.run('ws-default', m.id, m.role, nowIso);
  }
  bump('created', 'humanMembersEnsured');

  const existingLabels = (await api('GET', '/api/v1/labels')).labels || [];
  const labelByName = new Map(existingLabels.map((l) => [l.name, l]));
  for (const spec of LABEL_SPECS) {
    if (labelByName.has(spec.name)) continue;
    const body = await api('POST', '/api/v1/labels', spec);
    labelByName.set(spec.name, body.label);
    bump('created', 'labels');
  }
  const allLabelIds = LABEL_SPECS.map((s) => labelByName.get(s.name)?.id).filter(Boolean);

  const existingFields = (await api('GET', '/api/v1/fields')).fields || [];
  for (const spec of FIELD_SPECS) {
    if (existingFields.some((f) => f.fieldId === spec.fieldId || f.key === spec.key)) continue;
    await api('POST', '/api/v1/fields', spec);
    bump('created', 'fields');
  }
  const bindings = FIELD_SPECS.map((s, i) => ({ fieldId: s.fieldId, required: false, sortOrder: i }));
  for (const typeId of ['Task', 'Feature', 'Bug', 'Test', 'Request', 'Review']) {
    await api('PUT', `/api/v1/task-types/${typeId}/fields`, { bindings }, { allowFail: true });
  }

  const existingProjects = (await api('GET', '/api/v1/projects')).projects || [];
  const projectByName = new Map(existingProjects.map((p) => [p.name, p]));
  const projects = [];
  for (const spec of PROJECT_SPECS) {
    let proj = projectByName.get(spec.name);
    if (!proj) {
      const body = await api('POST', '/api/v1/projects', {
        name: spec.name,
        ownerId: spec.ownerId,
        visibility: spec.visibility,
        productLine: spec.productLine,
      });
      proj = body.project;
      bump('created', 'projects');
    }
    projects.push({ ...spec, id: proj.id });
  }
  projects.push({ name: '默认工作区项目', id: 'proj-default', productLine: '核心平台', tasks: EXTRA_DEFAULT_PROJECT_TASKS, extraOnly: true });
  const allProjectIds = projects.map((p) => p.id);

  const upsertProjectMember = db.prepare(`INSERT INTO project_member (project_id, principal_id, role, created_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(project_id, principal_id) DO UPDATE SET role = excluded.role`);
  for (const proj of projects) {
    upsertProjectMember.run(proj.id, 'u-1', 'admin', nowIso);
    upsertProjectMember.run(proj.id, proj.ownerId || 'u-1', 'admin', nowIso);
    for (const uid of sample(HUMAN_IDS.filter((id) => id !== proj.ownerId && id !== 'u-1'), 6)) {
      upsertProjectMember.run(proj.id, uid, 'editor', nowIso);
    }
  }

  const existingProfiles = (await api('GET', '/api/v1/agent-profiles')).profiles || [];
  const profileByName = new Map(existingProfiles.map((p) => [p.displayName, p]));
  const agentProfiles = [];
  for (const spec of AGENT_SPECS) {
    let profile = profileByName.get(spec.displayName);
    if (!profile) {
      const body = await api('POST', '/api/v1/agent-profiles', {
        displayName: spec.displayName,
        skills: spec.skills,
        adapter: 'external-pull',
        claimMode: spec.claimMode,
        maxAttempts: 3,
        enabled: true,
        projectIds: allProjectIds,
      });
      profile = body.profile;
      bump('created', 'agentProfiles');
    }
    agentProfiles.push(profile);
    for (const pid of allProjectIds) {
      upsertProjectMember.run(pid, profile.principalId, 'editor', nowIso);
    }
  }

  const existingTaskKeys = new Set(
    db.prepare('SELECT project_id, title FROM task WHERE archived_at IS NULL').all().map((r) => `${r.project_id}|${r.title}`),
  );
  const tasks = [];
  for (const proj of projects) {
    const specs = proj.tasks.map(([title, hint, cat], idx) => ({ title, hint, idx, cat }));
    for (const { title, hint, idx, cat } of specs) {
      const key = `${proj.id}|${title}`;
      if (existingTaskKeys.has(key)) {
        bump('skipped', 'tasks');
        continue;
      }
      let targetCategory = TARGET_PATTERN[idx % TARGET_PATTERN.length];
      if (proj.extraOnly) targetCategory = cat ?? ['active', 'review', 'done', 'todo', 'active', 'review', 'done', 'active', 'todo', 'review'][idx % 10];
      const typeId = proj.extraOnly ? hint : (targetCategory === 'blocked' ? 'Bug' : pickTypeFor(targetCategory, idx));
      const safeCategory = PATHS[typeId][targetCategory] !== undefined ? targetCategory : 'active';
      const priority = pick(['urgent', 'high', 'high', 'normal', 'normal', 'normal', 'low']);
      const ownerId = proj.extraOnly ? pick(['u-1', 'u-1', 'u-demo-1', 'u-wang']) : (rand() < 0.42 ? 'u-1' : (proj.ownerId || pick(HUMAN_IDS)));
      const executorId = pick(HUMAN_IDS.filter((id) => id !== ownerId || rand() < 0.4));
      const dueOff = dueOffsetFor(safeCategory);
      const dueDate = dayOffset(dueOff);
      const startDate = dayOffset(dueOff - randInt(3, 13));
      const estimate = pick([1, 2, 3, 5, 8, 13]);
      const data = {
        customerTier: pick(['strategic', 'growth', 'internal']),
        sprint: safeCategory === 'done' ? pick(['s01', 's02']) : pick(['s02', 's03', 'backlog']),
        businessValue: randInt(3, 10),
        externalDocUrl: `https://example.com/specs/${proj.id.slice(0, 12)}-${idx + 1}`,
      };
      const createBody = await api('POST', '/api/v1/tasks', {
        typeId,
        projectId: proj.id,
        title,
        description: `背景与目标：围绕「${proj.name}」推进「${title}」。\n\n验收要点：\n1. 核心流程符合产品设计与交互走查要求\n2. 异常分支与权限边界具备完整兜底\n3. 单元测试与回归验证全部通过`,
        priority,
        ownerId,
        executorId,
        startDate,
        dueDate,
        estimate,
        data,
        idempotencyKey: `seed-v2-${proj.id}-${idx}-${title.length}`,
      });
      const created = createBody.task;
      let version = created.version;
      const chosenLabels = sample(allLabelIds, randInt(1, 3));
      if (chosenLabels.length) {
        const lb = await api('PUT', `/api/v1/tasks/${created.id}/labels`, { labelIds: chosenLabels, expectedVersion: version });
        version = versionOf(lb, version + 1);
      }
      for (const statusId of PATHS[typeId][safeCategory]) {
        const mv = await api('POST', '/api/tasks/commands', {
          type: 'task.move',
          itemId: created.id,
          targetColumnKey: statusId,
          expectedVersion: version,
        });
        version = versionOf(mv, version + 1);
      }
      tasks.push({ id: created.id, title, typeId, projectId: proj.id, category: safeCategory, version, ownerId, assigneeId: executorId, labelIds: chosenLabels });
      bump('created', 'tasks');
    }
  }
  console.log(`任务准备完成，本次新建 ${stats.created.tasks || 0} 条，跳过已存在 ${stats.skipped.tasks || 0} 条`);

  // Also index all non-archived tasks for relation/comment candidates
  const allTasksDb = db.prepare('SELECT id, project_id, status_category, version FROM task WHERE archived_at IS NULL').all();

  // Parents & relations (only among newly created tasks in the same project)
  for (const proj of projects) {
    const pt = tasks.filter((t) => t.projectId === proj.id);
    for (let i = 0; i + 5 < pt.length && i < 10; i += 5) {
      const parent = pt[i];
      for (const child of [pt[i + 3], pt[i + 4]]) {
        await api('PUT', `/api/v1/tasks/${child.id}/parent`, { parentId: parent.id, expectedVersion: child.version }, { allowFail: true });
        bump('created', 'parentLinks');
      }
    }
    for (let i = 0; i + 6 < pt.length; i += 3) {
      await api('POST', `/api/v1/tasks/${pt[i].id}/relations`, { targetTaskId: pt[i + 5].id, type: i % 2 === 0 ? 'depends_on' : 'relates_to' }, { allowFail: true });
      bump('created', 'relations');
    }
  }

  // Milestones
  const existingMilestones = (await api('GET', '/api/v1/milestones')).milestones || [];
  const milestoneByKey = new Map(existingMilestones.map((m) => [`${m.projectId}|${m.title}`, m]));
  const LIFECYCLE_STEPS = { active: ['active'], pending_acceptance: ['active', 'pending_acceptance'], achieved: ['active', 'pending_acceptance', 'achieved'], canceled: ['active', 'canceled'] };
  for (const spec of MILESTONE_SPECS) {
    const proj = projects[spec.projectIdx];
    const key = `${proj.id}|${spec.title}`;
    let ms = milestoneByKey.get(key);
    let msVersion = ms?.version || 1;
    if (!ms) {
      const body = await api('POST', '/api/v1/milestones', {
        projectId: proj.id,
        title: spec.title,
        goal: spec.goal,
        targetDay: dayOffset(spec.offset),
        ownerId: spec.projectIdx % 2 === 0 ? 'u-1' : proj.ownerId,
        acceptanceCriteria: spec.criteria,
        acceptanceMode: spec.mode,
      });
      ms = body.milestone;
      msVersion = ms.version;
      milestoneByKey.set(key, ms);
      bump('created', 'milestones');
    }
    const projTasks = tasks.filter((t) => t.projectId === proj.id);
    if (spec.lifecycle !== 'not_started' && projTasks.length) {
      const pool = spec.lifecycle === 'achieved' ? projTasks.filter((t) => t.category === 'done') : projTasks.filter((t) => t.category !== 'canceled');
      const chosen = pool.slice(0, spec.lifecycle === 'achieved' ? 4 : 7).map((t) => t.id);
      if (chosen.length) {
        const addRes = await api('POST', `/api/v1/milestones/${ms.id}/tasks`, { taskIds: chosen, primary: true, expectedVersion: msVersion }, { allowFail: true });
        if (addRes?.milestone) msVersion = addRes.milestone.version;
      }
    }
    const freshMs = await api('GET', `/api/v1/milestones/${ms.id}`, undefined, { allowFail: true });
    let currentLifecycle = freshMs?.milestone?.lifecycle ?? ms.lifecycle;
    msVersion = freshMs?.milestone?.version ?? msVersion;
    if (spec.lifecycle !== currentLifecycle) {
      const targetSteps = LIFECYCLE_STEPS[spec.lifecycle] || [];
      for (const step of targetSteps) {
        if (currentLifecycle === spec.lifecycle) break;
        const upd = await api('PATCH', `/api/v1/milestones/${ms.id}`, { lifecycle: step, expectedVersion: msVersion }, { allowFail: true });
        if (upd?.milestone) {
          currentLifecycle = upd.milestone.lifecycle;
          msVersion = upd.milestone.version;
        } else break;
      }
      bump('created', 'milestoneTransitions');
    }
  }

  // Comments, replies, edits, watchers (before runs so waiting_input runs are not woken prematurely)
  const commentable = tasks.filter((t) => t.category !== 'canceled');
  for (let i = 0; i < commentable.length; i += 2) {
    const t = commentable[i];
    const count = i % 6 === 0 ? 3 : 2;
    let lastCommentId = null;
    for (let j = 0; j < count; j++) {
      const body = COMMENT_BODIES[(i + j * 5) % COMMENT_BODIES.length];
      const mentions = j === 0 && i % 4 === 0 ? ['u-1'] : j === 1 ? [pick(HUMAN_IDS.filter((id) => id !== 'u-1'))] : undefined;
      const cRes = await api('POST', `/api/v1/tasks/${t.id}/comments`, { body, ...(mentions ? { mentions } : {}) }, { allowFail: true });
      const comment = cRes?.comment;
      if (comment && !lastCommentId) lastCommentId = comment.id;
      bump('created', 'comments');
    }
    if (lastCommentId && i % 3 === 0) {
      const rRes = await api('POST', `/api/v1/tasks/${t.id}/comments`, {
        body: '收到，我补充一下细节：目前已经和业务方确认过口径，今天下午下班前可以把更新后的版本发出来。',
        parentCommentId: lastCommentId,
        mentions: ['u-1'],
      }, { allowFail: true });
      if (rRes?.comment) bump('created', 'replies');
    }

    if (i % 3 === 0) {
      await api('POST', `/api/v1/tasks/${t.id}/watch`, {}, { allowFail: true });
      bump('created', 'watches');
    }
  }

  // Edit one of the comments via API on a couple tasks for comment revision history
  for (const t of commentable.slice(0, 6)) {
    const list = await api('GET', `/api/v1/tasks/${t.id}/comments`, undefined, { allowFail: true });
    const flatComments = Array.isArray(list?.comments) ? list.comments : Array.isArray(list) ? list : [];
    const own = flatComments.find((c) => c.createdBy === 'u-1' && !c.deleted);
    if (own) {
      await api('PATCH', `/api/v1/tasks/${t.id}/comments/${own.id || own.commentId}`, {
        body: `${own.body}（已补充：同步确认不影响历史存量数据）`,
        expectedVersion: own.version,
      }, { allowFail: true });
      bump('created', 'commentEdits');
    }
  }

  // Agent runs, artifacts and reviews
  const botPool = agentProfiles.map((p) => ({ profileId: p.id, principalId: p.principalId, name: p.displayName }));
  const runCandidates = sample(tasks.filter((t) => t.category !== 'canceled' && t.category !== 'todo'), 36);
  const activeRunTasks = new Set();
  const pendingReviewTasks = new Set();

  async function createClaimedRun(task, bot, progress, stepCount) {
    const rRes = await api('POST', `/api/v1/tasks/${task.id}/runs`, { profileId: bot.profileId }, { allowFail: true });
    if (!rRes?.run) return null;
    const run = rRes.run;
    const cRes = await api('POST', `/api/v1/runs/${run.id}/claim`, { leaseTtlSeconds: 600 }, { allowFail: true });
    if (!cRes?.leaseToken) return null;
    const leaseToken = cRes.leaseToken;
    const events = [];
    for (let i = 0; i < stepCount; i++) {
      events.push({ type: i % 3 === 1 ? 'progress' : 'log', message: RUN_STEP_LOGS[(i + stepCount) % RUN_STEP_LOGS.length], payload: { progress: Math.min(95, Math.round((progress * (i + 1)) / stepCount)) } });
    }
    if (events.length) {
      await api('POST', `/api/v1/runs/${run.id}/events`, { leaseToken, events }, { allowFail: true });
    }
    bump('created', 'runs');
    return { run, leaseToken };
  }

  async function reportRun(task, handle, status, message, extra = {}) {
    const r = await api('POST', `/api/v1/runs/${handle.run.id}/report`, {
      leaseToken: handle.leaseToken,
      status,
      message,
      ...extra,
    }, { allowFail: true });
    return r;
  }

  for (let i = 0; i < runCandidates.length; i++) {
    const task = runCandidates[i];
    const bot = botPool[i % botPool.length];
    const scenario = i % 9;

    if (scenario === 0 || scenario === 1) {
      const handle = await createClaimedRun(task, bot, randInt(25, 80), randInt(3, 5));
      if (!handle) continue;
      await reportRun(task, handle, 'running', '正在按拆解步骤推进执行，定期同步进度', { progress: randInt(35, 85) });
      activeRunTasks.add(task.id);
      bump('created', 'runRunning');
    } else if (scenario === 2) {
      const handle = await createClaimedRun(task, bot, 45, 3);
      if (!handle) continue;
      await reportRun(task, handle, 'waiting_input', '需要确认灰度客户名单范围与回滚触发阈值，请在本评论区直接回复确认', { progress: 45 });
      activeRunTasks.add(task.id);
      bump('created', 'runWaitingInput');
    } else if (scenario === 3) {
      const handle = await createClaimedRun(task, bot, 78, 4);
      if (!handle) continue;
      await reportRun(task, handle, 'waiting_approval', '变更已就绪，涉及线上配置修改，请审批后继续执行', { progress: 78 });
      activeRunTasks.add(task.id);
      bump('created', 'runWaitingApproval');
    } else if (scenario === 4 || scenario === 5) {
      const handle = await createClaimedRun(task, bot, 100, 5);
      if (!handle) continue;
      const del = ARTIFACT_DELIVERABLES[(i + scenario) % ARTIFACT_DELIVERABLES.length];
      const rep = await reportRun(task, handle, 'succeeded', '执行完成，已生成可验收交付物并提交审核', {
        progress: 100,
        artifact: { title: `${task.title} · ${del.title}`, summary: del.summary, links: del.links },
        submitForReview: true,
        reviewerId: 'u-1',
        criteria: '核对交付摘要完整性、测试结果与影响面说明是否满足验收标准',
      });
      if (rep?.ok !== false) {
        pendingReviewTasks.add(task.id);
        bump('created', 'reviewsSubmitted');
        const mode = i % 4;
        if (mode !== 0) {
          const reviewsBody = await api('GET', `/api/v1/tasks/${task.id}/reviews`, undefined, { allowFail: true });
          const pending = (reviewsBody?.reviews || []).find((rv) => rv.status === 'pending');
          if (pending) {
            const approve = mode === 1 || mode === 2;
            const dec = await api('PATCH', `/api/v1/tasks/${task.id}/reviews/${pending.id}`, {
              decision: approve ? 'approved' : 'changes_requested',
              reviewNote: approve ? '验收通过：交付内容完整，测试与指标结论可信，同意归档。' : '部分边界场景缺少验证数据，请补充异常分支压测结果后重新提交。',
              expectedVersion: pending.version,
            }, { allowFail: true });
            if (dec) {
              pendingReviewTasks.delete(task.id);
              bump('created', approve ? 'reviewsApproved' : 'reviewsRejected');
              if (!approve && !activeRunTasks.has(task.id)) {
                // Follow-up fix run that succeeds with artifact v2 (left without review or pending)
                const retry = await createClaimedRun(task, bot, 100, 3);
                if (retry) {
                  await reportRun(task, retry, 'succeeded', '已补充异常分支压测数据并重新生成报告', {
                    progress: 100,
                    artifact: { title: del.title + '（修订版）', summary: del.summary + ' 已补充异常分支与边界场景验证数据。', links: del.links },
                    submitForReview: true,
                    reviewerId: 'u-1',
                    criteria: '复核修订版压测数据与验收标准符合度',
                  });
                  pendingReviewTasks.add(task.id);
                }
              }
            }
          }
        }
      }
    } else if (scenario === 6) {
      const handle = await createClaimedRun(task, bot, 100, 4);
      if (!handle) continue;
      const del = ARTIFACT_DELIVERABLES[i % ARTIFACT_DELIVERABLES.length];
      const rep = await reportRun(task, handle, 'succeeded', '分析任务已完成，结果摘要已归档，无需走评审流程', {
        progress: 100,
        artifact: { title: del.title, summary: del.summary, links: del.links },
        submitForReview: false,
      });
      if (rep?.ok !== false) bump('created', 'artifactsOnly');
    } else {
      const handle = await createClaimedRun(task, bot, 60, 3);
      if (!handle) continue;
      const rep = await reportRun(task, handle, 'failed', '执行测试环境连接超时（ETIMEDOUT），已保留现场快照，建议排查沙箱网络策略后重试', { progress: 62 });
      if (rep?.ok !== false) bump('created', 'runsFailed');
      if (i % 18 === 7) {
        const retry = await createClaimedRun(task, bot, 100, 4);
        if (retry) {
          await reportRun(task, retry, 'succeeded', '重试执行成功，环境网络已恢复，交付摘要已生成', {
            progress: 100,
            artifact: { title: `${task.title} · 重试执行报告`, summary: '重试后全链路检查通过，已输出完整结果清单。', links: ['/workspace'] },
            submitForReview: false,
          });
        }
      }
    }
  }
  console.log('Run 与审核流转完成');

  // Saved queries & navigation pins
  const SAVED_SPECS = [
    { name: '高优与紧急任务池', share: 'team', defaultView: 'board', icon: null, filter: { kind: 'cond', fieldId: 'priority', op: 'in', value: ['urgent', 'high'] }, sort: [{ fieldId: 'dueDate', direction: 'asc' }], groupBy: ['statusCategory'] },
    { name: '待审核交付池', share: 'team', defaultView: 'list', icon: null, filter: { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'review' }, sort: [{ fieldId: 'updatedAt', direction: 'desc' }], groupBy: [] },
    { name: '我负责的进行中任务', share: 'personal', defaultView: 'list', icon: null, filter: { kind: 'group', op: 'and', children: [{ kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'u-1' }, { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'active' }] }, sort: [{ fieldId: 'priority', direction: 'desc' }], groupBy: ['projectId'] },
    { name: 'Bug 缺陷专项跟踪', share: 'team', defaultView: 'board', icon: null, filter: { kind: 'cond', fieldId: 'typeId', op: 'eq', value: 'Bug' }, sort: [{ fieldId: 'dueDate', direction: 'asc' }], groupBy: ['statusCategory'] },
    { name: '本周临期未完成任务', share: 'team', defaultView: 'table', icon: null, filter: { kind: 'group', op: 'and', children: [{ kind: 'cond', fieldId: 'dueDate', op: 'lte', value: dayOffset(7) }, { kind: 'cond', fieldId: 'statusCategory', op: 'notIn', value: ['done', 'canceled'] }] }, sort: [{ fieldId: 'dueDate', direction: 'asc' }], groupBy: ['assignee'] },
    { name: '新功能特性全景', share: 'team', defaultView: 'board', icon: null, filter: { kind: 'cond', fieldId: 'typeId', op: 'eq', value: 'Feature' }, sort: [{ fieldId: 'createdAt', direction: 'desc' }], groupBy: ['projectId'] },
  ];
  const existingSq = (await api('GET', '/api/v1/saved-queries')).savedQueries || [];
  const sqByName = new Map(existingSq.map((s) => [s.name, s]));
  const savedQueries = [];
  for (const s of SAVED_SPECS) {
    let sq = sqByName.get(s.name);
    if (!sq) {
      const body = await api('POST', '/api/v1/saved-queries', s, { allowFail: true });
      sq = body?.savedQuery;
      if (sq) bump('created', 'savedQueries');
    }
    if (sq) savedQueries.push(sq);
  }
  const existingNav = (await api('GET', '/api/v1/navigation')).entries || [];
  const pinnedRefs = new Set(existingNav.map((n) => n.refId || n.ref_id));
  for (const sq of savedQueries.slice(0, 5)) {
    if (pinnedRefs.has(sq.id)) continue;
    await api('POST', '/api/v1/navigation', { kind: 'savedQuery', refId: sq.id, title: sq.name, defaultView: sq.defaultView }, { allowFail: true });
    bump('created', 'navigationPins');
  }

  // Direct SQL: curated mention notifications for u-1 (idempotent by dedupe_key) + staggered bot heartbeats
  const mentionNotifStmt = db.prepare(`INSERT INTO notification
    (id, workspace_id, recipient_id, kind, title, body, task_id, actor_id, dedupe_key, aggregate_count, read_at, snoozed_until, last_event_at, created_at, updated_at)
    VALUES (?, 'ws-default', 'u-1', ?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?, ?)
    ON CONFLICT(recipient_id, dedupe_key) DO NOTHING`);
  const mentionTasks = tasks.slice(0, 18);
  const mentionCopy = [
    ['mention', '林晓雨 在评论中提到了你', '「设计系统与字段矩阵联调部分我整理好了，@演示管理员 帮忙看下优先级排期是否合理。」'],
    ['mention', '陈远 在方案评审中提到了你', '「RBAC v2 的缓存失效策略有两种实现，@演示管理员 倾向哪种？我整理了对比如下。」'],
    ['mention', '代码审查 Bot 在任务中提到了你', '「静态扫描发现 2 处潜在权限绕过风险，已生成修复建议，请 @演示管理员 确认处理口径。」'],
    ['overdue_blocked', '任务已逾期且处于阻塞状态', '「跨部门联调外部依赖未按期交付，任务已逾期 3 天，需要协调资源推进解除阻塞。」'],
    ['mention', '王梓涵 在需求评审中提到了你', '「客户层级字段的枚举值需要和业务线统一，@演示管理员 看下是否合并为三级。」'],
    ['overdue_blocked', '里程碑关联任务存在逾期风险', '「当前里程碑剩余 4 个必交付任务未完结，其中 2 个已逾期，请关注验收排期。」'],
  ];
  mentionTasks.forEach((t, i) => {
    const [kind, title, bodyText] = mentionCopy[i % mentionCopy.length];
    const ts = new Date(Date.now() - i * 35 * 60 * 1000).toISOString();
    const readAt = i % 3 === 1 ? ts : null;
    mentionNotifStmt.run(`ntf_seed_v2_${i + 1}`, kind, title, bodyText.replace('「', `${t.title}」`), t.id, kind === 'mention' ? pick(['u-lin', 'u-chen', 'u-wang']) : 'u-zhou', `seed-v2-notif-${i + 1}`, readAt, ts, ts, ts);
    bump('created', 'seedNotifications');
  });

  const hbStmt = db.prepare('UPDATE agent_profile SET last_heartbeat_at = ?, updated_at = ? WHERE id = ?');
  agentProfiles.forEach((p, i) => {
    const ts = i < 4 ? new Date(Date.now() - i * 8000).toISOString() : new Date(Date.now() - (i - 2) * 3600 * 1000).toISOString();
    hbStmt.run(ts, nowIso, p.id);
  });

  db.flushSync?.();

  // Final DB summary
  const summaryDb = db;
  const one = (sql, ...args) => summaryDb.prepare(sql).get(...args);
  const summary = {
    projects: one('SELECT COUNT(*) c FROM project WHERE status = ?', 'active')?.c,
    tasks: one('SELECT COUNT(*) c FROM task WHERE archived_at IS NULL')?.c,
    tasksByCategory: summaryDb.prepare('SELECT status_category k, COUNT(*) c FROM task WHERE archived_at IS NULL GROUP BY status_category ORDER BY c DESC').all(),
    milestonesByLifecycle: summaryDb.prepare('SELECT lifecycle k, COUNT(*) c FROM milestone WHERE archived_at IS NULL GROUP BY lifecycle').all(),
    labels: one('SELECT COUNT(*) c FROM label WHERE lifecycle = ?', 'active')?.c,
    members: one('SELECT COUNT(*) c FROM membership')?.c,
    agentProfiles: one('SELECT COUNT(*) c FROM agent_profile')?.c,
    runsByStatus: summaryDb.prepare('SELECT status k, COUNT(*) c FROM run GROUP BY status').all(),
    reviewsByStatus: summaryDb.prepare('SELECT status k, COUNT(*) c FROM review GROUP BY status').all(),
    artifacts: one('SELECT COUNT(*) c FROM artifact')?.c,
    comments: one('SELECT COUNT(*) c FROM comment WHERE deleted_at IS NULL')?.c,
    notificationsForU1: one("SELECT COUNT(*) c FROM notification WHERE recipient_id = 'u-1'")?.c,
    unreadForU1: one("SELECT COUNT(*) c FROM notification WHERE recipient_id = 'u-1' AND read_at IS NULL")?.c,
    savedQueries: one('SELECT COUNT(*) c FROM saved_query')?.c,
    relations: one('SELECT COUNT(*) c FROM relation')?.c,
    activities: one('SELECT COUNT(*) c FROM activity')?.c,
  };
  console.log('\n=== 造数完成汇总 ===');
  console.log(JSON.stringify(summary, null, 2));
  console.log(`脚本内非阻塞跳过告警数：${stats.warnings}`);
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'init-demo-data.mjs'), '--force'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });
  process.exit(result.status ?? 1);
}
