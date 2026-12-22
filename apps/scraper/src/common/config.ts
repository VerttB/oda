import * as path from 'path';
import * as fs from 'fs';
import { randomUUID } from 'node:crypto';
import { Configuration, purgeDefaultStorages } from 'crawlee';
import type { PlaywrightCrawlerOptions } from 'crawlee';
import type { BrowserContext } from 'playwright';
import { SCRAPER_ENQUEUE_LIMITS, type DataScope } from '@oda/queue';

// Limites operacionais ficam em codigo ate termos medidas de uma coleta prolongada.
export const SCRAPER_SETTINGS = {
    lattes: {
        take: SCRAPER_ENQUEUE_LIMITS.lattes,
        batchSize: 15,
        maxConcurrency: 1,
        requestHandlerTimeoutSecs: 1200,
        maxRequestRetries: 3,
        staleResultMaxRetries: 2,
        staleResultRetryDelayMs: 60000,
    },
    dgp: {
        take: SCRAPER_ENQUEUE_LIMITS.dgp,
        maxConcurrency: 1,
        requestHandlerTimeoutSecs: 3600,
        maxRequestRetries: 3,
        maxRecoveriesPerGroup: 10,
        loginRetryDelayMs: 60000,
        detailMaxAttempts: 2,
        detailRetryDelayMs: 3000,
        rhDelayMinMs: 2000,
        rhDelayMaxMs: 4000,
    },
    discovery: { maxConcurrency: 4, requestHandlerTimeoutSecs: 5000 },
};
export const LATTES_URL = 'https://buscatextual.cnpq.br/buscatextual/busca.do';

export const DGP_TIMEOUTS = {
    popupMs: 30000,
    detailMs: 45000,
    mirrorMs: 60000,
};

const routedContexts = new WeakSet<BrowserContext>();

export function createCrawlerOptions(name: CrawlerStorageName, keyCount = 1): PlaywrightCrawlerOptions {
    const settings = SCRAPER_SETTINGS[name];
    const maxConcurrency = name === 'discovery'
        ? Math.min(Math.max(2, keyCount * 2), settings.maxConcurrency)
        : settings.maxConcurrency;
    // O Lattes depende do CSS para a visibilidade dos modais e dos botoes.
    const blockedResources = new Set(name === 'lattes'
        ? ['image', 'font', 'media']
        : ['image', 'font', 'stylesheet', 'media']);
    return {
        headless: true,
        maxConcurrency,
        requestHandlerTimeoutSecs: settings.requestHandlerTimeoutSecs,
        ...(name === 'lattes'
            ? { maxRequestRetries: SCRAPER_SETTINGS.lattes.maxRequestRetries }
            : name === 'dgp'
                ? { maxRequestRetries: SCRAPER_SETTINGS.dgp.maxRequestRetries }
                : {}),
        launchContext: {
            useIncognitoPages: true,
            ...(name === 'lattes' ? {
                launchOptions: { args: ['--disable-blink-features=AutomationControlled', '--disable-dev-shm-usage', '--no-sandbox', '--disable-setuid-sandbox'] },
            } : {}),
        },
        browserPoolOptions: {
            useFingerprints: name !== 'dgp',
            maxOpenPagesPerBrowser: name === 'lattes' ? 1 : 5,
            retireBrowserAfterPageCount: name === 'lattes' ? 5 : 15,
            ...(name === 'lattes' ? {
                fingerprintOptions: {
                    fingerprintGeneratorOptions: { browsers: ['chrome' as const], devices: ['desktop' as const], operatingSystems: ['windows' as const] },
                },
            } : {}),
        },
        preNavigationHooks: [async ({ page }, gotoOptions) => {
            // O espelho DGP precisa concluir o carregamento antes da leitura dos detalhes.
            gotoOptions.waitUntil = name === 'dgp' ? 'load' : 'domcontentloaded';
            const context = page.context();
            if (routedContexts.has(context)) return;
            await context.route('**/*', route => blockedResources.has(route.request().resourceType())
                ? route.abort()
                : route.continue());
            routedContexts.add(context);
        }],
    };
}

