import "server-only";
import { auth } from "@clerk/nextjs/server";

// Reads only the session token. The name is a custom claim because the default
// token carries just the id, and fetching it from Clerk would be a runtime call.
export async function getCurrentOrganization() {
  const { orgId, sessionClaims } = await auth();
  const name = sessionClaims?.org_name;
  if (!orgId || !name) {
    throw new Error(
      "Session token has no organization. Check org_name in Clerk's session token claims.",
    );
  }
  return { id: orgId, name };
}
