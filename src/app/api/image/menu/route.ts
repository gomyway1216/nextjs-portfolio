import { NextRequest, NextResponse } from 'next/server';
import { getStorage } from '@/lib/firebase-admin';
import { ensureAdmin } from '@/lib/auth-utils';
import { checkUploadedImage, isImageUploadRequestTooLarge } from '@/lib/imageUpload';

import { withActivityLog } from '@/app/api/_lib/withActivityLog';
/**
 * POST /api/image/menu
 * Upload a menu/post image to Firebase Storage
 * Required form data:
 * - file: File (a JPEG, PNG, GIF, WebP or AVIF image, by its bytes)
 * Admin-only (ensureAdmin).
 */
export const POST = withActivityLog('next_api.image.menu.POST', async (request: NextRequest) => {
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

    if (!file) {
      return NextResponse.json(
        { error: 'No file provided' },
        { status: 400 }
      );
    }

    const image = await checkUploadedImage(file);
    if (!image.ok) {
      return NextResponse.json({ error: image.error }, { status: image.status });
    }

    const storage = getStorage();
    const bucket = storage.bucket();

    // Create a file path in the 'post' directory
    const filePath = `post/${image.fileName}`;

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
      { downloadURL, message: 'Menu image uploaded successfully' },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error uploading menu image:', error);
    return NextResponse.json(
      { error: 'Failed to upload menu image' },
      { status: 500 }
    );
  }
});
