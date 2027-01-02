import type { PrototypeStore } from '../../shared/prototype-store.js'
import { actorName, requireProject } from '../../shared/domain.js'
import { projectToApi } from '../../shared/serializers.js'
import { notFound } from '../../shared/errors.js'

export class WorkspaceStore {
  constructor(private readonly store: PrototypeStore) {}

  get(actorId: string): Record<string, unknown> {
    const workspace = this.store.db.workspace[0]
    if (!workspace) notFound('工作空间不存在')
    const projects = this.store.db.project
      .filter((project) => project.status === 'active')
      .map(projectToApi)
    const tasks = this.store.db.task.filter((task) => task.archived_at === null)
    const unread = this.store.db.notification.filter(
      (notification) => notification.recipient_id === actorId && !notification.read_at,
    ).length
    return {
      workspace: {
        id: workspace.id,
        name: workspace.name,
        timezone: workspace.timezone,
        createdAt: workspace.created_at,
        updatedAt: workspace.updated_at,
      },
      id: workspace.id,
      name: workspace.name,
      timezone: workspace.timezone,
      user: { id: actorId, name: actorName(this.store, actorId) },
      projects,
      currentProjectId: projects[0]?.id ?? null,
      counts: {
        projects: projects.length,
        tasks: tasks.length,
        openTasks: tasks.filter((task) => !['done', 'canceled'].includes(String(task.status_category))).length,
        members: this.store.db.membership.length,
        milestones: this.store.db.milestone.filter((entry) => entry.archived_at === null).length,
        unreadNotifications: unread,
      },
    }
  }

  previewPlan(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const message = typeof body.message === 'string' ? body.message.trim() : ''
    if (!message || message.length > 200) {
      throw new Error('invalid_message')
    }
    let projectId: string | null = null
    let projectName = '全部工作空间'
    if (typeof body.projectId === 'string' && body.projectId) {
      const project = requireProject(this.store, body.projectId)
      projectId = String(project.id)
      projectName = String(project.name)
    }
    const openTasks = this.store.db.task.filter(
      (task) =>
        task.archived_at === null &&
        !['done', 'canceled'].includes(String(task.status_category)) &&
        (projectId === null || task.project_id === projectId),
    ).length
    const segments = message
      .split(/[,，、;；\n]+/)
      .map((part) => part.trim())
      .filter(Boolean)
    const items =
      segments.length >= 2
        ? [...new Set(segments)].slice(0, 6).map((title, index) => ({
            title,
            estimateDays: index % 2 === 0 ? 2 : 3,
            dependsOn: index === 0 ? null : index - 1,
          }))
        : message.includes('发布') || message.includes('上线')
          ? [
              { title: '需求范围与发布目标确认', estimateDays: 2, dependsOn: null },
              { title: '开发联调与构建验证', estimateDays: 3, dependsOn: 0 },
              { title: '测试验收与发布上线', estimateDays: 2, dependsOn: 1 },
            ]
          : [
              { title: `${message.slice(0, 14)} · 需求梳理`, estimateDays: 2, dependsOn: null },
              { title: `${message.slice(0, 14)} · 执行实现`, estimateDays: 3, dependsOn: 0 },
              { title: `${message.slice(0, 14)} · 测试验收`, estimateDays: 2, dependsOn: 1 },
            ]
    return {
      reply: `已结合「${projectName}」当前 ${openTasks} 项未完成任务生成 ${items.length} 项计划预览（内存 Mock）。预览只展示在页面中，确认后才会写入任务。`,
      plan: {
        title: '任务计划预览',
        summary: items
          .slice(0, 3)
          .map((item) => item.title.slice(0, 4))
          .join(' → '),
        items,
      },
      scope: { projectId, projectName, defaultProjectId: projectId ?? this.store.db.project[0]?.id ?? null },
      actorId,
    }
  }
}
