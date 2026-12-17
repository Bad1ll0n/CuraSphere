-- CLI-07 (revisão da equipa, 14/12): reconciliação terapêutica à admissão, estruturada por medicamento.
CREATE TABLE "medicacao_habitual" (
    "id" TEXT NOT NULL,
    "doenteId" TEXT NOT NULL,
    "nome" VARCHAR(200) NOT NULL,
    "dose" VARCHAR(100),
    "via" VARCHAR(40),
    "frequencia" VARCHAR(60),
    "fonte" TEXT NOT NULL,
    "colhidaPorId" TEXT NOT NULL,
    "colhidaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decisao" TEXT,
    "decisaoNota" VARCHAR(500),
    "decididaPorId" TEXT,
    "decididaEm" TIMESTAMP(3),
    "medicacaoId" TEXT,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "medicacao_habitual_pkey" PRIMARY KEY ("id")
);

-- ARQ-22: os mesmos valores de libs/shared (reconciliacao.ts). Um NULL passa o CHECK (por decidir).
ALTER TABLE "medicacao_habitual" ADD CONSTRAINT "ck_medicacao_habitual_fonte" CHECK ("fonte" IN ('doente', 'familia', 'lista_medicacao', 'receita_pem', 'outro'));
ALTER TABLE "medicacao_habitual" ADD CONSTRAINT "ck_medicacao_habitual_decisao" CHECK ("decisao" IN ('manter', 'suspender', 'alterar', 'substituir'));

CREATE INDEX "medicacao_habitual_doenteId_idx" ON "medicacao_habitual"("doenteId");

ALTER TABLE "medicacao_habitual" ADD CONSTRAINT "medicacao_habitual_doenteId_fkey" FOREIGN KEY ("doenteId") REFERENCES "doentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "medicacao_habitual" ADD CONSTRAINT "medicacao_habitual_colhidaPorId_fkey" FOREIGN KEY ("colhidaPorId") REFERENCES "utilizadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "medicacao_habitual" ADD CONSTRAINT "medicacao_habitual_decididaPorId_fkey" FOREIGN KEY ("decididaPorId") REFERENCES "utilizadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "medicacao_habitual" ADD CONSTRAINT "medicacao_habitual_medicacaoId_fkey" FOREIGN KEY ("medicacaoId") REFERENCES "medicacoes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "doentes" ADD COLUMN "semMedicacaoHabitualEm" TIMESTAMP(3);
