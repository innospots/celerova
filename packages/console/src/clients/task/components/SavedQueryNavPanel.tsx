'use client';

import { Badge, Button, Card, Checkbox, Empty, Icon, Input, Message, Popconfirm, Segmented } from '@pactor-app/ui/components';
import { IconButton } from '@pactor-app/ui/ui';
import { useCallback, useEffect, useState } from 'react';

import { apiPath, withQuery } from '../../shared/api/contract-path'
import type { FilterAstNode, QuerySortItem } from '../../shared/models/task-view-types'
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils'
import { dimensionGroupToFilter } from '../models/saved-query-utils'

interface NavEntryItem {
  id: string;
  kind: 'savedQuery' | 'dimension' | 'milestone';
  refId: string;
  fieldId: string;
  value?: string;
  title: string;
  version: number;
  broken?: boolean;
  resolvedLabel: string;
  health?: { valid: boolean; issues: string[] };
}

interface SavedQueryItem {
  id: string;
  name: string;
  share: 'personal' | 'team';
  version: number;
  canEdit: boolean;
  health?: { valid: boolean; issues: string[] };
}

interface DimGroup {
  key: string;
  value: unknown;
  label: string;
  count: number;
}

export interface AppliedSavedSpec {
  filter?: FilterAstNode;
  sort?: QuerySortItem[];
}

async function readBody(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  return body;
}

