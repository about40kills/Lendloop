import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

/**
 * Optimistic route protection (Next.js 16 "proxy", formerly middleware).
 * This only redirects anonymous visitors to sign-in. Real authorization —
 * ownership and admin role — is enforced inside every Convex function.
 */
const isProtectedRoute = createRouteMatcher(["/dashboard(.*)", "/admin(.*)"]);

export default clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
