// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { TaskFieldsSettings } from '../src/frontend/components/TaskFieldsSettings';

const initialFields = [
  {
    fieldId: 'fld_env', key: 'env', label: '部署环境', valueType: 'enum', cardinality: 'single', lifecycle: 'active', version: 1,
    capabilities: { filter: true, sort: true, group: true },
    options: [{ value: 'prod', label: '生产', active: true }, { value: 'staging', label: '预发', active: true }],
  },
  {
    fieldId: 'fld_note', key: 'note', label: '备注', valueType: 'text', cardinality: 'single', lifecycle: 'active', version: 1,
  },
  {
    fieldId: 'fld_old', key: 'old', label: '旧属性', valueType: 'text', cardinality: 'single', lifecycle: 'archived', version: 2,
  },
];

interface RecordedCall { url: string; method: string; body?: Record<string, unknown> }

function makeFetcher(overrides?: { fields?: typeof initialFields }) {
  const calls: RecordedCall[] = [];
  let fields = overrides?.fields ?? initialFields.map((f) => ({ ...f }));
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (url.startsWith('/api/v1/labels') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ labels: [] }) } as Response;
    }
    if (url.startsWith('/api/v1/fields?') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ fields }) } as Response;
    }
    if (url === '/api/v1/fields' && method === 'POST') {
      const created = { fieldId: body?.fieldId, key: body?.key, label: body?.name, version: 1, lifecycle: 'active', ...body } as (typeof initialFields)[number];
      fields = [...fields, created];
      return { ok: true, status: 201, json: async () => ({ field: created }) } as Response;
    }
    if (url.startsWith('/api/v1/fields/') && method === 'PATCH') {
      const id = url.split('/').pop()!;
      fields = fields.map((f) => (f.fieldId === id ? ({ ...f, ...body, label: (body?.name as string) ?? f.label, version: f.version + 1 } as typeof f) : f));
      return { ok: true, status: 200, json: async () => ({ field: fields.find((f) => f.fieldId === id) }) } as Response;
    }
    if (url.startsWith('/api/v1/task-types/') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ typeId: 'Task', bindings: [] }) } as Response;
    }
    if (url.startsWith('/api/v1/task-types/') && method === 'PUT') {
      return { ok: true, status: 200, json: async () => ({ typeId: 'Bug', bindings: (body?.bindings as unknown[]) ?? [] }) } as Response;
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  });
  return { fetcher, calls };
}

afterEach(() => {
  cleanup();
  toastManager.close();
});

