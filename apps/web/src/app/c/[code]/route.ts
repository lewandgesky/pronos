import { handleReferralLink, isActiveReferralCode } from '../../../server/referral.ts';

/** GET /c/{code} (§8.1, M5): attribution cookie, then redirect to the free hub. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ code: string }> },
): Promise<Response> {
  const { code } = await params;
  // Secure cookie unless plain http on localhost (TLS may end at a proxy: trust its header).
  const proto =
    request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');
  const res = await handleReferralLink(code, proto === 'https', isActiveReferralCode);
  const headers = new Headers({ location: res.location, 'cache-control': 'private, no-store' });
  if (res.setCookie) headers.append('set-cookie', res.setCookie);
  return new Response(null, { status: 307, headers });
}
