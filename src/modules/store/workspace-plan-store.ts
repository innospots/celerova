import type { JsonDatabase } from './json-database';

import { ProjectNotFoundError, ValidationError } from './errors';
import { canReadProject, getProjectById, listVisibleProjects } from './organization-store';

export interface WorkspacePlanItem {
  title: string;
  estimateDays: number;
  dependsOn: number | null;
}

export interface WorkspacePlanPreviewResult {
  reply: string;
  plan: {
    title: string;
    summary: string;
    items: WorkspacePlanItem[];
  };
  scope: {
    projectId: string | null;
    projectName: string;
    defaultProjectId: string | null;
  };
  actorId: string;
}

function withChain(prevTitle: string): WorkspacePlanItem {
  return { title: prevTitle, estimateDays: 2, dependsOn: null };
}

export function generateWorkspacePlanPreview(
  db: JsonDatabase,
  input: { workspaceId: string; actorId: string; message: string; projectId?: string | null },
): WorkspacePlanPreviewResult {
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (!message || message.length > 200) throw new ValidationError('invalid_message');

  const visibleProjects = listVisibleProjects(db, input.workspaceId, input.actorId);
  let projectName = '全部工作空间';
  let projectId: string | null = null;
  if (input.projectId) {
    const project = getProjectById(db, input.projectId);
    if (!project || project.workspaceId !== input.workspaceId || project.status !== 'active' || !canReadProject(db, project, input.actorId)) {
      throw new ProjectNotFoundError(input.projectId);
    }
    projectId = project.id;
    projectName = project.name;
  }
  const defaultProjectId = projectId ?? visibleProjects[0]?.id ?? null;

  const openCountRow = projectId
    ? (db.prepare("SELECT COUNT(*) AS c FROM task WHERE project_id = ? AND archived_at IS NULL AND status_category NOT IN ('done','canceled')").get(projectId) as { c: number })
    : (db.prepare("SELECT COUNT(*) AS c FROM task WHERE workspace_id = ? AND archived_at IS NULL AND status_category NOT IN ('done','canceled')").get(input.workspaceId) as { c: number });

  const segments = message.split(/[,，、;；\n]+/).map((s) => s.trim()).filter(Boolean);
  let items: WorkspacePlanItem[];
  let summary: string;

  if (segments.length >= 2) {
    const deduped = [...new Set(segments)].slice(0, 6);
    items = deduped.map((title, idx) => ({ title, estimateDays: idx % 2 === 0 ? 2 : 3, dependsOn: idx === 0 ? null : idx - 1 }));
    summary = deduped.slice(0, 3).map((s) => s.slice(0, 4)).join(' → ');
  } else if (message.includes('发布') || message.includes('上线')) {
    items = [
      withChain('需求范围与发布目标确认'),
      { title: '开发联调与构建验证', estimateDays: 3, dependsOn: 0 },
      { title: '测试验收与发布上线', estimateDays: 2, dependsOn: 1 },
    ];
    summary = '需求 → 开发 → 测试';
  } else {
    const topic = message.slice(0, 14);
    items = [
      withChain(`${topic} · 需求梳理`),
      { title: `${topic} · 执行实现`, estimateDays: 3, dependsOn: 0 },
      { title: `${topic} · 测试验收`, estimateDays: 2, dependsOn: 1 },
    ];
    summary = '梳理 → 执行 → 验收';
  }

  return {
    reply: `已结合「${projectName}」当前 ${openCountRow.c} 项未完成任务生成 ${items.length} 项计划预览（本地规则演示）。预览只展示在右侧对话中，不会覆盖中间工作区；点击「确认」后才会写入任务。`,
    plan: { title: '任务计划预览', summary, items },
    scope: { projectId, projectName, defaultProjectId },
    actorId: input.actorId,
  };
}
