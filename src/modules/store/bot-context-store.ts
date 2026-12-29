import type Database from 'better-sqlite3';

import { RunNotFoundError } from './errors';
import { getVisibleTaskContext } from './task-store';
import type { TaskTableRow } from './sqlite-store';
import type { RunTableRow } from './run-store';

export interface BotTaskFields {
  id: string;
  title: string;
  code: string | null;
  projectId: string;
  priority: string;
  description: string;
  goal: string;
  inputs: unknown[];
  acceptanceCriteria: string[];
  customFields: Record<string, unknown>;
  fieldLabels: Record<string, string>;
  contextMeta: { omittedFieldCount: number };
}

interface FieldRowLite {
  id: string;
  key: string;
  label: string;
  settings_json: string;
}

function parseAcceptanceCriteria(data: Record<string, unknown>): string[] {
  const raw = data.acceptanceCriteria ?? data.acceptance_criteria;
  if (Array.isArray(raw)) {
    return raw.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).map((s) => s.trim());
  }
  if (typeof raw === 'string') {
    return raw.split('\n').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

export function buildBotTaskFields(db: Database.Database, taskRow: TaskTableRow): BotTaskFields {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(taskRow.data_json || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    data = {};
  }

  const fieldRows = db.prepare(
    "SELECT id, key, label, settings_json FROM field_def WHERE workspace_id = ? AND lifecycle = 'active'",
  ).all(taskRow.workspace_id) as FieldRowLite[];

  const byKeyOrId = new Map<string, FieldRowLite>();
  for (const f of fieldRows) {
    byKeyOrId.set(f.id, f);
    byKeyOrId.set(f.key, f);
  }

  const hiddenIds = new Set(
    (db.prepare("SELECT field_id FROM type_field WHERE workspace_id = ? AND type_id = ? AND visibility = 'hidden'").all(taskRow.workspace_id, taskRow.type_id) as Array<{ field_id: string }>)
      .map((r) => r.field_id),
  );

  const customFields: Record<string, unknown> = {};
  const fieldLabels: Record<string, string> = {};
  const omittedIds = new Set<string>();

  for (const [key, value] of Object.entries(data)) {
    const field = byKeyOrId.get(key);
    if (!field) continue; // 未注册进字段字典的内部键一律不暴露
    if (omittedIds.has(field.id)) continue;
    let settings: Record<string, unknown> = {};
    try {
      settings = JSON.parse(field.settings_json || '{}') as Record<string, unknown>;
    } catch {
      settings = {};
    }
    if (settings.sensitive === true || settings.botReadable === false || hiddenIds.has(field.id)) {
      omittedIds.add(field.id);
      continue;
    }
    customFields[key] = value;
    fieldLabels[key] = field.label;
  }

  const description = taskRow.description ?? '';
  const inputs: unknown[] = Array.isArray(data.inputs)
    ? data.inputs.map((item) => (typeof item === 'string' ? { ref: item } : item))
    : [];

  return {
    id: taskRow.id,
    title: taskRow.title,
    code: taskRow.code,
    projectId: taskRow.project_id,
    priority: taskRow.priority,
    description,
    goal: description.trim() || taskRow.title,
    inputs,
    acceptanceCriteria: parseAcceptanceCriteria(data),
    customFields,
    fieldLabels,
    contextMeta: { omittedFieldCount: omittedIds.size },
  };
}

export function getRunExecutionContext(
  db: Database.Database,
  input: { runId: string; actorId: string },
): { runRow: RunTableRow; task: BotTaskFields } {
  const runRow = db.prepare('SELECT * FROM run WHERE id = ?').get(input.runId) as RunTableRow | undefined;
  if (!runRow) throw new RunNotFoundError(input.runId);
  const ctx = getVisibleTaskContext(db, runRow.task_id, input.actorId);
  if (!ctx) throw new RunNotFoundError(input.runId);
  return { runRow, task: buildBotTaskFields(db, ctx.row) };
}
