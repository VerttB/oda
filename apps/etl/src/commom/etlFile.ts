import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { getEtlDataPaths } from './config';
import { parseCollectionFileName, type DataScope } from '@oda/queue';
import { assertPipelineFence, type PipelineFence, type PrismaClient } from '@oda/database';

export type EtlFileKind = 'dgp' | 'lattes';

export class EtlInputError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'EtlInputError';
    }
}

export function hashFile(filePath: string): string {
    return createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function inspectEtlFile(filePath: string) {
    const stats = fs.statSync(filePath);
    if (!stats.isFile()) throw new EtlInputError(`O caminho nao aponta para um arquivo: ${filePath}`);
    return { arquivoJson: path.basename(filePath), tamanhoBytes: stats.size, hashArquivo: hashFile(filePath) };
}

// O despacho roda no processo que renova locks: ler milhares de arquivos de
// forma síncrona impediria o event loop de executar a renovação no prazo.
export async function inspectEtlFileAsync(filePath: string) {
    const stats = await fs.promises.stat(filePath);
    if (!stats.isFile()) throw new EtlInputError(`O caminho nao aponta para um arquivo: ${filePath}`);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk);
    return { arquivoJson: path.basename(filePath), tamanhoBytes: stats.size, hashArquivo: hash.digest('hex') };
}

export function resolveEtlFile(kind: EtlFileKind, fileName: string, scope: DataScope = 'default'): string {
    if (path.basename(fileName) !== fileName || !fileName.toLowerCase().endsWith('.json')) {
        throw new EtlInputError('Informe apenas o nome do arquivo JSON.');
    }
    const paths = getEtlDataPaths(scope);
    const rawDir = kind === 'dgp' ? paths.dgpDir : paths.lattesDir;
    const candidates = [path.join(rawDir, fileName), path.join(paths.processedDataDir, kind, fileName)];
    const found = candidates.find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    if (!found) throw new Error(`Arquivo ETL nao encontrado em raw-data nem processed-data: ${fileName}`);
    return found;
}

export async function resolveEtlFileAsync(kind: EtlFileKind, fileName: string, scope: DataScope = 'default'): Promise<string> {
    if (path.basename(fileName) !== fileName || !fileName.toLowerCase().endsWith('.json')) {
        throw new EtlInputError('Informe apenas o nome do arquivo JSON.');
    }
    const paths = getEtlDataPaths(scope);
    const rawDir = kind === 'dgp' ? paths.dgpDir : paths.lattesDir;
    for (const candidate of [path.join(rawDir, fileName), path.join(paths.processedDataDir, kind, fileName)]) {
        try {
            if ((await fs.promises.stat(candidate)).isFile()) return candidate;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
    }
    throw new Error(`Arquivo ETL nao encontrado em raw-data nem processed-data: ${fileName}`);
}

export function assertFileHash(filePath: string, expectedHash: string, expectedSize: number) {
    const current = inspectEtlFile(filePath);
    if (current.tamanhoBytes !== expectedSize || current.hashArquivo !== expectedHash) {
        throw new EtlInputError(`O arquivo ${current.arquivoJson} mudou depois de ser enfileirado.`);
    }
}

export async function assertLegacyCollection(db: PrismaClient, kind: EtlFileKind, id: string, fileName: string) {
    if ((parseCollectionFileName(fileName)?.version ?? 0n) > 0n) throw new EtlInputError('Use o comando queue:etl enqueue para processar coletas versionadas.');
    const fence = await db.pipelineFence.findUnique({ where: { chave: `${kind === 'dgp' ? 'etl:grupo' : 'etl:pesquisador'}:${id}` }, select: { versaoFonte: true } });
    if (fence && fence.versaoFonte > 0n) throw new EtlInputError('Uma versão mais recente já chegou ao ETL. Use queue:etl enqueue.');
}

export function moveEtlFileToProcessed(sourcePath: string, kind: EtlFileKind, scope: DataScope = 'default', expectedHash?:string): boolean {
    if(expectedHash && hashFile(sourcePath)!==expectedHash) throw new EtlInputError('Arquivo alterado durante a carga; preservado em raw para nova execução.');
    const destinationDir = path.join(getEtlDataPaths(scope).processedDataDir, kind);
    fs.mkdirSync(destinationDir, { recursive: true });
    const destinationPath = path.join(destinationDir, path.basename(sourcePath));
    if (path.resolve(sourcePath) === path.resolve(destinationPath)) return false;

    if (fs.existsSync(destinationPath)) {
        if (hashFile(sourcePath) !== hashFile(destinationPath)) {
            if ((parseCollectionFileName(path.basename(sourcePath))?.version ?? 0n) > 0n) {
                throw new EtlInputError('O arquivo de coleta versionado já existe com conteúdo diferente; ambos foram preservados.');
            }
            // Mantém a versão anterior por hash antes de publicar a recoleta.
            const versions = path.join(destinationDir, '.versions', path.basename(sourcePath, '.json'));
            fs.mkdirSync(versions, { recursive: true });
            const previousHash = hashFile(destinationPath);
            const previousPath = path.join(versions, `${previousHash}.json`);
            if (!fs.existsSync(previousPath)) fs.copyFileSync(destinationPath, previousPath, fs.constants.COPYFILE_EXCL);
            if (hashFile(previousPath) !== previousHash) throw new Error('Arquivo histórico inconsistente.');
            fs.renameSync(sourcePath, destinationPath);
            return true;
        }
        fs.unlinkSync(sourcePath);
        return true;
    }

    fs.renameSync(sourcePath, destinationPath);
    return true;
}

/** Serializa a publicação local com a aquisição da próxima geração no banco. */
export async function moveEtlFileWithFence(
    db: PrismaClient, sourcePath: string, kind: EtlFileKind, scope: DataScope,
    expectedHash: string, assertActive: () => void, fence?: PipelineFence,
): Promise<boolean> {
    if (!fence) return moveEtlFileToProcessed(sourcePath, kind, scope, expectedHash);
    return db.$transaction(async tx => {
        await assertPipelineFence(tx, fence);
        assertActive();
        return moveEtlFileToProcessed(sourcePath, kind, scope, expectedHash);
    }, { maxWait: 15000, timeout: 60000 });
}
