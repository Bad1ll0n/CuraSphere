-- CLI-08 (revisão da equipa, 14/12): contenção física/química — prescrição, validade, vigilância.
CREATE TABLE "contencoes" (
    "id" TEXT NOT NULL,
    "doenteId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "dispositivo" VARCHAR(200) NOT NULL,
    "motivo" VARCHAR(500) NOT NULL,
    "prescritaPorId" TEXT NOT NULL,
    "iniciadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validaAte" TIMESTAMP(3) NOT NULL,
    "intervaloVigilanciaH" INTEGER NOT NULL DEFAULT 2,
    "familiaInformada" BOOLEAN NOT NULL DEFAULT false,
    "notaFamilia" VARCHAR(300),
    "reavaliacoes" INTEGER NOT NULL DEFAULT 0,
    "terminadaEm" TIMESTAMP(3),
    "terminadaPorId" TEXT,
    "motivoFim" VARCHAR(300),

    CONSTRAINT "contencoes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ck_contencoes_intervalo" CHECK ("intervaloVigilanciaH" BETWEEN 1 AND 4)
);

-- ARQ-22: os mesmos valores de libs/shared (contencao.ts).
ALTER TABLE "contencoes" ADD CONSTRAINT "ck_contencoes_tipo" CHECK ("tipo" IN ('fisica', 'quimica'));

CREATE TABLE "vigilancias_contencao" (
    "id" TEXT NOT NULL,
    "contencaoId" TEXT NOT NULL,
    "registadaPorId" TEXT NOT NULL,
    "registadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "circulacaoOk" BOOLEAN NOT NULL,
    "peleOk" BOOLEAN NOT NULL,
    "hidratacaoOk" BOOLEAN NOT NULL,
    "eliminacaoOk" BOOLEAN NOT NULL,
    "observacoes" VARCHAR(500),

    CONSTRAINT "vigilancias_contencao_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contencoes_doenteId_terminadaEm_idx" ON "contencoes"("doenteId", "terminadaEm");
CREATE INDEX "contencoes_terminadaEm_validaAte_idx" ON "contencoes"("terminadaEm", "validaAte");
CREATE INDEX "vigilancias_contencao_contencaoId_registadaEm_idx" ON "vigilancias_contencao"("contencaoId", "registadaEm");

ALTER TABLE "contencoes" ADD CONSTRAINT "contencoes_doenteId_fkey" FOREIGN KEY ("doenteId") REFERENCES "doentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "contencoes" ADD CONSTRAINT "contencoes_prescritaPorId_fkey" FOREIGN KEY ("prescritaPorId") REFERENCES "utilizadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "contencoes" ADD CONSTRAINT "contencoes_terminadaPorId_fkey" FOREIGN KEY ("terminadaPorId") REFERENCES "utilizadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "vigilancias_contencao" ADD CONSTRAINT "vigilancias_contencao_contencaoId_fkey" FOREIGN KEY ("contencaoId") REFERENCES "contencoes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vigilancias_contencao" ADD CONSTRAINT "vigilancias_contencao_registadaPorId_fkey" FOREIGN KEY ("registadaPorId") REFERENCES "utilizadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
