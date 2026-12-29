import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import type { QueryFieldPolicy, FieldValueType as QueryFieldValueType } from '@celerova/task-core';
import { FieldNotFoundError, ValidationError, VersionConflictError } from './errors';
import { getWorkspaceRole } from './organization-store';

export const FIELD_VALUE_TYPES = [
  'text', 'markdown', 'enum', 'number', 'boolean', 'date', 'datetime', 'user', 'url',
] as const;

export type FieldValueType = (typeof FIELD_VALUE_TYPES)[number];
export type FieldCardinality = 'single' | 'multiple';
export type FieldLifecycle = 'active' | 'archived';

const FIELD_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const FIELD_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;

export interface FieldDefinitionRecord {
  id: string;
  workspaceId: string;
  key: string;
  label: string;
  description: string;
  valueType: FieldValueType;
  cardinality: FieldCardinality;
  scope: string;
  lifecycle: FieldLifecycle;
  defaultValue: unknown;
  settings: Record<string, unknown>;
  capabilities: Record<string, boolean>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface FieldOptionRecord {
  id: string;
  fieldId: string;
  value: string;
  label: string;
  colorToken: string | null;
  sortOrder: number;
  active: boolean;
}

export interface TypeFieldBinding {
  fieldId: string;
  typeId: string;
  required: boolean;
  sortOrder: number;
}

export interface FieldDefinitionEntry {
  record: FieldDefinitionRecord;
  options: FieldOptionRecord[];
}

export interface FieldOptionInput {
  optionId?: string;
  value: string;
  label?: string;
  colorToken?: string | null;
  sortOrder?: number;
  order?: number;
  active?: boolean;
}

interface FieldDefRow {
  id: string;
  workspace_id: string;
  key: string;
  label: string;
  description: string;
  value_type: FieldValueType;
  cardinality: FieldCardinality;
  scope: string;
  lifecycle: FieldLifecycle;
  default_value_json: string | null;
  settings_json: string;
  capabilities_json: string;
  version: number;
  created_at: string;
  updated_at: string;
}

interface FieldOptionRow {
  id: string;
  field_id: string;
  value: string;
  label: string;
  color_token: string | null;
  sort_order: number;
  active: number;
}

function defaultCapabilities(valueType: FieldValueType): Record<string, boolean> {
  return {
    filter: true,
    sort: valueType !== 'markdown' && valueType !== 'boolean',
    group: valueType === 'enum' || valueType === 'boolean' || valueType === 'user',
    aggregate: valueType === 'number' || valueType === 'enum',
    navigation: valueType === 'enum',
  };
}

function normalizeCapabilities(valueType: FieldValueType, input?: Record<string, unknown>): Record<string, boolean> {
  const caps = defaultCapabilities(valueType);
  if (input !== undefined) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ValidationError('invalid_capabilities');
    for (const [key, value] of Object.entries(input)) {
      if (typeof value !== 'boolean') throw new ValidationError('invalid_capabilities');
      caps[key] = value;
    }
  }
  return caps;
}

function rowToRecord(row: FieldDefRow): FieldDefinitionRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    key: row.key,
    label: row.label,
    description: row.description,
    valueType: row.value_type,
    cardinality: row.cardinality,
    scope: row.scope,
    lifecycle: row.lifecycle,
    defaultValue: row.default_value_json === null ? undefined : JSON.parse(row.default_value_json),
    settings: JSON.parse(row.settings_json || '{}') as Record<string, unknown>,
    capabilities: JSON.parse(row.capabilities_json || '{}') as Record<string, boolean>,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToOption(row: FieldOptionRow): FieldOptionRecord {
  return {
    id: row.id,
    fieldId: row.field_id,
    value: row.value,
    label: row.label,
    colorToken: row.color_token,
    sortOrder: row.sort_order,
    active: row.active === 1,
  };
}

function listOptions(db: Database.Database, fieldId: string): FieldOptionRecord[] {
  const rows = db.prepare('SELECT * FROM field_option WHERE field_id = ? ORDER BY sort_order ASC, rowid ASC').all(fieldId) as FieldOptionRow[];
  return rows.map(rowToOption);
}

function getFieldRow(db: Database.Database, workspaceId: string, fieldId: string): FieldDefRow | undefined {
  return db.prepare('SELECT * FROM field_def WHERE workspace_id = ? AND id = ?').get(workspaceId, fieldId) as FieldDefRow | undefined;
}

