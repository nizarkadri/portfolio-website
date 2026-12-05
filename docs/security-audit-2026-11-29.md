# Security audit — `https://nizarsway.com`

**Date:** 2026-11-29 · **Method:** black-box, low-volume (~170 requests) passive + light-active scan of the live site, then source verification against this repo (`portfolio redesign`, branch `work-page-redesign`).
**Not done:** no exploitation, no authenticated state, no directory brute-force, and no *valid* `POST /api/contact` submission (that would have emailed you).

---

## Severity summary

| # | Finding | Severity | Status |
|---|---|---|---|
| C1 | Next.js **15.2.2** → CVE-2025-55182 *React2Shell* (pre-auth RCE, CVSS 10.0); RSC surface confirmed live | **Critical** | fix = upgrade to 15.2.6 minimum |
| M1 | `POST /api/contact` rate limiter trusts client-supplied `X-Forwarded-For` → trivially bypassable | Medium | confirmed, reproducible |
| M2 | No `Strict-Transport-Security`; HTTP→HTTPS redirect is `302` (temporary) | Medium | confirmed |
| M3 | All standard security headers absent on every route (HSTS, CSP, XFO, XCTO, Referrer-Policy, Permissions-Policy, COOP, NEL/Report-To) | Medium | confirmed |
| L1 | `/blog/<unknown-slug>` → HTTP **200** soft-404, edge-cached for 1 year per unique slug | Low | confirmed |
| L2 | Mail/domain spoofing: DMARC `p=none` with no `rua`, SPF `~all`, no CAA, no DNSSEC | Low | confirmed |
| L3 | Stack + schema disclosure (`x-powered-by`, `x-nextjs-*`, zod discriminator, hardcoded recipient email) | Low | confirmed |
| L4 | HTML cached `s-maxage=31536000` (1 year) with no revalidation story | Low | confirmed |
| L5 | Hygiene: no `/.well-known/security.txt`, OCSP not stapled | Info | confirmed |

Confirmed clean: no `.env`/`.git` leak, no SSRF through the image optimizer, no reflected input on any 200 page, no open redirect, no unsafe methods, no stack traces, no secret/`NEXT_PUBLIC_*` leakage. Details in §"Checked clean".

---

## C1 · CRITICAL — Next.js 15.2.2 is vulnerable to CVE-2025-55182 (React2Shell)

The live scan could not read a version from headers, so this was resolved from the repo and cross-checked against live assets:

| Evidence | Value |
|---|---|
| `package.json` (`next`, `eslint-config-next`) | `15.2.2` — identical on `main`, `dev`, `work-page-redesign`, `redesign/projects-and-blog` |
| `package-lock.json` | `node_modules/next` → `15.2.2`, `react`/`react-dom` → `19.0.0` |
| Live chunk `/_next/static/chunks/684-9eb1123a2d2e8ebf.js` | contains the literal string `"15.2.2"` |
| Live RSC surface | `RSC: 1` → `200`, `content-type: text/x-component`, ~9 KB flight rows (`1:"$Sreact.fragment"`, `3:I[5614,…]`) |

**Why it matters.** CVE-2025-55182 (React2Shell; the Next.js-side CVE-2025-66478 was rejected as a duplicate) is an **unauthenticated, pre-authentication remote code execution** bug in React Server Components' flight deserialization, rated **CVSS 10.0**. Vercel's bulletin states the affected range is **Next.js 15.0.0 through 16.0.6** — this site is squarely inside it, and the App Router flight endpoint is demonstrably reachable.

**Patched release for this line:** the 15.2.x line is fixed in **15.2.6**.

| Vulnerable line | Patched |
|---|---|
| 15.2.x | **15.2.6** |
| 15.3.x | 15.3.6 |
| 15.4.x | 15.4.8 |
| 15.5.x | 15.5.7 |
| 16.0.x | 16.0.7 |

Additional RSC CVEs disclosed 2025-12-11 need a newer line than 15.2.6, so the durable move is 15.5.7+ / 15.6.x rather than sitting on 15.2.6.

**Fix**

```bash
# minimum, minimal churn
npm i next@15.2.6 eslint-config-next@15.2.6

# preferred, covers the later RSC CVEs too
npm i next@^15.5.7 eslint-config-next@^15.5.7
```

Then verify the deployed artifact actually changed — the chunk fingerprints are the tell:

