import { NextResponse } from 'next/server';
import { ApiError, handleApiError, requireWorkoutUserId } from '@/lib/workout/api';
import { MAX_COFFEE_PHOTO_BYTES, saveCoffeePhoto } from '@/lib/coffee/store';

/** Upload a brew photo (multipart field "image"); returns the id to put on the brew. */
export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const form = await request.formData().catch(() => null);
    const image = form?.get('image');
    if (!(image instanceof File) || !image.size) throw new ApiError(400, 'Choose a photo to upload.');
    if (image.type && (!image.type.startsWith('image/') || image.type === 'image/svg+xml')) throw new ApiError(400, 'That file is not a photo.');
    if (image.size > MAX_COFFEE_PHOTO_BYTES) throw new ApiError(413, 'Photos can be up to 15 MB.');
    const id = await saveCoffeePhoto(userId, Buffer.from(await image.arrayBuffer())).catch(() => {
      throw new ApiError(400, 'That photo’s format isn’t supported. Try a JPEG or PNG.');
    });
    return NextResponse.json({ success: true, id });
  } catch (error) {
    return handleApiError(error, 'Coffee photo upload failed');
  }
}
