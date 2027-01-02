import { GetWorkspaceContract } from './get-workspace.contract.js'
import { PreviewWorkspacePlanContract } from './preview-workspace-plan.contract.js'

export * from './workspace.schema.js'
export { GetWorkspaceContract } from './get-workspace.contract.js'
export { PreviewWorkspacePlanContract } from './preview-workspace-plan.contract.js'

export const WORKSPACE_CONTRACTS = [GetWorkspaceContract, PreviewWorkspacePlanContract] as const
