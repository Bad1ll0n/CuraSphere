-- CLI-06 (revisão da equipa, 14/12): perfusões e fluidoterapia, com registo que lança no balanço hídrico.
-- AlterTable
ALTER TABLE "balancos_hidricos" ADD COLUMN     "eventoPerfusaoId" TEXT;

-- CreateTable
CREATE TABLE "perfusoes" (
    "id" TEXT NOT NULL,
    "medicacaoId" TEXT NOT NULL,
    "doenteId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "solucao" VARCHAR(120) NOT NULL,
    "volumeMl" INTEGER NOT NULL,
    "farmacoQuantidade" DOUBLE PRECISION,
    "farmacoUnidade" VARCHAR(10),
    "potassioMmol" DOUBLE PRECISION,
    "acesso" TEXT NOT NULL DEFAULT 'periferico',
    "pesoKg" DOUBLE PRECISION,
    "doseRitmo" DOUBLE PRECISION NOT NULL,
    "doseRitmoUnidade" VARCHAR(20) NOT NULL,
    "ritmoPrescritoMlH" DOUBLE PRECISION NOT NULL,
    "ritmoMinMlH" DOUBLE PRECISION,
    "ritmoMaxMlH" DOUBLE PRECISION,
    "alvoTitulacao" VARCHAR(200),
    "duracaoH" INTEGER,
    "justificacaoLimite" VARCHAR(1000),
    "estado" TEXT NOT NULL DEFAULT 'prescrita',
    "ritmoAtualMlH" DOUBLE PRECISION,
    "volumeNoSacoMl" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ultimoRegistoEm" TIMESTAMP(3),
    "totalInfundidoMl" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalLancadoMl" INTEGER NOT NULL DEFAULT 0,
    "versao" INTEGER NOT NULL DEFAULT 0,
    "criadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "perfusoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eventos_perfusao" (
    "id" TEXT NOT NULL,
    "perfusaoId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "ocorridoEm" TIMESTAMP(3) NOT NULL,
    "registadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registadoPorId" TEXT NOT NULL,
    "segundoVerificadorId" TEXT,
    "ritmoMlH" DOUBLE PRECISION,
    "volumeMl" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "origemVolume" TEXT NOT NULL DEFAULT 'estimado',
    "observacoes" VARCHAR(500),

    CONSTRAINT "eventos_perfusao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "perfusoes_medicacaoId_key" ON "perfusoes"("medicacaoId");

-- CreateIndex
CREATE INDEX "perfusoes_doenteId_estado_idx" ON "perfusoes"("doenteId", "estado");

-- CreateIndex
CREATE INDEX "eventos_perfusao_perfusaoId_ocorridoEm_idx" ON "eventos_perfusao"("perfusaoId", "ocorridoEm");

-- CreateIndex
CREATE INDEX "balancos_hidricos_eventoPerfusaoId_idx" ON "balancos_hidricos"("eventoPerfusaoId");

-- AddForeignKey
ALTER TABLE "balancos_hidricos" ADD CONSTRAINT "balancos_hidricos_eventoPerfusaoId_fkey" FOREIGN KEY ("eventoPerfusaoId") REFERENCES "eventos_perfusao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfusoes" ADD CONSTRAINT "perfusoes_medicacaoId_fkey" FOREIGN KEY ("medicacaoId") REFERENCES "medicacoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfusoes" ADD CONSTRAINT "perfusoes_doenteId_fkey" FOREIGN KEY ("doenteId") REFERENCES "doentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_perfusao" ADD CONSTRAINT "eventos_perfusao_perfusaoId_fkey" FOREIGN KEY ("perfusaoId") REFERENCES "perfusoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_perfusao" ADD CONSTRAINT "eventos_perfusao_registadoPorId_fkey" FOREIGN KEY ("registadoPorId") REFERENCES "utilizadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_perfusao" ADD CONSTRAINT "eventos_perfusao_segundoVerificadorId_fkey" FOREIGN KEY ("segundoVerificadorId") REFERENCES "utilizadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ARQ-22: os mesmos valores de libs/shared (perfusoes.ts).
ALTER TABLE "perfusoes" ADD CONSTRAINT "ck_perfusoes_tipo" CHECK ("tipo" IN ('medicamento', 'fluidoterapia'));
ALTER TABLE "perfusoes" ADD CONSTRAINT "ck_perfusoes_acesso" CHECK ("acesso" IN ('periferico', 'central'));
ALTER TABLE "perfusoes" ADD CONSTRAINT "ck_perfusoes_estado" CHECK ("estado" IN ('prescrita', 'a_correr', 'parada', 'terminada'));
ALTER TABLE "eventos_perfusao" ADD CONSTRAINT "ck_eventos_perfusao_tipo" CHECK ("tipo" IN ('inicio', 'verificacao', 'alteracao_ritmo', 'mudanca_saco', 'paragem', 'retoma', 'fim', 'nova_prescricao'));
ALTER TABLE "eventos_perfusao" ADD CONSTRAINT "ck_eventos_perfusao_origemvolume" CHECK ("origemVolume" IN ('estimado', 'bomba'));
ALTER TABLE "perfusoes" ADD CONSTRAINT "ck_perfusoes_valores" CHECK ("volumeMl" > 0 AND "ritmoPrescritoMlH" > 0 AND "ritmoPrescritoMlH" <= 999 AND "volumeNoSacoMl" >= 0);
