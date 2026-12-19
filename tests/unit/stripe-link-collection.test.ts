import { describe, expect, it } from 'vitest';
import { FakeStripe } from '../../src/stripe/fake';
import { createRealGateway, type StripeClient } from '../../src/stripe/real';
import {
  activeLinkOf,
  desired,
  planFor,
  sync,
  writesDuring,
} from './stripe-support';

const KEY = 'beginner-heels-2027-01-23';
const INSTAGRAM = [
  {
    key: 'instagram',
    label: 'Instagram handle',
    type: 'text',
    optional: true,
  },
];
const ALL_FOUR = {
  nameRequired: true,
  customerCreation: 'always',
  paymentMetadata: { workshop: KEY },
  customFields: INSTAGRAM,
};
const STRIPE_INSTAGRAM = [
  {
    key: 'instagram',
    label: { type: 'custom', custom: 'Instagram handle' },
    type: 'text',
    optional: true,
  },
];

const key = ['rk', 'test', 'COLLECTSECRET1234567890'].join('_');
type Call = [string, ...unknown[]];

function setup() {
  const calls: Call[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return Promise.resolve({ id: 'id_1' });
    };
  const client = {
    paymentLinks: { create: record('create'), update: record('update') },
  } as unknown as StripeClient;
  return { calls, gateway: createRealGateway(key, client) };
}

const base = {
  priceId: 'price_1',
  limit: 50,
  redirectUrl: 'https://site.example/t',
  inactiveMessage: 'Sold out',
  allowPromotionCodes: false,
  automaticTax: false as const,
  termsRequired: true,
  paymentMethodTypes: ['card'],
  metadata: { workshop: KEY },
};

describe('what every tier asks for at checkout', () => {
  it('requires a name, always makes a Customer, labels the payment with the workshop and offers an optional Instagram handle', () => {
    expect(desired.tiers.map((t) => t.tier)).toEqual(['early', 'standard']);
    for (const spec of desired.tiers) {
      expect(spec.link).toMatchObject(ALL_FOUR);
    }
  });
});

describe('the sync plan for the checkout fields', () => {
  it('updates only these fields on a link that lacks them, leaving the limit and the places sold alone', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    fake.sell(activeLinkOf(fake, 'early').id, 3);
    for (const tier of ['early', 'standard'] as const) {
      const link = activeLinkOf(fake, tier);
      Object.assign(link, {
        nameRequired: false,
        customerCreation: 'if_required',
        paymentMetadata: {},
        customFields: [],
      });
    }
    const actions = await planFor(fake, desired);
    expect(actions.map((a) => a.kind)).toEqual(['updateLink', 'updateLink']);
    for (const action of actions) {
      expect(action).toMatchObject({ changes: ALL_FOUR });
      expect(Object.keys('changes' in action ? action.changes : {})).toEqual(
        expect.not.arrayContaining(['limit', 'active']),
      );
    }
    const before = activeLinkOf(fake, 'early').count;
    await sync(fake);
    expect(activeLinkOf(fake, 'early').count).toBe(before);
    expect(before).toBe(3);
    expect(await planFor(fake, desired)).toEqual([]);
  });

  it('updates the custom fields when only the label differs', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const link = activeLinkOf(fake, 'standard');
    link.customFields = link.customFields.map((f) => ({ ...f, label: 'IG' }));
    const actions = await planFor(fake, desired);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ changes: { customFields: INSTAGRAM } });
  });

  it('writes nothing when the fields already match', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    expect(await writesDuring(fake, () => sync(fake))).toBe(0);
  });
});

describe('the request bodies for the checkout fields', () => {
  it('create sends name_collection, customer_creation, the payment label and custom_fields', async () => {
    const { calls, gateway } = setup();
    await gateway.createLink({
      ...base,
      ...ALL_FOUR,
    } as Parameters<typeof gateway.createLink>[0]);
    expect(calls[0]?.[1]).toMatchObject({
      name_collection: { individual: { enabled: true, optional: false } },
      customer_creation: 'always',
      payment_intent_data: { metadata: { workshop: KEY } },
      custom_fields: STRIPE_INSTAGRAM,
    });
  });

  it('update sends the whole payment metadata object and the whole custom_fields array', async () => {
    const { calls, gateway } = setup();
    await gateway.updateLink('plink_1', ALL_FOUR as never);
    expect(calls).toEqual([
      [
        'update',
        'plink_1',
        {
          name_collection: { individual: { enabled: true, optional: false } },
          customer_creation: 'always',
          payment_intent_data: { metadata: { workshop: KEY } },
          custom_fields: STRIPE_INSTAGRAM,
        },
      ],
    ]);
  });

  it('reads the four fields back from a link', async () => {
    const link = {
      id: 'plink_1',
      active: true,
      url: 'https://buy.stripe.com/x',
      line_items: {
        data: [{ id: 'li_1', price: { id: 'price_1' }, quantity: 1 }],
      },
      restrictions: null,
      after_completion: { type: 'hosted_confirmation' },
      inactive_message: null,
      allow_promotion_codes: false,
      automatic_tax: { enabled: false },
      consent_collection: null,
      metadata: {},
      name_collection: { individual: { enabled: true, optional: false } },
      customer_creation: 'always',
      payment_intent_data: { metadata: { workshop: KEY } },
      custom_fields: STRIPE_INSTAGRAM,
    };
    const bare = {
      ...link,
      id: 'plink_2',
      name_collection: { individual: { enabled: true, optional: true } },
      customer_creation: 'if_required',
      payment_intent_data: null,
      custom_fields: [],
    };
    const client = {
      paymentLinks: {
        list: () => ({
          autoPagingToArray: () => Promise.resolve([link, bare]),
        }),
      },
    } as unknown as StripeClient;
    const links = await createRealGateway(key, client).listLinks();
    expect(links[0]).toMatchObject(ALL_FOUR);
    expect(links[1]).toMatchObject({
      nameRequired: false,
      customerCreation: 'if_required',
      paymentMetadata: {},
      customFields: [],
    });
  });
});

describe('the buyer email stays required', () => {
  const FORBIDDEN = [
    'customer_email',
    'customer',
    'customer_update',
    'payment_method_collection',
  ];

  it('no create or update body sets anything that turns email collection off or pre-fills it, and no custom field is called email', async () => {
    const { calls, gateway } = setup();
    await gateway.createLink({
      ...base,
      ...ALL_FOUR,
    } as Parameters<typeof gateway.createLink>[0]);
    await gateway.updateLink('plink_1', ALL_FOUR as never);
    for (const call of calls) {
      const body = call[call.length - 1] as Record<string, unknown>;
      for (const name of FORBIDDEN) expect(body).not.toHaveProperty(name);
      const fields = body.custom_fields as { key: string }[];
      expect(fields.map((f) => f.key)).not.toContain('email');
    }
  });

  it('the wanted link carries no setting that could drop email collection', () => {
    for (const spec of desired.tiers) {
      for (const name of FORBIDDEN) expect(spec.link).not.toHaveProperty(name);
    }
  });
});

describe('the fake gateway', () => {
  it('stores the four fields on create and changes them on update', async () => {
    const fake = new FakeStripe();
    await sync(fake);
    const link = activeLinkOf(fake, 'standard');
    expect(link).toMatchObject(ALL_FOUR);
    await fake.updateLink(link.id, {
      nameRequired: true,
      customerCreation: 'always',
      paymentMetadata: { workshop: 'other' },
      customFields: [],
    });
    expect(activeLinkOf(fake, 'standard')).toMatchObject({
      paymentMetadata: { workshop: 'other' },
      customFields: [],
    });
  });
});
