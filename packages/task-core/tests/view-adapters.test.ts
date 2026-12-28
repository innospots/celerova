import { describe, expect, it, vi } from 'vitest';
import type { SwimlaneItemChange } from '@pactor-pro/components';

import {
  KANBAN_TO_TASK_PRIORITY,
  TASK_TO_KANBAN_PRIORITY,
  createKanbanOnItemChange,
  ganttChangeToCommand,
  kanbanChangeToCommand,
  milestoneToMarker,
  rowToTaskViewModel,
  taskToGanttTask,
  taskToKanbanCard,
  type TaskPriority,
  type TaskViewModel,
} from '../src/index.js';

const TASK: TaskViewModel = {
  id: 'task-42',
  title: 'Design review',
  statusId: 'st-review',
  statusCategory: 'review',
  priority: 'normal',
  version: 5,
  assigneeId: 'u-2',
  startDate: '2026-11-10',
  endDate: '2026-11-15',
  dueDate: '2026-11-15',
  group: 'grp-a',
  progress: 0.4,
  custom: { riskLevel: 'medium', id: 'evil-override-attempt' },
};

describe('Kanban / Gantt 视图适配器', () => {
  it('优先级 normal ↔ medium 双向映射（含 none 回 normal）', () => {
    for (const p of ['urgent', 'high', 'normal', 'low'] as TaskPriority[]) {
      expect(KANBAN_TO_TASK_PRIORITY[TASK_TO_KANBAN_PRIORITY[p]]).toBe(p);
    }
    expect(TASK_TO_KANBAN_PRIORITY.normal).toBe('medium');
    expect(KANBAN_TO_TASK_PRIORITY.none).toBe('normal');
  });

  it('taskToKanbanCard 按 statusCategory 或 statusId 分列，custom 不能覆盖 id/columnId', () => {
    const byCat = taskToKanbanCard(TASK);
    expect(byCat).toEqual(expect.objectContaining({
      id: 'task-42', columnId: 'review', priority: 'medium', dueDate: '2026-11-15', riskLevel: 'medium',
    }));
    expect(taskToKanbanCard(TASK, { columnBy: 'statusId' }).columnId).toBe('st-review');
  });

  it('rowToTaskViewModel 从服务端行还原含 version 的视图模型，round-trip 后关键字段一致', () => {
    const row = {
      id: 'task-42', title: 'Design review', statusId: 'st-review', statusCategory: 'review',
      priority: 'medium', version: 5, assigneeId: 'u-2', startDate: '2026-11-10', endDate: '2026-11-15',
      dueDate: '2026-11-15', group: 'grp-a', progress: 0.4,
    };
    const model = rowToTaskViewModel(row);
    expect(model.priority).toBe('normal');
    expect(model.version).toBe(5);
    expect(taskToKanbanCard(model).id).toBe('task-42');
    expect(taskToKanbanCard(model).priority).toBe('medium');
  });

  it('kanbanChangeToCommand 只生成单卡命令；createKanbanOnItemChange 遇 409 reject 触发 Pro 回滚', async () => {
    const evt: SwimlaneItemChange = {
      itemId: 'task-42', columnKey: 'done', previousColumnKey: 'review', nextIndex: 0, kind: 'move',
    };
    expect(kanbanChangeToCommand(evt, 5)).toEqual({
      type: 'task.move', itemId: 'task-42', targetColumnKey: 'done', expectedVersion: 5, additive: false,
    });

    const conflictFetch = vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ error: 'version_conflict' }) })) as unknown as typeof fetch;
    const handler409 = createKanbanOnItemChange({ fetchImpl: conflictFetch, getExpectedVersion: () => 5 });
    await expect(handler409(evt)).rejects.toThrow('409');

    const okFetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, version: 6 }) })) as unknown as typeof fetch;
    const handlerOk = createKanbanOnItemChange({ fetchImpl: okFetch, getExpectedVersion: () => 5 });
    await handlerOk(evt);
    const body = JSON.parse(String(((okFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit).body));
    expect(body.expectedVersion).toBe(5);
    expect(body.itemId).toBe('task-42');
  });

  it('Gantt 任务映射与独立里程碑 marker 映射不混淆命名空间', () => {
    const g = taskToGanttTask(TASK);
    expect(g).toEqual(expect.objectContaining({ id: 'task-42', start: '2026-11-10', end: '2026-11-15', group: 'grp-a', progress: 0.4 }));
    expect(ganttChangeToCommand({ id: 'task-42', start: '2026-11-11', end: '2026-11-16' }, 5)).toEqual({
      type: 'task.reschedule', itemId: 'task-42', start: '2026-11-11', end: '2026-11-16', expectedVersion: 5,
    });
    expect(milestoneToMarker({ id: 'ms-1', name: 'GA', targetDate: '2026-11-20' }, 'grp-a')).toEqual({
      id: 'ms-1', name: 'GA', targetDate: '2026-11-20', group: 'grp-a',
    });
  });

  it('非 move 事件（add/edit）未提供 onNonMoveChange 时不发送 task.move 请求', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    const handler = createKanbanOnItemChange({ fetchImpl: fetchSpy, getExpectedVersion: () => 5 });
    const editEvt: SwimlaneItemChange = {
      itemId: 'task-42', columnKey: 'review', nextIndex: 0, kind: 'edit',
    };
    const addEvt: SwimlaneItemChange = {
      itemId: 'task-43', columnKey: 'todo', nextIndex: 0, kind: 'add',
    };
    await handler(editEvt);
    await handler(addEvt);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('非 move 事件（add/edit）提供 onNonMoveChange 时仅回调该函数且不发送 task.move 请求', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, status: 200 })) as unknown as typeof fetch;
    const onNonMoveChange = vi.fn(async () => {});
    const handler = createKanbanOnItemChange({
      fetchImpl: fetchSpy,
      getExpectedVersion: () => 5,
      onNonMoveChange,
    });
    const editEvt: SwimlaneItemChange = {
      itemId: 'task-42', columnKey: 'review', nextIndex: 0, kind: 'edit',
    };
    const addEvt: SwimlaneItemChange = {
      itemId: 'task-43', columnKey: 'todo', nextIndex: 0, kind: 'add',
    };
    await handler(editEvt);
    await handler(addEvt);
    expect(onNonMoveChange).toHaveBeenNthCalledWith(1, editEvt);
    expect(onNonMoveChange).toHaveBeenNthCalledWith(2, addEvt);
    expect(onNonMoveChange).toHaveBeenCalledTimes(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
