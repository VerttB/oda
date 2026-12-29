import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { GruposPesquisaModule } from './resources/grupos-pesquisa/grupos-pesquisa.module';
import { InstituicaoModule } from './resources/instituicao/instituicao.module';
import { LangchainGatewayModule } from './resources/langchain/langchain.module';
import { LinhaPesquisaModule } from './resources/linha-pesquisa/linha-pesquisa.module';
import { PesquisadoresModule } from './resources/pesquisadores/pesquisadores.module';
import { ProducoesModule } from './resources/producoes/producoes.module';
import { CacheModule } from './cache/cache.module';
import { AreaConhecimentoModule } from './resources/area-conhecimento/area-conhecimento.module';
import { UfModule } from './resources/uf/uf.module';
import { AuthModule } from './resources/auth/auth.module';
import { APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { OmitAuditFieldsInterceptor } from './common/interceptors/omit-audit-fields.interceptor';
import { ImageUrlsInterceptor } from './common/interceptors/image-urls.interceptor';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { MetricasModule } from './resources/metricas/metricas.module';
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod';
import { FilasModule } from './resources/filas/filas.module';
import { LoggerMiddleware } from './common/logger/logger.middleware';
import { ObservabilidadeModule } from './resources/observabilidade/observabilidade.module';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '../../.env',
    }),
    {
      module: PrismaModule,
      global: true,
    },
    CacheModule,
    AuthModule,
    RateLimitModule,
    GruposPesquisaModule,
    InstituicaoModule,
    LangchainGatewayModule,
    LinhaPesquisaModule,
    PesquisadoresModule,
    ProducoesModule,
    AreaConhecimentoModule,
    UfModule,
    MetricasModule,
    FilasModule,
    ObservabilidadeModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
    { provide: APP_INTERCEPTOR, useClass: OmitAuditFieldsInterceptor },
    { provide: APP_INTERCEPTOR, useClass: ImageUrlsInterceptor },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule implements NestModule{
  configure(consumer: MiddlewareConsumer) {
      consumer.apply(LoggerMiddleware).forRoutes("*")
  }
}
