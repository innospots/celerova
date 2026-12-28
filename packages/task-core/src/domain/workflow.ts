import type { FilterAstNode } from '../query/types';

export interface SchemeStatusDefinition {
  id: string;
  name?: string;
  category?: string;
  enabled?: boolean;
  terminal?: boolean;
}

export interface SchemeTransitionDefinition {
  from: string;
  to: string;
  enabled?: boolean;
  requiredFields?: string[];
  requiredCondition?: FilterAstNode;
  confirmMessage?: string;
}

export interface StatusSchemeDefinition {
  id?: string;
  defaultStatus?: string;
  statuses: SchemeStatusDefinition[];
  transitions: SchemeTransitionDefinition[];
}

export interface TransitionGuardContext {
  currentUser: string;
  values: Record<string, unknown>;
}

export interface TransitionDecision {
  allowed: boolean;
  reason?: string;
}

function isEmptyValue(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

function comparePrimitive(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a === b ? 0 : a < b ? -1 : 1;
  const na = Number(a);
  const nb = Number(b);
  if (a !== '' && b !== '' && a !== null && b !== null && Number.isFinite(na) && Number.isFinite(nb)) {
    return na === nb ? 0 : na < nb ? -1 : 1;
  }
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

export function evaluateConditionAst(
  ast: FilterAstNode | undefined,
  context: TransitionGuardContext,
): boolean {
  if (!ast) return true;
  if (ast.kind === 'group') {
    if (ast.children.length === 0) return true;
    return ast.op === 'and'
      ? ast.children.every((c) => evaluateConditionAst(c, context))
      : ast.children.some((c) => evaluateConditionAst(c, context));
  }

  const raw = context.values[ast.fieldId];
  const expected = ast.value === 'currentUser' ? context.currentUser : ast.value;
  switch (ast.op) {
    case 'empty':
      return isEmptyValue(raw);
    case 'notEmpty':
      return !isEmptyValue(raw);
    case 'eq':
      return raw === expected;
    case 'ne':
      return raw !== expected;
    case 'contains':
      return expected !== undefined && expected !== null && expected !== '' && raw !== undefined && raw !== null && String(raw).includes(String(expected));
    case 'gt':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) > 0;
    case 'gte':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) >= 0;
    case 'lt':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) < 0;
    case 'lte':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) <= 0;
    case 'between':
      return Array.isArray(expected) && expected.length === 2 && !isEmptyValue(raw) && comparePrimitive(raw, expected[0]) >= 0 && comparePrimitive(raw, expected[1]) <= 0;
    case 'in': {
      if (!Array.isArray(expected)) return false;
      const list = expected.map((v) => (v === 'currentUser' ? context.currentUser : v));
      return list.includes(raw);
    }
    case 'notIn': {
      if (!Array.isArray(expected)) return true;
      const list = expected.map((v) => (v === 'currentUser' ? context.currentUser : v));
      return !list.includes(raw);
    }
    default:
      return false;
  }
}

export function canTransition(input: {
  scheme: StatusSchemeDefinition;
  currentStatusId: string;
  toStatusId: string;
  context: TransitionGuardContext;
}): TransitionDecision {
  const { scheme, currentStatusId, toStatusId, context } = input;
  const fromStatus = scheme.statuses.find((s) => s.id === currentStatusId);
  const toStatus = scheme.statuses.find((s) => s.id === toStatusId);
  if (!fromStatus || !toStatus) return { allowed: false, reason: 'status-not-found' };
  if (toStatus.enabled === false) return { allowed: false, reason: 'target-status-disabled' };

  const transition = scheme.transitions.find(
    (t) => t.from === currentStatusId && t.to === toStatusId && t.enabled !== false,
  );
  if (!transition) return { allowed: false, reason: 'transition-not-allowed' };

  for (const field of transition.requiredFields ?? []) {
    if (isEmptyValue(context.values[field])) {
      return { allowed: false, reason: 'required-fields-missing' };
    }
  }

  if (transition.requiredCondition && !evaluateConditionAst(transition.requiredCondition, context)) {
    return { allowed: false, reason: 'guard-condition-failed' };
  }
  return { allowed: true };
}
