import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { FIELD_RESOURCES } from '../shared/resources.js'
import { FieldResponseSchema } from './field.schema.js'

export const UpdateFieldContract = defineContract({
  operationId: 'celerova.field.update',
  feature: 'field',
  method: 'PATCH',
  path: '/api/v1/fields/:id',
  summary: '更新字段',
  access: workspaceAccess(FIELD_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: FieldResponseSchema,
  errors: Errors,
})
