import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { next } from '@vercel/functions';

const COOKIE = '__Host-trabajoai';
const LOGIN = '/_acceso';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const NO_CACHE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };

function matches(value, expected) {
  const digest = (text) => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(value), digest(expected));
}

function sign(expires, key) {
  return createHmac('sha256', key).update(expires).digest('base64url');
}

function hasSession(request, key) {
  const cookies = request.headers.get('cookie') ?? '';
  const token = cookies.match(/(?:^|;\s*)__Host-trabajoai=(\d{1,12})\.([A-Za-z0-9_-]{43})(?:;|$)/);
  return !!token && Number(token[1]) > Math.floor(Date.now() / 1000)
    && matches(token[2], sign(token[1], key));
}

function loginPage(status = 200) {
  const error = status === 401 ? '<p role="alert">Clave incorrecta. Inténtalo de nuevo.</p>' : '';
  return new Response(`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Acceso a TrabajoAI</title>
<style>
:root{color-scheme:dark;font:16px system-ui,sans-serif;background:#0b1120;color:#edf3ff}
body{margin:0;min-height:100vh;display:grid;place-items:center}
main{box-sizing:border-box;width:min(92vw,400px);padding:28px;border:1px solid #304464;border-radius:16px;background:#131f33}
h1{margin:0 0 18px}label{display:block;margin-bottom:6px}
input,button{box-sizing:border-box;width:100%;border:1px solid #4a6084;border-radius:8px;padding:12px;font:inherit}
button{margin-top:14px;background:#3265d1;color:#fff;cursor:pointer}
p[role=alert]{color:#ffc2be}
</style>
</head>
<body><main><h1>TrabajoAI</h1>
<form action="/_acceso" method="post">
<label for="password">Clave de acceso</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus maxlength="128">
${error}<button type="submit">Entrar</button>
</form></main></body></html>`, {
    status,
    headers: { ...NO_CACHE, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export default async function middleware(request) {
  const password = process.env.TRABAJOAI_SITE_PASSWORD;
  const key = process.env.TRABAJOAI_SESSION_KEY;
  if (!password || !key) {
    return new Response('Acceso temporalmente no disponible.', { status: 503, headers: NO_CACHE });
  }

  const url = new URL(request.url);
  if (url.pathname === LOGIN && request.method === 'POST') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) {
      return new Response(null, { status: 403, headers: NO_CACHE });
    }
    if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) {
      return new Response(null, { status: 415, headers: NO_CACHE });
    }
    const submitted = (await request.formData().catch(() => null))?.get('password');
    if (typeof submitted !== 'string' || submitted.length > 128 || !matches(submitted, password)) {
      return loginPage(401);
    }
    const expires = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
    return new Response(null, {
      status: 303,
      headers: {
        ...NO_CACHE,
        Location: '/',
        'Set-Cookie': `${COOKIE}=${expires}.${sign(expires, key)}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
      },
    });
  }

  const authenticated = hasSession(request, key);
  if (url.pathname === LOGIN && (request.method === 'GET' || request.method === 'HEAD')) {
    return authenticated
      ? new Response(null, { status: 303, headers: { ...NO_CACHE, Location: '/' } })
      : loginPage();
  }
  if (!authenticated) {
    return new Response(null, { status: 303, headers: { ...NO_CACHE, Location: LOGIN } });
  }
  return next({ headers: NO_CACHE });
}
