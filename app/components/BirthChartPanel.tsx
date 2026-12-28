"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { loadChart, saveChart, isSkyFresh, readerTimeZone } from "@/lib/chartStore";
import ChartScenes, { type ChartScenesProps, type ScenePlacement } from "./ChartScenes";
import FriendChart, { type FriendSees } from "./FriendChart";

/**
 * BIRTH CHART — its own panel in PagerContainer.
 *
 *   The page itself (placements, the wheel, Today's Sky) is in ChartScenes.tsx.
 *   This file loads the reader's chart and keeps today's transits fresh.
 *
 *   Share sends the reader's private link (AstroFriends.tsx).
 *   The sky behind it all, and how dark it gets here (40%), belong to PagerContainer.
 */

interface UserStatus {
  credits: number;
  isSubscribed: boolean;
  readingsCompleted: number;
  onCooldown: boolean;
  cooldownExpiresAt: string | null;
  canBypass: boolean;
}

interface BirthChartPanelProps {
  userStatus?: UserStatus | null;
  /** True while this panel is the one on screen. */
  isActive?: boolean;
  /** Replaces what the share button does. Without it, it sends the reader's private link (AstroFriends.tsx). */
  onShare?: () => void;
}

interface NatalPlacement { name: string; sign: string; degree: string; house?: number; isRetrograde?: boolean }
interface UpgradeChartPoint { name: string; sign: string; degree: string; house: string; isRetrograde?: boolean }
interface ChartData {
  tropical?: { planets?: NatalPlacement[] };
  upgradeChartPoints?: UpgradeChartPoint[];
}

const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
/** Every placement gets a house. When the chart data leaves one out, count whole-sign houses from the
 *  Rising sign (the same system the wheel draws). The Ascendant is the 1st; the Midheaven has none. */
function withHouses(list: NatalPlacement[]): NatalPlacement[] {
  const ascSign = SIGNS.indexOf(list.find((p) => p.name === "Ascendant" || p.name === "Rising")?.sign ?? "");
  if (ascSign < 0) return list;
  return list.map((p) => {
    if (p.house || p.name === "MC" || p.name === "Midheaven") return p;
    const i = SIGNS.indexOf(p.sign);
    return i < 0 ? p : { ...p, house: ((i - ascSign + 12) % 12) + 1 };
  });
}

