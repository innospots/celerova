import { describe, expect, it } from 'vitest';
import { combineFilters, dimensionGroupToFilter } from '../src/frontend/saved-query-utils';

describe('saved-query-utils 纯映射工具', () => {
  it('维度分组值映射为等价筛选条件（普通值 eq、空值 empty）', () => {
    expect(dimensionGroupToFilter('priority', { key: 'high', value: 'high' })).toEqual({ kind: 'cond', fieldId: 'priority', op: 'eq', value: 'high' });
    expect(dimensionGroupToFilter('priority', { key: '__empty__', value: null })).toEqual({ kind: 'cond', fieldId: 'priority', op: 'empty' });
    expect(dimensionGroupToFilter('labelIds', { key: '__empty__', value: null })).toEqual({ kind: 'cond', fieldId: 'labelIds', op: 'empty' });
  });

  it('多个筛选条件 AND 合并并忽略空项', () => {
    const a = { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'high' } as const;
    const b = { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'todo' } as const;
    expect(combineFilters(undefined, a, undefined)).toEqual(a);
    expect(combineFilters(a, undefined, b)).toEqual({ kind: 'group', op: 'and', children: [a, b] });
    expect(combineFilters(undefined, undefined)).toBeUndefined();
  });
});
