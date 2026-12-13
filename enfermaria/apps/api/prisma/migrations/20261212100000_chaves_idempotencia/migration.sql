-- Ponto 4: a idempotência dos registos clínicos deixa de depender do Redis (que é não-crítico).
-- Tabela de infra: sem triggers de auditoria (copiaria corpos de resposta para o trilho imutável).
CREATE TABLE "chaves_idempotencia" (
    "chave" TEXT NOT NULL,
    "resposta" JSONB,
    "expiraEm" TIMESTAMP(3) NOT NULL,
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chaves_idempotencia_pkey" PRIMARY KEY ("chave")
);

CREATE INDEX "chaves_idempotencia_expiraEm_idx" ON "chaves_idempotencia"("expiraEm");
