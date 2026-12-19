/** Numbers only, never a name or an amount. */
export interface Run {
  readonly ranAt: number;
  readonly complete: boolean;
  readonly stripePlaces: number;
  readonly recordPlaces: number;
  readonly inserted: number;
  readonly unhealed: number;
  readonly stripeCalls: number;
}

export interface RunLog {
  append(run: Run): Promise<void>;
  latest(): Promise<Run | null>;
}
