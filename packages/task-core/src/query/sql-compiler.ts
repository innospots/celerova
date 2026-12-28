import {
  QueryPolicyError,
  type CompiledFilter,
  type CompiledQuery,
  type FilterAstNode,
  type QueryActorContext,
  type QueryFieldPolicy,
  type QuerySpec,
} from './types';

export const RELATIVE_DATE_TOKENS = ['today', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'] as const;
export type RelativeDateToken = (typeof RELATIVE_DATE_TOKENS)[number];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function dayKeyInZone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

function addDaysToDayKey(key: string, delta: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

export function resolveDateTokenRange(
  token: RelativeDateToken,
  now: Date,
  timeZone: string,
): { startDay: string; endDay: string } {
  const today = dayKeyInZone(now, timeZone);
  const [y, m] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, Number(today.slice(8, 10)))).getUTCDay();
  const mondayOffset = -((dow + 6) % 7);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  switch (token) {
    case 'today':
      return { startDay: today, endDay: today };
    case 'thisWeek': {
      const monday = addDaysToDayKey(today, mondayOffset);
      return { startDay: monday, endDay: addDaysToDayKey(monday, 6) };
    }
    case 'lastWeek': {
      const lastMonday = addDaysToDayKey(today, mondayOffset - 7);
      return { startDay: lastMonday, endDay: addDaysToDayKey(lastMonday, 6) };
    }
    case 'thisMonth':
      return { startDay: `${y}-${pad2(m)}-01`, endDay: `${y}-${pad2(m)}-${pad2(daysInMonth)}` };
    case 'lastMonth': {
      const lastMonthEnd = addDaysToDayKey(`${y}-${pad2(m)}-01`, -1);
      const [py, pm] = lastMonthEnd.split('-');
      const prevDays = new Date(Date.UTC(Number(py), Number(pm), 0)).getUTCDate();
      return { startDay: `${py}-${pm}-01`, endDay: `${py}-${pm}-${pad2(prevDays)}` };
    }
    default:
      throw new QueryPolicyError('unsupported-date-token');
  }
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function findPolicy(
  fieldId: string,
  context: 'filter' | 'sort' | 'group',
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
): QueryFieldPolicy {
  const policy = fields.find((f) => f.fieldId === fieldId);
  if (!policy) throw new QueryPolicyError('unknown-field', fieldId);
  if (!policy.contexts.includes(context)) throw new QueryPolicyError(`context-not-allowed:${context}`, fieldId);
  if (policy.requiredPermission && !actor.permissions.has(policy.requiredPermission)) {
    throw new QueryPolicyError('permission-denied', fieldId);
  }
  return policy;
}

function isRelativeDateToken(value: unknown): value is RelativeDateToken {
  return typeof value === 'string' && (RELATIVE_DATE_TOKENS as readonly string[]).includes(value);
}

function isMissingValue(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

function compileCond(
  cond: Extract<FilterAstNode, { kind: 'cond' }>,
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
  now: Date,
): CompiledFilter {
  const policy = findPolicy(cond.fieldId, 'filter', fields, actor);
  if (!policy.operators.includes(cond.op)) throw new QueryPolicyError('unsupported-operator', cond.fieldId);
  const col = policy.column;

  if (cond.op === 'empty') return { sql: `${col} IS NULL`, params: [] };
  if (cond.op === 'notEmpty') return { sql: `${col} IS NOT NULL`, params: [] };

  if (isMissingValue(cond.value) && cond.op !== 'in' && cond.op !== 'notIn') {
    throw new QueryPolicyError('missing-value', cond.fieldId);
  }

  if (policy.valueType === 'user') {
    if (cond.value === 'currentUser') {
      return compileScalarOp(col, cond.op, actor.actorId, policy.fieldId);
    }
    if (Array.isArray(cond.value) && cond.value.includes('currentUser')) {
      const replaced = cond.value.map((v) => (v === 'currentUser' ? actor.actorId : v));
      return compileScalarOp(col, cond.op, replaced, policy.fieldId);
    }
  }

  if (policy.valueType === 'date' && isRelativeDateToken(cond.value)) {
    const range = resolveDateTokenRange(cond.value, now, actor.timeZone);
    switch (cond.op) {
      case 'eq':
        return { sql: `${col} BETWEEN ? AND ?`, params: [range.startDay, range.endDay] };
      case 'gte':
        return { sql: `${col} >= ?`, params: [range.startDay] };
      case 'gt':
        return { sql: `${col} > ?`, params: [range.endDay] };
      case 'lte':
        return { sql: `${col} <= ?`, params: [range.endDay] };
      case 'lt':
        return { sql: `${col} < ?`, params: [range.startDay] };
      default:
        throw new QueryPolicyError('token-not-supported-for-op', cond.fieldId);
    }
  }

  return compileScalarOp(col, cond.op, cond.value, policy.fieldId);
}

function likeClause(col: string): string {
  return String.raw`${col} LIKE ? ESCAPE '\'`;
}

function assertBindableScalar(v: unknown): void {
  if (v === null || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'bigint') return;
  if (typeof v === 'number' && Number.isFinite(v)) return;
  throw new TypeError('Filter value must be a bindable scalar');
}

function compileScalarOp(
  col: string,
  op: string,
  value: unknown,
  fieldIdForError: string,
): CompiledFilter {
  switch (op) {
    case 'eq':
      assertBindableScalar(value);
      return { sql: `${col} = ?`, params: [value] };
    case 'ne':
      assertBindableScalar(value);
      return { sql: `${col} <> ?`, params: [value] };
    case 'contains':
      assertBindableScalar(value);
      return { sql: likeClause(col), params: [`%${escapeLike(String(value))}%`] };
    case 'startsWith':
      assertBindableScalar(value);
      return { sql: likeClause(col), params: [`${escapeLike(String(value))}%`] };
    case 'gt':
      assertBindableScalar(value);
      return { sql: `${col} > ?`, params: [value] };
    case 'gte':
      assertBindableScalar(value);
      return { sql: `${col} >= ?`, params: [value] };
    case 'lt':
      assertBindableScalar(value);
      return { sql: `${col} < ?`, params: [value] };
    case 'lte':
      assertBindableScalar(value);
      return { sql: `${col} <= ?`, params: [value] };
    case 'between': {
      if (!Array.isArray(value) || value.length !== 2 || isMissingValue(value[0]) || isMissingValue(value[1])) {
        throw new QueryPolicyError('between-requires-two-values', fieldIdForError);
      }
      assertBindableScalar(value[0]);
      assertBindableScalar(value[1]);
      return { sql: `${col} BETWEEN ? AND ?`, params: [value[0], value[1]] };
    }
    case 'in':
    case 'notIn': {
      if (!Array.isArray(value)) throw new QueryPolicyError('in-requires-array', fieldIdForError);
      if (value.length === 0) return { sql: op === 'in' ? '1=0' : '1=1', params: [] };
      for (const item of value) assertBindableScalar(item);
      const placeholders = value.map(() => '?').join(', ');
      return { sql: `${col} ${op === 'in' ? 'IN' : 'NOT IN'} (${placeholders})`, params: value.slice() };
    }
    default:
      throw new QueryPolicyError('unsupported-operator', fieldIdForError);
  }
}

export function compileFilterAst(
  ast: FilterAstNode | undefined,
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
  now: Date = new Date(),
): CompiledFilter {
  if (ast === undefined) return { sql: '1=1', params: [] };
  if (typeof ast !== 'object' || ast === null || Array.isArray(ast)) {
    throw new TypeError('Filter AST node must be an object');
  }
  if (ast.kind === 'cond') return compileCond(ast, fields, actor, now);
  if (ast.kind !== 'group' || (ast.op !== 'and' && ast.op !== 'or') || !Array.isArray(ast.children)) {
    throw new TypeError('Invalid filter group node');
  }
  if (ast.children.length === 0) return { sql: '1=1', params: [] };
  const parts = ast.children.map((c) => compileFilterAst(c, fields, actor, now));
  return {
    sql: `(${parts.map((p) => p.sql).join(ast.op === 'and' ? ' AND ' : ' OR ')})`,
    params: parts.flatMap((p) => p.params),
  };
}

export function compileQuerySpec(
  spec: QuerySpec,
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
  options?: { searchColumns?: string[]; maxLimit?: number; now?: Date },
): CompiledQuery {
  const now = options?.now ?? new Date();
  const maxLimitRaw = options?.maxLimit;
  const maxLimit = maxLimitRaw !== undefined && Number.isFinite(maxLimitRaw) ? Math.max(1, Math.trunc(maxLimitRaw)) : 200;
  const parts: string[] = [];
  const params: unknown[] = [];

  if (spec.filter !== undefined) {
    const compiled = compileFilterAst(spec.filter, fields, actor, now);
    parts.push(compiled.sql);
    params.push(...compiled.params);
  }

  if (spec.search && spec.search.trim()) {
    const searchFields = (options?.searchColumns ?? []).map((fid) => findPolicy(fid, 'filter', fields, actor));
    if (searchFields.length === 0) throw new QueryPolicyError('search-not-configured');
    const like = `%${escapeLike(spec.search.trim())}%`;
    parts.push(`(${searchFields.map((p) => likeClause(p.column)).join(' OR ')})`);
    params.push(...searchFields.map(() => like));
  }

  const sortClauses: string[] = [];
  for (const s of spec.sort ?? []) {
    const policy = findPolicy(s.fieldId, 'sort', fields, actor);
    if (s.direction !== 'asc' && s.direction !== 'desc') throw new QueryPolicyError('invalid-sort-direction', s.fieldId);
    sortClauses.push(`${policy.column} ${s.direction === 'desc' ? 'DESC' : 'ASC'}`);
  }

  const groupByColumns = (spec.groupBy ?? []).map((fid) => findPolicy(fid, 'group', fields, actor).column);

  const limitRaw = Number.isFinite(spec.limit) ? Math.trunc(spec.limit!) : 50;
  const limit = Math.max(1, Math.min(maxLimit, limitRaw));
  const offsetRaw = Number.isFinite(spec.offset) ? Math.trunc(spec.offset!) : 0;
  const offset = Math.max(0, offsetRaw);

  return {
    whereSql: parts.length === 0 ? '1=1' : parts.join(' AND '),
    params,
    orderBySql: sortClauses.join(', '),
    groupByColumns,
    limit,
    offset,
  };
}
