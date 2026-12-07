import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app/app.module';
import { useBodyParsers } from './app/body-parsers';
import { MetricsService } from './app/metrics/metrics.service';
import { NormalizeDigitsPipe } from './app/numerals/normalize-digits.pipe';

async function bootstrap() {
  // Body parsers are all registered by useBodyParsers; see there for why Nest's own
  // must stay off.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });

  // First in the chain, so response times include every later middleware.
  app.use(app.get(MetricsService).requestRecorder());

  // Production terminates TLS at nginx and proxies to loopback, so the socket peer is
  // always 127.0.0.1. Rate limiting keyed on that would put the whole school in one
  // bucket. Trusting exactly one hop takes the address nginx appended with
  // `$proxy_add_x_forwarded_for`, which a client cannot forge by sending its own
  // X-Forwarded-For — `true` here would trust the client's value and be spoofable.
  app.set('trust proxy', 1);

  useBodyParsers(app);
  const corsOrigins = (
    process.env.API_CORS_ORIGINS ??
    'http://localhost:4200,http://localhost:4300,http://localhost:4400,http://127.0.0.1:4200,http://127.0.0.1:4300,http://127.0.0.1:4400'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.useGlobalPipes(
    // Before validation, not after: `@IsInt()` has to see the folded ASCII, or a
    // perfectly good `۱۲۰۰` is rejected as "must be a number".
    new NormalizeDigitsPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  Logger.log(
    `Application is running on port ${port} with prefix /${globalPrefix}`,
  );
}

void bootstrap();
