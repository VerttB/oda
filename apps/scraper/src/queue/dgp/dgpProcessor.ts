import '../env';
import { assertJobActive, assertQueueScope, collectionFileName, QUEUE_NAMES, DGP_QUEUE_SETTINGS, JOB_NAMES, normalizeDataScope, SandboxedJob, ScrapeDgpGroupJob, UnrecoverableError, validateScrapeDgpGroupJob } from '@oda/queue';
import { FilaExtracaoStatus } from '@oda/database';
import { prisma } from '../../common/database';
import { DgpQueueRepository } from './dgpRepository';
import { collectDgpJob } from './dgpSingleGroup';
import type { DgpProgressUpdate } from '../../scrapers/dgpScraper';
import { isDgpLoginRedirectError } from '../../common/dgpPageContent';
import { getDgpDataDir, saveJsonAtomically, SCRAPER_SETTINGS } from '../../common/config';
import { sleep } from '../../common/utils';

const repository = new DgpQueueRepository(prisma);

export default async function processDgpJob(job: SandboxedJob<ScrapeDgpGroupJob>, _token?: string, signal?: AbortSignal) {
    assertJobActive(signal);
    try {
        validateScrapeDgpGroupJob(job.data);
        assertQueueScope(job.queueName, QUEUE_NAMES.DGP_SCRAPER, job.data.scope);
        if (job.name !== JOB_NAMES.SCRAPE_DGP_GROUP) throw new Error('Tipo de job DGP desconhecido.');
    } catch (error) {
        throw new UnrecoverableError(error instanceof Error ? error.message : String(error));
    }
    const { cached, fence } = await repository.begin(job.data, () => assertJobActive(signal));
    assertJobActive(signal);
    if (cached) return cached;
    const scope = normalizeDataScope(job.data.scope);
    const fileName = collectionFileName(job.data.dgpId, fence.generation);
    const reportProgress = async (progress: DgpProgressUpdate) => {
        assertJobActive(signal);
        try {
            await job.updateProgress({ ...progress, progressoEm: new Date().toISOString() });
        } catch (error) {
            console.warn('[DGP Worker] Nao foi possivel atualizar o progresso do job.', {
                jobId: job.id,
                erro: error instanceof Error ? error.message : String(error),
            });
        }
        assertJobActive(signal);
    };
    await reportProgress({
        etapa: 'INICIANDO', percentual: 0,
        itensProcessados: null, itensTotal: null,
    });
    try {
        let collectionError: unknown;
        let result: Awaited<ReturnType<typeof collectDgpJob>>;
        try {
            result = await collectDgpJob(job.data.dgpId, reportProgress, scope, {
                fileName,
                publish: data => repository.publishCollection(job.data, fence, async tx => {
                    assertJobActive(signal);
                    let pesquisadoresEnfileirados = 0;
                    if (scope === 'default') {
                        const validMembers = (data.membros as Array<{ lattes: string; nome: string }>)
                            .filter(member => /^\d{16}$/.test(member.lattes));
                        if (validMembers.length !== data.membros.length) {
                            console.warn('[DGP Worker] Membros sem ID Lattes válido preservados no JSON.', { quantidade: data.membros.length - validMembers.length });
                        }
                        const members = [...new Map(validMembers.map(member => [member.lattes, member])).values()];
                        if (members.length) {
                            await tx.filaExtracaoPesquisador.createMany({ data: members.map(member => ({ lattesId: member.lattes, nome: member.nome })), skipDuplicates: true });
                            pesquisadoresEnfileirados = await tx.filaExtracaoPesquisador.count({ where: {
                                lattesId: { in: members.map(member => member.lattes) }, status: FilaExtracaoStatus.PENDENTE,
                            } });
                        }
                    }
                    assertJobActive(signal);
                    const tamanhoTotalBytes = saveJsonAtomically(data, getDgpDataDir(scope), fileName.slice(0, -5), true);
                    return { tamanhoTotalBytes, pesquisadoresEnfileirados };
                }),
            }, signal);
        } catch (error) {
            collectionError = error;
            throw error;
        } finally {
            if (!signal?.aborted && !isDgpLoginRedirectError(collectionError)) {
                console.log('[DGP Worker] Aguardando antes do proximo grupo.', {
                    dgpId: job.data.dgpId,
                    esperaMs: DGP_QUEUE_SETTINGS.interGroupDelayMs,
                });
                await sleep(DGP_QUEUE_SETTINGS.interGroupDelayMs);
            }
        }
        assertJobActive(signal);
        await repository.settle(job.data, result, undefined, 0, fence);
        await reportProgress({
            etapa: 'CONCLUIDO', percentual: 100,
            itensProcessados: null, itensTotal: null,
        });
        return result;
    } catch (error) {
        assertJobActive(signal);
        job.log(error instanceof Error ? error.message : String(error));
        if (isDgpLoginRedirectError(error)) {
            console.warn('[DGP Worker] Login detectado; aguardando antes da proxima coleta.', {
                dgpId: job.data.dgpId,
                esperaMs: SCRAPER_SETTINGS.dgp.loginRetryDelayMs,
            });
            await sleep(SCRAPER_SETTINGS.dgp.loginRetryDelayMs);
        }
        throw error;
    }
}
