export const PRODUCTION_DATABASE_NAME = 'workshop-payments';
export const SANDBOX_DATABASE_ID = 'b7d94b57-f117-4ea5-87d1-f583d55077f3';

export type PaymentDatabase = { id: string } | { name: string };

export function paymentDatabase(isPreview: true): { id: string };
export function paymentDatabase(isPreview: false): { name: string };
export function paymentDatabase(isPreview: boolean): PaymentDatabase;
export function paymentDatabase(isPreview: boolean): PaymentDatabase {
  return isPreview
    ? { id: SANDBOX_DATABASE_ID }
    : { name: PRODUCTION_DATABASE_NAME };
}
