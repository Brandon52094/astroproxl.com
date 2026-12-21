/**
 * chartStore.ts
 */

import type { ChartCalculateResponse } from "@/app/api/chart-calculate/route";

export interface StoredChart {
  currentTimezone: string;
  birthDate: string;
  birthTime: string;
  birthPlace: string;
  lat: number;
  lng: number;
  timezone: string;
  // Current location for Solar Return calculation
  currentLat?: number;
  currentLng?: number;
  currentPlace?: string;
  chartData: ChartCalculateResponse;
  savedAt: string;
}

export interface StoredIntake {
 topic: "love" | "career" | "money" | "general" | "ask-anything";
  area: string;
  question: string;
  timeframeType: "date" | "month";
  timeframeValue: string;
  /** The reader's situation ("single", "in a relationship"…). The reading engine writes every prediction for it. */
  context?: string | null;
  savedAt: string;
}

export interface StoredDraft {
  area: string;
  question: string;
  savedAt: string;
}

export interface ReadingSource {
  section: string;
  placements: string;
}

export interface ReadingPage {
  pageNumber: 1 | 2 | 3 | 4;
  title: string;
  content: string;
  sources?: ReadingSource[];
}

export interface StoredReading {
  id: string;
  pages: ReadingPage[];
  topic: string;
  question: string;
  generatedAt: string;
  // Set when the reading is a crisis safe-response, not a real reading. The
  // results page reads this to skip reading-complete (never bill a crisis).
  isSafeResponse?: boolean;
  riskLevel?: string | null;
}

const KEYS = {
  chart: "dfp_chart",
  intake: "dfp_intake",
  reading: "dfp_reading",
  draftQuestion: "dfp_draft_question",
} as const;

function safeGet<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: unknown): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function safeRemove(key: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    // silent
  }
}

// Fired on window whenever a chart is saved, so open panels (e.g. TodaySkyPanel) can re-read it.
export const SKY_UPDATED_EVENT = "astro:sky-updated";

export function saveChart(params: Omit<StoredChart, "savedAt">): boolean {
  const ok = safeSet(KEYS.chart, {
    ...params,
    savedAt: new Date().toISOString(),
  });
  // safeSet only returns true in the browser, so window is always defined here.
  if (ok) window.dispatchEvent(new Event(SKY_UPDATED_EVENT));
  return ok;
}

export function loadChart(): StoredChart | null {
  return safeGet<StoredChart>(KEYS.chart);
}

export function clearChart(): void {
  safeRemove(KEYS.chart);
}

export function saveIntake(params: Omit<StoredIntake, "savedAt">): boolean {
  return safeSet(KEYS.intake, {
    ...params,
    savedAt: new Date().toISOString(),
  });
}

export function loadIntake(): StoredIntake | null {
  return safeGet<StoredIntake>(KEYS.intake);
}

export function clearIntake(): void {
  safeRemove(KEYS.intake);
}

export function saveDraftQuestion(area: string, question: string): boolean {
  return safeSet(KEYS.draftQuestion, {
    area,
    question,
    savedAt: new Date().toISOString(),
  });
}

export function loadDraftQuestion(): StoredDraft | null {
  return safeGet<StoredDraft>(KEYS.draftQuestion);
}

export function clearDraftQuestion(): void {
  safeRemove(KEYS.draftQuestion);
}

export function saveReading(reading: StoredReading): boolean {
  return safeSet(KEYS.reading, reading);
}

export function loadReading(): StoredReading | null {
  return safeGet<StoredReading>(KEYS.reading);
}

export function clearReading(): void {
  safeRemove(KEYS.reading);
}

export function clearSession(): void {
  safeRemove(KEYS.chart);
  safeRemove(KEYS.intake);
  safeRemove(KEYS.reading);
  safeRemove(KEYS.draftQuestion);
}

export function isChartFresh(): boolean {
  const chart = loadChart();
  if (!chart) return false;
  const savedAt = new Date(chart.savedAt).getTime();
  const now = Date.now();
  const twentyFourHours = 24 * 60 * 60 * 1000;
  return now - savedAt < twentyFourHours;
}

