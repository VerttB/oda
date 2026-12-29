import { SIMCC_CIMATEC, SIMCC_INSTITUTIONS } from '@oda/shared-types';
import { Prisma, type PrismaClient } from '../generated/prisma';

const simccSiglas = SIMCC_INSTITUTIONS
  .filter(item => item.sigla !== 'FIOCRUZ' && item.sigla !== SIMCC_CIMATEC.sigla)
  .map(item => item.sigla);
const cimatecNames = [SIMCC_CIMATEC.nome, ...SIMCC_CIMATEC.aliases];
const cimatecUnits = [SIMCC_CIMATEC.sigla, ...SIMCC_CIMATEC.aliases];

export const SIMCC_INSTITUICOES_WHERE: Prisma.InstituicaoWhereInput = {
  OR: [
    { sigla: { in: simccSiglas } },
    { sigla: { startsWith: 'IFBA -', mode: 'insensitive' } },
    { sigla: 'FIOCRUZ', nome: { contains: 'Moniz', mode: 'insensitive' } },
    { sigla: { equals: SIMCC_CIMATEC.sigla, mode: 'insensitive' } },
    ...cimatecNames.map(nome => ({ nome: { contains: nome, mode: 'insensitive' as const } })),
  ],
};

const cimatecRegional = {
  OR: [
    { sigla: { equals: SIMCC_CIMATEC.mantenedoraSigla, mode: 'insensitive' } },
    { nome: { startsWith: SIMCC_CIMATEC.mantenedoraNome, mode: 'insensitive' } },
  ],
} satisfies Prisma.InstituicaoWhereInput;

const cimatecUnit = {
  OR: cimatecUnits.map(unidade => ({ unidade: { contains: unidade, mode: 'insensitive' as const } })),
} satisfies Prisma.GrupoPesquisaInstituicaoWhereInput;

const CIMATEC_SEDE_REGIONAL_WHERE = {
  instituicao: cimatecRegional,
  ...cimatecUnit,
} satisfies Prisma.GrupoPesquisaInstituicaoWhereInput;

export const SIMCC_SEDE_WHERE = {
  tipoRelacao: 'SEDE',
  OR: [{ instituicao: SIMCC_INSTITUICOES_WHERE }, CIMATEC_SEDE_REGIONAL_WHERE],
} satisfies Prisma.GrupoPesquisaInstituicaoWhereInput;

export const SIMCC_LISTA_INSTITUICOES_WHERE = {
  OR: [SIMCC_INSTITUICOES_WHERE, {
    ...cimatecRegional,
    gruposPesquisaVinculos: { some: { tipoRelacao: 'SEDE', ...cimatecUnit } },
  }],
} satisfies Prisma.InstituicaoWhereInput;

export const CIMATEC_UNIDADE_SQL = Prisma.sql`gpi.unidade ILIKE ANY(${cimatecUnits.map(nome => `%${nome}%`)}::text[])`;

/** Usa i como alias da instituição. O chamador confirma a unidade no vínculo ou na listagem. */
export function simccInstituicaoSql(unidadeConfirmada: Prisma.Sql) {
  return Prisma.sql`(
    i.sigla = ANY(${simccSiglas}::text[])
    OR i.sigla ILIKE 'IFBA -%'
    OR (i.sigla = 'FIOCRUZ' AND i.nome ILIKE '%Moniz%')
    OR i.sigla ILIKE ${SIMCC_CIMATEC.sigla}
    OR i.nome ILIKE ANY(${cimatecNames.map(nome => `%${nome}%`)}::text[])
    OR ((i.sigla ILIKE ${SIMCC_CIMATEC.mantenedoraSigla}
         OR i.nome ILIKE ${`${SIMCC_CIMATEC.mantenedoraNome}%`})
        AND ${unidadeConfirmada})
  )`;
}

/** A fila de descoberta do DGP só traz o nome da instituição, sem unidade. */
export async function findRegionalCimatecDgpIds(db: Pick<PrismaClient, 'grupoPesquisa'>) {
  const groups = await db.grupoPesquisa.findMany({
    where: { dgpId: { not: null }, instituicoes: { some: {
      tipoRelacao: 'SEDE', ...CIMATEC_SEDE_REGIONAL_WHERE,
    } } },
    select: { dgpId: true },
  });
  return new Set(groups.map(group => group.dgpId).filter((id): id is string => id !== null));
}
