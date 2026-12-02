import { Request, Response, NextFunction, RequestHandler } from 'express';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const asyncHandler = (handler: (req: any, res: Response, next: NextFunction) => any): RequestHandler =>
  (req, res, next) => { Promise.resolve().then(() => handler(req, res, next)).catch(next); };

export function text(value: unknown, label: string, max = 200, min = 1): string {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max) throw new HttpError(400, `${label} must contain ${min} to ${max} characters`);
  return value.trim();
}
export function phone(value: unknown): string {
  if (typeof value !== 'string' || !/^[1-9]\d{7,14}$/.test(value)) throw new HttpError(400, 'Use an international phone number with 8 to 15 digits, without +');
  return value;
}
export function page(req: Request) {
  const limit = req.query.limit === undefined ? 100 : Number(req.query.limit);
  const offset = req.query.offset === undefined ? 0 : Number(req.query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200 || !Number.isInteger(offset) || offset < 0 || offset > 100000) throw new HttpError(400, 'Invalid pagination');
  return { take: limit, skip: offset };
}
export function errorHandler(err: any, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  const status = err instanceof HttpError ? err.status : err?.type === 'entity.too.large' ? 413 : err?.type === 'entity.parse.failed' ? 400 : err?.code === 'P2002' ? 409 : 500;
  if (status === 500) console.error('Request failed:', err?.code || err?.name || 'Error');
  res.status(status).json({ error: status === 500 ? 'Unable to complete the request. Please retry.' : status === 409 ? 'This record already exists. Please refresh and retry.' : status === 413 ? 'Request too large' : err instanceof HttpError ? err.message : 'Invalid request body' });
}
