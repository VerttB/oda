import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { PrismaService } from '@/prisma/prisma.service';
import {
  CreateGruposPesquisaRequest,
  SIMCC_INSTITUTIONS,
  UpdateGruposPesquisaRequest,
  getPagination,
  buildPaginationMeta,
} from '@oda/shared-types';
import { FindAllGruposPesquisaDto } from './dto/find-all-grupos-pesquisa.dto';
import { Prisma, Situacao, TipoRelacaoGrupoInstituicao, SIMCC_SEDE_WHERE } from '@oda/database';
import { LangchainGatewayService } from '../langchain/langchain.service';
import { toGrupoPesquisaResponse } from './grupos-pesquisa.response';
import { validateSearchQuery, withoutSearchControls } from '@/common/search/semantic-query';
import { searchNamePage } from '@/common/search/name-page';
import { groupNameSearchSource } from './search/name-search';
const GRUPOS_PESQUISA_LIST_CACHE_KEY = 'grupos-pesquisa:list:v3';

const grupoPesquisaInclude = {
  instituicoes: { include: { instituicao: { include: { estado: true } } } },
  areaConhecimento: true,
  areasConhecimento: { include: { area: true } },
} satisfies Prisma.GrupoPesquisaInclude;

@Injectable()
export class GruposPesquisaService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly langchainService: LangchainGatewayService,
    @Inject(CACHE_MANAGER)
    private readonly cacheManager: Cache,
  ) { }

  async create(createGruposPesquisa: CreateGruposPesquisaRequest) {
    const { instituicoes, situacao, ...grupoData } = createGruposPesquisa;

    const grupo = await this.prismaService.$transaction(async (tx) => {
      const created = await tx.grupoPesquisa.create({
        data: {
          ...grupoData,
          situacao: situacao as Situacao,
        },
      });
      await this.syncGrupoInstituicoes(
        tx,
        created.id,
        instituicoes,
      );

      return tx.grupoPesquisa.findUniqueOrThrow({
        where: { id: created.id },
        include: grupoPesquisaInclude,
      });
    });

    await this.cacheManager.del(GRUPOS_PESQUISA_LIST_CACHE_KEY);
    return toGrupoPesquisaResponse(grupo);
  }

  async findAll(query?: FindAllGruposPesquisaDto) {
    return this.list(query);
  }

  async findSimcc(query?: FindAllGruposPesquisaDto) {
    return this.list(query, true);
  }

  private async list(query?: FindAllGruposPesquisaDto, simcc = false) {
    if (query?.q && !query.modoBusca) query = { ...query, modoBusca: 'textual' };
    validateSearchQuery(query);
    const nameQuery = query?.nome ?? (query?.modoBusca === 'textual' ? query.q : undefined);
    if (query && nameQuery && query.modoBusca !== 'semantica') {
      return this.listByName(query, nameQuery, simcc);
    }
    const where: Prisma.GrupoPesquisaWhereInput = {};
    const andConditions: Prisma.GrupoPesquisaWhereInput[] = [];
    const pagination = getPagination(query);
    const orderBy = [
      { [query?.ordenarPor ?? 'nome']: query?.ordem ?? 'asc' },
      { id: 'asc' as const },
    ] as Prisma.GrupoPesquisaOrderByWithRelationInput[];
    const hasCustomOrdering = Boolean(query?.ordenarPor || query?.ordem);

    if (query) {
      if (query.situacao) {
        where.situacao = query.situacao;
      }
      if (query.anoFormacao) {
        where.anoFormacao = query.anoFormacao;
      }
      if (query.areaConhecimentoId) {
        if (query.incluirSubareas) {
          const areas = await this.prismaService.$queryRaw<{ id: string }[]>`
            WITH RECURSIVE descendentes AS (
              SELECT id FROM public.area_conhecimento WHERE id = ${query.areaConhecimentoId}
              UNION
              SELECT a.id FROM public.area_conhecimento a
              JOIN descendentes d ON a.area_pai_id = d.id
            ) SELECT id FROM descendentes
          `;
          where.areaConhecimentoId = { in: areas.map(area => area.id) };
        } else {
          where.areaConhecimentoId = query.areaConhecimentoId;
        }
      }
      if (query.estadoId) {
        andConditions.push({
          instituicoes: { some: { instituicao: { estadoId: query.estadoId } } },
        });
      }
      if (query.cidade) {
        where.cidade = { contains: query.cidade, mode: 'insensitive' };
      }
      if (query.uf) {
        where.uf = { equals: query.uf, mode: 'insensitive' };
      }
    }
    if (query?.instituicaoId || simcc) {
      const vinculo: Prisma.GrupoPesquisaInstituicaoWhereInput = {
        tipoRelacao: TipoRelacaoGrupoInstituicao.SEDE,
        ...(query?.instituicaoId ? { instituicaoId: query.instituicaoId } : {}),
        ...(simcc ? SIMCC_SEDE_WHERE : {}),
      };
      andConditions.push({ instituicoes: { some: vinculo } });
    }
    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    if (query?.modoBusca === 'semantica') {
      const filters = withoutSearchControls(query as unknown as Record<string, unknown>);
      if (simcc) {
        filters.simcc = true;
        filters.simccSiglas = SIMCC_INSTITUTIONS
          .filter(item => item.sigla !== 'FIOCRUZ')
          .map(item => item.sigla);
      }
      const { results, totalItems } = await this.langchainService.semanticSearch(
        query.q!, 'GRUPO_PESQUISA', pagination.size, pagination.skip, filters,
      );
      const ids = results.map(result => result.sourceId);
      const grupos = ids.length === 0 ? [] : await this.prismaService.grupoPesquisa.findMany({
        where: { id: { in: ids } },
        include: grupoPesquisaInclude,
        omit: { criadoEm: true, atualizadoEm: true },
      });
      const gruposPorId = new Map(grupos.map(grupo => [grupo.id, grupo]));

      return {
        data: ids.flatMap(id => {
          const grupo = gruposPorId.get(id);
          return grupo ? [toGrupoPesquisaResponse(grupo)] : [];
        }),
        meta: buildPaginationMeta(pagination, totalItems),
      };
    }

    if (Object.keys(where).length > 0 || !pagination.isDefault || hasCustomOrdering) {
      const [data, totalItems] = await Promise.all([
        this.prismaService.grupoPesquisa.findMany({
          where,
          skip: pagination.skip,
          take: pagination.take,
          orderBy,
          include: grupoPesquisaInclude,
          omit: { criadoEm: true, atualizadoEm: true },
        }),
        this.prismaService.grupoPesquisa.count({ where }),
      ]);
      return {
        data: data.map(toGrupoPesquisaResponse),
        meta: buildPaginationMeta(pagination, totalItems),
      };
    }

    return this.cacheManager.wrap(GRUPOS_PESQUISA_LIST_CACHE_KEY, async () => {
      const [data, totalItems] = await Promise.all([
        this.prismaService.grupoPesquisa.findMany({
          skip: pagination.skip,
          take: pagination.take,
          orderBy,
          include: grupoPesquisaInclude,
          omit: { criadoEm: true, atualizadoEm: true },
        }),
        this.prismaService.grupoPesquisa.count(),
      ]);
      return {
        data: data.map(toGrupoPesquisaResponse),
        meta: buildPaginationMeta(pagination, totalItems),
      };
    });
  }

  private async listByName(query: FindAllGruposPesquisaDto, name: string, simcc: boolean) {
    const { data, meta } = await searchNamePage(this.prismaService, query, name, groupNameSearchSource(query, simcc),
      (tx, ids) => tx.grupoPesquisa.findMany({
        where: { id: { in: ids } }, include: grupoPesquisaInclude,
        omit: { criadoEm: true, atualizadoEm: true },
      }),
    );
    return { data: data.map(toGrupoPesquisaResponse), meta };
  }

  async findOne(id: string) {
    const grupo = await this.prismaService.grupoPesquisa.findUniqueOrThrow({
      where: { id }, include: {
        areaConhecimento: true,
        areasConhecimento: {
          include: {
            area: true
          }
        },
        linhasPesquisa: true,
        instituicoes: { include: { instituicao: { include: { estado: true } } } },
        membros: {
          include: {
            pesquisador: true
          }
        },
      }
    });
    return toGrupoPesquisaResponse(grupo);
  }

  async update(id: string, updateGruposPesquisa: UpdateGruposPesquisaRequest) {
    const { instituicoes, situacao, ...grupoData } = updateGruposPesquisa;

    const grupo = await this.prismaService.$transaction(async (tx) => {
      const updated = await tx.grupoPesquisa.update({
        where: { id },
        data: {
          ...grupoData,
          situacao: situacao as Situacao | undefined,
        },
      });

      if (instituicoes !== undefined) {
        await this.syncGrupoInstituicoes(
          tx,
          updated.id,
          instituicoes,
          instituicoes !== undefined,
        );
      }

      return tx.grupoPesquisa.findUniqueOrThrow({
        where: { id },
        include: grupoPesquisaInclude,
      });
    });

    await this.cacheManager.del(GRUPOS_PESQUISA_LIST_CACHE_KEY);
    return toGrupoPesquisaResponse(grupo);
  }


  async addMember(grupoId: string, pesquisadorId: string) {

    return this.prismaService.membroGrupo.create({
      data: {
        grupoId, pesquisadorId,
      }
    })
  }
  async addManyMembers(grupoId: string, pesquisadoresId: string[]) {
    return await this.prismaService.membroGrupo.createMany({
      data: pesquisadoresId.map((id) => ({
        grupoId,
        pesquisadorId: id
      }))
    })
  }


  async removeMember(grupoId: string, pesquisadorId: string) {
    return await this.prismaService.membroGrupo.deleteMany({ where: { grupoId, pesquisadorId } })

  }

  async removeManyMembers(grupoId: string, pesquisadoresId: string) { }

  async remove(id: string) {
    await this.cacheManager.del(GRUPOS_PESQUISA_LIST_CACHE_KEY);
    const grupo = await this.prismaService.$transaction(async (tx) => {
      await tx.membroGrupo.deleteMany({ where: { grupoId: id } })
      await tx.grupoPesquisaInstituicao.deleteMany({ where: { grupoId: id } })
      await tx.pipelineLogItem.deleteMany({ where: { entidadeId: id } })
      return await tx.grupoPesquisa.delete({ where: { id } })

    });
    return toGrupoPesquisaResponse(grupo);
  }

  private async syncGrupoInstituicoes(
    tx: Prisma.TransactionClient,
    grupoId: string,
    instituicoes?: CreateGruposPesquisaRequest['instituicoes'],
    replace = false,
  ) {
    const desired = new Map<
      string,
      {
        tipoRelacao: TipoRelacaoGrupoInstituicao;
        unidade?: string | null;
        unidadeUf?: string | null;
      }
    >();

    for (const vinculo of instituicoes ?? []) {
      desired.set(vinculo.instituicaoId, {
        tipoRelacao:
          (vinculo.tipoRelacao as TipoRelacaoGrupoInstituicao | undefined) ??
          TipoRelacaoGrupoInstituicao.PARCEIRA,
        unidade: vinculo.unidade ?? null,
        unidadeUf: vinculo.unidadeUf ?? null,
      });
    }

    if (desired.size === 0) {
      throw new BadRequestException('Informe ao menos uma instituicao vinculada ao grupo de pesquisa.');
    }

    if (!Array.from(desired.values()).some((vinculo) => vinculo.tipoRelacao === TipoRelacaoGrupoInstituicao.SEDE)) {
      const firstInstituicaoId = desired.keys().next().value;
      if (firstInstituicaoId) {
        const current = desired.get(firstInstituicaoId);
        desired.set(firstInstituicaoId, {
          tipoRelacao: TipoRelacaoGrupoInstituicao.SEDE,
          unidade: current?.unidade ?? null,
          unidadeUf: current?.unidadeUf ?? null,
        });
      }
    }

    if (replace) {
      await tx.grupoPesquisaInstituicao.deleteMany({
        where: {
          grupoId,
          instituicaoId: { notIn: Array.from(desired.keys()) },
        },
      });
    }

    for (const [instituicaoId, vinculo] of desired.entries()) {
      await tx.grupoPesquisaInstituicao.upsert({
        where: {
          grupoId_instituicaoId: {
            grupoId,
            instituicaoId,
          },
        },
        update: {
          tipoRelacao: vinculo.tipoRelacao,
          unidade: vinculo.unidade,
          unidadeUf: vinculo.unidadeUf,
        },
        create: {
          grupoId,
          instituicaoId,
          tipoRelacao: vinculo.tipoRelacao,
          unidade: vinculo.unidade,
          unidadeUf: vinculo.unidadeUf,
        },
      });
    }
  }
}
