/** The planets' own signs, drawn as fine lines on a 24 box, so every phone shows the same ones. */
const ring = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
export const MARKS: Record<string, string> = {
  Sun: `${ring(12, 12, 8)}${ring(12, 12, .7)}`,
  Moon: "M8.5 3.6A9 9 0 1 1 8.5 20.4A10.5 10.5 0 0 0 8.5 3.6Z",
  Mercury: `${ring(12, 10.5, 4.3)}M7.6 2.8a4.5 4.5 0 0 0 8.8 0M12 14.8V22M8.6 18.6h6.8`,
  Venus: `${ring(12, 8.2, 5.2)}M12 13.4V22M8 17.9h8`,
  Mars: `${ring(10, 14, 5.8)}M14.2 9.8 20 4M15 4h5v5`,
  Jupiter: "M6.2 6.6C7 3.6 12.8 2.6 13 7.2c.2 4-3.6 7-7.4 8.4h13M15.8 4.4V21",
  Saturn: "M9 2.8V16M5.8 6.4h7M9 11.6c2.6-3.8 8-2.4 7.4 2-.4 2.6-2.6 3.4-2.4 5.6.1 1.4 1.4 2 2.8 1.2",
  Uranus: `M6.6 3.6v9M17.4 3.6v9M6.6 8.1h10.8M12 4v11.4${ring(12, 18.2, 2.7)}`,
  Neptune: "M5.8 4v3.6a6.2 6.2 0 0 0 12.4 0V4M12 3v19M8.2 18h7.6",
  Pluto: `${ring(12, 6.4, 3.2)}M6 6.8a6 6 0 0 0 12 0M12 12.8V22M8.2 17.8h7.6`,
  Chiron: `${ring(12, 17.4, 4.2)}M12 13.2V2.6M17 3.4 12 8l5 4`,
  "North Node": `M7.3 17.2a7.4 7.4 0 1 1 9.4 0${ring(6.2, 19.2, 2.1)}${ring(17.8, 19.2, 2.1)}`,
};
export default function PlanetMark({ planet }: { planet: string }) {
  return <svg className="pm" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={MARKS[planet]} /></svg>;
}
