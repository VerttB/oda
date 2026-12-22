const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

assert.equal(new URL(process.env.DATABASE_URL).hostname, '127.0.0.1');
assert.equal(new URL(process.env.DATABASE_URL).pathname, '/oda_etl_perf_test');
assert.equal(new URL(process.env.REDIS_URL).hostname, '127.0.0.1');
const { PrismaClient, prismaConfig } = require('@oda/database');
const { QueueEvents } = require('bullmq');
const { Worker, createQueueConnection, createEtlResearcherQueue, enqueueEtlResearcher, cancelJobsOnLockLoss } = require('@oda/queue');
const { EtlQueueRepository } = require('../../dist/queue/etlRepository');
const { inspectEtlFile } = require('../../dist/commom/etlFile');
const processResearcherJob = require('../../dist/queue/researchers/researcherProcessor').default;

const prisma = new PrismaClient(prismaConfig);
const root = process.env.SCRAPER_DATA_DIR;
const staleId = '0000000000000099';
const sharedDoi = '10.99999/real-concurrent';
const staleDoi = '10.99999/real-stale';
const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
};
const entered = deferred();
const release = deferred();
const rejected = deferred();
const bothConcurrent = deferred();
let concurrentCalls = 0;
let staleCalls = 0;
let staleStarted = false;

process.env.OPEN_ALEX_KEY = 'fixture-only';
global.fetch = async (input, options) => {
    options?.signal?.throwIfAborted();
    const request = new URL(input);
    if (request.hostname === 'citation.doi.org') {
        const doi = request.searchParams.get('doi');
        if (doi === sharedDoi) {
            if (++concurrentCalls === 2) bothConcurrent.resolve();
            await bothConcurrent.promise;
        }
        if (doi === staleDoi && ++staleCalls === 1) {
            entered.resolve();
            await release.promise;
        }
        return Response.json({ DOI: doi, abstract: 'Resumo sintético', publisher: 'Editora sintética' });
    }
    if (request.hostname === 'api.openalex.org' && request.pathname.startsWith('/works/doi:')) {
        return Response.json({ id: 'https://openalex.org/W1', doi: decodeURIComponent(request.pathname.split('/works/doi:')[1]),
            publication_year: 2024, keywords: [{ id: 'https://openalex.org/keywords/job-test', display_name: 'Teste de fila', score: 0.8 }], topics: [] });
    }
    throw new Error('Requisição externa inesperada.');
};

async function bounded(promise, description, timeout = 20000) {
    const controller = new AbortController();
    try {
        return await Promise.race([promise, sleep(timeout, null, { signal: controller.signal }).then(() => { throw new Error(`Tempo excedido: ${description}`); })]);
    } finally { controller.abort(); }
}

function descriptor(id, doi) {
    const file = path.join(root, 'raw-data', 'lattes', `${id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ lattesId: id, nome: `Pesquisador sintético ${id}`, artigos: [{ titulo: `Obra ${doi}`, ano: 2024, doi }] }));
    return { id, scope: 'default', ...inspectEtlFile(file) };
}

async function main() {
    const queue = createEtlResearcherQueue();
    const events = new QueueEvents(queue.name, { connection: createQueueConnection('worker') });
    const repository = new EtlQueueRepository(prisma);
    const workers = [];
    const options = { connection: createQueueConnection('worker'), concurrency: 1, lockDuration: 3000, lockRenewTime: 500, stalledInterval: 500, maxStalledCount: 1 };
    const processor = async (job, token, signal) => {
        if (job.data.lattesId === staleId && !staleStarted) {
            staleStarted = true;
            // Falha deliberada de entrega do cancelamento: o controle no banco
            // deve barrar a tentativa antiga mesmo se ela continuar executando.
            try {
                await processResearcherJob(job, token, undefined);
                rejected.resolve('publicou indevidamente');
            } catch (error) {
                rejected.resolve(error.message);
                throw error;
            }
            return;
        }
        return processResearcherJob(job, token, signal);
    };
    const enqueue = async descriptors => {
        const batch = await repository.createBatch([], descriptors);
        await repository.sealGroups(batch, []);
        await repository.sealResearchers(batch, batch.researcherJobs);
        return { batch, jobs: await Promise.all(batch.researcherJobs.map(data => enqueueEtlResearcher(data, queue))) };
    };
    try {
        await queue.setGlobalConcurrency(2);
        await events.waitUntilReady();
        for (let i = 0; i < 2; i++) {
            const worker = new Worker(queue.name, processor, options);
            worker.on('error', error => console.log('[Teste Worker]', error.message));
            cancelJobsOnLockLoss(worker);
            workers.push(worker);
            await worker.waitUntilReady();
        }

        const regular = await enqueue([descriptor('0000000000000001', sharedDoi), descriptor('0000000000000002', sharedDoi)]);
        await Promise.all(regular.jobs.map(job => job.waitUntilFinished(events, 30000)));
        const production = await prisma.producao.findUniqueOrThrow({ where: { doi: sharedDoi } });
        assert.ok(production.enriquecida);
        assert.equal(await prisma.producaoPesquisador.count({ where: { producaoId: production.id } }), 2);
        assert.equal(await prisma.execucaoEnriquecimentoProducao.count({ where: { producaoId: production.id } }), 1);
        assert.equal(concurrentCalls, 2, 'As duas tentativas devem se sobrepor antes da persistência.');

        const stale = await enqueue([descriptor(staleId, staleDoi)]);
        const job = stale.jobs[0];
        const finished = job.waitUntilFinished(events, 30000);
        finished.catch(() => {});
        await bounded(entered.promise, 'entrada da tentativa antiga');
        assert.equal(await (await queue.client).del(queue.toKey(`${job.id}:lock`)), 1);
        await finished;
        release.resolve();
        assert.match(await bounded(rejected.promise, 'recusa da tentativa substituída'), /Tentativa substituída/);
        const owner = await prisma.pipelineFence.findUniqueOrThrow({ where: { chave: `etl:pesquisador:${staleId}` } });
        assert.equal(owner.geracao, 2n);
        const itemId = stale.batch.researcherJobs[0].pipelineItemId;
        assert.equal((await prisma.pipelineLogItem.findUniqueOrThrow({ where: { id: itemId } })).status, 'SUCESSO');
        const stored = await prisma.producao.findUniqueOrThrow({ where: { doi: staleDoi } });
        assert.equal(await prisma.producaoPesquisador.count({ where: { producaoId: stored.id } }), 1);
        assert.equal(await prisma.execucaoEnriquecimentoProducao.count({ where: { producaoId: stored.id } }), 1);
        assert.equal(fs.existsSync(path.join(root, 'raw-data', 'lattes', `${staleId}.json`)), false);
        assert.ok(fs.existsSync(path.join(root, 'processed-data', 'lattes', `${staleId}.json`)));
        const completedJob = await queue.getJob(job.id);
        assert.equal(await completedJob.getState(), 'completed');
        console.log('Progresso do job após a recusa da tentativa antiga:', completedJob.progress);
        assert.equal(completedJob.progress.percentual, 100, 'Uma tentativa substituída não pode regredir o progresso de um job concluído.');
        console.log('PASS: workers, Redis, PostgreSQL e JSONs reais, com perda de lock e bloqueio da tentativa antiga após retomada.');
    } finally {
        release.resolve();
        bothConcurrent.resolve();
        await Promise.allSettled(workers.map(worker => worker.close(true)));
        await events.close();
        await queue.close();
        await prisma.$disconnect();
    }
}

main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
