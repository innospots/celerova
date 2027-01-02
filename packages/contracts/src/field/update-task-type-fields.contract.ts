import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { Errors } from '../shared/schemas.js'
import { FIELD_RESOURCES } from '../shared/resources.js'
import { TaskTypeFieldsResponseSchema, TypeParamsSchema } from './field.schema.js'

export const UpdateTaskTypeFieldsContract = defineContract({
  operationId: 'celerova.field.update-task-type-fields',
  feature: 'field',
  method: 'PUT',
  path: '/api/v1/task-types/:typeId/fields',
  summary: '更新任务类型字段绑定',
  access: workspaceAccess(FIELD_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: {
    params: TypeParamsSchema,
    body: Type.Object(
      {
        bindings: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
        fields: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
      },
      { additionalProperties: true },
    ),
  },
  response: TaskTypeFieldsResponseSchema,
  errors: Errors,
})
