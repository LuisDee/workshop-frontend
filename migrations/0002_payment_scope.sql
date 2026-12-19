-- Which product a payment belongs to. Both columns hold what Stripe said and
-- stay NULL when Stripe said nothing. ADD COLUMN fires no trigger, so the
-- append-only triggers of 0001 are untouched.
ALTER TABLE payment_events ADD COLUMN mode TEXT;
ALTER TABLE payment_events ADD COLUMN workshop TEXT;
