import Stripe from 'stripe';
import { parseApiHost, redactKey } from '../env/guard';
import {
  StripePermissionDenied,
  type NewLink,
  type StripeGateway,
} from './gateway';
import {
  GENERATION_KEY,
  MANAGED_BY_KEY,
  MANAGED_BY_VALUE,
  WORKSHOP_METADATA_KEY,
} from './desired';
import type { LinkAtCheckout } from './link-setting';
import type {
  CustomField,
  LinkChanges,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
  ObservedPromo,
  AccountChecks,
} from './model';

export const API_VERSION = '2026-11-18.endive';
const PAGE_LIMIT = 10_000;

const toStripeField = (
  f: CustomField,
): Stripe.PaymentLinkCreateParams.CustomField => ({
  key: f.key,
  label: { type: 'custom', custom: f.label },
  type: f.type,
  optional: f.optional,
});

const fromStripeField = (f: Stripe.PaymentLink.CustomField): CustomField => ({
  key: f.key,
  label: f.label.custom ?? '',
  type: f.type,
  optional: f.optional,
});

const PROMO_EXPAND = ['data.promotion.coupon'];

const fromStripePromo = (p: Stripe.PromotionCode): ObservedPromo => ({
  id: p.id,
  active: p.active,
  couponId:
    typeof p.promotion.coupon === 'string'
      ? p.promotion.coupon
      : (p.promotion.coupon?.id ?? ''),
  couponManaged:
    typeof p.promotion.coupon === 'object' &&
    p.promotion.coupon?.metadata?.[MANAGED_BY_KEY] === MANAGED_BY_VALUE,
  expiresAt: p.expires_at,
  maxRedemptions: p.max_redemptions,
  timesRedeemed: p.times_redeemed,
  workshop: p.metadata?.[WORKSHOP_METADATA_KEY] ?? null,
});

const asMethods = (types: readonly string[]) =>
  [...types] as Stripe.PaymentLinkCreateParams.PaymentMethodType[];

export type StripeClient = Pick<
  Stripe,
  | 'accounts'
  | 'products'
  | 'prices'
  | 'paymentLinks'
  | 'promotionCodes'
  | 'coupons'
  | 'paymentMethodConfigurations'
>;

export function createStripeClient(
  key: string,
  apiHost?: string,
  extra: Partial<Stripe.StripeConfig> = {},
): Stripe {
  const stub = apiHost === undefined ? undefined : parseApiHost(apiHost);
  if (apiHost !== undefined && stub === undefined) {
    throw new Error('STRIPE_API_HOST must be 127.0.0.1 or localhost');
  }
  return new Stripe(key, {
    apiVersion: API_VERSION,
    ...extra,
    ...(stub === undefined
      ? {}
      : {
          protocol: 'http' as const,
          host: stub.host,
          ...(stub.port === undefined ? {} : { port: stub.port }),
        }),
  });
}

function preferencesOtherThanLink(
  config: Stripe.PaymentMethodConfiguration,
): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [method, setting] of Object.entries(config)) {
    if (method === 'link' || typeof setting !== 'object' || setting === null) {
      continue;
    }
    const preference = (
      setting as { display_preference?: { preference?: unknown } }
    ).display_preference?.preference;
    if (typeof preference === 'string') found[method] = preference;
  }
  return found;
}

const failure = (message: string) => new Error(message);

function errorCode(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined;
}

