'use client';

import { AvatarGroup, Badge, Button, Flex, Message, Progress, Separator, Statistic, Text, type AvatarProps } from '@pactor-app/ui/components';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pactor-app/ui/ui';
import { useEffect, useState } from 'react';

import { apiPath, withQuery } from '../../shared/api/contract-path'
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils'

interface ProjectDetailRecord {
  id: string;
  name: string;
  ownerId?: string | null;
  visibility?: string;
  productLine?: string | null;
  status?: string;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
}

interface ProjectMemberItem {
  id: string;
  name: string;
  kind?: string;
  role?: string;
}

interface ProjectTaskStatItem {
  id: string;
  projectId: string;
  statusCategory: string;
  dueDate?: string | null;
}

interface ProjectMilestoneDetailItem {
  id: string;
  projectId: string;
  title?: string;
  name?: string;
  targetDay?: string | null;
  targetDate?: string | null;
  dueDate?: string | null;
  lifecycle?: string;
}

const ROLE_LABELS: Record<string, string> = {
  admin: '管理员',
  owner: '负责人',
  editor: '编辑者',
  viewer: '查看者',
  member: '成员',
};

const LIFECYCLE_LABELS: Record<string, string> = {
  not_started: '未开始',
  active: '进行中',
  achieved: '已达成',
  archived: '已归档',
};

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.reason ?? data.error ?? `HTTP ${res.status}`));
  return data;
}

