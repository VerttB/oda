import type { Prisma } from '../generated/prisma';
import { beginPipelineItem } from './pipelineTelemetry';

export type PipelineFence = { key: string; generation: bigint; pipelineId: string; itemId: string };

export class StaleCollectionVersionError extends Error {
  constructor() { super('Versão de coleta substituída por uma versão mais recente.'); }
}

/** A geração pertence à entidade e continua crescente mesmo entre pipelines. */
export async function claimPipelineFence(tx: Prisma.TransactionClient, key: string, pipelineId: string, itemId: string, sourceVersion = 0n): Promise<PipelineFence> {
  await beginPipelineItem(tx, pipelineId, itemId);
  const rows = await tx.$queryRaw<Array<{ geracao: bigint }>>`
    INSERT INTO pipeline_fence(chave, geracao, pipeline_log_id, pipeline_item_id, versao_fonte)
    VALUES (${key}, 1, ${pipelineId}, ${itemId}, ${sourceVersion})
    ON CONFLICT (chave) DO UPDATE SET
      geracao = pipeline_fence.geracao + 1,
      pipeline_log_id = EXCLUDED.pipeline_log_id,
      pipeline_item_id = EXCLUDED.pipeline_item_id,
      versao_fonte = EXCLUDED.versao_fonte,
      atualizado_em = CURRENT_TIMESTAMP
    WHERE pipeline_fence.versao_fonte <= EXCLUDED.versao_fonte
    RETURNING geracao
  `;
  if (rows.length !== 1) throw new StaleCollectionVersionError();
  return { key, generation: rows[0].geracao, pipelineId, itemId };
}

/** Mantém a posse bloqueada até que a transação de publicação termine. */
export async function assertPipelineFence(tx: Prisma.TransactionClient, fence: PipelineFence): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ geracao: bigint; pipeline_log_id: string; pipeline_item_id: string }>>`
    SELECT geracao, pipeline_log_id, pipeline_item_id FROM pipeline_fence
    WHERE chave = ${fence.key} FOR UPDATE
  `;
  if (rows.length !== 1 || rows[0].geracao !== fence.generation
      || rows[0].pipeline_log_id !== fence.pipelineId || rows[0].pipeline_item_id !== fence.itemId) {
    throw new Error('Tentativa substituída; publicação recusada.');
  }
}