```bash
# record before/after; the "15.2.2" string must disappear and hashes must change
curl -s https://nizarsway.com/ | grep -o '/_next/static/chunks/[A-Za-z0-9._-]*\.js' | sort -u
curl -s https://nizarsway.com/_next/static/chunks/684-9eb1123a2d2e8ebf.js | grep -c '15\.2\.2'
```

Because the edge serves HTML with `s-maxage=31536000` (`x-nextjs-cache: HIT`), **purge/invalidate the CDN cache after deploying**, otherwise visitors keep receiving the pre-upgrade shell for up to a year.

**If you cannot patch immediately:** Vercel ships `npx fix-react2shell-next`, and a WAF/Cloud Armor rule that blocks unauthenticated `POST` requests carrying an `Action`/`Next-Action` header to page routes is the standard stopgap. Treat these as mitigation, not the fix — upgrading is the only complete remediation.

**Related, but N/A here:** CVE-2025-29927 (`x-middleware-subrequest` authorization bypass) — this repo has **no `middleware.ts`** (checked root, `src/`, `app/`), which also explains why the live probe was inconclusive: there is no middleware to bypass. Re-check if a middleware is added on this branch.

---

## M1 · `POST /api/contact` rate limiter trusts the client's `X-Forwarded-For`

**Live evidence** (control requests bracket the test, so the limiter was provably armed the whole time):

```
control, no header        -> 429  Retry-After: 580
XFF: 203.0.113.1          -> 400  {"message":"Invalid form data",…}
XFF: 203.0.113.2          -> 400
XFF: 203.0.113.3          -> 400
XFF: 203.0.113.4          -> 400
XFF: 203.0.113.5          -> 400
control, no header again  -> 429
```

`X-Real-IP`, `CF-Connecting-IP` and `True-Client-IP` were **not** trusted (still `429`) — only `X-Forwarded-For`. A unique XFF per request reaches schema validation, i.e. the bucket is keyed on attacker-chosen text.

**Root cause** — `lib/rate-limit.ts`, `getClientIp()` takes the **left-most** XFF element, which is the value the client sent:

```ts
export function getClientIp(req: Request): string {
	const forwarded = req.headers.get("x-forwarded-for");
	if (forwarded) {
		return forwarded.split(",")[0].trim();   // ← attacker-controlled left-most hop
	}
	return "global";
}
```

Google's load balancer **appends** the real client address to the list, so `X-Forwarded-For: 203.0.113.1` arrives at the container as `203.0.113.1, <real-client-ip>`. Reading from the right is the fix.

```ts
// FIX M1 — key on the hop the load balancer added, not the one the client chose.
// GCLB appends the real client address, so the right-most entry is the peer.
export function getClientIp(req: Request): string {
	const forwarded = req.headers.get("x-forwarded-for");
	if (forwarded) {
		const hops = forwarded.split(",").map((h) => h.trim()).filter(Boolean);
		const candidate = hops.at(-1);
		if (candidate) return candidate;
	}
	return "unknown"; // was "global": do not let header-less clients share one bucket
}
```

**Impact.** Unlimited form submissions per attacker → inbox/queue flooding at `nikk4apps@gmail.com`, Resend send-quota consumption (billing + sender-reputation risk), and cheap CPU burn on cold starts.

**Two notes already acknowledged in that file, still worth acting on:**
- The bucket map is **per instance**; on Cloud Run the effective ceiling is `5 × instance_count`. Move to `@upstash/ratelimit` + Redis, or a Cloud Armor rate-limit rule, for a real shared limit.
- There is no CAPTCHA on the form. A Turnstile/reCAPTCHA token field validated in `app/api/contact/route.ts` before `resend.emails.send()` is the highest-leverage anti-abuse control after the IP fix.

---

## M2 · No HSTS, and HTTP→HTTPS is a temporary redirect

```
$ curl -I http://nizarsway.com/
HTTP/1.1 302 Found
location: https://nizarsway.com/

$ curl -sI http://nizarsway.com/about | grep -i '^HTTP/'
HTTP/1.1 302 Found
```

`strict-transport-security` is absent on **all** HTTPS responses, and the plain-HTTP hop is `302` rather than `301`. First-visit and bookmark-driven traffic can be stripped to plaintext, and the site is ineligible for the browser preload list.

