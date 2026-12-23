import { Worker as BullmqWorker, type Job, type JobProgress } from 'bullmq';

const command = 'odaUpdateOwnedProgressV1';
const registeredClients = new WeakSet<object>();

// Mantém o hash e o evento de progresso compatíveis com o BullMQ.
// A verificação do lock e a publicação acontecem juntas na mesma operação Redis.
const updateOwnedProgress = `
    if redis.call('GET', KEYS[1]) ~= ARGV[1] or redis.call('EXISTS', KEYS[2]) == 0 then
        return 0
    end
    local maxEvents = redis.call('HGET', KEYS[4], 'opts.maxLenEvents')
    if not maxEvents then
        maxEvents = 10000
        redis.call('HSET', KEYS[4], 'opts.maxLenEvents', maxEvents)
    end
    redis.call('HSET', KEYS[2], 'progress', ARGV[3])
    redis.call('XADD', KEYS[3], 'MAXLEN', '~', maxEvents, '*',
        'event', 'progress', 'jobId', ARGV[2], 'data', ARGV[3])
    return 1
`;

export class Worker<DataType = any, ResultType = any, NameType extends string = string>
    extends BullmqWorker<DataType, ResultType, NameType> {

    protected override callProcessJob(job: Job<DataType, ResultType, NameType>, token: string, signal?: AbortSignal): Promise<ResultType> {
        // O processo pai também recebe as atualizações enviadas pelo sandbox.
        // Capturar o token aqui protege ambos os tipos de processor sem outra conexão.
        job.updateProgress = async (progress: JobProgress) => {
            if (!job.id || !token) return;
            const client = await this.client;
            if (!registeredClients.has(client)) {
                client.defineCommand(command, { numberOfKeys: 4, lua: updateOwnedProgress });
                registeredClients.add(client);
            }
            const published = await client.runCommand(command, [
                this.toKey(`${job.id}:lock`), this.toKey(job.id), this.keys.events, this.keys.meta,
                token, job.id, JSON.stringify(progress),
            ]);
            // Progresso obsoleto é descartado sem emitir evento nem interromper
            // a limpeza do subprocesso que perdeu o lock.
            if (published === 1) {
                job.progress = progress;
                this.emit('progress', job, progress);
            }
        };
        const processing = super.callProcessJob(job, token, signal);
        if (!signal) return processing;

        // BullMQ aborta o sinal ao perder a posse, mas um processor pode estar
        // aguardando uma operação que não aceita AbortSignal. Sem esta corrida,
        // o job continua rastreado e o LockManager tenta renovar um lock que já
        // não existe a cada ciclo. A promessa original continua observada pela
        // corrida; os processadores ainda precisam respeitar o sinal e o fence
        // de persistência para impedir efeitos tardios.
        let onAbort: (() => void) | undefined;
        const cancelled = new Promise<never>((_resolve, reject) => {
            onAbort = () => reject(new Error('Tentativa interrompida após perder a posse do job.'));
            signal.addEventListener('abort', onAbort, { once: true });
            if (signal.aborted) onAbort();
        });
        return Promise.race([processing, cancelled]).finally(() => {
            if (onAbort) signal.removeEventListener('abort', onAbort);
        });
    }
}
