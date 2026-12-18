import { NextRequest, NextResponse } from "next/server";
import { applicationOrigin } from "./services/request-origin";

const publicAuth = new Set(["login", "register", "forgot", "reset", "logout"]);
const privatePages = /^\/(recommended|applications|resumes|profile|settings|cover-letters|audit|portals|portal-import)(\/|$)/;

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const workspaceAction = path.startsWith("/api/workspace/") ? path.slice("/api/workspace/".length) : null;
  const browserApi = workspaceAction !== null || /^\/api\/(applications|portals|composio|matches|job-details)(\/|$)/.test(path);
  // Token-authenticated engine registration and cron endpoints retain their own authentication.
  if (browserApi && !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      request.headers.get("origin") !== applicationOrigin(request)) {
    return new NextResponse("Request origin is not allowed.", { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const privateApi = /^\/api\/(applications|portals|composio|matches|job-details)(\/|$)/.test(path) ||
    /^\/api\/ai\/(status|tasks)(\/|$)/.test(path) ||
    (workspaceAction !== null && !publicAuth.has(workspaceAction));
  const privatePage = path === "/" || privatePages.test(path);
  if (privateApi || privatePage) {
    // This is only a cheap precheck. Handlers still verify the session against MongoDB
    // and scope all document queries to the authenticated user.
    const token = request.cookies.get("nextrole_session")?.value;
    if (!token || !/^[\w-]{43}$/.test(token)) {
      if (privateApi) return new NextResponse(null, { status: 401, headers: { "Cache-Control": "no-store" } });
      const redirect = NextResponse.redirect(new URL("/login", applicationOrigin(request)));
      redirect.headers.set("Cache-Control", "private, no-store");
      return redirect;
    }
  }
  const response = NextResponse.next();
  if (privateApi || privatePage || path === "/" || /^\/(login|register|forgot|reset)$/.test(path)) {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|webp|svg|css|js|woff2?)$).*)"],
};
