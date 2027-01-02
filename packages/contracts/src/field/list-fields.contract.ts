import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { FIELD_RESOURCES } from '../shared/resources.js'
import { FieldListResponseSchema } from './field.schema.js'

export const ListFieldsContract = defineContract({
  operationId: 'celerova.field.list',
  feature: 'field',
  method: 'GET',
  path: '/api/v1/fields',
  summary: '列出字段',
  access: workspaceAccess(FIELD_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: FieldListResponseSchema,
  errors: ReadErrors,
})
