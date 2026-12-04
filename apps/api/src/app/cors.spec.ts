import { corsOptionsFromEnv } from './cors';

describe('corsOptionsFromEnv (fail-closed)', () => {
  it('allows only the listed origins', () => {
    const options = corsOptionsFromEnv(
      'http://localhost:4200, http://localhost:4201 ,',
    );
    expect(options.origin).toEqual([
      'http://localhost:4200',
      'http://localhost:4201',
    ]);
    expect(options.credentials).toBe(true);
  });

  it.each([undefined, '', '   ', ',,'])(
    'allows no origin when API_CORS_ORIGINS is %p',
    (value) => {
      const options = corsOptionsFromEnv(value);
      expect(options.origin).toBe(false);
    },
  );
});
