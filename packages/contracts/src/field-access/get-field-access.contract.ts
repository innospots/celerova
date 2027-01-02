import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { FIELD_ACCESS_RESOURCES } from '../shared/resources.js'
import { FieldAccessSchema } from './field-access.schema.js'

export const GetFieldAccessContract = defineContract({
  operationId: 'celerova.field-access.get',
  feature: 'field-access',
  method: 'GET',
  path: '/api/v1/field-access',
  summary: '读取字段权限矩阵',
  access: workspaceAccess(FIELD_ACCESS_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: FieldAccessSchema,
  errors: ReadErrors,
})
