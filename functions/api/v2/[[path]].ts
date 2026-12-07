/**
 * First-party Cloudflare Pages Function proxy for /api/v2/* -> https://db4me.cc.cd/ngwe-api/*
 * Preserves Cookie, Set-Cookie (HttpOnly; Secure; SameSite=Strict), Authorization,
 * X-Idempotency-Key, X-Stepup-Token, and WebAuthn Origin cleanly under dev.ngwesaryin.cc.cd.
 */

interface PagesV2Env {
  DB4ME_API_ORIGIN?: string;
  DB4ME_PROXY_SECRET?: string;
}

const DEFAULT_API_ORIGIN = 'https://db4me.cc.cd/ngwe-api';

export const onRequest = async (context: {
  request: Request;
  env: PagesV2Env;
  params: { path?: string | string[] };
}): Promise<Response> => {
  const { request, env, params } = context;
  const upstreamBase = (env.DB4ME_API_ORIGIN || DEFAULT_API_ORIGIN).replace(/\/+$/, '');
  const subPath = Array.isArray(params.path) ? params.path.join('/') : params.path || '';
  const inUrl = new URL(request.url);
  const targetUrl = `${upstreamBase}/${subPath}${inUrl.search}`;

  const fwdHeaders = new Headers();
  const copyHeaders = [
    'content-type',
    'authorization',
    'cookie',
    'x-idempotency-key',
    'x-stepup-token',
    'accept',
    'user-agent',
  ];
  for (const h of copyHeaders) {
    const val = request.headers.get(h);
    if (val) fwdHeaders.set(h, val);
  }
  fwdHeaders.set('x-forwarded-host', inUrl.host);
  fwdHeaders.set('x-forwarded-proto', inUrl.protocol.replace(':', ''));
  const originHeader = request.headers.get('origin');
  if (originHeader) fwdHeaders.set('origin', originHeader);
  if (env.DB4ME_PROXY_SECRET) {
    fwdHeaders.set('x-internal-proxy-secret', env.DB4ME_PROXY_SECRET);
  }

  const init: RequestInit = {
    method: request.method,
    headers: fwdHeaders,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(targetUrl, init);
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        error: 'UPSTREAM_UNREACHABLE',
        message: err?.message || 'Could not connect to database API',
      }),
      {
        status: 502,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  const outHeaders = new Headers();
  const passthroughHeaders = ['content-type', 'cache-control'];
  for (const h of passthroughHeaders) {
    const val = upstreamRes.headers.get(h);
    if (val) outHeaders.set(h, val);
  }
  if (!outHeaders.has('cache-control')) {
    outHeaders.set('cache-control', 'no-store');
  }

  // Forward multi-value Set-Cookie headers cleanly so HttpOnly SameSite=Strict cookies bind first-party
  const anyHeaders = upstreamRes.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof anyHeaders.getSetCookie === 'function') {
    for (const sc of anyHeaders.getSetCookie()) {
      outHeaders.append('Set-Cookie', sc);
    }
  } else {
    const singleCookie = upstreamRes.headers.get('set-cookie');
    if (singleCookie) outHeaders.set('Set-Cookie', singleCookie);
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: outHeaders,
  });
};
