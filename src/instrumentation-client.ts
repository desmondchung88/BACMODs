import { initBotId } from "botid/client/core";

if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) {
  initBotId({ protect: [{ path: "/auth/attempt", method: "POST" }] });
}
