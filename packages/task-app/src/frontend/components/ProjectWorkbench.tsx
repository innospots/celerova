'use client';

import {
  createKanbanOnItemChange,
  rowToTaskViewModel,
  taskToKanbanCard,
  type FilterAstNode,
} from '@celerova/task-core';
import { buildPlanContextSources, type PlanChatResultData } from '../plan-chat';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@pactor-app/ui/ui';
import { PlanChatPanel } from './PlanChatPanel';
import { useChatOpenFlag } from '../chat-session-store';
import type { PlanConfirmInput } from './PlanInlinePreviewCard';
import { ProjectDetailDialog } from './ProjectDetailDialog';
import { DataTableDeleteGuard } from './DataTableDeleteGuard';
import { labelColorTokenToKanbanTone } from './label-colors';
import {
  Badge,
  Button,
  Card,
  Empty,
  Flex,
  Icon,
  Input,
  Message,
  Progress,
  Segmented,
  Select,
  Separator,
  Statistic,
  Text,
} from '@pactor-app/ui/components';
import { RegionLoading } from './RegionLoading';
import { getCachedViewData, setCachedViewData } from '../view-data-cache';
import { KanbanBoard } from '@pactor-pro/blocks';
import {
  CalendarBoard,
  GanttChart,
  ProgressBreakdownCard,
  type CalendarChangeEvent,
  type CalendarEvent,
  type CalendarEventInput,
  type GanttGroup,
  type GanttMilestoneMarker,
  type GanttTask,
  type GanttTasksChangeEvent,
  type KanbanCard,
  type KanbanColumn,
  type KanbanLabel,
  type KanbanPerson,
} from '@pactor-pro/components';
import { DataTable, type DataTableColumn, type DataTableRow, type DataTableTagTone } from '@pactor-pro/components';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';
import { ProOrFallbackView } from './ProOrFallbackView';

const defaultFetcher: FieldsFetcher = (url, init) => fetch(url, init);

export type ProjectViewKey = 'overview' | 'list' | 'swimlane' | 'gantt' | 'calendar';
type ProjectSection = 'views' | 'members' | 'progress' | 'settings';

const VIEW_OPTIONS: Array<{ label: string; value: ProjectViewKey }> = [
  { label: '概览', value: 'overview' },
  { label: '列表', value: 'list' },
  { label: '泳道', value: 'swimlane' },
  { label: '甘特', value: 'gantt' },
  { label: '日历', value: 'calendar' },
];

const STATUS_CATEGORIES = [
  { value: 'todo', label: '待处理' },
  { value: 'active', label: '进行中' },
  { value: 'waiting', label: '待反馈' },
  { value: 'review', label: '待审核' },
  { value: 'blocked', label: '阻塞' },
  { value: 'done', label: '已完成' },
  { value: 'canceled', label: '已取消' },
];

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(STATUS_CATEGORIES.map((s) => [s.value, s.label]));

const STATUS_TONES: Record<string, DataTableTagTone> = {
  待处理: 'gray',
  进行中: 'blue',
  待反馈: 'amber',
  待审核: 'violet',
  阻塞: 'pink',
  已完成: 'green',
  已取消: 'gray',
};

const KANBAN_COLUMNS: KanbanColumn[] = [
  { id: 'todo', name: '待执行' },
  { id: 'active', name: '执行中' },
  { id: 'review', name: '待审核' },
  { id: 'blocked', name: '阻塞' },
  { id: 'done', name: '已完成' },
];

const SWIMLANE_COLUMNS: KanbanColumn[] = KANBAN_COLUMNS.filter((c) => c.id !== 'todo');

const TABLE_COLUMNS: DataTableColumn[] = [
  { key: 'title', label: '任务', type: 'title', width: 260, fixed: 'left' },
  { key: 'project', label: '所属项目', type: 'link', width: 160, editable: false },
  { key: 'assignee', label: '负责人', type: 'text', width: 140 },
  { key: 'status', label: '状态', type: 'tag', width: 130, options: STATUS_CATEGORIES.map((s) => s.label) },
  { key: 'due', label: '截止日期', type: 'text', width: 140 },
];

const ALL_PROJECTS_VALUE = '__all__';
const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, normal: 2, medium: 3, low: 4, none: 5 };
const PRIORITY_LABEL: Record<string, string> = { urgent: '紧急', high: '高', normal: '普通', medium: '中', low: '低', none: '无' };
const SORT_MODES = [
  { key: 'dueDate', label: '排序：截止日期', fieldId: 'dueDate', direction: 'asc' as const },
  { key: 'priority', label: '排序：优先级', fieldId: 'priority', direction: 'asc' as const },
  { key: 'updated', label: '排序：更新时间', fieldId: 'updatedAt', direction: 'desc' as const },
];

const srOnlyStyle: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

interface ProjectItem {
  id: string;
  name: string;
  visibility?: string;
  status?: string;
  version: number;
}

interface MemberItem {
  id: string;
  name: string;
  kind: string;
  role?: string;
}

interface TaskRow {
  id: string;
  title: string;
  projectId: string;
  statusId: string;
  statusCategory: string;
  priority: string;
  assigneeId: string | null;
  ownerId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  updatedAt?: string;
  version: number;
  labelIds?: string[];
}

interface LabelOption {
  id: string;
  name: string;
  colorToken?: string;
  lifecycle?: string;
}

interface MilestoneItem {
  id: string;
  name: string;
  projectId?: string | null;
  dueDate?: string | null;
  targetDate?: string | null;
}


function localDay(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayOf(value?: string | null): string {
  return value ? String(value).slice(0, 10) : '';
}

function statusLabelOf(category: string): string {
  return CATEGORY_LABEL[category] ?? category;
}

function extractTitleText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object' && 'title' in value) return String((value as { title?: unknown }).title ?? '').trim();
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

function extractStatusCategoryFromFilter(filter: unknown): string {
  if (!filter || typeof filter !== 'object') return '';
  const node = filter as { kind?: string; fieldId?: string; value?: unknown; children?: unknown[] };
  if (node.kind === 'cond' && node.fieldId === 'statusCategory') return String(node.value ?? '');
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = extractStatusCategoryFromFilter(child);
      if (found) return found;
    }
  }
  return '';
}

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.reason ?? data.error ?? `HTTP ${res.status}`));
  return data;
}

function readProjectQueryFromUrl(): { projectId: string | null; openDetail: boolean } {
  if (typeof window === 'undefined') return { projectId: null, openDetail: false };
  const params = new URLSearchParams(window.location.search);
  const projectId = params.get('projectId');
  return { projectId: projectId || null, openDetail: params.get('detail') === '1' };
}

