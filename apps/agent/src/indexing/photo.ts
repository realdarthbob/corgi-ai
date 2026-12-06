import { createCanvas, loadImage, type Canvas } from '@napi-rs/canvas';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { corgiPhotoSchema, type ClaimedIndexingJob, type CorgiPhoto } from '@corgi-ai/shared';
import { IMAGE_TYPES, PHOTO_JPEG_QUALITY, PHOTO_RENDER_SCALE } from '@/constants.ts';

export interface PhotoLocation {
  page: number;
  box: { x: number; y: number; w: number; h: number };
}

export class PhotoCrops {
  static baseMimeType(job: ClaimedIndexingJob): string {
    return job.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  }

  static async cut(job: ClaimedIndexingJob, location: PhotoLocation): Promise<CorgiPhoto | null> {
    const mimeType = PhotoCrops.baseMimeType(job);
    const isPdf = mimeType === 'application/pdf';
    if (!isPdf && !IMAGE_TYPES.has(mimeType)) return null;
    const { page, box } = location;
    if (box.x < 0 || box.y < 0 || box.w <= 0 || box.h <= 0) return null;
    if (box.x + box.w > 1 || box.y + box.h > 1) return null;
    if (!isPdf && page !== 1) return null;

    try {
      const buffer = Buffer.from(job.contentBase64, 'base64');
      const jpeg = isPdf
        ? await PhotoCrops.cropPdf(buffer, page, box)
        : await PhotoCrops.cropImage(buffer, box);
      if (jpeg === null) return null;
      const photo = corgiPhotoSchema.safeParse({
        mimeType: 'image/jpeg',
        contentBase64: jpeg.toString('base64')
      });
      return photo.success ? photo.data : null;
    } catch {
      return null;
    }
  }

  private static async cropPdf(
    buffer: Buffer,
    pageNumber: number,
    box: PhotoLocation['box']
  ): Promise<Buffer | null> {
    const task = getDocument({ data: new Uint8Array(buffer), verbosity: 0 });
    try {
      const pdf = await task.promise;
      if (pageNumber < 1 || pageNumber > pdf.numPages) return null;
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: PHOTO_RENDER_SCALE });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      // pdfjs types `canvas` as an HTMLCanvasElement, which a @napi-rs/canvas Canvas is not.
      await page.render({ canvas: canvas as never, viewport }).promise;
      return await PhotoCrops.encode(canvas, canvas.width, canvas.height, box);
    } finally {
      await task.destroy();
    }
  }

  private static async cropImage(
    buffer: Buffer,
    box: PhotoLocation['box']
  ): Promise<Buffer | null> {
    // loadImage treats a string as a URL or file path and may fetch it, so it is only given a Buffer.
    const image = await loadImage(buffer);
    return PhotoCrops.encode(image, image.width, image.height, box);
  }

  private static async encode(
    source: Canvas | Awaited<ReturnType<typeof loadImage>>,
    width: number,
    height: number,
    box: PhotoLocation['box']
  ): Promise<Buffer | null> {
    const sx = Math.round(box.x * width);
    const sy = Math.round(box.y * height);
    const sw = Math.round((box.x + box.w) * width) - sx;
    const sh = Math.round((box.y + box.h) * height) - sy;
    if (sw < 1 || sh < 1) return null;
    const crop = createCanvas(sw, sh);
    crop.getContext('2d').drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
    return crop.encode('jpeg', PHOTO_JPEG_QUALITY);
  }
}
