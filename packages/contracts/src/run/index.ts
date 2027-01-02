import { AppendRunEventContract } from './append-run-event.contract.js'
import { ClaimAgentRunContract } from './claim-agent-run.contract.js'
import { ClaimNextRunContract } from './claim-next-run.contract.js'
import { ClaimRunContract } from './claim-run.contract.js'
import { ControlRunContract } from './control-run.contract.js'
import { GetRunContextContract } from './get-run-context.contract.js'
import { GetRunContract } from './get-run.contract.js'
import { HeartbeatRunContract } from './heartbeat-run.contract.js'
import { ListRunsContract } from './list-runs.contract.js'
import { ListTaskRunsContract } from './list-task-runs.contract.js'
import { ReportRunContract } from './report-run.contract.js'
import { StartTaskRunContract } from './start-task-run.contract.js'

export * from './run.schema.js'
export { AppendRunEventContract } from './append-run-event.contract.js'
export { ClaimAgentRunContract } from './claim-agent-run.contract.js'
export { ClaimNextRunContract } from './claim-next-run.contract.js'
export { ClaimRunContract } from './claim-run.contract.js'
export { ControlRunContract } from './control-run.contract.js'
export { GetRunContextContract } from './get-run-context.contract.js'
export { GetRunContract } from './get-run.contract.js'
export { HeartbeatRunContract } from './heartbeat-run.contract.js'
export { ListRunsContract } from './list-runs.contract.js'
export { ListTaskRunsContract } from './list-task-runs.contract.js'
export { ReportRunContract } from './report-run.contract.js'
export { StartTaskRunContract } from './start-task-run.contract.js'

export const RUN_CONTRACTS = [
  ListRunsContract,
  GetRunContract,
  ClaimRunContract,
  ClaimNextRunContract,
  GetRunContextContract,
  HeartbeatRunContract,
  AppendRunEventContract,
  ReportRunContract,
  ControlRunContract,
  ClaimAgentRunContract,
  ListTaskRunsContract,
  StartTaskRunContract,
] as const
