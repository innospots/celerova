import { describe, expect, it } from 'vitest';

import {
  UnitMismatchError,
  canTransition,
  computeProgressSummary,
  evaluateConditionAst,
  type StatusSchemeDefinition,
} from '@celerova/task-core';

describe('进度聚合口径', () => {
  it('taskId 去重、取消豁免分母、无有效任务返回 null、工作量单位不一致抛错', () => {
    const s = computeProgressSummary([
      { id: 't1', statusCategory: 'done' },
      { id: 't1', statusCategory: 'todo' }, // 重复 id 只计一次
      { id: 't2', statusCategory: 'todo' },
      { id: 't3', statusCategory: 'canceled' },
    ]);
    expect(s.total).toBe(2);
    expect(s.completed).toBe(1);
    expect(s.completionRate).toBe(0.5);
    expect(s.segments).toEqual({ done: 1, todo: 1 });

    expect(computeProgressSummary([]).completionRate).toBeNull();
    expect(computeProgressSummary([{ id: 'c1', statusCategory: 'canceled' }]).total).toBe(0);
    expect(computeProgressSummary([{ id: 'c1', statusCategory: 'canceled' }]).completionRate).toBeNull();

    expect(() => computeProgressSummary([
      { id: 'a', statusCategory: 'todo', unit: 'day' },
      { id: 'b', statusCategory: 'todo', unit: 'hour' },
    ])).toThrow(UnitMismatchError);
    expect(() => computeProgressSummary([
      { id: 'a', statusCategory: 'todo', unit: 'point' },
    ], 'day')).toThrow(UnitMismatchError);
  });
});

describe('状态迁移守卫', () => {
  const scheme: StatusSchemeDefinition = {
    defaultStatus: 'open',
    statuses: [
      { id: 'open', category: 'todo', enabled: true },
      { id: 'doing', category: 'active', enabled: true },
      { id: 'closed', category: 'done', enabled: true, terminal: true },
      { id: 'archivedOld', category: 'done', enabled: false },
    ],
    transitions: [
      { from: 'open', to: 'doing', enabled: true, requiredFields: ['ownerId'], requiredCondition: { kind: 'cond', fieldId: 'budgetOk', op: 'eq', value: true } },
      { from: 'doing', to: 'closed', enabled: true },
    ],
  };

  it('evaluateConditionAst 支持 currentUser 与嵌套条件', () => {
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' }, { currentUser: 'u9', values: { assignee: 'u9' } })).toBe(true);
    expect(evaluateConditionAst(undefined, { currentUser: 'u9', values: {} })).toBe(true);
  });

  it('evaluateConditionAst contains 在期望值为 undefined/null/空串时返回 false，非空期望值正常匹配', () => {
    const ctx = { currentUser: 'u1', values: { title: 'abc', emptyText: '' } };
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'title', op: 'contains' }, ctx)).toBe(false);
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'title', op: 'contains', value: undefined }, ctx)).toBe(false);
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'title', op: 'contains', value: null }, ctx)).toBe(false);
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'title', op: 'contains', value: '' }, ctx)).toBe(false);
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'emptyText', op: 'contains', value: '' }, ctx)).toBe(false);
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'title', op: 'contains', value: 'ab' }, ctx)).toBe(true);
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'title', op: 'contains', value: 'z' }, ctx)).toBe(false);
  });

  it('按迁移矩阵、目标启用、必填字段与 AST 条件依次判定', () => {
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'doing', context: { currentUser: 'u1', values: { ownerId: 'u1', budgetOk: true } } }).allowed).toBe(true);
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'closed', context: { currentUser: 'u1', values: {} } }).reason).toBe('transition-not-allowed');
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'archivedOld', context: { currentUser: 'u1', values: {} } }).allowed).toBe(false);
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'doing', context: { currentUser: 'u1', values: { budgetOk: true } } }).reason).toBe('required-fields-missing');
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'doing', context: { currentUser: 'u1', values: { ownerId: 'u1', budgetOk: false } } }).reason).toBe('guard-condition-failed');
  });
});
