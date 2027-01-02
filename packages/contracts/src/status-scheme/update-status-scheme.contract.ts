import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { STATUS_SCHEME_RESOURCES } from '../shared/resources.js'
import { StatusSchemeSchema } from './status-scheme.schema.js'

export const UpdateStatusSchemeContract = defineContract({
  operationId: 'celerova.status-scheme.update',
  feature: 'status-scheme',
  method: 'PUT',
  path: '/api/v1/status-scheme',
  summary: '保存任务状态方案',
  access: workspaceAccess(STATUS_SCHEME_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: StatusSchemeSchema,
  errors: Errors,
})
