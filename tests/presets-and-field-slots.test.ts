import { describe, expect, it, vi } from 'vitest';

import schemesJson from '../presets/status-schemes.json';
import typesJson from '../presets/task-types.json';
import {
  ALLOWED_TASK_CATEGORIES,
  REQUIRED_PRESET_TYPE_IDS,
  TASK_DETAIL_SLOTS,
  contributionsForSlot,
  fieldDefinitionToMetaInputProps,
  filterVisibleFields,
  validatePresetBundle,
  type FieldDefinitionView,
} from '../packages/task-core/src/index.js';

describe('FieldDefinition -> MetaFieldInput 适配', () => {
  const fd: FieldDefinitionView = {
    fieldId: 'priorityTag',
    label: 'Priority tag',
    valueType: 'enum',
    cardinality: 'multiple',
    unit: undefined,
    options: [
      { value: 'p0', label: 'P0', colorToken: 'red', active: true },
      { value: 'p9', label: 'Old P9', colorToken: 'gray', active: false },
    ],
    emptyLabel: 'Unset priority',
  };

  it('保留 active:false 历史停用选项供回显，并传递 emptyLabel/colorToken', () => {
    const onChange = vi.fn();
    const props = fieldDefinitionToMetaInputProps(fd, ['p9'], onChange);
    expect(props.valueType).toBe('enum');
    expect(props.cardinality).toBe('multiple');
    expect(props.value).toEqual(['p9']);
    expect(props.emptyLabel).toBe('Unset priority');
    expect(props.options).toHaveLength(2);
    expect(props.options?.[1]).toEqual({ value: 'p9', label: 'Old P9', colorToken: 'gray', active: false });
    props.onChange?.(['p0']);
    expect(onChange).toHaveBeenCalledWith(['p0']);
  });

  it('filterVisibleFields 剔除无权限字段', () => {
    const fields = [
      { fieldId: 'a', label: 'A', valueType: 'text' as const },
      { fieldId: 'secret', label: 'S', valueType: 'text' as const },
    ];
    expect(filterVisibleFields(fields, (id) => id !== 'secret').map((f) => f.fieldId)).toEqual(['a']);
  });
});

describe('SlotOutlet 插槽适配与白名单', () => {
  it('只放行 7 个固定详情插槽，未授权插槽返回 null', () => {
    expect(TASK_DETAIL_SLOTS).toEqual([
      'detail.main.afterDescription',
      'detail.main.beforeArtifacts',
      'detail.sidebar.afterProperties',
      'detail.tabs',
      'detail.actions',
      'detail.right',
      'dialog.registry',
    ]);
    const list = [{ componentId: 'ext.note', order: 2, readOnly: true }];
    for (const slot of TASK_DETAIL_SLOTS) {
      expect(contributionsForSlot(slot, list)).toEqual(list);
    }
    expect(contributionsForSlot('detail.main.internalState', list)).toBeNull();
    expect(contributionsForSlot('', list)).toBeNull();
  });
});

describe('6 套预设种子 JSON 校验', () => {
  it('6 种任务类型齐全，7 个状态类别均被覆盖且各方案图拓扑合法', () => {
    const res = validatePresetBundle({ schemes: schemesJson.schemes, types: typesJson.types });
    expect(res.errors).toEqual([]);
    expect(res.valid).toBe(true);

    const typeIds = new Set(typesJson.types.map((t) => t.id));
    for (const id of REQUIRED_PRESET_TYPE_IDS) expect(typeIds.has(id)).toBe(true);

    const cats = new Set<string>();
    for (const s of schemesJson.schemes) for (const st of s.statuses) cats.add(st.category);
    for (const c of ALLOWED_TASK_CATEGORIES) expect(cats.has(c)).toBe(true);
  });

  it('非法类别、不可达状态或无出口非终结状态被校验器拒绝', () => {
    const badCat = structuredClone({ schemes: schemesJson.schemes, types: typesJson.types });
    badCat.schemes[0]!.statuses[0]!.category = 'not-a-category';
    expect(validatePresetBundle(badCat).valid).toBe(false);

    const badGraph = structuredClone({ schemes: schemesJson.schemes, types: typesJson.types });
    badGraph.schemes[0]!.transitions = [];
    const r = validatePresetBundle(badGraph);
    expect(r.valid).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('statuses/transitions 含 null、非对象元素或非数组 transitions 时返回结构化错误而不抛异常', () => {
    const mutations: Array<(b: { schemes: unknown[]; types: unknown[] }) => void> = [
      (b) => { (b.schemes[0] as Record<string, unknown>).statuses = [null]; },
      (b) => { (b.schemes[0] as Record<string, unknown>).transitions = [null]; },
      (b) => { (b.schemes[0] as Record<string, unknown>).transitions = {}; },
      (b) => { (b.schemes[0] as Record<string, unknown>).statuses = [null, { id: 'ok', category: 'todo' }]; (b.schemes[0] as Record<string, unknown>).transitions = [{ from: 1, to: 'ok' }, null]; },
    ];
    for (const mutate of mutations) {
      const bundle = structuredClone({ schemes: schemesJson.schemes, types: typesJson.types }) as { schemes: unknown[]; types: unknown[] };
      mutate(bundle);
      const res = validatePresetBundle(bundle);
      expect(res.valid).toBe(false);
      expect(Array.isArray(res.errors)).toBe(true);
      expect(res.errors.length).toBeGreaterThan(0);
    }
  });
});
