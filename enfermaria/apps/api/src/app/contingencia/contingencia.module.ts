import { Module } from '@nestjs/common';
import { ContingenciaController } from './contingencia.controller';
import { ContingenciaService } from './contingencia.service';

/** Folha de contingência por turno — para quando o sistema estiver em baixo. */
@Module({
  controllers: [ContingenciaController],
  providers: [ContingenciaService],
})
export class ContingenciaModule {}
