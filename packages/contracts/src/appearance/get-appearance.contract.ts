import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { APPEARANCE_RESOURCES } from '../shared/resources.js'
import { AppearanceSchema } from './appearance.schema.js'

export const GetAppearanceContract = defineContract({
  operationId: 'celerova.appearance.get',
  feature: 'appearance',
  method: 'GET',
  path: '/api/v1/appearance',
  summary: '读取外观设置',
  access: workspaceAccess(APPEARANCE_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: AppearanceSchema,
  errors: ReadErrors,
})
