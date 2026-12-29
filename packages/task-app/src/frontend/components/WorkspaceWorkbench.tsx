'use client';

import {
  Alert,
  Button,
  Card,
  Flex,
  Input,
  Progress,
  Segmented,
  Select,
  Separator,
  Statistic,
  Tag,
  Text,
} from '@pactor-app/ui/components';
import { Chat, ChatServicesProvider, type ChatEvent, type ChatServices } from '@pactor-app/chat';
import { DataTable, type DataTableColumn, type DataTableRow, type DataTableTagTone } from '@pactor-pro/components';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';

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
  const [activeTab, setActiveTab] = useState<'today' | 'mine' | 'review'>('today');
  const [searchText, setSearchText] = useState('');
  const [quickTitle, setQuickTitle] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [activePlan, setActivePlan] = useState<ActivePlan | null>(null);
  const [editingPlan, setEditingPlan] = useState(false);

  const quickInputWrapRef = useRef<HTMLDivElement>(null);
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

  const focusQuickInput = () => {
    quickInputWrapRef.current?.querySelector('input')?.focus();
  };

  const quickCreate = async () => {
    const title = quickTitle.trim();
    if (!title) {
      showError('请输入一句任务标题');
      focusQuickInput();
      return;
    }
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
    const nextIds = new Set(nextDraft.map((r) => String(r.id)));
    const removed = prevTasks.filter((t) => !nextIds.has(t.id));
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

      for (const row of removed) {
        const res = await fetcher(`/api/v1/tasks/${encodeURIComponent(row.id)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedVersion: row.version }),
        });
        await parseJson(res);
        changedCount += 1;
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

  const scopeProjectOptions = [
    { label: '全部工作空间', value: ALL_PROJECTS_VALUE },
    ...projects.map((p) => ({ label: p.name, value: p.id })),
  ];

  return (
    <div data-testid="workspace-workbench" style={{ display: 'grid', gap: 16, minWidth: 0, width: '100%' }}>
      {(error || notice) && (
        <Flex direction="vertical" gap={6}>
          {error && <Alert message={error} variant="error" showIcon />}
          {notice && <div role="status"><Text size="small" type="secondary">{notice}</Text></div>}
        </Flex>
      )}

      <Card>
        <Flex gap={12} align="center" justify="space-between" wrap>
          <Flex gap={10} align="center" wrap>
            <Text strong>工作空间</Text>
            <label htmlFor="workspace-project-scope">
              <Text size="small" type="secondary">项目范围</Text>
            </label>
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
              style={{ width: 210 }}
            />
            {selectedProject ? (
              <Tag text={selectedProject.name} color="info" />
            ) : (
              <Tag text="当前空间" color="default" />
            )}
            <Text size="small" type="secondary">{`当前范围项目：${selectedProject ? selectedProject.name : scopeName}`}</Text>
          </Flex>

          <Flex gap={10} align="center" wrap style={{ flex: '1 1 300px', justifyContent: 'flex-end' }}>
            <div style={{ flex: '1 1 200px', maxWidth: 360, minWidth: 160 }}>
              <Input search ariaLabel="搜索快捷命令" placeholder="搜索 / 快捷命令" value={searchText} onChange={setSearchText} size="small" />
            </div>
            <span data-testid="top-quick-new">
              <Button text="+ 新建任务" variant="primary" size="small" onClick={focusQuickInput} />
            </span>
            <Button text="用户设置" size="small" onClick={() => navigate('/profile')} />
          </Flex>
        </Flex>
        <Separator style={{ margin: '12px 0 8px' }} />
        <Flex gap={4} align="center" wrap>
          <Button text="消息中心" size="small" variant="text" onClick={() => navigate('/messages')} />
          <Button text="成员" size="small" variant="text" onClick={() => navigate('/members')} />
          <Button text="保存视图" size="small" variant="text" onClick={() => navigate('/tasks/board')} />
          <Button text="设置" size="small" variant="text" onClick={() => navigate('/tasks/settings')} />
        </Flex>
      </Card>

      <div className="workspace-main-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 16, alignItems: 'start' }}>
        <div data-testid="workspace-main" style={{ display: 'grid', gap: 12, minWidth: 0 }}>
          <Card title="今日工作 / 我的任务 / 待审核">
            <Flex direction="vertical" gap={12} style={{ marginTop: 8, minWidth: 0 }}>
              <Flex gap={8} align="center" justify="space-between" wrap>
                <Segmented
                  options={[
                    { label: '今日工作', value: 'today' },
                    { label: '我的任务', value: 'mine' },
                    { label: '待审核', value: 'review' },
                  ]}
                  value={activeTab}
                  onChange={(v) => setActiveTab(String(v) as 'today' | 'mine' | 'review')}
                />
                <Button text="+ 新建" size="small" onClick={focusQuickInput} />
              </Flex>

              <div ref={quickInputWrapRef} style={{ display: 'grid', gap: 4 }}>
                <Flex gap={8} align="center" wrap>
                  <div style={{ flex: '1 1 220px', minWidth: 180 }}>
                    <Input ariaLabel="快捷新建任务标题" placeholder="输入一句任务标题，回车创建（默认继承当前项目）" value={quickTitle} onChange={setQuickTitle} onSearch={() => void quickCreate()} size="small" />
                  </div>
                  <Button text="创建" size="small" variant="primary" onClick={() => void quickCreate()} disabled={busy} />
                </Flex>
                <Text size="small" type="secondary">{`默认继承当前项目：${targetProjectName} · 表格内点击「编辑」可直接修改，也可筛选、排序与导出`}</Text>
              </div>

              <div data-testid="workspace-task-table" style={{ minWidth: 0 }}>
                <DataTable
                  title={selectedProject ? `${selectedProject.name} · 任务` : '任务列表'}
                  columns={TABLE_COLUMNS}
                  rows={tableRows}
                  tagTones={STATUS_TAG_TONES}
                  editable
                  paginate={false}
                  exportable
                  exportFileName="工作台任务"
                  emptyState={{
                    title: '当前范围暂无符合条件的任务',
                    description: '可调整上方视图或在上方输入一句标题新建任务',
                    actionLabel: '新建任务',
                  }}
                  onEmptyAction={focusQuickInput}
                  onRowsChange={(next) => void handleTableRowsChange(next)}
                />
              </div>
            </Flex>
          </Card>

          <Card title="项目进度 / 风险摘要">
            <Flex direction="vertical" gap={12} style={{ marginTop: 8 }}>
              <Flex gap={20} align="center" wrap>
                <Statistic title="里程碑" value={milestones.length} />
                <Statistic title="有效任务" value={riskStats.total} />
                <Statistic title="已完成" value={riskStats.done} />
                <Tag text={`待审核 ${riskStats.review}`} color={riskStats.review > 0 ? 'info' : 'default'} />
                <Tag text={`阻塞 ${riskStats.blocked}`} color={riskStats.blocked > 0 ? 'error' : 'default'} />
              </Flex>
              <Progress value={riskStats.total > 0 ? Math.round((riskStats.done / riskStats.total) * 100) : 0} />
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

        <div
          data-testid="workspace-ai-chat"
          style={{ border: '1px solid var(--border, #e5e5e5)', borderRadius: 10, background: 'var(--card, #fff)', overflow: 'hidden', height: 700, minWidth: 0 }}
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

      <style>{`
        @media (max-width: 1080px) {
          .workspace-main-grid { grid-template-columns: minmax(0, 1fr) !important; }
        }
      `}</style>
    </div>
  );
}
