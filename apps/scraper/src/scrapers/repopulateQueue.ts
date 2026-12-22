import * as fs from 'fs';
import * as path from 'path';
import { prisma } from '../common/database';
import { DGP_DATA_DIR } from '../common/config';
import { FilaExtracaoStatus } from '@oda/database';
import { log } from 'crawlee';
import { collectionFileName, parseCollectionFileName } from '@oda/queue';

export async function repopulateQueue() {
    log.info(`[Queue] Lendo arquivos locais de grupos DGP em: ${DGP_DATA_DIR}`);

    if (!fs.existsSync(DGP_DATA_DIR)) {
        log.warning(`[Queue] Diretório DGP ${DGP_DATA_DIR} não existe.`);
        return;
    }

    const names = new Set(fs.readdirSync(DGP_DATA_DIR));
    const ids = [...new Set([...names].flatMap(name => { const file = parseCollectionFileName(name); return file ? [file.id] : []; }))];
    const files: string[] = [];
    for (let offset = 0; offset < ids.length; offset += 500) {
        const slice = ids.slice(offset, offset + 500);
        const groups = await prisma.filaExtracaoGrupo.findMany({ where: { dgpId: { in: slice } }, select: { dgpId: true, versaoColeta: true } });
        const versions = new Map(groups.map(group => [group.dgpId, group.versaoColeta]));
        for (const id of slice) {
            const version = versions.get(id) ?? 0n;
            const name = version > 0n ? collectionFileName(id, version) : `${id}.json`;
            if (names.has(name)) files.push(name);
        }
    }
    log.info(`[Queue] Encontrados ${files.length} arquivos JSON.`);

    let addedCount = 0;
    let skippedCount = 0;

    for (const file of files) {
        const filePath = path.join(DGP_DATA_DIR, file);
        try {
            const content = fs.readFileSync(filePath, 'utf-8');
            const data = JSON.parse(content);

            if (!data.membros || !Array.isArray(data.membros)) {
                log.warning(`[Queue] Arquivo ${file} não contém a lista de membros.`);
                continue;
            }

            log.info(`[Queue] Processando membros do grupo: ${data.nome || file}`);

            for (const p of data.membros) {
                if (!p.lattes) {
                    log.warning(`[Queue] Membro ${p.nome} sem ID Lattes no arquivo ${file}. Pulando...`);
                    continue;
                }

                const row = await prisma.filaExtracaoPesquisador.findUnique({
                    where: { lattesId: p.lattes }
                });

                if (!row) {
                    await prisma.filaExtracaoPesquisador.create({
                        data: {
                            lattesId: p.lattes,
                            nome: p.nome,
                            status: FilaExtracaoStatus.PENDENTE
                        }
                    });
                    addedCount++;
                } else {
                    skippedCount++;
                }
            }
        } catch (e: any) {
            log.error(`[Queue] Erro ao processar arquivo ${file}: ${e.message}`);
        }
    }

    const statusCounts = await prisma.filaExtracaoPesquisador.groupBy({
        by: ['status'],
        _count: true
    });
    log.info(`[Queue] Status atual da fila de pesquisadores: ${JSON.stringify(statusCounts)}`);
    log.info(`[Queue] Repopulação concluída. Adicionados: ${addedCount}, Pulados (já existentes): ${skippedCount}`);
}
