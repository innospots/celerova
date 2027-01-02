import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { LABEL_RESOURCES } from '../shared/resources.js'
import { LabelResponseSchema } from './label.schema.js'

export const CreateLabelContract = defineContract({
  operationId: 'celerova.label.create',
  feature: 'label',
  method: 'POST',
  path: '/api/v1/labels',
  summary: '创建标签',
  access: workspaceAccess(LABEL_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: LabelResponseSchema,
  errors: Errors,
  successStatus: 201,
})
