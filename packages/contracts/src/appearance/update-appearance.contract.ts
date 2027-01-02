import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { APPEARANCE_RESOURCES } from '../shared/resources.js'
import { AppearanceSchema } from './appearance.schema.js'

export const UpdateAppearanceContract = defineContract({
  operationId: 'celerova.appearance.update',
  feature: 'appearance',
  method: 'PATCH',
  path: '/api/v1/appearance',
  summary: '更新外观设置',
  access: workspaceAccess(APPEARANCE_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: AppearanceSchema,
  errors: Errors,
})
