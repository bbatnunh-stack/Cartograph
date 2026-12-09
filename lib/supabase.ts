import "server-only";
import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import type { Database } from "@/types/database";

// The Clerk session token goes on every request, which is what lets a policy
// read the organization claim. Passing accessToken also turns off supabase.auth,
// so Clerk stays the only thing that owns a session.
//
// auth() is awaited before construction on purpose: the constructor calls
// accessToken() straight away in a detached promise (for Realtime), and if that
// were the first request read, it would happen outside render and prerendering
// would log it as a hanging promise.
export async function createSupabaseClient() {
  const { getToken } = await auth();
  return createClient<Database>(env.supabaseUrl, env.supabasePublishableKey, {
    accessToken: () => getToken(),
  });
}
