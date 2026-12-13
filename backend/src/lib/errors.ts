import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import { logger } from './logger.js';

export class UnauthorizedError extends Error {
  public readonly statusCode = 401;
  public readonly code?: string;

  constructor(message = 'Unauthorized', code?: string) {
    super(message);
    this.name = 'UnauthorizedError';
    this.code = code;
  }
}

export class NotFoundError extends Error {
  public readonly statusCode = 404;

  constructor(message = 'Resource not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ValidationError extends Error {
  public readonly statusCode = 400;

  constructor(message = 'Validation failed') {
    super(message);
    this.name = 'ValidationError';
  }
}

export class ConflictError extends Error {
  public readonly statusCode = 409;
  public readonly code?: string;

  constructor(message = 'Resource already exists', code?: string) {
    super(message);
    this.name = 'ConflictError';
    this.code = code;
  }
}

export class ForbiddenError extends Error {
  public readonly statusCode = 403;

  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class UnprocessableEntityError extends Error {
  public readonly statusCode = 422;
  public readonly code?: string;

  constructor(message = 'Unprocessable entity', code?: string) {
    super(message);
    this.name = 'UnprocessableEntityError';
    this.code = code;
  }
}

export class RateLimitExceededError extends Error {
  public readonly statusCode = 429;
  public readonly retryAfterSeconds: number;

  constructor(message = 'Too many requests', retryAfterSeconds = 60) {
    super(message);
    this.name = 'RateLimitExceededError';
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

export const TooManyRequestsError = RateLimitExceededError;

type AppError =
  | UnauthorizedError
  | NotFoundError
  | ValidationError
  | ConflictError
  | ForbiddenError
  | UnprocessableEntityError
  | RateLimitExceededError;

function isAppError(error: unknown): error is AppError {
  return (
    error instanceof UnauthorizedError ||
    error instanceof NotFoundError ||
    error instanceof ValidationError ||
    error instanceof ConflictError ||
    error instanceof ForbiddenError ||
    error instanceof UnprocessableEntityError ||
    error instanceof RateLimitExceededError
  );
}

async function errorHandlerPlugin(fastify: FastifyInstance): Promise<void> {
  fastify.setErrorHandler(
    (error: Error, _request: FastifyRequest, reply: FastifyReply) => {
      if (isAppError(error)) {
        if (error instanceof RateLimitExceededError) {
          reply.header('Retry-After', String(error.retryAfterSeconds));
        }

        const code = 'code' in error && error.code ? error.code : undefined;
        return reply.status(error.statusCode).send({
          error: error.name,
          message: error.message,
          statusCode: error.statusCode,
          ...(code ? { code } : {}),
        });
      }

      logger.error('Unhandled error', { error });

      return reply.status(500).send({
        error: 'InternalServerError',
        message: 'An unexpected error occurred',
        statusCode: 500,
      });
    },
  );
}

export default fp(errorHandlerPlugin, {
  name: 'error-handler',
});