**Fix:** the header below (M3 block) plus a permanent redirect at the load balancer / `next.config.ts` redirect:

```ts
async redirects() {
  // permanent, not temporary: a 302 is re-fetched and never cached as a upgrade
  return [{ source: "/:path*", has: [{ type: "header", key: "x-forwarded-proto", value: "http" }], destination: "https://nizarsway.com/:path*", permanent: true }];
},
```

(If the HTTP→HTTPS hop is owned by the GCLB/Cloud Run URL map rather than the app, change it there — one place, and it survives app redeploys.)

---

## M3 · Every standard security header is missing — on every route

Checked on `/`, `/about`, `/blog/rag-in-practice-ircc-evgpt`, `/projects/ev-gpt`; all absent, and there is no CSP/referrer `<meta http-equiv>` in the document head either:

`strict-transport-security` · `content-security-policy` · `x-frame-options` · `x-content-type-options` · `referrer-policy` · `permissions-policy` · `cross-origin-opener-policy` · `x-permitted-cross-domain-policies` · `public-key-pins` · `report-to` · `nel`

Consequences: no clickjacking protection (a hostile `<iframe>` can overlay the contact form), no MIME-sniffing pinning, and no defence-in-depth for a site that renders markdown/blog content and returns JSON from three API routes.

`next.config.ts` today only sets a cache header on `/images/*` — security headers are simply not configured. Full drop-in replacement, keeping the existing image behaviour:

```ts
import type { NextConfig } from "next";

// Images keep their file names when they change, so browsers may reuse them for a week and then check again.
// Within that week a returning visitor loads them from their own cache, with no request to the server at all.
const WEEK = 60 * 60 * 24 * 7;

// FIX M2 + M3 — one place, applies to pages and API routes alike.
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  {
    // Everything this site needs today is same-origin: next/font is self-hosted, CSS is a
    // single local stylesheet, and the only third parties are plain outbound <a> links
    // (github.com, linkedin.com, schema.org). Start reporting-only, then drop -Report-Only.
    key: "Content-Security-Policy-Report-Only",
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; " +
      "base-uri 'self'; form-action 'self'; object-src 'none'",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false, // FIX L3 — stop advertising the framework
  images: {
    // resized copies made by next/image are kept as long as the originals
    minimumCacheTTL: WEEK,
  },
  async headers() {
    return [
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: `public, max-age=${WEEK}, stale-while-revalidate=${60 * 60 * 24}` }],
      },
      { source: "/:path*", headers: SECURITY_HEADERS },
    ];
  },
};

export default nextConfig;
```

Notes on the CSP, so nothing breaks on deploy:

- `'unsafe-inline'` in `script-src` is required for now: `app/(root)/blog/[slug]/page.tsx` emits an inline `<Script type="application/ld+json">`, and Next.js inlines the flight payload (`__next_f`) into the HTML. The clean upgrade path is a per-request nonce via `middleware.ts`, then `script-src 'self' 'nonce-…'`.
- Ship it as `Content-Security-Policy-Report-Only`, browse every route, confirm zero violations, then rename to `Content-Security-Policy`.
- `frame-ancestors 'none'` + `X-Frame-Options: DENY` are belt-and-braces; keep both until old browsers stop mattering.
- Do not add `preload` to HSTS until `www` and every subdomain you care about serve valid TLS on all paths — see L3/`www` note below.

---

## L1 · `/blog/<unknown>` returns HTTP 200, and each unique slug is cached for a year

```
$ curl -I https://nizarsway.com/blog/zzz-nonexistent-123
HTTP/2 200
x-nextjs-cache: MISS          # first hit renders
cache-control: s-maxage=31536000

$ curl -I https://nizarsway.com/blog/zzz-nonexistent-123
HTTP/2 200
x-nextjs-cache: HIT           # now cached at the edge for a year
```

`<title>Post not found | Nizar Kadri Portfolio</title>`, and the page carries **conflicting** robots metas: `<meta name="robots" content="index, follow">` *and* `<meta name="robots" content="noindex">`.

**Root cause** — `app/(root)/blog/[slug]/page.tsx`: the page body does call `notFound()`, but `generateMetadata` swallows the miss and returns 200 metadata, so the route resolves before the body's not-found boundary streams in:

```ts
  } catch { return { title: 'Post not found' }; }
```

