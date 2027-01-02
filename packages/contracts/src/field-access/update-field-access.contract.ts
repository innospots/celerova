import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { FIELD_ACCESS_RESOURCES } from '../shared/resources.js'
import { FieldAccessSchema } from './field-access.schema.js'

export const UpdateFieldAccessContract = defineContract({
  operationId: 'celerova.field-access.update',
  feature: 'field-access',
  method: 'PUT',
  path: '/api/v1/field-access',
  summary: '保存字段权限矩阵',
  access: workspaceAccess(FIELD_ACCESS_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: FieldAccessSchema,
  errors: Errors,
})
