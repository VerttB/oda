import '../env';
import {
    assertJobActive, assertQueueScope, QUEUE_NAMES, EtlGroupJob, JOB_NAMES, normalizeDataScope, SandboxedJob, UnrecoverableError, validateEtlGroupJob,
} from '@oda/queue';
import { assertFileHash, EtlInputError, resolveEtlFile } from '../../commom/etlFile';
import { processGroupEtlFile, GroupEtlProgressUpdate } from '../../dgpEtl';
import { prisma } from '../database';
import { EtlQueueRepository } from '../etlRepository';

const repository = new EtlQueueRepository(prisma);

export default async function processGroupJob(job: SandboxedJob<EtlGroupJob>, _token?: string, signal?: AbortSignal) {
    assertJobActive(signal);
    try {
        validateEtlGroupJob(job.data);
        assertQueueScope(job.queueName, QUEUE_NAMES.ETL_GROUPS, job.data.scope);
        if (job.name !== JOB_NAMES.ETL_GROUP) throw new Error('Tipo de job ETL de grupo desconhecido.');
    } catch (error) {
        throw new UnrecoverableError(error instanceof Error ? error.message : String(error));
    }

    const { cached, fence } = await repository.begin(job.data, () => assertJobActive(signal));
    assertJobActive(signal);
    if (cached) return cached;
    const reportProgress = async (progress: GroupEtlProgressUpdate) => {
        assertJobActive(signal);
        try {
            await job.updateProgress({ ...progress, progressoEm: new Date().toISOString() });
        } catch (error) {
            console.warn('[ETL Grupo] Nao foi possivel atualizar o progresso.', {
                jobId: job.id,
                erro: error instanceof Error ? error.message : String(error),
            });
        }
        assertJobActive(signal);
    };

    try {
        const scope = normalizeDataScope(job.data.scope);
        const filePath = resolveEtlFile('dgp', job.data.arquivoJson, scope);
        assertFileHash(filePath, job.data.hashArquivo, job.data.tamanhoBytes);
        const result = await processGroupEtlFile(filePath, job.data.dgpId, reportProgress, scope, () => assertJobActive(signal), fence);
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