**Impact:** search engines see 200s for infinite junk slugs (crawl-budget + duplicate-content noise), and an attacker requesting `/blog/<random>` thousands of times fills the edge cache with a year-lived 200 entry each — a low-grade cache-fill / cost annoyance rather than a real DoS.

**Fix** — fail in `generateMetadata`, so the status is decided before streaming, and keep junk out of the index explicitly:

```ts
import { notFound } from "next/navigation";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const p = await getPostBySlug(slug);
    return { /* … existing title/description/openGraph/twitter … */ };
  } catch {
    notFound(); // resolves HTTP 404 instead of a 200 "Post not found"
  }
}
```

and in `next.config.ts`, keep 404s out of the year-long edge cache:

```ts
{ source: "/blog/:path*", headers: [{ key: "Cache-Control", value: "public, s-maxage=3600, stale-while-revalidate=86400" }] },
```

`generateStaticParams()` already pins the real slugs, so unknown slugs never need long-lived caching.

---

## L2 · The domain is easy to spoof in email

| Check | Result |
|---|---|
| `_dmarc.nizarsway.com` | `"v=DMARC1; p=none;"` — and **nothing else**: no `rua`, `ruf`, `sp`, `pct`, `fo` |
| `default._dmarc.nizarsway.com` | `rcode=3` (NXDOMAIN) |
| SPF | `v=spf1 mx include:_spf.porkbun.com ~all` — softfail, not hardfail |
| MX | `10 fwd1.porkbun.com`, `20 fwd2.porkbun.com` (forwarding only) |
| CAA | no records |
| DNSSEC | no `DS`/`DNSKEY`, `AD=false` (unsigned) |

`p=none` with no `rua` means anyone can send as `nizarsway.com` **and** you never learn about it. Given the site's own audience is recruiters and clients, spoofed-invoice/phishing mail is the realistic risk.

**Fix (staged, safe with Porkbun forwarding):**

```
# 1 — keep monitoring on, but start collecting reports
v=DMARC1; p=none; rua=mailto:dmarc-reports@nizarsway.com; fo=1

# 2 — after ~2 weeks of clean reports
v=DMARC1; p=quarantine; pct=25; rua=mailto:dmarc-reports@nizarsway.com

# 3 — enforcement
v=DMARC1; p=reject; rua=mailto:dmarc-reports@nizarsway.com; adkim=s; aspf=s
```

Plus, in Cloud DNS:

```
nizarsway.com.  CAA  0 issue "pki.goog"
nizarsway.com.  CAA  0 issuewild "pki.goog"
```

and enable DNSSEC (KSK/Zone Signing) once Porkbun accepts the DS digest. Note the certificate today is a 90-day ACME-style Google Trust Services lease (`notBefore` 2026-11-18 → `notAfter` 2027-02-16), so a wrong CAA value would break renewals — add it deliberately, not casually.

---

## L3 · Disclosure surface

- Response headers name the stack: `x-powered-by: Next.js`, `server: Google Frontend`, `x-nextjs-cache` / `x-nextjs-prerender` / `x-nextjs-stale-time`. Fixed by `poweredByHeader: false` above; the `x-nextjs-*` trio are informational and fine to keep.
- `POST /api/contact` with an empty body leaks the zod discriminator: `fieldErrors.userType: ["Invalid discriminator value. Expected 'recruiter' | 'client' | 'resume_request'"]`. Cheap for an attacker to enumerate, but it does hand them a valid payload shape. Consider a generic `"Invalid form data"` in production and keep the details in the server log.
- `app/api/contact/route.ts` hardcodes the recipient: `to: 'nikk4apps@gmail.com'`. It is in a public repo and in every error-path review; move it to an env var alongside `RESEND_API_KEY`/`RESEND_EMAIL`.
- `robots.txt` advertises `/api/`, `/admin/`, `/private/` — all four-oh-four publicly (verified), so this is a hint rather than a leak.
- `www.nizarsway.com` serves its **own** certificate (`CN = www.nizarsway.com`, single SAN) and returns `200` without redirecting to the apex. Both hostnames are live, un-canonicalised duplicates. Pick one and `301` the other before enabling HSTS `includeSubDomains`/`preload`.
- Public JSON is clean: `GET /api/duolingo` (`200`, 534 B) and `GET /api/leetcode` (`200`, 245 B) expose only your public usernames and stats (`"username":"NizarKadri"`, `"streak":470`, `"solved":{"total":375}`); `POST` to both → `405`.

