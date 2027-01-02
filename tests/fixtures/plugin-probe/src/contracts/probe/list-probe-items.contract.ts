import { defineProbeContract } from './contract.js'
import {
  ProbeItemListResponseJsonSchema,
  type ProbeItemListResponse,
} from './probe-item.schema.js'

export const PROBE_VIEW_RESOURCE = 'test.celerova.probe:view' as const

export const ListProbeItemsContract = defineProbeContract<
  Record<string, never>,
  Record<string, never>,
  Record<string, never>,
  ProbeItemListResponse
>({
  operationId: 'test.celerova.probe.list-items',
  feature: 'probe',
  method: 'GET',
  path: '/api/v1/probe-items',
  summary: '列出探针条目',
  access: { type: 'resource', resource: PROBE_VIEW_RESOURCE, scope: 'workspace' },
  dataScope: { require: 'workspace' },
  request: {},
  response: ProbeItemListResponseJsonSchema,
  errors: ['NOT_FOUND', 'FORBIDDEN'],
})
