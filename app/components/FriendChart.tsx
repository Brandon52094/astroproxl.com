"use client";

import ChartScenes, { type ScenePlacement } from "./ChartScenes";

/** What the server lets this reader see of a friend's chart (lib/friends.ts). Time and place are empty unless they were made a Reader. */
export interface FriendSees {
  name: string;
  planets: ScenePlacement[];
  asc: number | null; mc: number | null;
  birth: { date: string; time: string; place: string };
  points: Record<string, number>;
}

/** A friend's chart: their placements and their wheel. */
export default function FriendChart({ chart, active, tabs, back, onBack }: { chart: FriendSees; active: boolean; tabs: boolean; back: string; onBack: () => void }) {
  return <ChartScenes planets={chart.planets} asc={chart.asc} mc={chart.mc} birth={chart.birth} points={chart.points} active={active} friend={{ name: chart.name, back, onBack, tabs }} />;
}
