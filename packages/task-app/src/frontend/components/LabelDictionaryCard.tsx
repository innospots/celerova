'use client';

import { Badge, Button, Card, Input, Segmented, Tag } from '@pactor-app/ui/components';
import { useCallback, useEffect, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';

const defaultFetcher: FieldsFetcher = (url, init) => fetch(url, init);

const COLOR_OPTIONS = [
  { label: '灰色', value: 'gray' },
  { label: '蓝色', value: 'sky' },
  { label: '红色', value: 'rose' },
  { label: '绿色', value: 'green' },
  { label: '琥珀', value: 'amber' },
  { label: '紫色', value: 'violet' },
];

const DOT_COLORS: Record<string, string> = {
  gray: '#64748b',
  sky: '#0ea5e9',
  rose: '#f43f5e',
  green: '#10b981',
  amber: '#f59e0b',
  violet: '#8b5cf6',
};

interface LabelItem {
  id: string;
  name: string;
  colorToken: string;
  lifecycle: 'active' | 'archived';
  version: number;
  taskCount?: number;
}

async function readBody(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  return body;
}

export function LabelDictionaryCard(props?: { fetcher?: FieldsFetcher }) {
  const fetcher = props?.fetcher ?? defaultFetcher;
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [name, setName] = useState('');
  const [colorToken, setColorToken] = useState('gray');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const body = await readBody(await fetcher('/api/v1/labels?includeArchived=true'));
    setLabels(Array.isArray(body.labels) ? (body.labels as LabelItem[]) : []);
  }, [fetcher]);

  useEffect(() => {
    let alive = true;
    load().catch((err: unknown) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { alive = false; };
  }, [load]);

  const createNew = async () => {
    setError('');
    setNotice('');
    try {
      await readBody(await fetcher('/api/v1/labels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, colorToken }),
      }));
      setName('');
      await load();
      setNotice('标签已创建');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const toggleArchive = async (item: LabelItem) => {
    setError('');
    try {
      await readBody(await fetcher(`/api/v1/labels/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lifecycle: item.lifecycle === 'archived' ? 'active' : 'archived',
          expectedVersion: item.version,
        }),
      }));
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Card
      title="标签字典"
      description="标签是任务的多值分类字段，可被筛选与分组，不授予额外权限；归档标签保留历史关联。"
      extra={<Button text="新建标签" variant="primary" onClick={() => void createNew()} />}
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input ariaLabel="新标签名称" value={name} placeholder="输入标签名称" onChange={setName} />
          <Segmented options={COLOR_OPTIONS} value={colorToken} onChange={(v) => setColorToken(String(v))} />
        </div>

        {error && <div role="alert" style={{ fontSize: 13 }}>{error}</div>}
        {notice && <div role="status" style={{ fontSize: 13 }}>{notice}</div>}

        {labels.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>暂无标签，输入名称即可创建。</div>
        ) : (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {labels.map((item) => (
              <div
                key={item.id}
                data-label-row={item.id}
                style={{ display: 'flex', gap: 8, alignItems: 'center', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px' }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: DOT_COLORS[item.colorToken] ?? '#64748b' }} />
                <Tag text={item.name} color="info" />
                {item.lifecycle === 'archived' && <Badge text="已归档" variant="secondary" />}
                {item.taskCount !== undefined && <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{item.taskCount} 任务</span>}
                <Button text={item.lifecycle === 'archived' ? '恢复' : '归档'} size="small" onClick={() => void toggleArchive(item)} />
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
