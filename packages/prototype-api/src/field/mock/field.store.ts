import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import { parseJsonObject, type Row } from '../../shared/prototype-state.js'
import { asRecord, booleanValue, requiredText } from '../../shared/domain.js'
import { fieldToApi } from '../../shared/serializers.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'

const VALUE_TYPES = new Set(['text', 'number', 'enum', 'boolean', 'date', 'user', 'url'])

function replaceFieldOptions(store: PrototypeStore, fieldId: string, options: unknown): void {
  if (!Array.isArray(options)) return
  store.db.field_option = store.db.field_option.filter((option) => option.field_id !== fieldId)
  options.forEach((raw, index) => {
    const option = asRecord(raw)
    const value = option.value ?? option.id ?? `option_${index + 1}`
    store.db.field_option.push({
      id: option.optionId ?? option.id ?? `${fieldId}_${store.nextSequence().toString(36)}`,
      field_id: fieldId,
      value: String(value),
      label: typeof option.label === 'string' ? option.label : String(value),
      color_token: typeof option.colorToken === 'string' ? option.colorToken : null,
      sort_order: Number(option.sortOrder ?? option.order ?? index),
      active: booleanValue(option.active, true) ? 1 : 0,
      created_at: store.now(),
      updated_at: store.now(),
    })
  })
}

export class FieldStore {
  constructor(private readonly store: PrototypeStore) {}

  list(query: Record<string, unknown>): Record<string, unknown> {
    const includeArchived = query.includeArchived === true || query.includeArchived === 'true'
    const fields = this.store.db.field_def
      .filter((field) => includeArchived || field.lifecycle !== 'archived')
      .map((field) => fieldToApi(this.store, field))
    return { fields }
  }

  get(fieldId: string): Record<string, unknown> {
    const field = findById(this.store.db.field_def, fieldId)
    if (!field) notFound('字段不存在')
    return { field: fieldToApi(this.store, field) }
  }

  create(body: Record<string, unknown>): Record<string, unknown> {
    const label = requiredText(body.label ?? body.name, 'label')
    const valueType = typeof body.valueType === 'string' ? body.valueType : 'text'
    if (!VALUE_TYPES.has(valueType)) invalid('valueType', '字段类型不合法')
    const rawId = body.fieldId ?? body.id
    const fieldId = typeof rawId === 'string' && rawId.trim() ? rawId.trim() : `fld_${this.store.nextSequence().toString(36).padStart(8, '0')}`
    if (findById(this.store.db.field_def, fieldId)) invalid('fieldId', '字段标识已存在')
    const timestamp = this.store.now()
    const row: Row = {
      id: fieldId,
      workspace_id: this.store.workspaceId(),
      key: typeof body.key === 'string' && body.key.trim() ? body.key.trim() : fieldId,
      label,
      description: typeof body.description === 'string' ? body.description : '',
      value_type: valueType,
      cardinality: body.cardinality === 'multiple' ? 'multiple' : 'single',
      scope: typeof body.scope === 'string' ? body.scope : 'workspace',
      lifecycle: 'active',
      default_value_json: JSON.stringify(body.defaultValue ?? null),
      settings_json: JSON.stringify(asRecord(body.settings)),
      capabilities_json: JSON.stringify({
        filter: true,
        sort: true,
        group: true,
        aggregate: false,
        navigation: true,
        ...asRecord(body.capabilities),
      }),
      version: 1,
      created_at: timestamp,
      updated_at: timestamp,
    }
    this.store.db.field_def.push(row)
    replaceFieldOptions(this.store, fieldId, body.options)
    return { field: fieldToApi(this.store, row) }
  }

  update(fieldId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.field_def, fieldId)
    if (!row) notFound('字段不存在')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    if ('label' in body || 'name' in body) row.label = requiredText(body.label ?? body.name, 'label')
    if ('key' in body && typeof body.key === 'string' && body.key.trim()) row.key = body.key.trim()
    if ('description' in body) row.description = typeof body.description === 'string' ? body.description : ''
    if ('valueType' in body) {
      if (typeof body.valueType !== 'string' || !VALUE_TYPES.has(body.valueType)) {
        invalid('valueType', '字段类型不合法')
      }
      row.value_type = body.valueType
    }
    if ('cardinality' in body) row.cardinality = body.cardinality === 'multiple' ? 'multiple' : 'single'
    if ('defaultValue' in body) row.default_value_json = JSON.stringify(body.defaultValue)
    if ('settings' in body) row.settings_json = JSON.stringify(asRecord(body.settings))
    if ('capabilities' in body) {
      row.capabilities_json = JSON.stringify({
        ...parseJsonObject(row.capabilities_json),
        ...asRecord(body.capabilities),
      })
    }
    if ('lifecycle' in body || 'status' in body) {
      const lifecycle = body.lifecycle ?? body.status
      row.lifecycle = lifecycle === 'archived' ? 'archived' : 'active'
    }
    replaceFieldOptions(this.store, fieldId, body.options)
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    return { field: fieldToApi(this.store, row) }
  }

  typeBindings(typeId: string): Record<string, unknown> {
    const rows = this.store.db.type_field
      .filter((binding) => binding.type_id === typeId)
      .sort((left, right) => Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0))
    const bindings = rows.map((binding) => {
      const field = findById(this.store.db.field_def, binding.field_id)
      return {
        fieldId: binding.field_id,
        typeId,
        required: Boolean(binding.required),
        sortOrder: Number(binding.sort_order ?? 0),
        visibility: binding.visibility ?? 'visible',
        ...(field ? { field: fieldToApi(this.store, field) } : {}),
      }
    })
    return {
      typeId,
      bindings,
      fields: bindings.map((binding) => binding.field).filter(Boolean),
    }
  }

  setTypeBindings(typeId: string, body: Record<string, unknown>): Record<string, unknown> {
    const raw = body.bindings ?? body.fields
    if (!Array.isArray(raw)) invalid('bindings', '字段绑定必须是数组')
    const seen = new Set<string>()
    const mutated = raw.map((entry, index) => {
      const value = asRecord(entry)
      const fieldId = typeof value.fieldId === 'string' ? value.fieldId : typeof value.id === 'string' ? value.id : ''
      if (!fieldId || !findById(this.store.db.field_def, fieldId)) invalid('bindings', `字段不存在：${fieldId}`)
      if (seen.has(fieldId)) invalid('bindings', `字段绑定重复：${fieldId}`)
      seen.add(fieldId)
      return {
        workspace_id: this.store.workspaceId(),
        type_id: typeId,
        field_id: fieldId,
        required: booleanValue(value.required, false) ? 1 : 0,
        sort_order: Number(value.sortOrder ?? index),
        visibility: typeof value.visibility === 'string' ? value.visibility : 'visible',
        created_at: this.store.now(),
        updated_at: this.store.now(),
      }
    })
    this.store.db.type_field = this.store.db.type_field.filter((entry) => entry.type_id !== typeId)
    this.store.db.type_field.push(...mutated)
    return this.typeBindings(typeId)
  }
}
