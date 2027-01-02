import {
  Badge,
  Button,
  Markdown,
  Card,
  DatePicker,
  Empty,
  Icon,
  Message,
  Progress,
  Select,
  Separator,
  Statistic,
  Text,
  Textarea,
} from '@pactor-app/ui/components';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@pactor-app/ui/ui';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { apiPath } from '../../shared/api/contract-path';
import { ConsoleExtensionSlot } from '../../shared/components/ConsoleExtensionSlot';
import { useRouteQuery } from '../../shared/hooks/use-route-query';
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils';
import { contributionsForSlot, type SlotContributionInput } from '../../shared/models/task-view-types';
import { ProjectDetailDialog } from '../../project/components/ProjectDetailDialog';
import { TaskCollaborationPanel } from './TaskCollaborationPanel';
import { TaskRelationsPanel } from './TaskRelationsPanel';
import { TaskReviewPanel } from './TaskReviewPanel';
import { TaskRunsPanel } from './TaskRunsPanel';

const STATUS_LABELS: Record<string, string> = {
  todo: '待处理',
  active: '进行中',
  waiting: '待反馈',
  review: '待审核',
  blocked: '阻塞',
  done: '已完成',
  canceled: '已取消',
};

const STATUS_TAG_COLOR: Record<string, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  todo: 'neutral',
  active: 'info',
  waiting: 'warning',
  review: 'warning',
  blocked: 'danger',
  done: 'success',
  canceled: 'neutral',
};

const PRIORITY_LABELS: Record<string, string> = {
  urgent: '紧急',
  high: '高',
  medium: '中',
  normal: '普通',
  low: '低',
  none: '无',
};

const PRIORITY_OPTIONS = [
  { label: '紧急', value: 'urgent' },
  { label: '高', value: 'high' },
  { label: '普通', value: 'normal' },
  { label: '低', value: 'low' },
  { label: '无', value: 'none' },
];

const REVIEW_LABELS: Record<string, string> = {
  pending: '待审核',
  approved: '已通过',
  changes_requested: '退回修改',
  withdrawn: '已撤回',
};

const RUN_STATUS_LABELS: Record<string, string> = {
  queued: '排队中',
  running: '运行中',
  waiting_input: '等待输入',
  waiting_approval: '等待审批',
  paused: '已暂停',
  succeeded: '执行成功',
  failed: '执行失败',
  canceled: '已取消',
  lost: '已失联',
};

const ACTIVITY_LABELS: Record<string, string> = {
  'task.created': '创建任务',
  'task.updated': '更新任务',
  'task.archived': '归档任务',
  'task.status_changed': '变更状态',
  'comment.created': '发表评论',
  'comment.edited': '编辑评论',
  'comment.deleted': '删除评论',
  'artifact.submitted': '提交交付版本',
  'review.submitted': '发起交付审核',
  'review.decided': '审核决定',
};

const PROGRESS_BY_STATUS: Record<string, number> = {
  todo: 10,
  active: 45,
  waiting: 45,
  blocked: 35,
  review: 80,
  done: 100,
  canceled: 0,
};

interface TaskDetailRecord {
  id: string;
  code?: string | null;
  title: string;
  description?: string | null;
  projectId?: string | null;
  typeId?: string;
  statusId: string;
  statusCategory: string;
  priority?: string;
  estimate?: number | null;
  ownerId?: string | null;
  assigneeId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  version: number;
  createdAt?: string;
  updatedAt?: string;
  archivedAt?: string | null;
}

interface ChildItem {
  id: string;
  title: string;
  statusCategory: string;
  assigneeId?: string | null;
}

interface ReviewItem {
  id: string;
  status: string;
  createdAt?: string;
  runId?: string | null;
}

interface RunBrief {
  id: string;
  taskId?: string;
  agentProfileId: string;
  botName?: string;
  status: string;
  attempt: number;
  progress?: number | null;
  createdAt?: string;
}

interface ActivityItem {
  id: string;
  taskId: string;
  kind: string;
  actorId?: string | null;
  createdAt: string;
}

interface MemberBrief {
  id: string;
  name: string;
  kind?: string;
}

interface SurfaceState {
  title?: string;
  content: ReactNode;
}

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.reason ?? data.error ?? `HTTP ${res.status}`));
  return data;
}

function dayText(value: string | null | undefined): string {
  return value ? String(value).slice(0, 10) : '未设置';
}