export function ProjectWorkbench(props: {
  fetcher?: FieldsFetcher;
  initialProjectId?: string;
  onNavigate?: (to: string) => void;
}) {
  const fetcher = props.fetcher ?? defaultFetcher;
  const cacheEnabled = props.fetcher == null;

  const [projects, setProjects] = useState<ProjectItem[]>(() => (cacheEnabled ? getCachedViewData("pw:projects") ?? [] : []));
  const [members, setMembers] = useState<MemberItem[]>(() => (cacheEnabled ? getCachedViewData("pw:members") ?? [] : []));
  const [tasks, setTasks] = useState<TaskRow[]>(() => (cacheEnabled ? getCachedViewData("pw:tasks") ?? [] : []));
  const [allLabels, setAllLabels] = useState<LabelOption[]>(() => (cacheEnabled ? getCachedViewData("pw:labels") ?? [] : []));
  const [milestones, setMilestones] = useState<MilestoneItem[]>(() => (cacheEnabled ? getCachedViewData("pw:milestones") ?? [] : []));
  const [savedQueries, setSavedQueries] = useState<Array<{ id: string; name: string }>>([]);
  const tasksRef = useRef<TaskRow[]>(tasks);
  const versionsRef = useRef<Map<string, number>>(new Map(tasks.map((t) => [t.id, t.version])));

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => props.initialProjectId ?? readProjectQueryFromUrl().projectId,
  );
  const [detailProjectId, setDetailProjectId] = useState<string | null>(() => {
    const q = readProjectQueryFromUrl();
    return q.openDetail ? (props.initialProjectId ?? q.projectId) : null;
  });
  const [section, setSection] = useState<ProjectSection>('views');
  const [view, setView] = useState<ProjectViewKey>('swimlane');
  const [aiOpen, setAiOpen] = useChatOpenFlag('project:aiOpen', false);
  const projectAiAnchorRef = useRef<HTMLDivElement>(null);
  const projectLeftRef = useRef<HTMLDivElement>(null);
  const [aiFixedBox, setAiFixedBox] = useState<{ left: number; width: number } | null>(null);
  const [leftFixedBox, setLeftFixedBox] = useState<{ left: number; width: number } | null>(null);
  const [compact, setCompact] = useState(false);

  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterCategory, setFilterCategory] = useState('');
  const [boardGroupBy, setBoardGroupBy] = useState<'status' | 'assignee'>('status');
  const [sortIndex, setSortIndex] = useState(0);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState('');

  const [projectNameDraft, setProjectNameDraft] = useState('');
  const [projectVisibilityDraft, setProjectVisibilityDraft] = useState('private');


  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [initialLoading, setInitialLoading] = useState(() => (cacheEnabled ? !getCachedViewData("pw:loaded") : true));
  const tableSyncingRef = useRef(false);

  const showError = useCallback((message: string | null) => {
    setError(message);
    if (message) setNotice(null);
  }, []);

  useEffect(() => {
    if (!cacheEnabled) return;
    setCachedViewData("pw:tasks", tasks);
    tasksRef.current = tasks;
  }, [cacheEnabled, tasks]);
  useEffect(() => {
    if (!cacheEnabled) return;
    setCachedViewData("pw:projects", projects);
    setCachedViewData("pw:members", members);
    setCachedViewData("pw:labels", allLabels);
    setCachedViewData("pw:milestones", milestones);
  }, [cacheEnabled, projects, members, allLabels, milestones]);

  const applyLoadedTasks = useCallback((rows: TaskRow[]) => {
    tasksRef.current = rows;
    versionsRef.current = new Map(rows.map((t) => [t.id, t.version]));
    setTasks(rows);
  }, []);

  const loadTasks = useCallback(async () => {
    const res = await fetcher('/api/v1/tasks?limit=500');
    const body = await parseJson(res);
    applyLoadedTasks(Array.isArray(body.rows) ? (body.rows as TaskRow[]) : []);
  }, [applyLoadedTasks, fetcher]);

  const loadProjects = useCallback(async () => {
    const res = await fetcher('/api/v1/projects');
    const body = await parseJson(res);
    const list = Array.isArray(body.projects) ? (body.projects as ProjectItem[]) : [];
    setProjects(list);
    return list;
  }, [fetcher]);

  const loadSavedQueries = useCallback(async () => {
    const res = await fetcher('/api/v1/saved-queries').catch(() => null);
    if (!res || !res.ok) return;
    const body = (await res.json().catch(() => ({}))) as { savedQueries?: Array<{ id: string; name: string }> };
    setSavedQueries(Array.isArray(body.savedQueries) ? body.savedQueries.map((s) => ({ id: s.id, name: s.name })) : []);
  }, [fetcher]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadProjects().catch((e) => { if (!cancelled) showError(e instanceof Error ? e.message : String(e)); return []; }),
      fetcher('/api/v1/members').then(parseJson).catch(() => ({ members: [] })),
      fetcher('/api/v1/tasks?limit=500').then(parseJson).catch(() => ({ rows: [] })),
      fetcher('/api/v1/milestones').then(parseJson).catch(() => ({ milestones: [] })),
      fetcher('/api/v1/labels').then(parseJson).catch(() => ({ labels: [] })),
    ]).then(([projectList, mBody, tBody, msBody, lBody]) => {
      if (cancelled) return;
      setSelectedProjectId((prev) => (prev && projectList.some((p) => p.id === prev) ? prev : (projectList[0]?.id ?? null)));
      setMembers(Array.isArray(mBody.members) ? (mBody.members as MemberItem[]) : []);
      applyLoadedTasks(Array.isArray(tBody.rows) ? (tBody.rows as TaskRow[]) : []);
      setMilestones(Array.isArray(msBody.milestones) ? (msBody.milestones as MilestoneItem[]) : []);
      setAllLabels(Array.isArray(lBody.labels) ? (lBody.labels as LabelOption[]) : []);
    }).catch(() => undefined).finally(() => {
      if (!cancelled) { setInitialLoading(false); if (cacheEnabled) setCachedViewData("pw:loaded", true); }
    });
    void loadSavedQueries();
    return () => {
      cancelled = true;
    };
  }, [applyLoadedTasks, fetcher, loadProjects, loadSavedQueries, showError, cacheEnabled]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );
  const defaultProject = projects[0] ?? null;
  const targetProjectId = selectedProject?.id ?? defaultProject?.id ?? 'proj-default';
  const targetProjectName = selectedProject?.name ?? defaultProject?.name ?? '默认项目';

  useEffect(() => {
    if (selectedProject) {
      setProjectNameDraft(selectedProject.name);
      setProjectVisibilityDraft(selectedProject.visibility ?? 'private');
    }
  }, [selectedProject?.id, selectedProject?.name, selectedProject?.visibility]);


  const navigate = useCallback(
    (to: string) => {
      if (props.onNavigate) props.onNavigate(to);
      else window.location.assign(to);
    },
    [props],
  );

  const memberMap = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const ownerLabel = useCallback(
    (assigneeId: string | null | undefined): string => {
      if (!assigneeId) return '未分配';
      return memberMap.get(assigneeId)?.name ?? assigneeId;
    },
    [memberMap],
  );
  const scopedRows = useMemo(
    () => (selectedProjectId ? tasks.filter((t) => t.projectId === selectedProjectId) : tasks),
    [selectedProjectId, tasks],
  );

  const visibleRows = useMemo(() => {
    let list = scopedRows.filter((t) => t.statusCategory !== 'canceled');
    if (filterCategory) list = list.filter((t) => t.statusCategory === filterCategory);
    const mode = SORT_MODES[sortIndex % SORT_MODES.length]!.key;
    return [...list].sort((a, b) => {
      if (mode === 'priority') return (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9);
      if (mode === 'dueDate') return String(a.dueDate ?? '9999').localeCompare(String(b.dueDate ?? '9999'));
      return String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''));
    });
  }, [filterCategory, scopedRows, sortIndex]);

  const scopedMilestones = useMemo(
    () => milestones.filter((m) => !m.projectId || !selectedProjectId || m.projectId === selectedProjectId),
    [milestones, selectedProjectId],
  );

  const stats = useMemo(() => {
    const today = localDay();
    const total = scopedRows.filter((t) => t.statusCategory !== 'canceled').length;
    const done = scopedRows.filter((t) => t.statusCategory === 'done').length;
    const review = scopedRows.filter((t) => t.statusCategory === 'review').length;
    const blocked = scopedRows.filter((t) => t.statusCategory === 'blocked').length;
    const overdue = scopedRows.filter((t) => {
      const d = dayOf(t.dueDate);
      return Boolean(d) && d < today && !['done', 'canceled'].includes(t.statusCategory);
    }).length;
    return { total, done, review, blocked, overdue, rate: total > 0 ? done / total : 0 };
  }, [scopedRows]);

  const openCreateDialog = () => {
    setQuickTitle('');
    showError(null);
    setQuickOpen(true);
  };

  const quickCreate = async () => {
    const title = quickTitle.trim();
    if (!title) {
      showError('请输入任务标题');
      return;
    }
    setBusy(true);
    showError(null);
    try {
      await parseJson(await fetcher('/api/v1/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, projectId: targetProjectId, typeId: 'Task' }),
      }));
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

  const onKanbanItemChange = useMemo(() => {
    const base = createKanbanOnItemChange({
      endpoint: '/api/tasks/commands',
      fetchImpl: fetcher as unknown as typeof fetch,
      getExpectedVersion: (itemId) => versionsRef.current.get(itemId) ?? 1,
    });
    return async (event: Parameters<typeof base>[0]) => {
      try {
        const prevTask = tasksRef.current.find((t) => t.id === event.itemId);
        const nextAssignee = event.rowGroupKey ?? null;
        const assigneeChanged = boardGroupBy === 'assignee' && (prevTask?.assigneeId ?? null) !== nextAssignee;
        const statusChanged = event.columnKey !== event.previousColumnKey;

        if (assigneeChanged) {
          const expectedVersion = versionsRef.current.get(event.itemId) ?? prevTask?.version ?? 1;
          const body = await parseJson(await fetcher(`/api/v1/tasks/${encodeURIComponent(event.itemId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ assigneeId: nextAssignee, expectedVersion }),
          }));
          const nextVersion = (body.task as TaskRow | undefined)?.version ?? expectedVersion + 1;
          versionsRef.current.set(event.itemId, nextVersion);
        }

        if (event.kind !== 'move' || statusChanged) {
          await base(event);
        }
        await loadTasks();
      } catch (err) {
        showError(`状态命令被拒绝，已回滚卡片`);
        throw err;
      }
    };
  }, [boardGroupBy, fetcher, loadTasks, showError]);

  const resolveAssigneeId = (text: string): string | null => {
    const t = text.trim();
    if (!t || t === '未分配') return null;
    const matched = members.find((m) => m.name === t || m.id === t);
    if (matched) return matched.id;
    if (tasksRef.current.some((x) => x.assigneeId === t)) return t;
    throw new Error(`未找到负责人「${t}」，请填写成员姓名或「未分配」`);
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
        const assigneeId = resolveAssigneeId(String(nr.assignee ?? ''));
        const statusLabel = extractFirstTagLabel(nr.status);
        const statusCategory =
          STATUS_CATEGORIES.find((s) => s.label === statusLabel)?.value ??
          (STATUS_CATEGORIES.some((s) => s.value === statusLabel) ? statusLabel : undefined);
        if (!statusCategory) throw new Error(`无效的任务状态「${statusLabel}」`);

        const dueRaw = String(nr.due ?? '').trim();
        const dueDate = dueRaw || null;
        if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
          throw new Error(`截止日期格式应为 YYYY-MM-DD（收到「${dueDate}」）`);
        }

        const patchBody: Record<string, unknown> = { expectedVersion: prev.version };
        let needPatch = false;
        if (nextTitle !== prev.title) { patchBody.title = nextTitle; needPatch = true; }
        if (assigneeId !== (prev.assigneeId ?? null)) { patchBody.assigneeId = assigneeId; needPatch = true; }
        if ((dueDate ?? '') !== (prev.dueDate ?? '')) { patchBody.dueDate = dueDate; needPatch = true; }

        let version = prev.version;
        if (needPatch) {
          const body = await parseJson(await fetcher(`/api/v1/tasks/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchBody),
          }));
          version = (body.task as TaskRow | undefined)?.version ?? version + 1;
          changedCount += 1;
        }
        if (statusCategory !== prev.statusCategory) {
          await parseJson(await fetcher('/api/tasks/commands', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'task.move', itemId: id, targetColumnKey: statusCategory, expectedVersion: version }),
          }));
          changedCount += 1;
        }
      }

      for (const ar of added) {
        const title = extractTitleText(ar.title);
        if (!title) continue;
        await parseJson(await fetcher('/api/v1/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, projectId: targetProjectId, typeId: 'Task' }),
        }));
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

  const handleDeleteRow = async (id: string) => {
    const row = tasksRef.current.find((t) => t.id === id);
    if (!row) return;
    setError(null);
    try {
      await parseJson(await fetcher(`/api/v1/tasks/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: row.version }),
      }));
      await loadTasks();
      setNotice(`已删除「${row.title}」`);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      await loadTasks().catch(() => undefined);
    }
  };

  const updateDatesAndReload = async (id: string, startDate: string, dueDate: string) => {
    const current = tasksRef.current.find((t) => t.id === id);
    if (!current) return;
    if (dayOf(current.startDate) === startDate && dayOf(current.dueDate) === dueDate) return;
    try {
      await parseJson(await fetcher(`/api/v1/tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: current.version, startDate, dueDate }),
      }));
      await loadTasks();
      setNotice('已更新任务起止日期');
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      await loadTasks().catch(() => undefined);
      throw err;
    }
  };

  const handleGanttChange = async (ev: GanttTasksChangeEvent) => {
    if (ev.change.kind !== 'move' && ev.change.kind !== 'resize') return;
    try {
      await updateDatesAndReload(ev.change.id, ev.change.start, ev.change.end);
    } catch {
      // updateDatesAndReload 已提示并回滚
    }
  };

  const handleCalendarChange = (ev: CalendarChangeEvent) => {
    if (ev.kind !== 'move' && ev.kind !== 'resize' || !ev.event) return;
    const start = ev.event.start instanceof Date ? localDay(ev.event.start) : localDay(new Date(String(ev.event.start)));
    const end = ev.event.end instanceof Date ? localDay(ev.event.end) : localDay(new Date(String(ev.event.end)));
    void updateDatesAndReload(ev.event.id, start, end).catch(() => undefined);
  };

  const saveCurrentView = async () => {
    if (!saveName.trim()) {
      showError('请输入视图名称');
      return;
    }
    setBusy(true);
    showError(null);
    try {
      const sortSpec = [{ fieldId: SORT_MODES[sortIndex % 3]!.fieldId, direction: SORT_MODES[sortIndex % 3]!.direction }];
      await parseJson(await fetcher('/api/v1/saved-queries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: saveName.trim(),
          share: 'personal',
          ...(filterCategory ? { filter: { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: filterCategory } } : {}),
          sort: sortSpec,
        }),
      }));
      setSaveName('');
      await loadSavedQueries();
      setNotice('视图已保存');
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const applySavedView = async (item: { id: string; name: string }) => {
    try {
      const body = await parseJson(await fetcher(`/api/v1/saved-queries/${encodeURIComponent(item.id)}`));
      const sq = body.savedQuery as { filter?: unknown; sort?: Array<{ fieldId?: string }> } | undefined;
      setFilterCategory(extractStatusCategoryFromFilter(sq?.filter));
      const sortField = sq?.sort?.[0]?.fieldId;
      const idx = SORT_MODES.findIndex((s) => s.fieldId === sortField);
      if (idx >= 0) setSortIndex(idx);
      setSection('views');
      setNotice(`已应用视图：${item.name}`);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveProjectSettings = async () => {
    if (!selectedProject) return;
    if (!projectNameDraft.trim()) {
      showError('项目名称不能为空');
      return;
    }
    setBusy(true);
    showError(null);
    try {
      await parseJson(await fetcher(`/api/v1/projects/${encodeURIComponent(selectedProject.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: projectNameDraft.trim(), visibility: projectVisibilityDraft, expectedVersion: selectedProject.version }),
      }));
      await loadProjects();
      setNotice('项目信息已保存');
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const chatContextSources = useMemo(
    () => buildPlanContextSources({ projects, tasks, projectId: selectedProjectId }),
    [projects, tasks, selectedProjectId],
  );

  useEffect(() => {
    if (!aiOpen) {
      setAiFixedBox(null);
      setLeftFixedBox(null);
      return;
    }
    const update = () => {
      if (window.innerWidth <= 1080) {
        setAiFixedBox(null);
        setLeftFixedBox(null);
        return;
      }
      const leftPanel = projectLeftRef.current;
      const grid = leftPanel?.parentElement;
      if (!grid) return;
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').map((v) => parseFloat(v)).filter((n) => !Number.isNaN(n));
      if (tracks.length >= 2) {
        const gridRect = grid.getBoundingClientRect();
        const cs = getComputedStyle(grid);
        const padLeft = parseFloat(cs.paddingLeft || '0') || 0;
        const padRight = parseFloat(cs.paddingRight || '0') || 0;
        const firstW = tracks[0]!;
        const lastW = tracks[tracks.length - 1]!;
        setLeftFixedBox({ left: Math.round((gridRect.left + padLeft) * 10) / 10, width: Math.round(firstW * 10) / 10 });
        setAiFixedBox({ left: Math.round((gridRect.right - padRight - lastW) * 10) / 10, width: Math.round(lastW * 10) / 10 });
      }
    };
    update();
    const raf = requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
    };
  }, [aiOpen]);

  const resolvePlanMeta = useCallback((data: PlanChatResultData) => {
    const scope = data.scope;
    const planProjectId = typeof scope?.projectId === 'string' && scope.projectId ? scope.projectId : (selectedProjectId ?? targetProjectId);
    const planProjectName =
      projects.find((p) => p.id === planProjectId)?.name ||
      (typeof scope?.projectName === 'string' && scope.projectId ? scope.projectName : '') ||
      (selectedProjectId ? (projects.find((p) => p.id === selectedProjectId)?.name ?? targetProjectName) : targetProjectName);
    return { projectId: planProjectId, projectName: planProjectName };
  }, [projects, selectedProjectId, targetProjectId, targetProjectName]);

  const handleConfirmInlinePlan = useCallback(async (payload: PlanConfirmInput): Promise<boolean> => {
    setBusy(true);
    showError(null);
    try {
      for (const it of payload.items.filter((x) => x.title.trim())) {
        await parseJson(await fetcher('/api/v1/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: it.title.trim(), projectId: payload.projectId, typeId: 'Task', estimate: it.estimateDays }),
        }));
      }
      await loadTasks();
      setNotice('计划已确认并创建任务');
      return true;
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, [fetcher, loadTasks, showError]);

  const kanbanPeople: KanbanPerson[] = useMemo(() => members.map((m) => ({ id: m.id, name: m.name })), [members]);
  const kanbanCards = useMemo<KanbanCard[]>(
    () =>
      visibleRows
        .filter((t) => t.statusCategory !== 'canceled' && t.statusCategory !== 'todo')
        .map((t) => ({ ...taskToKanbanCard(rowToTaskViewModel(t as unknown as Record<string, unknown>)) })),
    [visibleRows],
  );
  const kanbanLabelDefs = useMemo<KanbanLabel[]>(
    () =>
      allLabels
        .filter((l) => l.lifecycle !== 'archived')
        .map((l) => ({
          id: l.id,
          name: l.name,
          tone: labelColorTokenToKanbanTone(l.colorToken),
        })),
    [allLabels],
  );

  const projectNameOf = useCallback(
    (projectId: string | null | undefined) => {
      if (!projectId) return '未归属项目';
      return projects.find((p) => p.id === projectId)?.name ?? projectId;
    },
    [projects],
  );

  const scopeProjects = useMemo(
    () => (selectedProjectId ? projects.filter((p) => p.id === selectedProjectId) : projects),
    [projects, selectedProjectId],
  );

  const tableRows = useMemo<DataTableRow[]>(
    () =>
      visibleRows.map((r) => ({
        id: r.id,
        title: r.title,
        project: {
          href: `/projects?projectId=${encodeURIComponent(r.projectId)}&detail=1`,
          label: projectNameOf(r.projectId),
        },
        assignee: ownerLabel(r.assigneeId),
        status: statusLabelOf(r.statusCategory),
        due: dayOf(r.dueDate),
      })),
    [ownerLabel, projectNameOf, visibleRows],
  );

  const renderProjectLinks = (testId: string) => (
    <div data-testid={testId} className="ledger-project-strip">
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 4 }}>
        <Icon name="folder" size={12} />
        <Text size="small" type="secondary">所属项目</Text>
      </span>
      {scopeProjects.map((p) => (
        <Button
          key={p.id}
          className="ledger-link-btn"
          text={p.name}
          variant="link"
          size="small"
          onClick={() => setDetailProjectId(p.id)}
        />
      ))}
    </div>
  );

  const openTaskDetail = useCallback(
    (taskId: string) => navigate(`/tasks/detail?taskId=${encodeURIComponent(taskId)}`),
    [navigate],
  );

  const handleListClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const anchor = target.closest('a');
    if (anchor) {
      const href = anchor.getAttribute('href') ?? '';
      if (href.includes('projectId=')) {
        const projectId = new URL(href, window.location.origin).searchParams.get('projectId');
        if (projectId) {
          e.preventDefault();
          setDetailProjectId(projectId);
        }
      }
      return;
    }
    const titleCell = target.closest('.pactor-agent-table__title');
    if (titleCell) {
      const rowId = titleCell.closest('tr[data-row]')?.getAttribute('data-row');
      if (rowId) openTaskDetail(rowId);
    }
  };

  const ganttData = useMemo(() => {
    const groupIds: Array<{ id: string; name: string }> = [];
    const tasksList: GanttTask[] = [];
    for (const r of visibleRows) {
      const groupId = r.assigneeId ?? '__unassigned__';
      if (!groupIds.some((g) => g.id === groupId)) groupIds.push({ id: groupId, name: ownerLabel(r.assigneeId) });
      const start = dayOf(r.startDate) || dayOf(r.dueDate) || localDay();
      const rawEnd = dayOf(r.dueDate) || start;
      const end = rawEnd < start ? start : rawEnd;
      const progress = r.statusCategory === 'done' ? 1 : r.statusCategory === 'review' ? 0.8 : r.statusCategory === 'active' ? 0.5 : 0;
      tasksList.push({ id: r.id, name: r.title, group: groupId, start, end, progress });
    }
    const markers: GanttMilestoneMarker[] = scopedMilestones
      .map((m) => ({ id: m.id, name: m.name, targetDate: dayOf(m.dueDate ?? m.targetDate) }))
      .filter((m) => Boolean(m.targetDate));
    return { groups: groupIds as GanttGroup[], tasksList, markers };
  }, [ownerLabel, scopedMilestones, visibleRows]);

  const calendarEvents = useMemo<CalendarEventInput[]>(
    () =>
      visibleRows
        .filter((r) => Boolean(dayOf(r.dueDate)))
        .map((r) => ({ id: r.id, title: r.title, start: dayOf(r.dueDate), end: dayOf(r.dueDate), allDay: true, calendarId: 'tasks' })),
    [visibleRows],
  );

  const calendarSources = useMemo(() => [{ id: 'tasks', name: '任务截止日期', color: '#2b7fff' }], []);


  const progressSegments = useMemo(
    () => [
      { key: 'done', label: '已完成', count: stats.done, colorToken: 'green' },
      { key: 'active', label: '进行中', count: scopedRows.filter((t) => t.statusCategory === 'active').length, colorToken: 'blue' },
      { key: 'review', label: '待审核', count: stats.review, colorToken: 'amber' },
      { key: 'todo', label: '其他', count: Math.max(0, stats.total - stats.done - stats.review - scopedRows.filter((t) => t.statusCategory === 'active').length), colorToken: 'gray' },
    ],
    [scopedRows, stats.done, stats.review, stats.total],
  );

  const renderMilestoneList = () => (
    <Flex direction="vertical" gap={6} align="start">
      {scopedMilestones.length === 0 ? (
        <Text size="small" type="secondary">当前项目暂无里程碑</Text>
      ) : (
        scopedMilestones.map((m) => (
          <Flex key={m.id} gap={10} align="center" wrap>
            <Badge text="里程碑" tone="info"  />
            <Text strong size="small">{m.name}</Text>
            <Text size="small" type="secondary">{`目标日期：${dayOf(m.dueDate ?? m.targetDate) || '未设置'}`}</Text>
          </Flex>
        ))
      )}
    </Flex>
  );

  const renderView = () => {
    switch (view) {
      case 'overview':
        return (
          <div data-testid="pv-overview" style={{ display: 'grid', gap: 14 }}>
            {projects.length > 0 && (
              <div data-testid="project-overview-projects" style={{ display: 'grid', gap: 6 }}>
                <Text strong size="small">全部项目（点击项目名查看详情）</Text>
                <Flex direction="vertical" gap={4} align="start">
                  {projects.map((p) => {
                    const pTasks = tasks.filter((t) => t.projectId === p.id && t.statusCategory !== 'canceled');
                    return (
                      <Flex key={p.id} gap={10} align="center" wrap>
                        <Button className="ledger-link-btn" text={p.name} variant="link" size="small" onClick={() => setDetailProjectId(p.id)} />
                        <Text size="small" type="secondary">
                          {`任务 ${pTasks.length} 项${p.id === selectedProjectId ? ' · 当前选中' : ''}`}
                        </Text>
                      </Flex>
                    );
                  })}
                </Flex>
              </div>
            )}
            <ProgressBreakdownCard
              title={`项目进度 · ${targetProjectName}`}
              completionRate={stats.rate}
              segments={progressSegments}
              totalLabel="任务总数"
              metrics={[
                { key: 'review', label: '待审核', value: stats.review },
                { key: 'blocked', label: '阻塞', value: stats.blocked },
                { key: 'overdue', label: '逾期', value: stats.overdue },
              ]}
            />
            <Separator style={{ margin: '4px 0' }} />
            {renderMilestoneList()}
            <Separator style={{ margin: '4px 0' }} />
            <Text strong size="small">重点任务</Text>
            <Flex direction="vertical" gap={6} align="start">
              {visibleRows.slice(0, 6).map((r) => (
                <Flex key={r.id} gap={10} align="center" wrap>
                  <Button text={r.title} variant="link" size="small" onClick={() => openTaskDetail(r.id)} />
                  <Badge text={statusLabelOf(r.statusCategory)} tone={r.statusCategory === 'blocked' ? 'danger' : r.statusCategory === 'review' ? 'warning' : 'neutral'}  />
                  <Text size="small" type="secondary">{`${ownerLabel(r.assigneeId)} · 截止 ${dayOf(r.dueDate) || '—'}`}</Text>
                </Flex>
              ))}
            </Flex>
          </div>
        );

      case 'list':
        return (
          <div data-testid="pv-list" style={{ minWidth: 0, display: 'grid', gap: 8 }} onClick={handleListClick}>
            {renderProjectLinks('list-project-links')}
            <DataTableDeleteGuard
              onDelete={handleDeleteRow}
              resolveTitle={(id) => tasksRef.current.find((t) => t.id === id)?.title ?? id}
              description="删除后将从任务列表中移除且不可撤销。"
            >
              <DataTable
                title={selectedProject ? `${selectedProject.name} · 任务列表` : '全部项目任务列表'}
                columns={TABLE_COLUMNS}
                rows={tableRows}
                tagTones={STATUS_TONES}
                editable
                paginate={false}
                onRowOpen={(row) => openTaskDetail(String(row.id))}
                onRowsChange={(next) => void handleTableRowsChange(next)}
              />
            </DataTableDeleteGuard>
          </div>
        );

      case 'swimlane':
        return (
          <div data-testid="pv-swimlane" className="ledger-swimlane ledger-pipeline" style={{ minWidth: 0, display: 'grid', gap: 8 }}>
            {renderProjectLinks('swimlane-project-links')}
            <ProOrFallbackView resetKey={`swimlane-${view}`} fallbackRows={visibleRows.map((r) => ({ id: r.id, title: r.title }))}>
              <KanbanBoard
                columns={SWIMLANE_COLUMNS}
                cards={kanbanCards}
                people={kanbanPeople}
                labels={kanbanLabelDefs}
                groupBy={boardGroupBy}
                onGroupByChange={(next) => {
                  if (next === 'status' || next === 'assignee') setBoardGroupBy(next);
                }}
                height={compact ? 440 : 540}
                onItemChange={onKanbanItemChange}
                onItemChangeError={(e) => showError(e instanceof Error ? e.message : String(e))}
                editorMode="external"
                onSelectedCardChange={(card) => { if (card) openTaskDetail(card.id); }}
                onCreateRequest={() => openCreateDialog()}
                cardFieldsRender={({ item }) => {
                  const cardProjectId =
                    item.projectId ?? visibleRows.find((t) => t.id === item.id)?.projectId ?? targetProjectId;
                  return (
                    <span data-testid={`swimlane-project-link-${item.id}`}>
                      <span
                        role="button"
                        tabIndex={0}
                        className="swimlane-project-entry"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailProjectId(cardProjectId);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            setDetailProjectId(cardProjectId);
                          }
                        }}
                      >
                        <Icon name="folder" size={12} />
                        <span>{projectNameOf(cardProjectId)}</span>
                      </span>
                    </span>
                  );
                }}
                layout={{
                  header: false,
                  groupToggle: true,
                  priorityFilter: true,
                  labelFilter: true,
                  assigneeFilter: true,
                  search: true,
                  scrollControls: true,
                  columnNewButton: false,
                  columnHeaderAdd: false,
                  panel: 'overlay',
                }}
              />
            </ProOrFallbackView>
          </div>
        );

      case 'gantt':
        return (
          <div data-testid="pv-gantt" style={{ minWidth: 0, display: 'grid', gap: 8 }}>
            {renderProjectLinks('gantt-project-links')}
            <ProOrFallbackView resetKey={`gantt-${view}`} fallbackRows={visibleRows.map((r) => ({ id: r.id, title: r.title }))}>
              <GanttChart
                title="项目甘特图"
                groups={ganttData.groups}
                tasks={ganttData.tasksList}
                milestones={ganttData.markers}
                height={compact ? 420 : 520}
                onChange={(ev) => void handleGanttChange(ev)}
                onTaskSelect={({ task }) => { if (task) openTaskDetail(task.id); }}
              />
            </ProOrFallbackView>
          </div>
        );

      case 'calendar':
        return (
          <div data-testid="pv-calendar" style={{ minWidth: 0, display: 'grid', gap: 8 }}>
            {renderProjectLinks('calendar-project-links')}
            <div style={{ height: 560, minWidth: 0 }}>
              <ProOrFallbackView resetKey={`calendar-${view}`} fallbackRows={visibleRows.map((r) => ({ id: r.id, title: r.title }))}>
                <CalendarBoard
                  events={calendarEvents}
                  calendars={calendarSources}
                  defaultView="month"
                  views={['month', 'week', 'agenda']}
                  showSidebar={false}
                  chrome="standalone"
                  editorMode="external"
                  onChange={handleCalendarChange}
                  onEventSelect={(ev: CalendarEvent) => openTaskDetail(ev.id)}
                />
              </ProOrFallbackView>
            </div>
          </div>
        );
    }
  };

  const projectSelectOptions = [
    { label: '全部项目', value: ALL_PROJECTS_VALUE },
    ...projects.map((p) => ({ label: p.name, value: p.id })),
  ];

  return (
    <div data-testid="project-workbench" style={{ display: 'grid', gap: 12, width: '100%', minWidth: 0 }}>
      {error ? <Message content={error} variant="error" /> : null}
      {notice ? <Message content={notice} variant="success" /> : null}

      <div data-testid="project-topbar" className="ledger-page-head app-sticky-head">
        <Flex justify="space-between" align="center" wrap gap={12} style={{ width: '100%' }}>
          <Flex align="center" gap={10} wrap>
            <h1 style={{ margin: 0, fontSize: 28, lineHeight: 1.15, fontWeight: 500, letterSpacing: '-0.02em' }}>项目</h1>
            <Text type="secondary">/</Text>
            <label htmlFor="project-wb-select" style={srOnlyStyle}>项目选择</label>
            <Select
              id="project-wb-select"
              size="small"
              options={projectSelectOptions}
              value={selectedProjectId ?? ALL_PROJECTS_VALUE}
              onChange={(v) => {
                const next = String(v);
                setSelectedProjectId(next === ALL_PROJECTS_VALUE ? null : next);
              }}
              allowClear={false}
              style={{ width: 210 }}
            />
          </Flex>
          <Flex align="center" gap={6} wrap className="project-header-actions">
            <Button text="项目详情" icon="eye" size="small" variant="text" className="btn-quiet" onClick={() => selectedProject && setDetailProjectId(selectedProject.id)} disabled={!selectedProject} />
            <Button text="成员" icon="users" size="small" variant="text" className={section === 'members' ? 'btn-quiet btn-quiet-active' : 'btn-quiet'} onClick={() => setSection('members')} />
            <Button text="进度" icon="chart-column" size="small" variant="text" className={section === 'progress' ? 'btn-quiet btn-quiet-active' : 'btn-quiet'} onClick={() => setSection('progress')} />
            <Button text="设置" icon="settings" size="small" variant="text" className={section === 'settings' ? 'btn-quiet btn-quiet-active' : 'btn-quiet'} onClick={() => setSection('settings')} />
            <Button text="AI 对话" icon="sparkles" size="small" variant="text" className={aiOpen ? 'btn-quiet btn-quiet-active' : 'btn-quiet'} onClick={() => setAiOpen((v) => !v)} />
          </Flex>
        </Flex>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: aiOpen ? 'minmax(0, 1fr) 340px' : 'minmax(0, 1fr)', gap: 12, alignItems: 'start' }} className="project-wb-body">
        <div
          ref={projectLeftRef}
          className="ledger-panel ledger-soft-panel project-left-card"
          style={
            aiOpen
              ? {
                  gridColumn: 1,
                  padding: '14px 16px',
                  height: 'calc(100dvh - 92px)',
                  minHeight: 480,
                  display: 'flex',
                  flexDirection: 'column' as const,
                  ...(leftFixedBox ? { position: 'fixed' as const, top: 74, left: leftFixedBox.left, width: leftFixedBox.width } : {}),
                }
              : { padding: '14px 16px' }
          }
        >
          <Flex direction="vertical" gap={12} align="start" style={aiOpen ? { width: '100%', flex: 1, minHeight: 0 } : { width: '100%' }}>
            <div style={{ width: '100%', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div data-testid="project-view-switcher" style={{ overflowX: 'auto', maxWidth: '100%' }}>
                <Segmented
                  options={VIEW_OPTIONS}
                  value={section === 'views' ? view : ''}
                  onChange={(v) => {
                    setView(String(v) as ProjectViewKey);
                    setSection('views');
                  }}
                />
              </div>

              <div data-testid="project-toolbar">
                <Flex gap={6} align="center" wrap>
                  <Button text="新建" icon="plus" size="small" variant="primary" onClick={openCreateDialog} />
                  <Button text="筛选" icon="list-filter" size="small" variant={filterOpen ? 'default' : 'text'} className={filterOpen ? undefined : 'btn-quiet'} onClick={() => setFilterOpen((v) => !v)} />
                  <Button text={SORT_MODES[sortIndex % 3]!.label} icon="chevrons-up-down" size="small" variant="text" className="btn-quiet" onClick={() => setSortIndex((n) => (n + 1) % SORT_MODES.length)} />
                  <Button text="布局" icon="layout-grid" size="small" variant={compact ? 'default' : 'text'} className={compact ? undefined : 'btn-quiet'} onClick={() => setCompact((v) => !v)} />
                  <Button text="保存视图" icon="bookmark" size="small" variant={saveOpen ? 'default' : 'text'} className={saveOpen ? undefined : 'btn-quiet'} onClick={() => setSaveOpen((v) => !v)} />
                </Flex>
              </div>
            </div>

            {filterOpen && (
              <div data-testid="project-filter-bar" style={{ width: '100%' }}>
                <Segmented
                  options={[{ label: '全部', value: '' }, ...STATUS_CATEGORIES.map((s) => ({ label: s.label, value: s.value }))]}
                  value={filterCategory}
                  onChange={(v) => setFilterCategory(String(v))}
                />
              </div>
            )}

            {saveOpen && (
              <div style={{ width: '100%', display: 'grid', gap: 8 }}>
                <Flex gap={8} align="center" wrap>
                  <div style={{ flex: '1 1 200px', maxWidth: 320 }}>
                    <Input ariaLabel="视图名称" placeholder="输入视图名称" value={saveName} onChange={setSaveName} size="small" />
                  </div>
                  <Button text="确认保存视图" size="small" variant="primary" onClick={() => void saveCurrentView()} disabled={busy} />
                </Flex>
                {savedQueries.length > 0 && (
                  <Flex gap={6} wrap align="center">
                    <Text size="small" type="secondary">已保存视图：</Text>
                    {savedQueries.map((sq) => (
                      <Button key={sq.id} text={sq.name} size="small" variant="dashed" onClick={() => void applySavedView(sq)} />
                    ))}
                  </Flex>
                )}
              </div>
            )}

            {filterCategory && <Badge text={`筛选：${statusLabelOf(filterCategory)}`} tone="info"  />}

            <Separator style={{ margin: 0 }} />

            <div className="project-sections-body" style={aiOpen ? { width: '100%', minWidth: 0, flex: 1, minHeight: 0, overflowY: 'auto' } : { width: '100%', minWidth: 0 }}>
              {section === 'views' && (
                <RegionLoading loading={initialLoading} hasData={view === 'overview' ? projects.length > 0 || tasks.length > 0 : visibleRows.length > 0} text="正在加载项目数据…" minHeight={360}>
                  {renderView()}
                </RegionLoading>
              )}

              {section === 'members' && (
                <div data-testid="pv-members" style={{ display: 'grid', gap: 10 }}>
                  <Flex justify="space-between" align="center" wrap>
                    <Text strong>成员与分工</Text>
                    <Button text="管理成员" size="small" variant="text" className="btn-quiet" icon="users" onClick={() => navigate('/members')} />
                  </Flex>
                  <Flex direction="vertical" gap={8} align="start">
                    {members.map((m) => {
                      const count = scopedRows.filter((t) => t.assigneeId === m.id && t.statusCategory !== 'canceled').length;
                      return (
                        <Flex key={m.id} gap={10} align="center" wrap style={{ width: '100%', padding: '8px 10px', border: '1px solid var(--border, #e5e5e5)', borderRadius: 8 }}>
                          <Text strong size="small">{m.name}</Text>
                          <Badge text={m.kind === 'user' ? '人员' : 'Bot'} tone={m.kind === 'user' ? 'info' : 'neutral'}  />
                          <Text size="small" type="secondary">{`角色：${m.role ?? 'member'} · 当前项目任务 ${count} 项`}</Text>
                        </Flex>
                      );
                    })}
                  </Flex>
                </div>
              )}

              {section === 'progress' && (
                <div data-testid="pv-progress" style={{ display: 'grid', gap: 14 }}>
                  <ProgressBreakdownCard title="项目整体进度" completionRate={stats.rate} segments={progressSegments} />
                  <Flex gap={20} wrap>
                    <Statistic title="任务总数" value={stats.total} />
                    <Statistic title="已完成" value={stats.done} />
                    <Statistic title="待审核" value={stats.review} />
                    <Statistic title="逾期" value={stats.overdue} />
                  </Flex>
                  {renderMilestoneList()}
                </div>
              )}

              {section === 'settings' && (
                <div data-testid="pv-settings" style={{ display: 'grid', gap: 12, maxWidth: 420 }}>
                  <div style={{ display: 'grid', gap: 4 }}>
                    <label htmlFor="pv-project-name"><Text size="small" type="secondary">项目名称</Text></label>
                    <Input id="pv-project-name" ariaLabel="项目名称设置" value={projectNameDraft} onChange={setProjectNameDraft} />
                  </div>
                  <div style={{ display: 'grid', gap: 4 }}>
                    <label htmlFor="pv-project-visibility"><Text size="small" type="secondary">可见性</Text></label>
                    <Select
                      id="pv-project-visibility"
                      options={[{ label: '私有（仅项目成员）', value: 'private' }, { label: '公开（工作区可见）', value: 'public' }]}
                      value={projectVisibilityDraft}
                      onChange={(v) => setProjectVisibilityDraft(String(v))}
                      allowClear={false}
                    />
                  </div>
                  <div>
                    <Button text="保存项目信息" icon="save" variant="primary" onClick={() => void saveProjectSettings()} disabled={busy || !selectedProject} />
                  </div>
                </div>
              )}
            </div>
            <div
              data-testid="project-summary-bar"
              className="project-summary-bar"
              style={{ width: '100%', flexShrink: 0, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', borderTop: '1px solid color-mix(in srgb, var(--border) 80%, transparent)', paddingTop: 10 }}
            >
              <Text size="small">{`里程碑 ${scopedMilestones.length}`}</Text>
              <Text size="small">{`项目进度 ${Math.round(stats.rate * 100)}%`}</Text>
              <Badge text={`待审核 ${stats.review}`} tone={stats.review > 0 ? 'info' : 'neutral'} />
              <Badge text={`阻塞 ${stats.blocked}`} tone={stats.blocked > 0 ? 'danger' : 'neutral'} />
              <Badge text={`逾期 ${stats.overdue}`} tone={stats.overdue > 0 ? 'warning' : 'neutral'} />
            </div>
          </Flex>
        </div>

        {aiOpen && (
          <div ref={projectAiAnchorRef} className="project-ai-anchor-slot">
          <div
            data-testid="project-ai-panel"
            className="ledger-chat-panel ledger-soft-panel project-ai-sticky-panel"
            style={aiFixedBox ? { position: 'fixed', top: 74, left: aiFixedBox.left, width: aiFixedBox.width, height: 'calc(100dvh - 92px)' } : undefined}
          >
            <PlanChatPanel
              key={`project:${selectedProjectId ?? targetProjectId}`}
              storageKey={`project:${selectedProjectId ?? targetProjectId}`}
              title={selectedProject ? `AI 对话 · ${selectedProject.name}` : `AI 对话 · ${projects[0]?.name ?? '项目'}`}
              greeting="与当前项目绑定的 AI 助手"
              subtitle="输入目标后先给出计划预览；点击「确认」前不会改动项目任务，支持 @ 引用任务。"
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
              planTestId="project-plan-preview"
              onConfirm={handleConfirmInlinePlan}
              onNewSessionNotice={() => setNotice('已开启新会话')}
              onClose={() => setAiOpen(false)}
            />
          </div>
          </div>
        )}
      </div>

      {detailProjectId && (
        <ProjectDetailDialog
          projectId={detailProjectId}
          fetcher={fetcher}
          onClose={() => setDetailProjectId(null)}
          onOpenProject={(id) => {
            setSelectedProjectId(id);
            setDetailProjectId(null);
            setSection('views');
          }}
        />
      )}

      <Dialog open={quickOpen} onOpenChange={(open: boolean) => { if (!open) setQuickOpen(false); }}>
        <DialogContent data-testid="project-create-dialog" className="quick-create-dialog sm:max-w-xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>新建任务</DialogTitle>
          </DialogHeader>
          <div className="label-dialog-form">
            <div className="scheme-dialog-summary">
              <Text size="small" type="secondary">创建到项目</Text>
              <Badge text={targetProjectName} tone="info"  />
            </div>
            <div className="ms-field">
              <label className="ms-label" htmlFor="project-quick-create-title">任务标题<span className="ms-required">*</span></label>
              <Input
                id="project-quick-create-title"
                ariaLabel="项目内快捷新建"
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
            <Button text="确认新建" size="middle" variant="primary" loading={busy} disabled={!quickTitle.trim() || busy} onClick={() => void quickCreate()} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <style>{`
        [data-testid="pv-list"] .pactor-agent-table__title { cursor: pointer; }
        @media (max-width: 1080px) {
          .project-wb-body { grid-template-columns: minmax(0, 1fr) !important; }
        }
      `}</style>
    </div>
  );
}
