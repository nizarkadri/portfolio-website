// app/lib/blog-shared.ts: pure types + zod schema, safe for client+server.
import { z } from 'zod';

export const blogFrontmatterSchema = z.object({
  title: z.string().min(3).max(200),
  date: z.coerce.date(),
  slug: z.string().min(1).max(120).optional(),
  excerpt: z.string().min(20).max(400),
  tags: z.array(z.string().min(1).max(40)).default([]),
  coverImage: z.string().optional(),
  author: z.string().max(120).default('Nizar Kadri'),
  readingTime: z.number().int().min(1).optional(),
  featured: z.boolean().default(false),
});
export type BlogFrontmatter = z.infer<typeof blogFrontmatterSchema>;

export interface BlogPostSummary {
  slug: string; title: string; excerpt: string; date: string; tags: string[];
  coverImage?: string; ogImage?: string; author: string; readingTime: number; featured: boolean; wordCount: number;
}
export interface BlogIndexEntry extends BlogPostSummary {
  path: string;
}
export interface BlogIndex {
  version: number;
  blogIndexOgImage?: string;
  posts: BlogIndexEntry[];
}
export interface BlogNode { type: string; value?: string; children?: BlogNode[]; depth?: number; url?: string; alt?: string; ordered?: boolean; lang?: string; align?: string[]; }
export interface BlogPost extends BlogPostSummary { contentAst: BlogNode; }

export const BLOG_CONTENT_RAW_BASE = 'https://raw.githubusercontent.com/nizarkadri/blog-content/main';

/**
 * Normalizes blog image references (`../images/...`, `/images/blog/...`, `/images/...`, `images/...`)
 * against either the remote raw GitHub base (producing `.../images/<file>`) or the local fallback
 * `/images/blog` directory. Absolute http(s) URLs are preserved verbatim.
 */
export function resolveBlogImageUrl(rawUrl: string | undefined, targetBase: string): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;

  const normalized = trimmed.replace(/\\/g, '/').replace(/^(\.\.\/|\.\/|\/)+/, '');
  let relativeImagePath: string | undefined;
  if (normalized.startsWith('images/blog/')) {
    relativeImagePath = normalized.slice('images/blog/'.length);
  } else if (normalized.startsWith('images/')) {
    relativeImagePath = normalized.slice('images/'.length);
  }

  if (!relativeImagePath) return trimmed;
  const cleanBase = targetBase.replace(/\/+$/, '');
  return cleanBase.startsWith('http')
    ? `${cleanBase}/images/${relativeImagePath}`
    : `${cleanBase}/${relativeImagePath}`;
}

/** Resolves a local path against `siteOrigin` while leaving external http(s) URLs untouched. */
export function toAbsoluteBlogUrl(url: string | undefined, siteOrigin = 'https://nizarsway.com'): string | undefined {
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  const origin = siteOrigin.replace(/\/+$/, '');
  return `${origin}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function estimateReadingTime(content: string): number {
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
// timeZone is pinned so the server and the browser print the same day.
export function formatBlogDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
export function formatBlogDateShort(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
export const newPostSchema = blogFrontmatterSchema.extend({
  title: z.string().min(3).max(200),
  excerpt: z.string().min(20).max(400),
  content: z.string().min(200, 'Write at least ~200 characters of markdown'),
});
export type NewPostInput = z.infer<typeof newPostSchema>;
