export function getAppSecret(): string {
  const secret = (process.env.SESSION_SECRET || process.env.JWT_SECRET)?.trim();
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET must be configured with at least 32 characters');
  }
  if (process.env.NODE_ENV === 'production' && /replace|changeme|example|your.secret/i.test(secret)) throw new Error('Replace the example SESSION_SECRET before production');
  return secret;
}
