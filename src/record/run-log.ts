/** What one reconciliation run saw and did. Numbers only, never a name or an amount. */
export interface Run {
  /** Unix seconds when the run looked at Stripe. */
  readonly ranAt: number;
  /** Every list was read to its end, so nothing in Stripe went unseen. */
  readonly complete: boolean;
  /** Completed checkouts of the workshop's links, as Stripe lists them. */
  readonly stripePlaces: number;
  /** Of those, how many the record holds as an attendee, in any state. */
  readonly recordPlaces: number;
  /** Rows this run added. */
  readonly inserted: number;
  /** Facts Stripe has that the record still lacks after the run. */
  readonly unhealed: number;
  readonly stripeCalls: number;
}

export interface RunLog {
  append(run: Run): Promise<void>;
  latest(): Promise<Run | null>;
}
