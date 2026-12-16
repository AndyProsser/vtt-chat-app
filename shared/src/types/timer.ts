/** The campaign timer's wire shape (protocol 7). Declared in 0.9.0; the timer itself arrives in 0.9.2. */
export const TIMER_SOUNDS = ['bell', 'drums', 'tick', 'rocks', 'roar', 'thunder'] as const;
export type TimerSound = (typeof TIMER_SOUNDS)[number];

/** What everyone at the table sees: never a number of seconds. */
export interface TimerPublic {
  id: string;
  name: string;
  steps: number;
  step: number;
  sound: TimerSound;
}

/** What the DM sees as well. */
export interface TimerDm extends TimerPublic {
  intervalSec: number | null;
  paused: boolean;
  nextTickAt: number | null;
}

/** `timer.state`. `cue` is true when a step was just taken and its sound should play. */
export interface TimerStateEvent {
  campaignId: string;
  timer: TimerPublic | TimerDm | null;
  cue: boolean;
}
