// Evaluated from next.config.ts, so a missing value stops `next dev`, `build`
// and `start` before anything serves. Clerk would otherwise drop into keyless
// mode in dev and look like it works.
function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Set it in .env.local.`);
  }
  return value;
}

required("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
required("CLERK_SECRET_KEY");
required("NEXT_PUBLIC_CLERK_SIGN_IN_URL");
required("NEXT_PUBLIC_CLERK_SIGN_UP_URL");
required("NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL");
required("NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL");

export const env = {
  supabaseUrl: required("NEXT_PUBLIC_SUPABASE_URL"),
  supabasePublishableKey: required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
};
