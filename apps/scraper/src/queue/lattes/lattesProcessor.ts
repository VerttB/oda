import '../env';
import {
    assertJobActive, collectionFileName, JOB_NAMES, SandboxedJob, ScrapeLattesResearcherJob, UnrecoverableError,
    validateScrapeLattesResearcherJob,
} from '@oda/queue';
import { TipoErroColeta } from '@oda/database';
import { prisma } from '../../common/database';
import {
    collectLattesResearcher, LattesCollectionError, LattesProgressUpdate,
} from '../../scrapers/lattesScraper';
import { LattesQueueRepository } from './lattesRepository';
import { LATTES_DATA_DIR, saveJsonAtomically } from '../../common/config';

const repository = new LattesQueueRepository(prisma);

export default async function processLattesJob(job: SandboxedJob<ScrapeLattesResearcherJob>, _token?: string, signal?: AbortSignal) {
    assertJobActive(signal);
    try {
        validateScrapeLattesResearcherJob(job.data);
        if (job.name !== JOB_NAMES.SCRAPE_LATTES_RESEARCHER) throw new Error('Tipo de job Lattes desconhecido.');
    } catch (error) {
        throw new UnrecoverableError(error instanceof Error ? error.message : String(error));
    }
    const { cached, fence } = await repository.begin(job.data, () => assertJobActive(signal));
    assertJobActive(signal);
    if (cached) return cached;
    const reportProgress = async (progress: LattesProgressUpdate) => {
        assertJobActive(signal);
        try {
            await job.updateProgress({ ...progress, progressoEm: new Date().toISOString() });
        } catch (error) {
            console.warn('[Lattes Worker] Nao foi possivel atualizar o progresso.', {
                jobId: job.id,
                erro: error instanceof Error ? error.message : String(error),
            });
        }
        assertJobActive(signal);
    };
    try {
        const fileName = collectionFileName(job.data.lattesId, fence.generation);
        const result = await collectLattesResearcher({ lattesId: job.data.lattesId, nome: job.data.nome }, reportProgress, signal, {
            fileName,
            publishJson: (json, id) => {
                if (id !== job.data.lattesId) throw new Error('ID do JSON não corresponde ao job Lattes.');
                return repository.publishJson(job.data, fence, () => {
                    assertJobActive(signal);
                    return saveJsonAtomically(json, LATTES_DATA_DIR, fileName.slice(0, -5), true);
                });
            },
        });
        assertJobActive(signal);
        await repository.settle(job.data, result, undefined, 0, undefined, fence);
        assertJobActive(signal);
        await reportProgress({ etapa: 'CONCLUIDO', percentual: 100, paginaAtual: null, paginasTotal: null });
        return result;
    } catch (error) {
        assertJobActive(signal);
        job.log(error instanceof Error ? error.message : String(error));
        if (error instanceof LattesCollectionError && error.tipoErro === TipoErroColeta.NAO_ENCONTRADO) {
            await repository.settle(job.data, null, error.message, job.attemptsMade + 1, error.tipoErro, fence);
            throw new UnrecoverableError(error.message);
        }
        throw error;
    }
}
