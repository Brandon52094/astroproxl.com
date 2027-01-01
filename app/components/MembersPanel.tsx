"use client";

import { useEffect, useState, type ComponentType } from "react";
import ComingSoon from "./ComingSoon";

/**
 * MEMBERS — the door. The server says who can come in (app/api/members/route.ts); everyone else sees Coming Soon.
 * What's inside (MembersRoom.tsx, with its maps and cities) is only downloaded for someone who can open it.
 */
type Room = ComponentType<{ isActive?: boolean }>;
export default function MembersPanel({ isActive = true }: { isActive?: boolean }) {
  const [room, setRoom] = useState<{ it: Room } | null>(null), [shut, setShut] = useState(false);
  useEffect(() => {
    if (!isActive || room) return;
    let live = true;
    void (async () => {
      const r = await fetch("/api/members", { cache: "no-store" }), d = (await r.json()) as { open?: boolean };
      if (!r.ok || d.open !== true) { if (live) setShut(true); return; }
      const { default: it } = await import("./MembersRoom");
      if (live) setRoom({ it });
    })().catch(() => { if (live) setShut(true); }); // no connection: closed for now, and it asks again next time
    return () => { live = false; };
  }, [isActive, room]);
  if (room) return <room.it isActive={isActive} />;
  return shut ? <ComingSoon on={isActive} /> : null;
}
