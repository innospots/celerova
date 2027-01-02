import { Badge, Button, Checkbox, Input, Message, Select, Text } from '@pactor-app/ui/components';
import { useState } from 'react';

import type { FieldDefinitionDraft } from '../../shared/models/field-dictionary-utils';

const VALUE_TYPE_OPTIONS = [
  { label: 'text', value: 'text' },
  { label: 'markdown', value: 'markdown' },
  { label: 'enum', value: 'enum' },
  { label: 'number', value: 'number' },
  { label: 'boolean', value: 'boolean' },
  { label: 'date', value: 'date' },
  { label: 'datetime', value: 'datetime' },
  { label: 'user', value: 'user' },
  { label: 'url', value: 'url' },
];

const CAPABILITY_ITEMS: Array<{ key: keyof FieldDefinitionDraft['capabilities']; label: string }> = [
  { key: 'filter', label: '筛选' },
  { key: 'sort', label: '排序' },
  { key: 'group', label: '分组' },
  { key: 'aggregate', label: '汇总' },
  { key: 'navigation', label: '导航' },
];

export function FieldDraftEditor(props: {
  value: FieldDefinitionDraft;
  onChange: (next: FieldDefinitionDraft) => void;
  onSave: (draft: FieldDefinitionDraft) => Promise<void> | void;
  lockValueType?: boolean;
  lockedValues?: string[];
  keyInput?: string;
  onKeyInputChange?: (v: string) => void;
  onCancel?: () => void;
}) {
  const { value } = props;
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const patch = (partial: Partial<FieldDefinitionDraft>) => {
    props.onChange({ ...value, ...partial });
  };

  const handleTypeChange = (nextType: string) => {
    if (props.lockValueType) return;
    const vt = nextType as FieldDefinitionDraft['valueType'];
    const multiAllowed = vt === 'enum' || vt === 'user';
    const options =
      vt === 'enum'
        ? value.options && value.options.length > 0
          ? value.options
          : [
              { value: 'opt_a', label: '选项 A', active: true },
              { value: 'opt_b', label: '选项 B', active: true },
            ]
        : undefined;
    const nextDraft: FieldDefinitionDraft = {
      ...value,
      valueType: vt,
      cardinality: multiAllowed ? value.cardinality : 'single',
    };
    if (options === undefined) {
      delete nextDraft.options;
    } else {
      nextDraft.options = options;
    }
    delete nextDraft.deprecatedOptionMap;
    props.onChange(nextDraft);
  };

  type DraftOption = NonNullable<FieldDefinitionDraft['options']>[number];
  const updateOption = (index: number, partial: Partial<DraftOption>) => {
    const next = (value.options ?? []).map((o, i) => (i === index ? { ...o, ...partial } : o));
    patch({ options: next });
  };

  const addOption = () => {
    const existing = new Set((value.options ?? []).map((o) => o.value));
    let seq = (value.options ?? []).length + 1;
    while (existing.has(`opt_${seq}`)) seq += 1;
    patch({
      options: [...(value.options ?? []), { value: `opt_${seq}`, label: `选项 ${seq}`, active: true }],
    });
  };

  const options = value.options ?? [];
  const values = options.map((o) => o.value.trim());
  const enumValid =
    value.valueType !== 'enum' ||
    (options.length > 0 &&
      options.every((o) => o.value.trim() !== '' && o.label.trim() !== '') &&
      new Set(values).size === values.length);
  const canSave = value.name.trim() !== '' && enumValid && !saving;

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setSaveError('');
    try {
      await props.onSave(value);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-testid="field-draft-editor" className="field-draft-editor">
      <div className="field-draft-row-2">
        <div className="field-draft-item">
          <label className="field-draft-label" htmlFor="field-draft-name">字段名称<span className="ms-required">*</span></label>
          <Input id="field-draft-name" ariaLabel="field-name" value={value.name} placeholder="输入字段中文或英文名称" onChange={(v) => patch({ name: v })} size="middle" maxLength={60} />
        </div>
        <div className="field-draft-item">
          <label className="field-draft-label" htmlFor="field-key-input">语义键（key）</label>
          <Input
            id="field-key-input"
            ariaLabel="field-key"
            value={props.keyInput ?? ''}
            disabled={Boolean(props.lockValueType)}
            placeholder="默认与字段 ID 相同"
            onChange={(v) => props.onKeyInputChange?.(v)}
            size="middle"
          />
          <p className="field-draft-hint">用于接口写入与表达式引用，创建后不可修改</p>
        </div>
      </div>

      <div className="field-draft-item">
        <label className="field-draft-label" htmlFor="field-draft-desc">字段描述<span className="field-draft-optional">（可选）</span></label>
        <Input id="field-draft-desc" ariaLabel="field-description" value={value.description ?? ''} placeholder="补充字段用途说明，帮助团队理解字段含义" onChange={(v) => patch({ description: v })} size="middle" />
      </div>

      <div className="field-draft-row-3">
        <div className="field-draft-item">
          <span className="field-draft-label">值类型</span>
          <Select
            id="field-value-type-select"
            size="middle"
            options={VALUE_TYPE_OPTIONS}
            value={value.valueType}
            disabled={Boolean(props.lockValueType)}
            allowClear={false}
            onChange={(v) => handleTypeChange(String(v))}
          />
        </div>
        <div className="field-draft-item">
          <span className="field-draft-label">单多值</span>
          <Select
            id="field-cardinality-select"
            size="middle"
            options={[
              { label: '单值', value: 'single' },
              { label: '多值', value: 'multiple' },
            ]}
            value={value.cardinality}
            disabled={props.lockValueType || (value.valueType !== 'enum' && value.valueType !== 'user')}
            allowClear={false}
            onChange={(v) => patch({ cardinality: String(v) === 'multiple' ? 'multiple' : 'single' })}
          />
        </div>
        <div className="field-draft-item">
          <span className="field-draft-label">默认值表达式</span>
          <Input
            ariaLabel="field-default-expr"
            value={value.defaultValueExpr ?? ''}
            placeholder="${...}（可选）"
            onChange={(v) => patch({ defaultValueExpr: v })}
            size="middle"
          />
        </div>
      </div>

      {props.lockValueType ? (
        <div data-type-locked="true" className="field-draft-locked-note">
          <Badge text="类型已锁定" tone="neutral"  />
          <Text size="small" type="secondary">已有字段的数据类型、单多值与语义键不可修改。</Text>
        </div>
      ) : null}

      <div className="field-draft-caps">
        <span className="field-draft-label">字段能力</span>
        <div className="field-draft-caps-row">
          {CAPABILITY_ITEMS.map((c) => (
            <span key={c.key} data-capability={c.key}>
              <Checkbox
                label={c.label}
                value={Boolean(value.capabilities[c.key])}
                onChange={(checked) => patch({ capabilities: { ...value.capabilities, [c.key]: checked } })}
              />
            </span>
          ))}
        </div>
      </div>

      {value.valueType === 'enum' ? (
        <div data-enum-options-section="true" className="field-draft-options">
          <div className="field-draft-options-head">
            <span className="field-draft-label">枚举选项（{options.length}）</span>
            <Button text="添加选项" icon="plus" size="small" variant="text" className="btn-quiet" onClick={addOption} />
          </div>
          <div className="field-draft-option-labels" aria-hidden="true">
            <span>选项值（value）</span>
            <span>显示名称（label）</span>
            <span>状态</span>
            <span>操作</span>
          </div>
          {options.map((o, index) => {
            const locked = props.lockedValues?.includes(o.value) ?? false;
            return (
              <div key={`${o.value}-${index}`} className="field-draft-option-row" data-option-index={index}>
                <Input
                  ariaLabel={`option-value-${index}`}
                  size="small"
                  value={o.value}
                  disabled={locked}
                  placeholder="如 opt_1"
                  onChange={(v) => updateOption(index, { value: v })}
                />
                <Input
                  ariaLabel={`option-label-${index}`}
                  size="small"
                  value={o.label}
                  placeholder="如 选项 A"
                  onChange={(v) => updateOption(index, { label: v })}
                />
                <Checkbox label="启用" value={o.active !== false} onChange={(checked) => updateOption(index, { active: checked })} />
                {locked ? (
                  <Badge text="已锁定" tone="neutral"  />
                ) : (
                  <Button text="移除" size="small" variant="text" className="btn-quiet btn-quiet-danger" onClick={() => patch({ options: options.filter((_, i) => i !== index) })} />
                )}
              </div>
            );
          })}
          {options.some((o) => o.active === false) ? (
            <div className="field-draft-deprecated">
              {options.filter((o) => o.active === false).map((o) => (
                <div key={`dep-${o.value}`} className="field-draft-deprecated-row">
                  <Text size="small" type="secondary">{`已停用「${o.label}」映射到`}</Text>
                  <Select
                    id={`deprecated-target-${o.value}`}
                    size="small"
                    options={[
                      { label: '不映射', value: '__none__' },
                      ...options.filter((t) => t.active !== false && t.value !== o.value).map((t) => ({ label: t.label, value: t.value })),
                    ]}
                    value={value.deprecatedOptionMap?.[o.value] ?? '__none__'}
                    allowClear={false}
                    onChange={(v) => {
                      const nextMap = { ...(value.deprecatedOptionMap ?? {}) };
                      if (String(v) === '__none__') delete nextMap[o.value];
                      else nextMap[o.value] = String(v);
                      patch({ deprecatedOptionMap: nextMap });
                    }}
                  />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {saveError ? <Message content={saveError} variant="error" /> : null}

      <div className="field-draft-footer">
        <Text size="small" type="secondary">{value.name.trim() ? '保存后将同步更新到属性字典' : '填写字段名称后即可保存'}</Text>
        <div className="field-draft-footer-btns">
          {props.onCancel ? <Button text="取消" size="middle" disabled={saving} onClick={props.onCancel} /> : null}
          <span data-save-field-definition>
            <Button text="保存字段" icon="save" variant="primary" size="middle" loading={saving} disabled={!canSave} onClick={() => void handleSave()} />
          </span>
        </div>
      </div>
    </div>
  );
}
