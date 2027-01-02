'use client';

import { Badge, Button, Card, Empty, Icon, Message, Segmented, Switch } from '@pactor-app/ui/components';
import { LoadingOverlay } from '@pactor-app/ui/components';
import { useCallback, useEffect, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';

const defaultFetcher: FieldsFetcher = (url, init) => fetch(url, init);

type KindKey = 'mention' | 'feedback' | 'review' | 'overdue_blocked' | 'failure';

const KIND_LABELS: Record<KindKey, string> = {
  mention: '提及',
  feedback: '待反馈',
  review: '待审核',
  overdue_blocked: '逾期/阻塞',
  failure: '失败/异常',
};

const PREF_LABELS: Record<KindKey, string> = {
  mention: '提及通知',
  feedback: '待反馈通知',
  review: '待审核通知',
  overdue_blocked: '逾期阻塞通知',
  failure: '失败异常通知',
};

const PREF_ITEMS: Array<{ key: KindKey; icon: string; desc: string }> = [
  { key: 'mention', icon: 'message-square', desc: '有人在任务或评论中提及你时发送提醒' },
  { key: 'feedback', icon: 'help-circle', desc: '协作方请求你补充说明或给出反馈时提醒' },
  { key: 'review', icon: 'check-circle', desc: '有任务交付物等待你审核验收时提醒' },
  { key: 'overdue_blocked', icon: 'circle-alert', desc: '相关任务临近逾期或进入阻塞状态时提醒' },
  { key: 'failure', icon: 'circle-x', desc: 'Bot 执行失败、运行异常或系统错误时提醒' },
];

const CATEGORY_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'mention', label: KIND_LABELS.mention },
  { value: 'feedback', label: KIND_LABELS.feedback },
  { value: 'review', label: KIND_LABELS.review },
  { value: 'overdue_blocked', label: KIND_LABELS.overdue_blocked },
  { value: 'failure', label: '失败异常' },
];

interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  taskId: string | null;
  aggregateCount: number;
  readAt: string | null;
  snoozedUntil: string | null;
  lastEventAt: string;
  read: boolean;
}

interface Counts {
  all: { total: number; unread: number };
  byCategory: Record<KindKey, { total: number; unread: number }>;
}

