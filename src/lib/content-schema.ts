import type { ImageFunction } from 'astro/content/config';
import { z } from 'astro/zod';
import { Temporal } from 'temporal-polyfill';

export type MinorUnits = number & z.$brand<'MinorUnits'>;
export type EpochSeconds = number & z.$brand<'EpochSeconds'>;

export const currencies = ['USD', 'EUR', 'GBP'] as const;
export const paymentMethods = ['card', 'cashapp'] as const;
export const statuses = [
  'draft',
  'on-sale',
  'sold-out',
  'past',
  'cancelled',
] as const;

export const ADDRESS_TO_BE_CONFIRMED = 'to be confirmed';

const text = z.string().trim().min(1);

const minorUnits = z.number().int().positive().brand<'MinorUnits'>();

const localDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

const instant = z
  .strictObject({
    at: z.string().regex(localDateTime, 'use a local date-time with no offset'),
    zone: text,
  })
  .transform((value, ctx) => {
    if (/^[+-]/.test(value.zone)) {
      ctx.issues.push({
        code: 'custom',
        message: 'use an IANA zone name, not a UTC offset',
        input: value.zone,
        path: ['zone'],
      });
      return z.NEVER;
    }
    let plain: Temporal.PlainDateTime;
    try {
      plain = Temporal.PlainDateTime.from(value.at);
    } catch {
      ctx.issues.push({
        code: 'custom',
        message: 'not a calendar date-time',
        input: value.at,
        path: ['at'],
      });
      return z.NEVER;
    }
    let zoned: Temporal.ZonedDateTime;
    try {
      zoned = plain.toZonedDateTime(value.zone, { disambiguation: 'reject' });
    } catch {
      const badZone = !isValidZone(value.zone);
      ctx.issues.push({
        code: 'custom',
        message: badZone
          ? 'unknown IANA zone'
          : 'this local time does not exist or happens twice in the zone',
        input: badZone ? value.zone : value.at,
        path: [badZone ? 'zone' : 'at'],
      });
      return z.NEVER;
    }
    return {
      at: zoned.toPlainDateTime().toString({ smallestUnit: 'second' }),
      zone: zoned.timeZoneId,
      epoch: Math.floor(zoned.epochMilliseconds / 1000) as EpochSeconds,
    };
  });

function isValidZone(zone: string): boolean {
  try {
    Temporal.Now.zonedDateTimeISO(zone);
  } catch {
    return false;
  }
  return true;
}

export type Instant = z.output<typeof instant>;

export const workshopSchema = z
  .strictObject({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use kebab-case'),
    title: text,
    hosts: z.array(text).min(1),
    start: instant,
    end: instant,
    venue: z.strictObject({
      name: text,
      city: text.optional(),
      address: text,
      country: text.optional(),
    }),
    price: minorUnits,
    currency: z.enum(currencies),
    earlyBird: z
      .strictObject({
        price: minorUnits,
        deadline: instant,
        places: z.int().positive().optional(),
      })
      .optional(),
    intro: z.strictObject({
      heading: text,
      lead: text,
      highlights: z
        .array(z.strictObject({ title: text, description: text }))
        .min(1),
      closing: text,
    }),
    whatToExpect: z
      .array(z.strictObject({ title: text, description: text }))
      .min(1),
    tone: text,
    capacity: z.number().int().positive(),
    // Places refunded on the live Stripe account to sell again. Stripe counts
    // a completed payment against a link's place limit and never gives it back
    // on a refund, so each refund that should free a place adds one here. Only
    // the live account reads it: the sandbox and the offline world never saw
    // that refund.
    livePlacesReturned: z.number().int().nonnegative().optional(),
    waiverRequired: z.boolean().default(true),
    testBooking: z
      .strictObject({
        enabled: z.boolean(),
        limit: z.number().int().positive(),
      })
      .default({ enabled: true, limit: 10 }),
    paymentMethods: z
      .array(z.enum(paymentMethods))
      .min(1)
      .default(['card', 'cashapp']),
    stripeLookupKey: z
      .string()
      .regex(/^[A-Za-z0-9_-]+$/, 'letters, digits, underscore and hyphen only'),
    status: z.enum(statuses),
  })
  .check((ctx) => {
    if (ctx.issues.length > 0) {
      return;
    }
    const w = ctx.value;
    const fail = (message: string, path: (string | number)[]) => {
      ctx.issues.push({ code: 'custom', message, input: w, path });
    };
    if (w.end.epoch <= w.start.epoch) {
      fail('end must be after start', ['end']);
    }
    if (w.earlyBird) {
      if (w.earlyBird.places !== undefined && w.earlyBird.places > w.capacity) {
        fail('early places must not exceed capacity', ['earlyBird', 'places']);
      }
      if (w.earlyBird.price >= w.price) {
        fail('early price must be below price', ['earlyBird', 'price']);
      }
      if (w.earlyBird.deadline.epoch > w.start.epoch) {
        fail('deadline must not be after start', ['earlyBird', 'deadline']);
      }
    }
    if (
      w.venue.address.toLowerCase() === ADDRESS_TO_BE_CONFIRMED &&
      w.status !== 'draft'
    ) {
      fail('address can be to be confirmed only while draft', [
        'venue',
        'address',
      ]);
    }
  });

