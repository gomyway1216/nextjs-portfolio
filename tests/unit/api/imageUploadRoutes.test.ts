import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// POST /api/image and /api/image/menu with a stand-in storage bucket: nothing is uploaded anywhere.

const fakes = vi.hoisted(() => ({
  saved: [] as Array<{ path: string; bytes: number; contentType: string; public: boolean }>,
  accounts: {
    'fake-token-admin': { uid: 'test-uid-admin', admin: true },
    'fake-token-user': { uid: 'test-uid-user' },
  } as Record<string, { uid: string; admin?: boolean }>,
}));

vi.mock('@/lib/firebase-admin', () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => {
      const account = fakes.accounts[token];
      if (!account) throw new Error('fake auth: not a token of these tests');
      return structuredClone(account);
    },
  }),
  getStorage: () => ({
    bucket: () => ({
      name: 'example-bucket',
      file: (path: string) => {
        const entry = { path, bytes: 0, contentType: '', public: false };
        return {
          save: async (buffer: Buffer, options: { metadata: { contentType: string } }) => {
            entry.bytes = buffer.length;
            entry.contentType = options.metadata.contentType;
            fakes.saved.push(entry);
          },
          makePublic: async () => {
            entry.public = true;
          },
        };
      },
    }),
  }),
}));
vi.mock('@/app/api/_lib/withActivityLog', () => ({
  withActivityLog: (_action: string, handler: unknown) => handler,
}));

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const WEBP = new TextEncoder().encode('RIFF\u0010\u0000\u0000\u0000WEBPVP8 ');
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');

