import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { WORKSPACE_RESOURCES } from '../shared/resources.js'
import { WorkspaceSchema } from './workspace.schema.js'

export const GetWorkspaceContract = defineContract({
  operationId: 'celerova.workspace.get',
  feature: 'workspace',
  method: 'GET',
  path: '/api/v1/workspace',
  summary: '读取工作空间概览',
  access: workspaceAccess(WORKSPACE_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: WorkspaceSchema,
  errors: ReadErrors,
})
