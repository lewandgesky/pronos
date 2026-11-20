import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { INACTIVITY_LIMIT_MS } from './server/guard.ts';
import { ACTIVITY_COOKIE, parseActivity } from './server/supabase/claims.ts';

/**
 * Runs before every admin page and server action (Next 16 `proxy`, formerly middleware):
 * - refreshes the Supabase session cookies (required by @supabase/ssr);
 * - sends visitors without a session to /login and aal1 sessions to /mfa (INV-14);
 * - signs out after 30 minutes without activity (§10) and refreshes the activity cookie.
 * The guard in server/guard.ts re-checks everything on each action: this is defence in depth.
 */
const PUBLIC_PATHS = ['/login'];

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const devMode =
    (process.env.ADMIN_DEV_MODE ?? 'off') !== 'off' && process.env.NODE_ENV === 'development';
  if (devMode) return NextResponse.next();

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return new NextResponse('Server misconfigured', { status: 500 });

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims as { aal?: string } | undefined;
  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  /** Redirect while keeping the (possibly refreshed or cleared) auth cookies. */
  const redirect = (to: string, error?: string) => {
    const target = request.nextUrl.clone();
    target.pathname = to;
    target.search = error ? `?error=${error}` : '';
    const res = NextResponse.redirect(target);
    for (const cookie of response.cookies.getAll()) res.cookies.set(cookie);
    return res;
  };

  if (!claims) return isPublic ? response : redirect('/login');

  const now = Date.now();
  const last = parseActivity(request.cookies.get(ACTIVITY_COOKIE)?.value);
  if (last !== null && now - last > INACTIVITY_LIMIT_MS && !isPublic) {
    await supabase.auth.signOut(); // clears the auth cookies through setAll
    const res = redirect('/login', 'expired');
    res.cookies.delete(ACTIVITY_COOKIE);
    return res;
  }

  if (claims.aal !== 'aal2' && path !== '/mfa' && !isPublic) return redirect('/mfa');

  response.cookies.set(ACTIVITY_COOKIE, String(now), {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: 60 * 60 * 8,
  });
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icons/).*)'],
};
