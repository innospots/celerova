'use client';

import {
  Button,
  Card,
  Flex,
  Icon,
  Input,
  Message,
  Progress,
  Select,
  Statistic,
  Tag,
  Text,
} from '@pactor-app/ui/components';
import { Chat, ChatServicesProvider, type ChatEvent, type ChatServices } from '@pactor-app/chat';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@pactor-app/ui/ui';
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
  projectId: string;
  statusId: string;
  statusCategory: string;
  priority: string;
  assigneeId: string | null;
  ownerId?: string | null;
  version: number;
  dueDate?: string | null;
  updatedAt?: string;
}

interface PlanItem {
  title: string;
  estimateDays: number;
  dependsOn: number | null;
}

interface ActivePlan {
  title: string;
  summary: string;
  items: PlanItem[];
  projectId: string;
  projectName: string;
  applied: boolean;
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

const TABLE_COLUMNS: DataTableColumn[] = [
  { key: 'title', label: '任务', type: 'title', width: 280, fixed: 'left' },
  { key: 'assignee', label: '负责人', type: 'text', width: 150 },
  { key: 'status', label: '状态', type: 'tag', width: 140, options: STATUS_CATEGORIES.map((s) => s.label) },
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

  const [projects, setProjects] = useState<ProjectBrief[]>([]);
  const [members, setMembers] = useState<MemberBrief[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [milestones, setMilestones] = useState<Array<{ id: string; name?: string }>>([]);
  const tasksRef = useRef<TaskRow[]>([]);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'today' | 'mine' | 'review' | 'blocked'>('today');
  const [searchText, setSearchText] = useState('');
  const [quickTitle, setQuickTitle] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [activePlan, setActivePlan] = useState<ActivePlan | null>(null);
  const [editingPlan, setEditingPlan] = useState(false);
  const [detailProjectId, setDetailProjectId] = useState<string | null>(null);

  const [quickOpen, setQuickOpen] = useState(false);
  const tableSyncingRef = useRef(false);

  const showError = useCallback((message: string | null) => {
    setError(message);
    if (message) setNotice(null);
  }, []);

  const applyLoadedTasks = useCallback((next: TaskRow[]) => {
    tasksRef.current = next;
    setTasks(next);
  }, []);

  const loadTasks = useCallback(async () => {
    const res = await fetcher('/api/v1/tasks?limit=200');
    const body = await parseJson(res);
    const rows = Array.isArray(body.rows) ? (body.rows as TaskRow[]) : [];
    applyLoadedTasks(rows);
  }, [applyLoadedTasks, fetcher]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetcher('/api/v1/projects').then(parseJson).catch((e) => { if (!cancelled) showError(String(e.message ?? e)); return { projects: [] }; }),
      fetcher('/api/v1/members').then(parseJson).catch(() => ({ members: [] })),
      fetcher('/api/v1/tasks?limit=200').then(parseJson).catch(() => ({ rows: [] })),
      fetcher('/api/v1/milestones').then(parseJson).catch(() => ({ milestones: [] })),
    ]).then(([pBody, mBody, tBody, msBody]) => {
      if (cancelled) return;
      setProjects(Array.isArray(pBody.projects) ? (pBody.projects as ProjectBrief[]) : []);
      setMembers(Array.isArray(mBody.members) ? (mBody.members as MemberBrief[]) : []);
      applyLoadedTasks(Array.isArray(tBody.rows) ? (tBody.rows as TaskRow[]) : []);
      setMilestones(Array.isArray(msBody.milestones) ? (msBody.milestones as Array<{ id: string; name?: string }>) : []);
    }).catch((e) => {
      if (!cancelled) showError(e instanceof Error ? e.message : String(e));
    });
    return () => {
      cancelled = true;
    };
  }, [applyLoadedTasks, fetcher, showError]);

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

  useEffect(() => {
    setActivePlan(null);
    setEditingPlan(false);
  }, [selectedProjectId]);

  const chatServices = useMemo<ChatServices>(() => {
    const transport = {
      async *send(input: { text: string }): AsyncGenerator<ChatEvent> {
        const res = await fetcher('/api/v1/workspace/plan-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: input.text, projectId: selectedProjectId }),
        });
        const data = await parseJson(res);
        const plan = data.plan as { title?: string; summary?: string; items?: PlanItem[] } | undefined;
        const scope = data.scope as { projectId?: unknown; projectName?: unknown } | undefined;
        const planProjectId = typeof scope?.projectId === 'string' && scope.projectId ? scope.projectId : targetProjectId;
        const planProjectName =
          projects.find((p) => p.id === planProjectId)?.name ||
          (typeof scope?.projectName === 'string' && scope.projectId ? scope.projectName : '') ||
          targetProjectName;

        const blocks: string[] = [];
        if (data.reply) blocks.push(String(data.reply));
        if (plan && Array.isArray(plan.items)) {
          setActivePlan({
            title: plan.title || '任务计划预览',
            summary: plan.summary || '',
            items: plan.items.map((i) => ({ ...i })),
            projectId: planProjectId,
            projectName: planProjectName,
            applied: false,
          });
          setEditingPlan(false);
          if (plan.summary) blocks.push(String(plan.summary));
          blocks.push(
            plan.items
              .map((it, idx) => `${idx + 1}. ${it.title}（预计 ${it.estimateDays} 天 · ${it.dependsOn === null ? '无依赖' : '依赖上一步'}）`)
              .join('\n'),
          );
          blocks.push('预览确认前不会改动中间工作区；可在下方计划卡中编辑并点击「确认」。');
        }

        const content = blocks.join('\n\n');
        yield { type: 'message.start', messageId: 'assistant', role: 'assistant' };
        yield { type: 'text.delta', messageId: 'assistant', delta: content, format: 'markdown' };
        yield { type: 'message.end', messageId: 'assistant' };
      },
    };
    return { transport };
  }, [fetcher, projects, selectedProjectId, targetProjectId, targetProjectName]);

  const updatePlanItemTitle = (index: number, value: string) => {
    setActivePlan((prev) => {
      if (!prev) return prev;
      return { ...prev, items: prev.items.map((it, i) => (i === index ? { ...it, title: value } : it)) };
    });
  };

  const confirmPlan = async (plan: ActivePlan) => {
    if (plan.applied || busy) return;
    setBusy(true);
    showError(null);
    try {
      const items = plan.items.filter((it) => it.title.trim());
      for (const item of items) {
        const res = await fetcher('/api/v1/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: item.title.trim(),
            projectId: plan.projectId,
            typeId: 'Task',
            estimate: item.estimateDays,
            description: '由工作台 AI 计划预览确认创建',
          }),
        });
        await parseJson(res);
      }
      await loadTasks();
      setEditingPlan(false);
      setActivePlan((prev) => (prev ? { ...prev, applied: true } : null));
      setNotice(`已在「${plan.projectName}」确认创建 ${items.length} 项任务`);
    } catch (err) {
      showError(err instanceof Error ? err.message : String(err));
      await loadTasks().catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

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
    return visibleRows.map((r) => ({
      id: r.id,
      title: { title: r.title, subtitle: projectNames.get(r.projectId) ?? r.projectId },
      assignee: r.assigneeId ? (memberNames.get(r.assigneeId) ?? r.assigneeId) : '未分配',
      status: statusLabelOf(r.statusCategory),
    }));
  }, [members, projects, visibleRows]);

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
            <Button text="+ 新建任务" variant="primary" size="small" onClick={openCreateDialog} />
          </span>
          <div className="ws-nav-links">
            <Button className="ledger-link-btn" text="消息中心" variant="link" size="small" onClick={() => navigate('/messages')} />
            <Button className="ledger-link-btn" text="成员" variant="link" size="small" onClick={() => navigate('/members')} />
            <Button className="ledger-link-btn" text="保存视图" variant="link" size="small" onClick={() => navigate('/tasks/board')} />
            <Button className="ledger-link-btn" text="设置" variant="link" size="small" onClick={() => navigate('/tasks/settings')} />
            <Button className="ledger-link-btn" text="用户设置" variant="link" size="small" onClick={() => navigate('/profile')} />
          </div>
        </div>
      </div>

      <div className="ws-body-grid">
        <div className="ws-left-col">
          <div className="ws-overview-band">
            <section className="ledger-soft-panel ws-summary-card" data-testid="workspace-overview-stats" aria-label="范围概览">
          <div className="ws-summary-head">
            <span className="ws-summary-title">范围概览</span>
            <Tag text={scopeName} color={selectedProject ? 'info' : 'default'} />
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
                        <Tag
                          text={pb.total === 0 ? '待启动' : pb.done === pb.total ? '已达成' : '推进中'}
                          color={pb.total === 0 ? 'default' : pb.done === pb.total ? 'success' : 'info'}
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
            <DataTableDeleteGuard
              onDelete={handleDeleteRow}
              resolveTitle={(id) => tasksRef.current.find((t) => t.id === id)?.title ?? id}
              description="删除后将从任务列表中移除且不可撤销。"
            >
              <DataTable
                title={selectedProject ? `${selectedProject.name} · 任务` : '任务列表'}
                columns={TABLE_COLUMNS}
                rows={tableRows}
                tagTones={STATUS_TAG_TONES}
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
          </div>

          <Card title="项目进度 / 风险摘要">
            <Flex direction="vertical" gap={12} style={{ marginTop: 8 }}>
              <Flex gap={20} align="center" wrap>
                <Statistic title="里程碑" value={milestones.length} />
                <Statistic title="有效任务" value={riskStats.total} />
                <Statistic title="已完成" value={riskStats.done} />
                <Tag text={`待审核 ${riskStats.review}`} color={riskStats.review > 0 ? 'info' : 'default'} />
                <Tag text={`阻塞 ${riskStats.blocked}`} color={riskStats.blocked > 0 ? 'error' : 'default'} />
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

        <div
          data-testid="workspace-ai-chat"
          className="ledger-chat-panel ledger-soft-panel ws-ai-sticky"
        >
          <ChatServicesProvider value={chatServices}>
            <Chat
              key={selectedProjectId ?? '__all__'}
              title={selectedProject ? `AI 对话 · ${selectedProject.name}` : 'AI 对话 · 当前空间'}
              greeting="告诉我目标，我会先在这里给出计划预览；点击「确认」前，中间工作区不会改动。"
              subtitle={`本地规则演示 · 与当前范围绑定：${scopeName}`}
              headerExtra={<Tag text={scopeName} color={selectedProject ? 'info' : 'default'} />}
              messageActions={[
                'copy',
                { id: 'confirm-plan', label: '确认计划并创建任务', icon: 'check', roles: ['assistant'] },
              ]}
              onMessageAction={(actionId) => {
                if (actionId === 'confirm-plan' && activePlan && !activePlan.applied) void confirmPlan(activePlan);
              }}
              composerBottom={activePlan ? (
                <div data-testid="workspace-plan-preview" style={{ border: '1px solid var(--border, #e5e5e5)', borderRadius: 8, padding: 10, display: 'grid', gap: 6, maxHeight: 250, overflowY: 'auto', background: 'var(--card, #fff)', textAlign: 'left' }}>
                  <Flex justify="space-between" align="center" gap={6}>
                    <Text strong size="small">{`计划预览 · ${activePlan.title}`}</Text>
                    {activePlan.applied && <Tag text="已创建" color="success" />}
                  </Flex>
                  <Text size="small" type="secondary" style={{ textAlign: 'left' }}>{`创建到项目：${activePlan.projectName}`}</Text>
                  <Flex direction="vertical" align="start" gap={6}>
                    {activePlan.items.map((item, idx) => (
                      <Flex key={`plan-item-${idx}`} direction="vertical" align="start" gap={2} style={{ width: '100%', textAlign: 'left' }}>
                        {editingPlan && !activePlan.applied ? (
                          <Input
                            size="small"
                            ariaLabel={`预览标题-${idx}`}
                            value={item.title}
                            onChange={(v) => updatePlanItemTitle(idx, v)}
                          />
                        ) : (
                          <Text size="small" strong>{item.title}</Text>
                        )}
                        <Text size="small" type="secondary">
                          {`${item.estimateDays}天 · ${item.dependsOn === null ? '无依赖' : '依赖上一步'}`}
                        </Text>
                      </Flex>
                    ))}
                  </Flex>
                  {!activePlan.applied && (
                    <Flex gap={6} wrap style={{ marginTop: 4 }}>
                      <Button
                        text={editingPlan ? '完成编辑' : '编辑'}
                        size="small"
                        onClick={() => setEditingPlan((v) => !v)}
                        disabled={busy}
                      />
                      <Button text="确认" variant="primary" size="small" onClick={() => void confirmPlan(activePlan)} disabled={busy} />
                    </Flex>
                  )}
                </div>
              ) : undefined}
            />
          </ChatServicesProvider>
        </div>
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
              <Tag text={targetProjectName} color="info" />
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
