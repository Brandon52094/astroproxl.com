import type { Metadata } from "next";
import FriendDoor from "@/app/components/FriendDoor";
import { nameFor } from "@/lib/friends";

interface Props { params: Promise<{ link: string }> }

/** A friend's chart, from the link they shared. The code is asked for here, and checked in app/api/friends/chart. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = await nameFor((await params).link).catch(() => null); // what a text message shows for the link
  const title = name ? `${name}’s birth chart` : "AstroPro XL", description = "Open it on AstroPro XL with the code they gave you.";
  return { title, description, openGraph: { title, description, siteName: "AstroPro XL", type: "website" }, robots: { index: false, follow: false } };
}

export default async function Page({ params }: Props) {
  return <FriendDoor link={(await params).link} />;
}
