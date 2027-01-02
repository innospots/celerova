import { Badge, Button, Checkbox, HoverCard, Icon, Input, Message, Popconfirm, Select, Switch, Text } from '@pactor-app/ui/components';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, IconButton } from '@pactor-app/ui/ui';
import { useMemo, useState, type ReactNode } from 'react';

export interface StatusSchemeCategoryOption {
  value: string;
  label: string;
}

export interface StatusSchemeEntry {
  id: string;
  name: string;
  colorToken?: string;
  category: string;
  initial?: boolean;
  terminal?: boolean;
  enabled: boolean;
}

export interface StatusSchemeTransition {
  from: string;
  to: string;
  enabled?: boolean;
  confirmMessage?: string;
  requiredCondition?: Record<string, unknown> | undefined;
}

export interface StatusSchemeDraft {
  version: number;
  defaultStatus: string;
  statuses: StatusSchemeEntry[];
  transitions: StatusSchemeTransition[];
  disabledMap?: Record<string, string>;
}

export interface StatusSchemeDesignerProps {
  value?: StatusSchemeDraft;
  defaultValue?: StatusSchemeDraft;
  categories: StatusSchemeCategoryOption[];
  onChange?: (draft: StatusSchemeDraft) => void;
  onSave?: (draft: StatusSchemeDraft) => Promise<void> | void;
  onValidate?: (
    draft: StatusSchemeDraft,
  ) => { valid: boolean; issues?: string[] } | Promise<{ valid: boolean; issues?: string[] }>;
  renderConditionEditor?: (args: {
    value: Record<string, unknown> | undefined;
    onChange: (next: Record<string, unknown> | undefined) => void;
  }) => ReactNode;
  conditionFields?: Array<{ fieldId: string; label: string }>;
  showGraphPreview?: boolean;
  readOnly?: boolean;
  locale?: string;
  className?: string;
}

const COLOR_OPTIONS = [
  { label: '灰色', value: 'gray' },
  { label: '蓝色', value: 'blue' },
  { label: '绿色', value: 'green' },
  { label: '琥珀', value: 'amber' },
  { label: '红色', value: 'red' },
  { label: '紫色', value: 'purple' },
];

const STATUS_DOT_COLORS: Record<string, string> = {
  gray: 'var(--muted-foreground)',
  blue: 'var(--info)',
  green: 'var(--success)',
  amber: 'var(--tone-amber)',
  red: 'var(--tone-rose)',
  purple: 'var(--tone-violet)',
};

function createDefaultDraft(categories: StatusSchemeCategoryOption[]): StatusSchemeDraft {
  const first = categories[0]?.value ?? 'default';
  return {
    version: 1,
    defaultStatus: 's1',
    statuses: [{ id: 's1', name: '初始状态', category: first, initial: true, enabled: true }],
    transitions: [],
  };
}

function patchStatus(draft: StatusSchemeDraft, id: string, partial: Partial<StatusSchemeEntry>): StatusSchemeDraft {
  return { ...draft, statuses: draft.statuses.map((s) => (s.id === id ? { ...s, ...partial } : s)) };
}

function moveStatus(draft: StatusSchemeDraft, id: string, targetIndex: number): StatusSchemeDraft {
  const fromIndex = draft.statuses.findIndex((s) => s.id === id);
  if (fromIndex < 0 || targetIndex < 0 || targetIndex >= draft.statuses.length || fromIndex === targetIndex) return draft;
  const next = draft.statuses.slice();
  const [item] = next.splice(fromIndex, 1);
  if (!item) return draft;
  next.splice(targetIndex, 0, item);
  return { ...draft, statuses: next };
}

function appendStatus(draft: StatusSchemeDraft, category: string): StatusSchemeDraft {
  let seq = draft.statuses.length + 1;
  const ids = new Set(draft.statuses.map((s) => s.id));
  while (ids.has(`s${seq}`)) seq += 1;
  const id = `s${seq}`;
  return {
    ...draft,
    statuses: [...draft.statuses, { id, name: `新状态 ${seq}`, category, enabled: true }],
  };
}

