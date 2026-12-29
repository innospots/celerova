export class TaskNotFoundError extends Error {
  constructor(id: string) {
    super(`Task not found: ${id}`);
    this.name = 'TaskNotFoundError';
  }
}

export class ProjectNotFoundError extends Error {
  constructor(id: string) {
    super(`Project not found: ${id}`);
    this.name = 'ProjectNotFoundError';
  }
}

export class FieldNotFoundError extends Error {
  constructor(id: string) {
    super(`Field not found: ${id}`);
    this.name = 'FieldNotFoundError';
  }
}

export class MilestoneNotFoundError extends Error {
  constructor(id: string) {
    super(`Milestone not found: ${id}`);
    this.name = 'MilestoneNotFoundError';
  }
}

export class CommentNotFoundError extends Error {
  constructor(id: string) {
    super(`Comment not found: ${id}`);
    this.name = 'CommentNotFoundError';
  }
}

export class NotificationNotFoundError extends Error {
  constructor(id: string) {
    super(`Notification not found: ${id}`);
    this.name = 'NotificationNotFoundError';
  }
}

export class LabelNotFoundError extends Error {
  constructor(id: string) {
    super(`Label not found: ${id}`);
    this.name = 'LabelNotFoundError';
  }
}

export class SavedQueryNotFoundError extends Error {
  constructor(id: string) {
    super(`Saved query not found: ${id}`);
    this.name = 'SavedQueryNotFoundError';
  }
}

export class NavigationEntryNotFoundError extends Error {
  constructor(id: string) {
    super(`Navigation entry not found: ${id}`);
    this.name = 'NavigationEntryNotFoundError';
  }
}

export class ReviewNotFoundError extends Error {
  constructor(id: string) {
    super(`Review not found: ${id}`);
    this.name = 'ReviewNotFoundError';
  }
}

export class RelationNotFoundError extends Error {
  constructor(id: string) {
    super(`Relation not found: ${id}`);
    this.name = 'RelationNotFoundError';
  }
}

export class AgentProfileNotFoundError extends Error {
  constructor(id: string) {
    super(`Agent profile not found: ${id}`);
    this.name = 'AgentProfileNotFoundError';
  }
}

export class RunNotFoundError extends Error {
  constructor(id: string) {
    super(`Run not found: ${id}`);
    this.name = 'RunNotFoundError';
  }
}

export class BotTokenNotFoundError extends Error {
  constructor(id: string) {
    super(`Bot token not found: ${id}`);
    this.name = 'BotTokenNotFoundError';
  }
}

export class VersionConflictError extends Error {
  constructor(id: string) {
    super(`Version conflict for resource: ${id}`);
    this.name = 'VersionConflictError';
  }
}

export class GuardRejectedError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Transition guard rejected: ${reason}`);
    this.name = 'GuardRejectedError';
    this.reason = reason;
  }
}

export class PermissionDeniedError extends Error {
  constructor(message = 'forbidden') {
    super(message);
    this.name = 'PermissionDeniedError';
  }
}

export class ValidationError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Validation failed: ${reason}`);
    this.name = 'ValidationError';
    this.reason = reason;
  }
}

export class IdempotencyConflictError extends Error {
  readonly idempotencyKey: string;
  constructor(idempotencyKey: string) {
    super(`Idempotency key reused with different payload: ${idempotencyKey}`);
    this.name = 'IdempotencyConflictError';
    this.idempotencyKey = idempotencyKey;
  }
}
