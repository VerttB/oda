import { readdir, lstat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { collectionFileName, CollectionRetentionResult, DataScope, etlGroupJobId, etlResearcherJobId, parseCollectionFileName } from '@oda/queue';
import { getEtlDataPaths } from '../commom/config';
import type { EtlQueueRepository } from './etlRepository';

type Queue = { getJob(id: string): Promise<{ getState(): Promise<string> } | null | undefined> };

async function listJsons(dir: string) {
    try {
        const entries = await readdir(dir, { withFileTypes: true });
        return entries.filter(entry => entry.isFile() && parseCollectionFileName(entry.name)).map(entry => ({
            path: path.join(dir, entry.name), name: entry.name, ...parseCollectionFileName(entry.name)!,
        }));
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
    }
}

/** Limpa somente arquivos substituídos por uma coleta confirmada já carregada no mesmo host. */
export async function retainCollectionFiles(scope: DataScope, repository: Pick<EtlQueueRepository, 'publishedVersions'>,
    groups: Queue, researchers: Queue, apply = false, assertActive: () => void = () => {}): Promise<CollectionRetentionResult> {
    assertActive();
    const paths = getEtlDataPaths(scope);
    const result = { scope, apply, arquivos: 0, bytes: 0, removidos: 0 };
    for (const [kind, raw, queue] of [['dgp', paths.dgpDir, groups], ['lattes', paths.lattesDir, researchers]] as const) {
        if (scope === 'simcc' && kind === 'lattes') continue;
        assertActive();
        const processedDir = path.join(paths.processedDataDir, kind);
        const processed = await listJsons(processedDir);
        const rawFiles = await listJsons(raw);
        const files = [...processed, ...rawFiles];
        const latestProcessed = new Map<string, bigint>();
        for (const file of processed) {
            if (file.version > (latestProcessed.get(file.id) ?? 0n)) latestProcessed.set(file.id, file.version);
        }
        const candidates = files.filter(file => file.version < (latestProcessed.get(file.id) ?? 0n));
        // Uma primeira coleta ou um acervo já limpo não exige consulta ao banco/Redis por entidade.
        const ids = [...new Set(candidates.map(file => file.id))];
        if (!ids.length) continue;
        assertActive();
        const versions = await repository.publishedVersions(kind, ids, assertActive);
        const processedNames = new Set(processed.map(file => file.name));
        const safeIds = new Map<string, bigint>();
        for (const [id, version] of versions) {
            if (version && processedNames.has(collectionFileName(id, version))) safeIds.set(id, version);
        }
        const busy = new Map<string, boolean>();
        for (const file of candidates) {
            assertActive();
            const version = safeIds.get(file.id);
            if (!version || file.version >= version) continue;
            if (!busy.has(file.id)) {
                const job = await queue.getJob(kind === 'dgp' ? etlGroupJobId(file.id) : etlResearcherJobId(file.id));
                const state = job ? await job.getState() : null;
                busy.set(file.id, state !== null && state !== 'completed' && state !== 'failed');
            }
            if (busy.get(file.id)) continue;
            try {
                const info = await lstat(file.path);
                if (!info.isFile()) continue;
                if (apply) {
                    assertActive();
                    await unlink(file.path);
                    result.removidos++;
                }
                result.arquivos++;
                result.bytes += info.size;
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
        }
    }
    return result;
}
