import { ImageResponse } from 'next/og';
import { getAllPostSlugs, getPostBySlug } from '../../../lib/blog';

export const revalidate = 300;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Engineering note on nizarsway.com';

export async function generateStaticParams() {
  return getAllPostSlugs();
}

/**
 * Automatic 1200x630 PNG sharing card fallback for any blog post that doesn't
 * ship a dedicated static `/images/blog/og/<slug>.jpg` thumbnail yet.
 */
export default async function OpenGraphImage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let title = 'AI Engineering Notes';
  let excerpt = 'Notes from production AI systems on nizarsway.com.';
  let tags: string[] = [];
  let readingTime = 5;

  try {
    const post = await getPostBySlug(slug);
    title = post.title;
    excerpt = post.excerpt;
    tags = post.tags.slice(0, 4);
    readingTime = post.readingTime;
  } catch {
    // Fallback text above
  }

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '56px 68px',
          background: 'linear-gradient(135deg, #f7fbff 0%, #e4f1fc 100%)',
          color: '#0f172a',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          borderTop: '8px solid #3f7fe0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              background: '#0f172a',
              color: '#ffffff',
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '0.08em',
              padding: '8px 18px',
              borderRadius: 999,
            }}
          >
            NIZARSWAY · ENGINEERING NOTE
          </div>
          <div style={{ display: 'flex', fontSize: 18, color: '#3f7fe0', fontWeight: 700 }}>
            {`${readingTime} MIN READ`}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ fontSize: title.length > 62 ? 46 : 54, fontWeight: 800, lineHeight: 1.12, letterSpacing: '-0.03em' }}>
            {title}
          </div>
          <div style={{ fontSize: 23, color: '#475569', lineHeight: 1.4, maxWidth: '980px' }}>
            {excerpt.length > 155 ? `${excerpt.slice(0, 152)}...` : excerpt}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderTop: '1px solid rgba(15, 23, 42, 0.14)',
            paddingTop: '22px',
          }}
        >
          <div style={{ display: 'flex', gap: '10px' }}>
            {tags.map((t) => (
              <div
                key={t}
                style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: 999,
                  padding: '6px 16px',
                  fontSize: 16,
                  color: '#334155',
                  fontWeight: 600,
                }}
              >
                {t}
              </div>
            ))}
          </div>
          <div style={{ fontSize: 20, fontWeight: 700, color: '#0f172a' }}>nizarsway.com</div>
        </div>
      </div>
    ),
    { ...size }
  );
}
