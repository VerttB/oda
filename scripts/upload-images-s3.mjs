import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { uploadImages } from '../shared/storage/dist/upload-images.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env') });
uploadImages(process.argv.slice(2), path.join(root, 'apps/api/static')).catch(error => {
  console.error(`[Imagens] ${error.name}: ${error.message}`);
  process.exitCode = 1;
});
