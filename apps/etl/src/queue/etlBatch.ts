import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    createEtlGroupQueue, createEtlResearcherQueue, DataScope, EtlDispatchJob, EtlDispatchResult,
    collectionFileName, parseCollectionFileName, etlGroupJobId, etlResearcherJobId, validateEtlGroupJob, validateEtlResearcherJob,
} from '@oda/queue';
import { getEtlDataPaths } from '../commom/config';
import { inspectEtlFileAsync, resolveEtlFileAsync } from '../commom/etlFile';
import { reconcileEtlQueues } from './etlDispatch';
import { EtlFileDescriptor, EtlQueueRepository } from './etlRepository';

type GroupQueue = ReturnType<typeof createEtlGroupQueue>;
type ResearcherQueue = ReturnType<typeof createEtlResearcherQueue>;
type EtlKind = 'grupos' | 'pesquisadores';

export async function listDescriptors(kind: EtlKind, ids: string[], scope: DataScope, repository: Pick<EtlQueueRepository, 'publishedVersions'>, assertActive: () => void = () => {}): Promise<EtlFileDescriptor[]> {
    const fileKind = kind === 'grupos' ? 'dgp' : 'lattes';
    const paths = getEtlDataPaths(scope);
    const rawDir = kind === 'grupos' ? paths.dgpDir : paths.lattesDir;
    let names = new Set<string>();
    let selectedIds = [...new Set(ids)];
    if (ids.length) {
        if (selectedIds.some(id => !/^\d{16}$/.test(id))) throw new Error('ID ETL inválido.');
    } else {
        try {
            names = new Set((await fs.promises.readdir(rawDir)).filter(name => parseCollectionFileName(name)));
            selectedIds = [...new Set([...names].map(name => parseCollectionFileName(name)!.id))].sort();
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
    }
    const descriptors: EtlFileDescriptor[] = [];
    const versions = await repository.publishedVersions(fileKind, selectedIds);
    for (const id of selectedIds) {
        assertActive();
        const published = versions.get(id);
        if (published === null) {
            if (ids.length) throw new Error(`A coleta de ${id} já foi substituída por uma versão mais recente.`);
            continue;
        }
        const version = published ?? 0n;
        const name = version > 0n ? collectionFileName(id, version) : `${id}.json`;
        if (!ids.length && !names.has(name)) continue;
        const filePath = ids.length ? await resolveEtlFileAsync(fileKind, name, scope) : path.join(rawDir, name);
        try {
            descriptors.push({ id, scope, ...await inspectEtlFileAsync(filePath) });
        } catch (error) {
            if (ids.length || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
    }
    return descriptors;
}

async function availableGroups(files: EtlFileDescriptor[], queue: GroupQueue, repository: EtlQueueRepository, assertActive: () => void) {
    const available: EtlFileDescriptor[] = [];
    for (const file of files) {
        assertActive();
        const existing = await queue.getJob(etlGroupJobId(file.id));
        if (!existing) { available.push(file); continue; }
        const state = await existing.getState();
        if (state !== 'completed' && state !== 'failed') continue;
        validateEtlGroupJob(existing.data);
        if (!await repository.result(existing.data)) throw new Error(`Reconcile o job ${existing.id} antes de republicar.`);
        assertActive();
        await existing.remove();
        available.push(file);
    }
    return available;
}

async function availableResearchers(files: EtlFileDescriptor[], queue: ResearcherQueue, repository: EtlQueueRepository, assertActive: () => void) {
    const available: EtlFileDescriptor[] = [];
    for (const file of files) {
        assertActive();
        const existing = await queue.getJob(etlResearcherJobId(file.id));
        if (!existing) { available.push(file); continue; }
        const state = await existing.getState();
        if (state !== 'completed' && state !== 'failed') continue;
        validateEtlResearcherJob(existing.data);
        if (!await repository.result(existing.data)) throw new Error(`Reconcile o job ${existing.id} antes de republicar.`);
        assertActive();
        await existing.remove();
        available.push(file);
    }
    return available;
}

export async function prepareEtlBatch(
    data: EtlDispatchJob,
    groupQueue: GroupQueue,
    researcherQueue: ResearcherQueue,
    repository: EtlQueueRepository,
    progress: (etapa: string, percentual: number) => Promise<void>,
    assertActive: () => void = () => {},
): Promise<EtlDispatchResult> {
    assertActive();
    await progress('LENDO_ARQUIVOS', 20);
    await reconcileEtlQueues(groupQueue, researcherQueue, repository);
    assertActive();
    const existing = await repository.getBatch(data.requestId);
    assertActive();
    if (existing) {
        return {
            requestId: data.requestId, pipelineLogId: existing.id,
            grupos: existing.groupJobs.length, pesquisadores: existing.researcherJobs.length,
        };
    }
    const groupFiles = data.tipo === 'TODOS' || data.tipo === 'GRUPOS'
        ? await listDescriptors('grupos', data.ids, data.scope, repository, assertActive) : [];
    const researcherFiles = data.tipo === 'TODOS' || data.tipo === 'PESQUISADORES'
        ? await listDescriptors('pesquisadores', data.ids, data.scope, repository, assertActive) : [];
    const groups = await availableGroups(groupFiles, groupQueue, repository, assertActive);
    const researchers = await availableResearchers(researcherFiles, researcherQueue, repository, assertActive);
    assertActive();
    if (!groups.length && !researchers.length) {
        return { requestId: data.requestId, pipelineLogId: null, grupos: 0, pesquisadores: 0 };
    }

    await progress('CRIANDO_LOTE', 60);
    assertActive();
    const batch = await repository.createBatch(groups, researchers, data.requestId);
    assertActive();
    await progress('PUBLICANDO', 80);
    assertActive();
    await reconcileEtlQueues(groupQueue, researcherQueue, repository);
    assertActive();
    return {
        requestId: data.requestId,
        pipelineLogId: batch.id,
        grupos: groups.length,
        pesquisadores: researchers.length,
    };
}
