import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCreateCommentEndpoint } from './create-comment.endpoint.js'
import { bindCreateRelationEndpoint } from './create-relation.endpoint.js'
import { bindDeleteCommentEndpoint } from './delete-comment.endpoint.js'
import { bindDeleteRelationEndpoint } from './delete-relation.endpoint.js'
import { bindGetCommentHistoryEndpoint } from './get-comment-history.endpoint.js'
import { bindListActivityEndpoint } from './list-activity.endpoint.js'
import { bindListCommentsEndpoint } from './list-comments.endpoint.js'
import { bindListRelationsEndpoint } from './list-relations.endpoint.js'
import { bindListWatchersEndpoint } from './list-watchers.endpoint.js'
import { bindUnwatchTaskEndpoint } from './unwatch-task.endpoint.js'
import { bindUpdateCommentEndpoint } from './update-comment.endpoint.js'
import { bindWatchTaskEndpoint } from './watch-task.endpoint.js'

export function registerCollaborationEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListCommentsEndpoint(api, store)
  bindCreateCommentEndpoint(api, store)
  bindUpdateCommentEndpoint(api, store)
  bindDeleteCommentEndpoint(api, store)
  bindGetCommentHistoryEndpoint(api, store)
  bindListWatchersEndpoint(api, store)
  bindWatchTaskEndpoint(api, store)
  bindUnwatchTaskEndpoint(api, store)
  bindListActivityEndpoint(api, store)
  bindListRelationsEndpoint(api, store)
  bindCreateRelationEndpoint(api, store)
  bindDeleteRelationEndpoint(api, store)
}
