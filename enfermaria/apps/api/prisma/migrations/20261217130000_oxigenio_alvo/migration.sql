-- CLI-06 (revisão da equipa, 14/12): oxigenoterapia prescrita com alvo de SpO₂; o alvo 88–92 %
-- define a escala 2 do NEWS2 (BE-22), registada em cada sinal vital.
CREATE TABLE "prescricoes_oxigenio" (
    "id" TEXT NOT NULL,
    "doenteId" TEXT NOT NULL,
    "dispositivo" TEXT NOT NULL,
    "debito" VARCHAR(40) NOT NULL,
    "alvo" TEXT NOT NULL,
    "prescritaPorId" TEXT NOT NULL,
    "iniciadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "terminadaEm" TIMESTAMP(3),
    "motivoFim" VARCHAR(300),

    CONSTRAINT "prescricoes_oxigenio_pkey" PRIMARY KEY ("id")
);

-- ARQ-22: os mesmos valores de libs/shared (oxigenio.ts).
ALTER TABLE "prescricoes_oxigenio" ADD CONSTRAINT "ck_prescricoes_oxigenio_dispositivo" CHECK ("dispositivo" IN ('oculos_nasais', 'mascara_simples', 'venturi', 'mascara_reservatorio', 'alto_fluxo', 'vni'));
ALTER TABLE "prescricoes_oxigenio" ADD CONSTRAINT "ck_prescricoes_oxigenio_alvo" CHECK ("alvo" IN ('alvo_88_92', 'alvo_94_98'));

CREATE INDEX "prescricoes_oxigenio_doenteId_terminadaEm_idx" ON "prescricoes_oxigenio"("doenteId", "terminadaEm");

ALTER TABLE "prescricoes_oxigenio" ADD CONSTRAINT "prescricoes_oxigenio_doenteId_fkey" FOREIGN KEY ("doenteId") REFERENCES "doentes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prescricoes_oxigenio" ADD CONSTRAINT "prescricoes_oxigenio_prescritaPorId_fkey" FOREIGN KEY ("prescritaPorId") REFERENCES "utilizadores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sinais_vitais" ADD COLUMN "news2EscalaSpO2" INTEGER;
