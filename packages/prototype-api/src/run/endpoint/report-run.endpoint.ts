import type { ApiRegistry } from '@comlino/service'
import { ReportRunContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindReportRunEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, ReportRunContract, store, ({ params, body }) =>
    runs.report(String(params.id), body),
  )
}
