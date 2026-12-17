-- FE-03 (revisão da equipa, 14/12): a dupla verificação dos medicamentos de alto risco passa a
-- identificar o segundo profissional, autenticado no servidor (antes: nome em texto livre).
ALTER TABLE "registos_medicacao" ADD COLUMN "segundoVerificadorId" TEXT;
ALTER TABLE "registos_medicacao" ADD CONSTRAINT "registos_medicacao_segundoVerificadorId_fkey"
  FOREIGN KEY ("segundoVerificadorId") REFERENCES "utilizadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;
