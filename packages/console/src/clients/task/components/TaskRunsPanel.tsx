'use client';

import { Badge, Button, Card, Checkbox, Input, Message, Popconfirm, Segmented, Text } from '@pactor-app/ui/components';
import { useCallback, useEffect, useState } from 'react';

import { apiPath } from '../../shared/api/contract-path'
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils'

interface ProfileItem {
  id: string;
  principalId: string;
  displayName: string;
  adapter: string;
  enabled: boolean;
  online: boolean;
  controlCaps?: { pause?: boolean; resume?: boolean; cancel?: boolean };
}

interface RunItem {
  id: string;
  agentProfileId: string;
  botName?: string;
  status: string;
  attempt: number;
  maxAttempts: number;
  version: number;
  progress?: number | null;
  step?: string | null;
  lastMessage?: string;
  leaseExpiresAt?: string | null;
  hasLease: boolean;
  leaseValid: boolean;
}

interface ReviewBrief {
  id: string;
  runId?: string | null;
  status: string;
}

interface RunEventItem {
  id: string;
  attempt: number;
  type: string;
  level?: string;
  message: string;
  isStale: boolean;
  createdAt: string;
}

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
const BOT_SCOPES = ['run.claim', 'run.heartbeat', 'run.events', 'run.report'] as const;

interface BotTokenItem {
  id: string;
  tokenPrefix: string;
  scopes: string[];
  status: string;
  expiresAt?: string | null;
}

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(data.reason ?? data.error ?? `HTTP ${res.status}`));
  return data;
}

