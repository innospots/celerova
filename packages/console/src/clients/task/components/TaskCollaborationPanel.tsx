'use client';

import { Badge, Button, Empty, Markdown, Mentions, Message, Popconfirm, Segmented, Textarea } from '@pactor-app/ui/components';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { apiPath } from '../../shared/api/contract-path'
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils'

interface CommentItem {
  id: string;
  taskId: string;
  parentCommentId: string | null;
  body: string;
  kind: string;
  createdBy: string;
  authorName: string;
  mentionPrincipalIds: string[];
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
  deleted: boolean;
  version: number;
  replies: CommentItem[];
}

interface HistoryData {
  revisions: Array<{ body: string; editedBy: string; editedAt: string; revisionNo: number }>;
  current: { body: string; version: number };
}

interface ActivityItem {
  id: string;
  taskId: string;
  kind: string;
  actorId: string | null;
  createdAt: string;
  payload: Record<string, unknown>;
}

const ACTIVITY_LABELS: Record<string, string> = {
  'task.created': '创建任务',
  'task.updated': '更新任务',
  'task.archived': '归档任务',
  'task.status_changed': '变更状态',
  'comment.created': '发表评论',
  'comment.edited': '编辑评论',
  'comment.deleted': '删除评论',
  'artifact.submitted': '提交交付版本',
  'review.submitted': '发起交付审核',
  'review.decided': '审核决定',
};

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false });
}

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  return body;
}

