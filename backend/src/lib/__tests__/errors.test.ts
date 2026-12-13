import Fastify from 'fastify';
import { trace } from '../../test-utils/trace.js';
import errorHandlerPlugin, {
  NotFoundError,
  ValidationError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
  UnprocessableEntityError,
  RateLimitExceededError,
  TooManyRequestsError,
} from '../errors.js';

describe('Error classes', () => {
  it('NotFoundError has correct defaults', () => {
    const err = new NotFoundError();
    expect(err.message).toBe('Resource not found');
    expect(err.statusCode).toBe(404);
    expect(err.name).toBe('NotFoundError');
  });

  it('NotFoundError accepts custom message', () => {
    const err = new NotFoundError('Custom message');
    expect(err.message).toBe('Custom message');
    expect(err.statusCode).toBe(404);
  });

  it('ValidationError has correct defaults', () => {
    const err = new ValidationError();
    expect(err.message).toBe('Validation failed');
    expect(err.statusCode).toBe(400);
    expect(err.name).toBe('ValidationError');
  });

  it('ValidationError accepts custom message', () => {
    const err = new ValidationError('Bad input');
    expect(err.message).toBe('Bad input');
  });

  it('ConflictError has correct defaults', () => {
    const err = new ConflictError();
    expect(err.message).toBe('Resource already exists');
    expect(err.statusCode).toBe(409);
    expect(err.name).toBe('ConflictError');
  });

  it('ConflictError accepts custom message', () => {
    const err = new ConflictError('Duplicate');
    expect(err.message).toBe('Duplicate');
  });

  it('ForbiddenError has correct defaults', () => {
    const err = new ForbiddenError();
    expect(err.message).toBe('Forbidden');
    expect(err.statusCode).toBe(403);
    expect(err.name).toBe('ForbiddenError');
  });

  it('ForbiddenError accepts custom message', () => {
    const err = new ForbiddenError('No access');
    expect(err.message).toBe('No access');
  });

  it('UnauthorizedError, UnprocessableEntityError, and RateLimitExceededError have expected defaults and properties', () => {
    const unauth = new UnauthorizedError();
    expect(unauth.statusCode).toBe(401);
    expect(unauth.message).toBe('Unauthorized');
    expect(unauth.name).toBe('UnauthorizedError');

    const unproc = new UnprocessableEntityError('DOB required', 'DOB_REQUIRED_FOR_STRAVA');
    expect(unproc.statusCode).toBe(422);
    expect(unproc.code).toBe('DOB_REQUIRED_FOR_STRAVA');
    expect(new UnprocessableEntityError().message).toBe('Unprocessable entity');

    const rl = new RateLimitExceededError('Slow down', 42);
    expect(rl.statusCode).toBe(429);
    expect(rl.retryAfterSeconds).toBe(42);
    expect(rl).toBeInstanceOf(TooManyRequestsError);
    expect(new RateLimitExceededError().retryAfterSeconds).toBe(60);
    expect(new RateLimitExceededError('Fast', 0).retryAfterSeconds).toBe(1);
  });
});

describe('errorHandlerPlugin', () => {
  async function buildApp() {
    const app = Fastify();
    await app.register(errorHandlerPlugin);
    return app;
  }

  it('handles NotFoundError with 404', async () => {
    const app = await buildApp();
    app.get('/test', async () => { throw new NotFoundError('Not here'); });
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({
      error: 'NotFoundError',
      message: 'Not here',
      statusCode: 404,
    });
  });

  it('handles ValidationError with 400', async () => {
    const app = await buildApp();
    app.get('/test', async () => { throw new ValidationError('Bad data'); });
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('ValidationError');
  });

  it('handles ConflictError with 409', async () => {
    const app = await buildApp();
    app.get('/test', async () => { throw new ConflictError(); });
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('ConflictError');
  });

  it('handles ForbiddenError with 403', async () => {
    const app = await buildApp();
    app.get('/test', async () => { throw new ForbiddenError(); });
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('ForbiddenError');
  });

  it('handles UnauthorizedError (401), UnprocessableEntityError (422), ConflictError with code (409), and RateLimitExceededError (429 + Retry-After)', async () => {
    trace("FR-023-AC-5");
    const app = await buildApp();
    app.get('/401', async () => { throw new UnauthorizedError('Invalid token', 'INVALID_TOKEN'); });
    app.get('/422', async () => { throw new UnprocessableEntityError('Missing DOB', 'DOB_REQUIRED_FOR_STRAVA'); });
    app.get('/409', async () => { throw new ConflictError('Used', 'TOKEN_ALREADY_USED'); });
    app.get('/429', async () => { throw new RateLimitExceededError('Too many requests', 37); });

    const r401 = await app.inject({ method: 'GET', url: '/401' });
    expect(r401.statusCode).toBe(401);
    expect(r401.json()).toEqual({
      error: 'UnauthorizedError',
      message: 'Invalid token',
      statusCode: 401,
      code: 'INVALID_TOKEN',
    });

    const r422 = await app.inject({ method: 'GET', url: '/422' });
    expect(r422.statusCode).toBe(422);
    expect(r422.json().code).toBe('DOB_REQUIRED_FOR_STRAVA');

    const r409 = await app.inject({ method: 'GET', url: '/409' });
    expect(r409.statusCode).toBe(409);
    expect(r409.json().code).toBe('TOKEN_ALREADY_USED');

    const r429 = await app.inject({ method: 'GET', url: '/429' });
    expect(r429.statusCode).toBe(429);
    expect(r429.headers['retry-after']).toBe('37');
  });

  it('handles unknown errors with 500', async () => {
    const app = await buildApp();
    app.get('/test', async () => { throw new Error('Boom'); });
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: 'InternalServerError',
      message: 'An unexpected error occurred',
      statusCode: 500,
    });
  });
});