export function TaskRunsPanel(props: {
  taskId: string;
  projectId?: string;
  fetcher?: FieldsFetcher;
  onTaskChanged?: () => void;
  refreshToken?: number;
  focusRunId?: string | null;
  onClearFocusRun?: () => void;
}) {
  const { taskId } = props;
  if (!props.fetcher) throw new Error('TaskRunsPanel requires the console fetcher')
  const fetcher = props.fetcher
  const [profiles, setProfiles] = useState<ProfileItem[]>([]);
  const [runs, setRuns] = useState<RunItem[]>([]);
  const [reviews, setReviews] = useState<ReviewBrief[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('');
  const [botName, setBotName] = useState('演示执行 Bot');
  const [resolvedProjectId, setResolvedProjectId] = useState<string | undefined>(props.projectId);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showTokens, setShowTokens] = useState(false);
  const [tokens, setTokens] = useState<BotTokenItem[]>([]);
  const [tokenName, setTokenName] = useState('执行凭证');
  const [tokenScopes, setTokenScopes] = useState<Record<string, boolean>>({
    'run.claim': true, 'run.heartbeat': true, 'run.events': true, 'run.report': true,
  });
  const [issuedSecret, setIssuedSecret] = useState<string | null>(null);
  const [eventsMap, setEventsMap] = useState<Record<string, RunEventItem[]>>({});
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const loadAll = useCallback(async () => {
    const [profRes, runRes, revRes] = await Promise.all([
      fetcher(apiPath('celerova.agent.list-profiles')),
      fetcher(apiPath('celerova.run.list-task-runs', { id: taskId })),
      fetcher(apiPath('celerova.review.list-reviews', { id: taskId })).catch(() => null),
    ]);
    const profData = await parseJson(profRes);
    const runData = await parseJson(runRes);
    const revData = revRes ? await parseJson(revRes).catch(() => ({ reviews: [] })) : { reviews: [] };
    setProfiles(Array.isArray(profData.profiles) ? (profData.profiles as ProfileItem[]) : []);
    setRuns(Array.isArray(runData.runs) ? (runData.runs as RunItem[]) : []);
    setReviews(Array.isArray(revData.reviews) ? (revData.reviews as ReviewBrief[]) : []);
  }, [fetcher, taskId]);

  useEffect(() => {
    let cancelled = false;
    setEventsMap({});
    setExpandedIds({});
    Promise.all([
      loadAll(),
      !props.projectId
        ? fetcher(apiPath('celerova.task.get', { id: taskId }))
            .then(parseJson)
            .then((d) => {
              const task = d.task as { projectId?: string } | undefined;
              if (!cancelled && task?.projectId) setResolvedProjectId(task.projectId);
            })
            .catch(() => undefined)
        : Promise.resolve(),
    ]).catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : String(err));
    });
    return () => {
      cancelled = true;
    };
  }, [fetcher, loadAll, props.projectId, taskId]);

  useEffect(() => {
    if (props.projectId) setResolvedProjectId(props.projectId);
  }, [props.projectId]);

  const loadTokens = useCallback(async (profileId: string) => {
    if (!profileId) { setTokens([]); return; }
    const res = await fetcher(apiPath('celerova.agent.list-tokens', { id: profileId }))
    const data = await parseJson(res);
    setTokens(Array.isArray(data.tokens) ? (data.tokens as BotTokenItem[]) : []);
  }, [fetcher]);

  const effectiveProfileId = selectedProfileId || profiles.find((p) => p.enabled)?.id || profiles[0]?.id || '';

  useEffect(() => {
    if (!showTokens || !effectiveProfileId) return;
    loadTokens(effectiveProfileId).catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [showTokens, effectiveProfileId, loadTokens]);

  useEffect(() => {
    setIssuedSecret(null);
  }, [effectiveProfileId, showTokens]);

  const isFirstRefresh = props.refreshToken === undefined || props.refreshToken === 0;
  useEffect(() => {
    if (isFirstRefresh) return;
    loadAll().catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [loadAll, props.refreshToken, isFirstRefresh]);


  async function postJson(url: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return parseJson(res);
  }

  async function runAction(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const handleRegisterBot = () => runAction(async () => {
    const trimmed = botName.trim() || '演示执行 Bot';
    const data = await postJson(apiPath('celerova.agent.create-profile'), {
      name: trimmed,
      ...(resolvedProjectId ? { projectIds: [resolvedProjectId] } : {}),
    });
    const profile = data.profile as ProfileItem | undefined;
    if (profile?.id) setSelectedProfileId(profile.id);
    await loadAll();
    setNotice('Bot 已注册并加入项目');
  });

  const handleCreateRun = () => runAction(async () => {
    if (!effectiveProfileId) throw new Error('请先注册或选择执行 Bot');
    await postJson(apiPath('celerova.run.start-task-run', { id: taskId }), { profileId: effectiveProfileId });
    await loadAll();
    setNotice('Run 已创建排队');
  });

  const handleClaimNextRun = () => runAction(async () => {
    if (!effectiveProfileId) throw new Error('请先注册或选择执行 Bot');
    const data = await postJson(apiPath('celerova.run.claim-agent-run'), { profileId: effectiveProfileId });
    await loadAll();
    setNotice(data.claimed ? '已拉取领取下一个 Run（进入运行中）' : '当前没有可领取的排队 Run');
  });

  const handleSimulate = (r: RunItem) => runAction(async () => {
    const claimed = await postJson(apiPath('celerova.run.claim', { id: r.id }), {});
    const leaseToken = claimed.leaseToken;
    if (typeof leaseToken !== 'string' || !leaseToken) throw new Error('领用失败：未返回执行租约凭据');
    await postJson(apiPath('celerova.run.heartbeat', { id: r.id }), { leaseToken, progress: 50, step: '模拟执行中' });
    await postJson(apiPath('celerova.run.append-event', { id: r.id }), {
      leaseToken,
      events: [{ eventId: `demo-step-${Date.now()}`, type: 'log', message: '本地模拟执行日志：步骤已完成' }],
    });
    await postJson(apiPath('celerova.run.report', { id: r.id }), {
      leaseToken,
      status: 'succeeded',
      message: '模拟执行完成，已提交结果待审核',
    });
    await loadAll();
    setNotice('模拟执行完成（任务业务状态不变，请审核交付）');
  });

  const handleSimulateDeliver = (r: RunItem) => runAction(async () => {
    const claimed = await postJson(apiPath('celerova.run.claim', { id: r.id }), {});
    const leaseToken = claimed.leaseToken;
    if (typeof leaseToken !== 'string' || !leaseToken) throw new Error('领用失败：未返回执行租约凭据');
    await postJson(apiPath('celerova.run.heartbeat', { id: r.id }), { leaseToken, progress: 50, step: '模拟生成交付物中' });
    await postJson(apiPath('celerova.run.append-event', { id: r.id }), {
      leaseToken,
      events: [{ eventId: `demo-deliver-${Date.now()}`, type: 'log', message: '本地模拟交付：产物与自检摘要已生成' }],
    });
    await postJson(apiPath('celerova.run.report', { id: r.id }), {
      leaseToken,
      status: 'succeeded',
      message: '模拟交付已提交',
      artifact: {
        title: `Bot 模拟交付（第 ${r.attempt} 次）`,
        summary: '本地模拟交付说明：产物摘要与自检结果，请审核验收',
        links: ['/tasks/board'],
      },
      submitForReview: true,
    });
    await loadAll();
    setNotice('交付已提交并送审，请审核验收');
    props.onTaskChanged?.();
  });

  const handleControl = (r: RunItem, action: 'pause' | 'resume' | 'cancel' | 'retry' | 'takeover') => runAction(async () => {
    const data = await postJson(apiPath('celerova.run.control', { id: r.id }), { action, expectedVersion: r.version });
    if (data.applied === false) {
      setNotice(String(data.message ?? '操作请求已发送，等待外部确认'));
    } else {
      setNotice(`控制命令已执行：${action}`);
    }
    await loadAll();
  });

  const handleIssueToken = () => runAction(async () => {
    if (!effectiveProfileId) throw new Error('请先选择执行 Bot');
    const scopes = BOT_SCOPES.filter((sc) => tokenScopes[sc]);
    if (scopes.length === 0) throw new Error('至少选择一个权限范围');
    const data = await postJson(apiPath('celerova.agent.create-token', { id: effectiveProfileId }), {
      name: tokenName.trim() || '执行凭证',
      scopes,
    });
    const tokenValue = typeof data.tokenValue === 'string' ? data.tokenValue : '';
    if (!tokenValue) throw new Error('Token 已创建，但响应未返回一次性明文');
    setIssuedSecret(tokenValue);
    await loadTokens(effectiveProfileId);
    setNotice('Bot 执行 Token 已签发');
  });

  const handleRevokeToken = (tokenId: string) => runAction(async () => {
    const res = await fetcher(apiPath('celerova.agent.revoke-token', { id: tokenId }), { method: 'DELETE' });
    await parseJson(res);
    await loadTokens(effectiveProfileId);
    setNotice('Bot 执行 Token 已吊销');
  });

  const handleToggleEvents = (r: RunItem) => runAction(async () => {
    if (expandedIds[r.id]) {
      setExpandedIds((prev) => ({ ...prev, [r.id]: false }));
      return;
    }
    const res = await fetcher(apiPath('celerova.run.get', { id: r.id }))
    const data = await parseJson(res);
    setEventsMap((prev) => ({ ...prev, [r.id]: Array.isArray(data.events) ? (data.events as RunEventItem[]) : [] }));
    setExpandedIds((prev) => ({ ...prev, [r.id]: true }));
  });

  useEffect(() => {
    const focusRunId = props.focusRunId;
    if (!focusRunId) return;
    let alive = true;
    fetcher(apiPath('celerova.run.get', { id: focusRunId }))
      .then(parseJson)
      .then((data) => {
        if (!alive) return;
        setEventsMap((prev) => ({
          ...prev,
          [focusRunId]: Array.isArray(data.events) ? (data.events as RunEventItem[]) : [],
        }));
        setExpandedIds((prev) => ({ ...prev, [focusRunId]: true }));
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [fetcher, props.focusRunId]);

  const displayRuns = props.focusRunId ? runs.filter((r) => r.id === props.focusRunId) : runs;

  const latestReviewStatusByRun: Record<string, string> = {};
  for (const rv of reviews) {
    if (rv.runId && !(rv.runId in latestReviewStatusByRun)) latestReviewStatusByRun[rv.runId] = rv.status;
  }

  return (
    <Card
      title="Agent 执行（Run 与租约）"
      description="Bot 执行状态与任务业务状态严格分离；Run 成功仅代表结果已提交待审核，晚到结果只存档不生效。"
    >
      <div style={{ display: 'grid', gap: 12, marginTop: 8 }}>
        {error ? <Message content={error} variant="error" /> : null}
        {notice ? <Message content={notice} variant="success" /> : null}

        <div style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Input ariaLabel="新Bot名称" value={botName} placeholder="演示执行 Bot" onChange={setBotName} />
            <Button text="注册 Bot 到当前项目" icon="plus" size="small" variant="text" className="btn-quiet" onClick={() => void handleRegisterBot()} disabled={busy} />
          </div>
          {profiles.length > 0 && (
            <div data-testid="run-profile-segmented">
              <Segmented
                options={profiles.map((p) => ({ label: `${p.displayName}${p.enabled ? '' : '（停用）'}`, value: p.id }))}
                value={effectiveProfileId}
                onChange={(v) => setSelectedProfileId(String(v))}
              />
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button text="创建排队执行" icon="plus" variant="primary" size="small" onClick={() => void handleCreateRun()} disabled={busy || !effectiveProfileId} />
            {profiles.length > 0 && (
              <Button text="拉取领取下一个 Run" icon="zap" size="small" variant="text" className="btn-quiet" onClick={() => void handleClaimNextRun()} disabled={busy || !effectiveProfileId} />
            )}
          </div>
          {profiles.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <div>
                <Button text="管理 Bot 执行凭证" size="small" variant="text" className="btn-quiet" onClick={() => setShowTokens((v) => !v)} disabled={busy} />
              </div>
              {showTokens && (
                <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Input ariaLabel="Token名称" value={tokenName} onChange={setTokenName} />
                    <Button text="签发 Token" size="small" variant="primary" onClick={() => void handleIssueToken()} disabled={busy} />
                  </div>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    {BOT_SCOPES.map((sc) => (
                      <Checkbox
                        key={sc}
                        label={sc}
                        value={Boolean(tokenScopes[sc])}
                        onChange={(checked: boolean) => setTokenScopes((prev) => ({ ...prev, [sc]: checked }))}
                      />
                    ))}
                  </div>
                  {issuedSecret !== null && (
                    <div style={{ display: 'grid', gap: 4 }}>
                      <div style={{ fontSize: 12 }}>明文仅此一次展示，请立即保存：</div>
                      <code data-testid="issued-bot-secret" style={{ fontSize: 12, wordBreak: 'break-all' }}>{issuedSecret}</code>
                    </div>
                  )}
                  {tokens.length === 0 ? (
                    <div style={{ fontSize: 12, opacity: 0.7 }}>当前 Bot 暂无签发过的执行凭证。</div>
                  ) : (
                    <div style={{ display: 'grid', gap: 6 }}>
                      {tokens.map((t) => (
                        <div key={t.id} data-token-id={t.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
                          <code>{t.tokenPrefix}…</code>
                          <span style={{ opacity: 0.75 }}>{t.scopes.join(', ')}</span>
                          <Badge text={t.status === 'active' ? '有效' : '已吊销'} tone={t.status === 'active' ? 'success' : 'neutral'}  />
                          {t.status === 'active' && (
                            <Popconfirm
                              title="确认吊销该 Bot 执行 Token？"
                              description="吊销后使用该凭证的 Bot 将立即无法调用接口，且不可恢复。"
                              confirmText="吊销"
                              cancelText="取消"
                              danger
                              onConfirm={() => void handleRevokeToken(t.id)}
                            >
                              <Button text="吊销" size="small" variant="text" danger className="btn-quiet btn-quiet-danger" disabled={busy} />
                            </Popconfirm>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {props.focusRunId && (
          <div
            data-testid="runs-focus-run"
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', border: '1px solid var(--border)', background: 'var(--muted)', borderRadius: 8, padding: '6px 10px' }}
          >
            <Text size="small">当前聚焦 Run ID：{props.focusRunId}</Text>
            <Button text="查看全部运行" size="small" variant="link" onClick={() => props.onClearFocusRun?.()} />
          </div>
        )}
        {runs.length === 0 ? (
          <div style={{ fontSize: 12, opacity: 0.75 }}>暂无执行 Run，可先注册 Bot 并创建排队执行。</div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {displayRuns.map((r) => (
              <div
                key={r.id}
                data-run-id={r.id}
                className="row-reveal-host"
                style={{ border: '1px solid var(--border, #e5e7eb)', borderRadius: 8, padding: 10, display: 'grid', gap: 6 }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Badge text={STATUS_TEXT[r.status] ?? r.status} variant={STATUS_VARIANT[r.status] ?? 'outline'} />
                  <span style={{ fontWeight: 500 }}>{r.botName ?? r.agentProfileId}</span>
                  <span style={{ fontSize: 12, opacity: 0.7 }}>Run ID：{r.id}</span>
                  <span style={{ fontSize: 12, opacity: 0.8 }}>attempt {r.attempt}/{r.maxAttempts}</span>
                  {latestReviewStatusByRun[r.id] === 'pending' && <Badge text="待审核" tone="warning"  />}
                  {latestReviewStatusByRun[r.id] === 'approved' && <Badge text="审核通过" tone="success"  />}
                  {latestReviewStatusByRun[r.id] === 'changes_requested' && <Badge text="审核退回" tone="danger"  />}
                  {r.progress !== null && r.progress !== undefined && (
                    <span style={{ fontSize: 12 }}>进度 {r.progress}%</span>
                  )}
                  {r.hasLease && <Badge text="持有租约" tone="info"  />}
                </div>
                {(r.lastMessage || r.step) && (
                  <div style={{ fontSize: 12, opacity: 0.85 }}>{r.lastMessage || r.step}</div>
                )}
                <div className="row-reveal-actions" style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                  {r.status === 'queued' && (
                    <>
                      <Button text="模拟执行一次" icon="play" size="small" variant="text" className="btn-quiet btn-quiet-strong" onClick={() => void handleSimulate(r)} disabled={busy} />
                      <Button text="模拟交付并送审" size="small" variant="text" className="btn-quiet" onClick={() => void handleSimulateDeliver(r)} disabled={busy} />
                    </>
                  )}
                  {r.status === 'running' && (
                    <>
                      <Button text="暂停" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'pause')} disabled={busy} />
                      <Button text="取消" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'cancel')} disabled={busy} />
                      <Button text="接管" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'takeover')} disabled={busy} />
                    </>
                  )}
                  {r.status === 'paused' && (
                    <>
                      <Button text="恢复" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'resume')} disabled={busy} />
                      <Button text="取消" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'cancel')} disabled={busy} />
                    </>
                  )}
                  {(r.status === 'waiting_input' || r.status === 'waiting_approval') && (
                    <Button text="恢复执行" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'resume')} disabled={busy} />
                  )}
                  {ACTIVE_STATUSES.includes(r.status) && !['running', 'paused'].includes(r.status) && (
                    <Button text="取消" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'cancel')} disabled={busy} />
                  )}
                  {(['failed', 'lost', 'canceled'].includes(r.status) || (r.status === 'succeeded' && latestReviewStatusByRun[r.id] === 'changes_requested')) && r.attempt < r.maxAttempts && (
                    <span data-testid={`retry-run-${r.id}`}>
                      <Button text="重试" size="small" variant="text" className="btn-quiet" onClick={() => void handleControl(r, 'retry')} disabled={busy} />
                    </span>
                  )}
                  <Button
                    text={expandedIds[r.id] ? '收起事件' : '查看事件'}
                    size="small"
                    variant="link"
                    onClick={() => void handleToggleEvents(r)}
                    disabled={busy}
                  />
                </div>
                {expandedIds[r.id] && (
                  <div data-run-events={r.id} style={{ display: 'grid', gap: 4, borderTop: '1px dashed var(--border, #e5e7eb)', paddingTop: 6 }}>
                    {(eventsMap[r.id] ?? []).map((ev) => (
                      <div key={ev.id} data-run-event-id={ev.id} style={{ fontSize: 12, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ opacity: 0.7 }}>第 {ev.attempt} 次</span>
                        <Badge text={ev.type} tone="neutral"  />
                        <span>{ev.message}</span>
                        {ev.isStale && <Badge text="晚到结果·未生效" tone="warning"  />}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
