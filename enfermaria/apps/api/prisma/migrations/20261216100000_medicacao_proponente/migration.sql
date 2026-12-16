-- QA-03 (revisão da equipa, 14/12): numa proposta de enfermagem, quem propôs. Quando o médico
-- aprova, a prescrição passa a ser dele (prescritoPorId) e entra na fila da farmácia.
ALTER TABLE "medicacoes" ADD COLUMN "propostoPorId" TEXT;

-- As propostas que já existem: o proponente é quem as criou.
UPDATE "medicacoes" m SET "propostoPorId" = m."prescritoPorId"
  FROM "utilizadores" u
  WHERE u.id = m."prescritoPorId" AND u.role <> 'medico' AND m."estadoValidacao" = 'pendente_medico';

ALTER TABLE "medicacoes" ADD CONSTRAINT "medicacoes_propostoPorId_fkey"
  FOREIGN KEY ("propostoPorId") REFERENCES "utilizadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;
