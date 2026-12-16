import { ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

export const SIMCC_CONSISTENCY_SECURITY = 'simcc-consistency-key';
export const SIMCC_CONSISTENCY_HEADER = 'X-SIMCC-Key';

/** Alternativa ao JWT usada somente na consulta do último relatório SIMCC. */
@Injectable()
export class SimccConsistencyAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly config: ConfigService) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.headers[SIMCC_CONSISTENCY_HEADER.toLowerCase()];
    const expected = this.config.get<string>('SIMCC_CONSISTENCY_API_KEY');
    if (expected?.trim() && typeof provided === 'string' && provided.length) {
      // Hashes de tamanho fixo permitem comparação constante mesmo com chaves de tamanhos diferentes.
      const digest = (value: string) =>
        createHash('sha256').update(value).digest();
      if (timingSafeEqual(digest(provided), digest(expected))) return true;
    }
    return super.canActivate(context);
  }
}
