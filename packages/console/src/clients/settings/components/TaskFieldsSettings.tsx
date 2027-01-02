import type { FieldDefinitionDraft } from '@pactor-app/blocks';
import { Badge, Button, Card, Checkbox, Empty, HoverCard, Message, Segmented } from '@pactor-app/ui/components';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@pactor-app/ui/ui';
import { useCallback, useEffect, useState } from 'react';

import { apiPath, withQuery } from '../../shared/api/contract-path';
import { FieldDraftEditor } from './FieldDraftEditor';
import { LabelDictionaryCard } from './LabelDictionaryCard';
import {
  draftToFieldPayload,
  fieldApiToDraft,
  type FieldApiRecord,
  type FieldsFetcher,
  type TypeBindingItem,
} from '../../shared/models/field-dictionary-utils';

export type { FieldsFetcher };

const PRESET_TYPES = [
  { id: 'Task', label: 'Task' },
  { id: 'Feature', label: 'Feature' },
  { id: 'Bug', label: 'Bug' },
  { id: 'Test', label: 'Test' },
  { id: 'Review', label: 'Review' },
  { id: 'Request', label: 'Request' },
];

const QUICK_TYPES: Array<{ key: string; label: string; valueType: FieldDefinitionDraft['valueType']; cardinality: 'single' | 'multiple' }> = [
  { key: 'enum-single', label: '单选', valueType: 'enum', cardinality: 'single' },
  { key: 'enum-multiple', label: '多选', valueType: 'enum', cardinality: 'multiple' },
  { key: 'text', label: '文本', valueType: 'text', cardinality: 'single' },
  { key: 'number', label: '数字', valueType: 'number', cardinality: 'single' },
  { key: 'date', label: '日期', valueType: 'date', cardinality: 'single' },
  { key: 'user', label: '人员', valueType: 'user', cardinality: 'single' },
];

function newFieldId(): string {
  return `fld_${Math.random().toString(36).slice(2, 10)}`;
}

function createDraft(valueType: FieldDefinitionDraft['valueType'], cardinality: 'single' | 'multiple'): FieldDefinitionDraft {
  return {
    fieldId: newFieldId(),
    name: '',
    description: '',
    valueType,
    cardinality,
    capabilities: {
      filter: true,
      sort: true,
      group: valueType === 'enum',
      aggregate: valueType === 'number',
      navigation: valueType === 'enum',
    },
    ...(valueType === 'enum'
      ? {
          options: [
            { value: 'opt_a', label: '选项 A', active: true },
            { value: 'opt_b', label: '选项 B', active: true },
          ],
        }
      : {}),
  };
}

async function parseJsonOrThrow(res: Response): Promise<Record<string, unknown>> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
  }
  return body;
}

