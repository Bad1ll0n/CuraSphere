-- Pedidos internos geram uma tarefa (logística) para quem os executa. O pedido pode não ter
-- doente (ex.: limpeza de uma cama), por isso a tarefa deixa de exigir doente.
ALTER TABLE "tarefas" ALTER COLUMN "doenteId" DROP NOT NULL;
ALTER TABLE "tarefas" ADD COLUMN "pedidoInternoId" TEXT;
CREATE UNIQUE INDEX "tarefas_pedidoInternoId_key" ON "tarefas"("pedidoInternoId");
ALTER TABLE "tarefas" ADD CONSTRAINT "tarefas_pedidoInternoId_fkey" FOREIGN KEY ("pedidoInternoId") REFERENCES "pedidos_internos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