export function TaskCollaborationPanel(props: { taskId: string; fetcher?: FieldsFetcher; onTaskChanged?: () => void }) {
  const { taskId } = props;
  if (!props.fetcher) throw new Error('TaskCollaborationPanel requires the console fetcher')
  const fetcher = props.fetcher

  const [tab, setTab] = useState<'comments' | 'activity'>('comments');
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [watching, setWatchingState] = useState(false);
  const watchingRef = useRef(false);
  const setWatching = (next: boolean) => {
    watchingRef.current = next;
    setWatchingState(next);
  };
  const [watchers, setWatchers] = useState<Array<{ principalId: string; name: string }>>([]);
  const [members, setMembers] = useState<Array<{ id: string; name: string }>>([]);

  const [draft, setDraft] = useState('');
  const [replyForId, setReplyForId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const [historyForId, setHistoryForId] = useState<string | null>(null);
  const [historyMap, setHistoryMap] = useState<Record<string, HistoryData>>({});

  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [noticeSeq, setNoticeSeq] = useState(0);

  const loadComments = useCallback(async () => {
    const body = await parseJson(await fetcher(apiPath('celerova.collaboration.list-comments', { id: taskId })))
    setComments(Array.isArray(body.comments) ? (body.comments as CommentItem[]) : []);
  }, [fetcher, taskId]);

  const loadWatchers = useCallback(async () => {
    const body = await parseJson(await fetcher(apiPath('celerova.collaboration.list-watchers', { id: taskId })))
    setWatching(Boolean(body.isWatching));
    setWatchers(Array.isArray(body.watchers) ? (body.watchers as Array<{ principalId: string; name: string }>) : []);
  }, [fetcher, taskId]);

  const loadActivity = useCallback(async () => {
    const body = await parseJson(await fetcher(apiPath('celerova.collaboration.list-activity', { id: taskId })))
    setActivities(Array.isArray(body.activities) ? (body.activities as ActivityItem[]) : []);
  }, [fetcher, taskId]);

  useEffect(() => {
    let alive = true;
    loadComments().catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : String(err)); });
    loadWatchers().catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : String(err)); });
    fetcher(apiPath('celerova.member.list'))
      .then(parseJson)
      .then((body) => {
        if (alive) setMembers(Array.isArray(body.members) ? (body.members as Array<{ id: string; name: string }>) : []);
      })
      .catch(() => { /* 成员候选失败不阻塞评论 */ });
    return () => {
      alive = false;
    };
  }, [loadComments, loadWatchers, fetcher]);

  const runAction = async (action: () => Promise<void>, successMsg?: string) => {
    setError('');
    try {
      await action();
      if (successMsg) {
        setNoticeSeq((n) => n + 1);
        setNotice(successMsg);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const memberName = (id: string) => members.find((m) => m.id === id)?.name ?? id;
  const mentionOptions = members.map((m) => ({ label: m.name, value: m.id, keywords: [m.name, m.id] }));

  const submitNewComment = () =>
    runAction(async () => {
      if (!draft.trim()) throw new Error('评论内容不能为空');
      const created = await parseJson(await fetcher(apiPath('celerova.collaboration.create-comment', { id: taskId }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: draft }),
      }));
      setDraft('');
      await loadComments();
      if (created.wokenRunId) props.onTaskChanged?.();
      await loadWatchers();
    }, '评论已发表');

  const submitReply = (parentId: string) =>
    runAction(async () => {
      if (!replyDraft.trim()) throw new Error('回复内容不能为空');
      const replied = await parseJson(await fetcher(apiPath('celerova.collaboration.create-comment', { id: taskId }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: replyDraft, parentCommentId: parentId }),
      }));
      setReplyDraft('');
      setReplyForId(null);
      await loadComments();
      if (replied.wokenRunId) props.onTaskChanged?.();
    }, '回复已发表');

  const submitEdit = (c: CommentItem) =>
    runAction(async () => {
      await parseJson(await fetcher(apiPath('celerova.collaboration.update-comment', { id: taskId, commentId: c.id }), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: editDraft, expectedVersion: c.version }),
      }));
      setEditingId(null);
      setEditDraft('');
      await loadComments();
    }, '评论已更新');

  const handleDelete = (c: CommentItem) =>
    runAction(async () => {
      await parseJson(await fetcher(apiPath('celerova.collaboration.delete-comment', { id: taskId, commentId: c.id }), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: c.version }),
      }));
      await loadComments();
    }, '评论已删除');

  const toggleHistory = (c: CommentItem) =>
    runAction(async () => {
      if (historyForId === c.id) {
        setHistoryForId(null);
        return;
      }
      const body = await parseJson(await fetcher(apiPath('celerova.collaboration.get-comment-history', { id: taskId, commentId: c.id })))
      setHistoryMap((prev) => ({
        ...prev,
        [c.id]: {
          revisions: (body.revisions as HistoryData['revisions']) ?? [],
          current: (body.current as HistoryData['current']) ?? { body: c.body, version: c.version },
        },
      }));
      setHistoryForId(c.id);
    });

  const toggleWatch = async () => {
    const next = !watchingRef.current;
    setWatching(next);
    setError('');
    try {
      await parseJson(await fetcher(apiPath(next ? 'celerova.collaboration.watch' : 'celerova.collaboration.unwatch', { id: taskId }), {
        method: next ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        ...(next ? { body: JSON.stringify({}) } : {}),
      }));
      await loadWatchers();
    } catch (err) {
      setWatching(!next);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const switchTab = (next: 'comments' | 'activity') => {
    setTab(next);
    setError('');
    if (next === 'activity') void loadActivity().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  };

  const visibleComments = useMemo(() => {
    const out: CommentItem[] = [];
    for (const root of comments) {
      const liveReplies = (root.replies ?? []).filter((r) => !r.deleted);
      if (!root.deleted) {
        out.push({ ...root, replies: liveReplies });
      } else {
        for (const r of liveReplies) out.push({ ...r, replies: [] });
      }
    }
    return out;
  }, [comments]);

  const renderCommentCard = (c: CommentItem, isReply: boolean) => (
    <div
      key={c.id}
      data-comment-id={c.id}
      className="row-reveal-host"
      style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, background: 'var(--background)', display: 'grid', gap: 6 }}
    >
      <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, color: 'var(--muted-foreground)' }}>
            <strong style={{ color: 'var(--foreground)' }}>{c.authorName}</strong>
            {c.kind === 'bot' && <Badge text="Bot 摘要" variant="secondary" />}
            <span>{formatShortTime(c.createdAt)}</span>
            {c.editedAt && <Badge text="已编辑" variant="outline" />}
            {c.mentionPrincipalIds.map((mid) => (
              <Badge key={mid} text={`@${memberName(mid)}`} tone="info"  />
            ))}
          </div>
          <Markdown content={c.body} />
          <div className="row-reveal-actions" style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {!isReply && (
              <Button text="回复" size="small" variant="text" className="btn-quiet" onClick={() => { setReplyForId(replyForId === c.id ? null : c.id); setReplyDraft(''); }} />
            )}
            {c.kind !== 'bot' && (
              <>
                <Button
                  text="编辑"
                  size="small"
                  variant="text"
                  className="btn-quiet"
                  onClick={() => {
                    if (editingId === c.id) { setEditingId(null); return; }
                    setEditingId(c.id);
                    setEditDraft(c.body);
                  }}
                />
                <Popconfirm
                  title="确认删除这条评论？"
                  description="删除后评论内容将隐藏，历史回复关系仍保留。"
                  confirmText="删除"
                  cancelText="取消"
                  danger
                  onConfirm={() => void handleDelete(c)}
                >
                  <Button text="删除" size="small" variant="text" danger className="btn-quiet btn-quiet-danger" />
                </Popconfirm>
                <Button text="历史" size="small" variant="text" className="btn-quiet" onClick={() => void toggleHistory(c)} />
              </>
            )}
          </div>
          {editingId === c.id && (
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor={`edit-ta-${c.id}`} style={{ fontSize: 12 }}>编辑评论内容</label>
              <Textarea id={`edit-ta-${c.id}`} value={editDraft} onChange={setEditDraft} rows={2} />
              <div>
                <Button text="保存评论修改" icon="save" variant="primary" size="small" onClick={() => void submitEdit(c)} />
              </div>
            </div>
          )}
          {replyForId === c.id && !isReply && (
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor={`reply-ta-${c.id}`} style={{ fontSize: 12 }}>回复内容</label>
              <Textarea id={`reply-ta-${c.id}`} value={replyDraft} onChange={setReplyDraft} rows={2} placeholder={`回复 ${c.authorName}…`} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button text="发表回复" icon="send" variant="primary" size="small" onClick={() => void submitReply(c.id)} />
                <Button
                  text="取消"
                  size="small"
                  variant="text"
                  className="btn-quiet"
                  onClick={() => {
                    setReplyForId(null);
                    setReplyDraft('');
                  }}
                />
              </div>
            </div>
          )}
          {historyForId === c.id && historyMap[c.id] && (
            <div data-testid={`comment-history-${c.id}`} style={{ borderLeft: '2px solid var(--border)', paddingLeft: 10, display: 'grid', gap: 4, fontSize: 12 }}>
              <strong>历史版本</strong>
              {historyMap[c.id]!.revisions.length === 0 ? (
                <span>暂无历史修改</span>
              ) : (
                historyMap[c.id]!.revisions.map((r) => (
                  <div key={r.revisionNo} style={{ display: 'grid' }}>
                    <span style={{ color: 'var(--muted-foreground)' }}>版本 {r.revisionNo} · {formatShortTime(r.editedAt)}</span>
                    <div>{r.body}</div>
                  </div>
                ))
              )}
            </div>
          )}
      </>
    </div>
  );

  return (
    <div data-testid="task-collaboration-panel" data-task-id={taskId} style={{ display: 'grid', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div data-testid="collab-tabs">
          <Segmented
            options={[{ label: '评论', value: 'comments' }, { label: '活动记录', value: 'activity' }]}
            value={tab}
            onChange={(v) => switchTab(String(v) as 'comments' | 'activity')}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
          <span data-testid="watch-toggle">
            <Button
              text={watching ? '已关注（取消关注）' : '关注任务'}
              variant="text"
              className={watching ? 'btn-quiet btn-quiet-strong' : 'btn-quiet'}
              size="small"
              onClick={() => void toggleWatch()}
            />
          </span>
          <span style={{ color: 'var(--muted-foreground)' }}>
            {watchers.length} 人关注{watchers.length > 0 ? `：${watchers.map((w) => w.name).join('、')}` : ''}
          </span>
        </div>
      </div>

      {error ? <Message content={error} variant="error" /> : null}
      {notice ? <Message key={noticeSeq} content={notice} variant="success" /> : null}

      {tab === 'comments' ? (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'grid', gap: 8 }}>
            <Mentions
              label="发表评论"
              options={mentionOptions}
              value={draft}
              onChange={setDraft}
              rows={3}
              placeholder="输入评论（支持 Markdown，输入 @ 可提及成员）…"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button text="发表评论" icon="send" variant="primary" onClick={() => void submitNewComment()} />
            </div>
          </div>

          {visibleComments.length === 0 ? (
            <Empty title="暂无评论" description="来发表第一条讨论吧。" />
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {visibleComments.map((root) => (
                <div key={root.id} style={{ display: 'grid', gap: 8 }}>
                  {renderCommentCard(root, false)}
                  {root.replies.map((r) => (
                    <div key={r.id} style={{ marginLeft: 28 }}>
                      {renderCommentCard(r, true)}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div data-testid="activity-list" style={{ display: 'grid', gap: 8 }}>
          {activities.length === 0 ? (
            <Empty title="暂无活动记录" />
          ) : (
            activities.map((a) => {
              const before = (a.payload.before ?? {}) as Record<string, unknown>;
              const after = (a.payload.after ?? {}) as Record<string, unknown>;
              const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
              return (
                <div key={a.id} data-activity-id={a.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 6, fontSize: 14, display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Badge text={ACTIVITY_LABELS[a.kind] ?? a.kind} variant="outline" />
                    <span style={{ color: 'var(--muted-foreground)', fontSize: 12 }}>{a.actorId ?? '系统'} · {formatShortTime(a.createdAt)}</span>
                  </div>
                  {keys.map((k) => (
                    <div key={k} style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                      {k}：{String(before[k] ?? '空')} → {String(after[k] ?? '空')}
                    </div>
                  ))}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
