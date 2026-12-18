import ClientPage from "./client-page";

// Content renders on the client once Convex auth resolves (see AppShell), so
// there is nothing to prerender or validate for instant navigation here.
export const instant = false;

export default function Page() {
  return <ClientPage />;
}
