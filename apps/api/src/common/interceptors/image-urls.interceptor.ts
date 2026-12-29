import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor, type OnModuleDestroy } from '@nestjs/common';
import { mergeMap } from 'rxjs';
import { ImageStorage } from '@oda/storage';

export async function resolveImageUrls(value: unknown, storage: ImageStorage): Promise<unknown> {
  const urls = new Map<string, Promise<string | null>>();
  async function visit(item: unknown): Promise<unknown> {
    if (Array.isArray(item)) return Promise.all(item.map(visit));
    if (!item || typeof item !== 'object') return item;
    const prototype = Object.getPrototypeOf(item);
    if (prototype !== Object.prototype && prototype !== null) return item;
    return Object.fromEntries(await Promise.all(Object.entries(item).map(async ([key, value]) => {
      if (key === 'imageUrl' && typeof value === 'string') {
        if (!urls.has(value)) urls.set(value, storage.resolveImageUrl(value));
        return [key, await urls.get(value)];
      }
      return [key, await visit(value)];
    })));
  }
  return visit(value);
}

@Injectable()
export class ImageUrlsInterceptor implements NestInterceptor, OnModuleDestroy {
  private readonly storage = new ImageStorage();

  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http' || this.storage.driver === 'local') return next.handle();
    // Assina depois dos caches dos services; URLs temporarias nunca sao persistidas no banco.
    return next.handle().pipe(mergeMap(value => resolveImageUrls(value, this.storage)));
  }

  onModuleDestroy() { this.storage.destroy(); }
}
