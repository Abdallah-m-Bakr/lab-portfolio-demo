import { Logger } from '@nestjs/common';
import { bootstrap } from './app.factory';

const logger = new Logger('Bootstrap');

void bootstrap().catch((error: unknown) => {
  // Safe startup failure: details stay in server logs only (NFR-SEC-004).
  logger.error('Backend failed to start', error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