export type Workshop = z.output<typeof workshopSchema>;

const MAILTO = 'mailto:';

function mailtoProblem(link: string): string | undefined {
  if (!link.startsWith(MAILTO)) return 'use a mailto: link';
  if (!z.email().safeParse(link.slice(MAILTO.length)).success) {
    return 'use a valid email address after mailto:';
  }
  return undefined;
}

const mailto = z.string().check((ctx) => {
  const message = mailtoProblem(ctx.value);
  if (message !== undefined) {
    ctx.issues.push({ code: 'custom', message, input: ctx.value });
  }
});

const instagramProfile = z
  .string()
  .regex(
    /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._]+$/,
    'use an https://www.instagram.com/<profile> link with no query, fragment or trailing slash',
  );

const siteOrigin = z
  .url({ protocol: /^https$/ })
  .refine(
    (value) => !URL.canParse(value) || new URL(value).origin === value,
    'use an origin only',
  );

export const siteSchema = z.strictObject({
  name: text,
  url: siteOrigin,
  sandboxUrl: siteOrigin.optional(),
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'use a #rrggbb color'),
  contact: z.strictObject({
    email: mailto.optional(),
    emailIsPlaceholder: z.boolean().optional(),
    emailLabel: text,
    hosts: z
      .array(
        z.strictObject({
          name: text,
          label: text,
          instagram: instagramProfile,
        }),
      )
      .min(1),
  }),
});

export type Site = z.output<typeof siteSchema>;

function duplicate(field: string, value: string) {
  return new z.ZodError([
    {
      code: 'custom',
      message: `duplicate ${field} "${value}"`,
      input: value,
      path: [field],
    },
  ]);
}

export function assertUniqueSlugs(
  workshops: readonly { slug: string; stripeLookupKey: string }[],
) {
  const slugs = new Set<string>();
  const keys = new Set<string>();
  for (const { slug, stripeLookupKey } of workshops) {
    if (slugs.has(slug)) throw duplicate('slug', slug);
    if (keys.has(stripeLookupKey)) {
      throw duplicate('stripeLookupKey', stripeLookupKey);
    }
    slugs.add(slug);
    keys.add(stripeLookupKey);
  }
}

const ALT_HINT = 'alt: write a description, or set decorative: true';

function baseNames(file: string): string[] {
  const base = (file.split(/[\\/]/).pop() ?? '').toLowerCase();
  return [base, base.replace(/(?<=.)\.[^.]*$/, '')];
}

function sourceFile(src: unknown): string | undefined {
  if (typeof src === 'string') return src;
  const file: unknown =
    typeof src === 'object' && src !== null
      ? Reflect.get(src, 'fsPath')
      : undefined;
  return typeof file === 'string' ? file : undefined;
}

export function imageRef(image: ImageFunction) {
  return z
    .strictObject({
      src: image(),
      alt: z.string().optional(),
      decorative: z
        .literal(true, 'decorative: only true is allowed')
        .optional(),
    })
    .transform((value, ctx) => {
      const fail = (message: string) => {
        ctx.issues.push({
          code: 'custom',
          message,
          input: value.alt,
          path: ['alt'],
        });
      };
      if (value.decorative) {
        if (value.alt !== undefined) {
          fail('alt: remove it when decorative: true');
          return z.NEVER;
        }
        return { src: value.src, alt: '' };
      }
      const alt = value.alt?.trim() ?? '';
      if (alt === '') {
        fail(ALT_HINT);
        return z.NEVER;
      }
      const file = sourceFile(value.src);
      if (file !== undefined && baseNames(file).includes(alt.toLowerCase())) {
        fail('alt: describe what the image shows, not its file name');
        return z.NEVER;
      }
      return { src: value.src, alt };
    });
}

export type ImageRef = z.output<ReturnType<typeof imageRef>>;
