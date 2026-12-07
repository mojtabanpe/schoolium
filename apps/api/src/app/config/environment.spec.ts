import { validateEnvironment } from './environment';

const base = {
  DATABASE_URL: 'postgresql://gam:pw@localhost:5432/gam',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'b'.repeat(32),
};

describe('validateEnvironment — billing passphrases', () => {
  it('keeps a long enough passphrase', () => {
    const out = validateEnvironment({ ...base, BILLING_ACCESS_PASSWORD: 'long-enough-pass' });
    expect(out['BILLING_ACCESS_PASSWORD']).toBe('long-enough-pass');
  });

  it('boots with the section disabled when neither is set', () => {
    const out = validateEnvironment({ ...base });
    expect(out['BILLING_ACCESS_PASSWORD']).toBe('');
    expect(out['BILLING_WRITE_PASSWORD']).toBe('');
  });

  // Regression: throwing here crash-looped the whole API in production over an
  // optional section's password. Discard the weak value, keep the API alive.
  it('ignores a too-short passphrase instead of refusing to start', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const out = validateEnvironment({ ...base, BILLING_ACCESS_PASSWORD: 'short', BILLING_WRITE_PASSWORD: 'x' });
    expect(out['BILLING_ACCESS_PASSWORD']).toBe('');
    expect(out['BILLING_WRITE_PASSWORD']).toBe('');
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('still refuses to start on a genuinely fatal misconfiguration', () => {
    expect(() => validateEnvironment({ ...base, JWT_ACCESS_SECRET: 'tooshort' })).toThrow();
    expect(() => validateEnvironment({ ...base, DATABASE_URL: '' })).toThrow();
  });
});
