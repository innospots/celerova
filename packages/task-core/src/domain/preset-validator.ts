import type { StatusSchemeDefinition } from './workflow.js';

export const ALLOWED_TASK_CATEGORIES = [
  'todo', 'active', 'waiting', 'review', 'blocked', 'done', 'canceled',
] as const;

export const REQUIRED_PRESET_TYPE_IDS = [
  'Task', 'Feature', 'Bug', 'Test', 'Review', 'Request',
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export function validatePresetBundle(input: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(input) || !Array.isArray(input.schemes) || !Array.isArray(input.types)) {
    return { valid: false, errors: ['bundle-shape-invalid'] };
  }
  const schemes = input.schemes as StatusSchemeDefinition[];
  const types = input.types as Array<{ id?: string; schemeId?: string }>;
  const schemeIds = new Set(schemes.map((s) => s?.id));
  const typeIds = new Set(types.map((t) => t?.id));

  for (const required of REQUIRED_PRESET_TYPE_IDS) {
    if (!typeIds.has(required)) errors.push(`missing-preset-type:${required}`);
  }
  for (const t of types) {
    if (!t?.schemeId || !schemeIds.has(t.schemeId)) errors.push(`type-unknown-scheme:${String(t?.id)}`);
  }

  const allowedCats = new Set<string>(ALLOWED_TASK_CATEGORIES);
  for (const scheme of schemes) {
    const sid = scheme?.id ?? '?';
    if (!Array.isArray(scheme?.statuses) || scheme.statuses.length === 0) {
      errors.push(`empty-statuses:${sid}`);
      continue;
    }
    const statusIds = new Set<string>();
    for (const st of scheme.statuses) {
      if (statusIds.has(st.id)) errors.push(`duplicate-status:${sid}:${st.id}`);
      statusIds.add(st.id);
      if (!allowedCats.has(st.category ?? '')) errors.push(`invalid-category:${sid}:${st.id}`);
    }
    if (!scheme.defaultStatus || !scheme.statuses.some((s) => s.id === scheme.defaultStatus && s.enabled !== false)) {
      errors.push(`invalid-default-status:${sid}`);
      continue;
    }
    const enabled = scheme.statuses.filter((s) => s.enabled !== false);
    const enabledIds = new Set(enabled.map((s) => s.id));
    const transitions = scheme.transitions ?? [];
    for (const tr of transitions) {
      if (!statusIds.has(tr.from) || !statusIds.has(tr.to)) errors.push(`unknown-transition-endpoint:${sid}:${tr.from}->${tr.to}`);
    }
    const enabledEdges = transitions.filter((tr) => tr.enabled !== false && enabledIds.has(tr.from) && enabledIds.has(tr.to));

    const reached = new Set<string>([scheme.defaultStatus]);
    const queue = [scheme.defaultStatus];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const e of enabledEdges) {
        if (e.from === cur && !reached.has(e.to)) {
          reached.add(e.to);
          queue.push(e.to);
        }
      }
    }
    for (const st of enabled) {
      if (!reached.has(st.id)) errors.push(`unreachable-status:${sid}:${st.id}`);
      if (!st.terminal && !enabledEdges.some((e) => e.from === st.id)) {
        errors.push(`dead-end-status:${sid}:${st.id}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
