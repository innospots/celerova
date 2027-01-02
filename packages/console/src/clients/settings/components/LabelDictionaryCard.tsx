import { Badge, Button, Card, ColorPicker, HoverCard, Icon, Input, Message } from '@pactor-app/ui/components';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, IconButton } from '@pactor-app/ui/ui';
import { useCallback, useEffect, useState } from 'react';

import { apiPath, withQuery } from '../../shared/api/contract-path';
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils';
import {
  LABEL_COLOR_PRESETS,
  LABEL_DOT_COLORS,
  LABEL_TOKEN_NAMES,
  labelColorTokenToHex,
  labelHexToColorToken,
} from '../../shared/models/label-colors';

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

export function LabelDictionaryCard(props: { fetcher: FieldsFetcher }) {
  const fetcher = props.fetcher;
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [name, setName] = useState('');
  const [colorToken, setColorToken] = useState('gray');
  const [createOpen, setCreateOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const body = await readBody(
      await fetcher(withQuery(apiPath('celerova.label.list'), { includeArchived: true })),
    );
    setLabels(Array.isArray(body.labels) ? (body.labels as LabelItem[]) : []);
  }, [fetcher]);

  useEffect(() => {
    let alive = true;
    load().catch((err: unknown) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { alive = false; };
  }, [load]);

  const createNew = async (): Promise<boolean> => {
    setError('');
    setNotice('');
    if (!name.trim()) {
      setError('请输入标签名称');
      return false;
    }
    try {
      await readBody(await fetcher(apiPath('celerova.label.create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), colorToken }),
      }));
      setName('');
      setColorToken('gray');
      await load();
      setNotice('标签已创建');
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const toggleArchive = async (item: LabelItem) => {
    setError('');
    try {
      await readBody(await fetcher(apiPath('celerova.label.update', { id: item.id }), {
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
    <>
      <Card
        title="标签字典"
        description="标签是任务的多值分类字段，可被筛选与分组，不授予额外权限；归档标签保留历史关联。"
        extra={
          <Button text="新建标签" icon="plus" variant="primary" size="small" onClick={() => { setError(''); setCreateOpen(true); }} />
        }
      >
        <div style={{ display: 'grid', gap: 14, marginTop: 8 }}>
          {error && !createOpen ? <Message content={error} variant="error" /> : null}
          {notice ? <Message content={notice} variant="success" /> : null}

          {labels.length === 0 ? (
            <div className="field-draft-locked-note" style={{ justifyContent: 'flex-start' }}>
              <span style={{ fontSize: 14, color: 'var(--muted-foreground)' }}>暂无标签，可点击右上角「新建标签」创建。</span>
            </div>
          ) : (
            <div className="label-chip-list">
              {labels.map((item) => (
                <div key={item.id} data-label-row={item.id} className="label-chip-row">
                  <HoverCard
                    side="bottom"
                    align="start"
                    openDelay={250}
                    content={(
                      <div className="hc-body" data-testid={`label-hover-card-${item.id}`}>
                        <div className="hc-head">
                          <span className="hc-label-inline">
                            <span className="label-dot" style={{ background: LABEL_DOT_COLORS[item.colorToken] ?? 'var(--muted-foreground)' }} aria-hidden="true" />
                            <strong className="hc-title">{item.name}</strong>
                          </span>
                          <Badge text={item.lifecycle === 'archived' ? '已归档' : '启用中'} tone={item.lifecycle === 'archived' ? 'neutral' : 'success'}  />
                        </div>
                        <div className="hc-meta">{item.taskCount !== undefined ? `关联任务：${item.taskCount} 个` : '关联任务数未统计'}</div>
                        <p className="hc-desc">标签仅用于任务分类与筛选，不授予额外权限。</p>
                      </div>
                    )}
                  >
                    <span className="label-chip-summary">
                      <span className="label-dot" style={{ background: LABEL_DOT_COLORS[item.colorToken] ?? 'var(--muted-foreground)' }} aria-hidden="true" />
                      <Badge text={item.name} tone="info"  />
                      {item.lifecycle === 'archived' && <Badge text="已归档" variant="secondary" />}
                      {item.taskCount !== undefined && <span className="label-count-text">{item.taskCount} 个任务</span>}
                    </span>
                  </HoverCard>
                  <IconButton
                    className={`label-row-action${item.lifecycle === 'archived' ? ' label-row-restore' : ' label-row-archive'}`}
                    variant="ghost"
                    size="icon-sm"
                    label={item.lifecycle === 'archived' ? '恢复' : '归档'}
                    tooltip={item.lifecycle === 'archived' ? '恢复标签' : '归档标签'}
                    icon={<Icon name={item.lifecycle === 'archived' ? 'rotate-ccw' : 'trash'} size={14} />}
                    onClick={() => void toggleArchive(item)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Dialog open={createOpen} onOpenChange={(open: boolean) => { if (!open) setCreateOpen(false); }}>
        <DialogContent data-testid="label-create-dialog" className="label-create-dialog sm:max-w-xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>新建标签</DialogTitle>
          </DialogHeader>
          <div className="label-dialog-form">
            <div className="ms-field">
              <label className="ms-label" htmlFor="label-new-name">标签名称<span className="ms-required">*</span></label>
              <Input
                id="label-new-name"
                ariaLabel="新标签名称"
                size="middle"
                value={name}
                placeholder="输入标签名称，如：紧急修复"
                onChange={setName}
                onSearch={() => void createNew().then((ok) => { if (ok) setCreateOpen(false); })}
              />
            </div>
            <div className="ms-field">
              <label className="ms-label" htmlFor="label-new-color">标签颜色</label>
              <ColorPicker
                id="label-new-color"
                className="label-color-picker"
                value={labelColorTokenToHex(colorToken)}
                presets={LABEL_COLOR_PRESETS}
                onChange={(hex) => setColorToken(labelHexToColorToken(hex))}
              />
              <span className="label-color-selected-note">
                <span className="label-dot" style={{ background: LABEL_DOT_COLORS[colorToken] ?? 'var(--muted-foreground)' }} aria-hidden="true" />
                <span>已选：{LABEL_TOKEN_NAMES[colorToken] ?? '灰色'}</span>
              </span>
            </div>
            {error ? <Message content={error} variant="error" /> : null}
          </div>
          <DialogFooter>
            <Button text="取消" size="small" variant="text" className="btn-quiet" onClick={() => setCreateOpen(false)} />
            <Button
              text="确认新建"
              icon="plus"
              size="middle"
              variant="primary"
              onClick={() => void createNew().then((ok) => { if (ok) setCreateOpen(false); })}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
