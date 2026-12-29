-- As gerações são preservadas mesmo após a retenção de logs para evitar reutilização.
CREATE TABLE "pipeline_fence" (
  "chave" TEXT PRIMARY KEY,
  "geracao" BIGINT NOT NULL DEFAULT 1,
  "pipeline_log_id" TEXT NOT NULL,
  "pipeline_item_id" TEXT NOT NULL,
  "atualizado_em" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
