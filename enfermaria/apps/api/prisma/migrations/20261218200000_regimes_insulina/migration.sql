-- Insulina basal, prandial e de correção: o regime e as unidades fixas (o esquema já existia).
ALTER TABLE "medicacoes" ADD COLUMN "regimeInsulina" TEXT,
ADD COLUMN "unidadesInsulina" INTEGER;

UPDATE "medicacoes" SET "regimeInsulina" = 'correcao' WHERE "esquemaInsulina" IS NOT NULL AND jsonb_typeof("esquemaInsulina") = 'object';

ALTER TABLE "medicacoes" ADD CONSTRAINT "medicacoes_regimeInsulina_check"
  CHECK ("regimeInsulina" IS NULL OR "regimeInsulina" IN ('basal', 'prandial', 'correcao'));
