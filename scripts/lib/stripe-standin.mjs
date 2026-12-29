import { createServer } from 'node:http';

/**
 * The Stripe endpoints the corrected-email rehearsal touches, on loopback, with
 * a hosted checkout page per payment link and a POST that edits a customer the
 * way an organiser would in the Dashboard. It is a stand-in: it proves nothing
 * about what Stripe itself sends.
 */

/**
 * @typedef {{ [key: string]: string | Fields }} Fields
 * @typedef {{ id: string; [key: string]: unknown }} Item
 * @typedef {{ id: string; object: string; type: string; created: number; data: { object: Item; previous_attributes?: Record<string, unknown> } }} Event
 */

/** Stripe's `a[b][0]=c` encoding. @param {URLSearchParams} params */
function nested(params) {
  /** @type {Fields} */
  const root = {};
  for (const [key, value] of params) {
    const path = key.split('[').map((part) => part.replace(/\]$/, ''));
    const last = path.pop() ?? '';
    let at = root;
    for (const part of path) {
      const next = at[part];
      at = typeof next === 'object' ? next : (at[part] = {});
    }
    at[last === '' ? String(Object.keys(at).length) : last] = value;
  }
  return root;
}

/** @param {Fields[string] | undefined} value */
const text = (value) => (typeof value === 'string' ? value : undefined);
/** @param {Fields[string] | undefined} value @returns {Fields} */
const fields = (value) => (typeof value === 'object' ? value : {});

const now = () => Math.floor(Date.now() / 1000);

/** @param {string} value */
const escaped = (value) =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

/** @param {string} linkId */
const checkoutPage = (linkId) => `<!doctype html>
<title>Stand-in checkout</title>
<form method="post" action="/pay/${escaped(linkId)}">
  <label>Email <input name="email" type="email" required></label>
  <label>Card <input name="cardNumber" required></label>
  <label>Expiry <input name="cardExpiry" required></label>
  <label>CVC <input name="cardCvc" required></label>
  <label>Name <input name="billingName" required></label>
  <button data-testid="hosted-payment-submit-button">Pay</button>
</form>`;

/**
 * @param {{ accountId: string; log: (line: string) => void }} options
 * @returns {Promise<{ url: string; host: string; stop: () => Promise<void> }>}
 */
