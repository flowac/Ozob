// Cloudflare Pages middleware for justiceforozob -> justiceforbozo redirects
// and canonical /justiceforbozo HTML routing.

function isHtmlNavigationPath(pathname) {
  const lower = pathname.toLowerCase();
  if (lower === '/api' || lower.startsWith('/api/')) return false;
  if (
    lower.startsWith('/assets/') ||
    lower.startsWith('/js/') ||
    lower.startsWith('/styles/')
  ) {
    return false;
  }
  if (/\.[a-z0-9]{1,8}$/i.test(lower) && !lower.endsWith('.html')) {
    return false;
  }
  return true;
}

function isOzobPath(pathname) {
  const lower = pathname.toLowerCase();
  return lower === '/justiceforozob' || lower.startsWith('/justiceforozob/');
}

function isCanonicalBozoPath(pathname) {
  const lower = pathname.toLowerCase();
  return lower === '/justiceforbozo' || lower === '/justiceforbozo/';
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  // 1. Hostname redirect: justiceforozob.* -> https://justiceforbozo.* (single-hop)
  const lowerHost = url.hostname.toLowerCase();
  if (lowerHost.startsWith('justiceforozob.')) {
    const restHost = url.hostname.slice('justiceforozob.'.length);
    const target = new URL(url.toString());
    target.protocol = 'https:';
    target.hostname = `justiceforbozo.${restHost}`;
    if (isOzobPath(target.pathname)) {
      target.pathname = '/justiceforbozo';
    }
    if (isHtmlNavigationPath(target.pathname)) {
      target.searchParams.set('from', 'justiceforozob');
    }
    return new Response(null, {
      status: 301,
      headers: {
        Location: target.toString(),
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // 2. Path redirect: /justiceforozob(/*) -> /justiceforbozo?from=justiceforozob
  if (isOzobPath(url.pathname)) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: '/justiceforbozo?from=justiceforozob',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  // 3. Canonical /justiceforbozo route: serve /index.html with 200 (no redirect loop)
  if (isCanonicalBozoPath(url.pathname) && env?.ASSETS?.fetch) {
    return env.ASSETS.fetch(new URL('/index.html', url));
  }

  return next();
}
