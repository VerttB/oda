import type { Prisma } from '@oda/database';

export const producaoAutores = {
  include: { pesquisador: { select: { id: true, nome: true, tipo: true } } },
  omit: { criadoEm: true },
  orderBy: [
    { ordemAutoria: { sort: 'asc', nulls: 'last' } },
    { pesquisadorId: 'asc' },
  ],
} satisfies Prisma.Producao$autoresArgs;
