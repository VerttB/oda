import { createEtlDispatchQueue, JOB_NAMES } from '@oda/queue';
import { registerEtlRetentionSchedules } from './etlRetentionSchedule';

jest.mock('@oda/queue', () => ({ ...jest.requireActual('@oda/queue'), createEtlDispatchQueue: jest.fn() }));

function queueMock() {
  return { on: jest.fn(), upsertJobScheduler: jest.fn(), removeJobScheduler: jest.fn(), close: jest.fn() };
}

describe('registerEtlRetentionSchedules', () => {
  beforeEach(() => jest.clearAllMocks());

  it('registra um horário por escopo e encerra as conexões de publicação', async () => {
    const general = queueMock();
    const simcc = queueMock();
    (createEtlDispatchQueue as jest.Mock).mockImplementation(scope => scope === 'simcc' ? simcc : general);
    await registerEtlRetentionSchedules(true);
    expect(general.upsertJobScheduler).toHaveBeenCalledWith('etl-collection-retention-default-daily',
      { pattern: '30 7 * * *', tz: 'America/Bahia' }, expect.objectContaining({
        name: JOB_NAMES.ETL_COLLECTION_RETENTION, data: expect.objectContaining({ scope: 'default', tipo: 'TODOS', ids: [] }),
      }));
    expect(simcc.upsertJobScheduler).toHaveBeenCalledWith('etl-collection-retention-simcc-daily',
      { pattern: '45 7 * * *', tz: 'America/Bahia' }, expect.objectContaining({
        name: JOB_NAMES.ETL_COLLECTION_RETENTION, data: expect.objectContaining({ scope: 'simcc', tipo: 'GRUPOS', ids: [] }),
      }));
    expect(general.close).toHaveBeenCalledTimes(1);
    expect(simcc.close).toHaveBeenCalledTimes(1);
  });

  it('desabilita apenas os agendamentos da retenção', async () => {
    const queue = queueMock();
    (createEtlDispatchQueue as jest.Mock).mockReturnValue(queue);
    await registerEtlRetentionSchedules(false);
    expect(queue.removeJobScheduler.mock.calls).toEqual([
      ['etl-collection-retention-default-daily'], ['etl-collection-retention-simcc-daily'],
    ]);
    expect(queue.upsertJobScheduler).not.toHaveBeenCalled();
    expect(queue.close).toHaveBeenCalledTimes(2);
  });
});
