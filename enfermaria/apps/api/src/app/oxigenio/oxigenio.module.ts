import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { OxigenioService } from './oxigenio.service';
import { OxigenioController } from './oxigenio.controller';

@Module({
  imports: [PrismaModule],
  controllers: [OxigenioController],
  providers: [OxigenioService],
  exports: [OxigenioService],
})
export class OxigenioModule {}
