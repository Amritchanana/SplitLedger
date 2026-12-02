import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

/**
 * Strict rate limiter for sensitive authentication endpoints (Login, Signup).
 * Allows max 20 requests per 15 minutes per IP to prevent credential stuffing and brute force.
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many authentication attempts from this IP. Please try again in 15 minutes.'
  }
});

export const operatorBootstrapLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many setup attempts. Please try again in 15 minutes.' }
});

/**
 * Rate limiter for WhatsApp management actions (connect, disconnect).
 * Allows max 10 requests per minute to prevent spinning up multiple browser processes.
 */
export const whatsappLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many WhatsApp connection requests. Please wait a moment before trying again.'
  }
});

/**
 * General API rate limiter for all other routes.
 * Allows 600 requests per minute per authenticated account, supporting dashboard polling.
 */
export const generalApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  keyGenerator: (req: any) => req.user?.id || ipKeyGenerator(req.ip || '127.0.0.1'),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests. Please wait a moment and retry.'
  }
});

