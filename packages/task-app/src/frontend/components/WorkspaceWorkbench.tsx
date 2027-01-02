'use client';

import { Badge, Button, Card, Flex, Icon, Input, Message, Progress, Select, Statistic, Text } from '@pactor-app/ui/components';
import { RegionLoading } from './RegionLoading';
import { getCachedViewData, setCachedViewData } from '../view-data-cache';
import { buildPlanContextSources, type PlanChatResultData } from '../plan-chat';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@pactor-app/ui/ui';
import { PlanChatPanel } from './PlanChatPanel';
import { useChatOpenFlag } from '../chat-session-store';
import type { PlanConfirmInput } from './PlanInlinePreviewCard';
import { DataTable, type DataTableColumn, type DataTableRow, type DataTableTagTone } from '@pactor-pro/components';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';
import { ProjectDetailDialog } from './ProjectDetailDialog';
import { DataTableDeleteGuard } from './DataTableDeleteGuard';

const defaultFetcher: FieldsFetcher = (url, init) => fetch(url, init);

interface ProjectBrief {
  id: string;
  name: string;
}

interface MemberBrief {
  id: string;
  name: string;
}

interface TaskRow {
  id: string;
  title: string;
  code?: string;
  projectId: string;
  typeId?: string;
  statusId: string;
  statusCategory: string;
  priority: string;
  estimate?: number | string | null;
  labelIds?: string[];
  assigneeId: string | null;
  ownerId?: string | null;
  version: number;
  dueDate?: string | null;
  updatedAt?: string;
}

interface LabelBrief {
  id: string;
  name: string;
  colorToken?: string;
}

const STATUS_CATEGORIES = [
  { value: 'todo', label: '待处理' },
  { value: 'active', label: '进行中' },
  { value: 'waiting', label: '待反馈' },
  { value: 'review', label: '待审核' },
  { value: 'blocked', label: '阻塞' },
  { value: 'done', label: '已完成' },
  { value: 'canceled', label: '已取消' },
];

const STATUS_TAG_TONES: Record<string, DataTableTagTone> = {
  待处理: 'gray',
  进行中: 'blue',
  待反馈: 'amber',
  待审核: 'violet',
  阻塞: 'pink',
  已完成: 'green',
  已取消: 'gray',
};

const PRIORITY_LABELS: Record<string, string> = { urgent: '紧急', high: '高', normal: '普通', medium: '中', low: '低', none: '无' };

const PRIORITY_TAG_TONES: Record<string, DataTableTagTone> = {
  紧急: 'pink',
  高: 'amber',
  普通: 'blue',
  中: 'blue',
  低: 'gray',
  无: 'gray',
};

const TABLE_TAG_TONES: Record<string, DataTableTagTone> = { ...STATUS_TAG_TONES, ...PRIORITY_TAG_TONES };

function labelTokenToTableTone(colorToken?: string): DataTableTagTone {
  if (colorToken === 'sky') return 'blue';
  if (colorToken === 'rose') return 'pink';
  if (colorToken === 'green') return 'green';
  if (colorToken === 'amber') return 'amber';
  if (colorToken === 'violet') return 'violet';
  return 'gray';
}

function formatDateTimeShort(value?: string): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value).slice(0, 16).replace('T', ' ');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const TABLE_COLUMNS: DataTableColumn[] = [
  { key: 'title', label: '任务', type: 'title', width: 260, fixed: 'left' },
  { key: 'code', label: '编号', type: 'text', width: 96, editable: false },
  { key: 'assignee', label: '负责人', type: 'text', width: 116 },
  { key: 'status', label: '状态', type: 'tag', width: 116, options: STATUS_CATEGORIES.map((s) => s.label) },
  { key: 'priority', label: '优先级', type: 'tag', width: 96, options: Object.values(PRIORITY_LABELS), editable: false },
  { key: 'labels', label: '标签', type: 'tag', width: 170, editable: false },
  { key: 'estimate', label: '估算(天)', type: 'number', width: 96, editable: false },
  { key: 'dueDate', label: '截止日期', type: 'text', width: 118, editable: false },
  { key: 'updatedAt', label: '更新时间', type: 'text', width: 132, editable: false },
];

