import type { NextRequest } from "next/server";
import { handleAuth } from "../handle";

export function POST(request: NextRequest) {
  return handleAuth(request, "/auth/attempt");
}
