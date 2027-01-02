import { Badge, Button, Checkbox, Icon, Message, Segmented, Select, Text } from '@pactor-app/ui/components';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, IconButton } from '@pactor-app/ui/ui';
import { useMemo, useState, type ReactNode } from 'react';

export type FieldAccessLevel = 'hidden' | 'readonly' | 'editable';

export interface FieldAccessFieldItem {
  fieldId: string;
  label: string;
  group?: string;
  sensitive?: boolean;
}

export interface FieldAccessRoleItem {
  roleId: string;
  label: string;
}

export interface FieldAccessRule {
  level: FieldAccessLevel;
  condition?: Record<string, unknown> | undefined;
}

export interface FieldAccessMatrixValue {
  version: number;
  rules: Record<string, Record<string, FieldAccessRule>>;
}

export interface FieldAccessMatrixProps {
  fields: FieldAccessFieldItem[];
  roles: FieldAccessRoleItem[];
  value?: FieldAccessMatrixValue;
  defaultValue?: FieldAccessMatrixValue;
  onChange?: (value: FieldAccessMatrixValue) => void;
  onSave?: (value: FieldAccessMatrixValue) => Promise<void> | void;
  renderConditionEditor?: (args: {
    value: Record<string, unknown> | undefined;
    onChange: (next: Record<string, unknown> | undefined) => void;
  }) => ReactNode;
  conditionFields?: Array<{ fieldId: string; label: string }>;
  readOnly?: boolean;
  locale?: string;
  className?: string;
}

const LEVEL_OPTIONS: Array<{ label: string; value: FieldAccessLevel }> = [
  { label: '隐藏', value: 'hidden' },
  { label: '只读', value: 'readonly' },
  { label: '可编辑', value: 'editable' },
];

const DEFAULT_LEVEL: FieldAccessLevel = 'readonly';

