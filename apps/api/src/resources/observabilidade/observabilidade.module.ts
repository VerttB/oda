import { Module } from '@nestjs/common';
import { PipelineController } from './pipeline.controller';
import { PipelineService } from './pipeline.service';
import { LogsExportService } from './logs-export.service';
import { ConsistencyController } from './consistency.controller';
import { FilasJwtAuthGuard } from '../filas/filas-auth.guard';
import { SimccConsistencyAuthGuard } from '../../common/auth/simcc-consistency-auth.guard';
@Module({
  controllers: [PipelineController, ConsistencyController],
  providers: [
    PipelineService,
    LogsExportService,
    FilasJwtAuthGuard,
    SimccConsistencyAuthGuard,
  ],
})
export class ObservabilidadeModule {}
