// lib/reading/window.ts
//
// The ONE forward window shared by the engine (which dates it offers) and
// validateReadingDates.ts (which dates it accepts). Kept in its own tiny module
// so the validator can import it without pulling in engine.ts (and everything
// engine.ts imports), which avoids an import cycle.

/**
 * Reader's today through this many days ahead, inclusive.
 * Three weeks: close enough that the reader can watch each date arrive and
 * check the reading against their life, then come back for the next one.
 */
export const FORWARD_WINDOW_DAYS = 21;

/**
 * How far the CALCULATOR searches for exact dates: the window plus a 2-day
 * margin, because a moment on day 21 in UTC can be day 20 or 22 for the
 * reader. The engine trims to the exact window in the reader's zone.
 */
export const CALC_HORIZON_DAYS = FORWARD_WINDOW_DAYS + 2;