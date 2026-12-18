import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MedicacaoModule } from '../medicacao/medicacao.module';
import { PerfusoesService } from './perfusoes.service';
import { PerfusoesController } from './perfusoes.controller';

@Module({
  imports: [PrismaModule, MedicacaoModule],
  controllers: [PerfusoesController],
  providers: [PerfusoesService],
})
export class PerfusoesModule {}
