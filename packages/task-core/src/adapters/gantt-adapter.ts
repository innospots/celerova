import type { GanttMilestoneMarker, GanttTask } from '@pactor-pro/components';

import type { TaskViewModel } from './task-types.js';

export function taskToGanttTask(task: TaskViewModel): GanttTask {
  return {
    ...(task.custom ?? {}),
    id: task.id,
    name: task.title,
    group: task.group ?? '',
    ...(task.teamId !== undefined ? { team: task.teamId } : {}),
    ...(task.assigneeId !== undefined ? { assignee: task.assigneeId } : {}),
    start: task.startDate,
    end: task.endDate,
    ...(task.progress !== undefined ? { progress: task.progress } : {}),
  } as GanttTask;
}

export function ganttChangeToCommand(
  change: { id: string; start: string; end: string },
  expectedVersion: number,
) {
  return {
    type: 'task.reschedule' as const,
    itemId: change.id,
    start: change.start,
    end: change.end,
    expectedVersion,
  };
}

export function milestoneToMarker(
  m: { id: string; name: string; targetDate: string },
  laneGroup?: string,
): GanttMilestoneMarker {
  return {
    id: m.id,
    name: m.name,
    targetDate: m.targetDate,
    ...(laneGroup !== undefined ? { group: laneGroup } : {}),
  };
}
