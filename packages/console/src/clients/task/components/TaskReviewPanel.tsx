'use client';

import { Badge, Button, Card, Checkbox, Input, Markdown, Message, Select, Textarea } from '@pactor-app/ui/components';
import { useCallback, useEffect, useState } from 'react';

import { apiPath } from '../../shared/api/contract-path'
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils'

interface ArtifactItem {
  id: string;
  artifactVersion: number;
  title: string;
  summary: string;
  links: string[];
  submittedBy: string;
  createdAt: string;
}

interface ReviewItem {
  id: string;
  artifactId: string;
  artifactVersion: number;
  criteria: string;
  reviewerId: string | null;
  reviewerName?: string | null;
  status: 'pending' | 'approved' | 'changes_requested' | 'withdrawn';
  decision: string | null;
  reviewNote: string;
  decidedByName?: string | null;
  version: number;
  createdAt: string;
}

const DEFAULT_REVIEWER_VALUE = '__project_members__';

const REVIEW_STATUS_TEXT: Record<string, string> = {
  pending: '待审核',
  approved: '已通过',
  changes_requested: '退回修改',
  withdrawn: '已撤回',
};

const REVIEW_BADGE_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  pending: 'default',
  approved: 'secondary',
  changes_requested: 'destructive',
  withdrawn: 'outline',
};

async function readBody(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  return body;
}