function dayText(value: string | null | undefined): string {
  return value ? String(value).slice(0, 10) : '未设置';
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const ROLE_GROUP_ORDER = ['owner', 'admin', 'editor', 'viewer', 'member'];

function groupByRole(members: ProjectMemberItem[]): Array<{ role: string; label: string; list: ProjectMemberItem[] }> {
  const byRole = new Map<string, ProjectMemberItem[]>();
  for (const m of members) {
    const role = m.role && ROLE_LABELS[m.role] ? m.role : 'member';
    const list = byRole.get(role) ?? [];
    list.push(m);
    byRole.set(role, list);
  }
  return ROLE_GROUP_ORDER
    .filter((role) => byRole.has(role))
    .map((role) => ({
      role,
      label: ROLE_LABELS[role] ?? role,
      list: byRole.get(role)!,
    }));
}

function roleSummaryOf(members: ProjectMemberItem[]): string {
  const counts = new Map<string, number>();
  for (const m of members) {
    const key = m.role && ROLE_LABELS[m.role] ? m.role : 'member';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return ROLE_GROUP_ORDER
    .filter((role) => (counts.get(role) ?? 0) > 0)
    .map((role) => `${ROLE_LABELS[role]} ${counts.get(role)}`)
    .join(' · ');
}

function toAvatarItems(members: ProjectMemberItem[]): AvatarProps[] {
  return members.map((m) => {
    if (m.kind !== 'bot') return { name: m.name, alt: m.name, kind: 'user' };
    const base = m.name.replace(/\s*bot$/i, '').trim();
    return {
      name: m.name,
      alt: m.name,
      kind: 'user',
      fallback: Array.from(base).slice(0, 2).join('') || 'Bot',
    };
  });
}

export function ProjectDetailDialog(props: {
  projectId: string | null;
  onClose: () => void;
  fetcher?: FieldsFetcher;
  onOpenProject?: (projectId: string) => void;
}) {
  if (!props.fetcher) {
    throw new Error('ProjectDetailDialog requires the console fetcher')
  }
  const fetcher = props.fetcher
  const { projectId } = props;
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [project, setProject] = useState<ProjectDetailRecord | null>(null);
  const [projectMembers, setProjectMembers] = useState<ProjectMemberItem[]>([]);
  const [memberNames, setMemberNames] = useState<Map<string, string>>(new Map());
  const [tasks, setTasks] = useState<ProjectTaskStatItem[]>([]);
  const [milestones, setMilestones] = useState<ProjectMilestoneDetailItem[]>([]);

  useEffect(() => {
    if (!projectId) {
      setProject(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    Promise.all([
      fetcher(apiPath('celerova.project.get', { id: projectId })).then(parseJson),
      fetcher(apiPath('celerova.project.list-members', { id: projectId })).then(parseJson).catch(() => ({ members: [] })),
      fetcher(apiPath('celerova.member.list')).then(parseJson).catch(() => ({ members: [] })),
      fetcher(withQuery(apiPath('celerova.task.list'), { limit: 500 })).then(parseJson).catch(() => ({ rows: [] })),
      fetcher(withQuery(apiPath('celerova.milestone.list'), { limit: 200 })).then(parseJson).catch(() => ({ milestones: [] })),
    ]).then(([pBody, pmBody, mBody, tBody, msBody]) => {
      if (cancelled) return;
      const p = pBody.project as ProjectDetailRecord | undefined;
      setProject(p ?? null);
      setProjectMembers(Array.isArray(pmBody.members) ? (pmBody.members as ProjectMemberItem[]) : []);
      const wsMembers = Array.isArray(mBody.members) ? (mBody.members as Array<{ id: string; name: string }>) : [];
      const nameMap = new Map(wsMembers.map((m) => [m.id, m.name]));
      if (Array.isArray(pmBody.members)) {
        for (const m of pmBody.members as ProjectMemberItem[]) {
          if (m?.id && m.name) nameMap.set(m.id, m.name);
        }
      }
      setMemberNames(nameMap);
      const allTasks = Array.isArray(tBody.rows) ? (tBody.rows as ProjectTaskStatItem[]) : [];
      setTasks(allTasks.filter((t) => t.projectId === projectId && t.statusCategory !== 'canceled'));
      const allMilestones = Array.isArray(msBody.milestones) ? (msBody.milestones as ProjectMilestoneDetailItem[]) : [];
      setMilestones(allMilestones.filter((m) => m.projectId === projectId));
    }).catch((err) => {
      if (!cancelled) {
        setProject(null);
        setLoadError(err instanceof Error ? err.message : String(err));
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [fetcher, projectId, reloadNonce]);

  const doneCount = tasks.filter((t) => t.statusCategory === 'done').length;
  const reviewCount = tasks.filter((t) => t.statusCategory === 'review').length;
  const blockedCount = tasks.filter((t) => t.statusCategory === 'blocked').length;
  const ratePct = tasks.length > 0 ? Math.round((doneCount / tasks.length) * 100) : 0;
  const today = localToday();
  const overdueCount = tasks.filter(
    (t) => !['done', 'canceled'].includes(t.statusCategory) && Boolean(t.dueDate) && String(t.dueDate).slice(0, 10) < today,
  ).length;
  const ownerName = project?.ownerId ? (memberNames.get(project.ownerId) ?? project.ownerId) : '未设置';
  const userMembers = projectMembers.filter((m) => m.kind !== 'bot');
  const botMembers = projectMembers.filter((m) => m.kind === 'bot');

  const handleOpenProject = () => {
    if (!project) return;
    if (props.onOpenProject) props.onOpenProject(project.id);
    else window.location.assign(`/projects?projectId=${encodeURIComponent(project.id)}`);
  };

  return (
    <Dialog open={projectId !== null} onOpenChange={(open: boolean) => { if (!open) props.onClose(); }}>
      <DialogContent
        data-testid="project-detail-dialog"
        className="sm:max-w-2xl max-h-[85vh] overflow-y-auto"
        closeLabel="关闭详情"
      >
        <DialogHeader>
          <DialogTitle>{project?.name ?? '项目详情'}</DialogTitle>
          <DialogDescription>{project ? `项目 ID：${project.id}` : '正在准备项目详情'}</DialogDescription>
        </DialogHeader>

        {loading && !project ? <Text type="secondary">正在加载项目详情…</Text> : null}
        {loadError ? (
          <Flex gap={8} align="center">
            <Message content={loadError} variant="error" />
            <Button text="重试" size="small" variant="text" className="btn-quiet" onClick={() => setReloadNonce((n) => n + 1)} />
          </Flex>
        ) : null}

        {project ? (
          <Flex direction="vertical" gap={14} align="start" style={{ width: '100%' }}>
            <Flex gap={10} align="center" wrap>
              <Badge text={project.visibility === 'public' ? '公开' : '私有'} tone={project.visibility === 'public' ? 'info' : 'neutral'}  />
              <Badge text={project.status === 'archived' ? '已归档' : '进行中'} tone={project.status === 'archived' ? 'neutral' : 'success'}  />
              <Badge text={`负责人：${ownerName}`} variant="outline" />
              <Text size="small" type="secondary">{`产品线：${project.productLine ?? '未设置'}`}</Text>
            </Flex>

            <div data-testid="project-detail-stats" style={{ width: '100%', display: 'grid', gap: 10 }}>
              <Flex gap={24} wrap>
                <Statistic title="任务总数" value={tasks.length} />
                <Statistic title="已完成" value={doneCount} />
                <Statistic title="待审核" value={reviewCount} />
                <Statistic title="阻塞" value={blockedCount} />
                <Statistic title="逾期" value={overdueCount} />
              </Flex>
              <Progress value={ratePct} />
              <Text size="small" type="secondary">{`完成率 ${ratePct}%`}</Text>
            </div>

            <Separator style={{ margin: 0, width: '100%' }} />

            <div data-testid="project-detail-members" style={{ width: '100%', display: 'grid', gap: 10 }}>
              <Text strong size="small">{`项目成员（${projectMembers.length}）`}</Text>
              {projectMembers.length === 0 ? (
                <Text size="small" type="secondary">暂无项目成员记录</Text>
              ) : (
                <div className="project-member-split">
                  {userMembers.length > 0 ? (
                    <div data-testid="project-member-category-user" className="project-member-avatar-block">
                      <div className="project-member-group-heading">
                        <Badge text="人员" tone="neutral"  />
                        <Text size="small" type="secondary">{`${userMembers.length} 人`}</Text>
                      </div>
                      {groupByRole(userMembers).map((roleGroup) => (
                        <div
                          key={roleGroup.role}
                          data-testid={`project-member-user-role-${roleGroup.role}`}
                          className="project-member-role-row"
                        >
                          <span className="project-member-role-label">{roleGroup.label}</span>
                          <AvatarGroup
                            items={toAvatarItems(roleGroup.list)}
                            max={roleGroup.list.length}
                            size="md"
                            label={`${roleGroup.label}头像组`}
                          />
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {botMembers.length > 0 ? (
                    <div data-testid="project-member-category-bot" className="project-member-avatar-block">
                      <div className="project-member-group-heading">
                        <Badge text="Bot" tone="info"  />
                        <Text size="small" type="secondary">{`${botMembers.length} 个`}</Text>
                      </div>
                      <AvatarGroup
                        items={toAvatarItems(botMembers)}
                        max={botMembers.length}
                        size="md"
                        label="Bot头像组"
                      />
                      <Text size="small" type="secondary">{roleSummaryOf(botMembers)}</Text>
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            <div data-testid="project-detail-milestones" style={{ width: '100%', display: 'grid', gap: 8 }}>
              <Text strong size="small">{`项目里程碑（${milestones.length}）`}</Text>
              {milestones.length === 0 ? (
                <Text size="small" type="secondary">暂无里程碑</Text>
              ) : (
                <Flex direction="vertical" gap={6} align="start" style={{ width: '100%' }}>
                  {milestones.map((m) => (
                    <Flex key={m.id} gap={10} align="center" wrap>
                      <Text size="small" strong>{m.title ?? m.name ?? m.id}</Text>
                      <Text size="small" type="secondary">{`目标日期：${dayText(m.targetDay ?? m.targetDate ?? m.dueDate)}`}</Text>
                      {m.lifecycle ? <Badge text={LIFECYCLE_LABELS[m.lifecycle] ?? m.lifecycle} tone="info"  /> : null}
                    </Flex>
                  ))}
                </Flex>
              )}
            </div>

            <Text size="small" type="secondary">
              {`版本 v${project.version ?? 1} · 创建于 ${dayText(project.createdAt)} · 更新于 ${dayText(project.updatedAt)}`}
            </Text>
          </Flex>
        ) : null}

        <DialogFooter>
          <Button text="关闭" size="small" variant="text" className="btn-quiet" onClick={props.onClose} />
          <Button text="进入项目工作台" variant="primary" onClick={handleOpenProject} disabled={!project} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
