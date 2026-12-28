import schemesJson from '../../../presets/status-schemes.json';
import typesJson from '../../../presets/task-types.json';
import type { StatusSchemeDefinition } from '@celerova/task-core';

export const PRESET_SCHEMES = schemesJson.schemes as unknown as StatusSchemeDefinition[];
export const PRESET_TASK_TYPES = typesJson.types as Array<{ id: string; name: string; schemeId: string }>;

const foundDefault = PRESET_SCHEMES.find((s) => s.id === 'scheme-task');
if (!foundDefault) throw new Error('Preset scheme-task missing');
export const DEFAULT_SCHEME: StatusSchemeDefinition = foundDefault;
