// FILE: app/api/readings/route.ts
import { NextResponse } from "next/server";
import { handleReading } from "@/lib/reading/handler";

/** A reading may take a few minutes (written, reviewed, then their question answered). In seconds. */
export const maxDuration = 300;

export const POST = handleReading;

export async function GET() {
  return NextResponse.json({
    status: "ok",
    endpoint: "/api/readings",
    method: "POST",
  });
}