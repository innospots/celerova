import { CreateCommentContract } from './create-comment.contract.js'
import { CreateRelationContract } from './create-relation.contract.js'
import { DeleteCommentContract } from './delete-comment.contract.js'
import { DeleteRelationContract } from './delete-relation.contract.js'
import { GetCommentHistoryContract } from './get-comment-history.contract.js'
import { ListActivityContract } from './list-activity.contract.js'
import { ListCommentsContract } from './list-comments.contract.js'
import { ListRelationsContract } from './list-relations.contract.js'
import { ListWatchersContract } from './list-watchers.contract.js'
import { UnwatchTaskContract } from './unwatch-task.contract.js'
import { UpdateCommentContract } from './update-comment.contract.js'
import { WatchTaskContract } from './watch-task.contract.js'

export * from './collaboration.schema.js'
export { CreateCommentContract } from './create-comment.contract.js'
export { CreateRelationContract } from './create-relation.contract.js'
export { DeleteCommentContract } from './delete-comment.contract.js'
export { DeleteRelationContract } from './delete-relation.contract.js'
export { GetCommentHistoryContract } from './get-comment-history.contract.js'
export { ListActivityContract } from './list-activity.contract.js'
export { ListCommentsContract } from './list-comments.contract.js'
export { ListRelationsContract } from './list-relations.contract.js'
export { ListWatchersContract } from './list-watchers.contract.js'
export { UnwatchTaskContract } from './unwatch-task.contract.js'
export { UpdateCommentContract } from './update-comment.contract.js'
export { WatchTaskContract } from './watch-task.contract.js'

export const COLLABORATION_CONTRACTS = [
  ListCommentsContract,
  CreateCommentContract,
  UpdateCommentContract,
  DeleteCommentContract,
  GetCommentHistoryContract,
  ListWatchersContract,
  WatchTaskContract,
  UnwatchTaskContract,
  ListActivityContract,
  ListRelationsContract,
  CreateRelationContract,
  DeleteRelationContract,
] as const
