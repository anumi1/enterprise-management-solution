import { withAuth } from "next-auth/middleware"

// Unauthenticated visitors are sent to our login page, not NextAuth's default sign-in page.
export default withAuth({
  pages: { signIn: "/login" },
})

// Everything under these paths requires a signed-in session.
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/cases/:path*",
    "/kb/:path*",
    "/notifications/:path*",
    "/admin/:path*",
    "/demo/:path*",
  ],
}
