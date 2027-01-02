import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { LABEL_RESOURCES } from '../shared/resources.js'
import { LabelResponseSchema } from './label.schema.js'

export const UpdateLabelContract = defineContract({
  operationId: 'celerova.label.update',
  feature: 'label',
  method: 'PATCH',
  path: '/api/v1/labels/:id',
  summary: '更新标签',
  access: workspaceAccess(LABEL_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: LabelResponseSchema,
  errors: Errors,
})