describe('TaskFieldsSettings 字段字典设置页组件', () => {
  it('加载字段列表（含归档）、快捷类型新建属性并 POST 保存后刷新', async () => {
    const { fetcher, calls } = makeFetcher();
    render(<><Toaster /><TaskFieldsSettings fetcher={fetcher} /></>);

    await screen.findAllByText('部署环境');
    expect(screen.getByText('旧属性')).toBeTruthy();
    const oldRow = document.querySelector('[data-field-row="fld_old"]') as HTMLElement;
    expect(oldRow.classList.contains('field-dict-card')).toBe(true);
    expect(oldRow.parentElement?.classList.contains('field-dict-grid')).toBe(true);
    expect(within(oldRow).getByRole('button', { name: '恢复' })).toBeTruthy();

    fireEvent.click((document.querySelector('[data-quick-type="enum-single"]') as HTMLElement).querySelector('button')!);
    const editor = await screen.findByTestId('field-draft-editor');
    expect(editor.closest('[data-slot="dialog-content"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="task-fields-settings"] [data-testid="field-draft-editor"]')).toBeNull();
    expect(document.getElementById('field-value-type-select')?.textContent).toContain('enum');
    expect(editor.querySelector('select')).toBeNull();
    expect(editor.querySelectorAll('input:not([data-slot]):not([aria-hidden="true"]), select, button:not([data-slot])')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('field-name'), { target: { value: '产品线' } });
    fireEvent.change(screen.getByLabelText('field-key'), { target: { value: 'productLine' } });

    const saveBtn = document.querySelector('[data-save-field-definition] button') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(saveBtn);

    await screen.findByText('属性已保存');
    const post = calls.find((c) => c.method === 'POST' && c.url === '/api/v1/fields');
    expect(post).toBeTruthy();
    expect(post!.body).toMatchObject({ name: '产品线', key: 'productLine', valueType: 'enum', cardinality: 'single' });
    expect((post!.body!.options as unknown[]).length).toBe(2);
    await waitFor(() => expect(screen.queryByTestId('field-draft-editor')).toBeNull());
    expect(calls.filter((c) => c.url.startsWith('/api/v1/fields?')).length).toBeGreaterThanOrEqual(2);
  });

  it('编辑已有字段锁定 valueType 并走 PATCH；归档切换调用 lifecycle PATCH', async () => {
    const { fetcher, calls } = makeFetcher();
    render(<><Toaster /><TaskFieldsSettings fetcher={fetcher} /></>);
    await screen.findAllByText('部署环境');

    const envRow = document.querySelector('[data-field-row="fld_env"]') as HTMLElement;
    const hoverTrigger = envRow.querySelector('[data-slot="hover-card-trigger-wrap"]') as HTMLElement;
    expect(hoverTrigger).toBeTruthy();
    fireEvent.mouseEnter(hoverTrigger);
    fireEvent.mouseOver(hoverTrigger);
    const hoverCard = await screen.findByTestId('field-hover-card-fld_env', undefined, { timeout: 2000 });
    expect(hoverCard.textContent).toContain('生产');
    expect(hoverCard.textContent).toContain('预发');
    fireEvent.mouseLeave(hoverTrigger);
    fireEvent.click(within(envRow).getByRole('button', { name: '编辑' }));
    expect(document.querySelector('[data-type-locked="true"]')).toBeTruthy();
    expect(screen.getByTestId('field-draft-editor').closest('[data-slot="dialog-content"]')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('field-name'), { target: { value: '所属环境' } });
    fireEvent.click(document.querySelector('[data-save-field-definition] button') as HTMLElement);

    await waitFor(() => {
      const patch = calls.find((c) => c.method === 'PATCH' && c.url === '/api/v1/fields/fld_env');
      expect(patch).toBeTruthy();
      expect(patch!.body).toMatchObject({ name: '所属环境', valueType: 'enum', expectedVersion: 1 });
    });

    const noteRow = document.querySelector('[data-field-row="fld_note"]') as HTMLElement;
    fireEvent.click(within(noteRow).getByRole('button', { name: '归档' }));
    await waitFor(() => {
      const archivePatch = calls.find((c) => c.method === 'PATCH' && c.url === '/api/v1/fields/fld_note');
      expect(archivePatch?.body).toMatchObject({ lifecycle: 'archived' });
    });
  });

  it('切换任务类型加载绑定、勾选启用/必填并 PUT 保存', async () => {
    const { fetcher, calls } = makeFetcher();
    render(<><Toaster /><TaskFieldsSettings fetcher={fetcher} /></>);
    await screen.findAllByText('部署环境');

    fireEvent.click(within(screen.getByTestId('binding-type-selector')).getByText('Bug'));
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'GET' && c.url === '/api/v1/task-types/Bug/fields')).toBe(true);
    });

    fireEvent.click(screen.getByRole('checkbox', { name: '启用 部署环境' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '必填 部署环境' }));
    fireEvent.click(screen.getByRole('button', { name: '保存类型绑定' }));

    await waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT' && c.url === '/api/v1/task-types/Bug/fields');
      expect(put).toBeTruthy();
      expect(put!.body?.bindings).toEqual([expect.objectContaining({ fieldId: 'fld_env', required: true })]);
    });

    const card = screen.getByTestId('type-bindings-card');
    expect(within(card).getByRole('checkbox', { name: '启用 部署环境' })).toBeTruthy();
  });
});