function removeStatus(draft: StatusSchemeDraft, id: string): StatusSchemeDraft {
  const nextDisabledMap: Record<string, string> = {};
  for (const [fromId, targetId] of Object.entries(draft.disabledMap ?? {})) {
    if (fromId !== id && targetId !== id) nextDisabledMap[fromId] = targetId;
  }
  return {
    ...draft,
    statuses: draft.statuses.filter((s) => s.id !== id),
    transitions: draft.transitions.filter((tr) => tr.from !== id && tr.to !== id),
    disabledMap: nextDisabledMap,
  };
}

function toggleTransition(draft: StatusSchemeDraft, from: string, to: string): StatusSchemeDraft {
  const exists = draft.transitions.some((tr) => tr.from === from && tr.to === to && tr.enabled !== false);
  if (exists) {
    return { ...draft, transitions: draft.transitions.filter((tr) => !(tr.from === from && tr.to === to)) };
  }
  return {
    ...draft,
    transitions: [...draft.transitions.filter((tr) => !(tr.from === from && tr.to === to)), { from, to, enabled: true }],
  };
}

function upsertTransition(draft: StatusSchemeDraft, from: string, to: string, partial: Partial<StatusSchemeTransition>): StatusSchemeDraft {
  const found = draft.transitions.some((tr) => tr.from === from && tr.to === to);
  const transitions = found
    ? draft.transitions.map((tr) => (tr.from === from && tr.to === to ? { ...tr, ...partial } : tr))
    : [...draft.transitions, { from, to, enabled: true, ...partial }];
  return { ...draft, transitions };
}

