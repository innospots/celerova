'use client';

import { Button } from '@pactor-app/ui/components';
import { useRef } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';
import { TaskFieldsSettings } from './TaskFieldsSettings';
import { StatusSchemeDesigner } from './StatusSchemeDesigner';
import { FieldAccessMatrix } from './FieldAccessMatrix';

const SCHEME_CATEGORIES = [
  { value: 'cat-plan', label: '计划' },
  { value: 'cat-build', label: '执行' },
  { value: 'cat-end', label: '收尾' },
];

const SCHEME_DEFAULT = {
  version: 1,
  defaultStatus: 's1',
  statuses: [
    { id: 's1', name: '待规划', category: 'cat-plan', initial: true, enabled: true },
    { id: 's2', name: '推进中', category: 'cat-build', enabled: true },
    { id: 's3', name: '已完成', category: 'cat-end', terminal: true, enabled: true },
  ],
  transitions: [
    { from: 's1', to: 's2', enabled: true },
    { from: 's2', to: 's3', enabled: true },
  ],
};

const ACCESS_FIELDS = [
  { fieldId: 'fld_name', label: '任务标题', group: '基础信息' },
  { fieldId: 'fld_cost', label: '预算成本', group: '财务信息', sensitive: true },
];

const ACCESS_ROLES = [
  { roleId: 'r_view', label: '查看者' },
  { roleId: 'r_edit', label: '编辑者' },
];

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
          <StatusSchemeDesigner categories={SCHEME_CATEGORIES} defaultValue={SCHEME_DEFAULT} />
        </div>
        <div ref={accessRef} className="settings-anchor-block">
          <FieldAccessMatrix fields={ACCESS_FIELDS} roles={ACCESS_ROLES} />
        </div>
      </div>
    </div>
  );
}
