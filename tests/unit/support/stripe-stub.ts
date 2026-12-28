import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
export const PINNED = 'acct_1Uot77PUNjop5cR2';

const content = JSON.parse(
  readFileSync(
    path.join(root, 'src/content/workshops/beginner-heels-workshop.json'),
    'utf8',
  ),
) as {
  stripeLookupKey: string;
  slug: string;
  title: string;
  price: number;
  currency: string;
  earlyBird?: { price: number };
};
const lookupKey = content.stripeLookupKey;
const product = {
  id: `workshop-${content.slug}`,
  object: 'product',
  name: content.title,
  active: true,
  metadata: {},
};
const priceOf = (id: string, amount: number) => ({
  id,
  object: 'price',
  product: product.id,
  unit_amount: amount,
  currency: content.currency.toLowerCase(),
  lookup_key: null,
  active: true,
});

const notFound = {
  error: { type: 'invalid_request_error', code: 'resource_missing' },
};
const emptyList = (route: string) => ({
  object: 'list',
  data: [],
  has_more: false,
  url: route,
});
const paymentLink = {
  id: 'plink_stub',
  object: 'payment_link',
  active: true,
  url: 'https://buy.stripe.com/test_stub',
  line_items: {
    object: 'list',
    has_more: false,
    url: '/v1/payment_links/plink_stub/line_items',
    data: [
      {
        id: 'li_stub',
        quantity: 1,
        price: { id: 'price_stub' },
        adjustable_quantity: { enabled: false },
      },
    ],
  },
  restrictions: { completed_sessions: { limit: 50, count: 0 } },
  after_completion: {
    type: 'redirect',
    redirect: { url: 'https://x.invalid/' },
  },
  inactive_message: null,
  allow_promotion_codes: true,
  automatic_tax: { enabled: false },
  custom_fields: [],
  metadata: { workshop: lookupKey },
};

const earlyLink = {
  ...paymentLink,
  id: 'plink_stub_early',
  url: 'https://buy.stripe.com/test_stub_early',
  line_items: {
    ...paymentLink.line_items,
    data: [
      {
        ...paymentLink.line_items.data[0],
        price: { id: 'price_stub_early' },
      },
    ],
  },
  metadata: { workshop: lookupKey, tier: 'early' },
};

function answer(
  route: string,
  earlySold: number,
): { status: number; body: unknown } {
  if (route === '/v1/account') return { status: 200, body: { id: PINNED } };
  if (route === `/v1/products/${product.id}`) {
    return { status: 200, body: product };
  }
  if (route.startsWith('/v1/products/') || route.startsWith('/v1/coupons/')) {
    return { status: 404, body: notFound };
  }
  if (route === '/v1/prices') {
    return {
      status: 200,
      body: {
        ...emptyList(route),
        data: [
          priceOf('price_stub', content.price),
          priceOf(
            'price_stub_early',
            content.earlyBird?.price ?? content.price,
          ),
        ],
      },
    };
  }
  if (route === '/v1/promotion_codes') {
    return { status: 200, body: emptyList(route) };
  }
  if (route === '/v1/payment_links') {
    return {
      status: 200,
      body: {
        ...emptyList(route),
        data: [
          paymentLink,
          earlySold === 0
            ? earlyLink
            : {
                ...earlyLink,
                active: false,
                restrictions: {
                  completed_sessions: { limit: earlySold, count: earlySold },
                },
              },
        ],
      },
    };
  }
  return { status: 500, body: { error: { message: `stub: no ${route}` } } };
}

export function startStripeStub(
  earlySold = 0,
): Promise<{ server: Server; host: string }> {
  const server = createServer((request, response) => {
    const { status, body } = answer(
      new URL(request.url ?? '/', 'http://stub').pathname,
      earlySold,
    );
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port =
        typeof address === 'object' && address !== null ? address.port : 0;
      resolve({ server, host: `127.0.0.1:${String(port)}` });
    });
  });
}
