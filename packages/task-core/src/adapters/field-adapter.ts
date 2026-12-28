export type FieldDefValueType =
  | 'text'
  | 'markdown'
  | 'enum'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'user'
  | 'url';

export interface FieldDefOption {
  value: string;
  label: string;
  colorToken?: string;
  active?: boolean;
}

export interface FieldDefinitionView {
  fieldId: string;
  label: string;
  valueType: FieldDefValueType;
  cardinality?: 'single' | 'multiple';
  options?: FieldDefOption[];
  unit?: string;
  precision?: number;
  required?: boolean;
  emptyLabel?: string;
  capabilities?: { filter?: boolean; sort?: boolean; group?: boolean; aggregate?: boolean };
}

export type MetaFieldValueShape = string | number | boolean | string[];

export function coerceFieldValue(value: unknown): MetaFieldValueShape | undefined {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value);
}

export function fieldDefinitionToMetaInputProps(
  fd: FieldDefinitionView,
  value: unknown,
  onChange: (next: MetaFieldValueShape | undefined) => void,
) {
  return {
    valueType: fd.valueType,
    cardinality: fd.cardinality ?? ('single' as const),
    options: fd.options,
    unit: fd.unit,
    precision: fd.precision,
    emptyLabel: fd.emptyLabel,
    value: coerceFieldValue(value),
    onChange,
  };
}

export function filterVisibleFields<T extends { fieldId: string }>(
  fields: readonly T[],
  canViewField: (fieldId: string) => boolean,
): T[] {
  return fields.filter((f) => canViewField(f.fieldId));
}