export function StatusSchemeDesigner(props: StatusSchemeDesignerProps) {
  const readOnly = Boolean(props.readOnly);
  const [innerDraft, setInnerDraft] = useState<StatusSchemeDraft>(() => props.defaultValue ?? createDefaultDraft(props.categories));
  const draft = props.value !== undefined ? props.value : innerDraft;

  const [selectedPair, setSelectedPair] = useState<{ from: string; to: string } | null>(null);
  const [showGraph, setShowGraph] = useState(Boolean(props.showGraphPreview));
  const [saving, setSaving] = useState(false);
  const [saveIssues, setSaveIssues] = useState<string[]>([]);
  const [saveNotice, setSaveNotice] = useState('');
  const [guardError, setGuardError] = useState<{ seq: number; text: string } | null>(null);

  const commit = (next: StatusSchemeDraft) => {
    if (props.value === undefined) setInnerDraft(next);
    props.onChange?.(next);
  };

  const analysis = useMemo(() => {
    const enabledIds = new Set(draft.statuses.filter((s) => s.enabled !== false).map((s) => s.id));
    const defaultStatusValid = enabledIds.has(draft.defaultStatus);
    const adjacency = new Map<string, string[]>();
    for (const id of enabledIds) adjacency.set(id, []);
    for (const tr of draft.transitions) {
      if (tr.enabled === false || !enabledIds.has(tr.from) || !enabledIds.has(tr.to)) continue;
      adjacency.get(tr.from)?.push(tr.to);
    }
    const reachable = new Set<string>();
    if (defaultStatusValid) {
      const queue = [draft.defaultStatus];
      reachable.add(draft.defaultStatus);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const next of adjacency.get(cur) ?? []) {
          if (!reachable.has(next)) {
            reachable.add(next);
            queue.push(next);
          }
        }
      }
    }
    const unreachableIds = draft.statuses.filter((s) => s.enabled !== false && !reachable.has(s.id)).map((s) => s.id);
    const deadEndIds = draft.statuses
      .filter((s) => s.enabled !== false && !s.terminal && (adjacency.get(s.id)?.length ?? 0) === 0)
      .map((s) => s.id);
    return { defaultStatusValid, unreachableIds, deadEndIds };
  }, [draft]);

  const selectedTransition = selectedPair
    ? draft.transitions.find((tr) => tr.from === selectedPair.from && tr.to === selectedPair.to)
    : undefined;

  const handleSave = async () => {
    if (saving || readOnly) return;
    setSaving(true);
    setSaveIssues([]);
    setSaveNotice('');
    try {
      if (props.onValidate) {
        const res = await props.onValidate(draft);
        if (!res.valid) {
          setSaveIssues(res.issues?.length ? res.issues : ['方案校验未通过，请检查状态与迁移配置']);
          return;
        }
      }
      if (props.onSave) {
        await props.onSave(draft);
        setSaveNotice('状态方案已保存');
      } else {
        setSaveNotice('状态方案已在本地预览中应用（未配置外部保存接口）');
      }
    } catch (err) {
      setSaveIssues([err instanceof Error ? err.message : String(err)]);
    } finally {
      setSaving(false);
    }
  };

  const enabledTransitionCount = draft.transitions.filter((tr) => tr.enabled !== false).length;
  const dotColor = (token?: string) => STATUS_DOT_COLORS[token ?? 'gray'] ?? STATUS_DOT_COLORS.gray;

  const showGuardError = (text: string) => {
    setGuardError((prev) => ({ seq: (prev?.seq ?? 0) + 1, text }));
  };

  const renderDeleteControl = (s: StatusSchemeEntry) => {
    if (s.id === draft.defaultStatus) {
      return (
        <IconButton
          icon={<Icon name="trash" size={13} />}
          label={`删除状态 ${s.name || s.id}`}
          tooltip="默认初始状态不可直接删除"
          variant="ghost"
          size="icon-xs"
          className="scheme-order-icon-btn scheme-delete-icon-btn"
          onClick={() => showGuardError('默认初始状态不可直接删除，请先将其他状态设为「初始」后再删除')}
        />
      );
    }
    if (draft.statuses.length <= 1) {
      return (
        <IconButton
          icon={<Icon name="trash" size={13} />}
          label={`删除状态 ${s.name || s.id}`}
          tooltip="至少保留一个状态"
          variant="ghost"
          size="icon-xs"
          className="scheme-order-icon-btn scheme-delete-icon-btn"
          onClick={() => showGuardError('状态方案至少保留一个状态，不可全部删除')}
        />
      );
    }
    const relatedCount = draft.transitions.filter((tr) => tr.from === s.id || tr.to === s.id).length;
    return (
      <Popconfirm
        title={`确认删除状态「${s.name || s.id}」？`}
        description={relatedCount > 0 ? `删除后将一并移除 ${relatedCount} 条与该状态相关的流转规则，已删除状态不可恢复。` : '删除后不可恢复，仅移除该状态定义。'}
        confirmText="删除"
        cancelText="取消"
        danger
        onConfirm={() => {
          setGuardError(null);
          commit(removeStatus(draft, s.id));
        }}
      >
        <IconButton
          icon={<Icon name="trash" size={13} />}
          label={`删除状态 ${s.name || s.id}`}
          tooltip="删除状态"
          variant="ghost"
          size="icon-xs"
          className="scheme-order-icon-btn scheme-delete-icon-btn"
        />
      </Popconfirm>
    );
  };

  return (
    <section data-status-scheme-designer="true" className={`ledger-soft-panel scheme-pactor-panel ${props.className ?? ''}`} aria-label="状态方案设计器">
      <div className="scheme-pactor-head">
        <div className="scheme-head-text">
          <h2 className="scheme-panel-title">状态方案</h2>
          <Text size="small" type="secondary">配置任务状态定义与允许的状态流转关系</Text>
        </div>
        <div className="scheme-head-actions">
          <Badge text={`${draft.statuses.length} 个状态`} tone="neutral"  />
          <Badge text={`${enabledTransitionCount} 条流转`} tone="neutral"  />
          {!readOnly ? (
            <span data-save-status-scheme>
              <Button text="保存方案" icon="save" variant="primary" size="small" className="scheme-save-btn" loading={saving} onClick={() => void handleSave()} />
            </span>
          ) : null}
        </div>
      </div>

      <div className="scheme-pactor-grid">
        <div className="scheme-status-col">
          <div className="scheme-section-bar">
            <div className="scheme-bar-title">
              <strong>状态列表</strong>
              <span className="scheme-bar-caption">按顺序排列</span>
            </div>
            {!readOnly ? (
              <span data-add-status>
                <Button
                  text="添加状态"
                  icon="plus"
                  size="small"
                  variant="text"
                  className="btn-quiet"
                  onClick={() => commit(appendStatus(draft, props.categories[0]?.value ?? ''))}
                />
              </span>
            ) : null}
          </div>

          <div className="scheme-status-list">
            {draft.statuses.map((s, index) => (
              <div key={s.id} data-status-row={s.id} className={`scheme-status-item${s.enabled === false ? ' is-disabled' : ''}`}>
                <div className="scheme-status-main">
                  <span className="scheme-color-dot" style={{ background: dotColor(s.colorToken) }} aria-hidden="true" />
                  <Input
                    ariaLabel={`status-name-${s.id}`}
                    size="small"
                    value={s.name}
                    disabled={readOnly}
                    onChange={(v) => commit(patchStatus(draft, s.id, { name: v }))}
                  />
                  <div className="scheme-main-tail">
                    {!readOnly ? (
                      <div className="scheme-order-btns">
                        <IconButton
                          icon={<Icon name="chevron-up" size={14} />}
                          label={`上移 ${s.name || s.id}`}
                          tooltip="上移"
                          variant="ghost"
                          size="icon-xs"
                          className="scheme-order-icon-btn"
                          disabled={index === 0}
                          onClick={() => commit(moveStatus(draft, s.id, index - 1))}
                        />
                        <IconButton
                          icon={<Icon name="chevron-down" size={14} />}
                          label={`下移 ${s.name || s.id}`}
                          tooltip="下移"
                          variant="ghost"
                          size="icon-xs"
                          className="scheme-order-icon-btn"
                          disabled={index === draft.statuses.length - 1}
                          onClick={() => commit(moveStatus(draft, s.id, index + 1))}
                        />
                        {renderDeleteControl(s)}
                      </div>
                    ) : null}
                    <span className="scheme-enable-switch" title="启用该状态">
                      <span className="scheme-enable-label">启用</span>
                      <Switch
                        aria-label={`启用状态-${s.id}`}
                        value={s.enabled !== false}
                        disabled={readOnly}
                        onChange={(checked: boolean) => commit(patchStatus(draft, s.id, { enabled: checked }))}
                      />
                    </span>
                  </div>
                </div>

                <div className="scheme-select-row scheme-select-inline">
                  <label className="scheme-inline-field" htmlFor={`status-color-${s.id}`}>
                    <span>颜色</span>
                    <Select
                      id={`status-color-${s.id}`}
                      size="small"
                      options={COLOR_OPTIONS}
                      value={s.colorToken ?? 'gray'}
                      disabled={readOnly}
                      allowClear={false}
                      onChange={(v) => commit(patchStatus(draft, s.id, { colorToken: String(v) }))}
                    />
                  </label>
                  <label className="scheme-inline-field" htmlFor={`status-category-${s.id}`}>
                    <span>类别</span>
                    <Select
                      id={`status-category-${s.id}`}
                      size="small"
                      options={props.categories}
                      value={s.category}
                      disabled={readOnly}
                      allowClear={false}
                      onChange={(v) => commit(patchStatus(draft, s.id, { category: String(v) }))}
                    />
                  </label>
                </div>

                <div className="scheme-flags-row">
                  <Checkbox
                    label="初始"
                    value={draft.defaultStatus === s.id}
                    disabled={readOnly}
                    onChange={(checked) => {
                      if (checked) commit({ ...patchStatus(draft, s.id, { initial: true }), defaultStatus: s.id });
                    }}
                  />
                  <Checkbox
                    label="终结"
                    value={Boolean(s.terminal)}
                    disabled={readOnly}
                    onChange={(checked) => commit(patchStatus(draft, s.id, { terminal: checked }))}
                  />
                  {s.enabled === false ? <Badge text="已停用" tone="neutral" /> : null}
                </div>

                {s.enabled === false ? (
                  <label className="scheme-mini-field" htmlFor={`status-disabled-map-${s.id}`}>
                    <span>停用后存量任务映射到</span>
                    <Select
                      id={`status-disabled-map-${s.id}`}
                      size="small"
                      options={[
                        { label: '无映射', value: '__none__' },
                        ...draft.statuses
                          .filter((t) => t.id !== s.id && t.enabled !== false)
                          .map((t) => ({ label: t.name || t.id, value: t.id })),
                      ]}
                      value={draft.disabledMap?.[s.id] ?? '__none__'}
                      disabled={readOnly}
                      allowClear={false}
                      onChange={(v) => {
                        const nextMap = { ...(draft.disabledMap ?? {}) };
                        if (String(v) === '__none__') delete nextMap[s.id];
                        else nextMap[s.id] = String(v);
                        commit({ ...draft, disabledMap: nextMap });
                      }}
                    />
                  </label>
                ) : null}
              </div>
            ))}
          </div>

          {!analysis.defaultStatusValid || analysis.unreachableIds.length > 0 || analysis.deadEndIds.length > 0 ? (
            <div className="scheme-warnings" role="status" data-scheme-warnings="true">
              {!analysis.defaultStatusValid ? <div>默认状态无效或已停用</div> : null}
              {analysis.unreachableIds.length > 0 ? <div>{`不可达状态：${analysis.unreachableIds.join(', ')}`}</div> : null}
              {analysis.deadEndIds.length > 0 ? <div>{`非终结且无后继状态：${analysis.deadEndIds.join(', ')}`}</div> : null}
            </div>
          ) : null}
        </div>

        <div className="scheme-main-col">
          <div className="scheme-section-bar">
            <div className="scheme-bar-title">
              <strong>迁移矩阵</strong>
              <span className="scheme-bar-caption">起点为行，终点为列</span>
            </div>
            <span data-graph-preview-toggle>
              <Button text="预览流转图" icon="git-branch" size="small" variant="text" className="btn-quiet" onClick={() => setShowGraph(true)} />
            </span>
          </div>

          <div className="scheme-table-wrap scheme-matrix-wrap">
            <table className="scheme-matrix-table scheme-matrix-clean">
              <colgroup>
                <col className="scheme-matrix-row-col" />
                {draft.statuses.map((s) => <col key={`col-${s.id}`} />)}
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">起点 / 终点</th>
                  {draft.statuses.map((s) => (
                    <th scope="col" key={`head-${s.id}`}>
                      <span className="scheme-th-inner">
                        <span className="scheme-color-dot" style={{ background: dotColor(s.colorToken) }} aria-hidden="true" />
                        <span className="scheme-th-name">{s.name || s.id}</span>
                        {draft.defaultStatus === s.id ? <Badge text="初始" tone="info" /> : null}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {draft.statuses.map((from) => (
                  <tr key={`row-${from.id}`}>
                    <th scope="row">
                      <span className="scheme-th-inner">
                        <span className="scheme-color-dot" style={{ background: dotColor(from.colorToken) }} aria-hidden="true" />
                        <span className="scheme-th-name">{from.name || from.id}</span>
                      </span>
                    </th>
                    {draft.statuses.map((to) => {
                      if (from.id === to.id) {
                        return (
                          <td key={`${from.id}-${to.id}`} className="scheme-diag-td">
                            <span data-transition-cell={`${from.id}->${to.id}`} className="scheme-diag-dash">—</span>
                          </td>
                        );
                      }
                      const tr = draft.transitions.find((x) => x.from === from.id && x.to === to.id);
                      const enabled = tr !== undefined && tr.enabled !== false;
                      const hasRule = Boolean(tr?.confirmMessage?.trim() || tr?.requiredCondition);
                      return (
                        <td key={`${from.id}-${to.id}`}>
                          <div className="scheme-cell-inline">
                            <span data-transition-cell={`${from.id}->${to.id}`} className="scheme-switch-slot">
                              <Switch
                                aria-label={`${from.name || from.id} 到 ${to.name || to.id} 流转`}
                                value={enabled}
                                disabled={readOnly}
                                onChange={() => commit(toggleTransition(draft, from.id, to.id))}
                              />
                            </span>
                            <span data-transition-rule={`${from.id}->${to.id}`} className="scheme-rule-slot">
                              <HoverCard
                                side="right"
                                align="start"
                                openDelay={200}
                                content={(
                                  <div className="hc-body" data-testid={`rule-hover-${from.id}-${to.id}`}>
                                    <div className="hc-head">
                                      <strong className="hc-title">流转规则预览</strong>
                                      <Badge text={enabled ? '已启用' : '未启用'} tone={enabled ? 'success' : 'neutral'}  />
                                    </div>
                                    <div className="hc-meta">{`${from.name || from.id} 至 ${to.name || to.id}`}</div>
                                    <div className="hc-kv">
                                      <span>二次确认提示语</span>
                                      <p>{tr?.confirmMessage?.trim() || '未设置（流转时不额外弹出确认文案）'}</p>
                                    </div>
                                    <div className="hc-kv">
                                      <span>前置条件</span>
                                      <p>{tr?.requiredCondition ? '已配置条件表达式' : '未配置额外前置条件'}</p>
                                    </div>
                                    <div className="hc-foot">点击「规则」打开规则编辑弹窗</div>
                                  </div>
                                )}
                              >
                                <Button
                                  text="规则"
                                  variant="text"
                                  size="small"
                                  className={`scheme-rule-btn${hasRule ? ' scheme-rule-btn-set' : ''}${enabled ? '' : ' scheme-rule-btn-off'}`}
                                  onClick={() => setSelectedPair({ from: from.id, to: to.id })}
                                />
                              </HoverCard>
                            </span>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Text size="small" type="secondary" className="scheme-legend-text">开启开关允许从起点直接流转到终点；点击「规则」配置二次确认文案与前置条件，悬停可预览规则。</Text>
          {analysis.defaultStatusValid && analysis.unreachableIds.length === 0 && analysis.deadEndIds.length === 0 ? (
            <div className="scheme-health-ok">
              <Icon name="check" size={14} />
              <span>静态检查通过：默认状态有效，启用状态均可从初始状态到达，无未设终结的死胡同</span>
            </div>
          ) : null}

          {saveIssues.length > 0 ? <Message content={saveIssues.join('；')} variant="error" /> : null}
          {guardError ? <Message key={guardError.seq} content={guardError.text} variant="error" /> : null}
          {saveNotice ? <Message content={saveNotice} variant="success" /> : null}
        </div>
      </div>

      <Dialog open={Boolean(selectedPair)} onOpenChange={(open: boolean) => { if (!open) setSelectedPair(null); }}>
        <DialogContent data-testid="transition-rule-dialog" className="scheme-rule-dialog sm:max-w-xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>
              {selectedPair
                ? `流转规则：${draft.statuses.find((s) => s.id === selectedPair.from)?.name ?? selectedPair.from} 至 ${draft.statuses.find((s) => s.id === selectedPair.to)?.name ?? selectedPair.to}`
                : '流转规则'}
            </DialogTitle>
          </DialogHeader>
          {selectedPair ? (
            <div className="label-dialog-form" data-transition-editor="true">
              <div className="scheme-dialog-summary">
                <Badge text={draft.statuses.find((s) => s.id === selectedPair.from)?.name ?? selectedPair.from} tone="neutral"  />
                <Icon name="arrow-right" size={14} />
                <Badge text={draft.statuses.find((s) => s.id === selectedPair.to)?.name ?? selectedPair.to} tone="info"  />
                <Badge
                  text={selectedTransition && selectedTransition.enabled !== false ? '流转已启用' : '流转未启用'} tone={selectedTransition && selectedTransition.enabled !== false ? 'success' : 'neutral'}
                 />
              </div>
              <div className="ms-field">
                <label className="ms-label" htmlFor="rule-confirm-input">确认提示语</label>
                <Input
                  id="rule-confirm-input"
                  ariaLabel="transition-confirm-message"
                  size="middle"
                  placeholder="例如：确认将任务推进到下一阶段？"
                  value={selectedTransition?.confirmMessage ?? ''}
                  disabled={readOnly}
                  onChange={(v) =>
                    commit(
                      upsertTransition(draft, selectedPair.from, selectedPair.to, {
                        confirmMessage: v,
                        enabled: selectedTransition ? selectedTransition.enabled !== false : true,
                      }),
                    )
                  }
                />
                <p className="field-draft-hint">设置后将在用户执行这条状态流转时作为二次确认提示文案</p>
              </div>
              <div className="ms-field">
                <span className="ms-label">前置条件</span>
                {props.renderConditionEditor ? (
                  props.renderConditionEditor({
                    value: selectedTransition?.requiredCondition,
                    onChange: (next) => commit(upsertTransition(draft, selectedPair.from, selectedPair.to, { requiredCondition: next })),
                  })
                ) : (
                  <div className="field-draft-locked-note">
                    <Text size="small" type="secondary">未配置额外前置条件（满足启用流转即可直接流转）</Text>
                  </div>
                )}
              </div>
              <p className="field-draft-hint">修改已实时同步到方案草稿，点击面板右上角「保存方案」统一生效</p>
            </div>
          ) : null}
          <DialogFooter>
            <Button text="关闭" variant="text" size="small" className="btn-quiet" onClick={() => setSelectedPair(null)} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showGraph} onOpenChange={(open: boolean) => setShowGraph(open)}>
        <DialogContent data-testid="graph-preview-dialog" className="graph-preview-dialog sm:max-w-2xl" closeLabel="关闭弹窗">
          <DialogHeader>
            <DialogTitle>状态流转预览</DialogTitle>
          </DialogHeader>
          <div className="graph-preview-body" data-graph-preview="true">
            <div className="scheme-dialog-summary" style={{ justifyContent: 'space-between' }}>
              <Text size="small" type="secondary">按起点状态分组，仅展示已启用的流转方向</Text>
              <Text size="small" type="secondary">{`${draft.statuses.length} 个状态 · ${enabledTransitionCount} 条启用流转`}</Text>
            </div>

            {enabledTransitionCount === 0 ? (
              <div className="field-draft-locked-note">
                <Text size="small" type="secondary">暂无启用的流转关系，可在迁移矩阵中打开开关添加。</Text>
              </div>
            ) : (
              <div className="graph-flow-list">
                {draft.statuses.map((from) => {
                  const targets = draft.transitions
                    .filter((tr) => tr.enabled !== false && tr.from === from.id)
                    .map((tr) => ({
                      target: draft.statuses.find((s) => s.id === tr.to),
                      confirm: Boolean(tr.confirmMessage?.trim()),
                    }))
                    .filter((x): x is { target: StatusSchemeEntry; confirm: boolean } => Boolean(x.target));
                  if (targets.length === 0) return null;
                  return (
                    <div key={`flow-row-${from.id}`} className="graph-flow-row">
                      <div className="graph-source-node">
                        <span className="scheme-color-dot" style={{ background: dotColor(from.colorToken) }} aria-hidden="true" />
                        <strong>{from.name || from.id}</strong>
                        {draft.defaultStatus === from.id ? <Badge text="初始" tone="info"  /> : null}
                        {from.terminal ? <Badge text="终结" tone="neutral"  /> : null}
                      </div>
                      <Icon name="arrow-right" size={16} />
                      <div className="graph-target-list">
                        {targets.map(({ target, confirm }) => (
                          <div key={`flow-${from.id}-${target.id}`} className="graph-target-node">
                            <span className="scheme-color-dot" style={{ background: dotColor(target.colorToken) }} aria-hidden="true" />
                            <span>{target.name || target.id}</span>
                            {confirm ? <Badge text="含确认" tone="neutral"  /> : null}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button text="关闭" variant="text" size="small" className="btn-quiet" onClick={() => setShowGraph(false)} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
