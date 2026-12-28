import type { KanbanCard, KanbanPriority, SwimlaneItemChange } from '@pactor-pro/components';

import type { TaskPriority, TaskViewModel } from './task-types.js';

export const TASK_TO_KANBAN_PRIORITY: Record<TaskPriority, KanbanPriority> = {
  urgent: 'urgent',
  high: 'high',
  normal: 'medium',
  low: 'low',
};

export const KANBAN_TO_TASK_PRIORITY: Record<string, TaskPriority> = {
  urgent: 'urgent',
  high: 'high',
  medium: 'normal',
  low: 'low',
  none: 'normal',
};

export function taskToKanbanCard(
  task: TaskViewModel,
  options?: { columnBy?: 'statusCategory' | 'statusId' },
): KanbanCard {
  const columnBy = options?.columnBy ?? 'statusCategory';
  return {
    ...(task.custom ?? {}),
    id: task.id,
    title: task.title,
    columnId: columnBy === 'statusCategory' ? task.statusCategory : task.statusId,
    priority: TASK_TO_KANBAN_PRIORITY[task.priority],
    ...(task.assigneeId !== undefined ? { assignee: task.assigneeId } : {}),
    ...(task.labelIds !== undefined ? { labels: task.labelIds.slice() } : {}),
    ...(task.dueDate !== undefined ? { dueDate: task.dueDate } : {}),
  } as KanbanCard;
}

export interface TaskMoveCommand {
  type: 'task.move';
  itemId: string;
  targetColumnKey: string;
  targetRowGroupKey?: string;
  expectedVersion: number;
  additive: boolean;
}

export function kanbanChangeToCommand(event: SwimlaneItemChange, expectedVersion: number): TaskMoveCommand {
  return {
    type: 'task.move',
    itemId: event.itemId,
    targetColumnKey: event.columnKey,
    ...(event.rowGroupKey !== undefined ? { targetRowGroupKey: event.rowGroupKey } : {}),
    expectedVersion,
    additive: Boolean(event.additive),
  };
}

/**
 * 创建 Kanban `onItemChange` 处理器：
 * - `kind === 'move'` 时发送单卡 `task.move` 命令（携带 `expectedVersion`）；任何非 2xx 响应都会 throw，
 *   交由 Pro Kanban 的 catch 回滚卡片（409 版本冲突消息含 `409`）。
 * - `kind === 'add' | 'edit'` 时不发送 `task.move`；若提供 `onNonMoveChange` 则 `await` 该回调
 *   （回调抛错会向上传播），未提供时为 no-op。
 */
export function createKanbanOnItemChange(options: {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  getExpectedVersion: (itemId: string) => number;
  onNonMoveChange?: (event: SwimlaneItemChange) => void | Promise<void>;
}): (event: SwimlaneItemChange) => Promise<void> {
  const endpoint = options.endpoint ?? '/api/tasks/commands';
  return async (event: SwimlaneItemChange) => {
    if (event.kind !== 'move') {
      if (options.onNonMoveChange) {
        await options.onNonMoveChange(event);
      }
      return;
    }
    const fetchImpl = options.fetchImpl ?? fetch;
    const command = kanbanChangeToCommand(event, options.getExpectedVersion(event.itemId));
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    if (!response.ok) {
      throw new Error(`task.move failed with status ${response.status}`);
    }
  };
}
