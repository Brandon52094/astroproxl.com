// ============================================================
// FILE: lib/eclipseData.ts
// ============================================================

export interface KnownEclipse {
  /** The UTC date of the eclipse's peak. */
  date: string;
  type: "Solar" | "Lunar";
  /** Degrees into the sign (tropical) at the peak. */
  degree: number;
  sign: string;
}

/**
 * Every solar and lunar eclipse from 2025 through 2035, penumbral ones included.
 * Worked out with the Swiss Ephemeris (the same one the charts use), not typed in by hand.
 */
const ECLIPSES: KnownEclipse[] = [
  { date: "2025-03-14", type: "Lunar", degree: 23.98, sign: "Virgo" },
  { date: "2025-03-29", type: "Solar", degree: 8.99, sign: "Aries" },
  { date: "2025-09-07", type: "Lunar", degree: 15.4, sign: "Pisces" },
  { date: "2025-09-21", type: "Solar", degree: 29.08, sign: "Virgo" },
  { date: "2026-02-17", type: "Solar", degree: 28.84, sign: "Aquarius" },
  { date: "2026-03-03", type: "Lunar", degree: 12.86, sign: "Virgo" },
  { date: "2026-08-12", type: "Solar", degree: 20.04, sign: "Leo" },
  { date: "2026-08-28", type: "Lunar", degree: 4.85, sign: "Pisces" },
  { date: "2027-02-06", type: "Solar", degree: 17.63, sign: "Aquarius" },
  { date: "2027-02-20", type: "Lunar", degree: 1.98, sign: "Virgo" },
  { date: "2027-07-18", type: "Lunar", degree: 25.96, sign: "Capricorn" },
  { date: "2027-08-02", type: "Solar", degree: 9.92, sign: "Leo" },
  { date: "2027-08-17", type: "Lunar", degree: 24.07, sign: "Aquarius" },
  { date: "2028-01-12", type: "Lunar", degree: 21.56, sign: "Cancer" },
  { date: "2028-01-26", type: "Solar", degree: 6.18, sign: "Aquarius" },
  { date: "2028-07-06", type: "Lunar", degree: 15.26, sign: "Capricorn" },
  { date: "2028-07-22", type: "Solar", degree: 29.84, sign: "Cancer" },
  { date: "2028-12-31", type: "Lunar", degree: 10.58, sign: "Cancer" },
  { date: "2029-01-14", type: "Solar", degree: 24.83, sign: "Capricorn" },
  { date: "2029-06-12", type: "Solar", degree: 21.49, sign: "Gemini" },
  { date: "2029-06-26", type: "Lunar", degree: 4.83, sign: "Capricorn" },
  { date: "2029-07-11", type: "Solar", degree: 19.62, sign: "Cancer" },
  { date: "2029-12-05", type: "Solar", degree: 13.77, sign: "Sagittarius" },
  { date: "2029-12-20", type: "Lunar", degree: 29.31, sign: "Gemini" },
  { date: "2030-06-01", type: "Solar", degree: 10.84, sign: "Gemini" },
  { date: "2030-06-15", type: "Lunar", degree: 24.64, sign: "Sagittarius" },
  { date: "2030-11-25", type: "Solar", degree: 3.04, sign: "Sagittarius" },
  { date: "2030-12-09", type: "Lunar", degree: 17.8, sign: "Gemini" },
  { date: "2031-05-07", type: "Lunar", degree: 16.53, sign: "Scorpio" },
  { date: "2031-05-21", type: "Solar", degree: 0.07, sign: "Gemini" },
  { date: "2031-06-05", type: "Lunar", degree: 14.51, sign: "Sagittarius" },
  { date: "2031-10-30", type: "Lunar", degree: 6.79, sign: "Taurus" },
  { date: "2031-11-14", type: "Solar", degree: 22.29, sign: "Scorpio" },
  { date: "2032-04-25", type: "Lunar", degree: 6, sign: "Scorpio" },
  { date: "2032-05-09", type: "Solar", degree: 19.48, sign: "Taurus" },
  { date: "2032-10-18", type: "Lunar", degree: 25.99, sign: "Aries" },
  { date: "2032-11-03", type: "Solar", degree: 11.35, sign: "Scorpio" },
  { date: "2033-03-30", type: "Solar", degree: 10.35, sign: "Aries" },
  { date: "2033-04-14", type: "Lunar", degree: 25.12, sign: "Libra" },
  { date: "2033-09-23", type: "Solar", degree: 0.86, sign: "Libra" },
  { date: "2033-10-08", type: "Lunar", degree: 15.45, sign: "Aries" },
  { date: "2034-03-20", type: "Solar", degree: 29.88, sign: "Pisces" },
  { date: "2034-04-03", type: "Lunar", degree: 14, sign: "Libra" },
  { date: "2034-09-12", type: "Solar", degree: 19.98, sign: "Virgo" },
  { date: "2034-09-28", type: "Lunar", degree: 4.97, sign: "Aries" },
  { date: "2035-02-22", type: "Lunar", degree: 3.66, sign: "Virgo" },
  { date: "2035-03-09", type: "Solar", degree: 19.2, sign: "Pisces" },
  { date: "2035-08-19", type: "Lunar", degree: 26.01, sign: "Aquarius" },
  { date: "2035-09-02", type: "Solar", degree: 9.46, sign: "Virgo" },
];

const DAY_MS = 86_400_000;
/** An eclipse is felt from a few months before it to about half a year after. */
const DAYS_BACK = 183, DAYS_AHEAD = 183;

/** The eclipses still at work around this date, earliest first. */
export function getKnownEclipses(currentDate: Date): KnownEclipse[] {
  const now = currentDate.getTime();
  return ECLIPSES.filter((e) => {
    const days = (Date.parse(`${e.date}T12:00:00Z`) - now) / DAY_MS;
    return days >= -DAYS_BACK && days <= DAYS_AHEAD;
  });
}
