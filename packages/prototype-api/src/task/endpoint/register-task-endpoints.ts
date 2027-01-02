import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCommandTaskEndpoint } from './command-task.endpoint.js'
import { bindCreateTaskEndpoint } from './create-task.endpoint.js'
import { bindDeleteTaskEndpoint } from './delete-task.endpoint.js'
import { bindGetTaskEndpoint } from './get-task.endpoint.js'
import { bindListTaskChildrenEndpoint } from './list-task-children.endpoint.js'
import { bindListTasksEndpoint } from './list-tasks.endpoint.js'
import { bindQueryTasksEndpoint } from './query-tasks.endpoint.js'
import { bindSetTaskParentEndpoint } from './set-task-parent.endpoint.js'
import { bindUpdateTaskEndpoint } from './update-task.endpoint.js'

export function registerTaskEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListTasksEndpoint(api, store)
  bindCreateTaskEndpoint(api, store)
  bindGetTaskEndpoint(api, store)
  bindUpdateTaskEndpoint(api, store)
  bindDeleteTaskEndpoint(api, store)
  bindQueryTasksEndpoint(api, store)
  bindCommandTaskEndpoint(api, store)
  bindListTaskChildrenEndpoint(api, store)
  bindSetTaskParentEndpoint(api, store)
}
