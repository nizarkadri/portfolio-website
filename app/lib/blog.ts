'use server';
// Remote-first blog reads from nizarkadri/blog-content (main branch) via raw.githubusercontent.com
// with Next.js ISR (revalidate: 300, tag: 'blog') and clean fallback to local data/blog/ when offline.
import fs from 'fs';
import path from 'path';
import { cache } from 'react';
import matter from 'gray-matter';
import { remark } from 'remark';
import {
  BLOG_CONTENT_RAW_BASE,
  BlogIndex,
  BlogIndexEntry,
  BlogNode,
  BlogPost,
  BlogPostSummary,
  estimateReadingTime,
  resolveBlogImageUrl,
} from './blog-shared';

const BLOG_REVALIDATE_SECONDS = 300;
const BLOG_FETCH_TIMEOUT_MS = 5000;
const SLUG_RE = /^[a-z0-9-]+$/;

const dir = path.join(process.cwd(), 'data/blog');
const fileNames = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md')) : []);

function getRawBase(): string {
  return (process.env.BLOG_CONTENT_RAW_BASE || BLOG_CONTENT_RAW_BASE).replace(/\/+$/, '');
}

class PostNotFoundError extends Error {
  constructor(slug: string) {
    super(`Post not found: ${slug}`);
    this.name = 'PostNotFoundError';
  }
}

function resolveLocalOgImage(slug: string, coverImage?: string): string | undefined {
  const staticCard = `/images/blog/og/${slug}.jpg`;
  if (fs.existsSync(path.join(process.cwd(), 'public', 'images', 'blog', 'og', `${slug}.jpg`))) {
    return staticCard;
  }
  if (coverImage && /\.(jpe?g|png)$/i.test(coverImage)) {
    return coverImage;
  }
  return undefined;
}

function resolveRemoteOgFallback(coverImage?: string): string | undefined {
  if (coverImage && /\.(jpe?g|png)$/i.test(coverImage)) {
    return coverImage;
  }
  return undefined;
}

function rewriteAstImages(node: BlogNode, imageBase: string): BlogNode {
  const nextUrl =
    node.type === 'image' && node.url ? resolveBlogImageUrl(node.url, imageBase) ?? node.url : node.url;
  const nextChildren = node.children?.map((child) => rewriteAstImages(child, imageBase));
  return {
    ...node,
    ...(nextUrl !== undefined ? { url: nextUrl } : {}),
    ...(nextChildren !== undefined ? { children: nextChildren } : {}),
  };
}

function toSummary(
  slug: string,
  data: Record<string, unknown>,
  content: string,
  imageBase: string,
  ogImage?: string
): BlogPostSummary {
  const date = data.date instanceof Date ? data.date.toISOString() : String(data.date ?? new Date().toISOString());
  const wordCount = content.trim().split(/\s+/).filter(Boolean).length;
  const resolvedSlug = String(data.slug ?? slug);
  const coverImage = resolveBlogImageUrl(data.coverImage ? String(data.coverImage) : undefined, imageBase);
  return {
    slug: resolvedSlug,
    title: String(data.title ?? slug),
    excerpt: String(data.excerpt ?? ''),
    date,
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    coverImage,
    ogImage: ogImage ?? (imageBase.startsWith('http') ? resolveRemoteOgFallback(coverImage) : resolveLocalOgImage(resolvedSlug, coverImage)),
    author: String(data.author ?? 'Nizar Kadri'),
    readingTime: typeof data.readingTime === 'number' ? data.readingTime : estimateReadingTime(content),
    featured: Boolean(data.featured),
    wordCount,
  };
}

function sortSummaries(posts: BlogPostSummary[]): BlogPostSummary[] {
  return [...posts].sort(
    (a, b) => Number(b.featured) - Number(a.featured) || +new Date(b.date) - +new Date(a.date)
  );
}

