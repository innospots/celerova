'use client';

import { Badge, Button, Card, Checkbox, Empty, Input, Segmented, Tag } from '@pactor-app/ui/components';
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

const CATEGORY_LABELS: Record<string, string> = {
  todo: '待处理',
  active: '进行中',
  waiting: '待反馈',
  review: '待审核',
  blocked: '阻塞',
  done: '已完成',
  canceled: '已取消',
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

export function MilestonesView(props?: { fetcher?: FieldsFetcher }) {
  const fetcher = props?.fetcher ?? defaultFetcher;

  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [members, setMembers] = useState<Array<{ id: string; name: string }>>([]);
  const [milestones, setMilestones] = useState<MilestoneItem[]>([]);
  const [filterProjectId, setFilterProjectId] = useState('');
  const [filterLifecycle, setFilterLifecycle] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [listError, setListError] = useState('');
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

  const loadMilestones = useCallback(async () => {
    const params = new URLSearchParams();
    if (filterProjectId) params.set('projectId', filterProjectId);
    if (includeArchived) params.set('includeArchived', 'true');
    try {
      const body = await fetcher(`/api/v1/milestones?${params.toString()}`).then(readJson);
      const list = Array.isArray(body.milestones) ? (body.milestones as MilestoneItem[]) : [];
      setMilestones(list);
      setListError('');
      if (selectedRef.current) {
        const fresh = list.find((m) => m.id === selectedRef.current!.id);
        if (fresh) setSelected(fresh);
      }
      return list;
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
      return [];
    }
  }, [fetcher, filterProjectId, includeArchived, setSelected]);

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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
      if (body.milestone) setSelected(body.milestone as MilestoneItem);
      await loadDetailTasks(cur.id, categoryFilter);
      await loadMilestones();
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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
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
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? res.status));
      if (body.milestone) setSelected(body.milestone as MilestoneItem);
      await refreshCurrent();
      setNotice('已移出关联（任务未删除）');
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    }
  };

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? id;
  const filteredMilestones = filterLifecycle ? milestones.filter((m) => m.lifecycle === filterLifecycle) : milestones;
  const memberIds = new Set(memberTasks.map((t) => t.id));
  const candidates = projectCandidates.filter((t) => !memberIds.has(t.id));

  return (
    <div data-testid="milestones-view" style={{ display: 'grid', gap: 16 }}>
      <Card
        title="里程碑"
        description="独立阶段目标与验收机制：显式归集项目内任务，进度按有效任务口径计算，健康度与生命周期独立。"
        extra={
          <span data-testid="open-create-milestone">
            <Button text="新建里程碑" variant="primary" onClick={() => setCreateOpen((v) => !v)} />
          </span>
        }
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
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
          </div>

          {notice && <div role="status" style={{ fontSize: 13 }}>{notice}</div>}
          {listError && <div role="alert">{listError}</div>}

          {filteredMilestones.length === 0 ? (
            <Empty title="暂无符合条件的里程碑" description="可点击右上角新建里程碑。" />
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {filteredMilestones.map((m) => (
                <div
                  key={m.id}
                  data-milestone-row={m.id}
                  style={{
                    border: selected?.id === m.id ? '2px solid var(--primary)' : '1px solid var(--border)',
                    borderRadius: 10, padding: 12, display: 'grid', gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <Button text={m.title} variant="link" onClick={() => openDetail(m)} />
                      <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{projectName(m.projectId)}</span>
                      <Badge text={LIFECYCLE_LABELS[m.lifecycle] ?? m.lifecycle} variant="outline" />
                      <Badge
                        text={`健康度：${HEALTH_LABELS[m.health.level] ?? m.health.level}`}
                        variant={(HEALTH_BADGE_VARIANT[m.health.level] ?? 'default') as 'default' | 'secondary' | 'outline' | 'destructive'}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Button
                        text="编辑"
                        onClick={() => {
                          openDetail(m);
                          setEditOpen(true);
                          setEditTitle(m.title);
                          setEditTargetDay(m.targetDay ?? '');
                        }}
                      />
                      {!m.archivedAt && <Button text="归档" onClick={() => void handleArchive(m)} />}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: 'var(--muted-foreground)' }}>
                    <span>目标日期：{m.targetDay ?? '未设置'}</span>
                    <span>
                      {m.summary.completionRate === null
                        ? `暂无任务（${m.summary.completedCount}/${m.summary.effectiveTotal}）`
                        : `进度 ${Math.round(m.summary.completionRate * 100)}% · ${m.summary.completedCount}/${m.summary.effectiveTotal}`}
                    </span>
                    <span>逾期任务：{m.summary.overdueCount}</span>
                    <span>阻塞：{m.summary.byCategory.blocked ?? 0}</span>
                    {m.summary.unexemptedCanceledCount > 0 && <span>未豁免取消：{m.summary.unexemptedCanceledCount}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {createOpen && (
        <Card title="新建里程碑">
          <div style={{ display: 'grid', gap: 12 }} data-testid="create-milestone-panel">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
              <label style={{ display: 'grid', gap: 4 }}>
                里程碑名称 *
                <Input ariaLabel="里程碑名称" value={cTitle} onChange={setCTitle} placeholder="如 V1.2 发布" />
              </label>
              <div style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: 13 }}>目标日期（可选，YYYY-MM-DD）</span>
                <Input ariaLabel="里程碑目标日期" value={cTargetDay} onChange={setCTargetDay} placeholder="YYYY-MM-DD" />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13 }}>所属项目</span>
              <Segmented
                options={projects.length === 0 ? [{ label: '默认项目', value: 'proj-default' }] : projects.map((p) => ({ label: p.name, value: p.id }))}
                value={cProjectId}
                onChange={(v) => setCProjectId(String(v))}
              />
              <span style={{ fontSize: 13 }}>负责人</span>
              <Segmented
                options={[{ label: '默认为我', value: '' }, ...members.map((m) => ({ label: m.name, value: m.id }))]}
                value={cOwnerId}
                onChange={(v) => setCOwnerId(String(v))}
              />
              <span style={{ fontSize: 13 }}>验收方式</span>
              <Segmented
                options={[{ label: '人工确认达成', value: 'manual' }, { label: '自动达成', value: 'auto' }]}
                value={cMode}
                onChange={(v) => setCMode(v as 'manual' | 'auto')}
              />
            </div>
            <label style={{ display: 'grid', gap: 4 }}>
              目标说明（可选）
              <Input ariaLabel="里程碑目标说明" value={cGoal} onChange={setCGoal} />
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              验收标准（可选）
              <Input ariaLabel="里程碑验收标准" value={cCriteria} onChange={setCCriteria} />
            </label>
            {createError && <div role="alert">{createError}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <Button text="创建里程碑" variant="primary" onClick={() => void handleCreate()} />
              <Button text="取消" onClick={() => setCreateOpen(false)} />
            </div>
          </div>
        </Card>
      )}

      {selected && (
        <div data-testid="milestone-detail">
        <Card
          title={selected.title}
          extra={
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Badge text={LIFECYCLE_LABELS[selected.lifecycle] ?? selected.lifecycle} variant="default" />
              <Badge text={`健康度：${HEALTH_LABELS[selected.health.level] ?? selected.health.level}`} variant="outline" />
              <Button text="关闭详情" onClick={() => setSelected(null)} />
            </div>
          }
        >
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--muted-foreground)', display: 'grid', gap: 4 }}>
              <div>所属项目：{projectName(selected.projectId)} · 目标日期：{selected.targetDay ?? '未设置'} · 验收版本：{selected.acceptanceVersion ?? 1}</div>
              {selected.goal && <div>目标：{selected.goal}</div>}
              {selected.acceptanceCriteria && <div>验收标准：{selected.acceptanceCriteria}</div>}
              {selected.health.reasons.length > 0 && <div>健康度依据：{selected.health.reasons.join('、')}</div>}
              {selected.acceptanceSnapshot && (
                <div data-testid="acceptance-snapshot-info">
                  验收快照：第 {selected.acceptanceVersion ?? 1} 次验收冻结 {selected.acceptanceSnapshot.taskIds?.length ?? 0} 项任务（{selected.acceptanceSnapshot.achievedAt}）
                </div>
              )}
            </div>

            {detailError && <div role="alert">{detailError}</div>}

            {!selected.archivedAt && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {nextTransitions(selected.lifecycle).map((t) => (
                  <Button key={t.next} text={t.label} variant={t.next === 'achieved' ? 'primary' : 'default'} onClick={() => void runLifecycleChange(t.next)} />
                ))}
                <Button
                  text="编辑信息"
                  onClick={() => {
                    setEditOpen((v) => !v);
                    setEditTitle(selected.title);
                    setEditTargetDay(selected.targetDay ?? '');
                  }}
                />
              </div>
            )}

            {editOpen && !selected.archivedAt && (
              <div style={{ border: '1px dashed var(--border)', padding: 12, borderRadius: 8, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  标题
                  <Input ariaLabel="编辑里程碑标题" value={editTitle} onChange={setEditTitle} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  目标日期
                  <Input ariaLabel="编辑里程碑目标日期" value={editTargetDay} onChange={setEditTargetDay} placeholder="YYYY-MM-DD" />
                </label>
                <Button text="保存里程碑修改" variant="primary" onClick={() => void handleSaveEdit()} />
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
              <Button
                text={`全部 ${selected.summary.effectiveTotal}`}
                variant={categoryFilter === '' ? 'primary' : 'default'}
                size="small"
                onClick={() => { setCategoryFilter(''); void loadDetailTasks(selected.id, ''); }}
              />
              {Object.keys(CATEGORY_LABELS).map((cat) => (
                <Button
                  key={cat}
                  text={`${CATEGORY_LABELS[cat]} ${selected.summary.byCategory[cat] ?? 0}`}
                  variant={categoryFilter === cat ? 'primary' : 'default'}
                  size="small"
                  onClick={() => { setCategoryFilter(cat); void loadDetailTasks(selected.id, cat); }}
                />
              ))}
              <span style={{ marginLeft: 8 }}>
                完成率：{selected.summary.completionRate === null ? '暂无任务' : `${Math.round(selected.summary.completionRate * 100)}%`}
              </span>
              <span>逾期：{selected.summary.overdueCount}</span>
              <span>未排期：{selected.summary.unscheduledCount}</span>
              <span>未估算工作量：{selected.summary.unestimatedCount}</span>
            </div>

            <div style={{ display: 'grid', gap: 6 }}>
              {displayTasks.length === 0 ? (
                <Empty title="当前筛选下暂无成员任务" />
              ) : (
                displayTasks.map((t) => (
                  <div key={t.id} data-milestone-task={t.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--muted-foreground)' }}>{t.code ?? t.id}</span>
                        <strong>{t.title}</strong>
                        <Badge text={CATEGORY_LABELS[t.statusCategory] ?? t.statusCategory} variant="outline" />
                        {t.milestoneLink?.relationRole === 'primary' && <Badge text="主归属" variant="default" />}
                        {t.milestoneLink && !t.milestoneLink.required && <Tag text="可选" />}
                        {t.milestoneLink?.exempted && <Badge text={`已豁免（${t.milestoneLink.exemptReason}）`} variant="secondary" />}
                        <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>截止：{t.dueDate ?? '未排期'}</span>
                      </div>
                      {!selected.archivedAt && selected.lifecycle !== 'achieved' && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {t.milestoneLink?.relationRole !== 'primary' && (
                            <Button text="设为主归属" size="small" onClick={() => void handleLinkPatch(t.id, { primary: true })} />
                          )}
                          {t.statusCategory === 'canceled' && !t.milestoneLink?.exempted && (
                            <Button text="豁免" size="small" onClick={() => { setExemptTargetId(t.id); setExemptReason(''); }} />
                          )}
                          <Button text="移出" size="small" onClick={() => void handleRemoveTask(t.id)} />
                        </div>
                      )}
                    </div>
                    {exemptTargetId === t.id && (
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <Input ariaLabel={`豁免原因 ${t.title}`} value={exemptReason} placeholder="填写豁免原因" onChange={setExemptReason} />
                        <Button text="确认豁免" variant="primary" size="small" onClick={() => { void handleLinkPatch(t.id, { exempted: true, exemptReason }).then(() => setExemptTargetId(null)); }} />
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {!selected.archivedAt && selected.lifecycle !== 'achieved' && (
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 12, display: 'grid', gap: 12 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Input ariaLabel="里程碑内新建任务标题" value={quickTitle} placeholder="输入新任务标题，创建后加入本里程碑" onChange={setQuickTitle} />
                  <Button text="快速创建并加入" variant="primary" onClick={() => void handleQuickCreate()} />
                </div>

                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>从项目已有任务加入</span>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                      <Checkbox label="设为主归属" value={addPrimary} onChange={setAddPrimary} />
                      <Button text="加入选中任务" disabled={checkedCandidates.length === 0} onClick={() => void handleAddSelectedCandidates()} />
                    </div>
                  </div>
                  {candidates.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>项目内暂无可加入的其他任务</div>
                  ) : (
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                      {candidates.map((t) => (
                        <div key={t.id} data-candidate-id={t.id}>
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
              </div>
            )}
          </div>
        </Card>
        </div>
      )}
    </div>
  );
}
