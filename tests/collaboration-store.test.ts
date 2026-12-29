import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createFieldDefinition } from '../src/modules/store/field-store';
import { createTaskInTransaction, updateTaskInTransaction } from '../src/modules/store/task-store';
import { DEFAULT_SCHEME } from '../src/modules/server/presets';
import {
  createComment,
  deleteComment,
  editComment,
  getCommentHistory,
  listCommentsTree,
  listTaskActivity,
  listWatchers,
  parseMentionIds,
  setWatcher,
} from '../src/modules/store/collaboration-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  upsertWorkspaceMember(db, { principalId: 'u-editor', name: 'Editor', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-viewer', name: 'Viewer', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-outsider', name: 'Outsider', role: 'member' });
  const project = createProjectRecord(db, { workspaceId: 'ws-default', name: 'Collab Proj', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-editor', role: 'editor' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-viewer', role: 'viewer' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-1', role: 'editor' });
  // u-outsider 是 workspace 成员但不是该私有项目成员
  seedTaskRow(db, { id: 'task-c1', title: '协作任务', statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: project.id, workspaceId: 'ws-default' });
  return { db, project };
}

describe('评论创建、@提及与线程规则', () => {
  it('解析 @token 与显式 mentions；校验被提及人必须属于空间且能读取任务所在项目', () => {
    const { db } = setup();
    expect(parseMentionIds('你好 @u-editor 和 @u-editor，再看 @bot_1', ['u-viewer', 'u-editor'])).toEqual(['u-viewer', 'u-editor', 'bot_1']);

    const c = createComment(db, {
      workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor',
      body: '请 @u-viewer 看一下，抄送 @u-demo-1', mentions: ['u-1'],
    });
    expect(c.createdBy).toBe('u-editor');
    expect(c.authorName).toBe('Editor');
    expect(c.kind).toBe('user');
    expect(c.mentionPrincipalIds.sort()).toEqual(['u-1', 'u-demo-1', 'u-viewer'].sort());
    expect(c.version).toBe(1);

    // u-outsider 不能读取私有项目 -> 拒绝提及（防泄露）
    expect(() =>
      createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: '@u-outsider 看这里' }),
    ).toThrow(/mention_principal_not_authorized:u-outsider/);
    // 非工作空间成员 -> 拒绝
    expect(() =>
      createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: '@ghost-user' }),
    ).toThrow(/mention_principal_not_authorized/);
    // 空正文 / 超长拒绝
    expect(() => createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: '   ' })).toThrow(/body/);
  });

  it('权限：viewer 可读评论与关注但不能发评论；不可见项目任务返回 404 语义且关注不扩权', () => {
    const { db, project } = setup();
    createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: 'editor 评论' });
    expect(listCommentsTree(db, { taskId: 'task-c1', actorId: 'u-viewer' })).toHaveLength(1);

    expect(() =>
      createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-viewer', body: 'viewer 想评论' }),
    ).toThrow(/forbidden|Permission/);
    expect(() =>
      createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-outsider', body: 'outsider 评论' }),
    ).toThrow(/Task not found/);

    // viewer 可关注但仍旧不能编辑任务、outsider 不可关注私有任务
    setWatcher(db, { taskId: 'task-c1', actorId: 'u-viewer', watching: true });
    const w = listWatchers(db, { taskId: 'task-c1', actorId: 'u-viewer' });
    expect(w.isWatching).toBe(true);
    expect(w.watchers.some((x) => x.principalId === 'u-viewer' && x.name === 'Viewer')).toBe(true);
    expect(() => setWatcher(db, { taskId: 'task-c1', actorId: 'u-outsider', watching: true })).toThrow(/Task not found/);
    // 关注列表不包含未授权任务的项目权限（canEdit 仍未变）
    expect(() =>
      updateTaskInTransaction(db, { taskId: 'task-c1', expectedVersion: 1, actorId: 'u-viewer', patch: { title: 'hack' } }),
    ).toThrow(/forbidden|Permission/);
    void project;
  });

  it('一层线程：回复顶级评论、拒绝回复子回复/跨任务/已删除评论；作者自动成为关注人', () => {
    const { db, project } = setup();
    const root = createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: '顶层话题' });
    const reply = createComment(db, {
      workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-demo-1', body: '回复顶层', parentCommentId: root.id,
    });
    expect(reply.parentCommentId).toBe(root.id);

    expect(() =>
      createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: '楼中楼', parentCommentId: reply.id }),
    ).toThrow(/invalid_parent_comment/);

    // 跨任务 parent 拒绝
    seedTaskRow(db, { id: 'task-other', title: '另一任务', statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: project.id });
    expect(() =>
      createComment(db, { workspaceId: 'ws-default', taskId: 'task-other', actorId: 'u-editor', body: '跨任务回复', parentCommentId: root.id }),
    ).toThrow(/invalid_parent_comment/);

    // 作者自动关注任务
    const watchers = listWatchers(db, { taskId: 'task-c1', actorId: 'u-editor' }).watchers.map((w) => w.principalId);
    expect(watchers).toContain('u-editor');
    expect(watchers).toContain('u-demo-1');

    const tree = listCommentsTree(db, { taskId: 'task-c1', actorId: 'u-editor' });
    expect(tree).toHaveLength(1);
    expect(tree[0]!.replies).toHaveLength(1);

    deleteComment(db, { commentId: root.id, taskId: 'task-c1', actorId: 'u-editor', expectedVersion: 1 });
    expect(() =>
      createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: '回复已删除话题', parentCommentId: root.id }),
    ).toThrow(/invalid_parent_comment/);
    expect(listCommentsTree(db, { taskId: 'task-c1', actorId: 'u-editor' })[0]!.replies).toHaveLength(1);
  });
});

