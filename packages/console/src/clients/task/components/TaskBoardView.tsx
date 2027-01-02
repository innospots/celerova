'use client';

import { apiPath } from '../../shared/api/contract-path'
import { createKanbanOnItemChange, createTaskDataSource, dataGridRequestToQuerySpec } from '../../shared/models/task-data-source'
import { rowToTaskViewModel } from '../../shared/models/task-view-model'
import { taskToKanbanCard } from '../../shared/models/kanban'
import { coerceFieldValue } from '../../shared/models/field-adapter'
import type { FilterAstNode, ProgressSummary, QuerySortItem, TaskViewModel } from '../../shared/models/task-view-types'
import { MetaFieldInput } from '@pactor-app/blocks';
import { Button, Checkbox, Input, Message, RadioGroup, Segmented } from '@pactor-app/ui/components';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@pactor-app/ui/ui';
import {
  DataGrid,
  Kanban,
  ProgressBreakdownCard,
  type DataGridColumn,
  type SwimlaneItemChange,
  type KanbanProps,
} from '@pactor-pro/components';
import { ProI18nProvider } from '@pactor-pro/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { TaskDetailShell, type TaskDetailPropertyEntry } from './TaskDetailShell';
import { TaskCollaborationPanel } from './TaskCollaborationPanel';
import { TaskReviewPanel } from './TaskReviewPanel';
import { TaskRelationsPanel } from './TaskRelationsPanel';
import { TaskRunsPanel } from './TaskRunsPanel';
import { AgentWorkloadPanel } from './AgentWorkloadPanel';
import { labelColorTokenToKanbanTone } from '../../shared/models/label-colors'
import { SavedQueryNavPanel, type AppliedSavedSpec } from './SavedQueryNavPanel';
import { combineFilters } from '../models/saved-query-utils'
import {
  buildCreateCustomData,
  fieldApiToView,
  fieldsForTaskType,
  type FieldApiRecord,
  type FieldsFetcher,
  type TypeBindingItem,
} from '../../shared/models/field-dictionary-utils'

const GRID_COLUMNS: DataGridColumn[] = [
  { key: 'title', label: '标题', type: 'text' },
  { key: 'statusCategory', label: '状态类别', type: 'text' },
  { key: 'priority', label: '优先级', type: 'text' },
  { key: 'dueDate', label: '截止日期', type: 'date' },
  { key: 'estimate', label: '工作量', type: 'number', aggregate: 'sum' },
];

const CATEGORY_LABELS: Record<string, string> = {
  todo: '待处理',
  active: '进行中',
  waiting: '待反馈',
  review: '待审核',
  blocked: '阻塞',
  done: '已完成',
  canceled: '已取消',
};

const CATEGORY_COLORS: Record<string, string> = {
  todo: 'gray',
  active: 'blue',
  waiting: 'amber',
  review: 'purple',
  blocked: 'red',
  done: 'green',
  canceled: 'gray',
};

const PRIORITY_LABELS: Record<string, string> = {
  none: '无优先级',
  low: '低',
  normal: '普通',
  high: '高',
  urgent: '紧急',
};

type SavedQueryKey = 'all' | 'mine' | 'highPriority';

const SAVED_QUERIES: Array<{ key: SavedQueryKey; label: string }> = [
  { key: 'all', label: '全部任务' },
  { key: 'mine', label: '我的任务' },
  { key: 'highPriority', label: '高优先级' },
];

const PRESET_TYPE_OPTIONS = [
  { id: 'Task', label: 'Task' },
  { id: 'Feature', label: 'Feature' },
  { id: 'Bug', label: 'Bug' },
  { id: 'Test', label: 'Test' },
  { id: 'Review', label: 'Review' },
  { id: 'Request', label: 'Request' },
];

const DETAIL_FIELDS: Array<Omit<TaskDetailPropertyEntry, 'value'>> = [
  { field: { fieldId: 'statusCategory', label: '状态类别', valueType: 'text' } },
];

const PRIORITY_OPTIONS = [
  { value: 'none', label: '无优先级' },
  { value: 'low', label: '低' },
  { value: 'normal', label: '普通' },
  { value: 'high', label: '高' },
  { value: 'urgent', label: '紧急' },
];

interface LabelOption {
  id: string;
  name: string;
  colorToken: string;
  lifecycle: string;
}

type KanbanLabelDef = NonNullable<KanbanProps['labels']>[number];



