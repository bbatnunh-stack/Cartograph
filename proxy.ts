import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// /preview draws a checked-in parse of a public repository, so it needs no account.
const isPublicRoute = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)", "/preview"]);

export default clerkMiddleware(async (auth, request) => {
  if (!isPublicRoute(request)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
