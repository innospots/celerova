import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { FIELD_RESOURCES } from '../shared/resources.js'
import { TaskTypeFieldsResponseSchema, TypeParamsSchema } from './field.schema.js'

export const GetTaskTypeFieldsContract = defineContract({
  operationId: 'celerova.field.get-task-type-fields',
  feature: 'field',
  method: 'GET',
  path: '/api/v1/task-types/:typeId/fields',
  summary: '读取任务类型字段绑定',
  access: workspaceAccess(FIELD_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TypeParamsSchema, query: QuerySchema },
  response: TaskTypeFieldsResponseSchema,
  errors: ReadErrors,
})
