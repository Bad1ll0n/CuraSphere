import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AlertasModule } from '../alertas/alertas.module';
import { GlicemiasService } from './glicemias.service';
import { GlicemiasController } from './glicemias.controller';

@Module({
  imports: [PrismaModule, AlertasModule],
  controllers: [GlicemiasController],
  providers: [GlicemiasService],
  exports: [GlicemiasService],
})
export class GlicemiasModule {}