export function FieldAccessMatrix(props: FieldAccessMatrixProps) {
  const readOnly = Boolean(props.readOnly);
  const [innerValue, setInnerValue] = useState<FieldAccessMatrixValue>(() => props.defaultValue ?? { version: 1, rules: {} });
  const value = props.value !== undefined ? props.value : innerValue;

  const [groupFilter, setGroupFilter] = useState('');
  const [onlySensitive, setOnlySensitive] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [selectedCell, setSelectedCell] = useState<{ fieldId: string; roleId: string } | null>(null);
  const [batchTick, setBatchTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');

  const commit = (next: FieldAccessMatrixValue) => {
    if (props.value === undefined) setInnerValue(next);
    setSaveNotice('');
    props.onChange?.(next);
  };

  const hasCondition = (fieldId: string, roleId: string): boolean => {
    const cond = value.rules[fieldId]?.[roleId]?.condition;
    return Boolean(cond && Object.keys(cond).length > 0);
  };

  const getLevel = (fieldId: string, roleId: string): FieldAccessLevel =>
    value.rules[fieldId]?.[roleId]?.level ?? DEFAULT_LEVEL;

  const applyLevels = (fieldIds: string[], roleIds: string[], level: FieldAccessLevel) => {
    const nextRules: FieldAccessMatrixValue['rules'] = { ...value.rules };
    for (const fieldId of fieldIds) {
      const rowRules = { ...(nextRules[fieldId] ?? {}) };
      for (const roleId of roleIds) {
        rowRules[roleId] = { ...rowRules[roleId], level };
      }
      nextRules[fieldId] = rowRules;
    }
    commit({ version: value.version, rules: nextRules });
  };

  const groups = useMemo(() => {
    const list: string[] = [];
    for (const f of props.fields) {
      const g = f.group ?? '';
      if (!list.includes(g)) list.push(g);
    }
    return list;
  }, [props.fields]);

  const filteredFields = useMemo(
    () => props.fields.filter((f) => (groupFilter ? (f.group ?? '') === groupFilter : true) && (!onlySensitive || f.sensitive)),
    [props.fields, groupFilter, onlySensitive],
  );

  const groupedRows = useMemo(() => {
    const order: Array<{ group: string; items: FieldAccessFieldItem[] }> = [];
    for (const f of filteredFields) {
      const g = f.group ?? '';
      const found = order.find((x) => x.group === g);
      if (found) found.items.push(f);
      else order.push({ group: g, items: [f] });
    }
    return order;
  }, [filteredFields]);

  const selectedLevel = selectedCell ? getLevel(selectedCell.fieldId, selectedCell.roleId) : undefined;
  const selectedRule = selectedCell ? value.rules[selectedCell.fieldId]?.[selectedCell.roleId] : undefined;

  const batchSelect = (ariaLabel: string, onSet: (level: FieldAccessLevel) => void, placeholder = '批量设置') => (
    <Select
      key={`${ariaLabel}-${batchTick}`}
      size="small"
      placeholder={placeholder}
      options={LEVEL_OPTIONS}
      value=""
      allowClear={false}
      onChange={(v) => {
        if (!v) return;
        onSet(String(v) as FieldAccessLevel);
        setBatchTick((n) => n + 1);
      }}
    />
  );

  const handleSave = async () => {
    if (!props.onSave || saving || readOnly) return;
    setSaving(true);
    setSaveError('');
    setSaveNotice('');
    try {
      await props.onSave(value);
      setSaveNotice('字段权限配置已保存');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section data-field-access-matrix="true" className={`ledger-soft-panel scheme-pactor-panel ${props.className ?? ''}`} aria-label="字段权限矩阵">
      <div className="scheme-pactor-head">
        <div>
          <h2 className="scheme-panel-title">字段权限矩阵</h2>
          <Text size="small" type="secondary">按字段与角色配置隐藏、只读或可编辑权限，支持按分组或单角色批量设置。</Text>
        </div>
      </div>

      <div className="access-toolbar">
        <div className="access-toolbar-group">
          <span className="field-draft-label">字段分组</span>
          <span className="access-group-select">
            <Select
              id="access-group-filter-select"
              size="small"
              options={[{ label: '全部字段组', value: '__all__' }, ...groups.filter(Boolean).map((g) => ({ label: g, value: g }))]}
              value={groupFilter || '__all__'}
              allowClear={false}
              onChange={(v) => setGroupFilter(String(v) === '__all__' ? '' : String(v))}
            />
          </span>
          <Checkbox label="仅看敏感字段" value={onlySensitive} onChange={setOnlySensitive} />
        </div>
        <span className="access-toolbar-hint">悬停字段行可整行设置；单元格右侧图标配置访问条件</span>
      </div>

      <div className="scheme-table-wrap access-table-wrap">
        <table className="scheme-matrix-table access-table">
          <colgroup>
            <col className="access-col-field" />
            {props.roles.map((role) => <col key={role.roleId} />)}
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className="access-corner-th">字段 / 角色</th>
              {props.roles.map((role) => (
                <th scope="col" key={role.roleId} className="access-role-th">
                  <div className="access-col-head">
                    <span className="access-role-name">{role.label}</span>
                    <span aria-label={`access-column-batch-${role.roleId}`} className="access-col-batch">
                      {batchSelect(`col-${role.roleId}`, (lv) => applyLevels(filteredFields.map((f) => f.fieldId), [role.roleId], lv))}
                    </span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groupedRows.map((g) => {
              const collapsed = collapsedGroups.has(g.group);
              const rows = [
                <tr key={`group-${g.group || '__empty'}`} data-access-group={g.group} className="access-group-row">
                  <td colSpan={props.roles.length + 1}>
                    <span className="access-group-bar">
                      <Button
                        text={g.group || '未分组'}
                        size="small"
                        variant="text"
                        icon={collapsed ? 'chevron-right' : 'chevron-down'}
                        className="access-group-toggle"
                        onClick={() =>
                          setCollapsedGroups((prev) => {
                            const next = new Set(prev);
                            if (next.has(g.group)) next.delete(g.group);
                            else next.add(g.group);
                            return next;
                          })
                        }
                      />
                      <Badge text={`${g.items.length} 项`} tone="neutral" />
                    </span>
                  </td>
                </tr>,
              ];
              if (!collapsed) {
                for (const f of g.items) {
                  rows.push(
                    <tr key={f.fieldId} data-access-field-row={f.fieldId} className="row-reveal-host access-field-row">
                      <th scope="row" className="access-field-th">
                        <div className="access-field-head">
                          <div className="access-field-title">
                            <span>{f.label}</span>
                            {f.sensitive ? <Badge text="敏感" tone="warning" /> : null}
                          </div>
                          <span aria-label={`access-row-batch-${f.fieldId}`} className="access-row-batch row-reveal-actions">
                            {batchSelect(`row-${f.fieldId}`, (lv) => applyLevels([f.fieldId], props.roles.map((r) => r.roleId), lv), '整行设置')}
                          </span>
                        </div>
                      </th>
                      {props.roles.map((role) => {
                        const lv = getLevel(f.fieldId, role.roleId);
                        const conditioned = hasCondition(f.fieldId, role.roleId);
                        return (
                          <td key={role.roleId} className="access-cell-td">
                            <div className="access-cell-stack">
                              <Segmented
                                aria-label={`${f.label}-${role.label}权限`}
                                options={LEVEL_OPTIONS}
                                value={lv}
                                disabled={readOnly}
                                onChange={(next) => applyLevels([f.fieldId], [role.roleId], String(next) as FieldAccessLevel)}
                              />
                              {lv !== 'hidden' ? (
                                <span data-access-condition={`${f.fieldId}:${role.roleId}`} className="access-condition-wrap">
                                  <IconButton
                                    icon={<Icon name="filter" size={13} />}
                                    label={`${f.label}-${role.label}访问条件`}
                                    tooltip={conditioned ? '已配置访问条件，点击编辑' : '设置访问条件'}
                                    variant="ghost"
                                    size="icon-xs"
                                    className={`access-condition-btn${conditioned ? ' access-condition-active' : ''}`}
                                    onClick={() => setSelectedCell({ fieldId: f.fieldId, roleId: role.roleId })}
                                  />
                                </span>
                              ) : null}
                            </div>
                          </td>
                        );
                      })}
                    </tr>,
                  );
                }
              }
              return rows;
            })}
          </tbody>
        </table>
      </div>

      {saveError ? <Message content={saveError} variant="error" /> : null}
      {saveNotice ? <Message content={saveNotice} variant="success" /> : null}

      <Dialog open={Boolean(selectedCell && selectedLevel !== 'hidden')} onOpenChange={(open: boolean) => { if (!open) setSelectedCell(null); }}>
        <DialogContent data-testid="access-condition-dialog" className="access-condition-dialog sm:max-w-xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>
              {selectedCell
                ? `访问条件：${props.fields.find((f) => f.fieldId === selectedCell.fieldId)?.label ?? selectedCell.fieldId} · ${props.roles.find((r) => r.roleId === selectedCell.roleId)?.label ?? selectedCell.roleId}`
                : '访问条件'}
            </DialogTitle>
          </DialogHeader>
          {selectedCell ? (
            <div className="label-dialog-form" data-access-condition-panel="true">
              <div className="scheme-dialog-summary">
                <Badge text={props.fields.find((f) => f.fieldId === selectedCell.fieldId)?.label ?? selectedCell.fieldId} tone="neutral"  />
                <Badge text={props.roles.find((r) => r.roleId === selectedCell.roleId)?.label ?? selectedCell.roleId} tone="neutral"  />
                <Badge
                  text={`当前权限：${(LEVEL_OPTIONS.find((o) => o.value === (selectedLevel ?? DEFAULT_LEVEL))?.label) ?? '只读'}`} tone="info"
                 />
              </div>
              <div className="ms-field">
                <span className="ms-label">附加访问条件</span>
                {props.renderConditionEditor ? (
                  props.renderConditionEditor({
                    value: selectedRule?.condition,
                    onChange: (next) => {
                      if (readOnly) return;
                      const nextRules = { ...value.rules };
                      const nextLevel: FieldAccessLevel = selectedLevel ?? DEFAULT_LEVEL;
                      nextRules[selectedCell.fieldId] = {
                        ...nextRules[selectedCell.fieldId],
                        [selectedCell.roleId]: { ...nextRules[selectedCell.fieldId]?.[selectedCell.roleId], level: nextLevel, condition: next },
                      };
                      commit({ version: value.version, rules: nextRules });
                    },
                  })
                ) : (
                  <div className="field-draft-locked-note">
                    <Text size="small" type="secondary">未设置附加条件（当前权限级别直接生效，不受额外条件限制）</Text>
                  </div>
                )}
                <p className="field-draft-hint">仅当权限级别为「只读」或「可编辑」时，附加条件才会参与访问判定</p>
              </div>
              <p className="field-draft-hint">条件修改已同步到当前权限草稿</p>
            </div>
          ) : null}
          <DialogFooter>
            <Button text="关闭" variant="text" size="small" className="btn-quiet" onClick={() => setSelectedCell(null)} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!readOnly && props.onSave ? (
        <div className="scheme-footer access-footer">
          <span data-save-field-access>
            <Button text="保存权限配置" icon="save" variant="primary" size="small" className="access-save-btn" loading={saving} onClick={() => void handleSave()} />
          </span>
        </div>
      ) : null}
    </section>
  );
}
