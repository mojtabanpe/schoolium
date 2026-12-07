const requiredVariables = [
  'DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
] as const;

export function validateEnvironment(config: Record<string, unknown>) {
  for (const key of requiredVariables) {
    const value = config[key];
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`${key} is required`);
    }
  }

  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
    if ((config[key] as string).length < 32) {
      throw new Error(`${key} must contain at least 32 characters`);
    }
  }

  // Optional: with both unset the vendor-billing section disables itself. The read
  // passphrase shows the figures, the write one may also edit them.
  //
  // A passphrase too short to be a lock is discarded rather than accepted — but it is
  // NOT fatal. Throwing here once took the whole API down in a restart loop over a
  // short billing password: an optional, self-contained section must never be able to
  // stop attendance, grades and messaging from serving. Refusing the weak value
  // disables only that section, and says so loudly in the startup log.
  const billing = ['BILLING_ACCESS_PASSWORD', 'BILLING_WRITE_PASSWORD'] as const;
  const [billingPassword, billingWritePassword] = billing.map((key) => {
    const value = String(config[key] ?? '').trim();
    if (value && value.length < 8) {
      console.warn(
        `[config] ${key} is shorter than 8 characters and has been ignored; ` +
          'the vendor-billing section stays locked until it is set to a longer value.',
      );
      return '';
    }
    return value;
  });

  const port = Number(config['PORT'] ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port');
  }

  // Scheduled work is expressed in school-local time — "7:30" means 7:30 in Tehran,
  // not in whatever zone the container happens to run in (it runs in UTC).
  const timezone = String(config['SCHOOL_TIMEZONE'] ?? 'Asia/Tehran');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
  } catch {
    throw new Error('SCHOOL_TIMEZONE must be a valid IANA time zone');
  }

  return {
    ...config,
    PORT: port,
    SCHOOL_TIMEZONE: timezone,
    BILLING_ACCESS_PASSWORD: billingPassword,
    BILLING_WRITE_PASSWORD: billingWritePassword,
    JWT_ACCESS_TTL: config['JWT_ACCESS_TTL'] ?? '15m',
    JWT_REFRESH_TTL: config['JWT_REFRESH_TTL'] ?? '30d',
  };
}