function formatTime(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

export interface TaskDetailPageProps {
  taskId?: string;
  fetcher: FieldsFetcher;
  readOnly?: boolean;
  slotContributions?: Record<string, SlotContributionInput[]>;
  onNavigate?: (to: string) => void;
}

export function TaskDetailPage(props: TaskDetailPageProps) {
  const fetcher = props.fetcher;
  const routeQuery = useRouteQuery();
  const taskId = props.taskId ?? routeQuery.get('taskId');

  const [task, setTask] = useState<TaskDetailRecord | null>(null);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [members, setMembers] = useState<MemberBrief[]>([]);
  const [childrenItems, setChildrenItems] = useState<ChildItem[]>([]);
  const [childrenSummary, setChildrenSummary] = useState<{ totalCount: number; doneCount: number; completionRate: number | null } | null>(null);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [runs, setRuns] = useState<RunBrief[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);

  const [activeTab, setActiveTab] = useState<string>('collab');
  const [focusRunId, setFocusRunId] = useState<string | null>(null);
  const [projectDialogId, setProjectDialogId] = useState<string | null>(null);

  const [goalEditing, setGoalEditing] = useState(false);
  const [goalDraft, setGoalDraft] = useState('');
  const [propsEditing, setPropsEditing] = useState(false);
  const [priorityDraft, setPriorityDraft] = useState('normal');
  const [assigneeDraft, setAssigneeDraft] = useState('');
  const [dueDateDraft, setDueDateDraft] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalState, setModalState] = useState<SurfaceState | null>(null);
  const [drawerState, setDrawerState] = useState<SurfaceState | null>(null);

  const navigate = useCallback(
    (to: string) => {
      if (props.onNavigate) props.onNavigate(to);
      else window.location.assign(to);
    },
    [props],
  );

  const openTaskDetail = useCallback(
    (id: string) => {
      navigate(`/tasks/detail?taskId=${encodeURIComponent(id)}`);
    },
    [navigate],
  );

  const loadDetail = useCallback(async () => {
    if (!taskId) return;
    const base = apiPath('celerova.task.get', { id: taskId });
    const tBody = await parseJson(await fetcher(base));
    const t = (tBody.task as TaskDetailRecord | undefined) ?? null;
    if (!t) throw new Error('任务不存在或不可见');
    setTask(t);
    setGoalDraft(t.description ?? '');
    setPriorityDraft(t.priority ?? 'normal');
    setAssigneeDraft(t.assigneeId ?? '');
    setDueDateDraft(dayText(t.dueDate) === '未设置' ? '' : String(t.dueDate).slice(0, 10));

    const settle = async (url: string): Promise<Record<string, unknown>> =>
      fetcher(url)
        .then(parseJson)
        .catch(() => ({}));

    const [pBody, mBody, cBody, rBody, runBody, aBody] = await Promise.all([
      settle(apiPath('celerova.project.list')),
      settle(apiPath('celerova.member.list')),
      settle(apiPath('celerova.task.list-children', { id: taskId })),
      settle(apiPath('celerova.review.list-reviews', { id: taskId })),
      settle(apiPath('celerova.run.list-task-runs', { id: taskId })),
      settle(apiPath('celerova.collaboration.list-activity', { id: taskId })),
    ]);
    setProjects(Array.isArray(pBody.projects) ? (pBody.projects as Array<{ id: string; name: string }>) : []);
    setMembers(Array.isArray(mBody.members) ? (mBody.members as MemberBrief[]) : []);
    setChildrenItems(Array.isArray(cBody.items) ? (cBody.items as ChildItem[]) : []);
    setChildrenSummary(
      cBody.summary && typeof cBody.summary === 'object'
        ? (cBody.summary as { totalCount: number; doneCount: number; completionRate: number | null })
        : null,
    );
    setReviews(Array.isArray(rBody.reviews) ? (rBody.reviews as ReviewItem[]) : []);
    setRuns(Array.isArray(runBody.runs) ? (runBody.runs as RunBrief[]) : []);
    setActivities(Array.isArray(aBody.activities) ? (aBody.activities as ActivityItem[]) : []);
  }, [fetcher, taskId]);

  useEffect(() => {
    let alive = true;
    setError(null);
    if (!taskId) {
      setError('缺少任务 ID 参数');
      return;
    }
    loadDetail().catch((err) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      alive = false;
    };
  }, [loadDetail, taskId]);

  const readOnly = Boolean(props.readOnly || task?.archivedAt);
  const latestReview = useMemo(
    () => [...reviews].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ?? null,
    [reviews],
  );
  const reviewStatusLabel = latestReview ? (REVIEW_LABELS[latestReview.status] ?? latestReview.status) : '未提交审核';
  const coreStatusLabel = task ? (STATUS_LABELS[task.statusCategory] ?? task.statusCategory) : '加载中';

  const memberName = useCallback(
    (id: string | null | undefined) => (id ? (members.find((m) => m.id === id)?.name ?? id) : '未分配'),
    [members],
  );

  const projectName = task?.projectId
    ? (projects.find((p) => p.id === task.projectId)?.name ?? task.projectId)
    : '未关联项目';

  const progressPct = childrenSummary?.completionRate !== null && childrenSummary?.completionRate !== undefined
    ? Math.round(childrenSummary.completionRate * 100)
    : (PROGRESS_BY_STATUS[task?.statusCategory ?? 'todo'] ?? 10);

  const runCount = runs.length;
  const activeRun = runs.find((r) => ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused'].includes(r.status)) ?? null;

  const slotContext = useMemo(
    () => ({
      taskId: task?.id ?? taskId ?? '',
      projectId: task?.projectId ?? null,
      statusCategory: task?.statusCategory ?? null,
      reviewStatus: latestReview?.status ?? null,
      readOnly,
      openModal: (content: ReactNode, title?: string) =>
        setModalState(title === undefined ? { content } : { content, title }),
      openDrawer: (content: ReactNode, title?: string) =>
        setDrawerState(title === undefined ? { content } : { content, title }),
    }),
    [task?.id, task?.projectId, task?.statusCategory, taskId, latestReview?.status, readOnly],
  );

  const renderSlot = (slot: string) => {
    const items = contributionsForSlot(slot, props.slotContributions?.[slot] ?? []) ?? [];
    return (
      <ConsoleExtensionSlot
        slot={slot}
        contributions={items}
        context={slotContext}
      />
    );
  };

  const pluginTabItems = useMemo(
    () => [
      ...(contributionsForSlot('detail.tabs', props.slotContributions?.['detail.tabs'] ?? []) ?? []).map(
        (contribution) => ({ contribution, slot: 'detail.tabs' }),
      ),
      ...(contributionsForSlot('task-detail.tabs', props.slotContributions?.['task-detail.tabs'] ?? []) ?? []).map(
        (contribution) => ({ contribution, slot: 'task-detail.tabs' }),
      ),
    ],
    [props.slotContributions],
  );

  const tabs = useMemo(() => {
    const core = [
      { key: 'collab', label: '协作' },
      { key: 'runs', label: `运行记录${runCount > 0 ? ` (${runCount})` : ''}` },
      { key: 'relations', label: '关联任务' },
    ];
    const ext = pluginTabItems.map(({ contribution, slot }, idx) => ({
      key: `plugin:${idx}:${slot}:${contribution.componentId}`,
      label: String(
        contribution.binding?.label ?? contribution.binding?.title ?? contribution.componentId,
      ),
    }));
    return [...core, ...ext];
  }, [runCount, pluginTabItems]);

  const saveGoal = async () => {
    if (!task || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = await parseJson(
        await fetcher(apiPath('celerova.task.update', { id: task.id }), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ description: goalDraft, expectedVersion: task.version }),
        }),
      );
      const updated = body.task as Partial<TaskDetailRecord> | undefined;
      setTask({ ...task, description: goalDraft, version: updated?.version ?? task.version + 1 });
      setGoalEditing(false);
      setNotice('目标已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const saveProperties = async () => {
    if (!task || busy) return;
    setBusy(true);
    setError(null);
    try {
      const dueDate = dueDateDraft.trim() || null;
      const body = await parseJson(
        await fetcher(apiPath('celerova.task.update', { id: task.id }), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            priority: priorityDraft,
            assigneeId: assigneeDraft || null,
            dueDate,
            expectedVersion: task.version,
          }),
        }),
      );
      const updated = body.task as Partial<TaskDetailRecord> | undefined;
      setTask({
        ...task,
        priority: priorityDraft,
        assigneeId: assigneeDraft || null,
        dueDate,
        version: updated?.version ?? task.version + 1,
      });
      setPropsEditing(false);
      setNotice('属性已保存');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const moveStatus = async (targetColumnKey: string) => {
    if (!task || busy || readOnly) return;
    setBusy(true);
    setError(null);
    try {
      const body = await parseJson(
        await fetcher(apiPath('celerova.task.command'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'task.move',
            itemId: task.id,
            targetColumnKey,
            expectedVersion: task.version,
          }),
        }),
      );
      const updated = body.task as Partial<TaskDetailRecord> | undefined;
      setTask({
        ...task,
        statusCategory: targetColumnKey,
        statusId: updated?.statusId ?? targetColumnKey,
        version: updated?.version ?? task.version + 1,
      });
      setNotice(`状态已更新为${STATUS_LABELS[targetColumnKey] ?? targetColumnKey}`);
      await loadDetail().catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const statusActionDefs = useMemo(() => {
    switch (task?.statusCategory) {
      case 'todo':
        return [{ label: '开始执行', target: 'active' }];
      case 'active':
      case 'waiting':
        return [{ label: '提交审核', target: 'review' }, { label: '标记阻塞', target: 'blocked' }, { label: '标记完成', target: 'done' }];
      case 'review':
        return [{ label: '退回执行', target: 'active' }, { label: '标记完成', target: 'done' }];
      case 'blocked':
        return [{ label: '恢复执行', target: 'active' }];
      case 'done':
      case 'canceled':
        return [{ label: '重新打开', target: 'todo' }];
      default:
        return [];
    }
  }, [task?.statusCategory]);

  const steps = useMemo(() => {
    if (childrenItems.length > 0) {
      const currentIdx = childrenItems.findIndex((c) => !['done', 'canceled'].includes(c.statusCategory));
      return childrenItems.map((c, idx) => ({
        id: c.id,
        title: c.title,
        state: c.statusCategory === 'done' ? 'done' : idx === currentIdx ? 'current' : 'pending',
        meta: `${STATUS_LABELS[c.statusCategory] ?? c.statusCategory} · ${memberName(c.assigneeId)}`,
        clickable: true as const,
      }));
    }
    const order = task?.statusCategory === 'review' ? 2 : task?.statusCategory === 'done' ? 3 : task && ['active', 'waiting', 'blocked'].includes(task.statusCategory) ? 1 : 0;
    const defs = [
      { title: '明确目标与验收标准', meta: '确认范围、负责人与截止时间' },
      { title: '执行与协作推进', meta: '按分工执行任务并同步进展' },
      { title: '提交交付并审核', meta: '上传交付物，等待审核决定' },
      { title: '验收完成', meta: '审核通过后完成闭环' },
    ];
    return defs.map((d, idx) => ({
      id: `lifecycle-${idx}`,
      title: d.title,
      meta: d.meta,
      state: idx < order || task?.statusCategory === 'done' ? ('done' as const) : idx === order ? ('current' as const) : ('pending' as const),
      clickable: false as const,
    }));
  }, [childrenItems, memberName, task?.statusCategory]);

  const feed = useMemo(() => {
    const fromActivities = activities.map((a) => {
      const iconTone = a.kind.startsWith('review') ? 'review' : a.kind.startsWith('artifact') ? 'artifact' : a.kind.startsWith('comment') ? '' : 'task';
      return {
        id: `act-${a.id}`,
        iconName: a.kind.startsWith('comment') ? 'mail' : a.kind.startsWith('review') ? 'check-circle' : a.kind.startsWith('artifact') ? 'package' : 'pencil',
        iconToneClass: iconTone ? ` td-feed-icon--${iconTone}` : '',
        title: ACTIVITY_LABELS[a.kind] ?? a.kind,
        subtitle: `${memberName(a.actorId)} · ${formatTime(a.createdAt)}`,
        sortKey: a.createdAt,
        runId: null as string | null,
      };
    });
    const fromRuns = runs.map((r) => ({
      id: `run-${r.id}`,
      iconName: 'rocket',
      iconToneClass: ' td-feed-icon--run',
      title: `${r.botName ?? r.agentProfileId} · ${RUN_STATUS_LABELS[r.status] ?? r.status}`,
      subtitle: `Run ID：${r.id} · ${formatTime(r.createdAt ?? task?.updatedAt)}`,
      sortKey: r.createdAt ?? task?.updatedAt ?? '',
      runId: r.id,
    }));
    return [...fromRuns, ...fromActivities].sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  }, [activities, memberName, runs, task?.updatedAt]);

  const activePluginTab = tabs.find((t) => t.key === activeTab && t.key.startsWith('plugin:'));
  const activePluginContribution = activePluginTab
    ? pluginTabItems.find(
          ({ contribution, slot }, index) =>
            `plugin:${index}:${slot}:${contribution.componentId}` === activeTab,
        ) ?? null
    : null;

  const cardStyle = { padding: 16 };

  if (!task) {
    return (
      <div data-testid="task-detail-state" style={{ display: 'grid', gap: 12, padding: 16 }}>
        {error ? <Message content={error} variant="error" /> : null}
        {!error && <Text type="secondary">正在加载任务详情…</Text>}
        {error && (
          <Card>
            <Empty title="无法打开任务详情" description={error} />
            <div style={{ marginTop: 12 }}>
              <Button text="返回项目" icon="arrow-left" variant="text" size="small" className="btn-quiet" onClick={() => navigate('/projects')} />
            </div>
          </Card>
        )}
      </div>
    );
  }

  return (
    <section data-testid="task-detail-page" data-task-id={task.id} className="td-page-lock">
      {error ? <Message content={error} variant="error" /> : null}
      {notice ? <Message content={notice} variant="success" /> : null}

      <div className="td-grid">
        {/* 左栏：概览、属性、核心状态与规则 */}
        <div data-testid="task-detail-left" className="td-side-col" style={{ display: 'grid', gap: 12, minWidth: 0 }}>
          <div className="td-card" style={{ ...cardStyle, display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Button
                text="返回"
                icon="arrow-left"
                variant="text"
                size="small"
                onClick={() => {
                  if (props.onNavigate) props.onNavigate('/projects');
                  else if (window.history.length > 1) window.history.back();
                  else window.location.assign('/projects');
                }}
              />
              <span data-testid="task-detail-core-status">
                <Badge text={coreStatusLabel} tone={STATUS_TAG_COLOR[task.statusCategory] ?? 'neutral'}  />
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="td-avatar" aria-hidden="true">
                <Icon name="layers" size={22} />
              </div>
              <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                {task.projectId ? (
                  <Button className="ledger-link-btn" text={projectName} variant="link" size="small" onClick={() => setProjectDialogId(task.projectId!)} />
                ) : (
                  <Text size="small" type="secondary">{projectName}</Text>
                )}
                <Text size="small" type="secondary">{task.code ?? task.typeId ?? '任务'}</Text>
              </div>
            </div>

            <h1 style={{ margin: 0, fontSize: 20, lineHeight: 1.35, fontWeight: 600, letterSpacing: '-0.01em', wordBreak: 'break-word' }}>{task.title}</h1>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              <div className="ledger-stat-tile">
                <Statistic title="预估工时" value={task.estimate ?? '—'} />
              </div>
              <div className="ledger-stat-tile">
                <Statistic title="完成率" value={`${progressPct}%`} />
              </div>
              <div className="ledger-stat-tile">
                <Statistic title="运行次数" value={runCount} />
              </div>
            </div>

            <Separator style={{ margin: '2px 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text strong size="small">属性</Text>
              {!propsEditing ? (
                <Button text="编辑属性" size="small" variant="link" disabled={readOnly} onClick={() => setPropsEditing(true)} />
              ) : (
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button text="取消" size="small" variant="text" onClick={() => setPropsEditing(false)} />
                  <Button text="保存属性" icon="save" size="small" variant="primary" loading={busy} onClick={() => void saveProperties()} />
                </div>
              )}
            </div>

            {propsEditing ? (
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ display: 'grid', gap: 4 }}>
                  <Text size="small" type="secondary">优先级</Text>
                  <Select size="small" options={PRIORITY_OPTIONS} value={priorityDraft} onChange={(v) => setPriorityDraft(String(v))} allowClear={false} />
                </div>
                <div style={{ display: 'grid', gap: 4 }}>
                  <Text size="small" type="secondary">负责人（执行人）</Text>
                  <Select
                    size="small"
                    options={[{ label: '未分配', value: '' }, ...members.filter((m) => m.kind !== 'bot').map((m) => ({ label: m.name, value: m.id }))]}
                    value={assigneeDraft}
                    onChange={(v) => setAssigneeDraft(String(v))}
                    allowClear={false}
                  />
                </div>
                <div style={{ display: 'grid', gap: 4 }}>
                  <label htmlFor="task-detail-due-date"><Text size="small" type="secondary">截止日期</Text></label>
                  <DatePicker
                    id="task-detail-due-date"
                    mode="single"
                    size="small"
                    {...(dueDateDraft ? { value: dueDateDraft } : {})}
                    onChange={(v) => setDueDateDraft(v ?? '')}
                    placeholder="选择截止日期"
                    allowClear
                  />
                </div>
              </div>
            ) : (
              <dl style={{ margin: 0, display: 'grid', gap: 8, fontSize: 14 }}>
                {[
                  ['负责人', memberName(task.ownerId)],
                  ['执行人', memberName(task.assigneeId)],
                  ['优先级', PRIORITY_LABELS[task.priority ?? 'normal'] ?? task.priority ?? '普通'],
                  ['开始日期', dayText(task.startDate)],
                  ['截止日期', dayText(task.dueDate)],
                  ['更新时间', formatTime(task.updatedAt)],
                ].map(([label, val]) => (
                  <div key={label} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <dt style={{ color: 'var(--muted-foreground)' }}>{label}</dt>
                    <dd style={{ margin: 0, fontWeight: 500, textAlign: 'right' }}>{val}</dd>
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <dt style={{ color: 'var(--muted-foreground)' }}>任务 ID</dt>
                  <dd style={{ margin: 0, fontSize: 12, opacity: 0.85, wordBreak: 'break-all', textAlign: 'right' }}>{task.id}</dd>
                </div>
              </dl>
            )}
          </div>

          <div className="td-card" style={{ ...cardStyle, display: 'grid', gap: 8 }}>
            <Text strong size="small">流程与权限约束</Text>
            {['状态流转遵循核心状态机规则', '交付与审核状态由核心流程记录', '编辑权限由宿主权限策略控制'].map((rule) => (
              <div key={rule} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--muted-foreground)' }}>
                <span className="td-rule-icon"><Icon name="check" size={12} strokeWidth={2.5} /></span>
                <span>{rule}</span>
              </div>
            ))}
          </div>

          {statusActionDefs.length > 0 && (
            <div data-testid="task-detail-status-actions" className="td-card" style={{ ...cardStyle, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {statusActionDefs.map((a, idx) => (
                <Button
                  key={a.target}
                  text={a.label}
                  size="small"
                  variant={idx === 0 ? 'primary' : 'text'}
                  {...(idx === 0 ? {} : { className: 'btn-quiet' })}
                  disabled={readOnly || busy}
                  onClick={() => void moveStatus(a.target)}
                />
              ))}
            </div>
          )}

          {renderSlot('detail.actions') ? (
            <div className="td-card" style={cardStyle}>
              <Text strong size="small">扩展操作</Text>
              <div style={{ marginTop: 8 }}>{renderSlot('detail.actions')}</div>
            </div>
          ) : null}

          {renderSlot('task-detail.actions')}
          {renderSlot('detail.sidebar.afterProperties')}
          {renderSlot('task-detail.sidebar')}
        </div>

        {/* 中栏：标题进度、目标、步骤、交付、页签 */}
        <div data-testid="task-detail-center" className="td-center-col" style={{ display: 'grid', gap: 14, minWidth: 0, alignContent: 'start' }}>
          <div className="td-card" style={{ ...cardStyle, padding: 20, display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>{task.title}</h2>
                <Text size="small" type="secondary">
                  {activeRun ? `当前执行：${activeRun.botName ?? activeRun.agentProfileId} · ${RUN_STATUS_LABELS[activeRun.status] ?? activeRun.status}` : `开始于 ${formatTime(task.startDate ?? task.createdAt)}`}
                </Text>
              </div>
              <Badge text={activeRun ? RUN_STATUS_LABELS[activeRun.status] ?? activeRun.status : coreStatusLabel} tone={activeRun ? 'info' : (STATUS_TAG_COLOR[task.statusCategory] ?? 'neutral')}  />
            </div>
            <Progress value={progressPct} className="ledger-progress-blue" />

            <div data-testid="task-detail-goal" style={{ display: 'grid', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text strong>目标</Text>
                {!goalEditing ? (
                  <Button text="编辑目标" size="small" variant="link" disabled={readOnly} onClick={() => { setGoalDraft(task.description ?? ''); setGoalEditing(true); }} />
                ) : (
                  <div style={{ display: 'flex', gap: 4 }}>
                    <Button text="取消" size="small" variant="text" onClick={() => setGoalEditing(false)} />
                    <Button text="保存目标" icon="save" size="small" variant="primary" loading={busy} onClick={() => void saveGoal()} />
                  </div>
                )}
              </div>
              {goalEditing ? (
                <Textarea value={goalDraft} onChange={setGoalDraft} rows={3} placeholder="补充任务目标与验收要求…" />
              ) : task.description ? (
                <Markdown content={task.description} />
              ) : (
                <Text size="small" type="secondary">暂无目标描述，点击「编辑目标」补充。</Text>
              )}
            </div>

            <Separator style={{ margin: '2px 0' }} />

            <div data-testid="task-detail-steps" style={{ display: 'grid', gap: 0 }}>
              <Text strong>步骤 / 执行计划</Text>
              <div style={{ marginTop: 10, display: 'grid', gap: 0 }}>
                {steps.map((s, idx) => (
                  <div key={s.id} style={{ display: 'flex', gap: 12, position: 'relative', paddingBottom: idx === steps.length - 1 ? 0 : 14 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 24, flexShrink: 0 }}>
                      <span className={`td-step-marker${s.state === 'done' ? ' td-step-marker--done' : s.state === 'current' ? ' td-step-marker--current' : ''}`}>
                        {s.state === 'done' ? <Icon name="check" size={14} strokeWidth={2.5} /> : s.state === 'current' ? null : idx + 1}
                      </span>
                      {idx < steps.length - 1 && <span className={`td-step-line${s.state === 'done' ? ' td-step-line--done' : ''}`} />}
                    </div>
                    <div style={{ flex: 1, display: 'grid', gap: 2, alignContent: 'start', minWidth: 0 }}>
                      {s.clickable ? (
                        <div>
                          <Button className="ledger-link-btn" text={s.title} variant="link" size="small" onClick={() => openTaskDetail(s.id)} />
                        </div>
                      ) : (
                        <>
                          {s.state === 'pending' ? (
                            <Text strong={false} type="secondary">{s.title}</Text>
                          ) : (
                            <Text strong>{s.title}</Text>
                          )}
                        </>
                      )}
                      <Text size="small" type="secondary">{s.meta}</Text>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {renderSlot('detail.main.afterDescription')}

          <div data-testid="task-detail-deliverables" className="td-card td-embed" style={{ ...cardStyle, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'grid', gap: 2 }}>
                <Text strong>交付与审核</Text>
                <Text size="small" type="secondary">提交成果锁定交付版本，审核通过后完成任务；核心审核结论不可被插件覆盖。</Text>
              </div>
              <div data-testid="task-detail-review-summary" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text size="small" type="secondary">核心审核状态：</Text>
                <Badge
                  text={reviewStatusLabel}
                  variant={latestReview?.status === 'approved' ? 'secondary' : latestReview?.status === 'changes_requested' ? 'destructive' : 'default'}
                />
              </div>
            </div>
            <div className="td-embed td-embed--titled" style={{ minWidth: 0 }}>
              <TaskReviewPanel taskId={task.id} fetcher={fetcher} onTaskChanged={() => void loadDetail().catch(() => undefined)} />
            </div>
          </div>

          {renderSlot('detail.main.beforeArtifacts')}

          <div className="td-card" style={{ ...cardStyle, display: 'grid', gap: 14 }}>
            <div role="tablist" aria-label="任务详情页签" style={{ display: 'flex', flexWrap: 'wrap', gap: 4, borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
              {tabs.map((t) => {
                const selected = activeTab === t.key || (t.key.startsWith('plugin:') && activePluginTab?.key === t.key);
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    className="td-tab"
                    aria-selected={selected}
                    onClick={() => setActiveTab(t.key)}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="td-embed" style={{ minWidth: 0, display: 'contents' }}>

            {activeTab === 'collab' && (
              <TaskCollaborationPanel taskId={task.id} fetcher={fetcher} onTaskChanged={() => void loadDetail().catch(() => undefined)} />
            )}
            {activeTab === 'runs' && (
              <TaskRunsPanel
                taskId={task.id}
                {...(task.projectId ? { projectId: task.projectId } : {})}
                fetcher={fetcher}
                focusRunId={focusRunId}
                onClearFocusRun={() => setFocusRunId(null)}
                onTaskChanged={() => void loadDetail().catch(() => undefined)}
              />
            )}
            {activeTab === 'relations' && (
              <TaskRelationsPanel taskId={task.id} fetcher={fetcher} onSelectTask={(id) => openTaskDetail(id)} onTaskChanged={() => void loadDetail().catch(() => undefined)} />
            )}
            {activePluginContribution && (
              <ConsoleExtensionSlot
                slot={activePluginContribution.slot}
                contributions={[activePluginContribution.contribution]}
                context={slotContext}
              />
            )}
            </div>
          </div>
        </div>

        {/* 右栏：核心权限与审核、Activity 动态、插件右栏 */}
        <div data-testid="task-detail-right" className="td-side-col" style={{ display: 'grid', gap: 12, minWidth: 0, alignContent: 'start' }}>
          <div data-testid="task-detail-governance" className="td-card" style={{ ...cardStyle, display: 'grid', gap: 10 }}>
            <Text strong size="small">权限与审核状态</Text>
            <div className="td-row-between">
              <Text size="small" type="secondary">当前编辑权限</Text>
              <Badge text={readOnly ? '只读' : '可编辑'} tone={readOnly ? 'neutral' : 'success'}  />
            </div>
            <div className="td-row-between">
              <Text size="small" type="secondary">最新审核</Text>
              <Badge text={reviewStatusLabel} variant={latestReview?.status === 'approved' ? 'secondary' : 'outline'} />
            </div>
            <Text size="small" type="secondary">核心状态由系统控制，插件不可修改或覆盖。</Text>
          </div>

          <div className="td-card" style={{ ...cardStyle, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text strong>动态 Activity</Text>
              <Button className="ledger-link-btn" text="刷新" size="small" variant="link" onClick={() => void loadDetail().catch(() => undefined)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="td-live-dot" />
              <Text size="small" type="secondary">实时 · 今日（任务 ID：{task.id}）</Text>
            </div>
            <div data-testid="task-detail-activity" style={{ display: 'grid', gap: 4, marginTop: 4 }}>
              {feed.length === 0 ? (
                <Text size="small" type="secondary">暂无动态记录</Text>
              ) : (
                feed.map((item) => {
                  const inner = (
                    <>
                      <span className={`td-feed-icon${item.iconToneClass}`} aria-hidden="true">
                        <Icon name={item.iconName} size={16} />
                      </span>
                      <span style={{ display: 'grid', gap: 2, minWidth: 0, textAlign: 'left' }}>
                        <Text strong size="small">{item.title}</Text>
                        <Text size="small" type="secondary">{item.subtitle}</Text>
                      </span>
                    </>
                  );
                  return item.runId ? (
                    <button
                      key={item.id}
                      type="button"
                      className="td-feed-btn"
                      data-testid={`activity-run-${item.runId}`}
                      title={`查看 Run ID ${item.runId} 的运行记录`}
                      onClick={() => { setFocusRunId(item.runId); setActiveTab('runs'); }}
                    >
                      {inner}
                    </button>
                  ) : (
                    <div key={item.id} className="td-feed-static">
                      {inner}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {renderSlot('detail.right')}
        </div>
      </div>

      <ConsoleExtensionSlot
        slot="dialog.registry"
        contributions={contributionsForSlot('dialog.registry', props.slotContributions?.['dialog.registry'] ?? []) ?? []}
        context={slotContext}
      />

      {projectDialogId && (
        <ProjectDetailDialog
          projectId={projectDialogId}
          fetcher={fetcher}
          onClose={() => setProjectDialogId(null)}
          onOpenProject={(id) => {
            setProjectDialogId(null);
            navigate(`/projects?projectId=${encodeURIComponent(id)}&detail=1`);
          }}
        />
      )}

      <Dialog open={Boolean(modalState)} onOpenChange={(open: boolean) => { if (!open) setModalState(null); }}>
        <DialogContent data-testid="task-detail-plugin-modal" className="sm:max-w-xl max-h-[85vh] overflow-y-auto" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>{modalState?.title ?? '插件弹窗'}</DialogTitle>
          </DialogHeader>
          {modalState?.content}
          <DialogFooter>
            <Button text="关闭" size="small" variant="text" className="btn-quiet" onClick={() => setModalState(null)} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Drawer open={Boolean(drawerState)} onOpenChange={(open: boolean) => { if (!open) setDrawerState(null); }} direction="right">
        <DrawerContent data-testid="task-detail-plugin-drawer" className="w-full sm:max-w-lg overflow-y-auto">
          <DrawerHeader>
            <DrawerTitle>{drawerState?.title ?? '插件抽屉'}</DrawerTitle>
          </DrawerHeader>
          <div style={{ padding: '0 16px' }}>{drawerState?.content}</div>
          <DrawerFooter>
            <Button text="关闭" size="small" variant="text" className="btn-quiet" onClick={() => setDrawerState(null)} />
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </section>
  );
}
