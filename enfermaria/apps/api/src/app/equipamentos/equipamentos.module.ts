import { Module } from '@nestjs/common';
import { EquipamentosController } from './equipamentos.controller';
import { EquipamentosService } from './equipamentos.service';
import { InstrucoesEquipamentoController } from './instrucoes-equipamento.controller';
import { InstrucoesEquipamentoService } from './instrucoes-equipamento.service';
import { PrismaModule } from '../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [EquipamentosController, InstrucoesEquipamentoController],
  providers: [EquipamentosService, InstrucoesEquipamentoService],
})
export class EquipamentosModule {}
