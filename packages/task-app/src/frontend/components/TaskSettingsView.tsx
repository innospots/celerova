'use client';

import { Button } from '@pactor-app/ui/components';
import { useRef } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';
import { TaskFieldsSettings } from './TaskFieldsSettings';
import { StatusSchemeDesigner } from './StatusSchemeDesigner';
import { FieldAccessMatrix } from './FieldAccessMatrix';

const SCHEME_CATEGORIES = [
  { value: 'todo', label: '待处理' },
  { value: 'active', label: '进行中' },
  { value: 'waiting', label: '待反馈' },
  { value: 'review', label: '待审核' },
  { value: 'blocked', label: '阻塞' },
  { value: 'done', label: '已完成' },
  { value: 'canceled', label: '已取消' },
];

const SCHEME_DEFAULT = {
  version: 1,
  defaultStatus: 's1',
  statuses: [
    { id: 's1', name: '待处理', colorToken: 'gray', category: 'todo', initial: true, enabled: true },
    { id: 's2', name: '进行中', colorToken: 'blue', category: 'active', enabled: true },
    { id: 's3', name: '待审核', colorToken: 'amber', category: 'review', enabled: true },
    { id: 's4', name: '已完成', colorToken: 'green', category: 'done', terminal: true, enabled: true },
    { id: 's5', name: '已取消', colorToken: 'red', category: 'canceled', terminal: true, enabled: true },
  ],
  transitions: [
    { from: 's1', to: 's2', enabled: true },
    { from: 's1', to: 's5', enabled: true, confirmMessage: '确认取消该任务？取消后不计入完成统计。' },
    { from: 's2', to: 's3', enabled: true },
    { from: 's2', to: 's5', enabled: true, confirmMessage: '确认取消该任务？取消后不计入完成统计。' },
    { from: 's3', to: 's4', enabled: true, confirmMessage: '确认审核通过并完成该任务？' },
    { from: 's3', to: 's2', enabled: true },
    { from: 's4', to: 's2', enabled: true, confirmMessage: '重新打开已完成的任务，确认重新进入进行中？' },
  ],
};

const ACCESS_FIELDS = [
  { fieldId: 'fld_name', label: '任务标题', group: '基础信息' },
  { fieldId: 'fld_assignee', label: '负责人', group: '基础信息' },
  { fieldId: 'fld_priority', label: '优先级', group: '基础信息' },
  { fieldId: 'fld_due_date', label: '截止日期', group: '基础信息' },
  { fieldId: 'fld_cost', label: '预算成本', group: '财务信息', sensitive: true },
  { fieldId: 'fld_billing_account', label: '结算账户', group: '财务信息', sensitive: true },
  { fieldId: 'fld_delivery_note', label: '交付说明', group: '交付与验收' },
  { fieldId: 'fld_acceptance', label: '验收标准', group: '交付与验收' },
];

const ACCESS_ROLES = [
  { roleId: 'r_view', label: '查看者' },
  { roleId: 'r_edit', label: '编辑者' },
  { roleId: 'r_review', label: '审核者' },
  { roleId: 'r_admin', label: '管理员' },
];

const ACCESS_DEFAULT = {
  version: 1 as const,
  rules: {
    fld_name: { r_view: { level: 'readonly' as const }, r_edit: { level: 'editable' as const }, r_review: { level: 'readonly' as const }, r_admin: { level: 'editable' as const } },
    fld_assignee: { r_view: { level: 'readonly' as const }, r_edit: { level: 'editable' as const }, r_review: { level: 'readonly' as const }, r_admin: { level: 'editable' as const } },
    fld_priority: { r_view: { level: 'readonly' as const }, r_edit: { level: 'editable' as const }, r_review: { level: 'editable' as const }, r_admin: { level: 'editable' as const } },
    fld_due_date: { r_view: { level: 'readonly' as const }, r_edit: { level: 'editable' as const }, r_review: { level: 'editable' as const }, r_admin: { level: 'editable' as const } },
    fld_cost: {
      r_view: { level: 'hidden' as const },
      r_edit: { level: 'readonly' as const },
      r_review: { level: 'readonly' as const, condition: { fieldId: 'fld_cost', op: 'gte', value: 10000 } },
      r_admin: { level: 'editable' as const },
    },
    fld_billing_account: { r_view: { level: 'hidden' as const }, r_edit: { level: 'hidden' as const }, r_review: { level: 'readonly' as const }, r_admin: { level: 'editable' as const } },
    fld_delivery_note: { r_view: { level: 'readonly' as const }, r_edit: { level: 'editable' as const }, r_review: { level: 'editable' as const }, r_admin: { level: 'editable' as const } },
    fld_acceptance: { r_view: { level: 'readonly' as const }, r_edit: { level: 'editable' as const }, r_review: { level: 'editable' as const }, r_admin: { level: 'editable' as const } },
  },
};

export function TaskSettingsView(props?: { fetcher?: FieldsFetcher }) {
  const fieldsRef = useRef<HTMLDivElement>(null);
  const schemeRef = useRef<HTMLDivElement>(null);
  const accessRef = useRef<HTMLDivElement>(null);

  const jumpTo = (ref: { current: HTMLDivElement | null }) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div data-testid="task-settings-view" className="tb-page">
      <header data-testid="settings-header" className="ledger-page-head app-sticky-head">
        <h1 className="ledger-page-title">设置</h1>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          <Button text="字段与标签" size="small" variant="text" onClick={() => jumpTo(fieldsRef)} />
          <Button text="状态方案" size="small" variant="text" onClick={() => jumpTo(schemeRef)} />
          <Button text="字段权限" size="small" variant="text" onClick={() => jumpTo(accessRef)} />
        </div>
      </header>

      <div data-testid="settings-body" className="settings-body-sections">
        <div ref={fieldsRef} className="settings-anchor-block">
          <TaskFieldsSettings fetcher={props?.fetcher} />
        </div>
        <div ref={schemeRef} className="settings-anchor-block">
          <StatusSchemeDesigner
            categories={SCHEME_CATEGORIES}
            defaultValue={SCHEME_DEFAULT}
            onSave={async () => {}}
          />
        </div>
        <div ref={accessRef} className="settings-anchor-block">
          <FieldAccessMatrix
            fields={ACCESS_FIELDS}
            roles={ACCESS_ROLES}
            defaultValue={ACCESS_DEFAULT}
            onSave={async () => {}}
          />
        </div>
      </div>
    </div>
  );
}