const readLocalFile = (fileName: string) => {
  const raw = fs.readFileSync(path.join(dir, fileName), 'utf8');
  const m = matter(raw);
  return { slug: fileName.replace(/\.md$/, ''), data: m.data as Record<string, unknown>, content: m.content };
};

function readLocalSummaries(): BlogPostSummary[] {
  return sortSummaries(
    fileNames().map((f) => {
      const r = readLocalFile(f);
      return toSummary(r.slug, r.data, r.content, '/images/blog');
    })
  );
}

function readLocalPost(slug: string): BlogPost {
  const r = readLocalFile(`${slug}.md`);
  // SAFETY: remark().parse returns mdast Root; BlogNode is a structural subset (type/value/children...) that BlogArticle only reads.
  const ast = rewriteAstImages(remark().parse(r.content) as unknown as BlogNode, '/images/blog');
  return { ...toSummary(r.slug, r.data, r.content, '/images/blog'), contentAst: ast };
}

const fetchRemoteIndex = cache(async (): Promise<BlogIndex | null> => {
  const base = getRawBase();
  try {
    const res = await fetch(`${base}/index.json`, {
      next: { revalidate: BLOG_REVALIDATE_SECONDS, tags: ['blog'] },
      signal: AbortSignal.timeout(BLOG_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(`Blog remote index returned HTTP ${res.status}; falling back to local data/blog.`);
      return null;
    }
    const json = (await res.json()) as Partial<BlogIndex>;
    if (!Array.isArray(json?.posts)) {
      console.warn('Blog remote index returned invalid schema; falling back to local data/blog.');
      return null;
    }
    return {
      version: typeof json.version === 'number' ? json.version : 1,
      blogIndexOgImage: typeof json.blogIndexOgImage === 'string' ? json.blogIndexOgImage : undefined,
      posts: json.posts,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Blog remote index unreachable (${message}); falling back to local data/blog.`);
    return null;
  }
});

function normalizeRemoteEntry(entry: BlogIndexEntry, base: string): BlogPostSummary | null {
  if (!entry?.slug || !SLUG_RE.test(entry.slug)) return null;
  const coverImage = resolveBlogImageUrl(entry.coverImage, base);
  const ogImage = entry.ogImage
    ? resolveBlogImageUrl(entry.ogImage, base)
    : resolveRemoteOgFallback(coverImage);
  return {
    slug: entry.slug,
    title: String(entry.title ?? entry.slug),
    excerpt: String(entry.excerpt ?? ''),
    date: String(entry.date ?? new Date().toISOString()),
    tags: Array.isArray(entry.tags) ? entry.tags.map(String) : [],
    coverImage,
    ogImage,
    author: String(entry.author ?? 'Nizar Kadri'),
    readingTime: typeof entry.readingTime === 'number' ? entry.readingTime : 1,
    featured: Boolean(entry.featured),
    wordCount: typeof entry.wordCount === 'number' ? entry.wordCount : 0,
  };
}

async function hasRemoteOgCard(slug: string, base: string): Promise<boolean> {
  try {
    const res = await fetch(`${base}/images/og/${slug}.jpg`, {
      method: 'HEAD',
      next: { revalidate: BLOG_REVALIDATE_SECONDS, tags: ['blog', `blog:${slug}`] },
      signal: AbortSignal.timeout(3000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const getAll = cache(async (): Promise<BlogPostSummary[]> => {
  const index = await fetchRemoteIndex();
  if (!index) {
    return readLocalSummaries();
  }
  const base = getRawBase();
  const summaries = index.posts
    .map((entry) => normalizeRemoteEntry(entry, base))
    .filter((entry): entry is BlogPostSummary => entry !== null);
  return sortSummaries(summaries);
});

export async function getBlogIndexOgImage(): Promise<string> {
  const index = await fetchRemoteIndex();
  if (!index) {
    return 'https://nizarsway.com/images/blog/og/blog-index.jpg';
  }
  const base = getRawBase();
  return (
    resolveBlogImageUrl(index.blogIndexOgImage ?? 'images/og/blog-index.jpg', base) ??
    'https://nizarsway.com/images/blog/og/blog-index.jpg'
  );
}

export async function getAllPosts(): Promise<BlogPostSummary[]> { return getAll(); }
export async function getFeaturedPost(): Promise<BlogPostSummary | null> { const a = await getAll(); return a.find((p) => p.featured) ?? a[0] ?? null; }
export async function getAllTags(): Promise<string[]> { return [...new Set((await getAll()).flatMap((p) => p.tags))].sort(); }
export async function getPostsByTag(tag: string): Promise<BlogPostSummary[]> { return (await getAll()).filter((p) => p.tags.includes(tag)); }
export async function getAllPostSlugs() { return (await getAll()).map((p) => ({ slug: p.slug })); }

const getOne = cache(async (slug: string): Promise<BlogPost> => {
  const base = getRawBase();
  const index = await fetchRemoteIndex();
  const indexEntry = index?.posts.find((p) => p.slug === slug);
  const relativePath = (indexEntry?.path || `posts/${slug}.md`).replace(/^\/+/, '');

  try {
    const res = await fetch(`${base}/${relativePath}`, {
      next: { revalidate: BLOG_REVALIDATE_SECONDS, tags: ['blog', `blog:${slug}`] },
      signal: AbortSignal.timeout(BLOG_FETCH_TIMEOUT_MS),
    });
    if (res.status === 404) {
      throw new PostNotFoundError(slug);
    }
    if (!res.ok) {
      throw new Error(`Remote post fetch failed with HTTP ${res.status}`);
    }

    const raw = await res.text();
    const m = matter(raw);
    const data = m.data as Record<string, unknown>;
    const coverImage = resolveBlogImageUrl(
      data.coverImage ? String(data.coverImage) : indexEntry?.coverImage,
      base
    );

    let ogImage: string | undefined;
    if (indexEntry) {
      ogImage = indexEntry.ogImage
        ? resolveBlogImageUrl(indexEntry.ogImage, base)
        : resolveRemoteOgFallback(coverImage);
    } else if (await hasRemoteOgCard(slug, base)) {
      ogImage = `${base}/images/og/${slug}.jpg`;
    } else {
      ogImage = resolveRemoteOgFallback(coverImage);
    }

    // SAFETY: remark().parse returns mdast Root; BlogNode is a structural subset (type/value/children...) that BlogArticle only reads.
    const ast = rewriteAstImages(remark().parse(m.content) as unknown as BlogNode, base);
    return {
      ...toSummary(slug, data, m.content, base, ogImage),
      contentAst: ast,
    };
  } catch (err) {
    if (err instanceof PostNotFoundError) {
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`Remote post "${slug}" unavailable (${message}); falling back to local data/blog.`);
    return readLocalPost(slug);
  }
});

export async function getPostBySlug(slug: string): Promise<BlogPost> {
  if (!SLUG_RE.test(slug)) throw new Error('Invalid slug');
  return getOne(slug);
}

export async function getRelatedPosts(slug: string, limit = 3): Promise<BlogPostSummary[]> {
  const all = await getAll(); const cur = all.find((p) => p.slug === slug); if (!cur) return all.slice(0, limit);
  const scored = all.filter((p) => p.slug !== slug).map((p) => ({ p, score: p.tags.filter((t) => cur.tags.includes(t)).length }));
  return scored.sort((a, b) => b.score - a.score || +new Date(b.p.date) - +new Date(a.p.date)).slice(0, limit).map((s) => s.p);
}

export async function getPrevNext(slug: string) {
  const all = await getAll(); const i = all.findIndex((p) => p.slug === slug);
  return { prev: i > 0 ? all[i - 1] : null, next: i >= 0 && i < all.length - 1 ? all[i + 1] : null };
}