const ALL_PROJECTS_VALUE = '__all__';

function statusLabelOf(category: string): string {
  return STATUS_CATEGORIES.find((s) => s.value === category)?.label ?? category;
}

function extractTitleText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && 'title' in value) {
    return String((value as { title?: unknown }).title ?? '').trim();
  }
  return '';
}

function extractFirstTagLabel(value: unknown): string {
  if (Array.isArray(value)) {
    const first = value[0];
    if (first && typeof first === 'object' && 'label' in first) return String((first as { label?: unknown }).label ?? '').trim();
    return String(first ?? '').trim();
  }
  return String(value ?? '').split(/[,，、;；/\n]/)[0]?.trim() ?? '';
}

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.reason ?? data.error ?? `HTTP ${res.status}`));
  return data;
}

export function WorkspaceWorkbench(props: {
  fetcher?: FieldsFetcher;
  currentUserId?: string;
  onNavigate?: (to: string) => void;
}) {
  const fetcher = props.fetcher ?? defaultFetcher;
  const currentUserId = props.currentUserId ?? 'u-1';
  const cacheEnabled = props.fetcher == null;

  const [projects, setProjects] = useState<ProjectBrief[]>(() => (cacheEnabled ? getCachedViewData("ws:projects") ?? [] : []));
  const [members, setMembers] = useState<MemberBrief[]>(() => (cacheEnabled ? getCachedViewData("ws:members") ?? [] : []));
  const [tasks, setTasks] = useState<TaskRow[]>(() => (cacheEnabled ? getCachedViewData("ws:tasks") ?? [] : []));
  const [allLabels, setAllLabels] = useState<LabelBrief[]>(() => (cacheEnabled ? getCachedViewData("ws:labels") ?? [] : []));
  const [milestones, setMilestones] = useState<Array<{ id: string; name?: string }>>(() => (cacheEnabled ? getCachedViewData("ws:milestones") ?? [] : []));
  const tasksRef = useRef<TaskRow[]>(tasks);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'today' | 'mine' | 'review' | 'blocked'>('today');
  const [searchText, setSearchText] = useState('');
  const [quickTitle, setQuickTitle] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [initialLoading, setInitialLoading] = useState(() => (cacheEnabled ? !getCachedViewData("ws:loaded") : true));
  const [tableLoading, setTableLoading] = useState(false);

  const [detailProjectId, setDetailProjectId] = useState<string | null>(null);

  const [quickOpen, setQuickOpen] = useState(false);
  const [wsAiOpen, setWsAiOpen] = useChatOpenFlag('workspace:aiOpen', false);
  const tableSyncingRef = useRef(false);

  const showError = useCallback((message: string | null) => {
    setError(message);
    if (message) setNotice(null);
  }, []);

  useEffect(() => {
    if (!cacheEnabled) return;
    setCachedViewData("ws:tasks", tasks);
    tasksRef.current = tasks;
  }, [cacheEnabled, tasks]);
  useEffect(() => {
    if (!cacheEnabled) return;
    setCachedViewData("ws:projects", projects);
    setCachedViewData("ws:members", members);
    setCachedViewData("ws:labels", allLabels);
    setCachedViewData("ws:milestones", milestones);
  }, [cacheEnabled, projects, members, allLabels, milestones]);

  const applyLoadedTasks = useCallback((next: TaskRow[]) => {
    tasksRef.current = next;
    setTasks(next);
  }, []);

  const loadTasks = useCallback(async () => {
    setTableLoading(true);
    try {
      const res = await fetcher('/api/v1/tasks?limit=200');
      const body = await parseJson(res);
      const rows = Array.isArray(body.rows) ? (body.rows as TaskRow[]) : [];
      applyLoadedTasks(rows);
    } finally {
      setTableLoading(false);
    }
  }, [applyLoadedTasks, fetcher]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetcher('/api/v1/projects').then(parseJson).catch((e) => { if (!cancelled) showError(String(e.message ?? e)); return { projects: [] }; }),
      fetcher('/api/v1/members').then(parseJson).catch(() => ({ members: [] })),
      fetcher('/api/v1/tasks?limit=200').then(parseJson).catch(() => ({ rows: [] })),
      fetcher('/api/v1/milestones').then(parseJson).catch(() => ({ milestones: [] })),
      fetcher('/api/v1/labels').then(parseJson).catch(() => ({ labels: [] })),
    ]).then(([pBody, mBody, tBody, msBody, lBody]) => {
      if (cancelled) return;
      setProjects(Array.isArray(pBody.projects) ? (pBody.projects as ProjectBrief[]) : []);
      setMembers(Array.isArray(mBody.members) ? (mBody.members as MemberBrief[]) : []);
      applyLoadedTasks(Array.isArray(tBody.rows) ? (tBody.rows as TaskRow[]) : []);
      setMilestones(Array.isArray(msBody.milestones) ? (msBody.milestones as Array<{ id: string; name?: string }>) : []);
      setAllLabels(Array.isArray(lBody.labels) ? (lBody.labels as LabelBrief[]) : []);
    }).catch((e) => {
      if (!cancelled) showError(e instanceof Error ? e.message : String(e));
    }).finally(() => {
      if (!cancelled) { setInitialLoading(false); if (cacheEnabled) setCachedViewData("ws:loaded", true); }
    });
    return () => {
      cancelled = true;
    };
  }, [applyLoadedTasks, fetcher, showError, cacheEnabled]);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) ?? null;
  const defaultProject = projects[0] ?? null;
  const targetProjectId = selectedProject?.id ?? defaultProject?.id ?? 'proj-default';
  const targetProjectName = selectedProject?.name ?? defaultProject?.name ?? '默认项目';
  const scopeName = selectedProject?.name ?? '全部工作空间';

  const navigate = (to: string) => {
    if (props.onNavigate) props.onNavigate(to);
    else window.location.assign(to);
  };

  const openCreateDialog = () => {
    setQuickTitle('');
    showError(null);
    setQuickOpen(true);
  };

  const quickCreate = async () => {
    const title = quickTitle.trim();
    if (!title || busy) return;
    setBusy(true);
    showError(null);
    try {
      const res = await fetcher('/api/v1/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, projectId: targetProjectId, typeId: 'Task' }),
      });
      await parseJson(res);
      setQuickTitle('');
      setQuickOpen(false);
      await loadTasks();
      setNotice(`已创建「${title}」（项目：${targetProjectName}）`);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTableRowsChange = async (nextDraft: DataTableRow[]) => {
    if (tableSyncingRef.current) return;
    tableSyncingRef.current = true;
    setError(null);

    const prevTasks = tasksRef.current;
    const prevById = new Map(prevTasks.map((t) => [t.id, t]));
    const added = nextDraft.filter((r) => !prevById.has(String(r.id)));
    let changedCount = 0;

    try {
      for (const nr of nextDraft) {
        const id = String(nr.id);
        const prev = prevById.get(id);
        if (!prev) continue;

        const nextTitle = extractTitleText(nr.title);
        if (!nextTitle) throw new Error('任务标题不能为空');

        const assigneeText = String(nr.assignee ?? '').trim();
        let assigneeId: string | null = null;
        if (assigneeText && assigneeText !== '未分配') {
          const matched = members.find((m) => m.name === assigneeText || m.id === assigneeText);
          if (matched) {
            assigneeId = matched.id;
          } else if (prevTasks.some((t) => t.assigneeId === assigneeText)) {
            assigneeId = assigneeText;
          } else {
            throw new Error(`未找到负责人「${assigneeText}」，请填写成员姓名或「未分配」`);
          }
        }

        const statusLabel = extractFirstTagLabel(nr.status);
        const statusCategory =
          STATUS_CATEGORIES.find((s) => s.label === statusLabel)?.value ??
          (STATUS_CATEGORIES.some((s) => s.value === statusLabel) ? statusLabel : undefined);
        if (!statusCategory) {
          throw new Error(`无效的任务状态「${statusLabel || '空'}」，请使用：${STATUS_CATEGORIES.map((s) => s.label).join('、')}`);
        }

        const titleChanged = nextTitle !== prev.title;
        const assigneeChanged = assigneeId !== (prev.assigneeId ?? null);
        let version = prev.version;

        if (titleChanged || assigneeChanged) {
          const patchBody: Record<string, unknown> = { expectedVersion: version };
          if (titleChanged) patchBody.title = nextTitle;
          if (assigneeChanged) patchBody.assigneeId = assigneeId;
          const res = await fetcher(`/api/v1/tasks/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchBody),
          });
          const body = await parseJson(res);
          version = (body.task as TaskRow | undefined)?.version ?? version + 1;
          changedCount += 1;
        }

        if (statusCategory !== prev.statusCategory) {
          const res = await fetcher('/api/tasks/commands', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'task.move', itemId: id, targetColumnKey: statusCategory, expectedVersion: version }),
          });
          await parseJson(res);
          changedCount += 1;
        }
      }

      for (const ar of added) {
        const title = extractTitleText(ar.title);
        if (!title) continue;
        const res = await fetcher('/api/v1/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, projectId: targetProjectId, typeId: 'Task' }),
        });
        await parseJson(res);
        changedCount += 1;
      }

      await loadTasks();
      if (changedCount > 0) setNotice(`已同步 ${changedCount} 项变更`);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      await loadTasks().catch(() => undefined);
    } finally {
      tableSyncingRef.current = false;
    }
  };

  const handleDeleteRow = async (rowId: string) => {
    const row = tasksRef.current.find((t) => t.id === rowId);
    if (!row) return;
    setError(null);
    try {
      const res = await fetcher(`/api/v1/tasks/${encodeURIComponent(rowId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: row.version }),
      });
      await parseJson(res);
      await loadTasks();
      setNotice(`已删除「${row.title}」`);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      await loadTasks().catch(() => undefined);
    }
  };

  const chatContextSources = useMemo(
    () => buildPlanContextSources({ projects, tasks, projectId: selectedProjectId }),
    [projects, tasks, selectedProjectId],
  );

  const wsAiPanelRef = useRef<HTMLDivElement>(null);
  const [wsAiFixedBox, setWsAiFixedBox] = useState<{ left: number; width: number } | null>(null);

  useEffect(() => {
    if (!wsAiOpen) {
      setWsAiFixedBox(null);
      return;
    }
    const update = () => {
      if (window.innerWidth <= 1080) {
        setWsAiFixedBox(null);
        return;
      }
      const panel = wsAiPanelRef.current;
      const grid = panel?.parentElement;
      if (!panel || !grid) return;
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').map((v) => parseFloat(v)).filter((n) => !Number.isNaN(n));
      const width = tracks.length >= 2 ? tracks[tracks.length - 1]! : panel.getBoundingClientRect().width;
      const gridRect = grid.getBoundingClientRect();
      const padRight = parseFloat(getComputedStyle(grid).paddingRight || '0') || 0;
      const left = gridRect.right - padRight - width;
      setWsAiFixedBox({ left: Math.round(left * 10) / 10, width: Math.round(width * 10) / 10 });
    };
    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
    };
  }, [wsAiOpen]);

  const resolvePlanMeta = useCallback((data: PlanChatResultData) => {
    const scope = data.scope;
    const planProjectId = typeof scope?.projectId === 'string' && scope.projectId ? scope.projectId : targetProjectId;
    const planProjectName =
      projects.find((p) => p.id === planProjectId)?.name ||
      (typeof scope?.projectName === 'string' && scope.projectId ? scope.projectName : '') ||
      targetProjectName;
    return { projectId: planProjectId, projectName: planProjectName };
  }, [projects, targetProjectId, targetProjectName]);

  const handleConfirmInlinePlan = useCallback(async (payload: PlanConfirmInput): Promise<boolean> => {
    setBusy(true);
    showError(null);
    try {
      const items = payload.items.filter((it) => it.title.trim());
      for (const item of items) {
        const res = await fetcher('/api/v1/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: item.title.trim(),
            projectId: payload.projectId,
            typeId: 'Task',
            estimate: item.estimateDays,
            description: '由工作台 AI 计划预览确认创建',
          }),
        });
        await parseJson(res);
      }
      await loadTasks();
      setNotice(`已在「${payload.projectName}」确认创建 ${items.length} 项任务`);
      return true;
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      await loadTasks().catch(() => undefined);
      return false;
    } finally {
      setBusy(false);
    }
  }, [fetcher, loadTasks, showError]);

  const scopedRows = useMemo(
    () => (selectedProjectId ? tasks.filter((t) => t.projectId === selectedProjectId) : tasks),
    [selectedProjectId, tasks],
  );

  const visibleRows = useMemo(() => {
    let list = scopedRows.filter((t) => {
      if (activeTab === 'today') return !['done', 'canceled'].includes(t.statusCategory);
      if (activeTab === 'mine') return t.assigneeId === currentUserId || t.ownerId === currentUserId;
      if (activeTab === 'blocked') return t.statusCategory === 'blocked';
      return t.statusCategory === 'review';
    });
    if (searchText.trim()) {
      const q = searchText.trim().toLowerCase();
      list = list.filter((t) => t.title.toLowerCase().includes(q));
    }
    return list;
  }, [activeTab, currentUserId, scopedRows, searchText]);

  const tableRows = useMemo<DataTableRow[]>(() => {
    const memberNames = new Map(members.map((m) => [m.id, m.name]));
    const projectNames = new Map(projects.map((p) => [p.id, p.name]));
    const labelById = new Map(allLabels.map((l) => [l.id, l]));
    return visibleRows.map((r) => {
      const labelTags = (Array.isArray(r.labelIds) ? r.labelIds : [])
        .map((lid) => labelById.get(lid))
        .filter((l): l is LabelBrief => Boolean(l))
        .map((l) => ({ label: l.name, tone: labelTokenToTableTone(l.colorToken) }));
      const estimateNum = r.estimate === null || r.estimate === undefined || r.estimate === '' ? undefined : Number(r.estimate);
      return {
        id: r.id,
        title: { title: r.title, subtitle: projectNames.get(r.projectId) ?? r.projectId },
        code: r.code || r.id,
        assignee: r.assigneeId ? (memberNames.get(r.assigneeId) ?? r.assigneeId) : '未分配',
        status: statusLabelOf(r.statusCategory),
        priority: PRIORITY_LABELS[r.priority] ?? (r.priority || '普通'),
        labels: labelTags,
        estimate: estimateNum !== undefined && Number.isFinite(estimateNum) ? estimateNum : undefined,
        dueDate: r.dueDate ? String(r.dueDate).slice(0, 10) : '—',
        updatedAt: formatDateTimeShort(r.updatedAt),
      };
    });
  }, [members, projects, allLabels, visibleRows]);

  const riskStats = useMemo(() => {
    const active = scopedRows.filter((t) => t.statusCategory !== 'canceled');
    const review = active.filter((t) => t.statusCategory === 'review').length;
    const blocked = active.filter((t) => t.statusCategory === 'blocked').length;
    const done = active.filter((t) => t.statusCategory === 'done').length;
    return { total: active.length, review, blocked, done };
  }, [scopedRows]);

  const overviewCounts = useMemo(() => {
    const open = scopedRows.filter((t) => !['done', 'canceled'].includes(t.statusCategory));
    const mine = open.filter((t) => t.assigneeId === currentUserId || t.ownerId === currentUserId).length;
    return {
      today: open.length,
      mine,
      review: open.filter((t) => t.statusCategory === 'review').length,
      blocked: open.filter((t) => t.statusCategory === 'blocked').length,
    };
  }, [currentUserId, scopedRows]);

  const completionPct = riskStats.total > 0 ? Math.round((riskStats.done / riskStats.total) * 100) : 0;

  const projectBreakdowns = useMemo(() => {
    const scoped = selectedProjectId ? projects.filter((p) => p.id === selectedProjectId) : projects;
    return scoped.map((p) => {
      const rows = tasks.filter((t) => t.projectId === p.id && t.statusCategory !== 'canceled');
      const done = rows.filter((t) => t.statusCategory === 'done').length;
      return { id: p.id, name: p.name, total: rows.length, done };
    });
  }, [projects, selectedProjectId, tasks]);

  const scopeProjectOptions = [
    { label: '全部工作空间', value: ALL_PROJECTS_VALUE },
    ...projects.map((p) => ({ label: p.name, value: p.id })),
  ];

  return (
    <div data-testid="workspace-workbench" style={{ display: 'grid', gap: 16, minWidth: 0, width: '100%' }}>
      {error ? <Message content={error} variant="error" /> : null}
      {notice ? <Message content={notice} variant="success" /> : null}

      <div className="ledger-page-head ws-page-head app-sticky-head">
        <div className="ws-head-left">
          <h1 className="ledger-page-title">工作空间</h1>
          <div className="ws-scope-inline">
            <label htmlFor="workspace-project-scope" className="ws-scope-label">项目范围</label>
            <Select
              id="workspace-project-scope"
              size="small"
              options={scopeProjectOptions}
              value={selectedProjectId ?? ALL_PROJECTS_VALUE}
              onChange={(v) => {
                const next = String(v);
                setSelectedProjectId(next === ALL_PROJECTS_VALUE ? null : next);
                setActiveTab('today');
              }}
              allowClear={false}
              style={{ width: 190 }}
            />
            {selectedProject ? (
              <span data-testid="workspace-current-project-link">
                <Button className="ledger-link-btn" text={selectedProject.name} variant="link" size="small" onClick={() => setDetailProjectId(selectedProject.id)} />
              </span>
            ) : null}
          </div>
        </div>

        <div data-testid="workspace-top-actions" className="ws-top-actions">
          <div className="ledger-search-pill ws-search-pill">
            <Input search ariaLabel="搜索快捷命令" placeholder="搜索 / 快捷命令" value={searchText} onChange={setSearchText} size="small" />
          </div>
          <span data-testid="top-quick-new">
            <Button text="新建任务" icon="plus" variant="primary" size="small" onClick={openCreateDialog} />
          </span>
          <div className="ws-nav-links">
            <Button className="ledger-link-btn" text="消息中心" variant="link" size="small" onClick={() => navigate('/messages')} />
            <Button className="ledger-link-btn" text="成员" variant="link" size="small" onClick={() => navigate('/members')} />
            <Button className="ledger-link-btn" text="保存视图" variant="link" size="small" onClick={() => navigate('/tasks/board')} />
            <Button className="ledger-link-btn" text="设置" variant="link" size="small" onClick={() => navigate('/tasks/settings')} />
            <Button className="ledger-link-btn" text="用户设置" variant="link" size="small" onClick={() => navigate('/profile')} />
          </div>
          <Button
            text="AI 对话"
            icon="sparkles"
            size="small"
            variant="text"
            className={wsAiOpen ? 'btn-quiet btn-quiet-active' : 'btn-quiet'}
            onClick={() => setWsAiOpen((v) => !v)}
          />
        </div>
      </div>

      <div className={`ws-body-grid${wsAiOpen ? ' ws-body-grid--ai' : ''}`}>
        <div className="ws-left-col">
          <div className={`ws-overview-band${projectBreakdowns.length === 1 && !wsAiOpen ? ' ws-overview-band--inline' : ''}`}>
            <section className="ledger-soft-panel ws-summary-card" data-testid="workspace-overview-stats" aria-label="范围概览">
          <div className="ws-summary-head">
            <span className="ws-summary-title">范围概览</span>
            <Badge text={scopeName} tone={selectedProject ? 'info' : 'neutral'}  />
          </div>
          <div className="ws-metric-grid">
            <button type="button" data-testid="metric-today" className={`ws-metric-tile${activeTab === 'today' ? ' is-active' : ''}`} onClick={() => setActiveTab('today')}>
              <span className="ws-metric-value">{overviewCounts.today}</span>
              <span className="ws-metric-label">待推进</span>
            </button>
            <button type="button" data-testid="metric-mine" className={`ws-metric-tile${activeTab === 'mine' ? ' is-active' : ''}`} onClick={() => setActiveTab('mine')}>
              <span className="ws-metric-value">{overviewCounts.mine}</span>
              <span className="ws-metric-label">我的任务</span>
            </button>
            <button type="button" data-testid="metric-review" className={`ws-metric-tile${activeTab === 'review' ? ' is-active' : ''}`} onClick={() => setActiveTab('review')}>
              <span className="ws-metric-value">{overviewCounts.review}</span>
              <span className="ws-metric-label">待审核</span>
            </button>
            <button type="button" data-testid="metric-blocked" className={`ws-metric-tile${activeTab === 'blocked' ? ' is-active' : ''}`} onClick={() => setActiveTab('blocked')}>
              <span className="ws-metric-value">{overviewCounts.blocked}</span>
              <span className="ws-metric-label">阻塞</span>
            </button>
          </div>
          <div className="ws-summary-progress">
            <span className="ws-summary-pct-label">{`完成率 ${completionPct}% · 已完成 ${riskStats.done}/${riskStats.total}`}</span>
            <Progress value={completionPct} className="ledger-progress-blue ws-summary-bar" />
          </div>
        </section>

        {projectBreakdowns.length > 0 && (
          <div data-testid="workspace-project-list" className="pulse-grid ws-project-grid" aria-label="项目状态概览">
            {projectBreakdowns.map((pb, idx) => {
              const pct = pb.total > 0 ? Math.round((pb.done / pb.total) * 100) : 0;
              return (
                <div key={pb.id} className={`pulse-card pulse-tone-${idx % 6}`}>
                  <div className="pulse-card-head">
                    <span className="pulse-icon" aria-hidden="true"><Icon name="folder" size={18} /></span>
                    <div className="pulse-card-title-group">
                      <div className="pulse-card-title-row">
                        <Button className="pulse-title-link" text={pb.name} variant="link" size="small" onClick={() => setDetailProjectId(pb.id)} />
                        <Badge
                          text={pb.total === 0 ? '待启动' : pb.done === pb.total ? '已达成' : '推进中'} tone={pb.total === 0 ? 'neutral' : pb.done === pb.total ? 'success' : 'info'}
                         />
                      </div>
                      <div className="pulse-card-meta">{`有效任务 ${pb.total} 项 · 已完成 ${pb.done} 项`}</div>
                    </div>
                  </div>
                  <div className="pulse-card-foot">
                    <div className="pulse-progress-row"><span>项目完成进度</span><span>{`${pct}%`}</span></div>
                    <Progress value={pct} className="pulse-progress" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

          <div data-testid="workspace-main" style={{ display: 'grid', gap: 14, minWidth: 0 }}>
          <div data-testid="workspace-task-table" className="ledger-table-soft" style={{ minWidth: 0 }}>
            <RegionLoading loading={initialLoading || tableLoading} hasData={tableRows.length > 0} text="正在加载任务数据…" minHeight={280}>
            <DataTableDeleteGuard
              onDelete={handleDeleteRow}
              resolveTitle={(id) => tasksRef.current.find((t) => t.id === id)?.title ?? id}
              description="删除后将从任务列表中移除且不可撤销。"
            >
              <DataTable
                title={selectedProject ? `${selectedProject.name} · 任务` : '任务列表'}
                columns={TABLE_COLUMNS}
                rows={tableRows}
                tagTones={TABLE_TAG_TONES}
                editable
                paginate
                pageSize={20}
                pageSizeOptions={[20, 50, 100]}
                exportable
                exportFileName="工作台任务"
                emptyState={{
                  title: '当前范围暂无符合条件的任务',
                  description: '可调整上方视图或在上方输入一句标题新建任务',
                  actionLabel: '新建任务',
                }}
                onEmptyAction={openCreateDialog}
                onRowsChange={(next) => void handleTableRowsChange(next)}
              />
            </DataTableDeleteGuard>
            </RegionLoading>
          </div>

          <Card title="项目进度 / 风险摘要">
            <Flex direction="vertical" gap={12} style={{ marginTop: 8 }}>
              <Flex gap={20} align="center" wrap>
                <Statistic title="里程碑" value={milestones.length} />
                <Statistic title="有效任务" value={riskStats.total} />
                <Statistic title="已完成" value={riskStats.done} />
                <Badge text={`待审核 ${riskStats.review}`} tone={riskStats.review > 0 ? 'info' : 'neutral'}  />
                <Badge text={`阻塞 ${riskStats.blocked}`} tone={riskStats.blocked > 0 ? 'danger' : 'neutral'}  />
              </Flex>
              <Progress value={riskStats.total > 0 ? Math.round((riskStats.done / riskStats.total) * 100) : 0} className="ledger-progress-blue" />
              <div data-testid="risk-summary-text">
                <Text size="small">
                  {`当前范围「${scopeName}」共 ${riskStats.total} 项未取消任务，已完成 ${riskStats.done} 项、待审核 ${riskStats.review} 项、阻塞 ${riskStats.blocked} 项。${
                    riskStats.blocked > 0
                      ? ' 建议先处理阻塞任务并在右侧 AI 对话中拆解推进计划。'
                      : riskStats.review > 0
                        ? ' 建议优先完成待审核交付的评审。'
                        : ' 当前范围节奏平稳，可按今日工作推进。'
                  }`}
                </Text>
              </div>
            </Flex>
          </Card>
          </div>
        </div>

        {wsAiOpen && (
        <div
          ref={wsAiPanelRef}
          data-testid="workspace-ai-chat"
          className="ledger-chat-panel ledger-soft-panel ws-ai-sticky"
          style={wsAiFixedBox ? { position: 'fixed', top: 74, left: wsAiFixedBox.left, width: wsAiFixedBox.width, height: 'calc(100dvh - 90px)' } : undefined}
        >
          <PlanChatPanel
            key={selectedProjectId ? `project:${selectedProjectId}` : 'workspace:all'}
            storageKey={selectedProjectId ? `project:${selectedProjectId}` : 'workspace:all'}
            title={selectedProject ? `AI 对话 · ${selectedProject.name}` : 'AI 对话 · 当前空间'}
            greeting="告诉我你的目标，我会先给出计划预览"
            subtitle={`与当前范围「${scopeName}」绑定；点击「确认」前不会改动工作区任务。`}
            suggestions={[
              { label: '制定版本发布计划', prompt: '帮我制定一个版本发布计划' },
              { label: '拆解本周重点工作', prompt: '拆解本周重点工作的执行步骤' },
              { label: '梳理阻塞处理顺序', prompt: '梳理当前阻塞任务的处理顺序' },
              { label: '生成验收测试清单', prompt: '生成阶段验收与回归测试清单' },
            ]}
            contexts={chatContextSources}
            fetcher={fetcher}
            getProjectId={() => selectedProjectId}
            resolveProjectMeta={resolvePlanMeta}
            planTestId="workspace-plan-preview"
            onConfirm={handleConfirmInlinePlan}
            onNewSessionNotice={() => setNotice('已开启新会话')}
            onClose={() => setWsAiOpen(false)}
          />
        </div>
        )}
      </div>

      {detailProjectId && (
        <ProjectDetailDialog
          projectId={detailProjectId}
          fetcher={fetcher}
          onClose={() => setDetailProjectId(null)}
          onOpenProject={(id) => {
            setDetailProjectId(null);
            setSelectedProjectId(id);
            navigate(`/projects?projectId=${encodeURIComponent(id)}`);
          }}
        />
      )}

      <Dialog open={quickOpen} onOpenChange={(open: boolean) => { if (!open) setQuickOpen(false); }}>
        <DialogContent data-testid="workspace-create-dialog" className="quick-create-dialog sm:max-w-xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>新建任务</DialogTitle>
          </DialogHeader>
          <div className="label-dialog-form">
            <div className="scheme-dialog-summary">
              <Text size="small" type="secondary">默认继承当前范围项目</Text>
              <Badge text={targetProjectName} tone="info"  />
            </div>
            <div className="ms-field">
              <label className="ms-label" htmlFor="ws-quick-create-title">任务标题<span className="ms-required">*</span></label>
              <Input
                id="ws-quick-create-title"
                ariaLabel="快捷新建任务标题"
                size="middle"
                value={quickTitle}
                onChange={setQuickTitle}
                onSearch={() => void quickCreate()}
                placeholder="输入一句任务标题，回车快速创建"
              />
            </div>
          </div>
          <DialogFooter>
            <Button text="取消" size="middle" disabled={busy} onClick={() => setQuickOpen(false)} />
            <Button text="创建任务" size="middle" variant="primary" loading={busy} disabled={!quickTitle.trim() || busy} onClick={() => void quickCreate()} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
