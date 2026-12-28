export const inputKinds = ['CSV', 'IMAGE'] as const;
export type InputKind = (typeof inputKinds)[number];
export const imageFormats = ['PNG', 'JPEG'] as const;
export type ImageFormat = (typeof imageFormats)[number];

export interface InputCapabilities {
  kinds: InputKind[];
  imageFormats: ImageFormat[];
  maxUploadBytes: number;
  maxImagePixels: number | null;
  jsonToCsv: boolean;
}

const legacyUploadLimit = 10 * 1024 * 1024;
function positiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** Legacy sessions did not advertise IMAGE or JSON conversion; never infer either. */
export function decodeInputCapabilities(value: Record<string, unknown>): InputCapabilities {
  const formats = imageFormats.filter(format => Array.isArray(value.supported_image_formats)
    && value.supported_image_formats.includes(format));
  const maxImagePixels = positiveInteger(value.max_image_pixels);
  return {
    kinds: Array.isArray(value.supported_input_kinds) && value.supported_input_kinds.includes('IMAGE')
      && formats.length > 0 && maxImagePixels !== null ? ['CSV', 'IMAGE'] : ['CSV'],
    imageFormats: formats,
    maxUploadBytes: positiveInteger(value.max_upload_bytes) ?? legacyUploadLimit,
    maxImagePixels,
    jsonToCsv: value.json_to_csv === true,
  };
}

export function fileAccept(kind: InputKind, formats: readonly ImageFormat[], jsonToCsv = false): string {
  if (kind === 'CSV') return jsonToCsv ? '.csv,text/csv,.json,application/json' : '.csv,text/csv';
  return [formats.includes('PNG') && '.png,image/png', formats.includes('JPEG') && '.jpg,.jpeg,image/jpeg']
    .filter(Boolean).join(',');
}

export function validFileExtension(name: string, kind: InputKind, formats: readonly ImageFormat[], jsonToCsv = false): boolean {
  return kind === 'CSV' ? /\.csv$/i.test(name) || (jsonToCsv && /\.json$/i.test(name)) :
    (formats.includes('PNG') && /\.png$/i.test(name)) || (formats.includes('JPEG') && /\.jpe?g$/i.test(name));
}

export interface ImageMetadata {
  format: ImageFormat;
  width: number;
  height: number;
  pixels: number;
}

/** Confirm dimensions only from server-validated image metadata. */
export function readImageMetadata(value: Record<string, unknown>): ImageMetadata {
  const format = imageFormats.find(format => format === value.image_format);
  const width = positiveInteger(value.width), height = positiveInteger(value.height);
  const pixels = positiveInteger(value.decoded_pixels);
  if (!format || width === null || height === null || pixels === null || width * height !== pixels) {
    throw new Error('Invalid image metadata returned by the service.');
  }
  return { format, width, height, pixels };
}

export function imageDescription(image: ImageMetadata): string {
  return `${image.format} · ${image.width} × ${image.height} px · ${image.pixels.toLocaleString('en-US')} pixels`;
}
