import { defineProbeContract } from './contract.js'
import {
  CreateProbeItemBodyJsonSchema,
  CreateProbeItemResponseJsonSchema,
  type CreateProbeItemBody,
  type CreateProbeItemResponse,
} from './probe-item.schema.js'

export const PROBE_WRITE_RESOURCE = 'test.celerova.probe:write' as const

export const CreateProbeItemContract = defineProbeContract<
  Record<string, never>,
  Record<string, never>,
  CreateProbeItemBody,
  CreateProbeItemResponse
>({
  operationId: 'test.celerova.probe.create-item',
  feature: 'probe',
  method: 'POST',
  path: '/api/v1/probe-items',
  summary: '创建探针条目',
  access: { type: 'resource', resource: PROBE_WRITE_RESOURCE, scope: 'workspace' },
  dataScope: { require: 'workspace' },
  request: { body: CreateProbeItemBodyJsonSchema },
  response: CreateProbeItemResponseJsonSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
  successStatus: 201,
})
