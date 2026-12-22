import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { Worker } from 'bullmq';

/** Registra o atraso do processo responsável pela renovação sem alterar o job. */
export function observeWorkerLocks(worker: Worker, componente: string): void {
  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  let inicioAmostra = Date.now();
  worker.on('lockRenewalFailed', jobIds => {
    const agora = Date.now();
    console.warn(`[${componente}] Renovacao de lock recusada pelo Redis.`, {
      fila: worker.name,
      worker: worker.opts.name ?? null,
      jobIds,
      amostraMs: agora - inicioAmostra,
      atrasoMaximoEventLoopMs: Math.round(lag.max / 1e6),
    });
    inicioAmostra = agora;
    lag.reset();
  });
  worker.on('closed', () => lag.disable());
}

/** O cancelamento é cooperativo: processadores precisam verificar o sinal. */
export function cancelJobsOnLockLoss(worker: Worker): void {
  worker.on('lockRenewalFailed', jobIds => {
    for (const jobId of jobIds) worker.cancelJob(jobId, 'Lock perdido.');
  });
}

export function assertJobActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error('Lock do job perdido; tentativa interrompida.');
}