export function createRealGateway(
  key: string,
  client: StripeClient = createStripeClient(key),
): StripeGateway & { writeCalls: number } {
  const redact = (text: string) => text.replaceAll(key, redactKey(key));

  async function call<T>(name: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof StripePermissionDenied) throw error;
      const message = redact(
        error instanceof Error ? error.message : String(error),
      );
      if (
        error instanceof Stripe.errors.StripePermissionError ||
        errorCode(error) === 'more_permissions_required'
      ) {
        throw new StripePermissionDenied(name, message);
      }
      throw failure(`Stripe ${name} failed: ${message}`);
    }
  }

  const stamp = (generation: string | undefined) =>
    generation === undefined
      ? {}
      : { metadata: { [GENERATION_KEY]: generation } };

  const missing = (error: unknown) => errorCode(error) === 'resource_missing';

  const gateway = {
    writeCalls: 0,

    account: () =>
      call('account', async () => ({
        id: (await client.accounts.retrieve(null)).id,
      })),

    accountChecks: () =>
      call('accountChecks', async (): Promise<AccountChecks> => {
        const account = await client.accounts.retrieve(null);
        return {
          id: account.id,
          chargesEnabled: account.charges_enabled,
          payoutsEnabled: account.payouts_enabled,
          businessName: account.business_profile?.name ?? null,
          bankOnFile:
            account.external_accounts === undefined
              ? 'unknown'
              : account.external_accounts.data.length > 0,
        };
      }),

    getProduct: (id: string) =>
      call('getProduct', async () => {
        try {
          const product = await client.products.retrieve(id);
          return {
            id: product.id,
            name: product.name,
            active: product.active,
            ...(product.metadata[GENERATION_KEY] === undefined
              ? {}
              : { generation: product.metadata[GENERATION_KEY] }),
          };
        } catch (error) {
          if (missing(error)) return undefined;
          throw error;
        }
      }),

    createProduct: (input: { id: string; name: string; generation?: string }) =>
      write('createProduct', async () => ({
        id: (
          await client.products.create({
            id: input.id,
            name: input.name,
            ...stamp(input.generation),
          })
        ).id,
      })),

    updateProduct: (
      id: string,
      input: { name: string; active: boolean; generation?: string },
    ) =>
      write('updateProduct', async () => {
        await client.products.update(id, {
          name: input.name,
          active: input.active,
          ...stamp(input.generation),
        });
      }),

    listPrices: (filter: {
      product?: string;
      lookupKey?: string;
      active?: boolean;
    }) =>
      call('listPrices', async (): Promise<ObservedPrice[]> => {
        const prices = await client.prices
          .list({
            limit: 100,
            ...(filter.product === undefined
              ? {}
              : { product: filter.product }),
            ...(filter.lookupKey === undefined
              ? {}
              : { lookup_keys: [filter.lookupKey] }),
            ...(filter.active === undefined ? {} : { active: filter.active }),
          })
          .autoPagingToArray({ limit: PAGE_LIMIT });
        return prices.map((p) => ({
          id: p.id,
          productId: typeof p.product === 'string' ? p.product : p.product.id,
          amount: p.unit_amount,
          currency: p.currency,
          lookupKey: p.lookup_key,
          active: p.active,
        }));
      }),

    createPrice: (input: {
      productId: string;
      amount: number;
      currency: string;
      lookupKey: string;
      transferLookupKey: boolean;
    }) =>
      write('createPrice', async () => ({
        id: (
          await client.prices.create({
            product: input.productId,
            unit_amount: input.amount,
            currency: input.currency,
            lookup_key: input.lookupKey,
            transfer_lookup_key: input.transferLookupKey,
          })
        ).id,
      })),

    setPriceActive: (id: string, active: boolean) =>
      write('setPriceActive', async () => {
        await client.prices.update(id, { active });
      }),

    listProducts: () =>
      call('listProducts', async (): Promise<ObservedProduct[]> => {
        const products = await client.products
          .list({ limit: 100 })
          .autoPagingToArray({ limit: PAGE_LIMIT });
        return products.map((p) => ({
          id: p.id,
          name: p.name,
          active: p.active,
        }));
      }),

    setProductActive: (id: string, active: boolean) =>
      write('setProductActive', async () => {
        await client.products.update(id, { active });
      }),

    listCoupons: () =>
      call('listCoupons', async (): Promise<ObservedCoupon[]> => {
        const coupons = await client.coupons
          .list({ limit: 100, expand: ['data.applies_to'] })
          .autoPagingToArray({ limit: PAGE_LIMIT });
        return coupons.map((c) => ({
          id: c.id,
          percentOff: c.percent_off,
          appliesToProducts: c.applies_to?.products ?? [],
          maxRedemptions: c.max_redemptions,
          timesRedeemed: c.times_redeemed,
          valid: c.valid,
          managed: c.metadata?.[MANAGED_BY_KEY] === MANAGED_BY_VALUE,
          workshop: c.metadata?.[WORKSHOP_METADATA_KEY] ?? null,
        }));
      }),

    listLinks: () =>
      call('listLinks', async (): Promise<ObservedLink[]> => {
        // Stripe lists newest first and links carry no created time.
        const links = await client.paymentLinks
          .list({ limit: 100, expand: ['data.line_items'] })
          .autoPagingToArray({ limit: PAGE_LIMIT });
        return links.map((l, index) => {
          const item = l.line_items?.data[0];
          return {
            id: l.id,
            active: l.active,
            url: l.url,
            created: links.length - index,
            priceId: item?.price?.id ?? '',
            otherPriceIds: (l.line_items?.data ?? [])
              .slice(1)
              .map((other) => other.price?.id ?? ''),
            lineItemId: item?.id ?? '',
            quantity: item?.quantity ?? 0,
            adjustableQuantityEnabled:
              item?.adjustable_quantity?.enabled ?? false,
            limit: l.restrictions?.completed_sessions.limit ?? null,
            count:
              l.restrictions === null
                ? 0
                : l.restrictions.completed_sessions.count,
            redirectUrl:
              l.after_completion.type === 'redirect'
                ? (l.after_completion.redirect?.url ?? null)
                : null,
            inactiveMessage: l.inactive_message,
            allowPromotionCodes: l.allow_promotion_codes,
            automaticTax: l.automatic_tax.enabled,
            termsRequired:
              l.consent_collection?.terms_of_service === 'required',
            paymentMethodTypes: l.payment_method_types,
            metadata: { ...l.metadata },
            nameRequired:
              (l.name_collection?.individual?.enabled ?? false) &&
              l.name_collection?.individual?.optional === false,
            customerCreation: l.customer_creation,
            paymentMetadata: { ...l.payment_intent_data?.metadata },
            customFields: l.custom_fields.map(fromStripeField),
          };
        });
      }),

    createLink: (input: NewLink) =>
      write('createLink', async () => ({
        id: (
          await client.paymentLinks.create({
            line_items: [{ price: input.priceId, quantity: 1 }],
            restrictions: { completed_sessions: { limit: input.limit } },
            after_completion: {
              type: 'redirect',
              redirect: { url: input.redirectUrl },
            },
            inactive_message: input.inactiveMessage,
            allow_promotion_codes: input.allowPromotionCodes,
            automatic_tax: { enabled: input.automaticTax },
            consent_collection: {
              terms_of_service: input.termsRequired ? 'required' : 'none',
            },
            payment_method_types: asMethods(input.paymentMethodTypes),
            metadata: { ...input.metadata },
            name_collection: {
              individual: { enabled: true, optional: !input.nameRequired },
            },
            customer_creation: input.customerCreation,
            payment_intent_data: { metadata: { ...input.paymentMetadata } },
            custom_fields: input.customFields.map(toStripeField),
          })
        ).id,
      })),

    updateLink: (id: string, changes: LinkChanges) =>
      write('updateLink', async () => {
        await client.paymentLinks.update(id, {
          ...(changes.active === undefined ? {} : { active: changes.active }),
          ...(changes.limit === undefined
            ? {}
            : {
                restrictions: { completed_sessions: { limit: changes.limit } },
              }),
          ...(changes.redirectUrl === undefined
            ? {}
            : {
                after_completion: {
                  type: 'redirect' as const,
                  redirect: { url: changes.redirectUrl },
                },
              }),
          ...(changes.inactiveMessage === undefined
            ? {}
            : { inactive_message: changes.inactiveMessage }),
          ...(changes.allowPromotionCodes === undefined
            ? {}
            : { allow_promotion_codes: changes.allowPromotionCodes }),
          ...(changes.automaticTax === undefined
            ? {}
            : { automatic_tax: { enabled: changes.automaticTax } }),
          ...(changes.paymentMethodTypes === undefined
            ? {}
            : { payment_method_types: asMethods(changes.paymentMethodTypes) }),
          ...(changes.metadata === undefined
            ? {}
            : { metadata: { ...changes.metadata } }),
          ...(changes.nameRequired === undefined
            ? {}
            : {
                name_collection: {
                  individual: {
                    enabled: true,
                    optional: !changes.nameRequired,
                  },
                },
              }),
          ...(changes.customerCreation === undefined
            ? {}
            : { customer_creation: changes.customerCreation }),
          ...(changes.paymentMetadata === undefined
            ? {}
            : {
                payment_intent_data: {
                  metadata: { ...changes.paymentMetadata },
                },
              }),
          ...(changes.customFields === undefined
            ? {}
            : { custom_fields: changes.customFields.map(toStripeField) }),
          ...(changes.fixLineItem === undefined
            ? {}
            : {
                line_items: [
                  {
                    id: changes.fixLineItem,
                    quantity: 1,
                    adjustable_quantity: { enabled: false },
                  },
                ],
              }),
        });
      }),

    getCoupon: (id: string) =>
      call('getCoupon', async (): Promise<ObservedCoupon | undefined> => {
        try {
          const c = await client.coupons.retrieve(id, {
            expand: ['applies_to'],
          });
          return {
            id: c.id,
            percentOff: c.percent_off,
            appliesToProducts: c.applies_to?.products ?? [],
            maxRedemptions: c.max_redemptions,
            timesRedeemed: c.times_redeemed,
            valid: c.valid,
            managed: c.metadata?.[MANAGED_BY_KEY] === MANAGED_BY_VALUE,
            workshop: c.metadata?.[WORKSHOP_METADATA_KEY] ?? null,
          };
        } catch (error) {
          if (missing(error)) return undefined;
          throw error;
        }
      }),

    createCoupon: (input: {
      id: string;
      productId: string;
      maxRedemptions: number;
      workshop: string;
    }) =>
      write('createCoupon', async () => ({
        id: (
          await client.coupons.create({
            id: input.id,
            percent_off: 100,
            duration: 'once',
            applies_to: { products: [input.productId] },
            max_redemptions: input.maxRedemptions,
            metadata: {
              [MANAGED_BY_KEY]: MANAGED_BY_VALUE,
              [WORKSHOP_METADATA_KEY]: input.workshop,
            },
          })
        ).id,
      })),

    deleteCoupon: (id: string) =>
      write('deleteCoupon', async () => {
        await client.coupons.del(id);
      }),

    listActivePromoCodes: () =>
      call('listActivePromoCodes', async () =>
        (
          await client.promotionCodes
            .list({
              active: true,
              limit: 100,
              expand: PROMO_EXPAND,
            })
            .autoPagingToArray({ limit: PAGE_LIMIT })
        ).map(fromStripePromo),
      ),

    listPromoCodes: (filter: { coupon: string }) =>
      call('listPromoCodes', async () =>
        (
          await client.promotionCodes
            .list({
              coupon: filter.coupon,
              limit: 100,
              expand: PROMO_EXPAND,
            })
            .autoPagingToArray({ limit: PAGE_LIMIT })
        ).map(fromStripePromo),
      ),

    createPromoCode: (input: {
      couponId: string;
      maxRedemptions: number;
      expiresAt: number;
      workshop: string;
    }) =>
      write('createPromoCode', async () => ({
        id: (
          await client.promotionCodes.create({
            promotion: { type: 'coupon', coupon: input.couponId },
            max_redemptions: input.maxRedemptions,
            expires_at: input.expiresAt,
            metadata: { [WORKSHOP_METADATA_KEY]: input.workshop },
          })
        ).id,
      })),

    setPromoCodeActive: (id: string, active: boolean) =>
      write('setPromoCodeActive', async () => {
        await client.promotionCodes.update(id, { active });
      }),

    getLinkAtCheckout: () =>
      call('getLinkAtCheckout', async (): Promise<LinkAtCheckout> => {
        const all = await client.paymentMethodConfigurations
          .list({ limit: 100 })
          .autoPagingToArray({ limit: PAGE_LIMIT });
        const defaults = all.filter(
          (c) => c.is_default && c.application === null,
        );
        if (defaults.length !== 1) {
          throw failure(
            `expected one default payment method configuration, found ${String(defaults.length)}`,
          );
        }
        const [config] = defaults;
        const link = config?.link;
        if (config === undefined || !link) {
          return { kind: 'none' };
        }
        const shown = link.display_preference.value;
        if (shown !== 'on' && shown !== 'off') {
          throw failure(`unexpected link display value ${shown}`);
        }
        const value: 'on' | 'off' = shown === 'on' ? 'on' : 'off';
        return {
          kind: 'present',
          configId: config.id,
          value,
          others: preferencesOtherThanLink(config),
        };
      }),

    switchLinkOff: (
      configId: string,
      others: Readonly<Record<string, string>>,
    ) =>
      write('switchLinkOff', async () => {
        const updated = await client.paymentMethodConfigurations.update(
          configId,
          { link: { display_preference: { preference: 'off' } } },
        );
        const after = preferencesOtherThanLink(updated);
        for (const [method, was] of Object.entries(others)) {
          if (after[method] !== was) {
            throw failure(`refused: Stripe changed ${method}`);
          }
        }
        if (updated.link?.display_preference.value !== 'off') {
          throw failure(
            `Stripe still shows Link on after the update (${configId})`,
          );
        }
      }),
  } satisfies StripeGateway;

  function write<T>(name: string, fn: () => Promise<T>): Promise<T> {
    gateway.writeCalls += 1;
    return call(name, fn);
  }

  return gateway;
}
