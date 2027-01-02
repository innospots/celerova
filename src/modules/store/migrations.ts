import type { JsonDatabase } from './json-database';

export const DEFAULT_WORKSPACE_ID = 'ws-default';
export const DEFAULT_PROJECT_ID = 'proj-default';
export const DEFAULT_ACTOR_ID = 'u-demo-1';

const V1_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS task (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status_id TEXT NOT NULL,
  status_category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  estimate REAL,
  assignee_id TEXT,
  due_day TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_task_status_id ON task(status_id);
CREATE INDEX IF NOT EXISTS idx_task_status_category ON task(status_category);
CREATE INDEX IF NOT EXISTS idx_task_priority ON task(priority);

CREATE TABLE IF NOT EXISTS task_field_value_index (
  task_id TEXT NOT NULL,
  field_id TEXT NOT NULL,
  value_text TEXT,
  value_num REAL,
  PRIMARY KEY (task_id, field_id)
);
CREATE INDEX IF NOT EXISTS idx_task_field_text ON task_field_value_index(field_id, value_text);
CREATE INDEX IF NOT EXISTS idx_task_field_num ON task_field_value_index(field_id, value_num);

CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_task ON activity(task_id);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT
);
`;

function addColumnIfMissing(db: JsonDatabase, table: string, definition: string): void {
  const name = definition.split(/\s+/)[0]!;
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((col) => col.name === name)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
  }
}

function migrateToV2(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS workspace (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS principal (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'user',
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS membership (
  workspace_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, principal_id)
);

CREATE TABLE IF NOT EXISTS project (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  owner_id TEXT,
  visibility TEXT NOT NULL DEFAULT 'private',
  product_line TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_member (
  project_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (project_id, principal_id)
);

CREATE TABLE IF NOT EXISTS command_idempotency (
  workspace_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  command_type TEXT NOT NULL,
  request_json TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, actor_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS audit_event (
  id TEXT PRIMARY KEY,
  workspace_id TEXT,
  actor_id TEXT,
  actor_kind TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`);

  addColumnIfMissing(db, 'task', `workspace_id TEXT NOT NULL DEFAULT '${DEFAULT_WORKSPACE_ID}'`);
  addColumnIfMissing(db, 'task', `project_id TEXT NOT NULL DEFAULT '${DEFAULT_PROJECT_ID}'`);
  addColumnIfMissing(db, 'task', `type_id TEXT NOT NULL DEFAULT 'Task'`);
  addColumnIfMissing(db, 'task', 'code TEXT');
  addColumnIfMissing(db, 'task', `description TEXT NOT NULL DEFAULT ''`);
  addColumnIfMissing(db, 'task', 'created_by TEXT');
  addColumnIfMissing(db, 'task', 'owner_id TEXT');
  addColumnIfMissing(db, 'task', 'start_day TEXT');
  addColumnIfMissing(db, 'task', 'completed_at TEXT');
  addColumnIfMissing(db, 'task', 'created_at TEXT');
  addColumnIfMissing(db, 'task', 'archived_at TEXT');

  const now = new Date().toISOString();
  db.prepare('INSERT OR IGNORE INTO workspace (id, name, timezone, settings_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(DEFAULT_WORKSPACE_ID, 'Default Workspace', 'Asia/Shanghai', '{}', now, now);
  db.prepare('INSERT OR IGNORE INTO principal (id, kind, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(DEFAULT_ACTOR_ID, 'user', 'Demo User', 'active', now, now);
  db.prepare('INSERT OR IGNORE INTO membership (workspace_id, principal_id, role, created_at) VALUES (?, ?, ?, ?)')
    .run(DEFAULT_WORKSPACE_ID, DEFAULT_ACTOR_ID, 'owner', now);
  db.prepare('INSERT OR IGNORE INTO project (id, workspace_id, name, owner_id, visibility, product_line, status, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
    .run(DEFAULT_PROJECT_ID, DEFAULT_WORKSPACE_ID, '默认工作区项目', DEFAULT_ACTOR_ID, 'private', null, 'active', now, now);
  db.prepare('INSERT OR IGNORE INTO project_member (project_id, principal_id, role, created_at) VALUES (?, ?, ?, ?)')
    .run(DEFAULT_PROJECT_ID, DEFAULT_ACTOR_ID, 'admin', now);

  db.exec(`
UPDATE task SET
  workspace_id = COALESCE(NULLIF(workspace_id, ''), '${DEFAULT_WORKSPACE_ID}'),
  project_id = COALESCE(NULLIF(project_id, ''), '${DEFAULT_PROJECT_ID}'),
  type_id = COALESCE(NULLIF(type_id, ''), 'Task'),
  code = COALESCE(NULLIF(code, ''), 'T-' || rowid),
  created_by = COALESCE(created_by, '${DEFAULT_ACTOR_ID}'),
  owner_id = COALESCE(owner_id, assignee_id, '${DEFAULT_ACTOR_ID}'),
  created_at = COALESCE(created_at, updated_at);
`);

  db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_task_ws_code ON task(workspace_id, code);
CREATE INDEX IF NOT EXISTS idx_task_ws_project_cat ON task(workspace_id, project_id, status_category);
CREATE INDEX IF NOT EXISTS idx_task_ws_assignee ON task(workspace_id, assignee_id);
CREATE INDEX IF NOT EXISTS idx_task_ws_due ON task(workspace_id, due_day);
CREATE INDEX IF NOT EXISTS idx_task_ws_updated ON task(workspace_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_project_ws_status ON project(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_membership_principal ON membership(principal_id);
CREATE INDEX IF NOT EXISTS idx_project_member_principal ON project_member(principal_id);
CREATE INDEX IF NOT EXISTS idx_audit_ws_created ON audit_event(workspace_id, created_at);
`);
}

function migrateToV3(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS field_def (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  value_type TEXT NOT NULL,
  cardinality TEXT NOT NULL DEFAULT 'single',
  scope TEXT NOT NULL DEFAULT 'workspace',
  lifecycle TEXT NOT NULL DEFAULT 'active',
  default_value_json TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (workspace_id, key)
);

CREATE TABLE IF NOT EXISTS field_option (
  id TEXT PRIMARY KEY,
  field_id TEXT NOT NULL,
  value TEXT NOT NULL,
  label TEXT NOT NULL,
  color_token TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (field_id, value)
);
CREATE INDEX IF NOT EXISTS idx_field_option_field ON field_option(field_id, sort_order);

CREATE TABLE IF NOT EXISTS type_field (
  workspace_id TEXT NOT NULL,
  type_id TEXT NOT NULL,
  field_id TEXT NOT NULL,
  required INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'visible',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, type_id, field_id)
);
CREATE INDEX IF NOT EXISTS idx_type_field_field ON type_field(workspace_id, field_id);

CREATE TABLE task_field_value_index_v3 (
  task_id TEXT NOT NULL,
  field_id TEXT NOT NULL,
  value_key TEXT NOT NULL DEFAULT '',
  value_text TEXT,
  value_num REAL,
  PRIMARY KEY (task_id, field_id, value_key)
);
INSERT INTO task_field_value_index_v3 (task_id, field_id, value_key, value_text, value_num)
  SELECT task_id, field_id, '', value_text, value_num FROM task_field_value_index;
DROP TABLE task_field_value_index;
ALTER TABLE task_field_value_index_v3 RENAME TO task_field_value_index;
CREATE INDEX IF NOT EXISTS idx_task_field_text ON task_field_value_index(field_id, value_text);
CREATE INDEX IF NOT EXISTS idx_task_field_num ON task_field_value_index(field_id, value_num);
CREATE INDEX IF NOT EXISTS idx_field_def_ws_lifecycle ON field_def(workspace_id, lifecycle);
`);

  const now = new Date().toISOString();
  db.prepare('INSERT OR IGNORE INTO principal (id, kind, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('u-1', 'user', '演示管理员', 'active', now, now);
  db.prepare('INSERT OR IGNORE INTO membership (workspace_id, principal_id, role, created_at) VALUES (?, ?, ?, ?)')
    .run(DEFAULT_WORKSPACE_ID, 'u-1', 'admin', now);
  db.prepare(
    `INSERT OR IGNORE INTO project_member (project_id, principal_id, role, created_at)
     SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM project WHERE id = ?)`,
  ).run(DEFAULT_PROJECT_ID, 'u-1', 'admin', now, DEFAULT_PROJECT_ID);
}

function migrateToV4(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS milestone (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  goal TEXT NOT NULL DEFAULT '',
  owner_id TEXT,
  target_day TEXT,
  lifecycle TEXT NOT NULL DEFAULT 'not_started',
  acceptance_criteria TEXT NOT NULL DEFAULT '',
  acceptance_mode TEXT NOT NULL DEFAULT 'manual',
  membership_mode TEXT NOT NULL DEFAULT 'explicit',
  acceptance_version INTEGER NOT NULL DEFAULT 1,
  acceptance_snapshot_json TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);

CREATE TABLE IF NOT EXISTS milestone_task (
  milestone_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  relation_role TEXT NOT NULL DEFAULT 'member',
  required INTEGER NOT NULL DEFAULT 1,
  exempted INTEGER NOT NULL DEFAULT 0,
  exempt_reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (milestone_id, task_id)
);

CREATE INDEX IF NOT EXISTS idx_milestone_ws_project ON milestone(workspace_id, project_id, archived_at);
CREATE INDEX IF NOT EXISTS idx_milestone_task_task ON milestone_task(task_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_milestone_task_primary ON milestone_task(task_id) WHERE relation_role = 'primary';
`);
}

function migrateToV5(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS comment (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  parent_comment_id TEXT,
  body TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'user',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  edited_at TEXT,
  deleted_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_comment_task ON comment(task_id, parent_comment_id, created_at);

CREATE TABLE IF NOT EXISTS comment_revision (
  id TEXT PRIMARY KEY,
  comment_id TEXT NOT NULL,
  body TEXT NOT NULL,
  edited_by TEXT NOT NULL,
  edited_at TEXT NOT NULL,
  revision_no INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comment_revision ON comment_revision(comment_id, revision_no);

CREATE TABLE IF NOT EXISTS comment_mention (
  comment_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (comment_id, principal_id)
);
CREATE INDEX IF NOT EXISTS idx_comment_mention_principal ON comment_mention(principal_id);

CREATE TABLE IF NOT EXISTS task_participant (
  task_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'watcher',
  events_json TEXT NOT NULL DEFAULT '["comment","mention","status","update"]',
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, principal_id, role)
);
CREATE INDEX IF NOT EXISTS idx_task_participant_task ON task_participant(task_id, role);
`);
}

function migrateToV6(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS notification (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  task_id TEXT,
  actor_id TEXT,
  dedupe_key TEXT NOT NULL,
  aggregate_count INTEGER NOT NULL DEFAULT 1,
  read_at TEXT,
  snoozed_until TEXT,
  last_event_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (recipient_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_notification_inbox ON notification(workspace_id, recipient_id, last_event_at);

CREATE TABLE IF NOT EXISTS notification_preference (
  workspace_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, principal_id, kind)
);
`);
}

function migrateToV7(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS label (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color_token TEXT NOT NULL DEFAULT 'gray',
  lifecycle TEXT NOT NULL DEFAULT 'active',
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (workspace_id, name)
);

CREATE TABLE IF NOT EXISTS task_label (
  task_id TEXT NOT NULL,
  label_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (task_id, label_id)
);
CREATE INDEX IF NOT EXISTS idx_task_label_label ON task_label(label_id, task_id);
`);
}

function migrateToV8(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS saved_query (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  name TEXT NOT NULL,
  icon TEXT,
  owner_id TEXT NOT NULL,
  share TEXT NOT NULL DEFAULT 'personal',
  project_ids_json TEXT NOT NULL DEFAULT '[]',
  filter_json TEXT,
  sort_json TEXT NOT NULL DEFAULT '[]',
  group_by_json TEXT NOT NULL DEFAULT '[]',
  default_view TEXT NOT NULL DEFAULT 'board',
  layout_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (workspace_id, owner_id, name)
);
CREATE INDEX IF NOT EXISTS idx_saved_query_owner ON saved_query(workspace_id, owner_id);
CREATE INDEX IF NOT EXISTS idx_saved_query_share ON saved_query(workspace_id, share);

CREATE TABLE IF NOT EXISTS navigation_entry (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref_id TEXT NOT NULL DEFAULT '',
  field_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  default_view TEXT NOT NULL DEFAULT 'board',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (workspace_id, owner_id, kind, ref_id, field_id)
);
CREATE INDEX IF NOT EXISTS idx_navigation_owner ON navigation_entry(workspace_id, owner_id, sort_order);
`);
}

function migrateToV9(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS artifact (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  artifact_version INTEGER NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  links_json TEXT NOT NULL DEFAULT '[]',
  run_id TEXT,
  submitted_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (task_id, artifact_version)
);
CREATE INDEX IF NOT EXISTS idx_artifact_task_version ON artifact(task_id, artifact_version);

CREATE TABLE IF NOT EXISTS review (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  artifact_id TEXT NOT NULL,
  artifact_version INTEGER NOT NULL,
  run_id TEXT,
  criteria TEXT NOT NULL DEFAULT '',
  reviewer_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  decision TEXT,
  review_note TEXT NOT NULL DEFAULT '',
  decided_by TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  decided_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_review_pending_unique ON review(task_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_review_task ON review(task_id, created_at);
CREATE INDEX IF NOT EXISTS idx_review_reviewer ON review(reviewer_id, status);
`);
}

function migrateToV10(db: JsonDatabase): void {
  addColumnIfMissing(db, 'task', 'parent_id TEXT');
  db.exec(`
CREATE TABLE IF NOT EXISTS relation (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  source_task_id TEXT NOT NULL,
  target_task_id TEXT NOT NULL,
  type TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (source_task_id, target_task_id, type)
);
CREATE INDEX IF NOT EXISTS idx_relation_source ON relation(source_task_id, type);
CREATE INDEX IF NOT EXISTS idx_relation_target ON relation(target_task_id, type);
CREATE INDEX IF NOT EXISTS idx_task_parent_id ON task(parent_id);
`);
}

function migrateToV11(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS agent_profile (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  principal_id TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  adapter TEXT NOT NULL DEFAULT 'external-pull',
  skills_json TEXT NOT NULL DEFAULT '[]',
  control_caps_json TEXT NOT NULL DEFAULT '{"pause":true,"resume":true,"cancel":true}',
  claim_mode TEXT NOT NULL DEFAULT 'manual',
  max_attempts INTEGER NOT NULL DEFAULT 3,
  enabled INTEGER NOT NULL DEFAULT 1,
  config_ref TEXT,
  last_heartbeat_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_profile_workspace ON agent_profile(workspace_id, enabled);

CREATE TABLE IF NOT EXISTS run (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  agent_profile_id TEXT NOT NULL,
  bot_principal_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempt INTEGER NOT NULL DEFAULT 1,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  lease_token TEXT,
  lease_expires_at TEXT,
  progress REAL,
  step TEXT,
  last_heartbeat_at TEXT,
  started_at TEXT,
  ended_at TEXT,
  last_message TEXT NOT NULL DEFAULT '',
  triggered_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_run_active_unique ON run(task_id) WHERE status IN ('queued','running','waiting_input','waiting_approval','paused');
CREATE INDEX IF NOT EXISTS idx_run_workspace_status ON run(workspace_id, status);
CREATE INDEX IF NOT EXISTS idx_run_bot_status ON run(bot_principal_id, status);
CREATE INDEX IF NOT EXISTS idx_run_task_created ON run(task_id, created_at);

CREATE TABLE IF NOT EXISTS run_event (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  type TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info',
  message TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}',
  is_stale INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(run_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_run_event_run_attempt ON run_event(run_id, attempt, created_at);
`);
}

function migrateToV12(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS bot_api_token (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  principal_id TEXT NOT NULL,
  agent_profile_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  scopes_json TEXT NOT NULL DEFAULT '["run.claim","run.heartbeat","run.events","run.report"]',
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT,
  last_used_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_bot_token_profile ON bot_api_token(workspace_id, agent_profile_id, status);
CREATE INDEX IF NOT EXISTS idx_bot_token_principal ON bot_api_token(workspace_id, principal_id);
`);
}

const MIGRATIONS: Array<{ version: number; name: string; up: (db: JsonDatabase) => void }> = [
  { version: 1, name: '001-initial-task-tables', up: (db) => db.exec(V1_SCHEMA_SQL) },
  { version: 2, name: '002-workspace-project-task-core', up: migrateToV2 },
  { version: 3, name: '003-field-dictionary-and-demo-session', up: migrateToV3 },
  { version: 4, name: '004-milestones', up: migrateToV4 },
  { version: 5, name: '005-collaboration-comments-watchers', up: migrateToV5 },
  { version: 6, name: '006-notifications', up: migrateToV6 },
  { version: 7, name: '007-labels', up: migrateToV7 },
  { version: 8, name: '008-saved-query-navigation', up: migrateToV8 },
  { version: 9, name: '009-artifacts-and-reviews', up: migrateToV9 },
  { version: 10, name: '010-task-relations', up: migrateToV10 },
  { version: 11, name: '011-agent-profiles-and-runs', up: migrateToV11 },
  { version: 12, name: '012-bot-api-tokens', up: migrateToV12 },
];

export const LATEST_MIGRATION_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export function runTaskMigrations(db: JsonDatabase): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS schema_migration (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
)`);
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migration').all() as Array<{ version: number }>).map((row) => row.version),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.transaction(() => {
      migration.up(db);
      db.prepare('INSERT INTO schema_migration (version, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.version, migration.name, new Date().toISOString());
    })();
  }
}
