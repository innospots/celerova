import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { FIELD_RESOURCES } from '../shared/resources.js'
import { FieldResponseSchema } from './field.schema.js'

export const CreateFieldContract = defineContract({
  operationId: 'celerova.field.create',
  feature: 'field',
  method: 'POST',
  path: '/api/v1/fields',
  summary: '创建字段',
  access: workspaceAccess(FIELD_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: FieldResponseSchema,
  errors: Errors,
  successStatus: 201,
})
