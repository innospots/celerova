import type { FilterAstNode } from '../../shared/models/task-view-types'

export function dimensionGroupToFilter(fieldId: string, group: { key: string; value: unknown }): FilterAstNode {
  if (group.key === '__empty__' || group.value === null || group.value === undefined) {
    return { kind: 'cond', fieldId, op: 'empty' };
  }
  return { kind: 'cond', fieldId, op: 'eq', value: group.value };
}

export function combineFilters(...filters: Array<FilterAstNode | undefined>): FilterAstNode | undefined {
  const defined = filters.filter((f): f is FilterAstNode => Boolean(f));
  if (defined.length === 0) return undefined;
  if (defined.length === 1) return defined[0];
  return { kind: 'group', op: 'and', children: defined };
}