---

## L4 · HTML is edge-cached for a year with no revalidation

Every HTML response carries `cache-control: s-maxage=31536000`, `x-nextjs-stale-time: 4294967294` and `x-nextjs-cache: HIT`, while `Vary: RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Accept-Encoding` is correctly set. The `Vary` is right, but a one-year shared lifetime with no purge hook means stale content after a deploy — which is exactly what will mask the C1 upgrade (§C1 verification).

**Fix:** shorten the shared lifetime and let revalidation do the work:

```ts
{ source: "/:path*", headers: [{ key: "Cache-Control", value: "public, s-maxage=300, stale-while-revalidate=86400" }] },
```

Good news on cache-key hygiene: an unkeyed custom header (`x-nextjs-cache-bust: unique-xyz-123`) did **not** change the `ETag "pyj7hahidtkau"`, and a hostile `Origin: https://evil.example` produced no `Access-Control-Allow-Origin` — no evidence of classic header-based cache poisoning or CORS misconfiguration.

---

## L5 · Hygiene

- `/.well-known/security.txt` and `/security.txt` → `404`. One file, and it costs nothing.
- OCSP stapling: `OCSP response: no response sent` (AIA `http://i.pki.goog/wr3.crt`, CRL `http://c.pki.goog/wr3/…`). Enable stapling at the load balancer to save clients a lookup per connection.

---

## Checked clean

- **No repo/dotfile exposure:** `.env`, `.env.local`, `.git/config`, `.git/HEAD`, `package.json`, `composer.json`, `node_modules/`, `web.config`, `backup.sql`, `.DS_Store`, `README.md`, `CHANGELOG.md`, `server-status`, `wp-login.php`, `graphql`, `debug` → `404`.
- **No SSRF via the image optimizer:** `/_next/image?url=%2Ffavicon.ico` → `200 image/x-icon`, while external `https://evil.example/x.png`, protocol-relative `//evil.example/x.png` and link-local `http://169.254.169.254/latest/meta-data/` all → **`400`** (no `remotePatterns` wildcard, so no metadata-service pivot).
- **No reflected input on any 200 page:** canary `xss9k2q7probe` in `/?canary=`, `/?q=`, `/blog?q=`, `/projects?q=` → 0 body hits. It only appears on 404/soft-404 slugs (`/search/<slug>`, `/projects/<slug>`, `/<slug>`, `/blog/<slug>`), and the encoded `<img src=x onerror=alert(1)>` payload never appeared raw. **Caveat:** the encoded payload was normalised away by routing, so *escaping* is unproven rather than proven — worth 5 minutes by hand in DevTools before you rely on it.
- **No CRLF/header injection:** `/ %0d%0aSet-Cookie:crlf=1` → `404`, no injected `Set-Cookie`.
- **No open redirect:** `/./evil.example` → `302 https://nizarsway.com/evil.example` (host pinned, same-origin normalisation); `/%2f%2fevil.example`, `/..%2f`, `/api/%2e%2e%2f` → `404`.
- **Methods and vhost locked:** `OPTIONS`/`TRACE`/`PUT`/`DELETE` → `405`, `HEAD` → `200`, `POST` to page routes → `405`, `GET /api/contact` → `405`; `Host: evil.example` → `404`; unknown `Host` on port 80 → `404`.
- **Production build:** the 404 page is the custom `app/not-found.tsx` (15.4 KB) with no stack trace, no `TypeError`/`ReferenceError`/`Call Stack`, no dev overlay. `app/api/contact/route.ts` already logs server-side and returns a generic message — good practice, keep it.
- **No secrets in HTML:** no `sk-*`, `AIza*`, `pk_live*`, `ghp_*`, email addresses, or `NEXT_PUBLIC_*` tokens in the rendered document.
- **Tiny supply-chain surface in the browser:** outbound origins are only `nizarsway.com`, `github.com`, `linkedin.com`, `schema.org` — no analytics, tag manager, or ad scripts.
- **TLS posture is good:** TLS 1.2 (`ECDHE-RSA-CHACHA20-POLY1305`) and TLS 1.3 (`TLS_AES_256_GCM_SHA384`) only — TLS 1.0/1.1 refused; AEAD suites only; `Secure Renegotiation IS NOT supported`; chain validates (`Verify return code: 0 (ok)`); cert is GTS `WR3`, RSA-2048 / `sha256WithRSAEncryption`, SHA-256 `64:86:F0:B5:…:9E:B1`.
- **Edge robustness:** 9 KB request header accepted, 40 KB → `431`; 20 rapid requests all `200` (static paths are not rate-limited, which is fine); HTTP/1.1 and HTTP/1.0 both served; IPv4 + IPv6 both live (`216.239.32–38.21`, `2001:4860:4802:3x::15`).
- **Passive CT** (`crt.sh`): 29 certificates, 3 unique names — `nizarsway.com`, `www.nizarsway.com`, `*.nizarsway.com`. No forgotten internal hostnames.

