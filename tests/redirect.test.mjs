import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../functions/_middleware.js';

function createMockContext(url, method = 'GET') {
  let nextCalled = false;
  let assetsFetchedUrl = null;

  const env = {
    ASSETS: {
      async fetch(input) {
        assetsFetchedUrl = input instanceof URL ? input.toString() : String(input);
        return new Response('<html><h1>Justice For Bozo !</h1></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  return {
    context: {
      request: new Request(url, { method }),
      env,
      async next() {
        nextCalled = true;
        return new Response('next-pass-through', { status: 200 });
      },
    },
    wasNextCalled: () => nextCalled,
    getAssetsFetchedUrl: () => assetsFetchedUrl,
  };
}

test('Path redirects: /justiceforozob, /justiceforozob/foo, /JusticeForOzob -> 301 /justiceforbozo?from=justiceforozob', async () => {
  const paths = [
    'https://justiceforbozo.pages.dev/justiceforozob',
    'https://justiceforbozo.pages.dev/justiceforozob/foo',
    'https://justiceforbozo.pages.dev/JusticeForOzob',
    'https://justiceforbozo.pages.dev/JusticeForOzob/deep/path?x=1',
  ];

  for (const url of paths) {
    const { context, wasNextCalled } = createMockContext(url);
    const res = await onRequest(context);
    assert.equal(res.status, 301, `Expected 301 for ${url}`);
    assert.equal(res.headers.get('Location'), '/justiceforbozo?from=justiceforozob');
    assert.equal(wasNextCalled(), false);
  }
});

test('Hostname redirect: justiceforozob.pages.dev -> https://justiceforbozo.pages.dev/... single-hop', async () => {
  // Root HTML navigation appends from=justiceforozob
  {
    const { context, wasNextCalled } = createMockContext('https://justiceforozob.pages.dev/');
    const res = await onRequest(context);
    assert.equal(res.status, 301);
    assert.equal(
      res.headers.get('Location'),
      'https://justiceforbozo.pages.dev/?from=justiceforozob',
    );
    assert.equal(wasNextCalled(), false);
  }

  // Combined hostname + /justiceforozob/foo collapses to /justiceforbozo in a single hop
  {
    const { context } = createMockContext(
      'https://JusticeForOzob.pages.dev/justiceforozob/foo?bar=1',
    );
    const res = await onRequest(context);
    assert.equal(res.status, 301);
    assert.equal(
      res.headers.get('Location'),
      'https://justiceforbozo.pages.dev/justiceforbozo?bar=1&from=justiceforozob',
    );
  }

  // API requests redirect hostname WITHOUT appending from=justiceforozob
  {
    const { context } = createMockContext(
      'https://justiceforozob.pages.dev/api/messages?after=5',
    );
    const res = await onRequest(context);
    assert.equal(res.status, 301);
    assert.equal(
      res.headers.get('Location'),
      'https://justiceforbozo.pages.dev/api/messages?after=5',
    );
  }

  // Static assets redirect hostname WITHOUT appending from=justiceforozob
  {
    const { context } = createMockContext(
      'https://justiceforozob.pages.dev/assets/ozob.webp',
    );
    const res = await onRequest(context);
    assert.equal(res.status, 301);
    assert.equal(
      res.headers.get('Location'),
      'https://justiceforbozo.pages.dev/assets/ozob.webp',
    );
  }
});

test('Canonical /justiceforbozo route serves /index.html with 200 and no redirect loop', async () => {
  for (const url of [
    'https://justiceforbozo.pages.dev/justiceforbozo',
    'https://justiceforbozo.pages.dev/justiceforbozo/',
    'https://justiceforbozo.pages.dev/justiceforbozo?from=justiceforozob',
  ]) {
    const { context, wasNextCalled, getAssetsFetchedUrl } = createMockContext(url);
    const res = await onRequest(context);
    assert.equal(res.status, 200, `Expected 200 for ${url}`);
    assert.equal(getAssetsFetchedUrl(), 'https://justiceforbozo.pages.dev/index.html');
    assert.equal(wasNextCalled(), false);
  }
});

test('Root / and /api/messages on canonical host pass through to next()', async () => {
  for (const url of [
    'https://justiceforbozo.pages.dev/',
    'https://justiceforbozo.pages.dev/api/messages',
    'https://justiceforbozo.pages.dev/assets/ozob.webp',
  ]) {
    const { context, wasNextCalled } = createMockContext(url);
    const res = await onRequest(context);
    assert.equal(res.status, 200);
    assert.equal(wasNextCalled(), true, `Expected next() for ${url}`);
  }
});
