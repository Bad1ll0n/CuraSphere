-- CLI-01 (revisão da equipa, 14/12): resultados qualitativos (microbiologia, hemoculturas,
-- pesquisas) chegavam pelo HL7 e eram descartados por não serem numéricos.
ALTER TABLE "resultados_analise" ALTER COLUMN "valor" DROP NOT NULL;
ALTER TABLE "resultados_analise" ADD COLUMN "valorTexto" VARCHAR(2000);
ALTER TABLE "resultados_analise" ADD CONSTRAINT "resultados_analise_valor_ou_texto"
  CHECK ("valor" IS NOT NULL OR "valorTexto" IS NOT NULL);
