export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = 'error',
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export class ApprovalRequiredError extends HttpError {
  constructor(message = 'This action requires a human approval bound to its exact payload.') {
    super(403, message, 'approval_required');
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Not found') {
    super(404, message, 'not_found');
  }
}

export class ForbiddenError extends HttpError {
  constructor(message = 'You do not have access to this workspace.') {
    super(403, message, 'forbidden');
  }
}
