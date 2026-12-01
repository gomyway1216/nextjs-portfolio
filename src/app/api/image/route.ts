import { NextRequest, NextResponse } from 'next/server';
import { getStorage } from '@/lib/firebase-admin';
import { ensureAdmin } from '@/lib/auth-utils';
import { checkUploadedImage, isImageUploadRequestTooLarge, isImageUploadType, isSafeImageEntityId } from '@/lib/imageUpload';

import { withActivityLog } from '@/app/api/_lib/withActivityLog';
/**
 * POST /api/image
 * Upload an image to Firebase Storage
 * Required form data:
 * - file: File (a JPEG, PNG, GIF, WebP or AVIF image, by its bytes)
 * - type: string ('project', 'blog' or 'hobby')
 * - id: string (the ID of the entity: one path segment)
 * Admin-only (ensureAdmin).
 */
export const POST = withActivityLog('next_api.image.POST', async (request: NextRequest) => {
  try {
    const { user, response } = await ensureAdmin(request);
    if (!user) {
      return response!;
    }

    // Refuse an oversized body before parsing it; the file itself is measured again below.
    if (isImageUploadRequestTooLarge(request)) {
      return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
    }

    const formData = await request.formData();
    const file = formData.get('file');
    const type = formData.get('type');
    const id = formData.get('id');

    if (!file) {
      return NextResponse.json(
        { error: 'No file provided' },
        { status: 400 }
      );
    }

    if (!type || !id) {
      return NextResponse.json(
        { error: 'Missing required parameters: type, id' },
        { status: 400 }
      );
    }

    if (!isImageUploadType(type)) {
      return NextResponse.json({ error: 'Unsupported upload type' }, { status: 400 });
    }

    if (!isSafeImageEntityId(id)) {
      return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
    }

    const image = await checkUploadedImage(file);
    if (!image.ok) {
      return NextResponse.json({ error: image.error }, { status: image.status });
    }

    const storage = getStorage();
    const bucket = storage.bucket();

    // Create a unique file path
    const filePath = `${type}/${id}/${image.fileName}`;

    // Upload the file
    const fileRef = bucket.file(filePath);
    await fileRef.save(image.bytes, {
      metadata: {
        contentType: image.contentType,
      },
    });

    // Make the file publicly accessible
    await fileRef.makePublic();

    // Get the public URL
    const downloadURL = `https://storage.googleapis.com/${bucket.name}/${filePath}`;

    return NextResponse.json(
      { downloadURL, message: 'Image uploaded successfully' },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error uploading image:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: `Failed to upload image: ${errorMessage}` },
      { status: 500 }
    );
  }
});
