import schemesJson from '../../../presets/status-schemes.json';
import typesJson from '../../../presets/task-types.json';
import type { StatusSchemeDefinition } from '@celerova/task-core';

export const PRESET_SCHEMES = schemesJson.schemes as unknown as StatusSchemeDefinition[];
export const PRESET_TASK_TYPES = typesJson.types as Array<{ id: string; name: string; schemeId: string }>;

const foundDefault = PRESET_SCHEMES.find((s) => s.id === 'scheme-task');
if (!foundDefault) throw new Error('Preset scheme-task missing');
export const DEFAULT_SCHEME: StatusSchemeDefinition = foundDefault;

export const PRESET_SCHEMES_BY_TYPE: Record<string, StatusSchemeDefinition> = Object.fromEntries(
  PRESET_TASK_TYPES.map((t) => {
    const scheme = PRESET_SCHEMES.find((s) => s.id === t.schemeId);
    if (!scheme) throw new Error(`Preset scheme missing: ${t.schemeId}`);
    return [t.id, scheme] as const;
  }),
);
