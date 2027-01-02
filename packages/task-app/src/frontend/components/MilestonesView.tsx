'use client';

import { Badge, Button, Checkbox, DatePicker, Empty, Input, Message, Popconfirm, Segmented, Select, Statistic, Text, Textarea } from '@pactor-app/ui/components';
import { RegionLoading } from './RegionLoading';
import { getCachedViewData, setCachedViewData } from '../view-data-cache';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@pactor-app/ui/ui';
import { DataTable, type DataTableColumn, type DataTableRow, type DataTableTagTone } from '@pactor-pro/components';

import { ProjectDetailDialog } from './ProjectDetailDialog';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';

const defaultFetcher: FieldsFetcher = (url, init) => fetch(url, init);

const LIFECYCLE_LABELS: Record<string, string> = {
  not_started: '未开始',
  active: '推进中',
  pending_acceptance: '待验收',
  achieved: '已达成',
  canceled: '已取消',
};

const HEALTH_LABELS: Record<string, string> = {
  normal: '正常',
  risk: '风险',
  overdue: '逾期',
  blocked: '阻塞',
};

const HEALTH_BADGE_VARIANT: Record<string, string> = {
  normal: 'secondary',
  risk: 'outline',
  overdue: 'destructive',
  blocked: 'destructive',
};

const HEALTH_TAG_COLORS: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = {
  normal: 'success',
  risk: 'warning',
  overdue: 'danger',
  blocked: 'danger',
};

const LIFECYCLE_TAG_COLORS: Record<string, 'info' | 'warning' | 'success' | 'neutral' | 'danger'> = {
  not_started: 'neutral',
  active: 'info',
  pending_acceptance: 'warning',
  achieved: 'success',
  canceled: 'neutral',
};

const TASK_STATUS_TAG_COLORS: Record<string, 'info' | 'warning' | 'success' | 'danger' | 'neutral'> = {
  todo: 'neutral',
  active: 'info',
  waiting: 'warning',
  review: 'warning',
  blocked: 'danger',
  done: 'success',
  canceled: 'neutral',
};

function formatHealthReason(raw: string): string {
  const [code, count] = raw.split(':');
  switch (code) {
    case 'overdue_tasks':
      return `逾期任务 ${count ?? 0} 项`;
    case 'blocked_tasks':
      return `阻塞任务 ${count ?? 0} 项`;
    case 'unexempted_canceled_tasks':
      return `未豁免的已取消任务 ${count ?? 0} 项`;
    case 'milestone_target_overdue':
      return '里程碑目标日期已逾期';
    case 'target_date_within_7_days':
      return '目标日期临近（7 天内到期）';
    default:
      return raw;
  }
}

const CATEGORY_LABELS: Record<string, string> = {
  todo: '待处理',
  active: '进行中',
  waiting: '待反馈',
  review: '待审核',
  blocked: '阻塞',
  done: '已完成',
  canceled: '已取消',
};

const MS_COLUMNS: DataTableColumn[] = [
  { key: 'title', label: '里程碑', type: 'title', width: 240, fixed: 'left', editable: false },
  { key: 'project', label: '所属项目', type: 'link', width: 150, editable: false },
  { key: 'lifecycle', label: '状态', type: 'tag', width: 110, options: Object.values(LIFECYCLE_LABELS), editable: false },
  { key: 'health', label: '健康度', type: 'tag', width: 110, options: Object.values(HEALTH_LABELS), editable: false },
  { key: 'progress', label: '任务进度', type: 'text', width: 160, editable: false },
  { key: 'targetDay', label: '目标日期', type: 'text', width: 130, editable: false },
];

const MS_TAG_TONES: Record<string, DataTableTagTone> = {
  未开始: 'gray',
  推进中: 'blue',
  待验收: 'amber',
  已达成: 'green',
  已取消: 'gray',
  正常: 'green',
  风险: 'amber',
  逾期: 'pink',
  阻塞: 'pink',
};

interface MilestoneSummary {
  totalCount: number;
  effectiveTotal: number;
  completedCount: number;
  completionRate: number | null;
  byCategory: Record<string, number>;
  overdueCount: number;
  unscheduledCount: number;
  unexemptedCanceledCount: number;
  remainingRequiredCount: number;
  estimatedCount: number;
  unestimatedCount: number;
  estimateSum: number | null;
}

interface MilestoneItem {
  id: string;
  projectId: string;
  title: string;
  goal?: string;
  ownerId: string | null;
  targetDay: string | null;
  lifecycle: string;
  acceptanceCriteria?: string;
  acceptanceMode?: string;
  acceptanceVersion?: number;
  acceptanceSnapshot?: { achievedAt?: string; taskIds?: string[] } | null;
  version: number;
  archivedAt: string | null;
  summary: MilestoneSummary;
  health: { level: string; reasons: string[]; isTargetOverdue: boolean };
}

interface MilestoneTaskRow {
  id: string;
  code?: string | null;
  title: string;
  statusCategory: string;
  dueDate?: string | null;
  estimate?: number | null;
  milestoneLink?: { taskId: string; relationRole: string; required: boolean; exempted: boolean; exemptReason: string } | null;
}