/**
 * Stricter freshness gate for the TIME-SENSITIVE layers of a chart.
 *
 * isChartFresh() (24h) is about whether the cached chart is usable at all —
 * fine for the natal half, which never changes. But the "current sky" layers
 * (transits, upcomingTrigger, planetaryStations, moonPhase, transitsToAngles,
 * lunarReturn) were all solved against the jdNow of the moment the chart was
 * calculated. A reading generated hours later stamps a NEW "TODAY" into the
 * prompt while still handing the model sky data anchored to that older moment —
 * so a since-passed "next exact aspect" or a drifted moon-phase countdown can
 * slip in.
 *
 * The preparing page uses this to decide whether to recompute the sky before
 * generating. A false result means "recalc first"; on recalc failure the caller
 * falls back to the still-valid cached chart, so this only ever tightens, never
 * blocks.
 */
export function isSkyFresh(): boolean {
  const chart = loadChart();
  if (!chart) return false;
  const savedAt = new Date(chart.savedAt).getTime();
  if (!Number.isFinite(savedAt)) return false;
  const now = Date.now();
  const fifteenMinutes = 15 * 60 * 1000;
  return now - savedAt < fifteenMinutes;
}

/* ── The reader's clock ─────────────────────────────────────────────────── */

/** The reader's own time zone, so "today" and exact dates are their calendar days, not the server's. */
export function readerTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** Today on the reader's own clock, as "YYYY-MM-DD". */
export function localDayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/* ── Recalculating the chart ───────────────────────────────────────────────
 *
 * One path for every recalculation that isn't a migration (Your Day's daily refresh, the preparing page's sky
 * refresh). It re-sends the stored birth + location inputs and the READER's time zone, so exact dates are
 * calendar days where the reader is (without it the calculator dates contacts in UTC, and anything that happens
 * on a US evening lands a day late). Saves the result on success; returns null on any failure, never throws.
 */
type ChartInputs = Omit<StoredChart, "chartData" | "savedAt">;

async function recalculateChart(inputs: ChartInputs): Promise<ChartCalculateResponse | null> {
  try {
    const response = await fetch("/api/chart-calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        birthDate: inputs.birthDate,
        birthTime: inputs.birthTime,
        birthPlace: inputs.birthPlace,
        lat: inputs.lat,
        lng: inputs.lng,
        timezone: inputs.timezone,
        readerTimeZone: readerTimeZone(),
        ...(typeof inputs.currentLat === "number" && typeof inputs.currentLng === "number"
          ? { currentLat: inputs.currentLat, currentLng: inputs.currentLng }
          : {}),
      }),
    });
    const data = (await response.json()) as ChartCalculateResponse;
    if (!response.ok || !data.success) {
      console.warn("[chartStore] Chart recalculation failed.", response.status, (data as { error?: unknown })?.error);
      return null;
    }
    saveChart({
      birthDate: inputs.birthDate,
      birthTime: inputs.birthTime,
      birthPlace: inputs.birthPlace,
      lat: inputs.lat,
      lng: inputs.lng,
      timezone: inputs.timezone,
      currentLat: inputs.currentLat ?? undefined,
      currentLng: inputs.currentLng ?? undefined,
      currentPlace: inputs.currentPlace ?? "",
      currentTimezone: inputs.currentTimezone ?? "",
      chartData: data,
    });
    return data;
  } catch (err) {
    console.warn("[chartStore] Chart recalculation errored.", err);
    return null;
  }
}

/**
 * Makes sure a fresh chart is stored (Your Day, on mount). A chart under 24h old is used as is; otherwise the
 * birth data is fetched from the account and recalculated. "no-chart" means the account has none yet.
 * `onRecalculating` fires when a recalculation actually starts.
 */
