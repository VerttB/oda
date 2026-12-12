import { ImageStorage } from '@oda/storage';
import { resolveImageUrls } from './image-urls.interceptor';

describe('URLs de imagens nas respostas', () => {
  it('resolve imagens aninhadas e duplicadas sem modificar o objeto armazenado no cache', async () => {
    const storage = new ImageStorage();
    const sign = jest.spyOn(storage, 'resolveImageUrl').mockResolvedValue('https://s3.test/assinada');
    const cached = { imageUrl: '/static/1234567890123456.webp', membros: [
      { imageUrl: '/static/1234567890123456.webp', nome: 'Pessoa' },
    ], data: new Date('2026-01-01') };
    const response: any = await resolveImageUrls(cached, storage);
    expect(response.imageUrl).toBe('https://s3.test/assinada');
    expect(response.membros[0].imageUrl).toBe(response.imageUrl);
    expect(sign).toHaveBeenCalledTimes(1);
    expect(cached.imageUrl).toContain('/static/');
    expect(response.data).toBe(cached.data);
    storage.destroy();
  });
});
