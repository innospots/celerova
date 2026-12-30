export const TASK_DETAIL_SLOTS = [
  'detail.main.afterDescription',
  'detail.main.beforeArtifacts',
  'detail.sidebar.afterProperties',
  'detail.tabs',
  'detail.actions',
  'detail.right',
  'dialog.registry',
] as const;

export type TaskDetailSlot = (typeof TASK_DETAIL_SLOTS)[number];

export interface SlotContributionInput {
  componentId: string;
  when?: string;
  order?: number;
  binding?: Record<string, unknown>;
  readOnly?: boolean;
}

export function contributionsForSlot(
  slot: string,
  list: readonly SlotContributionInput[],
): SlotContributionInput[] | null {
  if (!(TASK_DETAIL_SLOTS as readonly string[]).includes(slot)) return null;
  return list.map((c) => ({ ...c }));
}
