import { Button } from '@pactor-app/ui/components';
import { useCallback, useEffect, useRef, useState } from 'react';

import { apiPath, withQuery } from '../../shared/api/contract-path';
import { AsyncState } from '../../shared/components/AsyncState';
import type { FieldsFetcher } from '../../shared/models/field-dictionary-utils';
import {
  FieldAccessMatrix,
  type FieldAccessFieldItem,
  type FieldAccessLevel,
  type FieldAccessMatrixValue,
  type FieldAccessRoleItem,
} from './FieldAccessMatrix';
import {
  StatusSchemeDesigner,
  type StatusSchemeDraft,
  type StatusSchemeEntry,
  type StatusSchemeTransition,
} from './StatusSchemeDesigner';
import { TaskFieldsSettings } from './TaskFieldsSettings';

const SCHEME_CATEGORIES = [
  { value: 'todo', label: '待处理' },
  { value: 'active', label: '进行中' },
  { value: 'waiting', label: '待反馈' },
  { value: 'review', label: '待审核' },
  { value: 'blocked', label: '阻塞' },
  { value: 'done', label: '已完成' },
  { value: 'canceled', label: '已取消' },
];

const ROLE_LABELS: Record<string, string> = {
  admin: '管理员',
  member: '成员',
  viewer: '查看者',
};

const FIELD_GROUPS: Record<string, string> = {
  customerTier: '业务分类',
  sprint: '业务分类',
  businessValue: '评估指标',
  externalDocUrl: '交付链接',
};

interface FieldListResponse {
  fieldId?: string;
  id?: string;
  key?: string;
  label?: string;
  name?: string;
  lifecycle?: string;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function readJsonResponse(response: Response): Promise<Record<string, unknown>> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(
      String(body.reason ?? body.message ?? body.error ?? `HTTP ${response.status}`),
    );
  }
  return body;
}

function normalizeScheme(raw: Record<string, unknown>): StatusSchemeDraft {
  const defaultStatus =
    typeof raw.defaultStatus === 'string' ? raw.defaultStatus : '';
  const statuses: StatusSchemeEntry[] = [];
  for (const entry of Array.isArray(raw.statuses) ? raw.statuses : []) {
    const item = asRecord(entry);
    const id = typeof item.id === 'string' ? item.id : '';
    if (!id) continue;
    const category =
      typeof item.category === 'string' && item.category ? item.category : id;
    statuses.push({
      id,
      name: typeof item.name === 'string' && item.name ? item.name : id,
      category,
      colorToken:
        typeof item.colorToken === 'string' && item.colorToken
          ? item.colorToken
          : 'gray',
      enabled: item.enabled !== false,
      initial: id === defaultStatus,
      terminal:
        item.terminal === true || category === 'done' || category === 'canceled',
    });
  }
  const transitions: StatusSchemeTransition[] = [];
  for (const entry of Array.isArray(raw.transitions) ? raw.transitions : []) {
    const item = asRecord(entry);
    const from = typeof item.from === 'string' ? item.from : '';
    const to = typeof item.to === 'string' ? item.to : '';
    if (!from || !to) continue;
    const confirmMessage =
      typeof item.confirmMessage === 'string' && item.confirmMessage.trim()
        ? item.confirmMessage.trim()
        : undefined;
    const requiredCondition = asRecord(item.requiredCondition ?? item.guard);
    transitions.push({
      from,
      to,
      enabled: item.enabled !== false,
      ...(confirmMessage !== undefined ? { confirmMessage } : {}),
      ...(Object.keys(requiredCondition).length > 0
        ? { requiredCondition }
        : {}),
    });
  }
  const disabledMapRecord = asRecord(raw.disabledMap);
  const disabledMap = Object.fromEntries(
    Object.entries(disabledMapRecord).map(([key, value]) => [key, String(value)]),
  );
  const version = Number(raw.version);
  return {
    version: Number.isFinite(version) ? version : 0,
    defaultStatus: defaultStatus || statuses[0]?.id || '',
    statuses,
    transitions,
    ...(Object.keys(disabledMap).length > 0 ? { disabledMap } : {}),
  };
}

function apiAccessToLevel(value: unknown): FieldAccessLevel {
  if (value === 'write' || value === 'editable') return 'editable';
  if (value === 'read' || value === 'readonly') return 'readonly';
  return 'hidden';
}

function levelToApiAccess(level: FieldAccessLevel): 'hidden' | 'read' | 'write' {
  if (level === 'editable') return 'write';
  if (level === 'readonly') return 'read';
  return 'hidden';
}

function normalizeAccess(
  raw: Record<string, unknown>,
  fields: FieldAccessFieldItem[],
  roles: FieldAccessRoleItem[],
): FieldAccessMatrixValue {
  const sourceRules = asRecord(raw.rules);
  const rules: FieldAccessMatrixValue['rules'] = {};
  for (const field of fields) {
    const fieldRules = asRecord(sourceRules[field.fieldId]);
    rules[field.fieldId] = {};
    for (const role of roles) {
      const rawRule = fieldRules[role.roleId];
      const ruleRecord = asRecord(rawRule);
      const rawAccess =
        typeof rawRule === 'string'
          ? rawRule
          : (ruleRecord.access ?? ruleRecord.level);
      const condition = asRecord(ruleRecord.condition);
      rules[field.fieldId]![role.roleId] = {
        level: apiAccessToLevel(rawAccess),
        ...(Object.keys(condition).length > 0 ? { condition } : {}),
      };
    }
  }
  const version = Number(raw.version);
  return {
    version: Number.isFinite(version) ? version : 0,
    rules,
  };
}

