import "server-only";
import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

// The Clerk session token goes on every request, which is what lets a policy
// read the organization claim. Passing accessToken also turns off supabase.auth,
// so Clerk stays the only thing that owns a session.
export function createSupabaseClient() {
  return createClient(env.supabaseUrl, env.supabasePublishableKey, {
    accessToken: async () => (await auth()).getToken(),
  });
}
