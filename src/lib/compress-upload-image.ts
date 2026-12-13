export type UploadCompressionOptions = {
  maxEdge?: number;
  targetMaxBytes?: number;
  directMaxBytes?: number;
};

const DEFAULT_MAX_EDGE = 1080;
const DEFAULT_TARGET_MAX_BYTES = 200 * 1024;
const DEFAULT_DIRECT_MAX_BYTES = 150 * 1024;

function outputFileName(originalName: string, mimeType: string): string {
  const extension = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/jpeg' ? 'jpg' : 'png';
  const stem = originalName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'image';

  return `${stem}.${extension}`;
}

function opaqueJpegCanvas(sourceCanvas: HTMLCanvasElement): HTMLCanvasElement {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return sourceCanvas;
  }

  const opaque = document.createElement('canvas');

  opaque.width = sourceCanvas.width;
  opaque.height = sourceCanvas.height;
  const ctx = opaque.getContext('2d');

  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.drawImage !== 'function') {
    return sourceCanvas;
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, opaque.width, opaque.height);
  ctx.drawImage(sourceCanvas, 0, 0);

  return opaque;
}

export async function encodeCanvasRasterBlob(
  canvas: HTMLCanvasElement,
  qualities: readonly number[] = [0.85, 0.76, 0.66],
  targetMaxBytes = DEFAULT_TARGET_MAX_BYTES,
): Promise<{ blob: Blob; mimeType: string }> {
  if (typeof canvas.toBlob !== 'function') {
    throw new Error('Canvas encoding is unavailable.');
  }

  for (const mimeType of ['image/webp', 'image/jpeg'] as const) {
    const targetCanvas = mimeType === 'image/jpeg' ? opaqueJpegCanvas(canvas) : canvas;
    let lastBlob: Blob | null = null;

    for (const quality of qualities) {
      const candidate = await new Promise<Blob | null>((resolve) => {
        try {
          targetCanvas.toBlob(resolve, mimeType, quality);
        } catch {
          resolve(null);
        }
      });

      if (!candidate || candidate.type !== mimeType) break;
      lastBlob = candidate;
      if (candidate.size <= targetMaxBytes) {
        return { blob: candidate, mimeType };
      }
    }

    if (lastBlob) {
      return { blob: lastBlob, mimeType };
    }
  }

  const pngFallback = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));

  if (!pngFallback) throw new Error('Unable to prepare image.');

  return { blob: pngFallback, mimeType: pngFallback.type || 'image/png' };
}

async function decodeImageSource(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      return createImageBitmap(file);
    }
  }

  const objectUrl = URL.createObjectURL(file);

  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unable to decode image.'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageFileForUpload(
  file: File,
  options: UploadCompressionOptions = {},
): Promise<File> {
  const directMaxBytes = options.directMaxBytes ?? DEFAULT_DIRECT_MAX_BYTES;
  const maxEdge = options.maxEdge ?? DEFAULT_MAX_EDGE;
  const targetMaxBytes = options.targetMaxBytes ?? DEFAULT_TARGET_MAX_BYTES;

  if (file.size <= directMaxBytes) return file;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return file;

  try {
    const source = await decodeImageSource(file);
    const sourceWidth = 'naturalWidth' in source ? source.naturalWidth : source.width;
    const sourceHeight = 'naturalHeight' in source ? source.naturalHeight : source.height;

    if (!sourceWidth || !sourceHeight) {
      if ('close' in source && typeof source.close === 'function') source.close();
      return file;
    }

    const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    const canvas = document.createElement('canvas');

    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');

    if (!context) {
      if ('close' in source && typeof source.close === 'function') source.close();
      return file;
    }

    context.drawImage(source as CanvasImageSource, 0, 0, width, height);
    if ('close' in source && typeof source.close === 'function') source.close();

    const { blob, mimeType } = await encodeCanvasRasterBlob(canvas, [0.84, 0.74, 0.64], targetMaxBytes);

    if (blob.size >= file.size && file.size <= 5 * 1024 * 1024) {
      return file;
    }

    return new File([blob], outputFileName(file.name, mimeType), {
      type: mimeType,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}
