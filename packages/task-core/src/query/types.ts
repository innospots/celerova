export type FilterAstNode =
  | { kind: 'group'; op: 'and' | 'or'; children: FilterAstNode[] }
  | { kind: 'cond'; fieldId: string; op: string; value?: unknown };

export interface QuerySortItem {
  fieldId: string;
  direction: 'asc' | 'desc';
}

export interface QuerySpec {
  filter?: FilterAstNode;
  sort?: QuerySortItem[];
  limit?: number;
  offset?: number;
  search?: string;
  groupBy?: string[];
  groupKey?: string;
  expandedGroups?: string[];
}

export type FieldValueType = 'text' | 'number' | 'enum' | 'boolean' | 'date' | 'user' | 'url';

export interface QueryFieldPolicy {
  fieldId: string;
  column: string;
  valueType: FieldValueType;
  operators: readonly string[];
  contexts: readonly ('filter' | 'sort' | 'group')[];
  requiredPermission?: string;
}

export interface QueryActorContext {
  actorId: string;
  permissions: ReadonlySet<string>;
  timeZone: string;
}

export interface CompiledFilter {
  sql: string;
  params: unknown[];
}

export interface CompiledQuery {
  whereSql: string;
  params: unknown[];
  orderBySql: string;
  groupByColumns: string[];
  limit: number;
  offset: number;
}

export class QueryPolicyError extends Error {
  readonly reason: string;
  readonly fieldId?: string;

  constructor(reason: string, fieldId?: string) {
    super(fieldId ? `Query policy violation (${fieldId}): ${reason}` : `Query policy violation: ${reason}`);
    this.name = 'QueryPolicyError';
    this.reason = reason;
    if (fieldId !== undefined) this.fieldId = fieldId;
  }
}
