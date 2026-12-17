import { Module } from '@nestjs/common';
import { ReconciliacaoMedicacaoService } from './reconciliacao-medicacao.service';
import { ReconciliacaoMedicacaoController } from './reconciliacao-medicacao.controller';
import { ReconciliacaoAdmissaoService } from './reconciliacao-admissao.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [ReconciliacaoMedicacaoController],
  providers: [ReconciliacaoMedicacaoService, ReconciliacaoAdmissaoService],
  exports: [ReconciliacaoMedicacaoService, ReconciliacaoAdmissaoService],
})
export class ReconciliacaoMedicacaoModule {}
