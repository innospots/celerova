import { afterEach, describe, expect, it } from 'vitest';

import type { StatusSchemeDefinition } from '@celerova/task-core';
import { openTaskDatabase, seedTaskRow, transitionTaskInTransaction, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createComment } from '../src/modules/store/collaboration-store';
import { createTaskInTransaction, updateTaskInTransaction } from '../src/modules/store/task-store';
import { DEFAULT_SCHEME } from '../src/modules/server/presets';
import {
  emitNotification,
  getNotificationPreferences,
  listNotifications,
  markNotificationsRead,
  updateNotificationAction,
  updateNotificationPreferences,
} from '../src/modules/store/notification-store';
import { setWatcher } from '../src/modules/store/collaboration-store';


const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

const REVIEW_BLOCKED_SCHEME: StatusSchemeDefinition = {
  id: 's-rb', defaultStatus: 'todo',
  statuses: [
    { id: 'todo', label: '待处理', name: '待处理', category: 'todo', enabled: true } as never,
    { id: 'review', label: '待审核', name: '待审核', category: 'review', enabled: true } as never,
    { id: 'blocked', label: '阻塞', name: '阻塞', category: 'blocked', enabled: true } as never,
  ],
  transitions: [
    { from: 'todo', to: 'review', enabled: true } as never,
    { from: 'review', to: 'blocked', enabled: true } as never,
  ],
};

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  upsertWorkspaceMember(db, { principalId: 'u-editor', name: '小E', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-viewer', name: '小V', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-w2', name: '小W', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-1', name: '管理员', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-outsider', name: '外部', role: 'member' });
  const project = createProjectRecord(db, { workspaceId: 'ws-default', name: 'Notify Proj', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
  for (const id of ['u-editor', 'u-viewer', 'u-w2', 'u-1']) {
    setProjectMember(db, { projectId: project.id, principalId: id, role: id === 'u-viewer' ? 'viewer' : 'editor' });
  }
  seedTaskRow(db, { id: 'nt-task-1', title: '发布验收单', statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: project.id, workspaceId: 'ws-default', ownerId: 'u-editor', assigneeId: 'u-editor', dueDay: '2026-12-20', createdAt: '2026-12-01T00:00:00Z' });
  return { db, project };
}

describe('通知聚合、权限与订阅偏好', () => {
  it('emitNotification 去重聚合、自通知跳过、不可读项目不泄露、偏好开关生效', () => {
    const { db } = setup();
    const a = emitNotification(db, { workspaceId: 'ws-default', recipientId: 'u-viewer', kind: 'mention', title: '提及1', body: 'b1', taskId: 'nt-task-1', actorId: 'u-editor', dedupeKey: 'mention:nt-task-1' });
    expect(a.emitted).toBe(true);
    expect(a.record!.aggregateCount).toBe(1);

    // 聚合同 dedupeKey -> 计数 +1，若已读则重置未读
    updateNotificationAction(db, { id: a.record!.id, recipientId: 'u-viewer', action: 'read', nowIso: '2026-12-29T01:00:00Z' });
    const b = emitNotification(db, { workspaceId: 'ws-default', recipientId: 'u-viewer', kind: 'mention', title: '提及2', body: 'b2', taskId: 'nt-task-1', actorId: 'u-editor', dedupeKey: 'mention:nt-task-1', nowIso: '2026-12-29T02:00:00Z' });
    expect(b.record!.id).toBe(a.record!.id);
    expect(b.record!.aggregateCount).toBe(2);
    expect(b.record!.readAt).toBeNull();
    expect(b.record!.body).toBe('b2');

    // scan 模式不增计数也不重置已读
    updateNotificationAction(db, { id: a.record!.id, recipientId: 'u-viewer', action: 'read' });
    const scan = emitNotification(db, { workspaceId: 'ws-default', recipientId: 'u-viewer', kind: 'mention', title: '提及2', taskId: 'nt-task-1', dedupeKey: 'mention:nt-task-1', mode: 'scan' });
    expect(scan.record!.aggregateCount).toBe(2);
    expect(scan.record!.readAt).not.toBeNull();

    // 自通知跳过
    expect(emitNotification(db, { workspaceId: 'ws-default', recipientId: 'u-editor', kind: 'mention', title: '自己提自己', taskId: 'nt-task-1', actorId: 'u-editor' }).emitted).toBe(false);
    // 无项目读权限者不通知（u-outsider 不在私有项目成员中）
    expect(emitNotification(db, { workspaceId: 'ws-default', recipientId: 'u-outsider', kind: 'mention', title: '泄露测试', taskId: 'nt-task-1', actorId: 'u-editor' }).emitted).toBe(false);
    // 非 workspace 成员不通知
    expect(emitNotification(db, { workspaceId: 'ws-default', recipientId: 'ghost-1', kind: 'mention', title: 'x', actorId: 'u-editor' }).emitted).toBe(false);

    // 全局偏好关闭 mention -> 不再发
    const prefs = updateNotificationPreferences(db, { workspaceId: 'ws-default', principalId: 'u-viewer', preferences: { mention: false } });
    expect(prefs.mention).toBe(false);
    expect(prefs.feedback).toBe(true); // 未改的默认 true
    expect(emitNotification(db, { workspaceId: 'ws-default', recipientId: 'u-viewer', kind: 'mention', title: '被偏好拦掉', taskId: 'nt-task-1', actorId: 'u-editor', dedupeKey: 'mention:other' }).emitted).toBe(false);
    expect(() => updateNotificationPreferences(db, { workspaceId: 'ws-default', principalId: 'u-viewer', preferences: { badKind: true } as never })).toThrow(/invalid_notification_preferences/);
  });

  it('评论产生 mention 不重复发 feedback、关注事件类型过滤、父评论作者收回复反馈', () => {
    const { db } = setup();
    // u-1 关注任务并订阅 comment；u-w2 关注但只订阅 status
    setWatcher(db, { taskId: 'nt-task-1', actorId: 'u-1', watching: true, events: ['comment', 'mention'] });
    setWatcher(db, { taskId: 'nt-task-1', actorId: 'u-w2', watching: true, events: ['status'] });

    // u-editor 发评论提及 u-viewer -> u-viewer 收 mention，u-1 收 feedback，u-w2 无 comment 订阅不收，作者 u-editor 自己不收
    const root = createComment(db, {
      workspaceId: 'ws-default', taskId: 'nt-task-1', actorId: 'u-editor', body: '请大家看 @u-viewer', mentions: ['u-viewer'],
    });

    const vList = listNotifications(db, { workspaceId: 'ws-default', recipientId: 'u-viewer', todayDay: '2026-12-29', nowIso: '2026-12-29T10:00:00Z' }).notifications.filter((n) => n.kind !== 'overdue_blocked');
    expect(vList).toHaveLength(1);
    expect(vList[0]!.kind).toBe('mention');

    const u1List = listNotifications(db, { workspaceId: 'ws-default', recipientId: 'u-1', todayDay: '2026-12-29', nowIso: '2026-12-29T10:00:00Z' }).notifications.filter((n) => n.kind !== 'overdue_blocked');
    expect(u1List).toHaveLength(1);
    expect(u1List[0]!.kind).toBe('feedback');

    expect(listNotifications(db, { workspaceId: 'ws-default', recipientId: 'u-w2', todayDay: '2026-12-29', nowIso: '2026-12-29T10:00:00Z' }).notifications).toHaveLength(0);

    // u-1（非 u-editor 的关注者/回复者）回复 root -> 父评论作者 u-editor 即使未显式关注也收 feedback 回复提醒（root 作者自动关注了，但即便不依赖自动关注也有父作者兜底；将 u-editor 取消关注以验证父作者规则）
    setWatcher(db, { taskId: 'nt-task-1', actorId: 'u-editor', watching: false });
    createComment(db, {
      workspaceId: 'ws-default', taskId: 'nt-task-1', actorId: 'u-1', body: '回复楼主的问题', parentCommentId: root.id,
    });
    const editorFeed = listNotifications(db, { workspaceId: 'ws-default', recipientId: 'u-editor', todayDay: '2026-12-29', nowIso: '2026-12-29T10:00:00Z' }).notifications.filter((n) => n.kind === 'feedback');
    expect(editorFeed.length).toBeGreaterThanOrEqual(1);
    expect(editorFeed.some((n) => n.title.includes('回复'))).toBe(true);
  });

  it('分配变更、review/blocked 状态迁移与 status 订阅聚合通知', () => {
    const { db } = setup();
    setWatcher(db, { taskId: 'nt-task-1', actorId: 'u-1', watching: true, events: ['status'] });

    // 改派 executor 给 u-viewer -> u-viewer 收到 assignment 通知
    const t = updateTaskInTransaction(db, { taskId: 'nt-task-1', expectedVersion: 1, actorId: 'u-demo-1', patch: { executorId: 'u-viewer' } });
    expect(t.assignee_id).toBe('u-viewer');
    const vAssigned = listNotifications(db, { workspaceId: 'ws-default', recipientId: 'u-viewer', todayDay: '2026-12-29', nowIso: '2026-12-29T10:00:00Z' }).notifications.filter((n) => n.kind === 'feedback');
    expect(vAssigned.some((n) => n.title.includes('指派'))).toBe(true);

    // 状态迁移 todo -> review -> blocked：owner u-editor 分别收 review 与 overdue_blocked；status watcher u-1 聚合收 status 动态（feedback）
    transitionTaskInTransaction(db, { taskId: 'nt-task-1', toStatusId: 'review', expectedVersion: 2, actorId: 'u-demo-1', actorPermissions: new Set(), scheme: REVIEW_BLOCKED_SCHEME });
    transitionTaskInTransaction(db, { taskId: 'nt-task-1', toStatusId: 'blocked', expectedVersion: 3, actorId: 'u-demo-1', actorPermissions: new Set(), scheme: REVIEW_BLOCKED_SCHEME });

    const ownerList = listNotifications(db, { workspaceId: 'ws-default', recipientId: 'u-editor', todayDay: '2026-12-29', nowIso: '2026-12-29T10:00:00Z' }).notifications;
    expect(ownerList.some((n) => n.kind === 'review')).toBe(true);
    expect(ownerList.some((n) => n.kind === 'overdue_blocked' && n.dedupeKey.startsWith('blocked:'))).toBe(true);

    const u1Status = listNotifications(db, { workspaceId: 'ws-default', recipientId: 'u-1', todayDay: '2026-12-29', nowIso: '2026-12-29T10:00:00Z' }).notifications.filter((n) => n.dedupeKey.startsWith('status:'));
    expect(u1Status).toHaveLength(1);
    expect(u1Status[0]!.aggregateCount).toBeGreaterThanOrEqual(2);
  });
});

describe('消息中心查询、已读、稍后处理与逾期扫描', () => {
  it('逾期扫描幂等生成且不重置已读；稍后处理隐藏与恢复、批量已读、越权操作 404', () => {
    const { db } = setup(); // nt-task-1 owner/assignee u-editor, due 2026-12-20, status todo
    const opts = { workspaceId: 'ws-default', recipientId: 'u-editor', todayDay: '2026-12-29', nowIso: '2026-12-29T09:00:00Z' };

    const l1 = listNotifications(db, opts);
    expect(l1.notifications.some((n) => n.dedupeKey === 'overdue:nt-task-1' && n.kind === 'overdue_blocked')).toBe(true);
    const counts1 = l1.counts;
    expect(counts1.byCategory.overdue_blocked.total).toBe(1);
    expect(counts1.all.unread).toBe(1);

    // 标记全部已读后再次列表：逾期扫描不重新置未读
    expect(markNotificationsRead(db, { workspaceId: 'ws-default', recipientId: 'u-editor', all: true, nowIso: '2026-12-29T09:30:00Z' })).toBe(1);
    expect(listNotifications(db, { ...opts, nowIso: '2026-12-29T09:40:00Z' }).counts.all.unread).toBe(0);
    expect(() => markNotificationsRead(db, { workspaceId: 'ws-default', recipientId: 'u-editor' })).toThrow(/invalid_read_scope/);

    // 稍后处理 1h -> 默认列表与徽标隐藏；includeSnoozed 可见；未读计数不计入
    const target = listNotifications(db, { ...opts, includeSnoozed: true }).notifications.find((n) => n.dedupeKey === 'overdue:nt-task-1')!;
    updateNotificationAction(db, { id: target.id, recipientId: 'u-editor', action: 'unread', nowIso: '2026-12-29T10:00:00Z' });
    const snoozed = updateNotificationAction(db, { id: target.id, recipientId: 'u-editor', action: 'snooze', snoozePreset: '1h', nowIso: '2026-12-29T10:00:00Z' });
    expect(snoozed.snoozedUntil).toBe('2026-12-29T11:00:00.000Z');

    const hiddenList = listNotifications(db, opts).notifications.filter((n) => n.dedupeKey === 'overdue:nt-task-1');
    expect(hiddenList).toHaveLength(0);
    expect(listNotifications(db, opts).counts.byCategory.overdue_blocked.total).toBe(0);
    expect(listNotifications(db, { ...opts, includeSnoozed: true }).notifications.some((n) => n.id === target.id)).toBe(true);
    expect(listNotifications(db, { ...opts, nowIso: '2026-12-29T11:00:01Z' }).notifications.some((n) => n.id === target.id)).toBe(true); // 到期恢复出现

    // 非法 snooze 时间与他人通知操作
    expect(() => updateNotificationAction(db, { id: target.id, recipientId: 'u-editor', action: 'snooze', snoozedUntil: '2020-01-01T00:00:00Z' })).toThrow(/invalid_snooze_until/);
    expect(() => updateNotificationAction(db, { id: target.id, recipientId: 'u-1', action: 'read' })).toThrow(/Notification not found/);

    // 分类过滤与 unreadOnly
    updateNotificationPreferences(db, { workspaceId: 'ws-default', principalId: 'u-editor', preferences: {} });
    expect(getNotificationPreferences(db, 'ws-default', 'u-editor').mention).toBe(true);
    void createTaskInTransaction;
  });
});
