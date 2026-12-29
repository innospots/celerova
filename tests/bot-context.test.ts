import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { RunNotFoundError } from '../src/modules/store/errors';
import { createProjectRecord, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createFieldDefinition, setTypeFieldBindings } from '../src/modules/store/field-store';
import { createAgentProfile } from '../src/modules/store/agent-profile-store';
import { createRun } from '../src/modules/store/run-store';
import { buildBotTaskFields, getRunExecutionContext } from '../src/modules/store/bot-context-store';

const openDbs: TaskDatabase[] = [];
let db: TaskDatabase;

beforeEach(() => {
  db = openTaskDatabase(':memory:');
  openDbs.push(db);
});

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Bot 上下文最小暴露裁剪', () => {
  it('只输出字典内 active 且允许 Bot 读的字段，敏感/botReadable=false/类型隐藏字段及未注册内部键均省略', () => {
    const repo = createFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-1', key: 'repoUrl', label: '仓库地址', valueType: 'text' });
    createFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-1', key: 'deployToken', label: '部署密钥', valueType: 'text', settings: { sensitive: true } });
    createFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-1', key: 'internalOnly', label: '内部备注', valueType: 'text', settings: { botReadable: false } });
    const hiddenF = createFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-1', key: 'hiddenField', label: '隐藏字段', valueType: 'text' });
    setTypeFieldBindings(db, { workspaceId: 'ws-default', typeId: 'Task', actorId: 'u-1', bindings: [{ fieldId: hiddenF.id }] });
    db.prepare("UPDATE type_field SET visibility = 'hidden' WHERE type_id = 'Task' AND field_id = ?").run(hiddenF.id);

    seedTaskRow(db, {
      id: 'bc-1', title: '部署验收', statusId: 'todo', statusCategory: 'todo', typeId: 'Task',
      data: {
        repoUrl: 'https://git.example.com/infra',
        deployToken: 'super-secret-value',
        internalOnly: '内部秘密',
        hiddenField: 'h-val',
        internalRawKey: 'INTERNAL_DO_NOT_LEAK',
        inputs: ['input-ref-1'],
        acceptanceCriteria: '标准一\n标准二',
      },
    });
    db.prepare("UPDATE task SET description = '核对发布结果' WHERE id = 'bc-1'").run();
    const row = db.prepare('SELECT * FROM task WHERE id = ?').get('bc-1') as never;
    const ctx = buildBotTaskFields(db, row);

    expect(ctx.goal).toBe('核对发布结果');
    expect(ctx.customFields.repoUrl).toBe('https://git.example.com/infra');
    expect(ctx.fieldLabels.repoUrl).toBe('仓库地址');
    expect(ctx.inputs).toEqual([{ ref: 'input-ref-1' }]);
    expect(ctx.acceptanceCriteria).toEqual(['标准一', '标准二']);
    expect(ctx.contextMeta).toEqual({ omittedFieldCount: 3 });

    expect(ctx.customFields).not.toHaveProperty('deployToken');
    expect(ctx.customFields).not.toHaveProperty('internalOnly');
    expect(ctx.customFields).not.toHaveProperty('hiddenField');
    expect(ctx.customFields).not.toHaveProperty('internalRawKey');
    expect(ctx.fieldLabels).not.toHaveProperty('deployToken');
    expect(repo.id).toBeTruthy();
  });

  it('getRunExecutionContext 校验 Run 归属任务可见性', () => {
    const secret = createProjectRecord(db, { workspaceId: 'ws-default', name: '私有', ownerId: 'u-1', visibility: 'private', actorId: 'u-1' });
    seedTaskRow(db, { id: 't-sec', title: '私有任务', statusId: 'todo', statusCategory: 'todo', projectId: secret.id, ownerId: 'u-1', assigneeId: 'u-1' });
    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'bot-c', kind: 'bot', role: 'member' });
    const p = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', principalId: 'bot-c', projectIds: [secret.id] });
    const run = createRun(db, { taskId: 't-sec', actorId: 'u-1', profileId: p.id });

    const ok = getRunExecutionContext(db, { runId: run.id, actorId: 'u-1' });
    expect(ok.runRow.id).toBe(run.id);
    expect(ok.task.title).toBe('私有任务');

    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'u-no', kind: 'user', role: 'member' });
    expect(() => getRunExecutionContext(db, { runId: run.id, actorId: 'u-no' })).toThrow(RunNotFoundError);
    expect(() => getRunExecutionContext(db, { runId: 'missing', actorId: 'u-1' })).toThrow(RunNotFoundError);
  });
});
