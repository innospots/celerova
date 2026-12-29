import type { QueryFieldPolicy } from '@celerova/task-core';

export const POC_QUERY_FIELDS: QueryFieldPolicy[] = [
  { fieldId: 'title', column: 'title', valueType: 'text', operators: ['eq', 'ne', 'contains', 'startsWith', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'description', column: 'description', valueType: 'text', operators: ['eq', 'ne', 'contains', 'startsWith', 'empty', 'notEmpty'], contexts: ['filter'] },
  { fieldId: 'priority', column: 'priority', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'statusCategory', column: 'status_category', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'statusId', column: 'status_id', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'typeId', column: 'type_id', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'projectId', column: 'project_id', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'assignee', column: 'assignee_id', valueType: 'user', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'ownerId', column: 'owner_id', valueType: 'user', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'dueDate', column: 'due_day', valueType: 'date', operators: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'], contexts: ['filter', 'sort'] },
  { fieldId: 'startDate', column: 'start_day', valueType: 'date', operators: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'], contexts: ['filter', 'sort'] },
  { fieldId: 'estimate', column: 'estimate', valueType: 'number', operators: ['eq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'], contexts: ['filter', 'sort'] },
  { fieldId: 'createdAt', column: 'created_at', valueType: 'date', operators: ['eq', 'gt', 'gte', 'lt', 'lte'], contexts: ['filter', 'sort'] },
  { fieldId: 'updatedAt', column: 'updated_at', valueType: 'date', operators: ['eq', 'gt', 'gte', 'lt', 'lte'], contexts: ['filter', 'sort'] },
];

export const POC_SEARCH_COLUMNS = ['title', 'description'];
