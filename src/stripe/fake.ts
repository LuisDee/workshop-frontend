import { SANDBOX_ACCOUNT_ID } from '../env/guard';
import {
  StripePermissionDenied,
  type NewLink,
  type StripeGateway,
} from './gateway';
import type { LinkAtCheckout } from './link-setting';
import type {
  LinkChanges,
  ObservedCoupon,
  ObservedLink,
  ObservedPrice,
  ObservedProduct,
  ObservedPromo,
  AccountChecks,
} from './model';

export interface FakeState {
  products: Map<string, ObservedProduct>;
  prices: Map<string, ObservedPrice>;
  links: Map<string, ObservedLink>;
  coupons: Map<string, ObservedCoupon>;
  promos: Map<string, ObservedPromo>;
  linkSetting: {
    configId: string;
    value: 'on' | 'off';
    others: Record<string, string>;
  };
}

export class FakeStripe implements StripeGateway {
  writeCalls = 0;
  readonly calls: string[] = [];
  readonly state: FakeState = {
    products: new Map(),
    prices: new Map(),
    links: new Map(),
    coupons: new Map(),
    promos: new Map(),
    linkSetting: {
      configId: 'pmc_default',
      value: 'off',
      others: {
        card: 'on',
        apple_pay: 'on',
        google_pay: 'on',
        cashapp: 'on',
        klarna: 'off',
      },
    },
  };
  linkReadDenied = false;
  linkWriteDenied = false;
  private clock = 1_700_000_000;
  private serial = 0;
  private writesLeft = Infinity;
  private readonly failures: { call: string; skip: number }[] = [];
  private readonly injected: {
    after: number;
    linkId: string;
    places: number;
  }[] = [];

  constructor(readonly accountId = SANDBOX_ACCOUNT_ID) {
    this.accountChecksState = {
      id: accountId,
      chargesEnabled: true,
      payoutsEnabled: true,
      businessName: 'Fake Dance Studio',
      bankOnFile: true,
    };
  }

  crashAfter(writes: number): void {
    this.writesLeft = writes;
  }

  failOn(call: string, skip = 0): void {
    this.failures.push({ call, skip });
  }

  sell(linkId: string, places: number): void {
    const link = this.link(linkId);
    if (!link.active) throw new Error('fake: cannot sell on an inactive link');
    link.count += places;
    if (link.limit !== null && link.count >= link.limit) link.active = false;
  }

  sellAfterWrite(writes: number, linkId: string, places: number): void {
    this.injected.push({ after: this.writeCalls + writes, linkId, places });
  }

  private next(prefix: string): string {
    this.serial += 1;
    return `${prefix}_${String(this.serial)}`;
  }

  private write(call: string): void {
    this.calls.push(call);
    const due = this.injected.findIndex((s) => s.after === this.writeCalls);
    if (due !== -1) {
      const [sale] = this.injected.splice(due, 1);
      if (sale !== undefined) this.sell(sale.linkId, sale.places);
    }
    const failing = this.failures.find((f) => f.call === call);
    if (failing !== undefined) {
      if (failing.skip === 0) {
        this.failures.splice(this.failures.indexOf(failing), 1);
        throw new Error(`fake: ${call} failed`);
      }
      failing.skip -= 1;
    }
    if (this.writesLeft <= 0) throw new Error(`fake: crashed before ${call}`);
    this.writesLeft -= 1;
    this.writeCalls += 1;
  }

  private read(call: string): void {
    this.calls.push(call);
  }

  private link(id: string): ObservedLink {
    const link = this.state.links.get(id);
    if (link === undefined) throw new Error(`fake: no link ${id}`);
    return link;
  }

  account(): Promise<{ id: string }> {
    this.read('account');
    return Promise.resolve({ id: this.accountId });
  }

  accountChecksState: AccountChecks;

  accountChecks(): Promise<AccountChecks> {
    this.read('accountChecks');
    return Promise.resolve({ ...this.accountChecksState });
  }

  getProduct(id: string) {
    this.read('getProduct');
    return Promise.resolve(structuredClone(this.state.products.get(id)));
  }

  createProduct(input: { id: string; name: string; generation?: string }) {
    this.write('createProduct');
    if (this.state.products.has(input.id)) {
      throw new Error(`fake: product ${input.id} already exists`);
    }
    this.state.products.set(input.id, { ...input, active: true });
    return Promise.resolve({ id: input.id });
  }

  updateProduct(
    id: string,
    input: { name: string; active: boolean; generation?: string },
  ) {
    this.write('updateProduct');
    const product = this.state.products.get(id);
    if (product === undefined) throw new Error(`fake: no product ${id}`);
    product.name = input.name;
    product.active = input.active;
    if (input.generation !== undefined) product.generation = input.generation;
    return Promise.resolve();
  }