const PLANETS = ["Sun", "Moon", "Mercury", "Venus", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
/** The points shown at the top of Placements, and the other names a chart may give them. */
const POINTS: Record<string, string[]> = { "North Node": ["True Node", "Mean Node", "True North Node"], "Part of Fortune": ["Fortune", "Lot of Fortune"], Vertex: [], Chiron: [], Lilith: ["Black Moon Lilith", "Mean Lilith"] };
function parseDegree(value?: string): number | null {
  if (!value) return null;
  const parts = value.match(/\d+(?:\.\d+)?/g);
  if (!parts) return null;
  return parseFloat(parts[0]) + (parts[1] && /°/.test(value) ? parseFloat(parts[1]) / 60 : 0);
}
function toLongitude(sign?: string, degree?: string): number | null {
  const i = sign ? SIGNS.indexOf(sign) : -1;
  const d = parseDegree(degree);
  return i < 0 || d === null ? null : i * 30 + d;
}

/* ── The chart, worked out once from the data ── */
interface Chart {
  find: (n: string) => NatalPlacement | undefined;
  lonOf: (n: string) => number | null;
}
function readChart(natal: NatalPlacement[]): Chart {
  const find = (n: string) => natal.find((p) => p.name === n || (n === "MC" && p.name === "Midheaven") || (n === "Ascendant" && p.name === "Rising"));
  const lonOf = (n: string) => { const p = find(n); return p ? toLongitude(p.sign, p.degree) : null; };
  return { find, lonOf };
}

/* ── Panel ──────────────────────────────────────────────────────────── */
export default function BirthChartPanel({ isActive = true, onShare }: BirthChartPanelProps) {
  const [natal, setNatal] = useState<NatalPlacement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [birth, setBirth] = useState<ChartScenesProps["birth"]>();
  const [timed, setTimed] = useState(true); // false when the birth time isn't known
  /* A friend's chart, open over the reader's own. It closes when they leave the tab. */
  const [friend, setFriend] = useState<FriendSees | null>(null);
  const openFriend = useCallback((link: string) => {
    void fetch(`/api/friends/chart?link=${encodeURIComponent(link)}`).then((r) => r.json()).then((d: { chart?: FriendSees }) => { if (d.chart) setFriend(d.chart); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (isActive) return;
    const id = window.setTimeout(() => setFriend(null), 700);
    return () => window.clearTimeout(id);
  }, [isActive]);

  /* Load the chart (retry briefly while it is being calculated). */
  useEffect(() => {
    let cancelled = false;
    const tryLoad = () => {
      const chart = loadChart();
      if (!chart?.chartData) return false;
      const data = chart.chartData as unknown as ChartData;
      const upgrade = data.upgradeChartPoints ?? [];
      // The server marks a planet that was retrograde at birth inside its degree: 7°21' Rx
      const place = (p: NatalPlacement | UpgradeChartPoint): NatalPlacement => ({ name: p.name, sign: p.sign, degree: p.degree.replace(/\s*Rx$/i, ""), house: p.house ? Number(p.house) : undefined, isRetrograde: p.isRetrograde || /Rx$/i.test(p.degree) });
      setNatal(withHouses((upgrade.length ? upgrade : data.tropical?.planets ?? []).map(place)));
      setTimed(chart.birthTime !== "");
      setBirth({ date: chart.birthDate ?? "", time: chart.birthTime ?? "", place: chart.birthPlace ?? "" });
      setIsLoading(false);
      return true;
    };
    if (tryLoad()) return;
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      if (cancelled || tryLoad() || attempts > 20) {
        clearInterval(interval);
        if (attempts > 20) setIsLoading(false);
      }
    }, 250);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  /* Keep today's transits fresh: saving tells Today's Sky to read them again. */
  useEffect(() => {
    let cancelled = false;
    const refreshSky = async () => {
      const chart = loadChart();
      if (!chart?.chartData) return;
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
            readerTimeZone: readerTimeZone(), // so dates are the reader's own calendar days
            ...(typeof chart.currentLat === "number" && typeof chart.currentLng === "number"
              ? { currentLat: chart.currentLat, currentLng: chart.currentLng }
              : {}),
          }),
        });
        const freshData = await response.json();
        if (!response.ok || !freshData?.success || cancelled) return;
        saveChart({
          birthDate: chart.birthDate,
          birthTime: chart.birthTime,
          birthPlace: chart.birthPlace,
          lat: chart.lat,
          lng: chart.lng,
          timezone: chart.timezone,
          currentLat: chart.currentLat,
          currentLng: chart.currentLng,
          currentPlace: chart.currentPlace ?? "",
          currentTimezone: chart.currentTimezone ?? "",
          chartData: freshData,
        });
      } catch (error) {
        console.error("Failed to refresh today's transits", error);
      }
    };
    if (!isSkyFresh()) void refreshSky();
    const onVisible = () => { if (document.visibilityState === "visible" && !isSkyFresh()) void refreshSky(); };
    const onFocus = () => { if (!isSkyFresh()) void refreshSky(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  /* ── What the pages draw ── */
  const chart = useMemo(() => readChart(natal), [natal]);
  const planets = useMemo<ScenePlacement[]>(() => PLANETS.flatMap((name) => {
    const lon = chart.lonOf(name);
    return lon === null ? [] : [{ name, lon, rx: !!chart.find(name)?.isRetrograde }];
  }), [chart]);
  const asc = timed ? chart.lonOf("Ascendant") : null, mc = timed ? chart.lonOf("MC") : null;
  const points = useMemo(() => Object.fromEntries(Object.entries(POINTS).flatMap(([name, also]) => {
    const found = [name, ...also].map((n) => chart.lonOf(n)).find((l) => l !== null);
    return found === undefined || found === null ? [] : [[name, found]];
  })) as Record<string, number>, [chart]);

  return (
    <div className="bc">
      <style jsx global>{`
        .bc { position: relative; box-sizing: border-box; width: 100%; height: 100%; overflow: hidden; }
        .bc-quiet { position: absolute; left: 32px; right: 32px; top: 46%; margin: 0; text-align: center; font: italic 500 19px/1.4 var(--font-display), "Cormorant Garamond", Georgia, serif; color: #a9b6d1; }
        .bc-own { position: absolute; inset: 0; transition: opacity .5s; } .bc-own.away { opacity: 0; } .bc-friend { position: absolute; inset: 0; animation: bcIn .7s .15s both; } @keyframes bcIn { from { opacity: 0; } }
      `}</style>
      {isLoading ? <p className="bc-quiet">Casting your chart…</p>
        : !planets.length ? <p className="bc-quiet">Enter your birth details to see your chart.</p>
        : <div className={friend ? "bc-own away" : "bc-own"} inert={!!friend}><ChartScenes planets={planets} asc={asc} mc={mc} birth={birth} points={points} active={isActive} covered={!!friend} onOpenFriend={openFriend} onShare={onShare} /></div>}
      {friend && <div className="bc-friend"><FriendChart chart={friend} active={isActive} tabs back="Friends" onBack={() => setFriend(null)} /></div>}
    </div>
  );
}