async function readBody(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  return body;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

export function NotificationCenterView(props?: {
  fetcher?: FieldsFetcher;
  onOpenTask?: (taskId: string) => void;
}) {
  const fetcher = props?.fetcher ?? defaultFetcher;
  const onOpenTask = props?.onOpenTask ?? ((taskId: string) => {
    if (typeof window !== 'undefined') window.location.assign(`/tasks/board?taskId=${encodeURIComponent(taskId)}`);
  });

  const [category, setCategory] = useState('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [includeSnoozed, setIncludeSnoozed] = useState(false);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showPrefs, setShowPrefs] = useState(false);
  const [prefs, setPrefs] = useState<Record<KindKey, boolean>>({
    mention: true, feedback: true, review: true, overdue_blocked: true, failure: true,
  });
  const [savedPrefs, setSavedPrefs] = useState<Record<KindKey, boolean>>({
    mention: true, feedback: true, review: true, overdue_blocked: true, failure: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  const enabledPrefCount = (Object.keys(PREF_LABELS) as KindKey[]).filter((k) => prefs[k]).length;
  const prefsDirty = (Object.keys(PREF_LABELS) as KindKey[]).some((k) => prefs[k] !== savedPrefs[k]);

  const loadNotifications = useCallback(async () => {
    const params = new URLSearchParams();
    if (category !== 'all') params.set('category', category);
    if (unreadOnly) params.set('unreadOnly', 'true');
    if (includeSnoozed) params.set('includeSnoozed', 'true');
    const body = await readBody(await fetcher(`/api/v1/notifications?${params.toString()}`));
    setNotifications(Array.isArray(body.notifications) ? (body.notifications as NotificationItem[]) : []);
    setCounts((body.counts as Counts) ?? null);
    setError('');
  }, [fetcher, category, unreadOnly, includeSnoozed]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    loadNotifications()
      .catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [loadNotifications]);

  useEffect(() => {
    let alive = true;
    fetcher('/api/v1/notifications/preferences')
      .then(readBody)
      .then((body) => {
        if (alive && body.preferences) {
          const merged = { ...prefs, ...(body.preferences as Record<KindKey, boolean>) };
          setPrefs(merged);
          setSavedPrefs(merged);
        }
      })
      .catch(() => { /* 偏好读取失败保持默认 */ });
    return () => { alive = false; };
  }, [fetcher]);

  const runAndReload = async (fn: () => Promise<void>, msg?: string) => {
    setError('');
    try {
      await fn();
      await loadNotifications();
      if (msg) setNotice(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpen = (n: NotificationItem) => {
    if (!n.read) {
      void fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'read' }),
      }).catch(() => {});
    }
    if (n.taskId) onOpenTask(n.taskId);
  };

  const savePrefs = async () => {
    if (savingPrefs || !prefsDirty) return;
    setSavingPrefs(true);
    try {
      await runAndReload(async () => {
        await readBody(await fetcher('/api/v1/notifications/preferences', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ preferences: prefs }),
        }));
        setSavedPrefs({ ...prefs });
      }, '订阅偏好已保存');
    } finally {
      setSavingPrefs(false);
    }
  };

  const catOptions = CATEGORY_OPTIONS.map((opt) => ({
    label: opt.label,
    value: opt.value,
    ...(opt.value === 'all'
      ? (counts && counts.all.unread > 0 ? { badge: counts.all.unread } : {})
      : (counts && counts.byCategory[opt.value as KindKey].unread > 0 ? { badge: counts.byCategory[opt.value as KindKey].unread } : {})),
  }));

  return (
    <div data-testid="notification-center-view" style={{ display: 'grid', gap: 16 }}>
      <header data-testid="messages-header" className="ledger-page-head app-sticky-head">
        <h1 className="ledger-page-title">消息中心</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button text="订阅偏好" size="small" variant="text" className="btn-quiet" icon="bell" onClick={() => { setShowPrefs((v) => !v); setNotice(''); }} />
          <Button text="全部标为已读" icon="check" variant="primary" size="small" onClick={() => void runAndReload(async () => {
            await readBody(await fetcher('/api/v1/notifications/read', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ all: true }),
            }));
          }, '已全部标为已读')} />
        </div>
      </header>

      <section data-testid="messages-filters" className="ledger-soft-panel app-filter-block" aria-label="消息筛选" style={{ justifyContent: 'space-between' }}>
        <div data-testid="notification-category-filter">
          <Segmented options={catOptions} value={category} onChange={(v) => setCategory(String(v))} />
        </div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Switch aria-label="仅看未读" label="仅看未读" value={unreadOnly} onChange={setUnreadOnly} />
          <Switch aria-label="显示稍后处理" label="显示稍后处理" value={includeSnoozed} onChange={setIncludeSnoozed} />
          <Badge text={`未读 ${counts?.all.unread ?? 0}`} tone={counts?.all.unread ? 'info' : 'neutral'}  />
        </div>
      </section>

      {error ? <Message content={error} variant="error" /> : null}
      {notice ? <Message content={notice} variant="success" /> : null}

      {showPrefs && (
        <section data-testid="notification-prefs-panel" className="ledger-soft-panel notif-prefs-panel" aria-label="通知订阅偏好">
          <div className="notif-prefs-head">
            <div className="notif-prefs-head-text">
              <h2 className="notif-prefs-title">通知订阅偏好</h2>
              <p className="notif-prefs-desc">关闭某类通知后，将不再为该类事件生成新消息提醒。</p>
            </div>
            <Badge text={`已开启 ${enabledPrefCount}/5 类`} tone={enabledPrefCount > 0 ? 'info' : 'neutral'}  />
          </div>

          <div className="notif-pref-list">
            {PREF_ITEMS.map((item) => {
              const switchId = `notif-pref-switch-${item.key}`;
              return (
                <div key={item.key} className="notif-pref-row" data-pref-key={item.key}>
                  <span className={`notif-pref-icon notif-pref-icon--${item.key}`} aria-hidden="true">
                    <Icon name={item.icon} size={17} />
                  </span>
                  <div className="notif-pref-text">
                    <label className="notif-pref-label" htmlFor={switchId}>{PREF_LABELS[item.key]}</label>
                    <span className="notif-pref-sub">{item.desc}</span>
                  </div>
                  <div className="notif-pref-control">
                    <span className="notif-pref-state">{prefs[item.key] ? '已开启' : '已关闭'}</span>
                    <Switch
                      id={switchId}
                      aria-label={PREF_LABELS[item.key]}
                      value={prefs[item.key]}
                      onChange={(checked) => setPrefs((prev) => ({ ...prev, [item.key]: checked }))}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="notif-prefs-footer">
            <div className="notif-prefs-batch">
              <span className="notif-prefs-summary">{`已开启 ${enabledPrefCount} 项 · 已关闭 ${5 - enabledPrefCount} 项${prefsDirty ? ' · 有未保存更改' : ''}`}</span>
              <Button className="ledger-link-btn" text="全部开启" variant="link" size="small" onClick={() => setPrefs({ mention: true, feedback: true, review: true, overdue_blocked: true, failure: true })} />
              <Button className="ledger-link-btn" text="全部关闭" variant="link" size="small" onClick={() => setPrefs({ mention: false, feedback: false, review: false, overdue_blocked: false, failure: false })} />
            </div>
            <Button text="保存订阅偏好" icon="save" size="middle" variant="primary" loading={savingPrefs} disabled={!prefsDirty} onClick={() => void savePrefs()} />
          </div>
        </section>
      )}

      {loading ? (
        <LoadingOverlay loading text="正在加载消息…"><div style={{ minHeight: 160 }} /></LoadingOverlay>
      ) : notifications.length === 0 ? (
        <Card><Empty title="暂无消息" description="当前筛选条件下没有需要处理的通知。" /></Card>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {notifications.map((n) => (
            <div key={n.id} data-notification-id={n.id} className="row-reveal-host">
              <Card
                title={n.title}
                extra={
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {!n.read && <Badge text="未读" variant="default" />}
                    <Badge text={KIND_LABELS[n.kind as KindKey] ?? n.kind} variant="outline" />
                    {n.aggregateCount > 1 && <Badge tone="neutral" text={`×${n.aggregateCount}`}  />}
                  </div>
                }
              >
                <div style={{ display: 'grid', gap: 10 }}>
                  {n.body && <div style={{ fontSize: 14, color: 'var(--foreground)' }}>{n.body}</div>}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ fontSize: 12, color: 'var(--muted-foreground)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                      <span>最近更新：{formatTime(n.lastEventAt)}</span>
                      {n.snoozedUntil && <span>稍后处理至：{formatTime(n.snoozedUntil)}</span>}
                    </div>
                    <div className="row-reveal-actions" style={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', marginLeft: 'auto' }}>
                    <Button
                      text={n.read ? '标为未读' : '标为已读'}
                      variant="text"
                      size="small"
                      className="msg-action-btn"
                      onClick={() => void runAndReload(async () => {
                        await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: n.read ? 'unread' : 'read' }),
                        }));
                      })}
                    />
                    <span style={{ fontSize: 12, color: 'var(--muted-foreground)', marginLeft: 4 }}>稍后处理：</span>
                    <Button text="1小时后" variant="text" size="small" className="msg-action-btn" onClick={() => void runAndReload(async () => {
                      await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'snooze', snoozePreset: '1h' }),
                      }));
                    }, '已稍后处理 1 小时')} />
                    <Button text="明天" variant="text" size="small" className="msg-action-btn" onClick={() => void runAndReload(async () => {
                      await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'snooze', snoozePreset: 'tomorrow' }),
                      }));
                    }, '已稍后处理到明天')} />
                    <Button text="下周" variant="text" size="small" className="msg-action-btn" onClick={() => void runAndReload(async () => {
                      await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'snooze', snoozePreset: 'nextWeek' }),
                      }));
                    }, '已稍后处理到下周')} />
                    {n.taskId && (
                      <Button text="打开任务" icon="arrow-up-right" variant="text" size="small" className="msg-action-btn msg-action-primary" onClick={() => handleOpen(n)} />
                    )}
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
