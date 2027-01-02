import { QueryPolicyError, type FilterAstNode } from '@celerova/task-core';
import type { JsonDatabase } from '../store/json-database';

const LABEL_FIELD = 'labelIds';
const EMPTY_GROUP_KEY = '__empty__';
const GROUP_PATH_SEP = '\u0001';

function hasLabelCond(node: FilterAstNode | undefined): boolean {
  if (!node || typeof node !== 'object') return false;
  if (node.kind === 'cond') return node.fieldId === LABEL_FIELD;
  if (node.kind !== 'group' || !Array.isArray(node.children)) return false;
  return node.children.some(hasLabelCond);
}

function condSql(cond: Extract<FilterAstNode, { kind: 'cond' }>): { sql: string; params: unknown[] } {
  const { op, value } = cond;
  if (op === 'eq' || op === 'contains') {
    if (typeof value !== 'string' || !value) throw new QueryPolicyError('missing-value', LABEL_FIELD);
    return { sql: 'EXISTS (SELECT 1 FROM task_label tl WHERE tl.task_id = task.id AND tl.label_id = ?)', params: [value] };
  }
  if (op === 'ne') {
    if (typeof value !== 'string' || !value) throw new QueryPolicyError('missing-value', LABEL_FIELD);
    return { sql: 'NOT EXISTS (SELECT 1 FROM task_label tl WHERE tl.task_id = task.id AND tl.label_id = ?)', params: [value] };
  }
  if (op === 'in' || op === 'notIn') {
    if (!Array.isArray(value)) throw new QueryPolicyError('in-requires-array', LABEL_FIELD);
    if (value.length === 0) return { sql: op === 'in' ? '1=0' : '1=1', params: [] };
    const placeholders = value.map(() => '?').join(', ');
    return {
      sql: op === 'in'
        ? `EXISTS (SELECT 1 FROM task_label tl WHERE tl.task_id = task.id AND tl.label_id IN (${placeholders}))`
        : `NOT EXISTS (SELECT 1 FROM task_label tl WHERE tl.task_id = task.id AND tl.label_id IN (${placeholders}))`,
      params: value.slice(),
    };
  }
  if (op === 'empty') {
    return { sql: 'NOT EXISTS (SELECT 1 FROM task_label tl WHERE tl.task_id = task.id)', params: [] };
  }
  if (op === 'notEmpty') {
    return { sql: 'EXISTS (SELECT 1 FROM task_label tl WHERE tl.task_id = task.id)', params: [] };
  }
  throw new QueryPolicyError('unsupported-operator', LABEL_FIELD);
}

export function extractLabelFilter(
  node: FilterAstNode | undefined,
  out: { sqlParts: string[]; params: unknown[] },
): FilterAstNode | undefined {
  if (node === undefined || node === null || typeof node !== 'object') {
    return node;
  }
  if (node.kind === 'cond') {
    if (node.fieldId !== LABEL_FIELD) return node;
    const { sql, params } = condSql(node);
    out.sqlParts.push(sql);
    out.params.push(...params);
    return { kind: 'group', op: 'and', children: [] };
  }
  if (node.kind !== 'group' || !Array.isArray(node.children)) {
    return node; // 原样交编译器抛出校验错误
  }
  if (node.op === 'or' && hasLabelCond(node)) {
    throw new QueryPolicyError('label-filter-or-not-supported', LABEL_FIELD);
  }
  return {
    ...node,
    children: node.children.map((c) =>
      c !== null && typeof c === 'object' ? extractLabelFilter(c, out)! : (c as FilterAstNode),
    ),
  };
}

export function queryLabelGroups(
  db: JsonDatabase,
  input: { workspaceId: string; whereSql: string; params: unknown[] },
): Array<{ key: string; value: string | null; label: string; count: number; totals: { estimate: number | null } }> {
  const sub = `t.id IN (SELECT id FROM task WHERE ${input.whereSql})`;
  const rows = db.prepare(
    `SELECT l.id AS lid, l.name AS lname, COUNT(DISTINCT t.id) AS cnt, SUM(t.estimate) AS est
     FROM label l JOIN task_label tl ON tl.label_id = l.id JOIN task t ON t.id = tl.task_id
     WHERE l.workspace_id = ? AND l.lifecycle = 'active' AND ${sub}
     GROUP BY l.id, l.name
     ORDER BY l.created_at ASC, l.id ASC`,
  ).all(input.workspaceId, ...input.params) as Array<{ lid: string; lname: string; cnt: number; est: number | null }>;

  const groups = rows.map((r) => ({
    key: r.lid,
    value: r.lid as string | null,
    label: r.lname,
    count: Number(r.cnt),
    totals: { estimate: r.est ?? null },
  }));

  const emptyRow = db.prepare(
    `SELECT COUNT(*) AS cnt, SUM(t.estimate) AS est FROM task t WHERE ${sub} AND t.id NOT IN (SELECT task_id FROM task_label)`,
  ).get(...input.params) as { cnt: number; est: number | null };
  if (Number(emptyRow.cnt) > 0) {
    groups.push({
      key: EMPTY_GROUP_KEY,
      value: null,
      label: '未设置',
      count: Number(emptyRow.cnt),
      totals: { estimate: emptyRow.est ?? null },
    });
  }
  return groups;
}

export function labelGroupSegmentSql(groupKey: string): { sql: string; params: unknown[]; isEmpty: boolean } {
  const seg = groupKey.split(GROUP_PATH_SEP)[0]!;
  if (seg === EMPTY_GROUP_KEY) {
    return { sql: 'task.id NOT IN (SELECT task_id FROM task_label)', params: [], isEmpty: true };
  }
  return { sql: 'task.id IN (SELECT task_id FROM task_label WHERE label_id = ?)', params: [seg], isEmpty: false };
}