function parseLinksInput(raw: string): string[] {
  return raw
    .split(/[\n,，]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function TaskReviewPanel(props: {
  taskId: string;
  fetcher?: FieldsFetcher;
  onTaskChanged?: () => void;
}) {
  const { taskId } = props;
  if (!props.fetcher) throw new Error('TaskReviewPanel requires the console fetcher')
  const fetcher = props.fetcher

  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [members, setMembers] = useState<Array<{ id: string; name: string }>>([]);

  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [linksInput, setLinksInput] = useState('');
  const [criteria, setCriteria] = useState('');
  const [reviewerId, setReviewerId] = useState('');
  const [submitAlso, setSubmitAlso] = useState(false);

  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async () => {
    const [aBody, rBody] = await Promise.all([
      fetcher(apiPath('celerova.review.list-artifacts', { id: taskId })).then(readBody),
      fetcher(apiPath('celerova.review.list-reviews', { id: taskId })).then(readBody),
    ]);
    setArtifacts(Array.isArray(aBody.artifacts) ? (aBody.artifacts as ArtifactItem[]) : []);
    setReviews(Array.isArray(rBody.reviews) ? (rBody.reviews as ReviewItem[]) : []);
  }, [fetcher, taskId]);

  useEffect(() => {
    let alive = true;
    loadAll().catch((err: unknown) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    fetcher(apiPath('celerova.member.list'))
      .then(readBody)
      .then((body) => {
        if (alive) setMembers(Array.isArray(body.members) ? (body.members as Array<{ id: string; name: string }>) : []);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [loadAll, fetcher]);

  const runAction = async (fn: () => Promise<void>, successMsg?: string) => {
    setError('');
    setNotice('');
    try {
      await fn();
      await loadAll();
      if (successMsg) setNotice(successMsg);
      props.onTaskChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSubmitArtifact = () =>
    runAction(async () => {
      await readBody(await fetcher(apiPath('celerova.review.create-artifact', { id: taskId }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(title.trim() ? { title: title.trim() } : {}),
          summary,
          links: parseLinksInput(linksInput),
          submitForReview: submitAlso,
          ...(reviewerId ? { reviewerId } : {}),
          ...(criteria.trim() ? { criteria: criteria.trim() } : {}),
        }),
      }));
      setTitle('');
      setSummary('');
      setLinksInput('');
    }, submitAlso ? '已提交交付并发起审核' : '交付版本已提交');

  const handleSubmitReviewOnly = () =>
    runAction(async () => {
      await readBody(await fetcher(apiPath('celerova.review.create-review', { id: taskId }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(reviewerId ? { reviewerId } : {}),
          ...(criteria.trim() ? { criteria: criteria.trim() } : {}),
        }),
      }));
    }, '审核已提交');

  const handleDecision = (review: ReviewItem, decision: 'approved' | 'changes_requested' | 'withdrawn') =>
    runAction(async () => {
      await readBody(await fetcher(
        apiPath('celerova.review.update-review', { id: taskId, reviewId: review.id }),
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            decision,
            ...(notes[review.id] !== undefined ? { reviewNote: notes[review.id] } : {}),
            expectedVersion: review.version,
          }),
        },
      ));
      setNotes((prev) => ({ ...prev, [review.id]: '' }));
    }, decision === 'approved' ? '审核已通过' : decision === 'changes_requested' ? '已退回修改' : '已撤回审核');

  const hasPending = reviews.some((r) => r.status === 'pending');
  const btnSize = 'small' as const;

  const fullWidthControl = { width: '100%', maxWidth: '100%' };

  return (
    <div data-testid="task-review-panel" style={{ width: '100%', minWidth: 0 }}>
      <Card title="交付与审核" description="提交成果锁定交付版本；送审后需审核通过才能完成任务，重交产生新版本并撤回旧待审。">
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 12, marginTop: 8, minWidth: 0, width: '100%' }}>
          {error ? <Message content={error} variant="error" /> : null}
          {notice ? <Message content={notice} variant="success" /> : null}

          <div data-testid="task-review-submit-form" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, minWidth: 0, width: '100%' }}>
            <strong style={{ fontSize: 14 }}>提交交付版本</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 8, minWidth: 0 }}>
              <Input ariaLabel="交付标题" style={fullWidthControl} value={title} placeholder="交付标题（默认任务标题）" onChange={setTitle} />
              <Input ariaLabel="验收标准" style={fullWidthControl} value={criteria} placeholder="验收标准说明（可选）" onChange={setCriteria} />
            </div>
            <label htmlFor="task-review-summary-input" style={{ fontSize: 12 }}>交付说明</label>
            <Textarea id="task-review-summary-input" style={fullWidthControl} value={summary} onChange={setSummary} rows={2} placeholder="支持 Markdown 的交付说明与自检结果" />
            <Input ariaLabel="交付链接" style={fullWidthControl} value={linksInput} placeholder="交付链接（多个用逗号或换行分隔，https://…）" onChange={setLinksInput} />
            <div style={{ display: 'flex', gap: '8px 16px', flexWrap: 'wrap', alignItems: 'center', minWidth: 0 }}>
              <Checkbox label="同时提交审核" value={submitAlso} onChange={setSubmitAlso} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0, flex: '1 1 220px' }} data-testid="reviewer-select">
                <label htmlFor="task-review-reviewer-select" style={{ fontSize: 12, color: 'var(--muted-foreground)', flexShrink: 0 }}>审核人</label>
                <div style={{ flex: '1 1 180px', minWidth: 0, maxWidth: 280 }}>
                  <Select
                    id="task-review-reviewer-select"
                    size="small"
                    options={[{ label: '项目成员审核', value: DEFAULT_REVIEWER_VALUE }, ...members.map((m) => ({ label: m.name, value: m.id }))]}
                    value={reviewerId || DEFAULT_REVIEWER_VALUE}
                    onChange={(v) => setReviewerId(String(v) === DEFAULT_REVIEWER_VALUE ? '' : String(v))}
                    allowClear={false}
                    showSearch
                  />
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
              <Button text="提交交付版本" icon="upload" variant="primary" size={btnSize} onClick={() => void handleSubmitArtifact()} />
              {artifacts.length > 0 && !hasPending && (
                <Button text="对最新交付发起审核" icon="send" variant="text" className="btn-quiet" size={btnSize} onClick={() => void handleSubmitReviewOnly()} />
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, minWidth: 0 }}>
            <strong style={{ fontSize: 14 }}>交付版本（{artifacts.length}）</strong>
            <div data-testid="artifacts-list" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, minWidth: 0 }}>
              {artifacts.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>暂无交付成果版本</div>
              ) : artifacts.map((a, idx) => (
                <div key={a.id} data-artifact-id={a.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 8, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Badge text={`v${a.artifactVersion}`} variant="default" />
                    {idx === 0 && <Badge text="最新" tone="success"  />}
                    <strong style={{ fontSize: 14 }}>{a.title}</strong>
                    <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{a.submittedBy} · {new Date(a.createdAt).toLocaleString('zh-CN', { hour12: false })}</span>
                  </div>
                  {a.summary && <Markdown content={a.summary} />}
                  {a.links.length > 0 && (
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, minWidth: 0, overflowWrap: 'anywhere' }}>
                      {a.links.map((url) => (
                        <a key={url} href={url} target="_blank" rel="noreferrer" style={{ overflowWrap: 'anywhere' }}>{url}</a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, minWidth: 0 }}>
            <strong style={{ fontSize: 14 }}>审核记录（{reviews.length}）</strong>
            <div data-testid="reviews-list" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8, minWidth: 0 }}>
              {reviews.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>暂无审核记录</div>
              ) : reviews.map((r) => (
                <div key={r.id} data-review-id={r.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 8, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 }}>
                    <Badge text={REVIEW_STATUS_TEXT[r.status] ?? r.status} variant={REVIEW_BADGE_VARIANT[r.status] ?? 'outline'} />
                    <span>锁定交付 v{r.artifactVersion}</span>
                    {r.reviewerName && <span>审核人：{r.reviewerName}</span>}
                    {r.decidedByName && <span>决定人：{r.decidedByName}</span>}
                  </div>
                  {r.criteria && <div style={{ fontSize: 12 }}>验收标准：{r.criteria}</div>}
                  {r.reviewNote && <div style={{ fontSize: 12 }}>审核意见：{r.reviewNote}</div>}

                  {r.status === 'pending' && (
                    <div data-review-pending={r.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 6, borderTop: '1px dashed var(--border)', paddingTop: 6, minWidth: 0 }}>
                      <label htmlFor={`review-note-${r.id}`} style={{ fontSize: 12 }}>审核意见</label>
                      <Textarea
                        id={`review-note-${r.id}`}
                        style={fullWidthControl}
                        value={notes[r.id] ?? ''}
                        onChange={(v) => setNotes((prev) => ({ ...prev, [r.id]: v }))}
                        rows={2}
                        placeholder="填写审核意见（退回修改时必填）"
                      />
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <Button text="通过审核" icon="check" variant="primary" size={btnSize} onClick={() => void handleDecision(r, 'approved')} />
                        <Button text="退回修改" icon="rotate-ccw" variant="text" danger className="btn-quiet btn-quiet-danger" size={btnSize} onClick={() => void handleDecision(r, 'changes_requested')} />
                        <Button text="撤回送审" variant="text" className="btn-quiet" size={btnSize} onClick={() => void handleDecision(r, 'withdrawn')} />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
