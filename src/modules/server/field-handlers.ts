import { FieldNotFoundError, ValidationError } from '../store/errors';
import {
  canManageFieldDictionary,
  createFieldDefinition,
  fieldToApi,
  getFieldDefinition,
  getTypeFieldBindings,
  listFieldDefinitions,
  setTypeFieldBindings,
  updateFieldDefinition,
  type FieldValueType,
} from '../store/field-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createFieldHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const authError = (): HandlerResult | null => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    return null;
  };

  const manageError = (): HandlerResult | null => {
    const unauth = authError();
    if (unauth) return unauth;
    if (!canManageFieldDictionary(db, workspaceId, actorId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'field.manage.forbidden' } };
    }
    return null;
  };

  const typeBindingsBody = (typeId: string): Record<string, unknown> => ({
    typeId,
    bindings: getTypeFieldBindings(db, workspaceId, typeId).map((b) => {
      const entry = getFieldDefinition(db, workspaceId, b.fieldId);
      return {
        fieldId: b.fieldId,
        typeId: b.typeId,
        required: b.required,
        sortOrder: b.sortOrder,
        ...(entry ? { field: fieldToApi(entry) } : {}),
      };
    }),
  });

  const handleListFields = (opts?: { includeArchived?: boolean }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: { fields: listFieldDefinitions(db, workspaceId, opts).map(fieldToApi) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateField = (body: unknown): HandlerResult => {
    const forbidden = manageError();
    if (forbidden) return forbidden;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const record = createFieldDefinition(db, {
        workspaceId,
        actorId,
        fieldId: (body.fieldId ?? body.id) as string | undefined,
        key: body.key as string | undefined,
        label: body.label as string | undefined,
        name: body.name as string | undefined,
        description: body.description as string | undefined,
        valueType: body.valueType as FieldValueType,
        cardinality: body.cardinality as 'single' | 'multiple' | undefined,
        defaultValue: body.defaultValue,
        settings: body.settings as Record<string, unknown> | undefined,
        capabilities: body.capabilities as Record<string, boolean> | undefined,
        options: body.options as Parameters<typeof createFieldDefinition>[1]['options'],
      });
      const entry = getFieldDefinition(db, workspaceId, record.id)!;
      return { status: 201, body: { field: fieldToApi(entry) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetField = (fieldId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const entry = getFieldDefinition(db, workspaceId, fieldId);
      if (!entry) throw new FieldNotFoundError(fieldId);
      return { status: 200, body: { field: fieldToApi(entry) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUpdateField = (fieldId: string, body: unknown): HandlerResult => {
    const forbidden = manageError();
    if (forbidden) return forbidden;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      updateFieldDefinition(db, {
        workspaceId,
        actorId,
        fieldId,
        expectedVersion: body.expectedVersion as number | undefined,
        label: body.label as string | undefined,
        name: body.name as string | undefined,
        description: body.description as string | undefined,
        valueType: body.valueType as string | undefined,
        key: body.key as string | undefined,
        lifecycle: body.lifecycle as 'active' | 'archived' | undefined,
        status: body.status as 'active' | 'archived' | undefined,
        defaultValue: body.defaultValue,
        settings: body.settings as Record<string, unknown> | undefined,
        capabilities: body.capabilities as Record<string, boolean> | undefined,
        options: body.options as Parameters<typeof updateFieldDefinition>[1]['options'],
      });
      return { status: 200, body: { field: fieldToApi(getFieldDefinition(db, workspaceId, fieldId)!) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetTypeFields = (typeId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    if (typeof typeId !== 'string' || !typeId.trim()) return { status: 400, body: { error: 'validation_error', reason: 'invalid_task_type' } };
    try {
      return { status: 200, body: typeBindingsBody(typeId) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleSetTypeFields = (typeId: string, body: unknown): HandlerResult => {
    const forbidden = manageError();
    if (forbidden) return forbidden;
    try {
      if (!isPlainObject(body) || !Array.isArray(body.bindings)) throw new ValidationError('invalid_type_bindings');
      setTypeFieldBindings(db, {
        workspaceId,
        typeId,
        actorId,
        bindings: body.bindings as Array<{ fieldId: string; required?: boolean; sortOrder?: number }>,
      });
      return { status: 200, body: typeBindingsBody(typeId) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleListFields, handleCreateField, handleGetField, handleUpdateField, handleGetTypeFields, handleSetTypeFields };
}
