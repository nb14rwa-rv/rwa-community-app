// Shrinks a phone photo before upload so receipts stay around 200 KB.
// Free-plan storage is 1 GB; uncompressed phone photos (3-5 MB) would fill it in about 3 years.

const MAX_EDGE = 1600
const QUALITY = 0.7
export const MAX_UPLOAD_BYTES = 1024 * 1024 // matches the bucket's file_size_limit

export async function compressImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo (JPEG or PNG).')

  // imageOrientation keeps phone photos upright after the canvas re-encode.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not process the photo on this device.')
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  if (!blob) throw new Error('Could not compress the photo. Try a different one.')
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error('Photo is still too large after compression. Retake it closer or in better light.')
  return blob
}
