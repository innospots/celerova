import type { KanbanCard, KanbanPriority } from '@pactor-pro/components'
import type { TaskPriority, TaskViewModel } from './task-view-types'

const TASK_TO_KANBAN_PRIORITY: Record<TaskPriority, KanbanPriority> = {
  urgent: 'urgent',
  high: 'high',
  normal: 'medium',
  low: 'low',
}

export function taskToKanbanCard(
  task: TaskViewModel,
  options?: { columnBy?: 'statusCategory' | 'statusId' },
): KanbanCard {
  const columnBy = options?.columnBy ?? 'statusCategory'
  return {
    ...(task.custom ?? {}),
    id: task.id,
    title: task.title,
    columnId: columnBy === 'statusCategory' ? task.statusCategory : task.statusId,
    priority: TASK_TO_KANBAN_PRIORITY[task.priority],
    ...(task.assigneeId !== undefined ? { assignee: task.assigneeId } : {}),
    ...(task.labelIds !== undefined ? { labels: task.labelIds.slice() } : {}),
    ...(task.dueDate !== undefined ? { dueDate: task.dueDate } : {}),
  } as KanbanCard
}

export interface TaskMoveCommand {
  type: 'task.move'
  itemId: string
  targetColumnKey: string
  targetRowGroupKey?: string
  expectedVersion: number
  additive: boolean
}