export async function ensureFreshChart(onRecalculating?: () => void): Promise<"ready" | "no-chart" | "error"> {
  if (isChartFresh()) return "ready";
  try {
    const response = await fetch("/api/user/get-chart");
    const data = await response.json();
    if (!data.chart) return "no-chart";
    onRecalculating?.();
    const saved = await recalculateChart({
      birthDate: data.chart.birthDate,
      birthTime: data.chart.birthTime,
      birthPlace: data.chart.birthPlace,
      lat: data.chart.lat,
      lng: data.chart.lng,
      timezone: data.chart.timezone,
      currentLat: data.chart.currentLat ?? undefined,
      currentLng: data.chart.currentLng ?? undefined,
      currentPlace: data.chart.currentPlace ?? "",
      currentTimezone: data.chart.currentTimezone ?? "",
    });
    return saved ? "ready" : "error";
  } catch {
    return "error";
  }
}

/**
 * Recomputes the chart's time-sensitive layers so the "current sky" matches the moment a reading is generated
 * (the preparing page). The natal half is unchanged, since the inputs are identical. Returns the refreshed chart,
 * or the original one on any failure or invalid inputs: this only ever tightens freshness, never blocks a reading.
 */
export async function refreshSky(chart: StoredChart): Promise<StoredChart> {
  if (!chartInputsAreValid(chart)) return chart;
  const data = await recalculateChart(chart);
  return data ? { ...chart, chartData: data, savedAt: new Date().toISOString() } : chart;
}

/* ── V2 MIGRATION — silent, guarded, one-time ────────────────────────────
 *
 * Why this exists: charts saved before the SEFLG_SPEED fix have transits
 * with isRetrograde stuck at false (every planet reads "direct"). This
 * recalculates the stored chart ONCE, using the exact same birth inputs,
 * so retrograde flags heal without the user doing anything.
 *
 * Safety contract:
 *   - Runs at most once ever (guarded by a flag key).
 *   - Only fires when the stored inputs are COMPLETE and VALID — if
 *     anything is missing or malformed, it bails and leaves the old
 *     chart untouched (no recalc on bad data = no wrong readings).
 *   - Re-sends the SAME inputs, so the chart is identical except for the
 *     now-correct retrograde data. It cannot produce a "different" chart.
 *   - On any failure (network, bad response, throw) it does NOT set the
 *     flag, so it can safely retry on the next visit.
 */

const MIGRATION_V2_KEY = "dfp_chart_migrated_v2";

function hasMigratedV2(): boolean {
  if (typeof window === "undefined") return true; // never run server-side
  try {
    return localStorage.getItem(MIGRATION_V2_KEY) === "1";
  } catch {
    return true; // if storage is unreadable, don't attempt
  }
}

function markMigratedV2(): void {
  try {
    localStorage.setItem(MIGRATION_V2_KEY, "1");
  } catch {
    // silent — worst case it retries next visit, which is harmless
  }
}

/* ── V3 MIGRATION ──────────────────────────────────────────────────────────
 *
 * V3 recalculates cached charts after the prediction-engine hardening:
 *
 *   - corrected house systems (Placidus for natal, Whole Sign for predictive)
 *   - exact transit timing (real UT binary search)
 *   - exact angle timing (with precise dates)
 *   - numeric predictive longitudes (progressions, solar arcs)
 *   - updated advanced calculations (dignities, eclipses, dispositors)
 *   - corrected applying/separating logic
 *
 * Old cached calculation objects must not continue feeding the new reading
 * engine, or they will produce inconsistent results.
 *
 * Safety contract: same as V2 — runs once, validates inputs, safe on failure.
 */

const MIGRATION_V3_KEY = "dfp_chart_migrated_v3";

function hasMigratedV3(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(MIGRATION_V3_KEY) === "1";
  } catch {
    return true;
  }
}

function markMigratedV3(): void {
  try {
    localStorage.setItem(MIGRATION_V3_KEY, "1");
  } catch {
    // silent
  }
}

/** Validate that a stored chart has everything needed to recalc safely. */
function chartInputsAreValid(chart: StoredChart | null): chart is StoredChart {
  if (!chart) return false;

  if (typeof chart.birthDate !== "string" || chart.birthDate.trim() === "") return false;
  if (typeof chart.birthTime !== "string" || chart.birthTime.trim() === "") return false;

  if (typeof chart.timezone !== "string" || chart.timezone.trim() === "") return false;

  if (typeof chart.lat !== "number" || !Number.isFinite(chart.lat)) return false;
  if (typeof chart.lng !== "number" || !Number.isFinite(chart.lng)) return false;

  // null-island guard: reject only if BOTH are zero
  if (chart.lat === 0 && chart.lng === 0) return false;

  return true;
}