---

## Suggested commit order

1. **`package.json`** — `next@15.2.6` minimum, `^15.5.7` preferred (**C1**). Deploy, then **purge the CDN cache**; verify chunk fingerprints changed and `"15.2.2"` is gone from the live bundle.
2. **`lib/rate-limit.ts`** — right-most XFF in `getClientIp()` (**M1**), then add Turnstile validation in `app/api/contact/route.ts`.
3. **`next.config.ts`** — `SECURITY_HEADERS` + `poweredByHeader: false` + permanent HTTP→HTTPS (**M2, M3, L3, L4**); ship CSP report-only and watch.
4. **`app/(root)/blog/[slug]/page.tsx`** — `notFound()` in `generateMetadata` (**L1**).
5. **DNS (Cloud DNS / Porkbun)** — DMARC `rua` then staged enforcement, CAA, DNSSEC (**L2**); decide the `www` ↔ apex canonical redirect first.
6. **`public/.well-known/security.txt`** (**L5**).

Verification after deploy:

```bash
# headers landed
curl -sI https://nizarsway.com/ | grep -iE 'strict-transport|content-security|x-frame|x-content-type|referrer|permissions|powered-by'
# version actually shipped
curl -s https://nizarsway.com/ | grep -o '/_next/static/chunks/[A-Za-z0-9._-]*\.js' | sort -u
# rate limiter no longer trusts the client's first hop
curl -s -o /dev/null -w 'no-header  %{http_code}\n' -X POST -H 'Content-Type: application/json' -d '{}' https://nizarsway.com/api/contact
curl -s -o /dev/null -w 'spoofed    %{http_code}\n' -X POST -H 'Content-Type: application/json' -H 'X-Forwarded-For: 203.0.113.99' -d '{}' https://nizarsway.com/api/contact
# soft-404 really 404s
curl -s -o /dev/null -w '%{http_code}\n' https://nizarsway.com/blog/zzz-nonexistent-123
```

---

## Sources

- [Vercel Knowledge Base — React2Shell Security Bulletin](https://vercel.com/kb/bulletin/react2shell) (affected range 15.0.0–16.0.6; 15.2.x → 15.2.6 patched table; `npx fix-react2shell-next`)
- [Microsoft Security Blog — Defending against CVE-2025-55182 (React2Shell)](https://www.microsoft.com/en-us/security/blog/2025-12-15/defending-against-the-cve-2025-55182-react2shell-vulnerability-in-react-server-components/)
- [Datadog Security Labs — CVE-2025-55182: RCE in React Server Components and Next.js](https://securitylabs.datadoghq.com/articles/cve-2025-55182-react2shell-remote-code-execution-react-server-components/) (CVSS 10.0)
- [Wiz — React2Shell (CVE-2025-55182): Critical React Vulnerability](https://www.wiz.io/blog/critical-vulnerability-in-react-cve-2025-55182) (insecure deserialization, unauthenticated RCE)
- [GuardLayer — React2Shell in Next.js: which versions are safe?](https://www.guardlayer.io/blog/react2shell-nextjs-cve-2025-55182) (CVE-2025-66478 duplicate; App Router affected, Pages Router not)
- [Averlon — React2Shell Explained: impact, exploitability, mitigation](https://www.averlon.ai/blog/react2shell-cve-2025-55182-explained) (later 2025-12-11 RSC CVEs need further upgrades)
- [Next.js docs — CDN caching and the `Vary` header](https://nextjs.org/docs/app/guides/cdn-caching)
- [vercel/next.js — reinstate `Vary` with `Next-Router-Segment-Prefetch`](https://github.com/vercel/next.js/commit/ec202eccf05820b60c6126d6411fe16766ecc066)
