import { supabase } from './supabase'
import { resizeImage } from './resizeImage'
import { imagePath, validateImageFile } from './rwa'

export const IMAGE_BUCKET = 'rwa-images'

/** What an edit form holds about its picture: a new file to upload, or a request to drop the current one. */
export type ImageChange = { file: File | null; remove: boolean }

export async function removeImage(path: string | null | undefined): Promise<void> {
  if (path) await supabase.storage.from(IMAGE_BUCKET).remove([path])
}

/** Applies a picture change and returns the path to store on the row. The old file is cleaned up with cleanupAfterSave. */
export async function applyImageChange(folder: string, current: string | null, change: ImageChange): Promise<{ path: string | null; error?: string }> {
  if (change.file) {
    const problem = validateImageFile(change.file)
    if (problem) return { path: current, error: problem }
    let blob: Blob
    try { blob = await resizeImage(change.file) } catch (e) { return { path: current, error: (e as Error).message } }
    const path = imagePath(folder, crypto.randomUUID())
    const up = await supabase.storage.from(IMAGE_BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
    if (up.error) return { path: current, error: up.error.message }
    return { path }
  }
  return { path: change.remove ? null : current }
}

/** After the row is saved: delete the replaced or removed picture. Best effort. */
export async function cleanupAfterSave(oldPath: string | null, newPath: string | null): Promise<void> {
  if (oldPath && oldPath !== newPath) await removeImage(oldPath)
}