  listPrices(filter: {
    product?: string;
    lookupKey?: string;
    active?: boolean;
  }) {
    this.read('listPrices');
    return Promise.resolve(
      [...this.state.prices.values()]
        .filter(
          (p) =>
            (filter.product === undefined || p.productId === filter.product) &&
            (filter.lookupKey === undefined ||
              p.lookupKey === filter.lookupKey) &&
            (filter.active === undefined || p.active === filter.active),
        )
        .map((p) => ({ ...p })),
    );
  }

  createPrice(input: {
    productId: string;
    amount: number;
    currency: string;
    lookupKey: string;
    transferLookupKey: boolean;
  }) {
    this.write('createPrice');
    if (!this.state.products.has(input.productId)) {
      throw new Error(`fake: no product ${input.productId}`);
    }
    const holder = [...this.state.prices.values()].find(
      (p) => p.lookupKey === input.lookupKey,
    );
    if (holder !== undefined) {
      if (!input.transferLookupKey) {
        throw new Error(`fake: lookup key ${input.lookupKey} is taken`);
      }
      holder.lookupKey = null;
    }
    const id = this.next('price');
    this.state.prices.set(id, {
      id,
      productId: input.productId,
      amount: input.amount,
      currency: input.currency,
      lookupKey: input.lookupKey,
      active: true,
    });
    return Promise.resolve({ id });
  }

  setPriceActive(id: string, active: boolean) {
    this.write('setPriceActive');
    const price = this.state.prices.get(id);
    if (price === undefined) throw new Error(`fake: no price ${id}`);
    price.active = active;
    return Promise.resolve();
  }

  listProducts() {
    this.read('listProducts');
    return Promise.resolve(
      [...this.state.products.values()].map((p) => ({ ...p })),
    );
  }

  setProductActive(id: string, active: boolean) {
    this.write('setProductActive');
    const product = this.state.products.get(id);
    if (product === undefined) throw new Error(`fake: no product ${id}`);
    product.active = active;
    return Promise.resolve();
  }

  listCoupons() {
    this.read('listCoupons');
    return Promise.resolve(
      [...this.state.coupons.values()].map((c) => ({ ...c })),
    );
  }

  listLinks() {
    this.read('listLinks');
    return Promise.resolve(
      [...this.state.links.values()].map((l) => structuredClone(l)),
    );
  }

  createLink(input: NewLink) {
    this.write('createLink');
    if (!this.state.prices.has(input.priceId)) {
      throw new Error(`fake: no price ${input.priceId}`);
    }
    const id = this.next('plink');
    this.clock += 1;
    this.state.links.set(id, {
      id,
      active: true,
      url: `https://buy.stripe.com/test_${id}`,
      created: this.clock,
      priceId: input.priceId,
      lineItemId: this.next('li'),
      quantity: 1,
      adjustableQuantityEnabled: false,
      limit: input.limit,
      count: 0,
      redirectUrl: input.redirectUrl,
      inactiveMessage: input.inactiveMessage,
      allowPromotionCodes: input.allowPromotionCodes,
      automaticTax: input.automaticTax,
      termsRequired: input.termsRequired,
      paymentMethodTypes: [...input.paymentMethodTypes],
      metadata: { ...input.metadata },
      nameRequired: input.nameRequired,
      customerCreation: input.customerCreation,
      paymentMetadata: { ...input.paymentMetadata },
      customFields: input.customFields.map((f) => ({ ...f })),
    });
    return Promise.resolve({ id });
  }

  updateLink(id: string, changes: LinkChanges) {
    this.write('updateLink');
    const link = this.link(id);
    if (changes.limit !== undefined) link.limit = changes.limit;
    if (changes.redirectUrl !== undefined)
      link.redirectUrl = changes.redirectUrl;
    if (changes.inactiveMessage !== undefined) {
      link.inactiveMessage = changes.inactiveMessage;
    }
    if (changes.allowPromotionCodes !== undefined) {
      link.allowPromotionCodes = changes.allowPromotionCodes;
    }
    if (changes.automaticTax !== undefined) {
      link.automaticTax = changes.automaticTax;
    }
    if (changes.paymentMethodTypes !== undefined) {
      link.paymentMethodTypes = [...changes.paymentMethodTypes];
    }
    if (changes.metadata !== undefined) {
      link.metadata = { ...link.metadata, ...changes.metadata };
    }
    if (changes.nameRequired !== undefined) {
      link.nameRequired = changes.nameRequired;
    }
    if (changes.customerCreation !== undefined) {
      link.customerCreation = changes.customerCreation;
    }
    if (changes.paymentMetadata !== undefined) {
      link.paymentMetadata = { ...changes.paymentMetadata };
    }
    if (changes.customFields !== undefined) {
      link.customFields = changes.customFields.map((f) => ({ ...f }));
    }
    if (changes.active !== undefined) link.active = changes.active;
    if (changes.fixLineItem !== undefined) {
      if (changes.fixLineItem !== link.lineItemId) {
        throw new Error(
          `fake: link ${id} has no line item ${changes.fixLineItem}`,
        );
      }
      link.quantity = 1;
      link.adjustableQuantityEnabled = false;
    }
    return Promise.resolve();
  }

