import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { FIELD_RESOURCES } from '../shared/resources.js'
import { FieldResponseSchema } from './field.schema.js'

export const GetFieldContract = defineContract({
  operationId: 'celerova.field.get',
  feature: 'field',
  method: 'GET',
  path: '/api/v1/fields/:id',
  summary: '读取字段',
  access: workspaceAccess(FIELD_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: FieldResponseSchema,
  errors: ReadErrors,
})