async function fetchTaskSnapshot(fetcher: FieldsFetcher, extraFilter: FilterAstNode | undefined, sort?: QuerySortItem[]) {
  const spec = dataGridRequestToQuerySpec(
    { start: 0, end: 200, sort: (sort ?? []).map((s) => ({ key: s.fieldId, dir: s.direction })), filters: {}, search: '', signal: new AbortController().signal },
    extraFilter,
  );
  const res = await fetcher(apiPath('celerova.task.query'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(spec),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as {
    rows: Array<Record<string, unknown>>;
    summary?: ProgressSummary;
  };
  const models = body.rows.map(rowToTaskViewModel);
  const versions = new Map<string, number>();
  const rawById: Record<string, Record<string, unknown>> = {};
  for (const row of body.rows) {
    const model = rowToTaskViewModel(row);
    versions.set(model.id, model.version);
    rawById[model.id] = row;
  }
  return { models, versions, rawById, summary: body.summary ?? null };
}

export function TaskBoardView(props?: {
  fetcher?: FieldsFetcher;
  initialTaskId?: string | null;
}) {
  if (!props?.fetcher) throw new Error('TaskBoardView requires the console fetcher')
  const fetcher = props.fetcher
  const [savedQuery, setSavedQuery] = useState<SavedQueryKey>('all');
  const [tasks, setTasks] = useState<TaskViewModel[]>([]);
  const [rawById, setRawById] = useState<Record<string, Record<string, unknown>>>({});
  const [summary, setSummary] = useState<ProgressSummary | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [deepLinkTargetId] = useState<string | null>(() => props?.initialTaskId ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(deepLinkTargetId);
  const [deepLinkTask, setDeepLinkTask] = useState<TaskViewModel | null>(null);
  const [deepLinkRaw, setDeepLinkRaw] = useState<Record<string, unknown> | null>(null);
  const versionsRef = useRef(new Map<string, number>());

  const [allFields, setAllFields] = useState<FieldApiRecord[]>([]);
  const [memberOptions, setMemberOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [bindingsByType, setBindingsByType] = useState<Record<string, TypeBindingItem[]>>({});
  const bindingsRequestedRef = useRef(new Set<string>());

  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createTypeId, setCreateTypeId] = useState('Task');
  const [createPriority, setCreatePriority] = useState('normal');
  const [createValues, setCreateValues] = useState<Record<string, unknown>>({});
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);

  const [customDraft, setCustomDraft] = useState<Record<string, unknown>>({});
  const [customDirty, setCustomDirty] = useState<Record<string, boolean>>({});
  const [savingCustom, setSavingCustom] = useState(false);

  const [allLabels, setAllLabels] = useState<LabelOption[]>([]);
  const [selectedLabelValue, setSelectedLabelValue] = useState('');
  const [appliedSavedSpec, setAppliedSavedSpec] = useState<AppliedSavedSpec | null>(null);
  const [appliedSavedLabel, setAppliedSavedLabel] = useState('');
  const [showLabelSummary, setShowLabelSummary] = useState(false);
  const [labelGroups, setLabelGroups] = useState<Array<{ key: string; label: string; count: number }>>([]);
  const [coreDraft, setCoreDraft] = useState<Record<string, unknown>>({});
  const [coreDirty, setCoreDirty] = useState<Record<string, boolean>>({});
  const [savingCore, setSavingCore] = useState(false);
  const [labelDraft, setLabelDraft] = useState<string[]>([]);
  const [newLabelName, setNewLabelName] = useState('');
  const [savingLabels, setSavingLabels] = useState(false);

  const extraFilter = useMemo<FilterAstNode | undefined>(() => {
    let presetCond: FilterAstNode | undefined;
    if (savedQuery === 'mine') presetCond = { kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' };
    else if (savedQuery === 'highPriority') presetCond = { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', 'urgent'] };
    let labelCond: FilterAstNode | undefined;
    if (selectedLabelValue === '__empty__') labelCond = { kind: 'cond', fieldId: 'labelIds', op: 'empty' };
    else if (selectedLabelValue) labelCond = { kind: 'cond', fieldId: 'labelIds', op: 'eq', value: selectedLabelValue };
    return combineFilters(appliedSavedSpec?.filter, presetCond, labelCond);
  }, [savedQuery, selectedLabelValue, appliedSavedSpec]);

  const appliedSort = appliedSavedSpec?.sort;
  const handleApplySaved = useCallback((spec: AppliedSavedSpec, label?: string) => {
    setAppliedSavedSpec(spec);
    setAppliedSavedLabel(label ?? '保存的筛选');
  }, []);

  const applyResult = useCallback((result: Awaited<ReturnType<typeof fetchTaskSnapshot>>) => {
    versionsRef.current = result.versions;
    setTasks(result.models);
    setRawById(result.rawById);
    setSummary(result.summary);
  }, []);

  const reload = useCallback(async () => {
    try {
      const result = await fetchTaskSnapshot(fetcher, extraFilter, appliedSort);
      applyResult(result);
    } catch (err) {
      setError(`查询失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [fetcher, extraFilter, appliedSort, applyResult]);

  useEffect(() => {
    let alive = true;
    fetchTaskSnapshot(fetcher, extraFilter, appliedSort)
      .then((result) => {
        if (alive) applyResult(result);
      })
      .catch((err: unknown) => {
        if (alive) setError(`查询失败：${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      alive = false;
    };
  }, [fetcher, extraFilter, appliedSort, applyResult]);

  const loadLabels = useCallback(async () => {
    const res = await fetcher(apiPath('celerova.label.list'))
    const body = (await res.json().catch(() => ({}))) as { labels?: LabelOption[] };
    if (Array.isArray(body.labels)) setAllLabels(body.labels);
  }, [fetcher]);

  useEffect(() => {
    void loadLabels().catch(() => {});
  }, [loadLabels]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetcher(apiPath('celerova.field.list')).then((r) => r.json()),
      fetcher(apiPath('celerova.member.list')).then((r) => r.json()).catch(() => ({ members: [] })),
    ])
      .then(([fieldsBody, membersBody]) => {
        if (!alive) return;
        setAllFields(Array.isArray(fieldsBody?.fields) ? (fieldsBody.fields as FieldApiRecord[]) : []);
        const members = Array.isArray(membersBody?.members) ? membersBody.members : [];
        setMemberOptions(members.map((m: { id: string; name: string }) => ({ value: String(m.id), label: String(m.name ?? m.id) })));
      })
      .catch(() => {
        if (alive) setAllFields([]);
      });
    return () => {
      alive = false;
    };
  }, [fetcher]);

  useEffect(() => {
    if (!deepLinkTargetId) return;
    let alive = true;
    fetcher(apiPath('celerova.task.get', { id: deepLinkTargetId }))
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as { task?: Record<string, unknown> };
        if (!alive) return;
        if (res.ok && body.task) {
          setDeepLinkRaw(body.task);
          setDeepLinkTask(rowToTaskViewModel(body.task));
        } else {
          setError('目标任务不存在或当前身份无权访问');
        }
      })
      .catch(() => {
        if (alive) setError('目标任务加载失败');
      });
    return () => {
      alive = false;
    };
  }, [fetcher, deepLinkTargetId]);

  const [detailReviewRefresh, setDetailReviewRefresh] = useState(0);
  const [runsRefresh, setRunsRefresh] = useState(0);
  const [viewMode, setViewMode] = useState<'board' | 'agent'>('board');

  const selected = useMemo(
    () => tasks.find((t) => t.id === selectedId) ?? (deepLinkTask && deepLinkTask.id === selectedId ? deepLinkTask : null),
    [tasks, selectedId, deepLinkTask],
  );
  const selectedRaw = selectedId
    ? (rawById[selectedId] ?? (deepLinkRaw && selectedId === deepLinkRaw.id ? deepLinkRaw : null))
    : null;
  const selectedTypeId = selectedRaw ? String(selectedRaw.typeId ?? 'Task') : 'Task';
  const selectedRawVersion = selectedRaw ? Number(selectedRaw.version ?? 1) : 0;

  const ensureTypeBindings = useCallback(
    (typeId: string) => {
      if (!typeId || bindingsRequestedRef.current.has(typeId)) return;
      bindingsRequestedRef.current.add(typeId);
      fetcher(apiPath('celerova.field.get-task-type-fields', { typeId }))
        .then((res) => (res.ok ? res.json() : { bindings: [] }))
        .then((body) => {
          setBindingsByType((prev) => ({
            ...prev,
            [typeId]: Array.isArray(body?.bindings) ? (body.bindings as TypeBindingItem[]) : [],
          }));
        })
        .catch(() => {
          bindingsRequestedRef.current.delete(typeId);
        });
    },
    [fetcher],
  );

  useEffect(() => {
    if (showCreate) ensureTypeBindings(createTypeId);
  }, [showCreate, createTypeId, ensureTypeBindings]);

  useEffect(() => {
    if (selected) ensureTypeBindings(selectedTypeId);
  }, [selected, selectedTypeId, ensureTypeBindings]);

  useEffect(() => {
    const initial: Record<string, unknown> = {};
    if (selectedRaw) {
      for (const f of allFields) {
        if (selectedRaw[f.fieldId] !== undefined) initial[f.fieldId] = selectedRaw[f.fieldId];
      }
    }
    setCustomDraft(initial);
    setCustomDirty({});
  }, [selected?.id, selectedRawVersion, selectedRaw, allFields]);

  useEffect(() => {
    if (selectedRaw) {
      setCoreDraft({
        priority: selectedRaw.priority ?? 'normal',
        ownerId: selectedRaw.ownerId ?? null,
        assigneeId: selectedRaw.assigneeId ?? null,
        dueDate: selectedRaw.dueDate ?? null,
      });
      setLabelDraft(Array.isArray(selectedRaw.labelIds) ? (selectedRaw.labelIds as string[]).slice() : []);
    } else {
      setCoreDraft({});
      setLabelDraft([]);
    }
    setCoreDirty({});
  }, [selected?.id, selectedRawVersion]);

  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  const baseChangeRef = useRef<ReturnType<typeof createKanbanOnItemChange> | null>(null);
  useEffect(() => {
    baseChangeRef.current = createKanbanOnItemChange({
      fetchImpl: fetcher,
      getExpectedVersion: (itemId) => versionsRef.current.get(itemId) ?? 1,
    });
  }, [fetcher]);

  const onKanbanItemChange = useCallback(async (event: SwimlaneItemChange) => {
    const base = baseChangeRef.current;
    if (!base) return;
    try {
      await base(event);
      setNotice('');
      setError('');
    } catch (err) {
      setError(`状态命令被拒绝，已回滚卡片：${err instanceof Error ? err.message : String(err)}`);
      throw err;
    } finally {
      await reloadRef.current();
    }
  }, []);

  const dataSource = useMemo(
    () =>
      createTaskDataSource({
        fetchImpl: fetcher,
        ...(extraFilter !== undefined ? { extraFilter } : {}),
      }),
    [extraFilter, fetcher],
  );
  const kanbanColumns = useMemo(
    () => ['todo', 'active', 'review', 'done'].map((c) => ({ id: c, name: CATEGORY_LABELS[c] ?? c })),
    [],
  );
  const kanbanCards = useMemo(() => tasks.map((t) => taskToKanbanCard(t)), [tasks]);
  const kanbanLabelDefs = useMemo(
    () =>
      allLabels
        .filter((l) => l.lifecycle !== 'archived')
        .map((l): KanbanLabelDef => ({ id: l.id, name: l.name, tone: labelColorTokenToKanbanTone(l.colorToken) })),
    [allLabels],
  );
  const activeLabelChoices = useMemo(
    () => allLabels.filter((l) => l.lifecycle !== 'archived' || labelDraft.includes(l.id)),
    [allLabels, labelDraft],
  );
  const segments = useMemo(() => {
    if (!summary) return [];
    return Object.entries(summary.segments).map(([key, count]) => ({
      key,
      label: CATEGORY_LABELS[key] ?? key,
      count,
      colorToken: CATEGORY_COLORS[key] ?? 'gray',
    }));
  }, [summary]);

  const detailProperties = useMemo<TaskDetailPropertyEntry[]>(() => {
    if (!selected) return [];
    const record = selected as unknown as Record<string, unknown>;
    return DETAIL_FIELDS.map(({ field }) => ({
      field,
      value: field.fieldId === 'statusCategory'
        ? (CATEGORY_LABELS[String(record[field.fieldId])] ?? record[field.fieldId])
        : record[field.fieldId] ?? null,
    }));
  }, [selected]);

  const createCustomFields = useMemo(
    () => fieldsForTaskType(allFields, bindingsByType[createTypeId]),
    [allFields, bindingsByType, createTypeId],
  );

  const detailCustomFields = useMemo(() => {
    if (!selectedRaw) return [];
    const map = new Map<string, { field: FieldApiRecord; required: boolean }>();
    for (const item of fieldsForTaskType(allFields, bindingsByType[selectedTypeId])) {
      map.set(item.field.fieldId, item);
    }
    for (const f of allFields) {
      if (f.lifecycle !== 'archived' && !map.has(f.fieldId) && selectedRaw[f.fieldId] !== undefined && selectedRaw[f.fieldId] !== null) {
        map.set(f.fieldId, { field: f, required: false });
      }
    }
    return [...map.values()];
  }, [selectedRaw, allFields, bindingsByType, selectedTypeId]);

  const handleCreateSubmit = async () => {
    if (!createTitle.trim()) {
      setCreateError('标题不能为空');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const res = await fetcher(apiPath('celerova.task.create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: createTitle.trim(),
          typeId: createTypeId,
          priority: createPriority,
          data: buildCreateCustomData(createValues),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setCreateError(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
        return;
      }
      setCreateTitle('');
      setCreateValues({});
      setShowCreate(false);
      await reload();
      setNotice('任务已创建');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleSaveCustomFields = async () => {
    if (!selectedRaw || savingCustom) return;
    const dirtyKeys = Object.keys(customDirty).filter((k) => customDirty[k]);
    const patchData: Record<string, unknown> = {};
    for (const k of dirtyKeys) {
      const v = customDraft[k];
      patchData[k] = v === undefined || v === '' ? null : v;
    }
    if (dirtyKeys.length === 0) {
      setNotice('自定义属性已保存');
      return;
    }
    setSavingCustom(true);
    setError('');
    try {
      const res = await fetcher(apiPath('celerova.task.update', { id: String(selectedRaw.id) }), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedVersion: Number(selectedRaw.version ?? selectedRawVersion ?? 1),
          patch: { data: patchData },
        }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setError(`保存自定义属性失败：${String(body.reason ?? body.error ?? res.status)}`);
        if (res.status === 409) await reload();
        return;
      }
      setCustomDirty({});
      await reload();
      setNotice('自定义属性已保存');
    } catch (err) {
      setError(`保存自定义属性失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingCustom(false);
    }
  };

  const toggleLabelSummary = async () => {
    const next = !showLabelSummary;
    setShowLabelSummary(next);
    if (next) {
      try {
        const res = await fetcher(apiPath('celerova.task.query'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ groupBy: ['labelIds'] }),
        });
        const body = (await res.json().catch(() => ({}))) as { groups?: Array<{ key: string; label: string; count: number }> };
        setLabelGroups(Array.isArray(body.groups) ? body.groups : []);
      } catch {
        setLabelGroups([]);
      }
    }
  };

  const handleSaveCore = async () => {
    if (!selectedRaw || savingCore) return;
    const patch: Record<string, unknown> = {};
    for (const key of ['priority', 'ownerId', 'assigneeId', 'dueDate']) {
      if (coreDirty[key]) patch[key] = coreDraft[key] ?? null;
    }
    if (Object.keys(patch).length === 0) {
      setNotice('执行信息已保存');
      return;
    }
    setSavingCore(true);
    setError('');
    try {
      const res = await fetcher(apiPath('celerova.task.update', { id: String(selectedRaw.id) }), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: Number(selectedRaw.version ?? 1), patch }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setError(`保存执行信息失败：${String(body.reason ?? body.error ?? res.status)}`);
        if (res.status === 409) await reload();
        return;
      }
      setCoreDirty({});
      await reload();
      setNotice('执行信息已保存');
    } catch (err) {
      setError(`保存执行信息失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingCore(false);
    }
  };

  const handleSaveLabels = async (overrideIds?: string[], successText = '标签已保存') => {
    if (!selectedRaw || savingLabels) return;
    setSavingLabels(true);
    setError('');
    try {
      const res = await fetcher(apiPath('celerova.task.replace-labels', { id: String(selectedRaw.id) }), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ labelIds: overrideIds ?? labelDraft, expectedVersion: Number(selectedRaw.version ?? 1) }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setError(`保存标签失败：${String(body.reason ?? body.error ?? res.status)}`);
        if (res.status === 409) await reload();
        return;
      }
      await loadLabels();
      await reload();
      setNotice(successText);
    } catch (err) {
      setError(`保存标签失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingLabels(false);
    }
  };

  const handleQuickCreateLabel = async () => {
    const name = newLabelName.trim();
    if (!name || !selectedRaw || savingLabels) return;
    setSavingLabels(true);
    try {
      const res = await fetcher(apiPath('celerova.label.create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const body = (await res.json().catch(() => ({}))) as { label?: { id?: string }; reason?: string; error?: string };
      if (!res.ok || !body.label?.id) {
        setError(`新建标签失败：${String(body.reason ?? body.error ?? res.status)}`);
        return;
      }
      setSavingLabels(false);
      await handleSaveLabels([...labelDraft, body.label.id], '标签已添加');
      setNewLabelName('');
    } catch (err) {
      setError(`新建标签失败：${err instanceof Error ? err.message : String(err)}`);
      setSavingLabels(false);
    }
  };

  return (
    <ProI18nProvider locale="zh-CN">
      <div data-testid="task-board-view" className="tb-page">
        <header data-testid="task-board-header" className="ledger-page-head app-sticky-head">
          <h1 className="ledger-page-title">任务视图</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button text="刷新" icon="refresh" size="small" variant="text" className="btn-quiet" onClick={() => void reload()} />
            <span data-testid="open-create-task">
              <Button
                text="新建任务"
                icon="plus"
                variant="primary"
                size="small"
                onClick={() => {
                  setCreateError('');
                  setShowCreate(true);
                }}
              />
            </span>
          </div>
        </header>

        <section data-testid="task-board-filters" className="ledger-soft-panel app-filter-block" aria-label="任务视图筛选">
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {SAVED_QUERIES.map((item) => (
              <Button
                key={item.key}
                text={item.label}
                size="small"
                variant={viewMode === 'board' && savedQuery === item.key ? 'primary' : 'text'}
                {...(!(viewMode === 'board' && savedQuery === item.key) ? { className: 'btn-quiet' } : {})}
                onClick={() => { setViewMode('board'); setSavedQuery(item.key); setAppliedSavedSpec(null); }}
              />
            ))}
            <span data-testid="agent-view-tab">
              <Button
                text="Agent 正在执行"
                size="small"
                variant={viewMode === 'agent' ? 'primary' : 'text'}
                {...(viewMode !== 'agent' ? { className: 'btn-quiet' } : {})}
                onClick={() => setViewMode('agent')}
              />
            </span>
          </div>

          <div className="app-filter-divider" />

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 14, color: 'var(--muted-foreground)' }}>标签筛选</span>
            <div data-testid="label-filter-segmented">
              <Segmented
                options={[{ label: '全部标签', value: '' }, { label: '未设置', value: '__empty__' }, ...allLabels.filter((l) => l.lifecycle !== 'archived').map((l) => ({ label: l.name, value: l.id }))]}
                value={selectedLabelValue}
                onChange={(v) => setSelectedLabelValue(String(v))}
              />
            </div>
            <Button text={showLabelSummary ? '收起标签汇总' : '按标签汇总'} size="small" variant="text" className="btn-quiet" onClick={() => void toggleLabelSummary()} />
          </div>
        </section>

        <div data-testid="task-board-body" className="tb-body">
          <SavedQueryNavPanel
            {...(extraFilter !== undefined ? { activeFilter: extraFilter } : {})}
            {...(appliedSort !== undefined ? { activeSort: appliedSort } : {})}
            onApplySpec={handleApplySaved}
            fetcher={fetcher}
          />
          <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>

        {showLabelSummary && (
          <div data-testid="label-summary-card" style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 14 }}>按标签分组（点击组名筛选任务；多标签任务会出现在多个组）：</span>
            {labelGroups.map((g) => (
              <div key={g.key} data-label-group={g.key}>
                <Button text={`${g.label}（${g.count}）`} variant="text" size="small" className="btn-quiet" onClick={() => { setSelectedLabelValue(g.key); setShowLabelSummary(false); }} />
              </div>
            ))}
          </div>
        )}

        {appliedSavedSpec && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
            <span>已应用过滤标签：{appliedSavedLabel}</span>
            <Button text="清除过滤标签" size="small" variant="text" className="btn-quiet" onClick={() => setAppliedSavedSpec(null)} />
          </div>
        )}

        {error ? <Message content={error} variant="error" /> : null}
        {notice && !error ? <Message content={notice} variant="success" /> : null}

        {viewMode === 'agent' ? (
          <AgentWorkloadPanel
            fetcher={fetcher}
            onOpenTask={(taskId) => {
              setViewMode('board');
              setSavedQuery('all');
              setSelectedId(taskId);
              void reload();
              fetcher(apiPath('celerova.task.get', { id: taskId }))
                .then(async (res) => {
                  const body = (await res.json().catch(() => ({}))) as { task?: Record<string, unknown> };
                  if (res.ok && body.task) {
                    setDeepLinkRaw(body.task);
                    setDeepLinkTask(rowToTaskViewModel(body.task));
                  }
                })
                .catch(() => undefined);
            }}
          />
        ) : (
<>
          <ProgressBreakdownCard
            title="当前视图进度"
            scopeNotice="服务端按同一过滤条件聚合，已取消任务不计入完成率分母"
            totalLabel={summary ? `共 ${summary.total} 项有效任务` : '加载中…'}
            completionRate={summary?.completionRate ?? null}
            segments={segments}
            metrics={[{ key: 'loaded', label: '已加载任务', value: tasks.length }]}
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16, minWidth: 0 }}>
            <div className="ledger-pipeline ledger-status-board" style={{ minWidth: 0, width: '100%' }}>
              <Kanban
                labels={kanbanLabelDefs}
                columns={kanbanColumns}
                cards={kanbanCards}
                onItemChange={onKanbanItemChange}
                onSelectedCardChange={(card) => setSelectedId(card?.id ?? null)}
                editorMode="external"
                layout={{ columnNewButton: false, columnHeaderAdd: false, panel: 'overlay' }}
                height={420}
              />
            </div>

            {selected && (
              <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <Button text="关闭详情" size="small" variant="text" className="btn-quiet" onClick={() => setSelectedId(null)} />
                </div>
                <TaskDetailShell
                  title={selected.title}
                  statusLabel={CATEGORY_LABELS[selected.statusCategory] ?? selected.statusCategory}
                  properties={detailProperties}
                  readOnly
                />
                <div
                  data-testid="detail-custom-fields"
                  style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'grid', gap: 10 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 14 }}>自定义属性</strong>
                    <span data-testid="save-custom-fields">
                      <Button text="保存自定义属性" icon="save" variant="primary" loading={savingCustom} onClick={() => void handleSaveCustomFields()} />
                    </span>
                  </div>
                  {detailCustomFields.length === 0 ? (
                    <div style={{ fontSize: 14, color: 'var(--muted-foreground)' }}>当前任务类型暂无可用自定义属性</div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
                      {detailCustomFields.map(({ field, required }) => {
                        const view = fieldApiToView(field);
                        return (
                          <div key={field.fieldId} data-custom-field={field.fieldId} style={{ display: 'grid', gap: 4 }}>
                            <span style={{ fontSize: 14 }}>{field.label}{required ? ' *' : ''}</span>
                            <MetaFieldInput
                              valueType={view.valueType}
                              {...(view.cardinality !== undefined ? { cardinality: view.cardinality } : {})}
                              {...(field.valueType === 'user' || view.options !== undefined
                                ? { options: field.valueType === 'user' ? memberOptions : view.options }
                                : {})}
                              {...(view.unit !== undefined ? { unit: view.unit } : {})}
                              {...(view.precision !== undefined ? { precision: view.precision } : {})}
                              {...(view.emptyLabel !== undefined ? { emptyLabel: view.emptyLabel } : {})}
                              value={coerceFieldValue(customDraft[field.fieldId]) ?? null}
                              onChange={(next) => {
                                setCustomDraft((prev) => ({ ...prev, [field.fieldId]: next }));
                                setCustomDirty((prev) => ({ ...prev, [field.fieldId]: true }));
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div data-testid="core-fields-editor" style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 14 }}>执行信息</strong>
                    <span data-testid="save-core-fields">
                      <Button text="保存执行信息" icon="save" variant="primary" loading={savingCore} onClick={() => void handleSaveCore()} />
                    </span>
                  </div>
                  <div style={{ display: 'grid', gap: 10 }}>
                    <div style={{ display: 'grid', gap: 4 }}>
                      <span style={{ fontSize: 14 }}>优先级</span>
                      <Segmented
                        options={PRIORITY_OPTIONS}
                        value={String(coreDraft.priority ?? 'normal')}
                        onChange={(v) => {
                          setCoreDraft((prev) => ({ ...prev, priority: String(v) }));
                          setCoreDirty((prev) => ({ ...prev, priority: true }));
                        }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                      <div style={{ display: 'grid', gap: 4 }}>
                        <span style={{ fontSize: 14 }}>负责人</span>
                        <MetaFieldInput
                          valueType="user" options={memberOptions}
                          value={coerceFieldValue(coreDraft.ownerId) ?? null}
                          onChange={(next) => { setCoreDraft((p) => ({ ...p, ownerId: next ?? null })); setCoreDirty((p) => ({ ...p, ownerId: true })); }}
                        />
                      </div>
                      <div style={{ display: 'grid', gap: 4 }}>
                        <span style={{ fontSize: 14 }}>执行者</span>
                        <MetaFieldInput
                          valueType="user" options={memberOptions}
                          value={coerceFieldValue(coreDraft.assigneeId) ?? null}
                          onChange={(next) => { setCoreDraft((p) => ({ ...p, assigneeId: next ?? null })); setCoreDirty((p) => ({ ...p, assigneeId: true })); }}
                        />
                      </div>
                      <div style={{ display: 'grid', gap: 4 }}>
                        <span style={{ fontSize: 14 }}>截止时间</span>
                        <MetaFieldInput
                          valueType="date"
                          value={typeof coreDraft.dueDate === 'string' ? coreDraft.dueDate : null}
                          onChange={(next) => { setCoreDraft((p) => ({ ...p, dueDate: next ?? null })); setCoreDirty((p) => ({ ...p, dueDate: true })); }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div data-testid="task-labels-editor" style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 14 }}>任务标签</strong>
                    <span data-testid="save-task-labels">
                      <Button text="保存标签" icon="save" variant="primary" loading={savingLabels} onClick={() => void handleSaveLabels()} />
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                    {activeLabelChoices.length === 0 ? (
                      <span style={{ fontSize: 14, color: 'var(--muted-foreground)' }}>暂无可用标签，可在下方快速新建或到设置页维护。</span>
                    ) : activeLabelChoices.map((l) => (
                      <Checkbox
                        key={l.id}
                        label={l.lifecycle === 'archived' ? `${l.name}（已归档）` : l.name}
                        value={labelDraft.includes(l.id)}
                        onChange={(checked) => setLabelDraft((prev) => checked ? [...new Set([...prev, l.id])] : prev.filter((x) => x !== l.id))}
                      />
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Input ariaLabel="详情新标签名称" value={newLabelName} placeholder="新建标签名称…" onChange={setNewLabelName} />
                    <Button text="新建并添加标签" size="small" variant="text" className="btn-quiet" onClick={() => void handleQuickCreateLabel()} />
                  </div>
                </div>

                <TaskRelationsPanel key={`rel-${selected.id}`} taskId={selected.id} fetcher={fetcher} onTaskChanged={() => void reload()} onSelectTask={(id) => setSelectedId(id)} />
                <TaskRunsPanel key={`runs-${selected.id}`} taskId={selected.id} fetcher={fetcher} refreshToken={runsRefresh} onTaskChanged={() => { setDetailReviewRefresh((n) => n + 1); void reload(); }} />
                <TaskReviewPanel key={`review-${selected.id}-${detailReviewRefresh}`} taskId={selected.id} fetcher={fetcher} onTaskChanged={() => { setRunsRefresh((n) => n + 1); void reload(); }} />
                <TaskCollaborationPanel key={`collab-${selected.id}`} taskId={selected.id} fetcher={fetcher} onTaskChanged={() => setRunsRefresh((n) => n + 1)} />
              </div>
            )}

            <DataGrid key={savedQuery} columns={GRID_COLUMNS} dataSource={dataSource} locale="zh-CN" maxHeight={360} />
          </div>
</>
        )}
          </div>
        </div>
      </div>

      <Dialog open={showCreate} onOpenChange={(open: boolean) => { if (!open) setShowCreate(false); }}>
        <DialogContent data-testid="create-task-dialog" className="task-create-dialog sm:max-w-2xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>新建任务</DialogTitle>
          </DialogHeader>
          <div className="task-create-dialog-body">
            <div data-testid="create-task-panel" className="task-create-form">
              <div className="ms-field">
                <label className="ms-label" htmlFor="task-create-title">标题<span className="ms-required">*</span></label>
                <Input id="task-create-title" ariaLabel="任务标题" size="middle" value={createTitle} placeholder="输入任务标题" onChange={setCreateTitle} onSearch={() => void handleCreateSubmit()} />
              </div>
              <div className="ms-field">
                <span className="ms-label">类型</span>
                <div data-testid="create-type-segmented">
                  <RadioGroup
                    aria-label="任务类型"
                    direction="horizontal"
                    options={PRESET_TYPE_OPTIONS.map((t) => ({ label: t.label, value: t.id }))}
                    value={createTypeId}
                    onChange={(v) => setCreateTypeId(String(v))}
                  />
                </div>
              </div>
              <div className="ms-field">
                <span className="ms-label">优先级</span>
                <RadioGroup
                  aria-label="优先级"
                  direction="horizontal"
                  options={Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label }))}
                  value={createPriority}
                  onChange={(v) => setCreatePriority(String(v))}
                />
              </div>

              {createCustomFields.length > 0 ? (
                <div className="task-create-custom-wrap">
                  <span className="ms-label">扩展属性</span>
                  <div className="task-create-custom-grid">
                    {createCustomFields.map(({ field, required }) => {
                      const view = fieldApiToView(field);
                      return (
                        <div key={field.fieldId} data-custom-field={field.fieldId} className="ms-field">
                          <span className="ms-label">{field.label}{required ? <span className="ms-required">*</span> : null}</span>
                          <MetaFieldInput
                            valueType={view.valueType}
                            {...(view.cardinality !== undefined ? { cardinality: view.cardinality } : {})}
                            {...(field.valueType === 'user' || view.options !== undefined
                              ? { options: field.valueType === 'user' ? memberOptions : view.options }
                              : {})}
                            {...(view.unit !== undefined ? { unit: view.unit } : {})}
                            {...(view.precision !== undefined ? { precision: view.precision } : {})}
                            {...(view.emptyLabel !== undefined ? { emptyLabel: view.emptyLabel } : {})}
                            value={coerceFieldValue(createValues[field.fieldId]) ?? null}
                            onChange={(next) => setCreateValues((prev) => ({ ...prev, [field.fieldId]: next }))}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {createError ? (
                <div role="alert" className="inline-form-error">{createError}</div>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button text="取消" size="middle" disabled={creating} onClick={() => setShowCreate(false)} />
            <Button text="创建任务" icon="plus" variant="primary" size="middle" loading={creating} disabled={!createTitle.trim()} onClick={() => void handleCreateSubmit()} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ProI18nProvider>
  );
}
