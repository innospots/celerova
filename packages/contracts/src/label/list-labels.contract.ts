import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { LABEL_RESOURCES } from '../shared/resources.js'
import { LabelListResponseSchema } from './label.schema.js'

export const ListLabelsContract = defineContract({
  operationId: 'celerova.label.list',
  feature: 'label',
  method: 'GET',
  path: '/api/v1/labels',
  summary: '列出标签',
  access: workspaceAccess(LABEL_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: LabelListResponseSchema,
  errors: ReadErrors,
})