  getCoupon(id: string) {
    this.read('getCoupon');
    return Promise.resolve(structuredClone(this.state.coupons.get(id)));
  }

  createCoupon(input: {
    id: string;
    productId: string;
    maxRedemptions: number;
    workshop: string;
  }) {
    this.write('createCoupon');
    if (this.state.coupons.has(input.id)) {
      throw new Error(`fake: coupon ${input.id} already exists`);
    }
    if (!this.state.products.has(input.productId)) {
      throw new Error(`fake: no product ${input.productId}`);
    }
    this.state.coupons.set(input.id, {
      id: input.id,
      percentOff: 100,
      appliesToProducts: [input.productId],
      maxRedemptions: input.maxRedemptions,
      timesRedeemed: 0,
      valid: true,
      managed: true,
      workshop: input.workshop,
    });
    return Promise.resolve({ id: input.id });
  }

  /** Deleting a coupon takes its promotion codes with it. */
  deleteCoupon(id: string) {
    this.write('deleteCoupon');
    if (!this.state.coupons.delete(id)) {
      throw new Error(`fake: no coupon ${id}`);
    }
    for (const [promoId, promo] of this.state.promos) {
      if (promo.couponId === id) this.state.promos.delete(promoId);
    }
    return Promise.resolve();
  }

  listActivePromoCodes() {
    this.read('listActivePromoCodes');
    return Promise.resolve(
      [...this.state.promos.values()]
        .filter((p) => p.active)
        .map((p) => ({ ...p })),
    );
  }

  listPromoCodes(filter: { coupon: string }) {
    this.read('listPromoCodes');
    return Promise.resolve(
      [...this.state.promos.values()]
        .filter((p) => p.couponId === filter.coupon)
        .map((p) => ({ ...p })),
    );
  }

  createPromoCode(input: {
    couponId: string;
    maxRedemptions: number;
    expiresAt: number;
    workshop: string;
  }) {
    this.write('createPromoCode');
    const coupon = this.state.coupons.get(input.couponId);
    if (coupon === undefined) {
      throw new Error(`fake: no coupon ${input.couponId}`);
    }
    if (
      coupon.maxRedemptions !== null &&
      input.maxRedemptions > coupon.maxRedemptions
    ) {
      throw new Error(
        'fake: a promotion code cannot allow more than its coupon',
      );
    }
    const id = this.next('promo');
    this.state.promos.set(id, {
      id,
      active: true,
      couponId: input.couponId,
      couponManaged: coupon.managed,
      workshop: input.workshop,
      expiresAt: input.expiresAt,
      maxRedemptions: input.maxRedemptions,
      timesRedeemed: 0,
    });
    return Promise.resolve({ id });
  }

  /** The fake closes the code when its redemption limit is reached. */
  redeemPromo(id: string): void {
    const promo = this.state.promos.get(id);
    const coupon = promo && this.state.coupons.get(promo.couponId);
    if (promo === undefined || coupon === undefined) {
      throw new Error(`fake: no promotion code ${id}`);
    }
    if (!promo.active) throw new Error('fake: the code is not active');
    promo.timesRedeemed += 1;
    coupon.timesRedeemed += 1;
    if (
      promo.maxRedemptions !== null &&
      promo.timesRedeemed >= promo.maxRedemptions
    ) {
      promo.active = false;
    }
  }

  setPromoCodeActive(id: string, active: boolean) {
    this.write('setPromoCodeActive');
    const promo = this.state.promos.get(id);
    if (promo === undefined) throw new Error(`fake: no promotion code ${id}`);
    if (
      active &&
      promo.maxRedemptions !== null &&
      promo.timesRedeemed >= promo.maxRedemptions
    ) {
      throw new Error('fake: a used up promotion code cannot be reactivated');
    }
    promo.active = active;
    return Promise.resolve();
  }

  getLinkAtCheckout(): Promise<LinkAtCheckout> {
    this.read('getLinkAtCheckout');
    if (this.linkReadDenied) {
      return Promise.reject(
        new StripePermissionDenied(
          'getLinkAtCheckout',
          'payment_method_configurations_read',
        ),
      );
    }
    const { configId, value, others } = this.state.linkSetting;
    return Promise.resolve({
      kind: 'present',
      configId,
      value,
      others: { ...others },
    });
  }

  switchLinkOff(configId: string, others: Readonly<Record<string, string>>) {
    this.write('switchLinkOff');
    if (this.linkWriteDenied) {
      return Promise.reject(
        new StripePermissionDenied(
          'switchLinkOff',
          'payment_method_configurations_write',
        ),
      );
    }
    const setting = this.state.linkSetting;
    if (setting.configId !== configId) {
      throw new Error(`fake: no payment method configuration ${configId}`);
    }
    for (const [method, was] of Object.entries(others)) {
      if (setting.others[method] !== was) {
        throw new Error(`refused: Stripe changed ${method}`);
      }
    }
    setting.value = 'off';
    return Promise.resolve();
  }
}
