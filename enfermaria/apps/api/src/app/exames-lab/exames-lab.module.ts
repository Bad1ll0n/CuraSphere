import { Module } from '@nestjs/common';
import { ExamesLabService } from './exames-lab.service';
import { ExamesLabController } from './exames-lab.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { GatewayModule } from '../gateway/gateway.module';
import { AlertasModule } from '../alertas/alertas.module';

@Module({
  imports: [PrismaModule, GatewayModule, AlertasModule],
  controllers: [ExamesLabController],
  providers: [ExamesLabService],
  exports: [ExamesLabService],
})
export class ExamesLabModule {}
