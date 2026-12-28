export const CANCELED_STATUS_CATEGORY = 'canceled';
export const DONE_STATUS_CATEGORY = 'done';

export class UnitMismatchError extends Error {
  constructor(message = 'Work unit mismatch in aggregation input') {
    super(message);
    this.name = 'UnitMismatchError';
  }
}

export interface ProgressInputItem {
  id: string;
  statusCategory: string;
  unit?: string;
}

export interface ProgressSummary {
  total: number;
  completed: number;
  completionRate: number | null;
  segments: Record<string, number>;
}

export function computeProgressSummary(
  items: readonly ProgressInputItem[],
  expectedUnit?: string,
): ProgressSummary {
  const byId = new Map<string, ProgressInputItem>();
  for (const item of items) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  const deduped = Array.from(byId.values());

  const definedUnits = new Set<string>();
  for (const item of deduped) {
    if (item.unit !== undefined && item.unit !== '') definedUnits.add(item.unit);
  }
  if (expectedUnit !== undefined) {
    if (definedUnits.size > 0 && (definedUnits.size !== 1 || !definedUnits.has(expectedUnit))) {
      throw new UnitMismatchError();
    }
  } else if (definedUnits.size > 1) {
    throw new UnitMismatchError();
  }

  const effective = deduped.filter((it) => it.statusCategory !== CANCELED_STATUS_CATEGORY);
  const segments: Record<string, number> = {};
  for (const it of effective) {
    segments[it.statusCategory] = (segments[it.statusCategory] ?? 0) + 1;
  }
  const completed = effective.filter((it) => it.statusCategory === DONE_STATUS_CATEGORY).length;
  return {
    total: effective.length,
    completed,
    completionRate: effective.length === 0 ? null : completed / effective.length,
    segments,
  };
}