export function getFieldDefinition(db: Database.Database, workspaceId: string, fieldId: string): FieldDefinitionEntry | null {
  const row = getFieldRow(db, workspaceId, fieldId);
  return row ? { record: rowToRecord(row), options: listOptions(db, row.id) } : null;
}

export function listFieldDefinitions(
  db: Database.Database,
  workspaceId: string,
  opts?: { includeArchived?: boolean },
): FieldDefinitionEntry[] {
  const where = opts?.includeArchived ? 'workspace_id = ?' : "workspace_id = ? AND lifecycle = 'active'";
  const rows = db.prepare(`SELECT * FROM field_def WHERE ${where} ORDER BY created_at ASC, id ASC`).all(workspaceId) as FieldDefRow[];
  return rows.map((row) => ({ record: rowToRecord(row), options: listOptions(db, row.id) }));
}

export function fieldToApi(entry: FieldDefinitionEntry): Record<string, unknown> {
  const { record, options } = entry;
  return {
    fieldId: record.id,
    id: record.id,
    key: record.key,
    name: record.label,
    label: record.label,
    description: record.description,
    valueType: record.valueType,
    cardinality: record.cardinality,
    scope: record.scope,
    lifecycle: record.lifecycle,
    status: record.lifecycle,
    defaultValue: record.defaultValue ?? null,
    settings: record.settings,
    capabilities: record.capabilities,
    options: options.map((opt) => ({
      optionId: opt.id,
      id: opt.id,
      value: opt.value,
      label: opt.label,
      colorToken: opt.colorToken,
      order: opt.sortOrder,
      sortOrder: opt.sortOrder,
      active: opt.active,
    })),
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function canManageFieldDictionary(db: Database.Database, workspaceId: string, actorId: string): boolean {
  const role = getWorkspaceRole(db, actorId, workspaceId);
  return role === 'owner' || role === 'admin';
}

function writeFieldAudit(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; resourceType: string; resourceId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, input.resourceType, input.resourceId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now);
}

function assertEnumOptionsInput(valueType: FieldValueType, options: FieldOptionInput[] | undefined): void {
  if (valueType === 'enum') {
    if (!Array.isArray(options) || options.length === 0) throw new ValidationError('enum_options_required');
  } else if (options !== undefined && (!Array.isArray(options) || options.length > 0)) {
    throw new ValidationError('options_only_for_enum');
  }
}

export function createFieldDefinition(
  db: Database.Database,
  input: {
    workspaceId: string;
    actorId: string;
    fieldId?: string;
    key?: string;
    label?: string;
    name?: string;
    description?: string;
    valueType: FieldValueType;
    cardinality?: FieldCardinality;
    defaultValue?: unknown;
    settings?: Record<string, unknown>;
    capabilities?: Record<string, boolean>;
    options?: FieldOptionInput[];
  },
): FieldDefinitionRecord {
  return db.transaction(() => {
    const fieldId = input.fieldId ?? `fld_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    if (!FIELD_ID_PATTERN.test(fieldId)) throw new ValidationError('invalid_field_id');
    const key = input.key ?? fieldId;
    if (typeof key !== 'string' || !FIELD_KEY_PATTERN.test(key)) throw new ValidationError('invalid_field_key');
    const label = (input.label ?? input.name ?? '').trim();
    if (!label) throw new ValidationError('field_label_required');
    if (!FIELD_VALUE_TYPES.includes(input.valueType)) throw new ValidationError('invalid_value_type');
    const cardinality: FieldCardinality = input.cardinality ?? 'single';
    if (cardinality !== 'single' && cardinality !== 'multiple') throw new ValidationError('invalid_cardinality');
    assertEnumOptionsInput(input.valueType, input.options);
    if (input.settings !== undefined && (!input.settings || typeof input.settings !== 'object' || Array.isArray(input.settings))) {
      throw new ValidationError('invalid_settings');
    }

    const settings = input.settings ?? {};
    const seenValues = new Set<string>();
    const options: FieldOptionRecord[] = (input.options ?? []).map((opt, index) => {
      if (!opt || typeof opt.value !== 'string' || !opt.value.trim()) throw new ValidationError('invalid_option_value');
      const value = opt.value.trim();
      if (seenValues.has(value)) throw new ValidationError('duplicate_option_value');
      seenValues.add(value);
      const optionId = opt.optionId ?? `opt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      if (!FIELD_ID_PATTERN.test(optionId)) throw new ValidationError('invalid_option_id');
      return {
        id: optionId,
        fieldId,
        value,
        label: (opt.label ?? value).trim() || value,
        colorToken: opt.colorToken ?? null,
        sortOrder: opt.sortOrder ?? opt.order ?? index * 10 + 10,
        active: opt.active !== false,
      };
    });

    const capabilities = normalizeCapabilities(input.valueType, input.capabilities);
    const now = new Date().toISOString();
    const defaultValue = input.defaultValue === undefined ? null : input.defaultValue;

    try {
      db.prepare(
        `INSERT INTO field_def (id, workspace_id, key, label, description, value_type, cardinality, scope, lifecycle, default_value_json, settings_json, capabilities_json, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'workspace', 'active', ?, ?, ?, 1, ?, ?)`,
      ).run(
        fieldId, input.workspaceId, key, label, input.description ?? '', input.valueType, cardinality,
        defaultValue === null ? null : JSON.stringify(defaultValue),
        JSON.stringify(settings), JSON.stringify(capabilities), now, now,
      );
    } catch (err) {
      if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) {
        throw new ValidationError('field_already_exists');
      }
      throw err;
    }

    const optStmt = db.prepare(
      'INSERT INTO field_option (id, field_id, value, label, color_token, sort_order, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    for (const opt of options) {
      optStmt.run(opt.id, fieldId, opt.value, opt.label, opt.colorToken, opt.sortOrder, opt.active ? 1 : 0, now, now);
    }

    const record = rowToRecord(getFieldRow(db, input.workspaceId, fieldId)!);
    if (record.defaultValue !== undefined) {
      normalizeFieldValue(db, record, options, record.defaultValue, undefined, input.workspaceId);
    }

    writeFieldAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'field.created', resourceType: 'field',
      resourceId: fieldId, payload: { fieldId, key, label, valueType: record.valueType, cardinality }, now,
    });
    return record;
  })();
}