/**
 * Fire-and-forget. Call once on app mount. Resolves to true if it
 * performed a migration, false if it skipped (already done, no chart,
 * invalid inputs) or failed. Never throws.
 */
export async function migrateChartV2(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (hasMigratedV2()) return false;

  const chart = loadChart();

  // No chart to migrate — mark done so we never re-check. New users will
  // calculate fresh under the fixed code anyway.
  if (!chart) {
    markMigratedV2();
    return false;
  }

  // Incomplete/malformed inputs — DO NOT recalc, DO NOT set the flag.
  // Leave the old chart exactly as-is; retry on a future visit.
  if (!chartInputsAreValid(chart)) {
    return false;
  }

  try {
    const response = await fetch("/api/chart-calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        birthDate: chart.birthDate,
        birthTime: chart.birthTime,
        birthPlace: chart.birthPlace,
        lat: chart.lat,
        lng: chart.lng,
        timezone: chart.timezone,
        // preserve Solar Return current-location inputs if present
        ...(typeof chart.currentLat === "number" && typeof chart.currentLng === "number"
          ? { currentLat: chart.currentLat, currentLng: chart.currentLng }
          : {}),
      }),
    });

    const data = (await response.json()) as ChartCalculateResponse;

    // Only overwrite on a genuine success. Anything else → leave old chart,
    // don't set the flag, retry later.
    if (!response.ok || !data.success) return false;

    saveChart({
      birthDate: chart.birthDate,
      birthTime: chart.birthTime,
      birthPlace: chart.birthPlace,
      lat: chart.lat,
      lng: chart.lng,
      timezone: chart.timezone,
      // Current location fields — required by StoredChart
      currentLat: chart.currentLat ?? undefined,
      currentLng: chart.currentLng ?? undefined,
      currentPlace: chart.currentPlace ?? "",
      currentTimezone: chart.currentTimezone ?? "",
      chartData: data,
    });

    markMigratedV2();
    return true;
  } catch {
    // Network/parse failure — safe to retry next visit.
    return false;
  }
}

/**
 * V3 migration — recalculates cached charts after the prediction-engine hardening.
 *
 * Call this once on app mount, after V2 migration (or in parallel).
 * Resolves to true if it performed a migration, false otherwise.
 * Never throws.
 */
export async function migrateChartV3(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (hasMigratedV3()) return false;

  const chart = loadChart();

  // No chart to migrate — mark done so we never re-check.
  if (!chart) {
    markMigratedV3();
    return false;
  }

  // Incomplete/malformed inputs — DO NOT recalc, DO NOT set the flag.
  if (!chartInputsAreValid(chart)) {
    return false;
  }

  try {
    const response = await fetch("/api/chart-calculate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        birthDate: chart.birthDate,
        birthTime: chart.birthTime,
        birthPlace: chart.birthPlace,
        lat: chart.lat,
        lng: chart.lng,
        timezone: chart.timezone,
        ...(typeof chart.currentLat === "number" && typeof chart.currentLng === "number"
          ? { currentLat: chart.currentLat, currentLng: chart.currentLng }
          : {}),
      }),
    });

    const data = (await response.json()) as ChartCalculateResponse;

    if (!response.ok || !data.success) return false;

    saveChart({
      birthDate: chart.birthDate,
      birthTime: chart.birthTime,
      birthPlace: chart.birthPlace,
      lat: chart.lat,
      lng: chart.lng,
      timezone: chart.timezone,
      currentLat: chart.currentLat ?? undefined,
      currentLng: chart.currentLng ?? undefined,
      currentPlace: chart.currentPlace ?? "",
      currentTimezone: chart.currentTimezone ?? "",
      chartData: data,
    });

    markMigratedV3();
    return true;
  } catch {
    return false;
  }
}

/**
 * Run both migrations in sequence. Call once on app mount.
 */
export async function migrateChart(): Promise<void> {
  await migrateChartV2();
  await migrateChartV3();
}