export async function startStripeStandin({ accountId, log }) {
  let counter = 0;
  /** Ids rise with time, so two edits in one second still have an order. */
  const id = (/** @type {string} */ prefix) =>
    `${prefix}_standin_${String((counter += 1)).padStart(6, '0')}`;
  /** @type {Record<'products' | 'prices' | 'payment_links' | 'customers' | 'sessions', Map<string, Item>>} */
  const store = {
    products: new Map(),
    prices: new Map(),
    payment_links: new Map(),
    customers: new Map(),
    sessions: new Map(),
  };
  /** @type {Event[]} */
  const events = [];
  let url = '';

  /** @param {string} type @param {Item} object @param {Record<string, unknown>} [previous] */
  const emit = (type, object, previous) => {
    events.push({
      id: id('evt'),
      object: 'event',
      type,
      created: now(),
      data: {
        object: structuredClone(object),
        ...(previous === undefined ? {} : { previous_attributes: previous }),
      },
    });
  };

  /** @param {Item} customer @param {Fields} changes */
  const editCustomer = (customer, changes) => {
    /** @type {Record<string, unknown>} */
    const previous = {};
    for (const key of ['email', 'name']) {
      const value = text(changes[key]);
      if (value === undefined || value === customer[key]) continue;
      previous[key] = customer[key];
      customer[key] = value;
    }
    if (changes.metadata !== undefined) {
      previous.metadata = customer.metadata;
      customer.metadata = {
        ...fields(/** @type {Fields} */ (customer.metadata)),
        ...fields(changes.metadata),
      };
    }
    if (Object.keys(previous).length > 0) {
      emit('customer.updated', customer, previous);
    }
  };

  /** @param {Fields} form */
  const createLink = (form) => {
    const linkId = id('plink');
    const lines = Object.values(fields(form.line_items)).map((line) => {
      const { price, quantity } = fields(line);
      return {
        id: id('li'),
        quantity: Number(quantity),
        price: store.prices.get(text(price) ?? ''),
      };
    });
    return {
      id: linkId,
      object: 'payment_link',
      active: true,
      url: `${url}/pay/${linkId}`,
      line_items: { object: 'list', data: lines, has_more: false },
      restrictions: null,
      after_completion: { type: 'hosted_confirmation' },
      inactive_message: null,
      allow_promotion_codes: false,
      automatic_tax: { enabled: false },
      consent_collection: null,
      name_collection: null,
      payment_method_types: ['card'],
      custom_fields: [],
      metadata: fields(form.metadata),
      payment_intent_data: fields(form.payment_intent_data),
      customer_creation: text(form.customer_creation) ?? 'if_required',
    };
  };

  /** @param {Item} link @param {Fields} form */
  const pay = (link, form) => {
    const email = text(form.email) ?? '';
    const name = text(form.billingName) ?? '';
    const customer = {
      id: id('cus'),
      object: 'customer',
      email,
      name,
      metadata: {},
    };
    store.customers.set(customer.id, customer);
    const [line] = /** @type {{ data: { price: Item }[] }} */ (link.line_items)
      .data;
    const session = {
      id: id('cs_test'),
      object: 'checkout.session',
      created: now(),
      status: 'complete',
      payment_status: 'paid',
      mode: 'payment',
      payment_link: link.id,
      payment_intent: id('pi'),
      customer: customer.id,
      metadata: link.metadata,
      amount_total: Number(line?.price.unit_amount),
      currency: line?.price.currency,
      customer_details: { name, email },
      custom_fields: [],
    };
    store.sessions.set(session.id, session);
    emit('checkout.session.completed', session);
  };

  /** Newest first, as Stripe lists. @param {Item[]} items @param {Fields} query */
  const page = (items, query) => {
    const newest = [...items].reverse();
    const after = text(query.starting_after);
    const from = newest.findIndex((item) => item.id === after) + 1;
    const limit = Number(text(query.limit) ?? '10');
    return {
      object: 'list',
      url: '/v1/list',
      data: newest.slice(from, from + limit),
      has_more: newest.length > from + limit,
    };
  };

  /** @param {Fields} query */
  const listEvents = (query) => {
    const types =
      query.type === undefined
        ? Object.values(fields(query.types))
        : [query.type];
    const since = Number(text(fields(query.created).gte) ?? '0');
    return page(
      events.filter(
        (event) =>
          event.created >= since &&
          (types.length === 0 || types.includes(event.type)),
      ),
      query,
    );
  };

  /**
   * @param {string} method
   * @param {string} resource
   * @param {string | undefined} key
   * @param {Fields} input
   * @returns {unknown}
   */
  const api = (method, resource, key, input) => {
    if (resource === 'account') return { id: accountId, object: 'account' };
    if (method === 'GET' && resource === 'events') return listEvents(input);
    if (method === 'GET' && ['refunds', 'disputes'].includes(resource)) {
      return page([], input);
    }
    if (method === 'GET' && resource === 'checkout/sessions') {
      const link = text(input.payment_link);
      return page(
        [...store.sessions.values()].filter(
          (session) => link === undefined || session.payment_link === link,
        ),
        input,
      );
    }
    if (!(resource in store)) return undefined;
    const table = store[/** @type {keyof typeof store} */ (resource)];
    if (key === undefined) {
      if (method === 'GET') return page([...table.values()], input);
      const created =
        resource === 'payment_links'
          ? createLink(input)
          : {
              ...input,
              id: id(resource.slice(0, -1)),
              object: resource.slice(0, -1),
              active: true,
            };
      table.set(created.id, created);
      return created;
    }
    const found = table.get(key);
    if (found === undefined) return undefined;
    if (method === 'DELETE') {
      table.delete(key);
      return { id: key, deleted: true };
    }
    if (method === 'POST' && resource === 'customers') {
      editCustomer(found, input);
    } else if (method === 'POST' && input.active !== undefined) {
      found.active = input.active === 'true';
    }
    return found;
  };

  const server = createServer((request, response) => {
    /** @param {number} status @param {string} type @param {string} body */
    const reply = (status, type, body) => {
      response.writeHead(status, { 'content-type': type });
      response.end(body);
    };
    /** @type {Buffer[]} */
    const chunks = [];
    request.on('data', (/** @type {Buffer} */ chunk) => chunks.push(chunk));
    request.on('end', () => {
      const method = request.method ?? 'GET';
      const target = new URL(request.url ?? '/', url);
      const form = nested(
        new URLSearchParams(
          method === 'GET'
            ? target.search
            : Buffer.concat(chunks).toString('utf8'),
        ),
      );
      const [, root = '', ...rest] = target.pathname.split('/');

      const link = store.payment_links.get(rest[0] ?? '');
      if (root === 'pay' && link?.active === true) {
        if (method === 'POST') {
          pay(link, form);
          reply(200, 'text/html', '<!doctype html><h1>Paid</h1>');
        } else {
          reply(200, 'text/html', checkoutPage(link.id));
        }
        return;
      }
      const customer = store.customers.get(rest[1] ?? '');
      if (root === 'dashboard' && method === 'POST' && customer !== undefined) {
        editCustomer(customer, form);
        reply(200, 'text/plain', 'saved\n');
        return;
      }
      const nestedResource = rest[0] === 'checkout';
      const resource = nestedResource
        ? rest.slice(0, 2).join('/')
        : (rest[0] ?? '');
      const key = nestedResource ? rest[2] : rest[1];
      const answer =
        root === 'v1' ? api(method, resource, key, form) : undefined;
      if (answer === undefined) {
        log(`stand-in: 404 ${method} ${target.pathname}`);
        reply(
          404,
          'application/json',
          JSON.stringify({
            error: {
              type: 'invalid_request_error',
              code: 'resource_missing',
              message: `the stand-in has no ${method} ${target.pathname}`,
            },
          }),
        );
        return;
      }
      reply(200, 'application/json', JSON.stringify(answer));
    });
  });

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(undefined);
    });
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const host = `127.0.0.1:${String(port)}`;
  url = `http://${host}`;
  return {
    url,
    host,
    stop: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