function serializeAccess(
  draft: FieldAccessMatrixValue,
): Record<string, Record<string, unknown>> {
  const rules: Record<string, Record<string, unknown>> = {};
  for (const [fieldId, fieldRules] of Object.entries(draft.rules)) {
    rules[fieldId] = {};
    for (const [roleId, rule] of Object.entries(fieldRules)) {
      rules[fieldId]![roleId] = {
        access: levelToApiAccess(rule.level),
        ...(rule.condition ? { condition: rule.condition } : {}),
      };
    }
  }
  return rules;
}

export function TaskSettingsView(props: { fetcher: FieldsFetcher }) {
  const fetcher = props.fetcher;
  const fieldsRef = useRef<HTMLDivElement>(null);
  const schemeRef = useRef<HTMLDivElement>(null);
  const accessRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [schemeDraft, setSchemeDraft] = useState<StatusSchemeDraft | null>(null);
  const [accessDraft, setAccessDraft] = useState<FieldAccessMatrixValue | null>(null);
  const [accessFields, setAccessFields] = useState<FieldAccessFieldItem[]>([]);
  const [accessRoles, setAccessRoles] = useState<FieldAccessRoleItem[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [schemeResponse, accessResponse, fieldResponse] = await Promise.all([
        fetcher(apiPath('celerova.status-scheme.get')),
        fetcher(apiPath('celerova.field-access.get')),
        fetcher(
          withQuery(apiPath('celerova.field.list'), { includeArchived: true }),
        ),
      ]);
      const [schemeRaw, accessRaw, fieldRaw] = await Promise.all([
        readJsonResponse(schemeResponse),
        readJsonResponse(accessResponse),
        readJsonResponse(fieldResponse),
      ]);
      const fieldsList = (
        Array.isArray(fieldRaw.fields) ? fieldRaw.fields : []
      ) as FieldListResponse[];
      const fields = fieldsList
        .filter((field) => field.lifecycle !== 'archived')
        .flatMap((field) => {
          const fieldId = String(field.fieldId ?? field.id ?? '');
          if (!fieldId) return [];
          return [
            {
              fieldId,
              label: String(field.label ?? field.name ?? fieldId),
              group: FIELD_GROUPS[fieldId] ?? '任务属性',
            },
          ];
        });
      const rawRoles = Array.isArray(accessRaw.roles)
        ? accessRaw.roles.map(String)
        : ['admin', 'member', 'viewer'];
      const roles = rawRoles.map((roleId) => ({
        roleId,
        label: ROLE_LABELS[roleId] ?? roleId,
      }));
      setSchemeDraft(normalizeScheme(schemeRaw));
      setAccessFields(fields);
      setAccessRoles(roles);
      setAccessDraft(normalizeAccess(accessRaw, fields, roles));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [fetcher]);

  useEffect(() => {
    void load();
  }, [load]);

  const jumpTo = (ref: { current: HTMLDivElement | null }) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const saveScheme = async (draft: StatusSchemeDraft): Promise<void> => {
    const response = await fetcher(apiPath('celerova.status-scheme.update'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: draft.version,
        defaultStatus: draft.defaultStatus,
        statuses: draft.statuses.map((status) => ({
          ...status,
          initial: status.id === draft.defaultStatus,
        })),
        transitions: draft.transitions.map((transition) => ({
          ...transition,
          enabled: transition.enabled !== false,
        })),
        ...(draft.disabledMap ? { disabledMap: draft.disabledMap } : {}),
      }),
    });
    setSchemeDraft(normalizeScheme(await readJsonResponse(response)));
  };

  const saveAccess = async (draft: FieldAccessMatrixValue): Promise<void> => {
    const response = await fetcher(apiPath('celerova.field-access.update'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: draft.version,
        rules: serializeAccess(draft),
      }),
    });
    setAccessDraft(
      normalizeAccess(await readJsonResponse(response), accessFields, accessRoles),
    );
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
        {loading ? (
          <AsyncState loading />
        ) : loadError || !schemeDraft || !accessDraft ? (
          <AsyncState
            error={loadError || '配置数据加载失败'}
            onRetry={() => void load()}
          />
        ) : (
          <>
            <div ref={fieldsRef} className="settings-anchor-block">
              <TaskFieldsSettings fetcher={fetcher} />
            </div>
            <div ref={schemeRef} className="settings-anchor-block">
              <StatusSchemeDesigner
                categories={SCHEME_CATEGORIES}
                value={schemeDraft}
                onChange={setSchemeDraft}
                onSave={saveScheme}
              />
            </div>
            <div ref={accessRef} className="settings-anchor-block">
              <FieldAccessMatrix
                fields={accessFields}
                roles={accessRoles}
                value={accessDraft}
                onChange={setAccessDraft}
                onSave={saveAccess}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