// Use process.cwd() to ensure paths are relative to the project root, not the file location
export const ROOT_DIR = process.cwd();
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
export const RAW_DATA_DIR = path.join(DATA_DIR, 'raw-data');
export const DGP_DATA_DIR = path.join(RAW_DATA_DIR, 'dgp');
export const LATTES_DATA_DIR = path.join(RAW_DATA_DIR, 'lattes');
export const LATTES_DIAGNOSTICS_DIR = path.join(DATA_DIR, 'diagnostics', 'lattes');
export const SIMCC_DATA_DIR = path.join(DATA_DIR, 'simcc');
export const SIMCC_RAW_DATA_DIR = path.join(SIMCC_DATA_DIR, 'raw-data');
export const SIMCC_DGP_DATA_DIR = path.join(SIMCC_RAW_DATA_DIR, 'dgp');
export const IMAGE_DIR = path.resolve(ROOT_DIR, '../api/static');
export const CRAWLER_STORAGE_ROOT_DIR = path.join(ROOT_DIR, 'storage');

export type CrawlerStorageName = 'dgp' | 'lattes' | 'discovery';

export const CRAWLER_STORAGE_DIRS: Record<CrawlerStorageName, string> = {
    dgp: path.join(CRAWLER_STORAGE_ROOT_DIR, 'dgp'),
    lattes: path.join(CRAWLER_STORAGE_ROOT_DIR, 'lattes'),
    discovery: path.join(CRAWLER_STORAGE_ROOT_DIR, 'discovery'),
};

export function getDgpDataDir(scope: DataScope = 'default') {
    return scope === 'simcc' ? SIMCC_DGP_DATA_DIR : DGP_DATA_DIR;
}

[DATA_DIR, RAW_DATA_DIR, DGP_DATA_DIR, LATTES_DATA_DIR, LATTES_DIAGNOSTICS_DIR, SIMCC_DGP_DATA_DIR, IMAGE_DIR, CRAWLER_STORAGE_ROOT_DIR, ...Object.values(CRAWLER_STORAGE_DIRS)].forEach(dir => {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
});

export function saveJson(data: any, dir: string, fileName: string) {
    const filePath = path.join(dir, `${fileName}.json`);
    const json = JSON.stringify(data, null, 2);
    fs.writeFileSync(filePath, json, 'utf-8');
    return Buffer.byteLength(json, 'utf-8');
}

/** Evita que leitores encontrem um JSON parcialmente escrito. */
export function saveJsonAtomically(data: unknown, dir: string, fileName: string, immutable = false): number {
    const json = JSON.stringify(data, null, 2);
    const target = path.join(dir, `${fileName}.json`);
    const temporary = path.join(dir, `.${fileName}.${randomUUID()}.tmp`);
    try {
        fs.writeFileSync(temporary, json, { encoding: 'utf-8', flag: 'wx' });
        if (immutable) fs.linkSync(temporary, target);
        else fs.renameSync(temporary, target);
    } finally {
        fs.rmSync(temporary, { force: true });
    }
    return Buffer.byteLength(json, 'utf-8');
}

export function createCrawlerConfig(storageName: CrawlerStorageName, executionId?: string) {
    if (executionId && !/^[a-zA-Z0-9-]+$/.test(executionId)) throw new Error('Identificador de storage invalido.');
    return new Configuration({
        purgeOnStart: false,
        storageClientOptions: {
            localDataDirectory: executionId
                ? path.join(CRAWLER_STORAGE_DIRS[storageName], executionId)
                : CRAWLER_STORAGE_DIRS[storageName],
        },
    });
}

export async function purgeCrawlerStorage(config: Configuration) {
    await purgeDefaultStorages(config);
}
