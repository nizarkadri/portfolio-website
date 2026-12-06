import { createHmac, timingSafeEqual } from 'node:crypto';
import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const SLUG_RE = /^[a-z0-9-]+$/;
const SIGNATURE_RE = /^sha256=([a-f0-9]{64})$/i;
const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function verifyHmacSignature(rawBody: string, headerValue: string | null, secret: string): boolean {
  if (!headerValue) return false;
  const match = SIGNATURE_RE.exec(headerValue.trim());
  if (!match) return false;

  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest();
  const provided = Buffer.from(match[1], 'hex');
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

/**
 * Webhook invoked by nizarkadri/blog-content GitHub Actions on push to `main`
 * to purge the Next.js Data Cache and ISR routes without redeploying Cloud Run.
 */
export async function POST(req: Request) {
  const secret = process.env.BLOG_REVALIDATE_SECRET;
  if (!secret) {
    console.error('Revalidate blog route: BLOG_REVALIDATE_SECRET is not configured');
    return NextResponse.json(
      { ok: false, error: 'BLOG_REVALIDATE_SECRET is not configured' },
      { status: 500, headers: NO_STORE }
    );
  }

  const rawBody = await req.text();
  const signature = req.headers.get('x-hub-signature-256');
  if (!verifyHmacSignature(rawBody, signature, secret)) {
    return NextResponse.json(
      { ok: false, error: 'Invalid signature' },
      { status: 401, headers: NO_STORE }
    );
  }

  let slugs: string[] = [];
  if (rawBody.trim().length > 0) {
    try {
      const payload = JSON.parse(rawBody) as { slugs?: unknown };
      if (Array.isArray(payload?.slugs)) {
        slugs = payload.slugs.filter((s): s is string => typeof s === 'string' && SLUG_RE.test(s));
      }
    } catch {
      return NextResponse.json(
        { ok: false, error: 'Invalid JSON payload' },
        { status: 400, headers: NO_STORE }
      );
    }
  }

  const revalidatedTags = ['blog'];
  const revalidatedPaths = ['/blog', '/sitemap.xml', '/blog/[slug]'];

  revalidateTag('blog');
  revalidatePath('/blog');
  revalidatePath('/sitemap.xml');
  revalidatePath('/blog/[slug]', 'page');

  for (const slug of slugs) {
    const tag = `blog:${slug}`;
    const postPath = `/blog/${slug}`;
    revalidateTag(tag);
    revalidatePath(postPath);
    revalidatedTags.push(tag);
    revalidatedPaths.push(postPath);
  }

  return NextResponse.json(
    {
      ok: true,
      revalidated: {
        tags: revalidatedTags,
        paths: revalidatedPaths,
      },
      timestamp: new Date().toISOString(),
    },
    { headers: NO_STORE }
  );
}
