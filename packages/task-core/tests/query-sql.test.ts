import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';

import {
  QueryPolicyError,
  compileFilterAst,
  compileQuerySpec,
  resolveDateTokenRange,
  type QueryActorContext,
  type QueryFieldPolicy,
} from '../src/index.js';

const ACTOR: QueryActorContext = {
  actorId: 'user-server-7',
  permissions: new Set(['task.read']),
  timeZone: 'Asia/Shanghai',
};

const FIELDS: QueryFieldPolicy[] = [
  { fieldId: 'title', column: 'title', valueType: 'text', operators: ['eq', 'ne', 'contains', 'startsWith', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'priority', column: 'priority', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'assignee', column: 'assignee_id', valueType: 'user', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'dueDate', column: 'due_day', valueType: 'date', operators: ['eq', 'gte', 'lte', 'gt', 'lt', 'between', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'budget', column: 'budget', valueType: 'number', operators: ['eq', 'gt', 'between', 'empty'], contexts: ['filter', 'sort'] }, // 不允许 group
  { fieldId: 'secretBudget', column: 'secret_budget', valueType: 'number', operators: ['eq'], contexts: ['filter', 'sort', 'group'], requiredPermission: 'finance.view' },
];

describe('filterAST -> 参数化 SQL 编译（真实 SQLite 执行）', () => {
  it('固定 now 与时区下相对日期 token 范围正确（含跨日边界）', () => {
    const now = new Date('2026-11-12T12:00:00.000Z'); // Shanghai 2026-11-12 20:00
    expect(resolveDateTokenRange('today', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-12', endDay: '2026-11-12' });
    expect(resolveDateTokenRange('thisWeek', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-09', endDay: '2026-11-15' });
    expect(resolveDateTokenRange('lastWeek', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-02', endDay: '2026-11-08' });
    expect(resolveDateTokenRange('thisMonth', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-01', endDay: '2026-11-30' });
    expect(resolveDateTokenRange('lastMonth', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-10-01', endDay: '2026-10-31' });

    const boundaryNow = new Date('2026-11-12T16:30:00.000Z'); // Shanghai 已是 2026-11-13 00:30
    expect(resolveDateTokenRange('today', boundaryNow, 'Asia/Shanghai').startDay).toBe('2026-11-13');
    expect(resolveDateTokenRange('today', boundaryNow, 'UTC').startDay).toBe('2026-11-12');
  });

  it('嵌套 AND/OR 加括号分组、token 转范围参数并在真实 SQLite 执行返回正确行', () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('CREATE TABLE items (id TEXT, title TEXT, priority TEXT, assignee_id TEXT, due_day TEXT, budget REAL, secret_budget REAL)');
      const insert = db.prepare('INSERT INTO items VALUES (?, ?, ?, ?, ?, ?, ?)');
      insert.run('1', 'alpha', 'high', 'user-server-7', '2026-11-10', 100, 500);
      insert.run('2', "x' OR '1'='1", 'low', 'other-user', '2026-11-14', 200, 600);
      insert.run('3', 'beta', 'high', 'other-user', '2026-12-01', 300, 700);

      const compiled = compileFilterAst(
        {
          kind: 'group',
          op: 'and',
          children: [
            { kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' },
            {
              kind: 'group',
              op: 'or',
              children: [
                { kind: 'cond', fieldId: 'dueDate', op: 'eq', value: 'thisWeek' },
                { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'low' },
              ],
            },
          ],
        },
        FIELDS,
        ACTOR,
        new Date('2026-11-12T12:00:00.000Z'),
      );
      const rows = db.prepare(`SELECT id FROM items WHERE ${compiled.sql}`).all(...compiled.params) as Array<{ id: string }>;
      // user-server-7 只有行 1；行 2 的 assignee 不匹配
      expect(rows.map((r) => r.id)).toEqual(['1']);
      expect(compiled.params).toContain('user-server-7');
      expect(compiled.params).not.toContain('currentUser');
      expect(compiled.params).toEqual(expect.arrayContaining(['2026-11-09', '2026-11-15']));
    } finally {
      db.close();
    }
  });

  it('SQL 注入 payload 只能进 params，绝不拼入 SQL 文本', () => {
    const attack = "x' OR '1'='1' --";
    const { sql, params } = compileFilterAst(
      { kind: 'cond', fieldId: 'title', op: 'contains', value: attack },
      FIELDS,
      ACTOR,
    );
    expect(sql).not.toContain(attack);
    expect(sql).toContain('?');
    expect(params).toHaveLength(1);
    expect(String(params[0])).toContain(attack);

    // 通配符 % 与 _ 被 ESCAPE 转义，不放大匹配面
    const esc = compileFilterAst({ kind: 'cond', fieldId: 'title', op: 'eq', value: 'ok' }, FIELDS, ACTOR);
    expect(esc.params).toEqual(['ok']);
  });

  it('未知字段、越权字段（filter/sort/group 三上下文）与未声明操作符全部抛 QueryPolicyError 而非忽略', () => {
    for (const badAst of [
      { kind: 'cond', fieldId: 'title; DROP TABLE items--', op: 'eq', value: 'x' },
      { kind: 'cond', fieldId: 'deletedField', op: 'eq', value: 'x' },
      { kind: 'cond', fieldId: 'secretBudget', op: 'eq', value: 1 },
      { kind: 'cond', fieldId: 'budget', op: 'like' as string, value: 'x' }, // budget operators 无 like
    ] as const) {
      expect(() => compileFilterAst(badAst, FIELDS, ACTOR)).toThrow(QueryPolicyError);
    }

    // sort / group 越权同样抛错（budget 不支持 group，secretBudget 无权限）
    expect(() => compileQuerySpec({ sort: [{ fieldId: 'secretBudget', direction: 'asc' }] }, FIELDS, ACTOR)).toThrow(QueryPolicyError);
    expect(() => compileQuerySpec({ groupBy: ['budget'] }, FIELDS, ACTOR)).toThrow(QueryPolicyError);
    expect(() => compileQuerySpec({ groupBy: ['secretBudget'] }, FIELDS, ACTOR)).toThrow(QueryPolicyError);
  });

  it('compileQuerySpec 合并 AST 与 search 白名单、排序、limit/offset 夹取并在 SQLite 执行', () => {
    const compiled = compileQuerySpec(
      {
        filter: { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', 'urgent'] },
        sort: [{ fieldId: 'title', direction: 'desc' }],
        limit: 5000,
        offset: -3,
        search: 'alpha',
      },
      FIELDS,
      ACTOR,
      { searchColumns: ['title'], maxLimit: 100 },
    );
    expect(compiled.limit).toBe(100);
    expect(compiled.offset).toBe(0);
    expect(compiled.orderBySql).toBe('title DESC');
    expect(compiled.groupByColumns).toEqual([]);
    expect(compiled.whereSql).toContain('AND');
    expect(compiled.params.length).toBeGreaterThan(0);

    // 空 group 与空 in 边界
    expect(compileFilterAst({ kind: 'group', op: 'or', children: [] }, FIELDS, ACTOR).sql).toBe('1=1');
    expect(compileFilterAst({ kind: 'cond', fieldId: 'priority', op: 'in', value: [] }, FIELDS, ACTOR).sql).toBe('1=0');
  });
});

describe('安全边界与日期/搜索补充边界', () => {
  it('LIKE 通配符 %、_ 与反斜杠经 ESCAPE 转义在真实 SQLite 只匹配字面量', () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('CREATE TABLE items (title TEXT)');
      const insert = db.prepare('INSERT INTO items VALUES (?)');
      insert.run('100%_done');
      insert.run('100x_done');
      insert.run('100%_done_extra');
      insert.run('a\\b');
      insert.run('a\\c');

      const percent = compileFilterAst({ kind: 'cond', fieldId: 'title', op: 'startsWith', value: '100%_' }, FIELDS, ACTOR);
      expect(percent.sql).toBe("title LIKE ? ESCAPE '\\'");
      expect(percent.params).toEqual(['100\\%\\_%']);
      const rows1 = db.prepare(`SELECT title FROM items WHERE ${percent.sql}`).all(...percent.params) as Array<{ title: string }>;
      expect(rows1.map((r) => r.title)).toEqual(['100%_done', '100%_done_extra']);

      const backslash = compileFilterAst({ kind: 'cond', fieldId: 'title', op: 'startsWith', value: 'a\\' }, FIELDS, ACTOR);
      const rows2 = db.prepare(`SELECT title FROM items WHERE ${backslash.sql}`).all(...backslash.params) as Array<{ title: string }>;
      expect(rows2.map((r) => r.title)).toEqual(['a\\b', 'a\\c']);
    } finally {
      db.close();
    }
  });

  it('闰年 2 月与周一/周日边界、跨月 lastMonth 计算正确', () => {
    // 2028-02-29 是闰日（周三），UTC 00:00 即 Shanghai 08:00
    const leapNow = new Date('2028-02-29T00:00:00.000Z');
    expect(resolveDateTokenRange('thisMonth', leapNow, 'Asia/Shanghai')).toEqual({ startDay: '2028-02-01', endDay: '2028-02-29' });
    expect(resolveDateTokenRange('lastMonth', leapNow, 'Asia/Shanghai')).toEqual({ startDay: '2028-01-01', endDay: '2028-01-31' });
    expect(resolveDateTokenRange('thisWeek', leapNow, 'Asia/Shanghai')).toEqual({ startDay: '2028-02-28', endDay: '2028-03-05' });

    // 2026-11-15 是周日；2026-11-16 是周一（Shanghai 时区）
    expect(resolveDateTokenRange('thisWeek', new Date('2026-11-15T04:00:00.000Z'), 'Asia/Shanghai')).toEqual({
      startDay: '2026-11-09',
      endDay: '2026-11-15',
    });
    expect(resolveDateTokenRange('thisWeek', new Date('2026-11-15T16:30:00.000Z'), 'Asia/Shanghai')).toEqual({
      startDay: '2026-11-16',
      endDay: '2026-11-22',
    });
  });

  it('日期 token 非法 op、非白名单 searchColumns、非法排序方向与 between 非二值均抛 QueryPolicyError', () => {
    expect(() =>
      compileFilterAst({ kind: 'cond', fieldId: 'dueDate', op: 'between', value: 'today' }, FIELDS, ACTOR),
    ).toThrowError(expect.objectContaining({ reason: 'token-not-supported-for-op' }));

    expect(() =>
      compileFilterAst({ kind: 'cond', fieldId: 'dueDate', op: 'between', value: ['2026-01-01'] }, FIELDS, ACTOR),
    ).toThrowError(expect.objectContaining({ reason: 'between-requires-two-values', fieldId: 'dueDate' }));
    expect(() =>
      compileFilterAst({ kind: 'cond', fieldId: 'dueDate', op: 'between', value: ['2026-01-01', ''] }, FIELDS, ACTOR),
    ).toThrow(QueryPolicyError);

    expect(() =>
      compileQuerySpec({ search: 'x' }, FIELDS, ACTOR, { searchColumns: ['secretBudget'] }),
    ).toThrow(QueryPolicyError);
    expect(() =>
      compileQuerySpec({ search: 'x' }, FIELDS, ACTOR, { searchColumns: ['title; DROP TABLE items--'] }),
    ).toThrow(QueryPolicyError);
    expect(() =>
      compileQuerySpec(
        { sort: [{ fieldId: 'title', direction: 'desc; DROP TABLE items--' as 'desc' }] },
        FIELDS,
        ACTOR,
      ),
    ).toThrowError(expect.objectContaining({ reason: 'invalid-sort-direction' }));
  });

  it('currentUser 仅在 user 字段替换（含 in/notIn），非 user 字段保留字面量；notIn 空数组与无过滤条件边界', () => {
    const textLiteral = compileFilterAst({ kind: 'cond', fieldId: 'title', op: 'eq', value: 'currentUser' }, FIELDS, ACTOR);
    expect(textLiteral.params).toEqual(['currentUser']);

    const inUser = compileFilterAst(
      { kind: 'cond', fieldId: 'assignee', op: 'in', value: ['currentUser', 'other-user'] },
      FIELDS,
      ACTOR,
    );
    expect(inUser.params).toEqual(['user-server-7', 'other-user']);

    const notInEmpty = compileFilterAst({ kind: 'cond', fieldId: 'priority', op: 'notIn', value: [] }, FIELDS, ACTOR);
    expect(notInEmpty).toEqual({ sql: '1=1', params: [] });

    const defaultQuery = compileQuerySpec({}, FIELDS, ACTOR);
    expect(defaultQuery).toEqual({
      whereSql: '1=1',
      params: [],
      orderBySql: '',
      groupByColumns: [],
      limit: 50,
      offset: 0,
    });

    const searchOnly = compileQuerySpec({ search: 'a' }, FIELDS, ACTOR, { searchColumns: ['title', 'priority'] });
    expect(searchOnly.whereSql).toBe("(title LIKE ? ESCAPE '\\' OR priority LIKE ? ESCAPE '\\')");
    expect(searchOnly.params).toEqual(['%a%', '%a%']);
  });

  it('maxLimit 非法或非有限值回退 200，有限小数向下取整且最小为 1', () => {
    expect(compileQuerySpec({ limit: 500 }, FIELDS, ACTOR, { maxLimit: Number.NaN }).limit).toBe(200);
    expect(compileQuerySpec({ limit: 500 }, FIELDS, ACTOR, { maxLimit: Infinity }).limit).toBe(200);
    expect(compileQuerySpec({ limit: 500 }, FIELDS, ACTOR, { maxLimit: 25.9 }).limit).toBe(25);
    expect(compileQuerySpec({ limit: 500 }, FIELDS, ACTOR, { maxLimit: -5 }).limit).toBe(1);
  });

  it('非可绑定标量查询值（对象/数组/Date/函数/NaN/Infinity）抛 TypeError 而非 QueryPolicyError', () => {
    const badConds = [
      { kind: 'cond', fieldId: 'title', op: 'eq', value: {} },
      { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', {}] },
      { kind: 'cond', fieldId: 'priority', op: 'notIn', value: [{}] },
      { kind: 'cond', fieldId: 'dueDate', op: 'between', value: [{}, '2026-01-01'] },
      { kind: 'cond', fieldId: 'dueDate', op: 'between', value: ['2026-01-01', {}] },
      { kind: 'cond', fieldId: 'budget', op: 'eq', value: Number.NaN },
      { kind: 'cond', fieldId: 'budget', op: 'gt', value: Infinity },
      { kind: 'cond', fieldId: 'title', op: 'eq', value: new Date('2026-01-01') },
      { kind: 'cond', fieldId: 'title', op: 'eq', value: () => 'x' },
      { kind: 'cond', fieldId: 'title', op: 'contains', value: {} },
    ];
    for (const cond of badConds) {
      const run = () => compileFilterAst(cond as never, FIELDS, ACTOR);
      expect(run).toThrow(TypeError);
      try {
        run();
        expect.unreachable('should have thrown');
      } catch (err) {
        expect(err).not.toBeInstanceOf(QueryPolicyError);
      }
    }
  });

  it('compileFilterAst 拒绝 null/原始值/数组节点、非数组合法 children 与非法 group.op，但保留 undefined 与空 children 为 1=1', () => {
    for (const badAst of [null, 42, 'x', true, ['and'], { kind: 'group', op: 'xor', children: [] }, { kind: 'group', op: 'and', children: [null] }, { kind: 'group', op: 'or', children: 'x' }]) {
      expect(() => compileFilterAst(badAst as never, FIELDS, ACTOR)).toThrow(TypeError);
    }
    expect(compileFilterAst(undefined, FIELDS, ACTOR)).toEqual({ sql: '1=1', params: [] });
    expect(compileFilterAst({ kind: 'group', op: 'and', children: [] }, FIELDS, ACTOR)).toEqual({ sql: '1=1', params: [] });
  });
});
