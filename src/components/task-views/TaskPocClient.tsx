'use client';

import { SlotOutlet } from '@pactor-app/blocks';
import { DataGrid, Kanban, ProgressBreakdownCard, type DataGridColumn } from '@pactor-pro/components';
import { setLicenseKey } from '@pactor-pro/license';
import { ProI18nProvider } from '@pactor-pro/i18n';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'react-dom';

import {
  createKanbanOnItemChange,
  createTaskDataSource,
  dataGridRequestToQuerySpec,
  rowToTaskViewModel,
  taskToKanbanCard,
  type FilterAstNode,
  type ProgressSummary,
  type TaskViewModel,
} from '@celerova/task-core';

const GRID_COLUMNS: DataGridColumn[] = [
  { key: 'title', label: '标题', type: 'text' },
  { key: 'statusCategory', label: '状态类别', type: 'text' },
  { key: 'priority', label: '优先级', type: 'text' },
  { key: 'estimate', label: '工作量', type: 'number', aggregate: 'sum' },
];

const CATEGORY_LABELS: Record<string, string> = {
  todo: '待办',
  active: '进行中',
  waiting: '等待',
  review: '评审',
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

function MiniExtCard({ label, readOnly }: { label?: string; readOnly?: boolean }) {
  return <div style={{ padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>{label ?? 'extension'} (readOnly: {String(Boolean(readOnly))})</div>;
}

const EXT_COMPONENTS = {
  has: (name: string) => name === 'ext.miniCard',
  get: (name: string) => (name === 'ext.miniCard' ? MiniExtCard : undefined),
};

export function TaskPocClient(props: { licenseKey?: string }) {
  use(browser('PoC Kanban and Pro views render browser-side with live task data'));

  useEffect(() => {
    if (props.licenseKey) setLicenseKey(props.licenseKey);
  }, [props.licenseKey]);

  const [savedQuery, setSavedQuery] = useState<'all' | 'mine'>('all');
  const extraFilter = useMemo<FilterAstNode | undefined>(
    () => (savedQuery === 'mine' ? { kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' } : undefined),
    [savedQuery],
  );

  const [tasks, setTasks] = useState<TaskViewModel[]>([]);
  const [summary, setSummary] = useState<ProgressSummary | null>(null);
  const [notice, setNotice] = useState('');
  const versionsRef = useRef(new Map<string, number>());

  const reload = useCallback(async () => {
    const spec = dataGridRequestToQuerySpec(
      { start: 0, end: 200, sort: [], filters: {}, search: '', signal: new AbortController().signal },
      extraFilter,
    );
    const res = await fetch('/api/tasks/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(spec),
    });
    if (!res.ok) {
      setNotice(`查询失败: ${res.status}`);
      return;
    }
    const body = (await res.json()) as { rows: Array<Record<string, unknown>>; summary?: ProgressSummary };
    const models = body.rows.map(rowToTaskViewModel);
    const vMap = new Map<string, number>();
    for (const m of models) vMap.set(m.id, m.version);
    versionsRef.current = vMap;
    setTasks(models);
    setSummary(body.summary ?? null);
  }, [extraFilter]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  const onKanbanItemChange = useMemo(() => {
    const base = createKanbanOnItemChange({
      getExpectedVersion: (itemId) => versionsRef.current.get(itemId) ?? 1,
    });
    return async (event: Parameters<typeof base>[0]) => {
      try {
        await base(event);
        setNotice('');
      } catch (err) {
        setNotice(`状态命令被拒绝，已回滚卡片：${err instanceof Error ? err.message : String(err)}`);
        throw err;
      } finally {
        await reloadRef.current();
      }
    };
  }, []);

  const dataSource = useMemo(() => createTaskDataSource({ extraFilter }), [extraFilter]);

  const kanbanColumns = useMemo(() => {
    const cats = ['todo', 'active', 'review', 'done'];
    return cats.map((c) => ({ id: c, name: CATEGORY_LABELS[c] ?? c }));
  }, []);

  const kanbanCards = useMemo(() => tasks.map((t) => taskToKanbanCard(t)), [tasks]);

  const segments = useMemo(() => {
    if (!summary) return [];
    return Object.entries(summary.segments).map(([key, count]) => ({
      key,
      label: CATEGORY_LABELS[key] ?? key,
      count,
      colorToken: CATEGORY_COLORS[key] ?? 'gray',
    }));
  }, [summary]);

  return (
    <ProI18nProvider locale="zh-CN">
      <main style={{ padding: 20, display: 'grid', gap: 16 }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>任务平台 P0 双视图闭环（共享服务端授权集）</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => setSavedQuery('all')} disabled={savedQuery === 'all'}>全部任务 SavedQuery</button>
            <button type="button" onClick={() => setSavedQuery('mine')} disabled={savedQuery === 'mine'}>我的任务（currentUser）SavedQuery</button>
          </div>
        </header>

        {notice && <div role="status" style={{ padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>{notice}</div>}

        <ProgressBreakdownCard
          title="当前授权集进度"
          scopeNotice="由服务端聚合服务按同一 filter 计算，canceled 不计分母"
          totalLabel={summary ? `共 ${summary.total} 项有效任务` : '加载中'}
          completionRate={summary?.completionRate ?? null}
          segments={segments}
          metrics={[
            { key: 'loadedCards', label: '看板已加载卡片', value: tasks.length },
          ]}
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: 16 }}>
          <section>
            <h2>DataGrid（服务端分页/排序/汇总）</h2>
            <DataGrid key={savedQuery} columns={GRID_COLUMNS} dataSource={dataSource} locale="zh-CN" maxHeight={420} />
          </section>
          <section>
            <h2>Kanban（单卡命令 + 409/422 回滚）</h2>
            <Kanban
              columns={kanbanColumns}
              cards={kanbanCards}
              onItemChange={onKanbanItemChange}
              editorMode="external"
            />
          </section>
        </div>

        <section>
          <h3>固定详情插槽演示（SlotOutlet 白名单与只读回退）</h3>
          <SlotOutlet
            slot="detail.sidebar.afterProperties"
            context={{ scope: savedQuery }}
            components={EXT_COMPONENTS}
            contributions={[
              { componentId: 'ext.miniCard', order: 1, binding: { label: '已装载扩展卡片' } },
              { componentId: 'ext.uninstalledPlugin', order: 2, binding: { note: '插件未装载时的只读说明' }, readOnly: true },
            ]}
          />
        </section>
      </main>
    </ProI18nProvider>
  );
}
