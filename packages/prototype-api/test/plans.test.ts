// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createPrototypeHarness } from './harness.js'

describe('prototype-api workspace planning', () => {
  it('returns deterministic plans without creating tasks', async () => {
    const harness = createPrototypeHarness()
    const tasksBefore = await harness.request('GET', '/api/v1/tasks?limit=1')
    const body = {
      message: '发布准备，回归验收，上线观察',
      projectId: 'proj-default',
      model: 'standard',
    }

    const first = await harness.request('POST', '/api/v1/workspace/plan-preview', { body })
    const second = await harness.request('POST', '/api/v1/workspace/plan-preview', { body })
    expect(second).toEqual(first)
    expect(first.plan.items.map((item: any) => item.title)).toEqual([
      '发布准备',
      '回归验收',
      '上线观察',
    ])
    expect(first.plan.items.map((item: any) => item.dependsOn)).toEqual([null, 0, 1])
    expect(first.scope).toMatchObject({
      projectId: 'proj-default',
      projectName: '默认工作区项目',
      defaultProjectId: 'proj-default',
    })
    expect(first.reply).toContain('内存 Mock')

    const tasksAfter = await harness.request('GET', '/api/v1/tasks?limit=1')
    expect(tasksAfter.rowCount).toBe(tasksBefore.rowCount)
  })

  it('generates stable default plans for workspace and release requests', async () => {
    const harness = createPrototypeHarness()
    const workspacePlan = await harness.request('POST', '/api/v1/workspace/plan-preview', {
      body: { message: '优化任务协作体验' },
    })
    expect(workspacePlan.plan.items).toHaveLength(3)
    expect(workspacePlan.plan.items.map((item: any) => item.title)).toEqual([
      '优化任务协作体验 · 需求梳理',
      '优化任务协作体验 · 执行实现',
      '优化任务协作体验 · 测试验收',
    ])
    expect(workspacePlan.scope.projectId).toBeNull()

    const releasePlan = await harness.request('POST', '/api/v1/workspace/plan-preview', {
      body: { message: '安排正式发布' },
    })
    expect(releasePlan.plan.items.map((item: any) => item.title)).toEqual([
      '需求范围与发布目标确认',
      '开发联调与构建验证',
      '测试验收与发布上线',
    ])
  })

  it('rejects invalid inputs and unknown project scopes', async () => {
    const harness = createPrototypeHarness()
    await expect(
      harness.request('POST', '/api/v1/workspace/plan-preview', { body: { message: '' } }),
    ).rejects.toThrow()
    await expect(
      harness.request('POST', '/api/v1/workspace/plan-preview', {
        body: { message: 'x'.repeat(201) },
      }),
    ).rejects.toThrow()
    await expect(
      harness.request('POST', '/api/v1/workspace/plan-preview', {
        body: { message: '发布计划', projectId: 'missing-project' },
      }),
    ).rejects.toThrow()
  })

  it('deduplicates repeated segments and caps candidate tasks', async () => {
    const harness = createPrototypeHarness()
    const result = await harness.request('POST', '/api/v1/workspace/plan-preview', {
      body: {
        message: 'A，A，B，C，D，E，F，G',
      },
    })
    expect(result.plan.items.map((item: any) => item.title)).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
    ])
  })
})
