// lib/reading/window.ts
//
// The ONE forward window shared by the engine (which dates it offers) and
// validateReadingDates.ts (which dates it accepts). Kept in its own tiny module
// so the validator can import it without pulling in engine.ts (and everything
// engine.ts imports), which avoids an import cycle.

/** Reader's today through this many days ahead, inclusive. */
export const FORWARD_WINDOW_DAYS = 30;