import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getAllPostSlugs, getPostBySlug, getPrevNext, getRelatedPosts } from '../../../lib/blog';
import { formatBlogDate, toAbsoluteBlogUrl } from '../../../lib/blog-shared';
import { BlogRow, BlogTags } from '../../../../components/BlogCard';
import BlogArticle from '../../../../components/BlogArticle';
import BlogProgress from '../../../../components/BlogProgress';
import Script from 'next/script';
import BlogShare from '../../../../components/BlogShare';
import { Arrow } from '../../../../components/Navbar';
import '../../../blog-contact.css';

export const revalidate = 300;

export async function generateStaticParams() { return getAllPostSlugs(); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const p = await getPostBySlug(slug);
    const pageUrl = `https://nizarsway.com/blog/${slug}`;
    const absoluteOg = toAbsoluteBlogUrl(p.ogImage);
    const ogType = absoluteOg && /\.png$/i.test(absoluteOg) ? 'image/png' : 'image/jpeg';
    const images = absoluteOg
      ? [{ url: absoluteOg, width: 1200, height: 630, type: ogType, alt: p.title }]
      : undefined;
    return {
      title: p.title,
      description: p.excerpt,
      keywords: p.tags,
      alternates: { canonical: `/blog/${slug}` },
      openGraph: {
        title: p.title,
        description: p.excerpt,
        type: 'article',
        url: pageUrl,
        siteName: 'Nizar Kadri',
        publishedTime: p.date,
        authors: [p.author],
        tags: p.tags,
        ...(images ? { images } : {}),
      },
      twitter: {
        card: 'summary_large_image',
        title: p.title,
        description: p.excerpt,
        ...(absoluteOg ? { images: [{ url: absoluteOg, alt: p.title }] } : {}),
      },
    };
  } catch {
    // A missing post must not resolve to "Post not found" metadata, which is indexable and
    // gets edge-cached under L4's lifetime: metadata is settled before the body streams, so
    // this is where the 404 has to be requested. Heads up: this segment also carries
    // loading.tsx and error.tsx, and on 15.5.29 either one alone is enough for Next to flush
    // a 200 before the not-found boundary answers, so an unknown slug still reads 200 until
    // both are dropped (or dynamicParams=false can settle it at the router, which it cannot
    // do while the app-level HTTP->HTTPS redirect in next.config.ts is still in place).
    notFound();
  }
}

const PROSE_ID = 'post-body';

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let post;
  try { post = await getPostBySlug(slug); } catch { notFound(); }
  const [related, { prev, next }] = await Promise.all([getRelatedPosts(slug), getPrevNext(slug)]);
  const url = `https://nizarsway.com/blog/${slug}`;
  const jsonLdImage =
    toAbsoluteBlogUrl(post.ogImage ?? post.coverImage) ?? `https://nizarsway.com/blog/${slug}/opengraph-image`;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.excerpt,
    datePublished: post.date,
    dateModified: post.date,
    author: { '@type': 'Person', name: post.author, url: 'https://nizarsway.com' },
    publisher: { '@type': 'Person', name: post.author, url: 'https://nizarsway.com' },
    keywords: post.tags.join(', '),
    wordCount: post.wordCount,
    image: jsonLdImage,
    url,
    mainEntityOfPage: url,
  };
  const facts = [
    { label: 'Published', value: <time dateTime={post.date}>{formatBlogDate(post.date)}</time> },
    { label: 'Reading time', value: `${post.readingTime} min` },
    { label: 'Length', value: `${post.wordCount.toLocaleString('en-US')} words` },
    { label: 'Written by', value: post.author },
  ];
  // Previous and next already have their own links; "keep reading" lists what is left.
  const beside = new Set([prev?.slug, next?.slug]);
  const more = related.filter((p) => !beside.has(p.slug));

  return (
    <div className="lg-page bl">
      <BlogProgress target={PROSE_ID} />
      <Script id="blogposting-jsonld" type="application/ld+json" strategy="beforeInteractive">{JSON.stringify(jsonLd)}</Script>
      <article className="lg-wrap">
        <header className="bl-post__head bc-rise">
          <nav aria-label="Breadcrumb">
            <Link href="/blog" className="bl-back lg-note"><Arrow /> All notes</Link>
          </nav>
          <h1 className="bl-post__title lg-display">{post.title}</h1>
          <p className="lg-body lg-body--lg">{post.excerpt}</p>
        </header>

        <div className="bl-post__grid">
          <aside className="bl-post__aside" aria-label="About this note">
            <dl className="bl-facts">
              {facts.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
            <BlogTags tags={post.tags} max={6} />
            <BlogShare title={post.title} url={url} />
          </aside>
          <BlogArticle ast={post.contentAst} id={PROSE_ID} />
        </div>

        {(prev || next) && (
          <nav aria-label="More notes" className="bl-pn">
            {prev && (
              <Link href={`/blog/${prev.slug}`} className="bl-pn__prev">
                <span className="lg-note"><Arrow /> Previous note</span>
                <span className="lg-display lg-display--sm">{prev.title}</span>
              </Link>
            )}
            {next && (
              <Link href={`/blog/${next.slug}`} className="bl-pn__next">
                <span className="lg-note">Next note <Arrow /></span>
                <span className="lg-display lg-display--sm">{next.title}</span>
              </Link>
            )}
          </nav>
        )}
      </article>

      {more.length > 0 && (
        <section aria-labelledby="keep-reading" className="lg-wrap bl-related">
          <h2 id="keep-reading" className="lg-display lg-display--md">Keep reading</h2>
          <ol className="bl-ledger">
            {more.map((p, i) => <BlogRow key={p.slug} post={p} heading="h3" index={i} />)}
          </ol>
        </section>
      )}
    </div>
  );
}