function upload(path: string, fields: { file?: File; type?: string; id?: string }, token = 'fake-token-admin'): NextRequest {
  const form = new FormData();
  if (fields.file) form.append('file', fields.file);
  if (fields.type !== undefined) form.append('type', fields.type);
  if (fields.id !== undefined) form.append('id', fields.id);
  return new NextRequest(`https://site.example.test${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
}

const file = (bytes: Uint8Array, name: string, type: string) => new File([bytes as BlobPart], name, { type });

async function image(fields: Parameters<typeof upload>[1], token?: string) {
  const { POST } = await import('@/app/api/image/route');
  const response = await POST(upload('/api/image', fields, token), undefined as never);
  return { status: response!.status, body: (await response!.json()) as Record<string, unknown> };
}

async function menu(fields: Parameters<typeof upload>[1], token?: string) {
  const { POST } = await import('@/app/api/image/menu/route');
  const response = await POST(upload('/api/image/menu', fields, token), undefined as never);
  return { status: response!.status, body: (await response!.json()) as Record<string, unknown> };
}

beforeEach(() => {
  fakes.saved = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/image', () => {
  it.each([
    ['project', 'aB3dE5gH7jK9mN1pQ3sT', 'thumb.png'],
    ['blog', 'undefined', 'cover.png'],
    ['hobby', 'item-gallery', 'IMG_2041 (1).png'],
    ['hobby', 'category', '富士山の写真.png'],
  ])('stores a %s image at the same path and URL as before', async (type, id, name) => {
    const { status, body } = await image({ file: file(PNG, name, 'image/png'), type, id });
    expect(status).toBe(201);
    expect(fakes.saved).toEqual([{ path: `${type}/${id}/${name}`, bytes: PNG.length, contentType: 'image/png', public: true }]);
    expect(body.downloadURL).toBe(`https://storage.googleapis.com/example-bucket/${type}/${id}/${name}`);
  });

  it('stores the type the bytes show, not the one the client claims', async () => {
    const { status } = await image({ file: file(JPEG, 'photo.jpg', 'text/html'), type: 'project', id: 'p1' });
    expect(status).toBe(201);
    expect(fakes.saved[0].contentType).toBe('image/jpeg');
  });

  it.each([
    ['an SVG (can carry script)', file(SVG, 'logo.svg', 'image/svg+xml')],
    ['HTML labelled as a PNG', file(HTML, 'x.png', 'image/png')],
  ])('refuses %s', async (_case, upload) => {
    const { status } = await image({ file: upload, type: 'project', id: 'p1' });
    expect(status).toBe(415);
    expect(fakes.saved).toEqual([]);
  });

  it.each(['../secrets', 'profile', 'post/x', '', 'Project'])('refuses the type %j', async (type) => {
    const { status } = await image({ file: file(PNG, 'a.png', 'image/png'), type, id: 'p1' });
    expect(status).toBe(400);
    expect(fakes.saved).toEqual([]);
  });

  it.each(['..', '../profile', 'a/b', 'a\\b', '.hidden', 'x\u0000y', 'x'.repeat(129)])('refuses the id %j', async (id) => {
    const { status } = await image({ file: file(PNG, 'a.png', 'image/png'), type: 'project', id });
    expect(status).toBe(400);
    expect(fakes.saved).toEqual([]);
  });

  it.each([
    ['../../profile/photo.png', 'photo.png'],
    ['..\\..\\evil.png', 'evil.png'],
    ['a..b.png', 'a_b.png'],
    ['x?y#z%2F.png', 'x_y_z_2F.png'],
    ['tab\there.png', 'tab_here.png'],
    ['..', 'image.png'],
    ['.htaccess', 'image.png'],
  ])('keeps the file name %j to one safe segment', async (name, expected) => {
    const { status } = await image({ file: file(PNG, name, 'image/png'), type: 'blog', id: 'post1' });
    expect(status).toBe(201);
    expect(fakes.saved[0].path).toBe(`blog/post1/${expected}`);
  });

  it('refuses an image over 10 MB', async () => {
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(PNG);
    const { status } = await image({ file: file(big, 'big.png', 'image/png'), type: 'blog', id: 'post1' });
    expect(status).toBe(413);
    expect(fakes.saved).toEqual([]);
  });

  it('refuses a body declared larger than any allowed image before parsing it', async () => {
    const { POST } = await import('@/app/api/image/route');
    const request = new NextRequest('https://site.example.test/api/image', {
      method: 'POST',
      headers: { authorization: 'Bearer fake-token-admin', 'content-length': String(50 * 1024 * 1024), 'content-type': 'multipart/form-data; boundary=x' },
      body: 'not parsed',
    });
    const formData = vi.spyOn(request, 'formData');
    const response = await POST(request, undefined as never);
    expect(response!.status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
    expect(fakes.saved).toEqual([]);
  });

  it('stays admin-only', async () => {
    expect((await image({ file: file(PNG, 'a.png', 'image/png'), type: 'blog', id: 'p' }, 'fake-token-user')).status).toBe(403);
    expect(fakes.saved).toEqual([]);
  });
});

describe('POST /api/image/menu', () => {
  it('stores a post image at post/<name> as before', async () => {
    const { status, body } = await menu({ file: file(WEBP, 'diagram.webp', 'image/webp') });
    expect(status).toBe(201);
    expect(fakes.saved).toEqual([{ path: 'post/diagram.webp', bytes: WEBP.length, contentType: 'image/webp', public: true }]);
    expect(body.downloadURL).toBe('https://storage.googleapis.com/example-bucket/post/diagram.webp');
  });

  it('keeps a crafted file name inside post/', async () => {
    expect((await menu({ file: file(PNG, '../blog/x/cover.png', 'image/png') })).status).toBe(201);
    expect(fakes.saved[0].path).toBe('post/cover.png');
  });

  it('refuses a file that is not an image, and anyone but the admin', async () => {
    expect((await menu({ file: file(SVG, 'a.svg', 'image/svg+xml') })).status).toBe(415);
    expect((await menu({ file: file(PNG, 'a.png', 'image/png') }, 'fake-token-user')).status).toBe(403);
    expect(fakes.saved).toEqual([]);
  });
});
