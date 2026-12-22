import { PrismaPg } from '@prisma/adapter-pg';
import type { PrismaClient } from '../generated/prisma';
export {
  PrismaClient,
  Prisma,
  FilaExtracaoStatus,
  Situacao,
  TipoRelacaoGrupoInstituicao,
  FormacaoAcademica,
  TipoPesquisador,
  TipoProducao,
  ModuloSistema,
  ModoExecucao,
  StatusSessao,
  PalavraChave,
  OrigemPalavraChave,
  StatusTraducaoPalavraChave,
  MetodoAssociacaoPalavraChave,
  StatusRevisaoEnriquecimento,
  MetodoAreaProducao,
  SetorAplicacao,
  GrupoPesquisa,
  Pesquisador,
  TipoAreaConhecimento,
  TipoRelacaoGrupoArea,
  MetodoInferenciaGrupoArea,
  MetodoMapeamentoAreaTaxonomia,
  StatusMapeamentoAreaTaxonomia,
  TipoRelacaoAreaTaxonomia,
  TipoOpenAlexAreaConhecimento,
  Qualis,
  RagSourceType,
  IndexingJobStatus,
  StatusColeta,
  TipoEntidadeLog,
  StatusItemLog,
  PipelineEtapa,
  TipoErroColeta,
} from '../generated/prisma';
export * from './pipelineLogger';
export * from './simcc';
export * from './pipelineTelemetry';
export * from './pipelineFence';
export * from './pipelineRetention';
export * from './dataConsistency';
export * from './name-search';
import path from "path";
import dotenv from 'dotenv';

dotenv.config({
  path: path.resolve(__dirname, '../../../.env'),
});

export const prismaConfig = {
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  }),
};
