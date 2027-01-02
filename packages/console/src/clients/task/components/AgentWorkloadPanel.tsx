'use client';

import { Badge, Button, Card, Message, Segmented, Statistic } from '@pactor-app/ui/components';
import { useCallback, useEffect, useState } from 'react';

import { apiPath, withQuery } from '../../shared/api/contract-path'
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils'

interface WorkloadRun {
  id: string;
  agentProfileId: string;
  botName?: string;
  taskId: string;
  taskTitle: string;
  status: string;
  attempt: number;
  maxAttempts: number;
  version: number;
  progress?: number | null;
  lastMessage?: string;
  hasLease: boolean;
  leaseValid: boolean;
}

interface WorkloadSummary {
  runningCount: number;
  queuedCount: number;
  waitingCount: number;
  lostCount: number;
  failedCount: number;
  activeCount: number;
  onlineBots: number;
  enabledBots: number;
  totalBots: number;
}

interface BotLoad {
  profileId: string;
  displayName: string;
  online: boolean;
  enabled: boolean;
  queuedCount: number;
  runningCount: number;
  waitingCount: number;
  activeCount: number;
}

type FilterKey = 'active' | 'running' | 'waiting' | 'exception' | 'all';

const STATUS_TEXT: Record<string, string> = {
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

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  queued: 'secondary',
  running: 'default',
  waiting_input: 'outline',
  waiting_approval: 'outline',
  paused: 'outline',
  succeeded: 'default',
  failed: 'destructive',
  canceled: 'secondary',
  lost: 'destructive',
};

const ACTIVE_STATUSES = ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused'];

function isWaitingStatus(s: string) {
  return s === 'waiting_input' || s === 'waiting_approval' || s === 'paused';
}

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  return body;
}

export function AgentWorkloadPanel(props: {
  fetcher?: FieldsFetcher;
  onOpenTask?: (taskId: string) => void;
}) {
  if (!props.fetcher) throw new Error('AgentWorkloadPanel requires the console fetcher')
  const fetcher = props.fetcher
  const [runs, setRuns] = useState<WorkloadRun[]>([]);
  const [summary, setSummary] = useState<WorkloadSummary | null>(null);
  const [botLoad, setBotLoad] = useState<BotLoad[]>([]);
  const [filter, setFilter] = useState<FilterKey>('active');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await fetcher(withQuery(apiPath('celerova.run.list'), { view: 'all' }))
    const body = await parseJson(res);
    setRuns(Array.isArray(body.runs) ? (body.runs as WorkloadRun[]) : []);
    setSummary((body.summary as WorkloadSummary) ?? null);
    setBotLoad(Array.isArray(body.botLoad) ? (body.botLoad as BotLoad[]) : []);
  }, [fetcher]);

  useEffect(() => {
    loadData().catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [loadData]);

  const handleRefresh = async () => {
    setBusy(true);
    setError(null);
    try {
      await loadData();
      setNotice('负载数据已刷新');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTakeover = async (r: WorkloadRun) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetcher(apiPath('celerova.run.control', { id: r.id }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'takeover', expectedVersion: r.version }),
      });
      await parseJson(res);
      await loadData();
      setNotice('已接管并撤销该执行租约');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const filtered = runs.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'running') return r.status === 'running';
    if (filter === 'waiting') return isWaitingStatus(r.status);
    if (filter === 'exception') return r.status === 'lost' || r.status === 'failed';
    return ACTIVE_STATUSES.includes(r.status);
  });

  return (
    <Card title="Agent 正在执行" description="按 Bot 维度汇总当前执行负载与等待人工状态；Run 与任务业务状态分离，可一键接管异常执行。">
      <div style={{ display: 'grid', gap: 14, marginTop: 8 }}>
        {error ? <Message content={error} variant="error" /> : null}
        {notice ? <Message content={notice} variant="success" /> : null}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
          <div data-metric="runningCount" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
            <Statistic title="运行中" value={summary?.runningCount ?? 0} />
          </div>
          <div data-metric="queuedCount" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
            <Statistic title="排队中" value={summary?.queuedCount ?? 0} />
          </div>
          <div data-metric="waitingCount" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
            <Statistic title="等待人工" value={summary?.waitingCount ?? 0} />
          </div>
          <div data-metric="lostCount" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
            <Statistic title="失联" value={summary?.lostCount ?? 0} />
          </div>
          <div data-metric="failedCount" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
            <Statistic title="失败" value={summary?.failedCount ?? 0} />
          </div>
          <div data-metric="onlineBots" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
            <Statistic title="在线 / 启用 Bot" value={`${summary?.onlineBots ?? 0}/${summary?.enabledBots ?? 0}`} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div data-testid="agent-workload-segmented">
            <Segmented
              options={[
                { label: '活跃执行', value: 'active' },
                { label: '正在运行', value: 'running' },
                { label: '等待人工', value: 'waiting' },
                { label: '异常失败失联', value: 'exception' },
                { label: '全部记录', value: 'all' },
              ]}
              value={filter}
              onChange={(v) => setFilter(String(v) as FilterKey)}
            />
          </div>
          <Button text="刷新负载" size="small" variant="text" className="btn-quiet" onClick={() => void handleRefresh()} disabled={busy} />
        </div>

        {botLoad.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {botLoad.map((b) => (
              <div
                key={b.profileId}
                data-bot-load={b.profileId}
                style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}
              >
                <strong>{b.displayName}</strong>
                <Badge text={b.online ? '在线' : '离线'} variant={b.online ? 'default' : 'outline'} />
                <span style={{ opacity: 0.8 }}>运行 {b.runningCount} · 等待 {b.waitingCount} · 排队 {b.queuedCount}</span>
              </div>
            ))}
          </div>
        )}

        {filtered.length === 0 ? (
          <div style={{ fontSize: 14, opacity: 0.75 }}>当前分类下没有执行 Run</div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {filtered.map((r) => (
              <div
                key={r.id}
                data-workload-run={r.id}
                style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'grid', gap: 6 }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Badge text={STATUS_TEXT[r.status] ?? r.status} variant={STATUS_VARIANT[r.status] ?? 'outline'} />
                  <Button text={r.taskTitle} variant="link" size="small" onClick={() => props.onOpenTask?.(r.taskId)} />
                  <span style={{ fontSize: 12, opacity: 0.8 }}>{r.botName ?? r.agentProfileId} · attempt {r.attempt}/{r.maxAttempts}</span>
                  {r.hasLease && <Badge text={r.leaseValid ? '租约有效' : '租约过期'} tone={r.leaseValid ? 'info' : 'warning'}  />}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  {r.progress !== null && r.progress !== undefined && <span style={{ fontSize: 12 }}>进度 {r.progress}%</span>}
                  {r.lastMessage && <span style={{ fontSize: 12, opacity: 0.85 }}>{r.lastMessage}</span>}
                  {ACTIVE_STATUSES.includes(r.status) && (
                    <Button text="接管" size="small" variant="text" className="btn-quiet" onClick={() => void handleTakeover(r)} disabled={busy} />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
