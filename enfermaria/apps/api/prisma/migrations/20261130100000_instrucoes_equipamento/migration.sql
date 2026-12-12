-- Instruções de utilização dos equipamentos: texto e vídeos (só acrescenta).
-- AlterTable
ALTER TABLE "equipamentos" ADD COLUMN     "instrucoes" VARCHAR(10000),
ADD COLUMN     "instrucoesAtualizadasEm" TIMESTAMP(3),
ADD COLUMN     "instrucoesAtualizadasPorId" TEXT;

-- CreateTable
CREATE TABLE "videos_equipamento" (
    "id" TEXT NOT NULL,
    "equipamentoId" TEXT NOT NULL,
    "titulo" VARCHAR(150) NOT NULL,
    "mimeType" TEXT NOT NULL,
    "tamanhoBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "criadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "videos_equipamento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "videos_equipamento_storageKey_key" ON "videos_equipamento"("storageKey");

-- CreateIndex
CREATE INDEX "videos_equipamento_equipamentoId_idx" ON "videos_equipamento"("equipamentoId");

-- CreateIndex
CREATE INDEX "videos_equipamento_criadoPorId_idx" ON "videos_equipamento"("criadoPorId");

-- CreateIndex
CREATE INDEX "equipamentos_instrucoesAtualizadasPorId_idx" ON "equipamentos"("instrucoesAtualizadasPorId");

-- AddForeignKey
ALTER TABLE "equipamentos" ADD CONSTRAINT "equipamentos_instrucoesAtualizadasPorId_fkey" FOREIGN KEY ("instrucoesAtualizadasPorId") REFERENCES "utilizadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos_equipamento" ADD CONSTRAINT "videos_equipamento_equipamentoId_fkey" FOREIGN KEY ("equipamentoId") REFERENCES "equipamentos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "videos_equipamento" ADD CONSTRAINT "videos_equipamento_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "utilizadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

