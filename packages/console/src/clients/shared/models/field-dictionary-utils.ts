import type { FieldDefinitionDraft } from '@pactor-app/blocks';
import type { FieldDefValueType, FieldDefinitionView } from './task-view-types'

export type { FieldDefinitionDraft };

export type FieldsFetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface FieldOptionApi {
  value: string;
  label: string;
  colorToken?: string | null;
  order?: number;
  sortOrder?: number;
  active?: boolean;
  optionId?: string;
}

export type CustomFieldValueType =
  | 'text' | 'markdown' | 'enum' | 'number' | 'boolean' | 'date' | 'datetime' | 'user' | 'url';

export interface FieldApiRecord {
  fieldId: string;
  key: string;
  label: string;
  name?: string;
  description?: string;
  valueType: CustomFieldValueType;
  cardinality?: 'single' | 'multiple';
  lifecycle?: string;
  defaultValue?: unknown;
  settings?: { unit?: string; precision?: number; emptyLabel?: string; [k: string]: unknown };
  capabilities?: Record<string, boolean>;
  options?: FieldOptionApi[];
  version?: number;
}

export interface TypeBindingItem {
  fieldId: string;
  required?: boolean;
  sortOrder?: number;
}

export function fieldApiToView(field: FieldApiRecord): FieldDefinitionView {
  return {
    fieldId: field.fieldId,
    label: field.label ?? field.name ?? field.fieldId,
    valueType: field.valueType as FieldDefValueType,
    cardinality: field.cardinality ?? 'single',
    ...(field.options
      ? {
          options: field.options.map((o) => ({
            value: o.value,
            label: o.label,
            ...(o.colorToken !== undefined && o.colorToken !== null
              ? { colorToken: o.colorToken }
              : {}),
            active: o.active !== false,
          })),
        }
      : {}),
    ...(field.settings?.unit !== undefined ? { unit: field.settings.unit } : {}),
    ...(field.settings?.precision !== undefined ? { precision: field.settings.precision } : {}),
    ...(field.settings?.emptyLabel !== undefined ? { emptyLabel: field.settings.emptyLabel } : {}),
  };
}

export function fieldApiToDraft(field: FieldApiRecord): FieldDefinitionDraft {
  const caps = field.capabilities ?? {};
  return {
    fieldId: field.fieldId,
    name: field.label,
    description: field.description ?? '',
    valueType: field.valueType,
    cardinality: field.cardinality ?? 'single',
    capabilities: {
      filter: caps.filter !== false,
      sort: caps.sort === true,
      group: caps.group !== false,
      aggregate: caps.aggregate === true,
      navigation: caps.navigation === true,
    },
    ...(field.valueType === 'enum'
      ? {
          options: (field.options ?? []).map((o) => ({
            value: o.value,
            label: o.label,
            ...(o.colorToken !== undefined && o.colorToken !== null
              ? { colorToken: o.colorToken }
              : {}),
            active: o.active !== false,
          })),
        }
      : {}),
  };
}

export function draftToFieldPayload(draft: FieldDefinitionDraft): Record<string, unknown> {
  return {
    name: draft.name,
    description: draft.description ?? '',
    valueType: draft.valueType,
    cardinality: draft.cardinality,
    capabilities: {
      filter: Boolean(draft.capabilities?.filter),
      sort: Boolean(draft.capabilities?.sort),
      group: Boolean(draft.capabilities?.group),
      aggregate: Boolean(draft.capabilities?.aggregate),
      navigation: Boolean(draft.capabilities?.navigation),
    },
    ...(draft.valueType === 'enum'
      ? {
          options: (draft.options ?? []).map((o, index) => ({
            value: o.value,
            label: o.label,
            colorToken: o.colorToken ?? null,
            active: o.active !== false,
            order: (index + 1) * 10,
          })),
        }
      : {}),
  };
}

export function fieldsForTaskType(
  fields: FieldApiRecord[],
  bindings: TypeBindingItem[] | undefined,
): Array<{ field: FieldApiRecord; required: boolean }> {
  const activeFields = fields.filter((f) => f.lifecycle !== 'archived');
  if (!bindings || bindings.length === 0) {
    return activeFields.map((field) => ({ field, required: false }));
  }
  const byId = new Map(activeFields.map((f) => [f.fieldId, f]));
  const result: Array<{ field: FieldApiRecord; required: boolean }> = [];
  for (const binding of bindings) {
    const field = byId.get(binding.fieldId);
    if (field) result.push({ field, required: Boolean(binding.required) });
  }
  return result;
}

export function buildCreateCustomData(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}
