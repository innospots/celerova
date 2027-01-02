'use client';

import { Badge, Button, Card, Input, Message, Popconfirm, Segmented } from '@pactor-app/ui/components';
import { useCallback, useEffect, useState } from 'react';

import { apiPath, withQuery } from '../../shared/api/contract-path'
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils'

interface TaskBrief {
  id: string;
  code?: string | null;
  title: string;
  projectId?: string;
  statusCategory?: string;
}

interface TaskInfoBrief {
  id: string;
  version: number;
  parentId: string | null;
  projectId?: string;
}

interface RelItem {
  relationId: string;
  relationVersion: number;
  type: string;
  taskId: string;
  code?: string | null;
  title: string;
  statusCategory: string;
}

interface ChildSummary {
  totalCount: number;
  doneCount: number;
  completionRate: number | null;
}

const STATUS_LABELS: Record<string, string> = {
  todo: '待处理', active: '进行中', waiting: '待反馈', review: '待审核', blocked: '阻塞', done: '已完成', canceled: '已取消',
};

async function readBody(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  return body;
}

export function TaskRelationsPanel(props: {
  taskId: string;
  fetcher?: FieldsFetcher;
  onTaskChanged?: () => void;
  onSelectTask?: (taskId: string) => void;
}) {
  const { taskId } = props;
  if (!props.fetcher) throw new Error('TaskRelationsPanel requires the console fetcher')
  const fetcher = props.fetcher

  const [taskInfo, setTaskInfo] = useState<TaskInfoBrief | null>(null);
  const [children, setChildren] = useState<TaskBrief[]>([]);
  const [childSummary, setChildSummary] = useState<ChildSummary>({ totalCount: 0, doneCount: 0, completionRate: null });
  const [dependencies, setDependencies] = useState<RelItem[]>([]);
  const [dependents, setDependents] = useState<RelItem[]>([]);
  const [related, setRelated] = useState<RelItem[]>([]);
  const [unmetCount, setUnmetCount] = useState(0);
  const [hasHiddenDeps, setHasHiddenDeps] = useState(false);

  const [candidates, setCandidates] = useState<TaskBrief[]>([]);
  const [parentSearch, setParentSearch] = useState('');
  const [addSearch, setAddSearch] = useState('');
  const [relType, setRelType] = useState<'depends_on' | 'relates_to'>('depends_on');

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async () => {
    const [tBody, cBody, rBody, allBody] = await Promise.all([
      fetcher(apiPath('celerova.task.get', { id: taskId })).then(readBody),
      fetcher(apiPath('celerova.task.list-children', { id: taskId })).then(readBody),
      fetcher(apiPath('celerova.collaboration.list-relations', { id: taskId })).then(readBody),
      fetcher(withQuery(apiPath('celerova.task.list'), { limit: 100 })).then(readBody),
    ]);
    if (tBody.task) setTaskInfo(tBody.task as TaskInfoBrief);
    setChildren(Array.isArray(cBody.items) ? (cBody.items as TaskBrief[]) : []);
    setChildSummary((cBody.summary as ChildSummary) ?? { totalCount: 0, doneCount: 0, completionRate: null });
    setDependencies(Array.isArray(rBody.dependencies) ? (rBody.dependencies as RelItem[]) : []);
    setDependents(Array.isArray(rBody.dependents) ? (rBody.dependents as RelItem[]) : []);
    setRelated(Array.isArray(rBody.related) ? (rBody.related as RelItem[]) : []);
    setUnmetCount(Number(rBody.unmetDependencyCount ?? 0));
    setHasHiddenDeps(Boolean(rBody.hasHiddenDependencies));
    const rows = Array.isArray(allBody.rows) ? (allBody.rows as TaskBrief[]) : [];
    setCandidates(rows);
  }, [fetcher, taskId]);

  useEffect(() => {
    let alive = true;
    loadAll().catch((err: unknown) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { alive = false; };
  }, [loadAll]);

  const runAction = async (fn: () => Promise<void>, msg?: string) => {
    setError('');
    setNotice('');
    try {
      await fn();
      await loadAll();
      if (msg) setNotice(msg);
      props.onTaskChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSetParent = (parentId: string | null) =>
    runAction(async () => {
      if (!taskInfo) throw new Error('任务信息尚未加载');
      await readBody(await fetcher(apiPath('celerova.task.set-parent', { id: taskId }), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parentId, expectedVersion: taskInfo.version }),
      }));
    }, '父任务已更新');

  const handleAddRelation = (targetTaskId: string) =>
    runAction(async () => {
      await readBody(await fetcher(apiPath('celerova.collaboration.create-relation', { id: taskId }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetTaskId, type: relType }),
      }));
    }, '关系已添加');

  const handleRemoveRelation = (rel: RelItem) =>
    runAction(async () => {
      await readBody(await fetcher(
        apiPath('celerova.collaboration.delete-relation', { id: taskId, relationId: rel.relationId }),
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedVersion: rel.relationVersion }),
        },
      ));
    }, '关系已移除');

  const parentLabel = taskInfo?.parentId
    ? (candidates.find((c) => c.id === taskInfo.parentId)?.title ?? taskInfo.parentId)
    : '无';

  const kw = parentSearch.trim().toLowerCase();
  const parentCandidates = candidates
    .filter((c) => c.id !== taskId && (!kw || c.title.toLowerCase().includes(kw) || (c.code ?? '').toLowerCase().includes(kw)))
    .slice(0, 6);

  const ak = addSearch.trim().toLowerCase();
  const depTargetIds = new Set(dependencies.map((d) => d.taskId));
  const addCandidates = candidates
    .filter((c) => c.id !== taskId && !(relType === 'depends_on' && depTargetIds.has(c.id)))
    .filter((c) => !ak || c.title.toLowerCase().includes(ak) || (c.code ?? '').toLowerCase().includes(ak))
    .slice(0, 6);

  return (
    <div data-testid="task-relations-panel">
      <Card title="父子与依赖关系" description="父子与依赖不成环；跨项目关联需双方可见。依赖信息用于提示，不自动阻断普通状态流转。">
        <div style={{ display: 'grid', gap: 12, marginTop: 8 }}>
          {error ? <Message content={error} variant="error" /> : null}
          {notice ? <Message content={notice} variant="success" /> : null}

          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 14 }}>
              <strong>父任务：</strong><span>{parentLabel}</span>
              {taskInfo?.parentId && <Button text="清除父任务" size="small" variant="text" className="btn-quiet btn-quiet-danger" onClick={() => void handleSetParent(null)} />}
            </div>
            <Input ariaLabel="搜索父任务" value={parentSearch} placeholder="按标题或编号搜索父任务" onChange={setParentSearch} />
            <div data-testid="parent-candidates" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {parentCandidates.map((c) => (
                <div key={c.id} data-candidate-parent={c.id}>
                  <Button text={`设为父：${c.code ?? c.id} ${c.title}`} size="small" variant="text" className="btn-quiet" onClick={() => void handleSetParent(c.id)} />
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gap: 6, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <strong style={{ fontSize: 14 }}>直接子任务（已完成 {childSummary.doneCount}/{childSummary.totalCount}）</strong>
            <div data-testid="children-list" style={{ display: 'grid', gap: 4 }}>
              {children.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>暂无子任务</span>
              ) : children.map((c) => (
                <div key={c.id} data-child-task={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Button text={`${c.code ?? c.id} · ${c.title}`} variant="link" size="small" onClick={() => props.onSelectTask?.(c.id)} />
                  <Badge text={STATUS_LABELS[c.statusCategory ?? ''] ?? c.statusCategory ?? ''} variant="outline" />
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 14 }}>依赖与关联</strong>
              {unmetCount > 0 && <Badge text={`前置未完成 ${unmetCount} 项`} variant="destructive" />}
              {hasHiddenDeps && <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>（含不可见前置依赖）</span>}
            </div>

            <div style={{ display: 'grid', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--muted-foreground)' }}>前置依赖（本任务依赖的任务）：</span>
              {dependencies.length === 0 ? (
                <span style={{ color: 'var(--muted-foreground)' }}>无前置依赖</span>
              ) : dependencies.map((d) => (
                <div key={d.relationId} data-relation-id={d.relationId} className="row-reveal-host" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span>{d.title}</span>
                  <Badge text={STATUS_LABELS[d.statusCategory] ?? d.statusCategory} variant="outline" />
                  <Popconfirm
                    title="确认移除该关联关系？"
                    description="仅解除任务间的关联关系，不会删除任务本身。"
                    confirmText="移除"
                    cancelText="取消"
                    danger
                    onConfirm={() => void handleRemoveRelation(d)}
                  >
                    <Button text="移除关系" size="small" variant="text" className="btn-quiet btn-quiet-danger row-reveal-actions" />
                  </Popconfirm>
                </div>
              ))}
            </div>

            <div style={{ fontSize: 12 }}>
              <div style={{ color: 'var(--muted-foreground)' }}>被依赖（依赖本任务的任务）：</div>
              {dependents.length === 0 ? (
                <span style={{ color: 'var(--muted-foreground)' }}>无</span>
              ) : dependents.map((d) => (
                <div key={d.relationId} style={{ padding: '2px 0' }}>{d.title} <Badge text={STATUS_LABELS[d.statusCategory] ?? d.statusCategory} variant="outline" /></div>
              ))}
            </div>

            <div style={{ fontSize: 12 }}>
              <div style={{ color: 'var(--muted-foreground)' }}>关联引用：</div>
              {related.length === 0 ? (
                <span style={{ color: 'var(--muted-foreground)' }}>无</span>
              ) : related.map((d) => (
                <div key={d.relationId} style={{ padding: '2px 0' }}>{d.title}</div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <div data-testid="rel-type-segmented">
                <Segmented
                  options={[{ label: '前置依赖', value: 'depends_on' }, { label: '关联引用', value: 'relates_to' }]}
                  value={relType}
                  onChange={(v) => setRelType(v as 'depends_on' | 'relates_to')}
                />
              </div>
              <Input ariaLabel="搜索关联任务" value={addSearch} placeholder="搜索目标任务标题或编号" onChange={setAddSearch} />
            </div>
            <div data-testid="relation-candidates" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {addCandidates.map((c) => (
                <div key={c.id} data-add-relation-candidate={c.id}>
                  <Button text={`添加 ${c.title}`} size="small" variant="text" className="btn-quiet" onClick={() => void handleAddRelation(c.id)} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
