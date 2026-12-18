-- UX-08: nota do farmacêutico ao validar uma prescrição.
ALTER TABLE "medicacoes" ADD COLUMN "notaValidacao" VARCHAR(500);
