import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { Errors } from '../shared/schemas.js'
import { WORKSPACE_RESOURCES } from '../shared/resources.js'
import { PlanPreviewRequestSchema, PlanPreviewSchema } from './workspace.schema.js'

export const PreviewWorkspacePlanContract = defineContract({
  operationId: 'celerova.workspace.preview-plan',
  feature: 'workspace',
  method: 'POST',
  path: '/api/v1/workspace/plan-preview',
  summary: '生成计划预览',
  access: workspaceAccess(WORKSPACE_RESOURCES.plan),
  dataScope: WORKSPACE_SCOPE,
  request: { body: PlanPreviewRequestSchema },
  response: PlanPreviewSchema,
  errors: Errors,
})
