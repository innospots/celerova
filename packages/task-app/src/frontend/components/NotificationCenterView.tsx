'use client';

import { Badge, Button, Card, Empty, Segmented, Statistic, Switch, Tag } from '@pactor-app/ui/components';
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
        if (alive && body.preferences) setPrefs((prev) => ({ ...prev, ...(body.preferences as Record<KindKey, boolean>) }));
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
    await runAndReload(async () => {
      await readBody(await fetcher('/api/v1/notifications/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: prefs }),
      }));
    }, '订阅偏好已保存');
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
      <Card
        title="消息中心"
        description="按提及、待反馈、待审核、逾期/阻塞与异常聚合同源重复事件；点击消息以任务当前服务端状态为准。"
        extra={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button text="全部标为已读" variant="primary" onClick={() => void runAndReload(async () => {
              await readBody(await fetcher('/api/v1/notifications/read', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ all: true }),
              }));
            }, '已全部标为已读')} />
            <Button text="订阅偏好" onClick={() => { setShowPrefs((v) => !v); setNotice(''); }} />
          </div>
        }
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div data-testid="notification-category-filter">
            <Segmented options={catOptions} value={category} onChange={(v) => setCategory(String(v))} />
          </div>
          <div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
            <Switch aria-label="仅看未读" label="仅看未读" value={unreadOnly} onChange={setUnreadOnly} />
            <Switch aria-label="显示稍后处理" label="显示稍后处理" value={includeSnoozed} onChange={setIncludeSnoozed} />
            <Statistic title="当前未读" value={counts?.all.unread ?? 0} />
          </div>
        </div>
      </Card>

      {error && <div role="alert" style={{ color: 'var(--destructive, #dc2626)' }}>{error}</div>}
      {notice && <div role="status">{notice}</div>}

      {showPrefs && (
        <Card title="通知订阅偏好" description="关闭某类通知后，将不再为该类事件生成新消息提醒。">
          <div style={{ display: 'grid', gap: 12, marginTop: 8 }}>
            {(Object.keys(PREF_LABELS) as KindKey[]).map((k) => (
              <Switch
                key={k}
                aria-label={PREF_LABELS[k]}
                label={PREF_LABELS[k]}
                value={prefs[k]}
                onChange={(checked) => setPrefs((prev) => ({ ...prev, [k]: checked }))}
              />
            ))}
            <div>
              <Button text="保存订阅偏好" variant="primary" onClick={() => void savePrefs()} />
            </div>
          </div>
        </Card>
      )}

      {loading ? (
        <Card><div>加载中…</div></Card>
      ) : notifications.length === 0 ? (
        <Card><Empty title="暂无消息" description="当前筛选条件下没有需要处理的通知。" /></Card>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {notifications.map((n) => (
            <div key={n.id} data-notification-id={n.id}>
              <Card
                title={n.title}
                extra={
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {!n.read && <Badge text="未读" variant="default" />}
                    <Badge text={KIND_LABELS[n.kind as KindKey] ?? n.kind} variant="outline" />
                    {n.aggregateCount > 1 && <Tag text={`×${n.aggregateCount}`} />}
                  </div>
                }
              >
                <div style={{ display: 'grid', gap: 10 }}>
                  {n.body && <div style={{ fontSize: 14, color: 'var(--foreground)' }}>{n.body}</div>}
                  <div style={{ fontSize: 12, color: 'var(--muted-foreground)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <span>最近更新：{formatTime(n.lastEventAt)}</span>
                    {n.snoozedUntil && <span>稍后处理至：{formatTime(n.snoozedUntil)}</span>}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      text={n.read ? '标为未读' : '标为已读'}
                      onClick={() => void runAndReload(async () => {
                        await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: n.read ? 'unread' : 'read' }),
                        }));
                      })}
                    />
                    <Button text="1小时后" onClick={() => void runAndReload(async () => {
                      await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'snooze', snoozePreset: '1h' }),
                      }));
                    }, '已稍后处理 1 小时')} />
                    <Button text="明天" onClick={() => void runAndReload(async () => {
                      await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'snooze', snoozePreset: 'tomorrow' }),
                      }));
                    }, '已稍后处理到明天')} />
                    <Button text="下周" onClick={() => void runAndReload(async () => {
                      await readBody(await fetcher(`/api/v1/notifications/${encodeURIComponent(n.id)}`, {
                        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'snooze', snoozePreset: 'nextWeek' }),
                      }));
                    }, '已稍后处理到下周')} />
                    {n.taskId && (
                      <Button text="打开任务" variant="primary" onClick={() => handleOpen(n)} />
                    )}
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
