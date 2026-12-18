import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ContencaoService } from './contencao.service';
import { ContencaoController } from './contencao.controller';

@Module({
  imports: [PrismaModule],
  controllers: [ContencaoController],
  providers: [ContencaoService],
  exports: [ContencaoService],
})
export class ContencaoModule {}
