-- CLI-02 (revisão da equipa, 14/12): glicemia capilar e insulina por esquema de correção.
CREATE TABLE "glicemias_capilares" (
    "id" TEXT NOT NULL,
    "doenteId" TEXT NOT NULL,
    "registadoPorId" TEXT NOT NULL,
    "valor" INTEGER NOT NULL,
    "momento" TEXT NOT NULL,
    "cetonemia" DOUBLE PRECISION,
    "medidoEm" TIMESTAMP(3) NOT NULL,
    "observacoes" VARCHAR(500),
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "glicemias_capilares_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_glicemias_capilares_valor" CHECK ("valor" BETWEEN 10 AND 700),
    CONSTRAINT "ck_glicemias_capilares_cetonemia" CHECK ("cetonemia" IS NULL OR "cetonemia" BETWEEN 0 AND 15)
);

ALTER TABLE "glicemias_capilares" ADD CONSTRAINT "ck_glicemias_capilares_momento" CHECK ("momento" IN ('jejum', 'pre_almoco', 'pre_jantar', 'pos_prandial', 'deitar', 'madrugada', 'sos'));

CREATE INDEX "glicemias_capilares_doenteId_medidoEm_idx" ON "glicemias_capilares"("doenteId", "medidoEm");
CREATE INDEX "glicemias_capilares_valor_medidoEm_idx" ON "glicemias_capilares"("valor", "medidoEm");

ALTER TABLE "glicemias_capilares" ADD CONSTRAINT "glicemias_capilares_doenteId_fkey" FOREIGN KEY ("doenteId") REFERENCES "doentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "glicemias_capilares" ADD CONSTRAINT "glicemias_capilares_registadoPorId_fkey" FOREIGN KEY ("registadoPorId") REFERENCES "utilizadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "medicacoes" ADD COLUMN "esquemaInsulina" JSONB;
