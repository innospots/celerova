import { describe, expect, it } from 'vitest';

import {
  buildCreateCustomData,
  draftToFieldPayload,
  fieldApiToDraft,
  fieldApiToView,
  fieldsForTaskType,
  type FieldApiRecord,
} from '../src/frontend/field-dictionary-utils';

const enumField: FieldApiRecord = {
  fieldId: 'fld_env',
  key: 'env',
  label: '部署环境',
  valueType: 'enum',
  cardinality: 'single',
  lifecycle: 'active',
  settings: { unit: '套' },
  capabilities: { filter: true, sort: false, group: true },
  options: [
    { value: 'prod', label: '生产', active: true },
    { value: 'legacy', label: '旧环境', active: false },
  ],
};

const textField: FieldApiRecord = {
  fieldId: 'fld_note', key: 'note', label: '备注', valueType: 'text', cardinality: 'single', lifecycle: 'active',
};
const multiField: FieldApiRecord = {
  fieldId: 'fld_tags', key: 'tags', label: '标签', valueType: 'enum', cardinality: 'multiple', lifecycle: 'archived',
  options: [{ value: 'a', label: 'A', active: true }],
};

describe('字段字典 UI 映射工具', () => {
  it('fieldApiToView / fieldApiToDraft 保留 option active 标记与 capabilities 默认值', () => {
    const view = fieldApiToView(enumField);
    expect(view).toMatchObject({ fieldId: 'fld_env', label: '部署环境', valueType: 'enum', cardinality: 'single' });
    expect(view.options).toEqual([
      { value: 'prod', label: '生产', colorToken: undefined, active: true },
      { value: 'legacy', label: '旧环境', colorToken: undefined, active: false },
    ]);

    const draft = fieldApiToDraft(enumField);
    expect(draft).toMatchObject({ fieldId: 'fld_env', name: '部署环境', valueType: 'enum', cardinality: 'single' });
    expect(draft.capabilities).toEqual({ filter: true, sort: false, group: true, aggregate: false, navigation: false });
    expect(draft.options).toEqual([
      { value: 'prod', label: '生产', colorToken: undefined, active: true },
      { value: 'legacy', label: '旧环境', colorToken: undefined, active: false },
    ]);
    expect(fieldApiToDraft(textField).options).toBeUndefined();
  });

  it('draftToFieldPayload 输出后端期望结构，选项带 order 与 active', () => {
    const payload = draftToFieldPayload({
      fieldId: 'fld_x', name: '新字段', valueType: 'enum', cardinality: 'multiple',
      capabilities: { filter: true, sort: true, group: false, aggregate: false, navigation: true },
      options: [{ value: 'a', label: '甲', active: false }, { value: 'b', label: '乙', active: true }],
    });
    expect(payload).toEqual({
      name: '新字段', description: '', valueType: 'enum', cardinality: 'multiple',
      capabilities: { filter: true, sort: true, group: false, aggregate: false, navigation: true },
      options: [
        { value: 'a', label: '甲', colorToken: null, active: false, order: 10 },
        { value: 'b', label: '乙', colorToken: null, active: true, order: 20 },
      ],
    });
  });

  it('fieldsForTaskType 按绑定过滤与排序；无绑定返回全部 active 字段', () => {
    const fields = [textField, enumField, multiField];
    expect(fieldsForTaskType(fields, undefined).map((x) => x.field.fieldId)).toEqual(['fld_note', 'fld_env']);
    expect(fieldsForTaskType(fields, []).map((x) => x.field.fieldId)).toEqual(['fld_note', 'fld_env']);

    const bound = fieldsForTaskType(fields, [
      { fieldId: 'fld_env', required: true, sortOrder: 20 },
      { fieldId: 'fld_tags', required: false, sortOrder: 30 }, // 已归档字段跳过
      { fieldId: 'fld_missing', required: false },
    ]);
    expect(bound).toEqual([{ field: enumField, required: true }]);
  });

  it('buildCreateCustomData 剔除空值但保留 false 与 0', () => {
    expect(buildCreateCustomData({ a: '', b: undefined, c: null, d: [], e: false, f: 0, g: 'ok', h: ['x'] })).toEqual({
      e: false, f: 0, g: 'ok', h: ['x'],
    });
  });
});
