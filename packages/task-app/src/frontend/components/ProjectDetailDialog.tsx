'use client';

import { Badge, Button, Flex, Message, Progress, Separator, Statistic, Tag, Text } from '@pactor-app/ui/components';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pactor-app/ui/ui';
import { useEffect, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';

const defaultFetcher: FieldsFetcher = (url, init) => fetch(url, init);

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

export function ProjectDetailDialog(props: {
  projectId: string | null;
  onClose: () => void;
  fetcher?: FieldsFetcher;
  onOpenProject?: (projectId: string) => void;
}) {
  const fetcher = props.fetcher ?? defaultFetcher;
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
    const encoded = encodeURIComponent(projectId);
    setLoading(true);
    setLoadError(null);

    Promise.all([
      fetcher(`/api/v1/projects/${encoded}`).then(parseJson),
      fetcher(`/api/v1/projects/${encoded}/members`).then(parseJson).catch(() => ({ members: [] })),
      fetcher('/api/v1/members').then(parseJson).catch(() => ({ members: [] })),
      fetcher('/api/v1/tasks?limit=500').then(parseJson).catch(() => ({ rows: [] })),
      fetcher('/api/v1/milestones?limit=200').then(parseJson).catch(() => ({ milestones: [] })),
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
            <Button text="重试" size="small" onClick={() => setReloadNonce((n) => n + 1)} />
          </Flex>
        ) : null}

        {project ? (
          <Flex direction="vertical" gap={14} align="start" style={{ width: '100%' }}>
            <Flex gap={10} align="center" wrap>
              <Tag text={project.visibility === 'public' ? '公开' : '私有'} color={project.visibility === 'public' ? 'info' : 'default'} />
              <Tag text={project.status === 'archived' ? '已归档' : '进行中'} color={project.status === 'archived' ? 'default' : 'success'} />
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

            <div data-testid="project-detail-members" style={{ width: '100%', display: 'grid', gap: 8 }}>
              <Text strong size="small">{`项目成员（${projectMembers.length}）`}</Text>
              {projectMembers.length === 0 ? (
                <Text size="small" type="secondary">暂无项目成员记录</Text>
              ) : (
                <Flex direction="vertical" gap={6} align="start" style={{ width: '100%' }}>
                  {projectMembers.map((m) => (
                    <Flex key={m.id} gap={10} align="center" wrap>
                      <Text size="small">{m.name}</Text>
                      <Tag text={m.kind === 'bot' ? 'Bot' : '人员'} color={m.kind === 'bot' ? 'info' : 'default'} />
                      <Text size="small" type="secondary">{ROLE_LABELS[m.role ?? ''] ?? m.role ?? '成员'}</Text>
                    </Flex>
                  ))}
                </Flex>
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
                      {m.lifecycle ? <Tag text={LIFECYCLE_LABELS[m.lifecycle] ?? m.lifecycle} color="info" /> : null}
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
          <Button text="关闭" onClick={props.onClose} />
          <Button text="进入项目工作台" variant="primary" onClick={handleOpenProject} disabled={!project} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
