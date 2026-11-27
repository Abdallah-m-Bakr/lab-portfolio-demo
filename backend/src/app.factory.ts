import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import type { Request, Response, NextFunction } from 'express';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { validationExceptionFactory } from './common/validation/validation-exception-factory';
import type { AppConfig } from './config/env.validation';
import { getAppConfig } from './config/env.validation';
import { AppModule } from './app.module';

/**
 * Shared HTTP application assembly, used by both `main.ts` (dev/prod run) and
 * the Supertest e2e suite, so tests exercise the exact same surface as `main.ts`
 * (global prefix, helmet headers, CORS allowlist, validation pipe, error filter).
 */
export function configureApp(app: INestApplication, config: AppConfig): void {
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    res.status(405).json({ message: 'This public demo displays fictional records in read-only mode.' });
  });
  app.enableCors({
    origin: config.corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: false,
  });
  // Strict boundary validation (SRS NFR-SEC-001 / TASK §4.3): whitelist +
  // forbidNonWhitelisted + transform, with the §1.4 envelope exception factory
  // (query DTO failures → 422, body failures → 400).
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
}

const logger = new Logger('Bootstrap');

export async function bootstrap(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule);
  const config = getAppConfig();
  configureApp(app, config);
  await app.listen(config.port);
  logger.log(`Backend listening on http://127.0.0.1:${config.port} (env: ${config.nodeEnv})`);
  return app;
}
