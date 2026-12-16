import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/storage/supabase-server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "dsarpilot",
    storage: isSupabaseConfigured() ? "supabase" : "local-fallback",
    timestamp: new Date().toISOString(),
  });
}
