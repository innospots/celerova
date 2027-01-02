import { describe, expect, it, vi } from 'vitest'
import { normalizeAppearance } from '../../packages/console/src/clients/shared/hooks/use-console-appearance'
import {
  buildCreateCustomData,
  draftToFieldPayload,
  fieldApiToDraft,
  fieldsForTaskType,
} from '../../packages/console/src/clients/shared/models/field-dictionary-utils'
import { labelColorTokenToKanbanTone } from '../../packages/console/src/clients/shared/models/label-colors'
import {
  createKanbanOnItemChange,
  dataGridRequestToQuerySpec,
} from '../../packages/console/src/clients/shared/models/task-data-source'
import {
  normalizeTaskPriority,
  rowToTaskViewModel,
} from '../../packages/console/src/clients/shared/models/task-view-model'
import {
  combineFilters,
  dimensionGroupToFilter,
} from '../../packages/console/src/clients/task/models/saved-query-utils'

describe('page state adapters', () => {
  it('maps DataGrid requests to the task query contract', () => {
    const spec = dataGridRequestToQuerySpec(
      {
        start: 20,
        end: 40,
        filters: { statusCategory: 'active', labelIds: ['lbl-1', 'lbl-2'] },
        sort: [{ key: 'dueDate', dir: 'asc' }],
        search: '发布',
        groupBy: ['assigneeId'],
      },
      { kind: 'cond', fieldId: 'projectId', op: 'eq', value: 'proj-default' },
    )
    expect(spec).toEqual({
      filter: {
        kind: 'group',
        op: 'and',
        children: [
          { kind: 'cond', fieldId: 'projectId', op: 'eq', value: 'proj-default' },
          {
            kind: 'group',
            op: 'and',
            children: [
              { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'active' },
              { kind: 'cond', fieldId: 'labelIds', op: 'in', value: ['lbl-1', 'lbl-2'] },
            ],
          },
        ],
      },
      sort: [{ fieldId: 'dueDate', direction: 'asc' }],
      offset: 20,
      limit: 20,
      search: '发布',
      groupBy: ['assigneeId'],
    })
  })

  it('translates kanban moves into task commands with optimistic version', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true })))
    const onNonMoveChange = vi.fn()
    const handler = createKanbanOnItemChange({
      fetchImpl,
      getExpectedVersion: () => 4,
      onNonMoveChange,
    })
    await handler({
      kind: 'move',
      itemId: 'task-1',
      columnKey: 'review',
      rowGroupKey: 'proj-default',
      additive: false,
    })
    expect(fetchImpl).toHaveBeenCalledWith(
      '/api/v1/tasks/commands',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          type: 'task.move',
          itemId: 'task-1',
          targetColumnKey: 'review',
          targetRowGroupKey: 'proj-default',
          expectedVersion: 4,
          additive: false,
        }),
      }),
    )

    await handler({ kind: 'edit', itemId: 'task-1' } as never)
    expect(onNonMoveChange).toHaveBeenCalledOnce()
  })

  it('normalizes task rows, priorities, labels and field draft round trips', () => {
    expect(normalizeTaskPriority('medium')).toBe('normal')
    expect(normalizeTaskPriority('unexpected')).toBe('normal')
    const task = rowToTaskViewModel({
      id: 'task-1',
      title: '发布准备',
      status_id: 'active',
      status_category: 'active',
      priority: 'medium',
      version: '7',
      labelIds: ['lbl-1'],
      dueDate: '2027-01-08',
      custom: { sprint: 'S1' },
    })
    expect(task).toMatchObject({
      id: 'task-1',
      title: '发布准备',
      statusId: 'active',
      statusCategory: 'active',
      priority: 'normal',
      version: 7,
      labelIds: ['lbl-1'],
      dueDate: '2027-01-08',
      sprint: 'S1',
    })
    expect(labelColorTokenToKanbanTone('sky')).toBe('sky')
    expect(labelColorTokenToKanbanTone('unknown')).toBe('teal')

    const draft = fieldApiToDraft({
      fieldId: 'customerTier',
      key: 'customerTier',
      label: '客户分层',
      valueType: 'enum',
      cardinality: 'single',
      capabilities: { filter: true, sort: true, group: true },
      options: [{ value: 'a', label: 'A', active: true }],
    })
    expect(draftToFieldPayload(draft)).toMatchObject({
      name: '客户分层',
      valueType: 'enum',
      options: [{ value: 'a', label: 'A', order: 10 }],
    })
    const bound = fieldsForTaskType(
      [
        {
          fieldId: 'customerTier',
          key: 'customerTier',
          label: '客户分层',
          valueType: 'enum',
          lifecycle: 'active',
        },
        {
          fieldId: 'archived',
          key: 'archived',
          label: '归档字段',
          valueType: 'text',
          lifecycle: 'archived',
        },
      ],
      [{ fieldId: 'customerTier', required: true }],
    )
    expect(bound).toHaveLength(1)
    expect(bound[0]).toMatchObject({ required: true })
    expect(buildCreateCustomData({ a: '', b: 0, c: null, d: [] })).toEqual({
      b: 0,
    })
  })

  it('builds saved query filters and defaults appearance safely', () => {
    expect(dimensionGroupToFilter('sprint', { key: '__empty__', value: null })).toEqual({
      kind: 'cond',
      fieldId: 'sprint',
      op: 'empty',
    })
    expect(
      combineFilters(
        { kind: 'cond', fieldId: 'projectId', op: 'eq', value: 'p1' },
        { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'active' },
      ),
    ).toEqual({
      kind: 'group',
      op: 'and',
      children: [
        { kind: 'cond', fieldId: 'projectId', op: 'eq', value: 'p1' },
        { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'active' },
      ],
    })
    expect(normalizeAppearance({ theme: 'qing-hui', mode: 'dark', density: 'compact' })).toMatchObject({
      theme: 'qing-hui',
      colorMode: 'dark',
      density: 'compact',
    })
    expect(normalizeAppearance({ mode: 'invalid' })).toMatchObject({
      theme: 'qing-hui',
      colorMode: 'light',
      density: 'comfortable',
    })
  })
})
