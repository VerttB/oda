import { CIMATEC_UNIDADE_SQL, Prisma, simccInstituicaoSql } from '@oda/database';
import type { FindAllGruposPesquisaQuery } from '@oda/shared-types';

const simccSeat = simccInstituicaoSql(CIMATEC_UNIDADE_SQL);

const sortColumns = {
  nome: Prisma.sql`g.nome`,
  anoFormacao: Prisma.sql`g.ano_formacao`,
  situacao: Prisma.sql`g.situacao`,
};

export function groupNameSearchSource(query: FindAllGruposPesquisaQuery, simcc: boolean) {
  const filters: Prisma.Sql[] = [];

  if (query.situacao) filters.push(Prisma.sql`g.situacao = ${query.situacao.toLowerCase()}::public.situacao`);
  if (query.anoFormacao) filters.push(Prisma.sql`g.ano_formacao = ${query.anoFormacao}`);
  if (query.areaConhecimentoId) {
    filters.push(query.incluirSubareas ? Prisma.sql`
      g.area_conhecimento_id IN (
        WITH RECURSIVE descendentes AS (
          SELECT id FROM public.area_conhecimento WHERE id = ${query.areaConhecimentoId}
          UNION
          SELECT a.id FROM public.area_conhecimento a JOIN descendentes d ON a.area_pai_id = d.id
        )
        SELECT id FROM descendentes
      )` : Prisma.sql`g.area_conhecimento_id = ${query.areaConhecimentoId}`);
  }
  if (query.cidade) filters.push(Prisma.sql`g.cidade ILIKE ${`%${query.cidade}%`}`);
  if (query.uf) filters.push(Prisma.sql`g.uf ILIKE ${query.uf}`);

  if (query.estadoId) filters.push(Prisma.sql`EXISTS (
    SELECT 1 FROM public.grupo_pesquisa_instituicao gpi
    JOIN public.instituicao i ON i.id = gpi.instituicao_id
    WHERE gpi.grupo_id = g.id AND i.estado_id = ${query.estadoId}
  )`);

  if (query.instituicaoId || simcc) filters.push(Prisma.sql`EXISTS (
    SELECT 1 FROM public.grupo_pesquisa_instituicao gpi
    JOIN public.instituicao i ON i.id = gpi.instituicao_id
    WHERE gpi.grupo_id = g.id AND gpi.tipo_relacao = 'sede'
      ${query.instituicaoId ? Prisma.sql`AND gpi.instituicao_id = ${query.instituicaoId}` : Prisma.empty}
      ${simcc ? Prisma.sql`AND ${simccSeat}` : Prisma.empty}
  )`);

  return {
    from: Prisma.sql`public.grupo_pesquisa g`,
    id: Prisma.sql`g.id`,
    name: Prisma.sql`g.nome`,
    orderBy: sortColumns[query.ordenarPor ?? 'nome'],
    filters,
  };
}
