import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { SocketGateway } from "../src/infrastructure/realtime/socket-gateway.js";
import type { AuthService } from "../src/application/use-cases/auth-service.js";

test("polling accepts same-origin referrers while rejecting foreign or missing origins", async (t) => {
  const server = createServer();
  const gateway = new SocketGateway();
  gateway.attach(server, {
    async authenticate() { throw new Error("No authenticated session"); },
  } as unknown as AuthService, "https://frontend.example");
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => gateway.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/socket.io/?EIO=4&transport=polling`;
  const cases: { headers: Record<string, string>; status: number }[] = [
    { headers: { Origin: "https://frontend.example" }, status: 200 },
    { headers: { Referer: "https://frontend.example/queue" }, status: 200 },
    { headers: { Origin: "https://foreign.example", Referer: "https://frontend.example/queue" }, status: 403 },
    { headers: { Referer: "https://frontend.example.foreign.example/queue" }, status: 403 },
    { headers: { Referer: "not-a-url" }, status: 403 },
    { headers: {}, status: 403 },
  ];
  for (const { headers, status } of cases) {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    const packet = await response.text();
    assert.equal(response.status, status, JSON.stringify(headers));
    if (status === 200) assert.ok(packet.startsWith("0{"));
  }
});
