import { getTrustProxySetting } from '../src/config/security';

describe('getTrustProxySetting', () => {
  it.each([undefined, '', 'false'])('does not trust proxies for %s', value => {
    expect(getTrustProxySetting(value)).toBe(false);
  });

  it('supports loopback and an explicit proxy hop count', () => {
    expect(getTrustProxySetting('loopback')).toBe('loopback');
    expect(getTrustProxySetting('1')).toBe(1);
  });

  it.each(['true', '-1', '1.5', '11'])('rejects unsafe proxy setting %s', value => {
    expect(() => getTrustProxySetting(value)).toThrow('TRUST_PROXY');
  });
});
