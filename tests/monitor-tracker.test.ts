import { deepEqual, equal } from "node:assert/strict";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { test } from "node:test";
import { Service } from "@opencode/client/service";
import { monitor } from "../src/monitor.ts";
import type { Snapshot } from "../src/types.ts";

test(
  "subscribes with official headers, keeps work on stream loss, and resyncs after rediscovery",
  { timeout: 7_000 },
  async (t) => {
    const start = Date.now() - 1000;
    const end = start + 500;
    let stream: ServerResponse | undefined;
    let lost = false;
    let reads = 0;
    let authenticated = true;
    const discovery = t.mock.method(Service, "discover", async () => ({
      url: `http://127.0.0.1:${port}`,
      auth: { type: "basic" as const, username: "test", password: "fixture" },
    }));
    const server = createServer((request, response) => {
      const path = new URL(request.url!, "http://127.0.0.1").pathname;
      authenticated &&=
        request.headers.authorization ===
        `Basic ${Buffer.from("test:fixture").toString("base64")}`;
      if (request.method !== "GET") {
        response.writeHead(405).end();
        return;
      }
      if (path === "/api/event") {
        stream = response;
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.write(
          'data: {"id":"connected","type":"server.connected","data":{}}\n\n',
        );
        return;
      }
      const send = (value: unknown) =>
        response
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(value));
      switch (path) {
        case "/api/session/active":
          reads += 1;
          send({ data: lost ? {} : { root: { type: "running" } } });
          break;
        case "/api/session/root":
          send({
            data: {
              id: "root",
              projectID: "p",
              title: "Current task",
              location: { directory: "C:\\work\\current" },
              outcome: lost ? "succeeded" : undefined,
              time: {
                created: start,
                updated: lost ? end : start,
                busy: start,
                idle: lost ? end : undefined,
              },
            },
          });
          break;
        case "/api/project":
          send([{ id: "p", canonical: "C:\\work\\project" }]);
          break;
        case "/api/session/root/message":
          send({ data: [], cursor: {} });
          break;
        default:
          send({ data: [] });
      }
    });
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    const sequence: [boolean, string | undefined, number | undefined][] = [];
    const finished = Promise.withResolvers<Snapshot>();
    const stop = monitor((snapshot) => {
      if (!snapshot.roots.length) return;
      const [root] = snapshot.roots;
      sequence.push([snapshot.connected, root.status, root.end]);
      if (!lost && snapshot.connected) {
        lost = true;
        stream?.end();
      }
      if (snapshot.connected && root.status === "finished")
        finished.resolve(snapshot);
    });
    t.after(stop);
    const result = await finished.promise;
    equal(result.roots[0].name, "project");
    equal(result.roots[0].start, start);
    equal(authenticated, true);
    equal(reads, 2);
    equal(discovery.mock.callCount(), 2);
    deepEqual(sequence, [
      [true, "working", undefined],
      [false, "unknown", undefined],
      [true, "finished", end],
    ]);
  },
);
