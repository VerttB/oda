import { PlaywrightCrawler } from 'crawlee';
import { randomUUID } from 'node:crypto';
import { createCrawlerConfig, createCrawlerOptions } from '../../common/config';
import { assertJobActive, type DataScope } from '@oda/queue';
import { scrapeGroupPage } from '../../scrapers/dgpScraper';
import type { DgpProgressReporter, DgpPublication } from '../../scrapers/dgpScraper';

export async function collectDgpJob(
    dgpId: string,
    reportProgress: DgpProgressReporter = async () => {},
    scope: DataScope = 'default',
    publication?: DgpPublication,
    signal?: AbortSignal,
) {
    const config = createCrawlerConfig('dgp', `bull-${randomUUID()}`);
    config.set('persistStorage', false);
    let result: Awaited<ReturnType<typeof scrapeGroupPage>> | undefined;
    let failure: Error | undefined;
    const crawler = new PlaywrightCrawler({
        ...createCrawlerOptions('dgp'),
        maxRequestRetries: 0,
        maxSessionRotations: 0,
        async requestHandler({ page }) {
            await reportProgress({
                etapa: 'ABRINDO_ESPELHO', percentual: 5,
                itensProcessados: null, itensTotal: null,
            });
            result = await scrapeGroupPage(page, dgpId, undefined, reportProgress, scope, publication);
        },
        async failedRequestHandler(_context, error) { failure = error; },
    }, config);
    let abortCleanup: Promise<void> | undefined;
    const abort = () => {
        crawler.stop('Lock perdido; encerrando a coleta.');
        abortCleanup = crawler.browserPool.destroy().catch(() => {});
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
        assertJobActive(signal);
        await crawler.run([{ url: `http://dgp.cnpq.br/dgp/espelhogrupo/${dgpId}` }]);
        assertJobActive(signal);
        if (failure) throw failure;
        if (!result) throw new Error('Crawler DGP terminou sem resultado.');
        return { dgpId, ...result };
    } finally {
        signal?.removeEventListener('abort', abort);
        if (abortCleanup) await abortCleanup;
        else await crawler.browserPool.destroy();
    }
}
