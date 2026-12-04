/** Shape accepted by NestFactory's `app.enableCors`. */
export interface AppCorsOptions {
  origin: string[] | false;
  credentials: boolean;
}

/**
 * Fail-closed CORS: only the origins explicitly listed in API_CORS_ORIGINS
 * (comma-separated) are allowed. When the variable is unset or empty no origin
 * is allowed — `origin: false` sends no CORS headers at all, so browsers block
 * every cross-origin call. There is deliberately no permissive fallback.
 */
export function corsOptionsFromEnv(value?: string): AppCorsOptions {
  const origins = (value ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return {
    origin: origins.length > 0 ? origins : false,
    credentials: true,
  };
}
