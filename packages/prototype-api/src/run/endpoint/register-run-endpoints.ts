import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindAppendRunEventEndpoint } from './append-run-event.endpoint.js'
import { bindClaimAgentRunEndpoint } from './claim-agent-run.endpoint.js'
import { bindClaimNextRunEndpoint } from './claim-next-run.endpoint.js'
import { bindClaimRunEndpoint } from './claim-run.endpoint.js'
import { bindControlRunEndpoint } from './control-run.endpoint.js'
import { bindGetRunContextEndpoint } from './get-run-context.endpoint.js'
import { bindGetRunEndpoint } from './get-run.endpoint.js'
import { bindHeartbeatRunEndpoint } from './heartbeat-run.endpoint.js'
import { bindListRunsEndpoint } from './list-runs.endpoint.js'
import { bindListTaskRunsEndpoint } from './list-task-runs.endpoint.js'
import { bindReportRunEndpoint } from './report-run.endpoint.js'
import { bindStartTaskRunEndpoint } from './start-task-run.endpoint.js'

export function registerRunEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListRunsEndpoint(api, store)
  bindGetRunEndpoint(api, store)
  bindClaimRunEndpoint(api, store)
  bindClaimNextRunEndpoint(api, store)
  bindGetRunContextEndpoint(api, store)
  bindHeartbeatRunEndpoint(api, store)
  bindAppendRunEventEndpoint(api, store)
  bindReportRunEndpoint(api, store)
  bindControlRunEndpoint(api, store)
  bindClaimAgentRunEndpoint(api, store)
  bindListTaskRunsEndpoint(api, store)
  bindStartTaskRunEndpoint(api, store)
}
