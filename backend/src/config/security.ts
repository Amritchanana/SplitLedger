export function getAppSecret(): string {
  const secret = (process.env.SESSION_SECRET || process.env.JWT_SECRET)?.trim();
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET must be configured with at least 32 characters');
  }
  if (process.env.NODE_ENV === 'production' && /replace|changeme|example|your.secret/i.test(secret)) throw new Error('Replace the example SESSION_SECRET before production');
  return secret;
}

export function getTrustProxySetting(value: string | undefined): false | 'loopback' | number {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'loopback') return value;
  if (/^(0|[1-9]\d*)$/.test(value)) {
    const hops = Number(value);
    if (Number.isSafeInteger(hops) && hops <= 10) return hops;
  }
  throw new Error('TRUST_PROXY must be false, loopback, or a proxy hop count from 0 to 10');
}