export function updateFieldDefinition(
  db: Database.Database,
  input: {
    workspaceId: string;
    actorId: string;
    fieldId: string;
    expectedVersion?: number;
    label?: string;
    name?: string;
    description?: string;
    valueType?: string;
    key?: string;
    lifecycle?: FieldLifecycle;
    status?: 'active' | 'archived';
    defaultValue?: unknown;
    settings?: Record<string, unknown>;
    capabilities?: Record<string, boolean>;
    options?: FieldOptionInput[];
  },
): FieldDefinitionRecord {
  return db.transaction(() => {
    const existingRow = getFieldRow(db, input.workspaceId, input.fieldId);
    if (!existingRow) throw new FieldNotFoundError(input.fieldId);
    if (input.expectedVersion !== undefined && input.expectedVersion !== existingRow.version) {
      throw new VersionConflictError(input.fieldId);
    }
    if (input.valueType !== undefined && input.valueType !== existingRow.value_type) {
      throw new ValidationError('field_value_type_locked');
    }
    if (input.key !== undefined && input.key !== existingRow.key) {
      throw new ValidationError('field_key_locked');
    }
    const nextLifecycle = input.lifecycle ?? input.status ?? existingRow.lifecycle;
    if (nextLifecycle !== 'active' && nextLifecycle !== 'archived') throw new ValidationError('invalid_field_lifecycle');
    if (input.label !== undefined || input.name !== undefined) {
      const nextLabel = (input.label ?? input.name ?? '').trim();
      if (!nextLabel) throw new ValidationError('field_label_required');
    }

    const now = new Date().toISOString();
    let options = listOptions(db, existingRow.id);
    if (input.options !== undefined) {
      if (existingRow.value_type !== 'enum') {
        if (input.options.length > 0) throw new ValidationError('options_only_for_enum');
      } else {
        if (!Array.isArray(input.options)) throw new ValidationError('invalid_options');
        const nextOptions = [...options];
        const seenNewValues = new Set<string>();
        for (const optIn of input.options) {
          if (!optIn || typeof optIn.value !== 'string' || !optIn.value.trim()) throw new ValidationError('invalid_option_value');
          const value = optIn.value.trim();
          let idx = optIn.optionId ? nextOptions.findIndex((o) => o.id === optIn.optionId) : -1;
          if (idx === -1) idx = nextOptions.findIndex((o) => o.value === value);
          if (idx >= 0) {
            const prev = nextOptions[idx]!;
            if (prev.value !== value) throw new ValidationError('option_value_locked');
            nextOptions[idx] = {
              ...prev,
              label: optIn.label !== undefined ? (optIn.label.trim() || prev.label) : prev.label,
              colorToken: optIn.colorToken !== undefined ? optIn.colorToken : prev.colorToken,
              sortOrder: optIn.sortOrder ?? optIn.order ?? prev.sortOrder,
              active: optIn.active !== undefined ? optIn.active : prev.active,
            };
          } else {
            if (seenNewValues.has(value)) throw new ValidationError('duplicate_option_value');
            seenNewValues.add(value);
            const optionId = optIn.optionId ?? `opt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
            if (!FIELD_ID_PATTERN.test(optionId)) throw new ValidationError('invalid_option_id');
            nextOptions.push({
              id: optionId,
              fieldId: existingRow.id,
              value,
              label: (optIn.label ?? value).trim() || value,
              colorToken: optIn.colorToken ?? null,
              sortOrder: optIn.sortOrder ?? optIn.order ?? (nextOptions.length + 1) * 10,
              active: optIn.active !== false,
            });
          }
        }

        db.prepare('DELETE FROM field_option WHERE field_id = ?').run(existingRow.id);
        const optStmt = db.prepare(
          'INSERT INTO field_option (id, field_id, value, label, color_token, sort_order, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        );
        for (const opt of nextOptions) {
          optStmt.run(opt.id, existingRow.id, opt.value, opt.label, opt.colorToken, opt.sortOrder, opt.active ? 1 : 0, now, now);
        }
        options = nextOptions.sort((a, b) => a.sortOrder - b.sortOrder);
      }
    }

    const label = input.label !== undefined || input.name !== undefined ? (input.label ?? input.name ?? '').trim() : existingRow.label;
    const settings = input.settings !== undefined
      ? (() => {
          if (!input.settings || typeof input.settings !== 'object' || Array.isArray(input.settings)) throw new ValidationError('invalid_settings');
          return input.settings;
        })()
      : JSON.parse(existingRow.settings_json || '{}') as Record<string, unknown>;
    const capabilities = normalizeCapabilities(existingRow.value_type, input.capabilities ?? (JSON.parse(existingRow.capabilities_json || '{}') as Record<string, boolean>));
    const defaultValue = 'defaultValue' in input ? (input.defaultValue ?? null) : (existingRow.default_value_json === null ? null : JSON.parse(existingRow.default_value_json));

    const record: FieldDefinitionRecord = {
      ...rowToRecord(existingRow),
      label,
      description: input.description !== undefined ? String(input.description) : existingRow.description,
      lifecycle: nextLifecycle,
      defaultValue: defaultValue ?? undefined,
      settings,
      capabilities,
      version: existingRow.version + 1,
      updatedAt: now,
    };
    if (record.defaultValue !== undefined) {
      normalizeFieldValue(db, record, options, record.defaultValue, undefined, input.workspaceId);
    }

    db.prepare(
      `UPDATE field_def SET label = ?, description = ?, lifecycle = ?, default_value_json = ?, settings_json = ?, capabilities_json = ?, version = ?, updated_at = ?
       WHERE id = ? AND workspace_id = ?`,
    ).run(
      record.label, record.description, record.lifecycle, defaultValue === null ? null : JSON.stringify(defaultValue),
      JSON.stringify(record.settings), JSON.stringify(record.capabilities), record.version, now, existingRow.id, input.workspaceId,
    );

    writeFieldAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'field.updated', resourceType: 'field',
      resourceId: existingRow.id, payload: { fieldId: existingRow.id, label: record.label, lifecycle: record.lifecycle, version: record.version }, now,
    });
    return record;
  })();
}

export function setTypeFieldBindings(
  db: Database.Database,
  input: {
    workspaceId: string;
    typeId: string;
    actorId: string;
    bindings: Array<{ fieldId: string; required?: boolean; sortOrder?: number }>;
  },
): void {
  return db.transaction(() => {
    if (typeof input.typeId !== 'string' || !input.typeId.trim()) throw new ValidationError('invalid_task_type');
    if (!Array.isArray(input.bindings)) throw new ValidationError('invalid_type_bindings');
    const typeId = input.typeId.trim();
    const seen = new Set<string>();
    input.bindings.forEach((b, index) => {
      if (!b || typeof b.fieldId !== 'string' || !FIELD_ID_PATTERN.test(b.fieldId)) throw new ValidationError('invalid_field_id');
      if (seen.has(b.fieldId)) throw new ValidationError('duplicate_type_field_binding');
      seen.add(b.fieldId);
      const row = getFieldRow(db, input.workspaceId, b.fieldId);
      if (!row) throw new FieldNotFoundError(b.fieldId);
      if (b.sortOrder !== undefined && (typeof b.sortOrder !== 'number' || !Number.isFinite(b.sortOrder))) {
        throw new ValidationError('invalid_sort_order');
      }
      void index;
    });

    const now = new Date().toISOString();
    db.prepare('DELETE FROM type_field WHERE workspace_id = ? AND type_id = ?').run(input.workspaceId, typeId);
    const stmt = db.prepare(
      'INSERT INTO type_field (workspace_id, type_id, field_id, required, sort_order, visibility, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    input.bindings.forEach((b, index) => {
      stmt.run(input.workspaceId, typeId, b.fieldId, b.required ? 1 : 0, b.sortOrder ?? (index + 1) * 10, 'visible', now, now);
    });

    writeFieldAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'type_field.updated', resourceType: 'task_type',
      resourceId: typeId, payload: { typeId, bindings: input.bindings.map((b) => ({ fieldId: b.fieldId, required: !!b.required })) }, now,
    });
  })();
}

export function getTypeFieldBindings(db: Database.Database, workspaceId: string, typeId: string): TypeFieldBinding[] {
  const rows = db.prepare(
    'SELECT field_id, type_id, required, sort_order FROM type_field WHERE workspace_id = ? AND type_id = ? ORDER BY sort_order ASC, rowid ASC',
  ).all(workspaceId, typeId) as Array<{ field_id: string; type_id: string; required: number; sort_order: number }>;
  return rows.map((r) => ({ fieldId: r.field_id, typeId: r.type_id, required: r.required === 1, sortOrder: r.sort_order }));
}

function isMissingValue(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

function normalizeDayString(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value) return null;
  return value;
}

function normalizeScalar(
  db: Database.Database,
  record: FieldDefinitionRecord,
  options: FieldOptionRecord[],
  value: unknown,
  previousValue: unknown,
  workspaceId: string,
): unknown {
  const fail = () => new ValidationError(`invalid_field_value:${record.id}`);
  switch (record.valueType) {
    case 'text':
    case 'markdown':
    case 'url': {
      if (typeof value !== 'string') throw fail();
      const maxLength = record.settings.maxLength;
      if (typeof maxLength === 'number' && value.length > maxLength) throw fail();
      return value;
    }
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) throw fail();
      if (typeof record.settings.min === 'number' && value < record.settings.min) throw fail();
      if (typeof record.settings.max === 'number' && value > record.settings.max) throw fail();
      return value;
    }
    case 'boolean':
      if (typeof value !== 'boolean') throw fail();
      return value;
    case 'date': {
      const day = normalizeDayString(value);
      if (day === null) throw fail();
      return day;
    }
    case 'datetime': {
      if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw fail();
      return new Date(value).toISOString();
    }
    case 'user': {
      if (typeof value !== 'string' || !getWorkspaceRole(db, value, workspaceId)) {
        throw new ValidationError(`invalid_field_user:${record.id}`);
      }
      return value;
    }
    case 'enum': {
      if (typeof value !== 'string') throw fail();
      const option = options.find((o) => o.value === value);
      if (!option) throw new ValidationError(`invalid_field_option:${record.id}`);
      if (!option.active) {
        const previousValues = Array.isArray(previousValue) ? previousValue : previousValue !== undefined && previousValue !== null ? [previousValue] : [];
        if (!previousValues.includes(value)) {
          throw new ValidationError(`inactive_field_option:${record.id}`);
        }
      }
      return value;
    }
  }
}

function normalizeFieldValue(
  db: Database.Database,
  record: FieldDefinitionRecord,
  options: FieldOptionRecord[],
  value: unknown,
  previousValue: unknown,
  workspaceId: string,
): unknown {
  if (value === null || value === undefined) return null;
  if (record.cardinality === 'multiple') {
    if (!Array.isArray(value)) throw new ValidationError(`invalid_field_value:${record.id}`);
    const out: unknown[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      if (item === null || item === undefined) continue;
      const prevItem = Array.isArray(previousValue) && previousValue.includes(item) ? item : undefined;
      const normalized = normalizeScalar(db, record, options, item, prevItem, workspaceId);
      const key = JSON.stringify(normalized);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(normalized);
      }
    }
    return out;
  }
  if (Array.isArray(value)) throw new ValidationError(`invalid_field_value:${record.id}`);
  return normalizeScalar(db, record, options, value, previousValue, workspaceId);
}

export function validateCustomDataForTask(
  db: Database.Database,
  input: {
    workspaceId: string;
    typeId: string;
    customData: Record<string, unknown>;
    existingData?: Record<string, unknown>;
    isCreate: boolean;
  },
): Record<string, unknown> {
  const bindings = getTypeFieldBindings(db, input.workspaceId, input.typeId);
  const bindingByField = new Map(bindings.map((b) => [b.fieldId, b]));
  const typeHasBindings = bindings.length > 0;
  const existingData = input.existingData ?? {};

  const result: Record<string, unknown> = input.isCreate ? {} : { ...existingData };
  if (input.isCreate) {
    const activeFields = db.prepare("SELECT * FROM field_def WHERE workspace_id = ? AND lifecycle = 'active'").all(input.workspaceId) as FieldDefRow[];
    for (const row of activeFields) {
      if (row.default_value_json !== null && !(row.id in input.customData)) {
        if (typeHasBindings && !bindingByField.has(row.id)) continue;
        result[row.id] = JSON.parse(row.default_value_json);
      }
    }
  }

  const optionCache = new Map<string, FieldOptionRecord[]>();
  for (const key of Object.keys(input.customData)) {
    const row = getFieldRow(db, input.workspaceId, key);
    if (!row) throw new ValidationError(`unknown_field:${key}`);
    if (row.lifecycle !== 'active') throw new ValidationError(`field_archived:${key}`);
    if (typeHasBindings && !bindingByField.has(key)) throw new ValidationError(`field_not_bound_to_type:${key}`);
    const options = optionCache.get(key) ?? listOptions(db, key);
    optionCache.set(key, options);
    result[key] = normalizeFieldValue(db, rowToRecord(row), options, input.customData[key], existingData[key], input.workspaceId);
  }

  for (const binding of bindings) {
    if (!binding.required) continue;
    if (!input.isCreate && !(binding.fieldId in input.customData)) continue;
    if (isMissingValue(result[binding.fieldId])) {
      throw new ValidationError(`required_field_missing:${binding.fieldId}`);
    }
  }

  return result;
}

export function buildCustomQueryFieldPolicies(db: Database.Database, workspaceId: string): QueryFieldPolicy[] {
  const rows = db.prepare(
    "SELECT * FROM field_def WHERE workspace_id = ? AND lifecycle = 'active' AND cardinality = 'single'",
  ).all(workspaceId) as FieldDefRow[];
  const policies: QueryFieldPolicy[] = [];
  for (const row of rows) {
    const record = rowToRecord(row);
    const contexts: Array<'filter' | 'sort' | 'group'> = [];
    if (record.capabilities.filter) contexts.push('filter');
    if (record.capabilities.sort) contexts.push('sort');
    if (record.capabilities.group) contexts.push('group');

    let valueType: QueryFieldValueType;
    let columnValue: 'value_text' | 'value_num' = 'value_text';
    let operators: string[];
    switch (record.valueType) {
      case 'number':
        valueType = 'number';
        columnValue = 'value_num';
        operators = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'];
        break;
      case 'boolean':
        valueType = 'enum';
        operators = ['eq', 'ne', 'empty', 'notEmpty'];
        break;
      case 'enum':
        valueType = 'enum';
        operators = ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'];
        break;
      case 'user':
        valueType = 'user';
        operators = ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'];
        break;
      case 'date':
      case 'datetime':
        valueType = 'date';
        operators = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'];
        break;
      default:
        valueType = 'text';
        operators = ['eq', 'ne', 'contains', 'startsWith', 'empty', 'notEmpty'];
        break;
    }
    const column = `(SELECT ${columnValue} FROM task_field_value_index WHERE task_id = task.id AND field_id = '${record.id}')`;
    policies.push({ fieldId: record.id, column, valueType, operators, contexts });
  }
  return policies;
}
