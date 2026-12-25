// A picture the user pastes into the conversation is drawn anew before it
// can be sent: smaller where needed, and as a plain JPEG. What the file
// carried besides its pixels, such as where and with what it was made, is
// left behind.

/** The long side it is brought down to, each tried in turn. */
const LONG_SIDES = [1600, 1080];
/** What one upload may weigh. */
export const MAX_IMAGE_BYTES = 2.4 * 1024 * 1024;
const QUALITY = 0.85;

export type ImageSize = { width: number; height: number };
export type ImageRefusal = 'unsupported' | 'tooLarge';

/**
 * The picture a paste carries, where a picture is all it is. Copied text
 * can come with a picture of itself: there the text is what was meant.
 */
export const pastedImage = (
  data: Pick<DataTransfer, 'files' | 'getData'> | null
) => {
  if (!data || data.getData('text/plain')) return undefined;
  return Array.from(data.files).find(({ type }) => type.startsWith('image/'));
};

/** The size at which the long side fits. A picture is never enlarged. */
export const fitWithin = (
  { width, height }: ImageSize,
  longSide: number
): ImageSize => {
  const scale = Math.min(1, longSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

/**
 * Draws at each size in turn until the result is light enough. None being
 * so, there is nothing to send.
 */
export const shrinkToFit = async (
  size: ImageSize,
  draw: (size: ImageSize) => Promise<Blob | null>
) => {
  for (const longSide of LONG_SIDES) {
    const blob = await draw(fitWithin(size, longSide));
    if (blob && blob.size <= MAX_IMAGE_BYTES) return blob;
  }
  return null;
};

/** The picture to send, or why this one cannot be sent. */
export const prepareImage = async (
  file: Blob
): Promise<{ blob: Blob } | { refused: ImageRefusal }> => {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { refused: 'unsupported' };
  }
  try {
    const blob = await shrinkToFit(bitmap, ({ width, height }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) return Promise.resolve(null);
      // A JPEG has no transparency.
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
      return new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', QUALITY)
      );
    });
    return blob ? { blob } : { refused: 'tooLarge' };
  } finally {
    bitmap.close();
  }
};
