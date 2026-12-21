import { NextRequest, NextResponse } from 'next/server';

export type LimitedJsonResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; response: NextResponse };

const tooLarge = () => NextResponse.json({ error: 'Payload too large' }, { status: 413 });
const malformed = () => NextResponse.json({ error: 'Malformed JSON body' }, { status: 400 });

/**
 * Read a JSON object body of at most `maxBytes` bytes. The declared
 * content-length is checked first, then the bytes actually read (a chunked
 * body has no content-length), so an oversized body is never buffered whole.
 */
export async function readLimitedJson(request: NextRequest, maxBytes: number): Promise<LimitedJsonResult> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, response: tooLarge() };

  const reader = request.body?.getReader();
  if (!reader) return { ok: false, response: malformed() };
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false, response: tooLarge() };
    }
    chunks.push(value);
  }

  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, response: malformed() };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, response: malformed() };
  }
}
