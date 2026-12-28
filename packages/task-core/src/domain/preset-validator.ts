import type { SchemeStatusDefinition, SchemeTransitionDefinition, StatusSchemeDefinition } from './workflow';

export const ALLOWED_TASK_CATEGORIES = [
  'todo', 'active', 'waiting', 'review', 'blocked', 'done', 'canceled',
] as const;

export const REQUIRED_PRESET_TYPE_IDS = [
  'Task', 'Feature', 'Bug', 'Test', 'Review', 'Request',
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validatePresetBundle(input: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(input) || !Array.isArray(input.schemes) || !Array.isArray(input.types)) {
    return { valid: false, errors: ['bundle-shape-invalid'] };
  }
  const schemes = input.schemes as StatusSchemeDefinition[];
  const types = input.types as Array<{ id?: string; schemeId?: string } | null>;
  const schemeIds = new Set(schemes.map((s) => (isRecord(s) ? s.id : undefined)));
  const typeIds = new Set(types.map((t) => t?.id));

  for (const required of REQUIRED_PRESET_TYPE_IDS) {
    if (!typeIds.has(required)) errors.push(`missing-preset-type:${required}`);
  }
  for (const t of types) {
    if (!t?.schemeId || !schemeIds.has(t.schemeId)) errors.push(`type-unknown-scheme:${String(t?.id)}`);
  }

  const allowedCats = new Set<string>(ALLOWED_TASK_CATEGORIES);
  for (const rawScheme of schemes) {
    if (!isRecord(rawScheme)) {
      errors.push('invalid-scheme');
      continue;
    }
    const scheme = rawScheme as unknown as StatusSchemeDefinition;
    const sid = typeof scheme.id === 'string' ? scheme.id : '?';
    if (!Array.isArray(scheme.statuses) || scheme.statuses.length === 0) {
      errors.push(`empty-statuses:${sid}`);
      continue;
    }
    const validStatuses: SchemeStatusDefinition[] = [];
    const statusIds = new Set<string>();
    for (const st of scheme.statuses) {
      if (!isRecord(st) || typeof st.id !== 'string') {
        errors.push(`invalid-status:${sid}`);
        continue;
      }
      const stDef = st as unknown as SchemeStatusDefinition;
      validStatuses.push(stDef);
      if (statusIds.has(stDef.id)) errors.push(`duplicate-status:${sid}:${stDef.id}`);
      statusIds.add(stDef.id);
      if (!allowedCats.has(stDef.category ?? '')) errors.push(`invalid-category:${sid}:${stDef.id}`);
    }
    if (typeof scheme.defaultStatus !== 'string' || !validStatuses.some((s) => s.id === scheme.defaultStatus && s.enabled !== false)) {
      errors.push(`invalid-default-status:${sid}`);
      continue;
    }
    const defaultStatus = scheme.defaultStatus;
    const enabled = validStatuses.filter((s) => s.enabled !== false);
    const enabledIds = new Set(enabled.map((s) => s.id));
    if (scheme.transitions !== undefined && !Array.isArray(scheme.transitions)) {
      errors.push(`invalid-transitions:${sid}`);
      continue;
    }
    const transitions: SchemeTransitionDefinition[] = [];
    for (const tr of scheme.transitions ?? []) {
      if (!isRecord(tr) || typeof tr.from !== 'string' || typeof tr.to !== 'string') {
        errors.push(`invalid-transition:${sid}`);
        continue;
      }
      const trDef = tr as unknown as SchemeTransitionDefinition;
      transitions.push(trDef);
      if (!statusIds.has(trDef.from) || !statusIds.has(trDef.to)) errors.push(`unknown-transition-endpoint:${sid}:${trDef.from}->${trDef.to}`);
    }
    const enabledEdges = transitions.filter((tr) => tr.enabled !== false && enabledIds.has(tr.from) && enabledIds.has(tr.to));

    const reached = new Set<string>([defaultStatus]);
    const queue = [defaultStatus];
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