describe('评论编辑留痕、软删除权限、订阅事件配置与活动脱敏', () => {
  it('编辑仅限作者、保留历次正文到 revision、乐观锁与删除权限（作者或项目管理员）', () => {
    const { db } = setup();
    let c = createComment(db, { workspaceId: 'ws-default', taskId: 'task-c1', actorId: 'u-editor', body: '第一版正文 @u-1' });
    // 编辑提及同步移除旧提及并验证新提及
    c = editComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-editor', body: '第二版正文', expectedVersion: 1, mentions: ['u-editor'] });
    expect(c.version).toBe(2);
    expect(c.editedAt).not.toBeNull();
    expect(c.mentionPrincipalIds).toEqual(['u-editor']);

    // 非作者（即便是 workspace owner / 项目管理员）也不能改写正文
    expect(() =>
      editComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-demo-1', body: '管理员改别人话', expectedVersion: 2 }),
    ).toThrow(/forbidden|Permission/);
    // 版本冲突
    expect(() =>
      editComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-editor', body: '旧版本', expectedVersion: 1 }),
    ).toThrow(/Version conflict/);

    c = editComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-editor', body: '第三版正文', expectedVersion: 2 });
    const hist = getCommentHistory(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-viewer' });
    expect(hist.revisions.map((r) => r.body)).toEqual(['第一版正文 @u-1', '第二版正文']);
    expect(hist.revisions.map((r) => r.revisionNo)).toEqual([1, 2]);
    expect(hist.current.body).toBe('第三版正文');

    // 非作者非管理员不能删除；项目管理员可以删除他人评论（软删除保留历史与正文在库）
    expect(() =>
      deleteComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-viewer', expectedVersion: 3 }),
    ).toThrow(/forbidden|Permission|404|not found/); // viewer 无 canManageProject -> PermissionDenied

    const deleted = deleteComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-demo-1', expectedVersion: 3 });
    expect(deleted.deleted).toBe(true);
    expect(deleted.body).toBe('');
    // 重复删除幂等
    expect(deleteComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-demo-1', expectedVersion: 4 }).deleted).toBe(true);
    // 删除后不能编辑
    expect(() =>
      editComment(db, { commentId: c.id, taskId: 'task-c1', actorId: 'u-editor', body: '恢复', expectedVersion: 4 }),
    ).toThrow(/comment_already_deleted/);
    // 数据库原行正文仍在
    expect((db.prepare('SELECT body FROM comment WHERE id = ?').get(c.id) as { body: string }).body).toBe('第三版正文');
  });

  it('订阅事件白名单校验、幂等开关与自动保留原配置', () => {
    const { db } = setup();
    const w = setWatcher(db, { taskId: 'task-c1', actorId: 'u-viewer', watching: true, events: ['mention', 'comment'] });
    expect(w.events.sort()).toEqual(['comment', 'mention']);
    // 不传 events 重复关注更新时保留原订阅事件
    const w2 = setWatcher(db, { taskId: 'task-c1', actorId: 'u-viewer', watching: true });
    expect(w2.events.sort()).toEqual(['comment', 'mention']);
    expect(() => setWatcher(db, { taskId: 'task-c1', actorId: 'u-viewer', watching: true, events: ['unknown-event'] })).toThrow(/invalid_subscription_events/);
    expect(() => setWatcher(db, { taskId: 'task-c1', actorId: 'u-viewer', watching: true, events: [] })).toThrow(/invalid_subscription_events/);
    expect(setWatcher(db, { taskId: 'task-c1', actorId: 'u-viewer', watching: false }).watching).toBe(false);
  });

  it('活动流汇总评论事件与任务字段前后值变更，并对敏感字段与字典敏感标记脱敏', () => {
    const { db, project } = setup();
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_api_secret', label: '接口密钥', valueType: 'text',
      settings: { sensitive: true },
    });
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_public_note', label: '公开备注', valueType: 'text',
    });
    // 用 createTaskInTransaction 建一个任务以产生 task.created 活动
    const created = createTaskInTransaction(db, {
      workspaceId: 'ws-default', projectId: project.id, typeId: 'Task', title: '初始标题', actorId: 'u-demo-1', scheme: DEFAULT_SCHEME,
    }).row;
    updateTaskInTransaction(db, {
      taskId: created.id, expectedVersion: 1, actorId: 'u-demo-1',
      patch: { title: '新标题', data: { fld_api_secret: 's3cr3t-value', fld_public_note: '普通说明' } },
    });
    createComment(db, { workspaceId: 'ws-default', taskId: created.id, actorId: 'u-editor', body: '活动可见的评论' });

    const activities = listTaskActivity(db, { taskId: created.id, actorId: 'u-editor' });
    const kinds = activities.map((a) => a.kind);
    expect(kinds).toContain('task.created');
    expect(kinds).toContain('task.updated');
    expect(kinds).toContain('comment.created');

    const upd = activities.find((a) => a.kind === 'task.updated')!;
    expect(upd.actorId).toBe('u-demo-1');
    expect((upd.payload.after as Record<string, unknown>).fld_api_secret).toBe('***');
    expect((upd.payload.after as Record<string, unknown>).fld_public_note).toBe('普通说明');
    expect((upd.payload.after as Record<string, unknown>).title).toBe('新标题');

    // key 名称敏感正则也脱敏（即使未在字典标记 sensitive）
    const rawPayload = { before: { authToken: 'abc' }, after: { authToken: 'def' }, actorId: 'u-editor' };
    db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('act-token-test', created.id, 'custom.test', JSON.stringify(rawPayload), '2027-01-01T00:00:00.000Z');
    const afterInject = listTaskActivity(db, { taskId: created.id, actorId: 'u-editor' });
    const tokenAct = afterInject.find((a) => a.id === 'act-token-test')!;
    expect((tokenAct.payload.before as Record<string, unknown>).authToken).toBe('***');

    // 不可见任务的活动流拒绝读取
    expect(() => listTaskActivity(db, { taskId: created.id, actorId: 'u-outsider' })).toThrow(/Task not found/);
  });
});
