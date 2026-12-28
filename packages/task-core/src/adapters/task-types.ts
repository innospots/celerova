export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';

export interface TaskViewModel {
  id: string;
  title: string;
  statusId: string;
  statusCategory: string;
  priority: TaskPriority;
  version: number;
  assigneeId?: string;
  labelIds?: string[];
  startDate: string;
  endDate: string;
  dueDate?: string;
  group?: string;
  teamId?: string;
  progress?: number;
  custom?: Record<string, unknown>;
}

export function normalizeTaskPriority(v: unknown): TaskPriority {
  if (v === 'urgent' || v === 'high' || v === 'normal' || v === 'low') return v;
  if (v === 'medium') return 'normal';
  return 'normal';
}

export function rowToTaskViewModel(row: Record<string, unknown>): TaskViewModel {
  const custom = (row.custom && typeof row.custom === 'object' ? row.custom : {}) as Record<string, unknown>;
  return {
    ...custom,
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    statusId: String(row.statusId ?? row.status_id ?? ''),
    statusCategory: String(row.statusCategory ?? row.status_category ?? ''),
    priority: normalizeTaskPriority(row.priority),
    version: Number.isFinite(Number(row.version)) ? Number(row.version) : 1,
    ...(row.assigneeId !== undefined && row.assigneeId !== null ? { assigneeId: String(row.assigneeId) } : {}),
    ...(Array.isArray(row.labelIds) ? { labelIds: row.labelIds.map(String) } : {}),
    startDate: String(row.startDate ?? ''),
    endDate: String(row.endDate ?? row.startDate ?? ''),
    ...(row.dueDate ? { dueDate: String(row.dueDate) } : {}),
    ...(row.group ? { group: String(row.group) } : {}),
    ...(row.teamId ? { teamId: String(row.teamId) } : {}),
    ...(typeof row.progress === 'number' ? { progress: row.progress } : {}),
    custom: { ...custom },
  };
}
