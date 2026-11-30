import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';

import { withActivityLog } from '@/app/api/_lib/withActivityLog';
import { readLimitedJson } from '@/app/api/_lib/limitedJson';
import { clientIpFrom, isRateLimited } from '@/lib/rateLimit';
import { isKuizuId } from '../_lib/validation';

const MAX_BODY_BYTES = 1_024;
const PER_IP = { limit: 30, windowMs: 60 * 1000 };

// POST /api/kuizu/qrcode - Generate QR code for sharing
export const POST = withActivityLog('next_api.kuizu.qrcode.POST', async (request: NextRequest) => {
  try {
    if (isRateLimited(`kuizu-qrcode:${clientIpFrom(request)}`, PER_IP)) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const parsed = await readLimitedJson(request, MAX_BODY_BYTES);
    if (!parsed.ok) return parsed.response;
    const { quizId } = parsed.value;

    if (!quizId) {
      return NextResponse.json(
        { error: 'Quiz ID is required' },
        { status: 400 }
      );
    }
    if (!isKuizuId(quizId)) {
      return NextResponse.json({ error: 'Invalid quiz ID' }, { status: 400 });
    }

    // Build the share URL
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://yudai-yaguchi.com';
    const shareUrl = `${baseUrl}/tools/kuizu/custom/${quizId}`;

    // Generate QR code as data URL
    const qrCodeDataUrl = await QRCode.toDataURL(shareUrl, {
      width: 300,
      margin: 2,
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    });

    return NextResponse.json({
      qrCodeDataUrl,
      shareUrl,
    });
  } catch (error) {
    console.error('Error generating kuizu QR code:', error);
    return NextResponse.json(
      { error: 'Failed to generate QR code' },
      { status: 500 }
    );
  }
});
