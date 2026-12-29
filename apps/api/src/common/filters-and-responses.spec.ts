import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { lastValueFrom, of, throwError } from 'rxjs';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { OmitAuditFieldsInterceptor, omitAuditFields } from './interceptors/omit-audit-fields.interceptor';
import { FindAllProducoesDto } from '../resources/producoes/dto/find-all-producoes.dto';
import { FindProducoesByPesquisadorQueryDto } from '../resources/pesquisadores/dto/find-producoes-by-pesquisador-query.dto';
import { ProducoesService } from '../resources/producoes/producoes.service';
import { UfController } from '../resources/uf/uf.controller';

describe('Filtros de producoes', () => {
  it('aceita filtros novos tambem na subrota de producoes do pesquisador', async () => {
    for (const Type of [FindAllProducoesDto, FindProducoesByPesquisadorQueryDto]) {
      const query = plainToInstance(Type, { qualis: ' b3 ', issn: '1234-567x' });
      expect(await validate(query)).toHaveLength(0);
      expect(query.qualis).toBe('B3');
      expect(query.issn).toBe('1234-567X');
    }
    expect(await validate(plainToInstance(FindAllProducoesDto, { qualis: 'A9', issn: 'invalido' }))).toHaveLength(2);
  });

  it.each(['1234567X', '1234-567X'])('combina qualis e ISSN %s com os demais filtros e contagem', async issn => {
    const prisma = { producao: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) } };
    const cache = { wrap: jest.fn() };
    const service = new ProducoesService(prisma as never, {} as never, cache as never);
    const query = plainToInstance(FindAllProducoesDto, { qualis: 'B3', issn, ano: '2020', pesquisadorId: 'p1' });
    const result = await service.findAll(query);
    const where = prisma.producao.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ qualis: 'B3', ano: 2020,
      issn: { in: ['1234567X', '1234-567X'], mode: 'insensitive' },
      autores: { some: { AND: [{ pesquisadorId: 'p1' }, {}] } },
    });
    expect(prisma.producao.count).toHaveBeenCalledWith({ where });
    expect(cache.wrap).not.toHaveBeenCalled();
    expect(result.meta.totalItems).toBe(0);
  });
});

describe('Remocao global de auditoria', () => {
  it('limpa niveis aninhados e dados de cache sem mutar a origem ou perder datas de dominio', async () => {
    const date = new Date('2026-09-06T12:00:00Z');
    const input = { criadoEm: date, dataInicio: date, dataFim: null, data: [{ atualizadoEm: date, ano: 2020,
      nested: { criadoEm: date, ativo: false, total: 0, texto: 'criadoEm' } }], meta: { totalItems: 1 } };
    const result = await lastValueFrom(new OmitAuditFieldsInterceptor().intercept({} as never, { handle: () => of(input) }));
    expect(result).toEqual({ dataInicio: date, dataFim: null, data: [{ ano: 2020,
      nested: { ativo: false, total: 0, texto: 'criadoEm' } }], meta: { totalItems: 1 } });
    expect(input.criadoEm).toBe(date);
    expect(omitAuditFields(date)).toBe(date);
    const buffer = Buffer.from('arquivo');
    expect(omitAuditFields(buffer)).toBe(buffer);
  });

  it('preserva falhas do handler', async () => {
    const error = new Error('falha');
    await expect(lastValueFrom(new OmitAuditFieldsInterceptor().intercept({} as never, { handle: () => throwError(() => error) }))).rejects.toBe(error);
  });
});

it('UF expoe apenas a listagem GET /uf', () => {
  const handlers = Object.getOwnPropertyNames(UfController.prototype).filter(name => name !== 'constructor');
  expect(handlers).toEqual(['findAll']);
  expect(Reflect.getMetadata(PATH_METADATA, UfController)).toBe('uf');
  expect(Reflect.getMetadata(METHOD_METADATA, UfController.prototype.findAll)).toBe(RequestMethod.GET);
});
