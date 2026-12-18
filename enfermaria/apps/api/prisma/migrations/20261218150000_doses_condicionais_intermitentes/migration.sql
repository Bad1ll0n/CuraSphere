-- CLI-06: doses condicionais e tomas em perfusão curta (o volume entra no balanço hídrico).
ALTER TABLE "medicacoes" ADD COLUMN     "condicoes" JSONB,
ADD COLUMN     "infusao" JSONB;

ALTER TABLE "registos_medicacao" ADD COLUMN     "condicoesAvaliadas" JSONB,
ADD COLUMN     "justificacaoCondicao" VARCHAR(500);

ALTER TABLE "balancos_hidricos" ADD COLUMN     "registoMedicacaoId" TEXT;

CREATE INDEX "balancos_hidricos_registoMedicacaoId_idx" ON "balancos_hidricos"("registoMedicacaoId");

ALTER TABLE "balancos_hidricos" ADD CONSTRAINT "balancos_hidricos_registoMedicacaoId_fkey" FOREIGN KEY ("registoMedicacaoId") REFERENCES "registos_medicacao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
