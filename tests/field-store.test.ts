import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';
import {
  buildCustomQueryFieldPolicies,
  canManageFieldDictionary,
  createFieldDefinition,
  fieldToApi,
  getFieldDefinition,
  getTypeFieldBindings,
  listFieldDefinitions,
  setTypeFieldBindings,
  updateFieldDefinition,
  validateCustomDataForTask,
} from '../src/modules/store/field-store';
import { createTaskInTransaction, updateTaskInTransaction } from '../src/modules/store/task-store';
import { DEFAULT_SCHEME } from '../src/modules/server/presets';
import { compileQuerySpec } from '@celerova/task-core';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  return db;
}

const productLineOptions = [
  { value: 'alpha', label: 'Alpha', order: 10 },
  { value: 'beta', label: 'Beta', order: 20 },
  { value: 'infra', label: '基础设施', order: 30 },
];

describe('字段字典定义与枚举选项', () => {
  it('创建单选枚举字段、API 输出与类型/标签更新，valueType 与 key 锁定', () => {
    const db = setup();
    expect(canManageFieldDictionary(db, 'ws-default', 'u-demo-1')).toBe(true);
    expect(canManageFieldDictionary(db, 'ws-default', 'u-1')).toBe(true);
    expect(canManageFieldDictionary(db, 'ws-default', 'ghost')).toBe(false);

    const rec = createFieldDefinition(db, {
      workspaceId: 'ws-default',
      actorId: 'u-demo-1',
      fieldId: 'fld_product_line',
      key: 'productLine',
      label: '产品线',
      valueType: 'enum',
      options: productLineOptions,
      capabilities: { filter: true, sort: true, group: true },
    });
    expect(rec.version).toBe(1);
    expect(rec.valueType).toBe('enum');

    const api = fieldToApi(getFieldDefinition(db, 'ws-default', 'fld_product_line')!);
    expect(api).toMatchObject({ fieldId: 'fld_product_line', key: 'productLine', name: '产品线', label: '产品线', valueType: 'enum' });
    const opts = api.options as Array<{ optionId: string; value: string; active: boolean; sortOrder: number }>;
    expect(opts).toHaveLength(3);
    expect(opts[0]).toMatchObject({ value: 'alpha', active: true, sortOrder: 10 });
    expect(typeof opts[0]!.optionId).toBe('string');
    const alphaOptionId = opts[0]!.optionId;

    expect(() =>
      updateFieldDefinition(db, {
        workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_product_line', valueType: 'text',
      }),
    ).toThrow(/field_value_type_locked/);
    expect(() =>
      updateFieldDefinition(db, {
        workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_product_line', key: 'otherKey',
      }),
    ).toThrow(/field_key_locked/);

    const updated = updateFieldDefinition(db, {
      workspaceId: 'ws-default',
      actorId: 'u-demo-1',
      fieldId: 'fld_product_line',
      label: '所属产品线',
      options: [
        { value: 'alpha', label: 'Alpha 业务线', colorToken: 'blue' },
        { value: 'legacy', label: '已停用选项', active: false },
      ],
    });
    expect(updated.label).toBe('所属产品线');
    expect(updated.version).toBe(2);

    const afterOpts = getFieldDefinition(db, 'ws-default', 'fld_product_line')!.options;
    const alpha = afterOpts.find((o) => o.value === 'alpha')!;
    expect(alpha.id).toBe(alphaOptionId); // optionId 稳定
    expect(alpha.label).toBe('Alpha 业务线');
    expect(alpha.active).toBe(true);
    expect(afterOpts.find((o) => o.value === 'legacy')!.active).toBe(false);

    expect(listFieldDefinitions(db, 'ws-default')).toHaveLength(1);
    updateFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_product_line', lifecycle: 'archived' });
    expect(listFieldDefinitions(db, 'ws-default')).toHaveLength(0);
    expect(listFieldDefinitions(db, 'ws-default', { includeArchived: true })).toHaveLength(1);

    expect(() =>
      createFieldDefinition(db, {
        workspaceId: 'ws-default', actorId: 'u-demo-1', key: 'productLine', label: '重复key', valueType: 'text',
      }),
    ).toThrow(/field_already_exists|field_key/);
    expect(() =>
      createFieldDefinition(db, {
        workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: "bad'id", label: 'X', valueType: 'text',
      }),
    ).toThrow(/invalid_field_id/);
    expect(() =>
      createFieldDefinition(db, {
        workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_empty_enum', label: '空枚举', valueType: 'enum',
      }),
    ).toThrow(/enum_options_required/);
  });

  it('值校验：未知字段、枚举有效性、停用枚举保留历史值、多值去重与类型约束', () => {
    const db = setup();
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_product_line', label: '产品线', valueType: 'enum', options: productLineOptions,
    });
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_tags', label: '标签', valueType: 'text', cardinality: 'multiple',
    });
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_score', label: '分数', valueType: 'number', settings: { min: 0, max: 100 },
    });
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_owner_bot', label: '负责人引用', valueType: 'user',
    });

    expect(() =>
      validateCustomDataForTask(db, { workspaceId: 'ws-default', typeId: 'Task', customData: { unregistered: 'x' }, isCreate: true }),
    ).toThrow(/unknown_field:unregistered/);
    expect(() =>
      validateCustomDataForTask(db, { workspaceId: 'ws-default', typeId: 'Task', customData: { fld_product_line: 'gamma' }, isCreate: true }),
    ).toThrow(/invalid_field_option/);
    expect(() =>
      validateCustomDataForTask(db, { workspaceId: 'ws-default', typeId: 'Task', customData: { fld_score: 120 }, isCreate: true }),
    ).toThrow(/invalid_field_value/);
    expect(() =>
      validateCustomDataForTask(db, { workspaceId: 'ws-default', typeId: 'Task', customData: { fld_owner_bot: 'not-a-member' }, isCreate: true }),
    ).toThrow(/invalid_field_user/);

    const normalized = validateCustomDataForTask(db, {
      workspaceId: 'ws-default',
      typeId: 'Task',
      customData: { fld_product_line: 'alpha', fld_tags: ['a', 'b', 'a'], fld_score: 88, fld_owner_bot: 'u-1' },
      isCreate: true,
    });
    expect(normalized).toEqual({ fld_product_line: 'alpha', fld_tags: ['a', 'b'], fld_score: 88, fld_owner_bot: 'u-1' });

    updateFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_product_line',
      options: [{ value: 'alpha', label: 'Alpha', active: false }, ...productLineOptions.slice(1)],
    });
    // 新赋值给已停用的 alpha -> 拒绝
    expect(() =>
      validateCustomDataForTask(db, { workspaceId: 'ws-default', typeId: 'Task', customData: { fld_product_line: 'alpha' }, isCreate: true }),
    ).toThrow(/inactive_field_option/);
    // 任务已有 alpha，无关字段更新时保留 alpha -> 允许
    const preserved = validateCustomDataForTask(db, {
      workspaceId: 'ws-default', typeId: 'Task', customData: { fld_score: 90 },
      existingData: { fld_product_line: 'alpha' }, isCreate: false,
    });
    expect(preserved).toEqual({ fld_product_line: 'alpha', fld_score: 90 });
  });

  it('TypeField 绑定：限制类型可用字段、默认值与必填校验', () => {
    const db = setup();
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_severity', label: '严重度', valueType: 'text', defaultValue: 'minor',
    });
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_env', label: '环境', valueType: 'enum',
      options: [{ value: 'prod', label: '生产' }, { value: 'staging', label: '预发' }],
    });

    setTypeFieldBindings(db, {
      workspaceId: 'ws-default', typeId: 'Bug', actorId: 'u-demo-1',
      bindings: [{ fieldId: 'fld_env', required: true, sortOrder: 1 }, { fieldId: 'fld_severity', sortOrder: 2 }],
    });
    expect(getTypeFieldBindings(db, 'ws-default', 'Bug').map((b) => b.fieldId)).toEqual(['fld_env', 'fld_severity']);

    // Bug 已有绑定，未绑定的 fld_score 或未知字段均拒绝
    createFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_other', label: '其他', valueType: 'text' });
    expect(() =>
      validateCustomDataForTask(db, { workspaceId: 'ws-default', typeId: 'Bug', customData: { fld_other: 'x' }, isCreate: true }),
    ).toThrow(/field_not_bound_to_type:fld_other/);
    // 必填 fld_env 缺失
    expect(() =>
      validateCustomDataForTask(db, { workspaceId: 'ws-default', typeId: 'Bug', customData: {}, isCreate: true }),
    ).toThrow(/required_field_missing:fld_env/);
    // 默认值 fld_severity='minor' 自动填充
    const filled = validateCustomDataForTask(db, {
      workspaceId: 'ws-default', typeId: 'Bug', customData: { fld_env: 'prod' }, isCreate: true,
    });
    expect(filled).toEqual({ fld_env: 'prod', fld_severity: 'minor' });

    // Task 类型未配置任何绑定 -> 允许任意 active 字典字段
    const taskVal = validateCustomDataForTask(db, {
      workspaceId: 'ws-default', typeId: 'Task', customData: { fld_other: 'ok' }, isCreate: true,
    });
    expect(taskVal).toEqual({ fld_other: 'ok', fld_severity: 'minor' });

    expect(() =>
      setTypeFieldBindings(db, {
        workspaceId: 'ws-default', typeId: 'Bug', actorId: 'u-demo-1',
        bindings: [{ fieldId: 'fld_missing' }],
      }),
    ).toThrow(/Field not found/);
  });

  it('任务写入集成：多值索引行、动态查询策略过滤与分组', () => {
    const db = setup();
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_product_line', label: '产品线', valueType: 'enum', options: productLineOptions,
      capabilities: { filter: true, group: true, sort: true },
    });
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_tags', label: '标签', valueType: 'text', cardinality: 'multiple',
      capabilities: { filter: false, group: false, sort: false },
    });

    const a = createTaskInTransaction(db, {
      workspaceId: 'ws-default', projectId: 'proj-default', typeId: 'Task', title: 'A', actorId: 'u-demo-1', scheme: DEFAULT_SCHEME,
      data: { fld_product_line: 'alpha', fld_tags: ['x', 'y'] },
    }).row;
    createTaskInTransaction(db, {
      workspaceId: 'ws-default', projectId: 'proj-default', typeId: 'Task', title: 'B', actorId: 'u-demo-1', scheme: DEFAULT_SCHEME,
      data: { fld_product_line: 'beta' },
    });

    expect((db.prepare("SELECT COUNT(*) AS c FROM task_field_value_index WHERE task_id = ? AND field_id = 'fld_tags'").get(a.id) as { c: number }).c).toBe(2);

    updateTaskInTransaction(db, {
      taskId: a.id, expectedVersion: 1, actorId: 'u-demo-1',
      patch: { data: { fld_tags: ['y', 'z'], fld_product_line: null } },
    });
    const tagRows = db.prepare("SELECT value_text FROM task_field_value_index WHERE task_id = ? AND field_id = 'fld_tags' ORDER BY value_text").all(a.id) as Array<{ value_text: string }>;
    expect(tagRows.map((r) => r.value_text)).toEqual(['y', 'z']);

    const policies = buildCustomQueryFieldPolicies(db, 'ws-default');
    const productPolicy = policies.find((p) => p.fieldId === 'fld_product_line')!;
    expect(productPolicy.contexts).toEqual(expect.arrayContaining(['filter', 'sort', 'group']));
    const tagPolicy = policies.find((p) => p.fieldId === 'fld_tags');
    expect(tagPolicy).toBeUndefined(); // 多值字段本期不生成标量分组/排序策略

    const compiled = compileQuerySpec(
      { filter: { kind: 'cond', fieldId: 'fld_product_line', op: 'eq', value: 'beta' } },
      policies,
      { actorId: 'u-demo-1', permissions: new Set(), timeZone: 'Asia/Shanghai' },
    );
    const rows = db.prepare(`SELECT id FROM task WHERE ${compiled.whereSql}`).all(...compiled.params) as Array<{ id: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(a.id);

    const grouped = compileQuerySpec({ groupBy: ['fld_product_line'] }, policies, { actorId: 'u-demo-1', permissions: new Set(), timeZone: 'Asia/Shanghai' });
    expect(grouped.groupByColumns).toHaveLength(1);
  });
});
