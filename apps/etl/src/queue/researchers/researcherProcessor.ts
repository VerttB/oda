import '../env';
import {
    assertJobActive, EtlResearcherJob, JOB_NAMES, SandboxedJob, UnrecoverableError, validateEtlResearcherJob,
} from '@oda/queue';
import { assertFileHash, EtlInputError, resolveEtlFile } from '../../commom/etlFile';
import { processResearcherEtlFile, ResearcherEtlProgressUpdate } from '../../lattesEtl';
import { prisma } from '../database';
import { EtlQueueRepository } from '../etlRepository';

const repository = new EtlQueueRepository(prisma);

export default async function processResearcherJob(job: SandboxedJob<EtlResearcherJob>, _token?: string, signal?: AbortSignal) {
    assertJobActive(signal);
    try {
        validateEtlResearcherJob(job.data);
        if (job.name !== JOB_NAMES.ETL_RESEARCHER) throw new Error('Tipo de job ETL de pesquisador desconhecido.');
    } catch (error) {
        throw new UnrecoverableError(error instanceof Error ? error.message : String(error));
    }

    const { cached, fence } = await repository.begin(job.data, () => assertJobActive(signal));
    assertJobActive(signal);
    if (cached) return cached;
    const reportProgress = async (progress: ResearcherEtlProgressUpdate) => {
        assertJobActive(signal);
        try {
            await job.updateProgress({ ...progress, progressoEm: new Date().toISOString() });
        } catch (error) {
            console.warn('[ETL Pesquisador] Nao foi possivel atualizar o progresso.', {
                jobId: job.id,
                erro: error instanceof Error ? error.message : String(error),
            });
        }
        assertJobActive(signal);
    };

    try {
        const filePath = resolveEtlFile('lattes', job.data.arquivoJson);
        assertFileHash(filePath, job.data.hashArquivo, job.data.tamanhoBytes);
        const result = await processResearcherEtlFile(filePath, job.data.lattesId, reportProgress, () => assertJobActive(signal), signal, fence);
        assertJobActive(signal);
        await repository.settle(job.data, result, undefined, 0, fence);
        assertJobActive(signal);
        return result;
    } catch (error) {
        assertJobActive(signal);
        job.log(error instanceof Error ? error.message : String(error));
        if (error instanceof EtlInputError) {
            await repository.settle(job.data, null, error.message, job.attemptsMade + 1, fence);
            throw new UnrecoverableError(error.message);
        }
        throw error;
    }
}