export function SavedQueryNavPanel(props: {
  activeFilter?: FilterAstNode;
  activeSort?: QuerySortItem[];
  onApplySpec: (spec: AppliedSavedSpec, label?: string) => void;
  onOpenMilestone?: () => void;
  fetcher?: FieldsFetcher;
}) {
  if (!props.fetcher) throw new Error('SavedQueryNavPanel requires the console fetcher')
  const fetcher = props.fetcher
  const { onApplySpec } = props;

  const [entries, setEntries] = useState<NavEntryItem[]>([]);
  const [savedQueries, setSavedQueries] = useState<SavedQueryItem[]>([]);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveShare, setSaveShare] = useState<'personal' | 'team'>('personal');
  const [pinAfterSave, setPinAfterSave] = useState(true);

  const [openDimId, setOpenDimId] = useState<string | null>(null);
  const [dimGroupsMap, setDimGroupsMap] = useState<Record<string, DimGroup[]>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async () => {
    const [navBody, sqBody] = await Promise.all([
      fetcher(apiPath('celerova.navigation.list')).then(readBody),
      fetcher(apiPath('celerova.saved-query.list')).then(readBody),
    ]);
    setEntries(Array.isArray(navBody.entries) ? (navBody.entries as NavEntryItem[]) : []);
    setSavedQueries(Array.isArray(sqBody.savedQueries) ? (sqBody.savedQueries as SavedQueryItem[]) : []);
  }, [fetcher]);

  useEffect(() => {
    let alive = true;
    loadAll().catch((err: unknown) => {
      if (alive) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { alive = false; };
  }, [loadAll]);

  const runSafe = async (fn: () => Promise<void>) => {
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveCurrent = () =>
    runSafe(async () => {
      if (!saveName.trim()) throw new Error('请输入过滤标签名称');
      const createdBody = await readBody(await fetcher(apiPath('celerova.saved-query.create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: saveName.trim(),
          share: saveShare,
          ...(props.activeFilter !== undefined ? { filter: props.activeFilter } : {}),
          sort: props.activeSort ?? [],
        }),
      }));
      const created = createdBody.savedQuery as { id: string } | undefined;
      if (pinAfterSave && created) {
        await readBody(await fetcher(apiPath('celerova.navigation.create'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'savedQuery', refId: created.id }),
        }));
      }
      await loadAll();
      setSaveName('');
      setShowSaveForm(false);
      setNotice('过滤标签已保存');
    });

  const applySavedQuery = async (id: string) => {
    await runSafe(async () => {
      const body = await readBody(await fetcher(apiPath('celerova.saved-query.get', { id })))
      const sq = body.savedQuery as { name: string; filter?: FilterAstNode | null; sort?: QuerySortItem[]; health?: { valid: boolean; issues: string[] } } | undefined;
      if (!sq || (sq.health && !sq.health.valid)) {
        const issues = sq?.health?.issues?.join('、') || '引用资源已失效';
        setError(`该过滤标签配置已失效：${issues}，请先修复后再应用`);
        return;
      }
      onApplySpec({ ...(sq.filter ? { filter: sq.filter } : {}), sort: sq.sort ?? [] }, sq.name);
      setNotice(`已应用过滤标签：${sq.name}`);
    });
  };

  const pinDimension = (fieldId: string) =>
    runSafe(async () => {
      await readBody(await fetcher(apiPath('celerova.navigation.create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'dimension', fieldId }),
      }));
      await loadAll();
      setNotice('维度已固定到导航');
    });

  const pinSavedQuery = (id: string) =>
    runSafe(async () => {
      await readBody(await fetcher(apiPath('celerova.navigation.create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'savedQuery', refId: id }),
      }));
      await loadAll();
      setNotice('已固定到导航');
    });

  const unpinEntry = (entry: NavEntryItem) =>
    runSafe(async () => {
      await readBody(await fetcher(apiPath('celerova.navigation.delete', { id: entry.id }), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: entry.version }),
      }));
      if (openDimId === entry.id) setOpenDimId(null);
      await loadAll();
      setNotice('已取消固定');
    });

  const deleteQuery = (q: SavedQueryItem) =>
    runSafe(async () => {
      await readBody(await fetcher(apiPath('celerova.saved-query.delete', { id: q.id }), {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedVersion: q.version }),
      }));
      await loadAll();
      setNotice('过滤标签已删除');
    });

  const onDimensionMainClick = async (entry: NavEntryItem) => {
    if (entry.broken) {
      setError('该导航入口已失效，请取消固定或重新配置');
      return;
    }
    if (entry.value !== undefined) {
      onApplySpec({ filter: { kind: 'cond', fieldId: entry.fieldId, op: 'eq', value: entry.value } }, `${entry.title}`);
      return;
    }
    if (openDimId === entry.id) {
      setOpenDimId(null);
      return;
    }
    await runSafe(async () => {
      const body = await readBody(await fetcher(withQuery(apiPath('celerova.navigation.list-dimension-values'), { fieldId: entry.fieldId })))
      setDimGroupsMap((prev) => ({ ...prev, [entry.fieldId]: Array.isArray(body.groups) ? (body.groups as DimGroup[]) : [] }));
      setOpenDimId(entry.id);
    });
  };

  return (
    <div data-testid="saved-query-nav-panel" className="tb-nav-sticky">
      <Card
        title="过滤标签与导航"
        description="保存筛选条件，固定常用维度与入口；仅筛选当前账号可见数据。"
        extra={(
          <Button
            text="保存当前筛选"
            icon="bookmark"
            variant="text"
            size="small"
            className={`btn-quiet saved-query-save-trigger${showSaveForm ? ' btn-quiet-active' : ''}`}
            onClick={() => { setShowSaveForm((v) => !v); setError(''); setNotice(''); }}
          />
        )}
      >
        <div style={{ display: 'grid', gap: 12, marginTop: 4 }}>
          {showSaveForm && (
            <div data-testid="save-query-form" className="saved-query-save-form">
              <div className="saved-query-save-hint">
                {props.activeFilter ? '将保存当前已应用的筛选条件' : '当前未设置额外筛选条件'}
              </div>
              <Input ariaLabel="过滤标签名称" value={saveName} placeholder="输入过滤标签名称" onChange={setSaveName} />
              <Segmented
                options={[{ label: '个人', value: 'personal' }, { label: '团队共享', value: 'team' }]}
                value={saveShare}
                onChange={(v) => setSaveShare(v as 'personal' | 'team')}
              />
              <Checkbox label="保存后固定到导航" value={pinAfterSave} onChange={setPinAfterSave} />
              <div className="saved-query-save-actions">
                <Button text="取消" variant="text" size="small" className="btn-quiet" onClick={() => setShowSaveForm(false)} />
                <Button text="保存过滤标签" icon="save" variant="primary" size="small" className="saved-query-submit-btn" onClick={() => void handleSaveCurrent()} />
              </div>
            </div>
          )}

          {error ? <Message content={error} variant="error" /> : null}
          {notice ? <Message content={notice} variant="success" /> : null}

          <div style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>快速固定维度</span>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <Button text="固定优先级" size="small" variant="text" className="btn-quiet" onClick={() => void pinDimension('priority')} />
              <Button text="固定状态" size="small" variant="text" className="btn-quiet" onClick={() => void pinDimension('statusCategory')} />
              <Button text="固定负责人" size="small" variant="text" className="btn-quiet" onClick={() => void pinDimension('assignee')} />
              <Button text="固定标签" size="small" variant="text" className="btn-quiet" onClick={() => void pinDimension('labelIds')} />
            </div>
          </div>

          <div style={{ display: 'grid', gap: 6 }}>
            <strong style={{ fontSize: 14 }}>固定导航</strong>
            <div data-testid="pinned-nav-list" style={{ display: 'grid', gap: 8 }}>
              {entries.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>暂无固定入口，可固定上方维度或保存筛选。</div>
              ) : entries.map((entry) => (
                <div key={entry.id} data-nav-entry={entry.id} className="row-reveal-host saved-query-item">
                  <div className="saved-query-item-head">
                    <div className="saved-query-item-info">
                      {entry.kind === 'savedQuery' ? (
                        <Button text={entry.title || entry.resolvedLabel} variant="link" size="small" className="ledger-link-btn saved-query-name-btn" onClick={() => void applySavedQuery(entry.refId)} />
                      ) : entry.kind === 'dimension' ? (
                        <Button text={entry.title || entry.resolvedLabel} variant="link" size="small" className="ledger-link-btn saved-query-name-btn" onClick={() => void onDimensionMainClick(entry)} />
                      ) : (
                        <Button
                          text={entry.resolvedLabel}
                          variant="link"
                          size="small"
                          className="ledger-link-btn saved-query-name-btn"
                          onClick={() => (props.onOpenMilestone ? props.onOpenMilestone() : window.location.assign('/milestones'))}
                        />
                      )}
                      {entry.broken && <Badge text="配置失效" variant="destructive" />}
                    </div>
                    <div className="row-reveal-actions saved-query-item-actions">
                      <IconButton
                        icon={<Icon name="pin-off" size={14} />}
                        label="取消固定"
                        tooltip="取消固定"
                        variant="ghost"
                        size="icon-xs"
                        className="saved-query-icon-btn"
                        onClick={() => void unpinEntry(entry)}
                      />
                    </div>
                  </div>
                  {entry.kind === 'dimension' && openDimId === entry.id && (
                    <div data-dim-values={entry.fieldId} className="saved-query-dim-values">
                      {(dimGroupsMap[entry.fieldId] ?? []).map((g) => (
                        <div key={g.key} data-dim-value={String(g.key)}>
                          <Button
                            text={`${g.label}（${g.count}）`}
                            size="small"
                            variant="text"
                            className="btn-quiet saved-query-dim-btn"
                            onClick={() => onApplySpec({ filter: dimensionGroupToFilter(entry.fieldId, g) }, `${entry.title} / ${g.label}`)}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gap: 6, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
            <strong style={{ fontSize: 14 }}>过滤标签库</strong>
            <div data-testid="saved-query-list" style={{ display: 'grid', gap: 8 }}>
              {savedQueries.length === 0 ? (
                <Empty title="暂无保存的过滤标签" />
              ) : savedQueries.map((q) => (
                <div key={q.id} data-sq-id={q.id} className="row-reveal-host saved-query-item">
                  <div className="saved-query-item-head">
                    <div className="saved-query-item-info">
                      <Button text={q.name} variant="link" size="small" className="ledger-link-btn saved-query-name-btn" onClick={() => void applySavedQuery(q.id)} />
                      <Badge text={q.share === 'team' ? '团队' : '个人'} variant="outline" />
                      {q.health && !q.health.valid && <Badge text="配置失效" variant="destructive" />}
                    </div>
                    <div className="row-reveal-actions saved-query-item-actions">
                      <IconButton
                        icon={<Icon name="pin" size={14} />}
                        label="固定"
                        tooltip="固定到导航"
                        variant="ghost"
                        size="icon-xs"
                        className="saved-query-icon-btn"
                        onClick={() => void pinSavedQuery(q.id)}
                      />
                      {q.canEdit && (
                        <Popconfirm
                          title={`确认删除过滤标签「${q.name}」？`}
                          description="删除后不可恢复，已固定到导航的对应入口也会一并清理。"
                          confirmText="删除"
                          cancelText="取消"
                          danger
                          onConfirm={() => void deleteQuery(q)}
                        >
                          <IconButton
                            icon={<Icon name="trash" size={14} />}
                            label="删除"
                            tooltip="删除过滤标签"
                            variant="ghost"
                            size="icon-xs"
                            className="saved-query-icon-btn saved-query-delete-btn"
                          />
                        </Popconfirm>
                      )}
                    </div>
                  </div>
                  {q.health && !q.health.valid && q.health.issues.length > 0 && (
                    <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{q.health.issues.join('；')}</div>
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