function nextTransitions(lifecycle: string): Array<{ next: string; label: string }> {
  switch (lifecycle) {
    case 'not_started':
      return [{ next: 'active', label: '开始推进' }, { next: 'canceled', label: '取消里程碑' }];
    case 'active':
      return [{ next: 'pending_acceptance', label: '提交验收' }, { next: 'achieved', label: '确认达成' }, { next: 'canceled', label: '取消里程碑' }];
    case 'pending_acceptance':
      return [{ next: 'active', label: '退回推进' }, { next: 'achieved', label: '确认达成' }, { next: 'canceled', label: '取消里程碑' }];
    case 'achieved':
      return [{ next: 'active', label: '重开' }];
    case 'canceled':
      return [{ next: 'active', label: '恢复推进' }];
    default:
      return [];
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

const LIFECYCLE_SUCCESS_LABELS: Record<string, string> = {
  active: '里程碑状态已更新为推进中',
  pending_acceptance: '里程碑已提交验收',
  achieved: '里程碑已确认达成',
  canceled: '里程碑已取消',
};

function milestoneErrorMessage(
  body: Record<string, unknown>,
  status: number,
  context?: { remainingRequiredCount?: number; targetLifecycle?: string },
): string {
  const reason = typeof body.reason === 'string' ? body.reason : '';
  const code = reason || (typeof body.error === 'string' ? body.error : '');
  const remaining = context?.remainingRequiredCount;

  if (code === 'milestone_required_tasks_unfinished') {
    return remaining !== undefined && remaining > 0
      ? `还有 ${remaining} 项必做任务未完成，完成或豁免后才能确认达成`
      : '必做任务尚未全部完成，完成或豁免后才能确认达成';
  }
  if (code.startsWith('invalid_milestone_transition')) {
    const targetLabel = context?.targetLifecycle ? (LIFECYCLE_LABELS[context.targetLifecycle] ?? context.targetLifecycle) : '';
    return targetLabel ? `当前状态不支持流转为「${targetLabel}」，请刷新后重试` : '当前状态不支持该流转操作，请刷新后重试';
  }
  if (code.startsWith('task_not_in_project')) return '所选任务不属于当前项目，无法加入里程碑';
  if (code.startsWith('task_not_linked_to_milestone')) return '该任务未关联到当前里程碑，请刷新列表后重试';

  const messages: Record<string, string> = {
    milestone_archived: '里程碑已归档，无法执行该操作',
    milestone_achieved_locked: '里程碑已达成并锁定，如需调整请先「重开」',
    invalid_milestone_owner: '所选负责人不属于当前工作空间，请重新选择',
    milestone_title_required: '请填写里程碑名称',
    invalid_targetDay: '目标日期格式不正确，请重新选择',
    invalid_acceptance_mode: '验收方式不正确，请选择人工确认或自动达成',
    invalid_milestone_lifecycle: '里程碑状态值不合法',
    expected_version_required: '缺少数据版本号，请刷新后重试',
    version_conflict: '里程碑刚被其他人修改过，已为你刷新最新内容，请再次操作',
    idempotency_conflict: '相同请求正在处理中，请勿重复提交',
    forbidden: '没有权限执行此操作，需要项目管理员或编辑权限',
    'milestone.manage.forbidden': '没有权限管理该里程碑，需要项目管理员或编辑权限',
    'milestone.members.forbidden': '没有权限调整里程碑任务，需要项目管理员或编辑权限',
    'milestone.create.forbidden': '没有权限在该项目创建里程碑',
    exempt_reason_required: '将必做任务设为豁免时，请填写豁免原因',
    quick_task_factory_required: '暂时无法快速创建任务，请稍后再试',
    invalid_task_ids: '任务选择无效，请重新勾选',
    invalid_new_tasks: '快速创建的任务参数不正确',
    invalid_project_id: '所属项目不正确，请重新选择',
    invalid_body: '提交的数据格式不正确',
    not_found: '里程碑不存在或已被删除',
    unauthenticated: '登录已过期，请重新登录后再操作',
    workspace_membership_required: '你已不在当前工作空间中，请联系管理员',
    internal_error: '服务暂时出现异常，请稍后重试',
  };
  if (messages[code]) return messages[code];
  if (status === 403) return '没有权限执行此操作';
  if (status === 404) return '里程碑不存在或已被删除';
  if (status === 409) return '数据版本已变化，请刷新后重试';
  if (status >= 500) return '服务暂时出现异常，请稍后重试';
  return `操作未能完成（${code || status}），请稍后重试`;
}

export function MilestonesView(props?: { fetcher?: FieldsFetcher }) {
  const fetcher = props?.fetcher ?? defaultFetcher;
  const cacheEnabled = props?.fetcher == null;

  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>(() => (cacheEnabled ? getCachedViewData("ms:projects") ?? [] : []));
  const [members, setMembers] = useState<Array<{ id: string; name: string }>>(() => (cacheEnabled ? getCachedViewData("ms:members") ?? [] : []));
  const [milestones, setMilestones] = useState<MilestoneItem[]>(() => (cacheEnabled ? getCachedViewData("ms:list") ?? [] : []));
  const [filterProjectId, setFilterProjectId] = useState('');
  const [filterLifecycle, setFilterLifecycle] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [listError, setListError] = useState('');
  const [listLoading, setListLoading] = useState(() => (cacheEnabled ? !getCachedViewData("ms:loaded") : true));
  const [detailProjectId, setDetailProjectId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [cTitle, setCTitle] = useState('');
  const [cProjectId, setCProjectId] = useState('proj-default');
  const [cTargetDay, setCTargetDay] = useState('');
  const [cOwnerId, setCOwnerId] = useState('');
  const [cGoal, setCGoal] = useState('');
  const [cCriteria, setCCriteria] = useState('');
  const [cMode, setCMode] = useState<'manual' | 'auto'>('manual');
  const [createError, setCreateError] = useState('');

  const [selected, setSelectedState] = useState<MilestoneItem | null>(null);
  const selectedRef = useRef<MilestoneItem | null>(null);
  const setSelected = useCallback((m: MilestoneItem | null) => {
    selectedRef.current = m;
    setSelectedState(m);
  }, []);

  const [memberTasks, setMemberTasks] = useState<MilestoneTaskRow[]>([]);
  const [displayTasks, setDisplayTasks] = useState<MilestoneTaskRow[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [projectCandidates, setProjectCandidates] = useState<Array<{ id: string; title: string }>>([]);
  const [checkedCandidates, setCheckedCandidates] = useState<string[]>([]);
  const [addPrimary, setAddPrimary] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [detailError, setDetailError] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editTargetDay, setEditTargetDay] = useState('');
  const [exemptTargetId, setExemptTargetId] = useState<string | null>(null);
  const [exemptReason, setExemptReason] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetcher('/api/v1/projects').then(readJson),
      fetcher('/api/v1/members').then(readJson).catch(() => ({ members: [] })),
    ])
      .then(([pBody, mBody]) => {
        if (!alive) return;
        const ps = Array.isArray(pBody.projects) ? (pBody.projects as Array<{ id: string; name: string }>) : [];
        setProjects(ps);
        if (ps.length > 0) setCProjectId((prev) => (ps.some((p) => p.id === prev) ? prev : ps[0]!.id));
        setMembers(Array.isArray(mBody.members) ? (mBody.members as Array<{ id: string; name: string }>) : []);
      })
      .catch(() => {
        if (alive) setListError('加载项目列表失败');
      });
    return () => {
      alive = false;
    };
  }, [fetcher]);

  useEffect(() => {
    if (!cacheEnabled) return;
    setCachedViewData("ms:list", milestones);
  }, [cacheEnabled, milestones]);

  const loadMilestones = useCallback(async () => {
    setListLoading(true);
    const params = new URLSearchParams();
    if (filterProjectId) params.set('projectId', filterProjectId);
    if (includeArchived) params.set('includeArchived', 'true');
    try {
      const body = await fetcher(`/api/v1/milestones?${params.toString()}`).then(readJson);
      const list = Array.isArray(body.milestones) ? (body.milestones as MilestoneItem[]) : [];
      setMilestones(list);
      if (cacheEnabled) { setCachedViewData("ms:loaded", true); setCachedViewData("ms:list", list); }
      setListError('');
      if (selectedRef.current) {
        const fresh = list.find((m) => m.id === selectedRef.current!.id);
        if (fresh) setSelected(fresh);
      }
      return list;
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
      return [];
    } finally {
      setListLoading(false);
    }
  }, [fetcher, filterProjectId, includeArchived, setSelected, cacheEnabled]);

  useEffect(() => {
    void loadMilestones();
  }, [loadMilestones]);

  const loadDetailTasks = useCallback(
    async (milestoneId: string, category: string) => {
      const memberUrl = `/api/v1/milestones/${encodeURIComponent(milestoneId)}/tasks`;
      const mBody = await fetcher(memberUrl).then(readJson);
      const rows = Array.isArray(mBody.rows) ? (mBody.rows as MilestoneTaskRow[]) : [];
      setMemberTasks(rows);
      if (category) {
        const cBody = await fetcher(`${memberUrl}?category=${encodeURIComponent(category)}`).then(readJson);
        setDisplayTasks(Array.isArray(cBody.rows) ? (cBody.rows as MilestoneTaskRow[]) : []);
      } else {
        setDisplayTasks(rows);
      }
      const detailBody = await fetcher(`/api/v1/milestones/${encodeURIComponent(milestoneId)}`).then(readJson);
      if (detailBody.milestone) {
        setSelected(detailBody.milestone as MilestoneItem);
        const pm = (detailBody.milestone as MilestoneItem).projectId;
        const qBody = await fetcher('/api/tasks/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filter: { kind: 'cond', fieldId: 'projectId', op: 'eq', value: pm }, limit: 200 }),
        }).then(readJson);
        setProjectCandidates(Array.isArray(qBody.rows) ? (qBody.rows as Array<{ id: string; title: string }>) : []);
      }
    },
    [fetcher, setSelected],
  );

  const openDetail = (m: MilestoneItem) => {
    setSelected(m);
    setCategoryFilter('');
    setCheckedCandidates([]);
    setEditOpen(false);
    setDetailError('');
    setNotice('');
    void loadDetailTasks(m.id, '').catch((err: unknown) => setDetailError(err instanceof Error ? err.message : String(err)));
  };

  const handleMsTableClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const anchor = target.closest('a');
    if (anchor) {
      const href = anchor.getAttribute('href') ?? '';
      if (href.includes('projectId=')) {
        e.preventDefault();
        const pid = new URL(href, window.location.origin).searchParams.get('projectId');
        if (pid) setDetailProjectId(pid);
      }
      return;
    }
    const titleNode = target.closest('.pactor-agent-table__title');
    if (titleNode) {
      const tr = titleNode.closest('tr[data-row]');
      const rowId = tr?.getAttribute('data-row');
      const m = milestones.find((x) => x.id === rowId);
      if (m) openDetail(m);
    }
  };

  const refreshCurrent = useCallback(async () => {
    const cur = selectedRef.current;
    if (!cur) return;
    await loadMilestones();
    await loadDetailTasks(cur.id, categoryFilter);
  }, [loadMilestones, loadDetailTasks, categoryFilter]);

  const handleCreate = async () => {
    setCreateError('');
    try {
      const res = await fetcher('/api/v1/milestones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cTitle,
          projectId: cProjectId,
          ...(cTargetDay ? { targetDay: cTargetDay } : {}),
          ...(cOwnerId ? { ownerId: cOwnerId } : {}),
          ...(cGoal.trim() ? { goal: cGoal.trim() } : {}),
          ...(cCriteria.trim() ? { acceptanceCriteria: cCriteria.trim() } : {}),
          acceptanceMode: cMode,
        }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(milestoneErrorMessage(body, res.status));
      const created = body.milestone as MilestoneItem;
      setCTitle('');
      setCTargetDay('');
      setCGoal('');
      setCCriteria('');
      setCreateOpen(false);
      await loadMilestones();
      openDetail(created);
      setNotice('里程碑已创建');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleArchive = async (m: MilestoneItem) => {
    try {
      const res = await fetcher(`/api/v1/milestones/${encodeURIComponent(m.id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: m.version }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(milestoneErrorMessage(body, res.status));
      if (selectedRef.current?.id === m.id) setSelected(null);
      await loadMilestones();
      setNotice('里程碑已归档（关联任务未删除）');
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    }
  };

  const runLifecycleChange = async (nextLifecycle: string) => {
    const cur = selectedRef.current;
    if (!cur) return;
    setDetailError('');
    try {
      const res = await fetcher(`/api/v1/milestones/${encodeURIComponent(cur.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: cur.version, lifecycle: nextLifecycle }),
      });
      const body = await readJson(res);
      if (!res.ok) {
        if (body.error === 'version_conflict') {
          await loadMilestones().catch(() => undefined);
          await loadDetailTasks(cur.id, categoryFilter).catch(() => undefined);
        }
        throw new Error(milestoneErrorMessage(body, res.status, { remainingRequiredCount: cur.summary?.remainingRequiredCount, targetLifecycle: nextLifecycle }));
      }
      if (body.milestone) setSelected(body.milestone as MilestoneItem);
      await loadDetailTasks(cur.id, categoryFilter);
      await loadMilestones();
      setNotice(LIFECYCLE_SUCCESS_LABELS[nextLifecycle] ?? '里程碑状态已更新');
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveEdit = async () => {
    const cur = selectedRef.current;
    if (!cur) return;
    setDetailError('');
    try {
      const res = await fetcher(`/api/v1/milestones/${encodeURIComponent(cur.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: cur.version,
          title: editTitle,
          targetDay: editTargetDay || null,
        }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(milestoneErrorMessage(body, res.status));
      setEditOpen(false);
      await refreshCurrent();
      setNotice('里程碑已更新');
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddSelectedCandidates = async () => {
    const cur = selectedRef.current;
    if (!cur || checkedCandidates.length === 0) return;
    setDetailError('');
    try {
      const res = await fetcher(`/api/v1/milestones/${encodeURIComponent(cur.id)}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ taskIds: checkedCandidates, primary: addPrimary, expectedVersion: cur.version }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(milestoneErrorMessage(body, res.status));
      if (body.milestone) setSelected(body.milestone as MilestoneItem);
      setCheckedCandidates([]);
      await refreshCurrent();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleQuickCreate = async () => {
    const cur = selectedRef.current;
    if (!cur || !quickTitle.trim()) return;
    setDetailError('');
    try {
      const res = await fetcher(`/api/v1/milestones/${encodeURIComponent(cur.id)}/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newTasks: [{ title: quickTitle.trim() }], expectedVersion: cur.version }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(milestoneErrorMessage(body, res.status));
      if (body.milestone) setSelected(body.milestone as MilestoneItem);
      setQuickTitle('');
      await refreshCurrent();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLinkPatch = async (taskId: string, patch: Record<string, unknown>) => {
    const cur = selectedRef.current;
    if (!cur) return;
    setDetailError('');
    try {
      const res = await fetcher(`/api/v1/milestones/${encodeURIComponent(cur.id)}/tasks/${encodeURIComponent(taskId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, expectedVersion: cur.version }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(milestoneErrorMessage(body, res.status));
      if (body.milestone) setSelected(body.milestone as MilestoneItem);
      await refreshCurrent();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveTask = async (taskId: string) => {
    const cur = selectedRef.current;
    if (!cur) return;
    setDetailError('');
    try {
      const res = await fetcher(`/api/v1/milestones/${encodeURIComponent(cur.id)}/tasks/${encodeURIComponent(taskId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: cur.version }),
      });
      const body = await readJson(res);
      if (!res.ok) throw new Error(milestoneErrorMessage(body, res.status));
      if (body.milestone) setSelected(body.milestone as MilestoneItem);
      await refreshCurrent();
      setNotice('已移出关联（任务未删除）');
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    }
  };

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? id;
  const filteredMilestones = filterLifecycle ? milestones.filter((m) => m.lifecycle === filterLifecycle) : milestones;
  const msTableRows: DataTableRow[] = filteredMilestones.map((m) => ({
    id: m.id,
    title: m.title,
    project: { label: projectName(m.projectId), href: `/projects?projectId=${encodeURIComponent(m.projectId)}&detail=1` },
    lifecycle: LIFECYCLE_LABELS[m.lifecycle] ?? m.lifecycle,
    health: HEALTH_LABELS[m.health.level] ?? m.health.level,
    progress:
      m.summary.completionRate === null
        ? `暂无任务（${m.summary.completedCount}/${m.summary.effectiveTotal}）`
        : `${Math.round(m.summary.completionRate * 100)}% · ${m.summary.completedCount}/${m.summary.effectiveTotal}`,
    targetDay: m.targetDay ?? '未设置',
  }));
  const memberIds = new Set(memberTasks.map((t) => t.id));
  const candidates = projectCandidates.filter((t) => !memberIds.has(t.id));

  return (
    <div data-testid="milestones-view" style={{ display: 'grid', gap: 16 }}>
      <header data-testid="milestones-header" className="ledger-page-head app-sticky-head">
        <h1 className="ledger-page-title">里程碑</h1>
        <span data-testid="open-create-milestone">
          <Button text="新建里程碑" icon="plus" variant="primary" size="small" onClick={() => setCreateOpen((v) => !v)} />
        </span>
      </header>

      <section data-testid="milestones-filters" className="ledger-soft-panel app-filter-block" aria-label="里程碑筛选">
        <div data-testid="milestone-project-filter">
          <Segmented
            options={[{ label: '全部项目', value: '' }, ...projects.map((p) => ({ label: p.name, value: p.id }))]}
            value={filterProjectId}
            onChange={(v) => setFilterProjectId(String(v))}
          />
        </div>
        <div data-testid="milestone-lifecycle-filter">
          <Segmented
            options={[{ label: '全部状态', value: '' }, ...Object.entries(LIFECYCLE_LABELS).map(([value, label]) => ({ value, label }))]}
            value={filterLifecycle}
            onChange={(v) => setFilterLifecycle(String(v))}
          />
        </div>
        <Checkbox label="包含已归档" value={includeArchived} onChange={setIncludeArchived} />
      </section>

      <div className="milestones-list-block" style={{ display: 'grid', gap: 12, minWidth: 0 }}>
        {notice ? <Message content={notice} variant="success" /> : null}
        {listError ? <Message content={listError} variant="error" /> : null}

        <div data-testid="milestones-table" onClick={handleMsTableClick} style={{ minWidth: 0 }}>
          <RegionLoading loading={listLoading} hasData={msTableRows.length > 0} text="正在加载里程碑…" minHeight={220}>
          <DataTable
            title="里程碑列表"
            columns={MS_COLUMNS}
            rows={msTableRows}
            tagTones={MS_TAG_TONES}
            editable={false}
            paginate={false}
            exportable={false}
            emptyState={{ title: '暂无符合条件的里程碑', description: '可点击右上角新建里程碑。' }}
            onRowOpen={(row) => {
              const m = filteredMilestones.find((x) => x.id === String(row.id));
              if (m) openDetail(m);
            }}
          />
          </RegionLoading>
        </div>
      </div>

      <Drawer open={createOpen} handleOnly onOpenChange={(open: boolean) => { if (!open) setCreateOpen(false); }} direction="right">
        <DrawerContent className="milestone-drawer" data-testid="create-milestone-drawer">
          <DrawerHeader>
            <DrawerTitle>新建里程碑</DrawerTitle>
          </DrawerHeader>
          <div className="milestone-drawer-body">
            <div className="ms-form" data-testid="create-milestone-panel">
              <div className="ms-field">
                <label className="ms-label" htmlFor="ms-create-title">里程碑名称<span className="ms-required">*</span></label>
                <Input id="ms-create-title" ariaLabel="里程碑名称" size="middle" value={cTitle} onChange={setCTitle} placeholder="例如：V1.2 正式发布" maxLength={80} />
              </div>

              <div className="ms-form-row">
                <div className="ms-field">
                  <label className="ms-label" htmlFor="ms-create-project">所属项目</label>
                  <Select
                    id="ms-create-project"
                    options={projects.length === 0 ? [{ label: '默认项目', value: 'proj-default' }] : projects.map((p) => ({ label: p.name, value: p.id }))}
                    value={cProjectId}
                    allowClear={false}
                    onChange={(v) => setCProjectId(String(v))}
                  />
                </div>
                <div className="ms-field">
                  <label className="ms-label" htmlFor="ms-create-owner">负责人</label>
                  <Select
                    id="ms-create-owner"
                    options={[{ label: '默认为我（不指定）', value: '__self__' }, ...members.map((m) => ({ label: m.name, value: m.id }))]}
                    value={cOwnerId || '__self__'}
                    allowClear={false}
                    onChange={(v) => setCOwnerId(String(v) === '__self__' ? '' : String(v))}
                  />
                </div>
              </div>

              <div className="ms-form-row">
                <div className="ms-field">
                  <label className="ms-label" htmlFor="ms-create-target-day">目标日期</label>
                  <DatePicker id="ms-create-target-day" size="middle" value={cTargetDay || undefined} onChange={(v) => setCTargetDay(v ?? '')} placeholder="选择目标日期（可留空）" allowClear />
                  <p className="ms-hint">点击日历选择目标日期，可留空不设置</p>
                </div>
                <div className="ms-field">
                  <span className="ms-label">验收方式</span>
                  <Segmented
                    fullWidth
                    options={[{ label: '人工确认达成', value: 'manual' }, { label: '自动达成', value: 'auto' }]}
                    value={cMode}
                    onChange={(v) => setCMode(v as 'manual' | 'auto')}
                  />
                  <p className="ms-hint">自动达成需满足验收口径全部完成</p>
                </div>
              </div>

              <div className="ms-field">
                <label className="ms-label" htmlFor="ms-create-goal">目标说明</label>
                <Textarea id="ms-create-goal" rows={2} autoSize={{ minRows: 2, maxRows: 5 }} value={cGoal} onChange={setCGoal} placeholder="简要说明该里程碑要达成的业务或交付目标（可选）" />
              </div>

              <div className="ms-field">
                <label className="ms-label" htmlFor="ms-create-criteria">验收标准</label>
                <Textarea id="ms-create-criteria" rows={3} autoSize={{ minRows: 3, maxRows: 7 }} value={cCriteria} onChange={setCCriteria} placeholder="列出验收通过的明确条件、交付物或质量指标（可选）" />
              </div>

              {createError ? <Message content={createError} variant="error" /> : null}
            </div>
          </div>
          <div className="milestone-drawer-footer">
            <Button text="取消" size="middle" onClick={() => setCreateOpen(false)} />
            <Button text="创建里程碑" icon="plus" size="middle" variant="primary" disabled={!cTitle.trim()} onClick={() => void handleCreate()} />
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer
        open={Boolean(selected)}
        handleOnly
        onOpenChange={(open: boolean) => {
          if (!open) {
            setSelected(null);
            setEditOpen(false);
          }
        }}
        direction="right"
      >
        {selected ? (
          <DrawerContent data-testid="milestone-detail" className="milestone-drawer">
            <DrawerHeader>
              <div className="milestone-drawer-title-row">
                <DrawerTitle className="ms-detail-title">{selected.title}</DrawerTitle>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Badge text={LIFECYCLE_LABELS[selected.lifecycle] ?? selected.lifecycle} tone={LIFECYCLE_TAG_COLORS[selected.lifecycle] ?? 'neutral'}  />
                  <Badge text={`健康度：${HEALTH_LABELS[selected.health.level] ?? selected.health.level}`} tone={HEALTH_TAG_COLORS[selected.health.level] ?? 'neutral'}  />
                </div>
              </div>
            </DrawerHeader>

            <div className="milestone-drawer-body">
              <div className="ms-detail-stack">
                {detailError ? <Message content={detailError} variant="error" /> : null}

                {!selected.archivedAt ? (
                  <div className="ms-detail-action-bar">
                    <div className="ms-action-group">
                      {nextTransitions(selected.lifecycle).map((t) => (
                        <Button key={t.next} text={t.label} icon={t.next === 'achieved' ? 'check' : undefined} size="small" variant={t.next === 'achieved' ? 'primary' : 'text'} className={t.next === 'achieved' ? undefined : 'btn-quiet'} onClick={() => void runLifecycleChange(t.next)} />
                      ))}
                    </div>
                    <div className="ms-action-group">
                      <Button
                        text="编辑信息"
                        icon="pencil"
                        size="small"
                        variant="text"
                        className="btn-quiet"
                        onClick={() => {
                          setEditOpen((v) => !v);
                          setEditTitle(selected.title);
                          setEditTargetDay(selected.targetDay ?? '');
                        }}
                      />
                      <Popconfirm
                        title={`确认归档里程碑「${selected.title}」？`}
                        description="归档后不再计入默认列表，已关联的任务不会被删除。"
                        confirmText="归档"
                        cancelText="取消"
                        danger
                        onConfirm={() => void handleArchive(selected)}
                      >
                        <Button text="归档" icon="archive" size="small" variant="text" danger className="btn-quiet btn-quiet-danger" />
                      </Popconfirm>
                    </div>
                  </div>
                ) : null}

                {editOpen && !selected.archivedAt && (
                  <div data-testid="milestone-edit-panel" className="ms-edit-panel">
                    <div className="ms-edit-panel-head">
                      <strong className="ms-edit-title">编辑里程碑信息</strong>
                      <Text size="small" type="secondary">仅修改基础信息，阶段变更请使用上方流转操作</Text>
                    </div>
                    <div className="ms-form-row">
                      <div className="ms-field">
                        <label className="ms-label" htmlFor="ms-edit-title">标题<span className="ms-required">*</span></label>
                        <Input id="ms-edit-title" ariaLabel="编辑里程碑标题" size="middle" value={editTitle} onChange={setEditTitle} placeholder="输入里程碑名称" maxLength={80} />
                      </div>
                      <div className="ms-field">
                        <label className="ms-label" htmlFor="ms-edit-target-day">目标日期</label>
                        <DatePicker id="ms-edit-target-day" size="middle" value={editTargetDay || undefined} onChange={(v) => setEditTargetDay(v ?? '')} placeholder="选择目标日期" allowClear />
                        <p className="ms-hint">从日历选择日期，悬停清除可设为不指定</p>
                      </div>
                    </div>
                    <div className="ms-edit-actions">
                      <Button text="取消编辑" size="middle" variant="text" className="btn-quiet btn-quiet-md" onClick={() => setEditOpen(false)} />
                      <Button text="保存里程碑修改" icon="save" size="middle" variant="primary" disabled={!editTitle.trim()} onClick={() => void handleSaveEdit()} />
                    </div>
                  </div>
                )}

                <section className="ms-detail-section" aria-label="目标与验收">
                  <div className="ms-section-head">
                    <h3 className="ms-section-title">目标与验收</h3>
                    <Badge text={`验收版本 v${selected.acceptanceVersion ?? 1}`} tone="neutral"  />
                  </div>

                  <div className="ms-detail-stat-grid">
                    <div className="ledger-stat-tile">
                      <Statistic title="完成率" value={selected.summary.completionRate === null ? '—' : `${Math.round(selected.summary.completionRate * 100)}%`} />
                    </div>
                    <div className="ledger-stat-tile">
                      <Statistic title="已完成 / 有效" value={`${selected.summary.completedCount}/${selected.summary.effectiveTotal}`} />
                    </div>
                    <div className="ledger-stat-tile">
                      <Statistic title="逾期任务" value={selected.summary.overdueCount} />
                    </div>
                    <div className="ledger-stat-tile">
                      <Statistic title="未排期" value={selected.summary.unscheduledCount} />
                    </div>
                  </div>

                  {selected.health.reasons.length > 0 ? (
                    <div className="ms-health-strip">
                      <Badge text="健康提示" tone="warning"  />
                      <span>{selected.health.reasons.map(formatHealthReason).join('；')}</span>
                    </div>
                  ) : null}

                  <div className="ms-kv-list">
                    <div className="ms-kv-row">
                      <span className="ms-kv-label">所属项目</span>
                      <div className="ms-kv-val">
                        <Button className="ledger-link-btn" text={projectName(selected.projectId)} variant="link" size="small" onClick={() => setDetailProjectId(selected.projectId)} />
                      </div>
                    </div>
                    <div className="ms-kv-row">
                      <span className="ms-kv-label">目标日期</span>
                      <div className="ms-kv-val ms-kv-inline">
                        <span>{selected.targetDay ?? '未设置'}</span>
                        {selected.health.isTargetOverdue ? <Badge text="已逾期" tone="danger"  /> : null}
                      </div>
                    </div>
                    <div className="ms-kv-row">
                      <span className="ms-kv-label">目标说明</span>
                      <span className="ms-kv-val">{selected.goal || '未填写目标说明'}</span>
                    </div>
                    <div className="ms-kv-row">
                      <span className="ms-kv-label">验收标准</span>
                      <span className="ms-kv-val">{selected.acceptanceCriteria || '未填写验收标准'}</span>
                    </div>
                  </div>

                  {selected.acceptanceSnapshot ? (
                    <div className="scheme-dialog-summary ms-snapshot-strip" data-testid="acceptance-snapshot-info">
                      <span>{'第 ' + (selected.acceptanceVersion ?? 1) + ' 次验收已冻结快照 · 共 ' + (selected.acceptanceSnapshot.taskIds?.length ?? 0) + ' 项任务 · ' + selected.acceptanceSnapshot.achievedAt}</span>
                    </div>
                  ) : null}
                </section>

                <section className="ms-detail-section" aria-label="关联任务列表">
                  <div className="ms-section-head">
                    <h3 className="ms-section-title">关联任务</h3>
                    <Badge text={`当前筛选 ${displayTasks.length} 项`} tone="neutral"  />
                  </div>

                  <div className="ms-seg-scroll">
                    <Segmented
                      options={[
                        { label: `全部 ${selected.summary.effectiveTotal}`, value: '' },
                        ...Object.keys(CATEGORY_LABELS).map((cat) => ({
                          label: `${CATEGORY_LABELS[cat]} ${selected.summary.byCategory[cat] ?? 0}`,
                          value: cat,
                        })),
                      ]}
                      value={categoryFilter}
                      onChange={(v) => { const next = String(v); setCategoryFilter(next); void loadDetailTasks(selected.id, next); }}
                    />
                  </div>

                  <div className="ms-task-list">
                    {displayTasks.length === 0 ? (
                      <div className="ms-task-empty">
                        <Empty title="当前筛选下暂无成员任务" />
                      </div>
                    ) : (
                      displayTasks.map((t) => (
                        <div key={t.id} data-milestone-task={t.id} className="ms-task-item row-reveal-host">
                          <div className="ms-task-top">
                            <div className="ms-task-head-text">
                              <strong className="ms-task-title">{t.title}</strong>
                              <div className="ms-task-tags">
                                <Badge text={CATEGORY_LABELS[t.statusCategory] ?? t.statusCategory} tone={TASK_STATUS_TAG_COLORS[t.statusCategory] ?? 'neutral'}  />
                                {t.milestoneLink?.relationRole === 'primary' ? <Badge text="主归属" tone="info"  /> : null}
                                {t.milestoneLink && !t.milestoneLink.required ? <Badge text="可选" tone="neutral"  /> : null}
                                {t.milestoneLink?.exempted ? <Badge text="已豁免" tone="neutral"  /> : null}
                              </div>
                            </div>
                            {!selected.archivedAt && selected.lifecycle !== 'achieved' && (
                              <div className="ms-task-actions row-reveal-actions">
                                {t.milestoneLink?.relationRole !== 'primary' && (
                                  <Button text="设为主归属" size="small" variant="text" className="btn-quiet" onClick={() => void handleLinkPatch(t.id, { primary: true })} />
                                )}
                                {t.statusCategory === 'canceled' && !t.milestoneLink?.exempted && (
                                  <Button text="豁免" size="small" variant="text" className="btn-quiet" onClick={() => { setExemptTargetId(t.id); setExemptReason(''); }} />
                                )}
                                <Popconfirm
                                  title={`确认将「${t.title}」移出里程碑？`}
                                  description="仅解除与当前里程碑的关联，任务本身不会被删除。"
                                  confirmText="移出"
                                  cancelText="取消"
                                  danger
                                  onConfirm={() => void handleRemoveTask(t.id)}
                                >
                                  <Button text="移出" size="small" variant="text" danger className="btn-quiet btn-quiet-danger" />
                                </Popconfirm>
                              </div>
                            )}
                          </div>
                          <div className="ms-task-meta">
                            <span>{'编号 ' + (t.code ?? t.id)}</span>
                            <span>{'截止 ' + (t.dueDate ?? '未排期')}</span>
                            {t.milestoneLink?.exempted && t.milestoneLink.exemptReason ? <span>{'豁免原因：' + t.milestoneLink.exemptReason}</span> : null}
                          </div>
                          {exemptTargetId === t.id && (
                            <div className="ms-exempt-editor">
                              <div className="ms-exempt-input">
                                <Input ariaLabel={`豁免原因 ${t.title}`} size="small" value={exemptReason} placeholder="填写豁免原因" onChange={setExemptReason} />
                              </div>
                              <Button text="确认豁免" icon="check" variant="primary" size="small" onClick={() => { void handleLinkPatch(t.id, { exempted: true, exemptReason }).then(() => setExemptTargetId(null)); }} />
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </section>

                {!selected.archivedAt && selected.lifecycle !== 'achieved' && (
                  <section className="ms-detail-section" aria-label="添加任务">
                    <div className="ms-section-head">
                      <h3 className="ms-section-title">添加任务</h3>
                    </div>

                    <div className="ms-add-subblock">
                      <span className="ms-label">新建任务并加入</span>
                      <div className="milestone-quick-row">
                        <div className="milestone-quick-input">
                          <Input ariaLabel="里程碑内新建任务标题" value={quickTitle} placeholder="输入新任务标题，创建后加入本里程碑" onChange={setQuickTitle} size="middle" onSearch={() => void handleQuickCreate()} />
                        </div>
                        <Button text="快速创建并加入" icon="plus" variant="primary" size="small" onClick={() => void handleQuickCreate()} />
                      </div>
                    </div>

                    <div className="ms-sub-divider" />

                    <div className="ms-add-subblock">
                      <div className="ms-add-sub-head">
                        <span className="ms-label">从项目已有任务加入</span>
                        <div className="ms-add-sub-actions">
                          <Checkbox label="设为主归属" value={addPrimary} onChange={setAddPrimary} />
                          <Button text="加入选中任务" icon="check" size="small" disabled={checkedCandidates.length === 0} onClick={() => void handleAddSelectedCandidates()} />
                        </div>
                      </div>
                      {candidates.length === 0 ? (
                        <p className="ms-candidate-empty">项目内暂无可加入的其他任务</p>
                      ) : (
                        <div className="ms-candidate-grid">
                          {candidates.map((t) => (
                            <div key={t.id} data-candidate-id={t.id} className="ms-candidate-item">
                              <Checkbox
                                label={t.title}
                                value={checkedCandidates.includes(t.id)}
                                onChange={(checked) =>
                                  setCheckedCandidates((prev) => checked ? [...prev, t.id] : prev.filter((x) => x !== t.id))
                                }
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </div>
            </div>
            <div className="milestone-drawer-footer">
              <Button text="关闭详情" size="small" variant="text" className="btn-quiet" onClick={() => { setSelected(null); setEditOpen(false); }} />
            </div>
          </DrawerContent>
        ) : null}
      </Drawer>

      {detailProjectId && (
        <ProjectDetailDialog
          projectId={detailProjectId}
          fetcher={fetcher}
          onClose={() => setDetailProjectId(null)}
        />
      )}
    </div>
  );
}
