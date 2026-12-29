import { SIMCC_LISTA_INSTITUICOES_WHERE } from '@oda/database';
import { FindAllInstituicaoDto } from './dto/find-all-instituicao.dto';
import { InstituicaoService } from './instituicao.service';

describe('InstituicaoService', () => {
  it('valida UUID do estado e normaliza UF', () => {
    const query = FindAllInstituicaoDto.schema.parse({ estadoId: '660d5a21-0398-49a8-a7c0-a63c6c7c754a', uf: ' ba ' });
    expect(query.uf).toBe('BA');
    expect(FindAllInstituicaoDto.schema.safeParse({ estadoId: 'BA', uf: 'Bahia' }).success).toBe(false);
  });

  function institutionSetup() {
    const summary = { id: 'i1', nome: 'Universidade', sigla: 'UNI', imageUrl: null,
      estado: { id: 'e1', nome: 'Bahia', sigla: 'BA', regiao: 'Nordeste' } };
    const record = { ...summary, estadoId: 'e1', criadoEm: new Date(), atualizadoEm: new Date(),
      estado: { ...summary.estado, criadoEm: new Date() },
      _count: { gruposPesquisaVinculos: 1 },
      gruposPesquisaVinculos: [{ grupoId: 'g1', instituicaoId: 'i1', tipoRelacao: 'PARCEIRA', unidade: 'Campus', unidadeUf: null,
        grupoPesquisa: { id: 'g1', dgpId: '123', nome: 'Grupo', situacao: 'CERTIFICADO', uf: 'PE', cidade: null } }],
    };
    const prisma = { instituicao: { findMany: jest.fn().mockResolvedValue([summary]), count: jest.fn().mockResolvedValue(1),
      findUniqueOrThrow: jest.fn().mockResolvedValue(record) } };
    const cache = { wrap: jest.fn(async (_key, factory) => factory()) };
    return { prisma, cache, service: new InstituicaoService(prisma as never, cache as never) };
  }

  it('instituicao retorna grupos diretos com tipo e unidade, sem IDs ou auditoria duplicados', async () => {
    const { service } = institutionSetup();
    const result = await service.findOne('i1');
    expect(result.gruposPesquisa[0]).toEqual({ id: 'g1', dgpId: '123', nome: 'Grupo', situacao: 'CERTIFICADO', uf: 'PE', cidade: null,
      tipoRelacao: 'PARCEIRA', unidade: { nome: 'Campus', uf: null } });
    expect(result.totalGruposPesquisa).toBe(1);
    expect(JSON.stringify(result)).not.toMatch(/"(criadoEm|atualizadoEm|instituicaoId|grupoId|estadoId|_count|gruposPesquisaVinculos)":/);
  });

  it('usa o mesmo filtro de estado na lista e na contagem, selecionando só campos da instituição', async () => {
    const { service, prisma, cache } = institutionSetup();
    const query = FindAllInstituicaoDto.schema.parse({ estadoId: '660d5a21-0398-49a8-a7c0-a63c6c7c754a', uf: 'BA' });
    const result = await service.findAll(query);
    const { where, select } = prisma.instituicao.findMany.mock.calls[0][0];
    expect(where).toEqual({ estadoId: query.estadoId, estado: { sigla: { equals: 'BA', mode: 'insensitive' } } });
    expect(prisma.instituicao.count).toHaveBeenCalledWith({ where });
    expect(select).toEqual({ id: true, nome: true, sigla: true, imageUrl: true, estado: { select: { id: true, nome: true, sigla: true, regiao: true } } });
    expect(result.data[0]).not.toHaveProperty('gruposPesquisa');
    expect(result.data[0]).not.toHaveProperty('totalGruposPesquisa');
    expect(cache.wrap).not.toHaveBeenCalled();
    await service.findAll();
    expect(cache.wrap).toHaveBeenCalledWith('instituicoes:list:v4', expect.any(Function));
  });

  it('combina o recorte SIMCC com o estado na consulta e na contagem', async () => {
    const { prisma, cache, service } = institutionSetup();
    const query = FindAllInstituicaoDto.schema.parse({ uf: 'BA', page: 2, size: 5 });
    const result = await service.findSimcc(query);
    const args = prisma.instituicao.findMany.mock.calls[0][0];

    expect(args.where).toEqual({
      ...SIMCC_LISTA_INSTITUICOES_WHERE,
      estado: { sigla: { equals: 'BA', mode: 'insensitive' } },
    });
    expect(args).toMatchObject({ skip: 5, take: 5 });
    expect(prisma.instituicao.count).toHaveBeenCalledWith({ where: args.where });
    expect(result.meta).toEqual({ page: 2, size: 5, totalItems: 1, totalPages: 1 });
    expect(cache.wrap).not.toHaveBeenCalled();
  });
});
