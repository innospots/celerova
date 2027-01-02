export interface PageManifestEntry {
  id: string
  path: string
  title: string
  readyTestIds: string[]
  requiredTestIds?: string[]
  requiredTexts?: string[]
}

export const PRIMARY_PAGES: PageManifestEntry[] = [
  {
    id: 'workspace',
    path: '/workspace',
    title: '工作台',
    readyTestIds: ['workspace-workbench'],
    requiredTestIds: [
      'workspace-top-actions',
      'workspace-overview-stats',
      'workspace-project-list',
      'workspace-task-table',
      'risk-summary-text',
    ],
    requiredTexts: ['工作空间', '范围概览', '项目进度 / 风险摘要'],
  },
  {
    id: 'projects',
    path: '/projects',
    title: '项目',
    readyTestIds: ['project-workbench'],
    requiredTestIds: ['project-topbar', 'project-view-switcher', 'project-summary-bar'],
    requiredTexts: ['项目', '概览', '列表', '泳道', '甘特', '日历'],
  },
  {
    id: 'task-board',
    path: '/tasks/board',
    title: '任务视图',
    readyTestIds: ['task-board-view'],
    requiredTestIds: [
      'task-board-header',
      'task-board-filters',
      'task-board-body',
      'saved-query-nav-panel',
      'saved-query-list',
      'pinned-nav-list',
    ],
    requiredTexts: ['任务视图', '过滤标签与导航', '全部任务'],
  },
  {
    id: 'task-detail',
    path: '/tasks/detail?taskId=seed-1',
    title: '任务详情',
    readyTestIds: ['task-detail-page'],
    requiredTestIds: [
      'task-detail-left',
      'task-detail-center',
      'task-detail-right',
      'task-detail-goal',
      'task-detail-steps',
      'task-detail-deliverables',
      'task-detail-review-summary',
      'task-detail-status-actions',
      'task-detail-governance',
      'task-detail-activity',
    ],
    requiredTexts: ['目标', '步骤 / 执行计划', '交付与审核', '协作', '运行记录', '关联任务'],
  },
  {
    id: 'milestones',
    path: '/milestones',
    title: '里程碑',
    readyTestIds: ['milestones-view'],
    requiredTestIds: ['milestones-header', 'milestones-filters', 'milestones-table'],
    requiredTexts: ['里程碑', '里程碑列表', '新建里程碑'],
  },
  {
    id: 'messages',
    path: '/messages',
    title: '消息中心',
    readyTestIds: ['notification-center-view'],
    requiredTestIds: ['messages-header', 'messages-filters', 'notification-category-filter'],
    requiredTexts: ['消息中心', '订阅偏好', '全部标为已读'],
  },
  {
    id: 'members',
    path: '/members',
    title: '成员',
    readyTestIds: ['members-view'],
    requiredTestIds: [
      'members-header',
      'members-filters',
      'members-table',
      'members-stat-total',
      'members-stat-user',
      'members-stat-bot',
    ],
    requiredTexts: ['成员', '成员名册', '成员总数'],
  },
  {
    id: 'task-settings',
    path: '/tasks/settings',
    title: '配置中心',
    readyTestIds: ['task-settings-view'],
    requiredTestIds: ['settings-header', 'settings-body', 'task-fields-settings', 'type-bindings-card'],
    requiredTexts: ['设置', '任务属性字典', '类型字段绑定', '标签字典', '状态方案'],
  },
  {
    id: 'appearance',
    path: '/settings/themes',
    title: '外观与主题',
    readyTestIds: ['appearance-page'],
    requiredTexts: ['外观与主题', '主题风格', '实时预览', '保存并应用'],
  },
]
