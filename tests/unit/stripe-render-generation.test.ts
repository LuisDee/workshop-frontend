import { describe, expect, it } from 'vitest';
import { renderAction } from '../../src/stripe/render';

describe('renderAction shows the generation of a product', () => {
  it('ends a new product line with its generation, and with nothing when it has none', () => {
    expect(
      renderAction({
        kind: 'createProduct',
        id: 'workshop-x',
        name: 'X Day',
        generation: 'g2',
      }),
    ).toBe('+ product  workshop-x  "X Day"  generation g2');
    expect(
      renderAction({ kind: 'createProduct', id: 'workshop-x', name: 'X Day' }),
    ).toBe('+ product  workshop-x  "X Day"');
  });

  it('names the old and the new generation when an update moves it', () => {
    expect(
      renderAction({
        kind: 'updateProduct',
        id: 'workshop-x',
        from: 'X Day',
        name: 'X Day',
        generation: 'g2',
        fromGeneration: 'g1',
      }),
    ).toBe('~ product  workshop-x  generation g1 -> g2');
  });

  it('says none when the product had no generation before', () => {
    expect(
      renderAction({
        kind: 'updateProduct',
        id: 'workshop-x',
        from: 'X Day',
        name: 'X Day',
        generation: 'g2',
      }),
    ).toBe('~ product  workshop-x  generation none -> g2');
  });

  it('stays silent about a generation that did not move', () => {
    expect(
      renderAction({
        kind: 'updateProduct',
        id: 'workshop-x',
        from: 'X Day',
        name: 'Y Day',
        generation: 'g2',
        fromGeneration: 'g2',
      }),
    ).toBe('~ product  workshop-x  name "X Day" -> "Y Day"');
  });

  it('stays silent when the update carries no generation at all', () => {
    expect(
      renderAction({
        kind: 'updateProduct',
        id: 'workshop-x',
        from: 'X Day',
        name: 'Y Day',
        fromGeneration: 'g1',
      }),
    ).toBe('~ product  workshop-x  name "X Day" -> "Y Day"');
  });
});

describe('renderAction lists every payment label and custom field of a new link', () => {
  it('separates several of each with commas', () => {
    const line = renderAction({
      kind: 'createLink',
      tier: 'standard',
      priceId: 'price_s',
      priceLookupKey: 'k',
      limit: 10,
      settings: {
        redirectUrl: 'https://r.example/t',
        inactiveMessage: 'm',
        allowPromotionCodes: false,
        automaticTax: false,
        termsRequired: false,
        nameRequired: true,
        customerCreation: 'always',
        paymentMetadata: { workshop: 'w1', tier: 'standard' },
        customFields: [
          {
            key: 'instagram',
            label: 'Instagram',
            type: 'text',
            optional: true,
          },
          { key: 'level', label: 'Level', type: 'text', optional: true },
        ],
        paymentMethodTypes: ['card'],
        metadata: {},
      },
    });
    expect(line).toContain('payment_label=workshop=w1,tier=standard  ');
    expect(line).toContain('custom_fields=instagram,level  ');
  });
});
