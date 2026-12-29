import { randomUUID } from 'node:crypto';
import { createEtlDispatchQueue, ETL_DISPATCH_QUEUE_SETTINGS, JOB_NAMES } from '@oda/queue';

const TZ = 'America/Bahia';

export async function registerEtlRetentionSchedules(enabled = process.env['ETL_COLLECTION_RETENTION_ENABLED'] !== 'false') {
  for (const [scope, pattern] of [['default', '30 7 * * *'], ['simcc', '45 7 * * *']] as const) {
    const schedulerId = `etl-collection-retention-${scope}-daily`;
    const queue = createEtlDispatchQueue(scope);
    queue.on('error', error => console.error('[Retenção ETL] Redis:', { scope, erro: error.message }));
    try {
      if (enabled) {
        await queue.upsertJobScheduler(schedulerId, { pattern, tz: TZ }, {
          name: JOB_NAMES.ETL_COLLECTION_RETENTION,
          data: {
            version: 1, requestId: randomUUID(), requestedAt: new Date().toISOString(),
            tipo: scope === 'simcc' ? 'GRUPOS' : 'TODOS', ids: [], scope,
          },
          opts: { attempts: ETL_DISPATCH_QUEUE_SETTINGS.attempts,
            backoff: { type: 'exponential', delay: ETL_DISPATCH_QUEUE_SETTINGS.retryDelayMs },
            removeOnComplete: { age: 7 * 86400, count: 1000 }, removeOnFail: false },
        });
      } else {
        await queue.removeJobScheduler(schedulerId);
      }
    } finally {
      await queue.close();
    }
  }
}