export function TaskFieldsSettings(props: { fetcher: FieldsFetcher }) {
  const fetcher = props.fetcher;
  const [fields, setFields] = useState<FieldApiRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');
  const [listError, setListError] = useState('');
  const [draft, setDraft] = useState<FieldDefinitionDraft | null>(null);
  const [editingExisting, setEditingExisting] = useState(false);
  const [keyInput, setKeyInput] = useState('');

  const [bindingTypeId, setBindingTypeId] = useState('Task');
  const [bindings, setBindings] = useState<TypeBindingItem[]>([]);
  const [bindingOverrides, setBindingOverrides] = useState<Record<string, { enabled?: boolean; required?: boolean }>>({});
  const [bindingNotice, setBindingNotice] = useState('');
  const [bindingError, setBindingError] = useState('');

  const loadFields = useCallback(async () => {
    const res = await fetcher(
      withQuery(apiPath('celerova.field.list'), { includeArchived: true }),
    );
    const body = await parseJsonOrThrow(res);
    const list = Array.isArray(body.fields) ? (body.fields as FieldApiRecord[]) : [];
    setFields(list);
  }, [fetcher]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetcher(withQuery(apiPath('celerova.field.list'), { includeArchived: true }))
      .then((res) => parseJsonOrThrow(res))
      .then((body) => {
        if (!alive) return;
        setFields(Array.isArray(body.fields) ? (body.fields as FieldApiRecord[]) : []);
        setListError('');
      })
      .catch((err: unknown) => {
        if (alive) setListError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [fetcher]);

  useEffect(() => {
    let alive = true;
    fetcher(apiPath('celerova.field.get-task-type-fields', { typeId: bindingTypeId }))
      .then((res) => parseJsonOrThrow(res))
      .then((body) => {
        if (!alive) return;
        setBindings(Array.isArray(body.bindings) ? (body.bindings as TypeBindingItem[]) : []);
        setBindingOverrides({});
      })
      .catch((err: unknown) => {
        if (alive) setBindingError(`加载绑定失败：${err instanceof Error ? err.message : String(err)}`);
      });
    return () => {
      alive = false;
    };
  }, [bindingTypeId, fetcher]);

  const renderFieldHoverCard = (f: FieldApiRecord) => {
    const caps = f.capabilities ?? {};
    const capLabels: Array<{ on: boolean; label: string }> = [
      { on: caps.filter !== false, label: '筛选' },
      { on: caps.sort === true, label: '排序' },
      { on: caps.group !== false, label: '分组' },
      { on: caps.aggregate === true, label: '汇总' },
      { on: caps.navigation === true, label: '导航' },
    ];
    const activeCaps = capLabels.filter((c) => c.on);
    const options = f.options ?? [];
    return (
      <div className="hc-body" data-testid={`field-hover-card-${f.fieldId}`}>
        <div className="hc-head">
          <strong className="hc-title">{f.label}</strong>
          <Badge text={f.lifecycle === 'archived' ? '已归档' : '启用中'} tone={f.lifecycle === 'archived' ? 'neutral' : 'success'}  />
        </div>
        <div className="hc-meta">{`key：${f.key || f.fieldId} · ${f.valueType}${f.cardinality === 'multiple' ? '（多值）' : '（单值）'}`}</div>
        {f.description ? <p className="hc-desc">{f.description}</p> : null}
        <div className="hc-tags">
          {activeCaps.map((c) => (
            <Badge key={c.label} text={c.label} tone="info"  />
          ))}
        </div>
        {options.length > 0 ? (
          <div className="hc-options">
            {options.slice(0, 6).map((o) => (
              <Badge key={o.value} text={o.active === false ? `${o.label}（停用）` : o.label} tone="neutral"  />
            ))}
            {options.length > 6 ? <span className="hc-more">{`等 ${options.length} 项`}</span> : null}
          </div>
        ) : null}
        <div className="hc-foot">点击右侧「编辑」可修改完整字段定义</div>
      </div>
    );
  };

  const startNewDraft = (valueType: FieldDefinitionDraft['valueType'], cardinality: 'single' | 'multiple') => {
    setEditingExisting(false);
    setKeyInput('');
    setDraft(createDraft(valueType, cardinality));
    setNotice('');
  };

  const handleSaveDraft = async (value: FieldDefinitionDraft) => {
    if (editingExisting) {
      const existing = fields.find((f) => f.fieldId === value.fieldId);
      const res = await fetcher(apiPath('celerova.field.update', { id: value.fieldId }), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draftToFieldPayload(value), expectedVersion: existing?.version }),
      });
      const body = await parseJsonOrThrow(res);
      const saved = body.field as FieldApiRecord | undefined;
      if (saved) {
        setDraft(fieldApiToDraft(saved));
        setKeyInput(saved.key ?? '');
      }
    } else {
      const res = await fetcher(apiPath('celerova.field.create'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...draftToFieldPayload(value),
          fieldId: value.fieldId,
          key: keyInput.trim() || value.fieldId,
        }),
      });
      const body = await parseJsonOrThrow(res);
      const saved = body.field as FieldApiRecord | undefined;
      if (saved) {
        setDraft(fieldApiToDraft(saved));
        setEditingExisting(true);
        setKeyInput(saved.key ?? '');
      }
    }
    await loadFields();
    setNotice('属性已保存');
  };

  const toggleLifecycle = async (field: FieldApiRecord) => {
    const nextLifecycle = field.lifecycle === 'archived' ? 'active' : 'archived';
    try {
      const res = await fetcher(apiPath('celerova.field.update', { id: field.fieldId }), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lifecycle: nextLifecycle, expectedVersion: field.version }),
      });
      await parseJsonOrThrow(res);
      await loadFields();
      setNotice(nextLifecycle === 'archived' ? '属性已归档' : '属性已恢复');
    } catch (err) {
      setListError(err instanceof Error ? err.message : String(err));
    }
  };

  const activeFields = fields.filter((f) => f.lifecycle !== 'archived');
  const lockedValues = editingExisting
    ? (fields.find((f) => f.fieldId === draft?.fieldId)?.options ?? []).map((o) => o.value)
    : undefined;

  const isEnabled = (fieldId: string) =>
    bindingOverrides[fieldId]?.enabled ?? bindings.some((b) => b.fieldId === fieldId);
  const isRequired = (fieldId: string) =>
    bindingOverrides[fieldId]?.required ?? bindings.find((b) => b.fieldId === fieldId)?.required ?? false;

  const handleSaveBindings = async () => {
    setBindingError('');
    try {
      const nextBindings = activeFields
        .filter((f) => isEnabled(f.fieldId))
        .map((f, index) => ({ fieldId: f.fieldId, required: isRequired(f.fieldId), sortOrder: (index + 1) * 10 }));
      const res = await fetcher(
        apiPath('celerova.field.update-task-type-fields', { typeId: bindingTypeId }),
        {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bindings: nextBindings }),
        },
      );
      await parseJsonOrThrow(res);
      setBindings(nextBindings);
      setBindingOverrides({});
      setBindingNotice('类型绑定已保存');
    } catch (err) {
      setBindingError(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div data-testid="task-fields-settings" style={{ display: 'grid', gap: 16 }}>
      <Card
        title="任务属性字典"
        description="一次定义，多类型复用；已有字段的数据类型与选项值锁定，枚举停用不影响历史值回显。"
        extra={
          <Button text="新增属性" icon="plus" variant="primary" onClick={() => startNewDraft('text', 'single')} />
        }
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 14, color: 'var(--muted-foreground)' }}>常用类型：</span>
            {QUICK_TYPES.map((q) => (
              <span key={q.key} data-quick-type={q.key}>
                <Button text={q.label} size="small" onClick={() => startNewDraft(q.valueType, q.cardinality)} />
              </span>
            ))}
          </div>

          {notice ? <Message content={notice} variant="success" /> : null}
          {listError ? <Message content={listError} variant="error" /> : null}

          {loading ? (
            <div>加载中…</div>
          ) : fields.length === 0 ? (
            <Empty title="尚未定义自定义属性" description="点击上方类型卡片快速创建。" />
          ) : (
            <div className="field-dict-grid">
              {fields.map((f) => (
                <div
                  key={f.fieldId}
                  data-field-row={f.fieldId}
                  className="field-dict-card row-reveal-host"
                >
                  <div className="field-dict-card-head">
                    <HoverCard side="bottom" align="start" openDelay={250} content={renderFieldHoverCard(f)}>
                      <div className="field-dict-title-wrap">
                        <strong className="field-dict-title">{f.label}</strong>
                      </div>
                    </HoverCard>
                    <div className="row-reveal-actions field-dict-card-actions">
                      <Button
                        text="编辑"
                        size="small"
                        variant="text"
                        className="btn-quiet"
                        onClick={() => {
                          setEditingExisting(true);
                          setDraft(fieldApiToDraft(f));
                          setKeyInput(f.key ?? '');
                          setNotice('');
                        }}
                      />
                      <Button
                        text={f.lifecycle === 'archived' ? '恢复' : '归档'}
                        size="small"
                        variant="text"
                        className="btn-quiet"
                        onClick={() => void toggleLifecycle(f)}
                      />
                    </div>
                  </div>
                  <div className="field-dict-card-meta">
                    <span className="field-dict-key">{f.key || f.fieldId}</span>
                    <Badge text={`${f.valueType}${f.cardinality === 'multiple' ? '（多值）' : ''}`} variant="outline" />
                    <Badge text={f.lifecycle === 'archived' ? '已归档' : '启用中'} tone={f.lifecycle === 'archived' ? 'neutral' : 'success'} dot />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Dialog open={Boolean(draft)} onOpenChange={(open: boolean) => { if (!open) setDraft(null); }}>
        <DialogContent data-testid="field-draft-dialog" className="field-draft-dialog sm:max-w-3xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>{draft ? (editingExisting ? `编辑属性：${draft.name || draft.fieldId}` : '新建属性') : '新建属性'}</DialogTitle>
          </DialogHeader>
          {draft ? (
            <div className="field-draft-dialog-body">
              <FieldDraftEditor
                value={draft}
                onChange={setDraft}
                onSave={async (next) => {
                  await handleSaveDraft(next);
                  setDraft(null);
                }}
                onCancel={() => setDraft(null)}
                lockValueType={editingExisting}
                {...(lockedValues !== undefined ? { lockedValues } : {})}
                keyInput={keyInput}
                onKeyInputChange={setKeyInput}
              />
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Card
        title="类型字段绑定"
        description="勾选属性并保存后，该任务类型仅可写入这些属性；未启用任何绑定的类型默认允许使用全部启用中的属性。"
        extra={
          <Button text="保存类型绑定" icon="save" variant="primary" onClick={() => void handleSaveBindings()} />
        }
      >
        <div data-testid="type-bindings-card" style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14 }}>适用任务类型</span>
            <div data-testid="binding-type-selector">
              <Segmented
                options={PRESET_TYPES.map((t) => ({ label: t.label, value: t.id }))}
                value={bindingTypeId}
                onChange={(v) => {
                  setBindingNotice('');
                  setBindingError('');
                  setBindingTypeId(String(v));
                }}
              />
            </div>
          </div>
          {activeFields.length === 0 ? (
            <div style={{ fontSize: 14 }}>当前没有启用中的自定义属性。</div>
          ) : (
            <div style={{ display: 'grid', gap: 6 }}>
              {activeFields.map((f) => (
                <div key={f.fieldId} className="settings-soft-row row-reveal-host">
                  <div className="binding-field-title">
                    <strong style={{ fontSize: 14 }}>{f.label}</strong>
                    <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{f.valueType}{f.cardinality === 'multiple' ? '（多值）' : ''}</span>
                  </div>
                  <div className="binding-field-checks">
                  <Checkbox
                    label={`启用 ${f.label}`}
                    value={isEnabled(f.fieldId)}
                    onChange={(checked) =>
                      setBindingOverrides((prev) => ({
                        ...prev,
                        [f.fieldId]: { ...prev[f.fieldId], enabled: checked },
                      }))
                    }
                  />
                  <Checkbox
                    label={`必填 ${f.label}`}
                    value={isEnabled(f.fieldId) && isRequired(f.fieldId)}
                    disabled={!isEnabled(f.fieldId)}
                    onChange={(checked) =>
                      setBindingOverrides((prev) => ({
                        ...prev,
                        [f.fieldId]: { ...prev[f.fieldId], required: checked },
                      }))
                    }
                  />
                  </div>
                </div>
              ))}
            </div>
          )}
          {bindingError ? <Message content={bindingError} variant="error" /> : null}
          {bindingNotice ? <Message content={bindingNotice} variant="success" /> : null}
        </div>
      </Card>

      <LabelDictionaryCard fetcher={fetcher} />
    </div>
  );
}
