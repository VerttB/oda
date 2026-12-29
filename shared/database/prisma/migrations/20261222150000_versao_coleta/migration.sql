ALTER TABLE "fila_extracao_grupo"
  ADD COLUMN "versao_coleta" bigint NOT NULL DEFAULT 0,
  ADD COLUMN "versao_coleta_simcc" bigint NOT NULL DEFAULT 0;

ALTER TABLE "fila_extracao_pesquisador"
  ADD COLUMN "versao_coleta" bigint NOT NULL DEFAULT 0;

ALTER TABLE "pipeline_fence"
  ADD COLUMN "versao_fonte" bigint NOT NULL DEFAULT 0;
