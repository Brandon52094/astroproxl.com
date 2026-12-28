import type { Metadata } from "next";
import FriendDoor from "@/app/components/FriendDoor";

/** A friend's chart, from the link they shared. The code is asked for here, and checked in app/api/friends/chart. */
export const metadata: Metadata = { title: "AstroPro XL", description: "Someone shared their birth chart with you.", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ link: string }> }) {
  return <FriendDoor link={(await params).link} />;
}
