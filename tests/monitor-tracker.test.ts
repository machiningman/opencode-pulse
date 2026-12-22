import { deepEqual, equal } from "node:assert/strict";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import { test } from "node:test";
import { Service } from "@opencode/client/service";
import { monitor, markRead } from "../src/monitor.ts";

test("dismiss acknowledges only the displayed root idle time and verifies it", async (t) => {
  let idle = 100,
    viewed = 0,
    fail = true;
  const writes: unknown[] = [];
  const server = createServer(async (req, res) => {
    if (req.url === "/api/session/root/view" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      writes.push(JSON.parse(body));
      if (fail) return res.writeHead(503).end();
      viewed = JSON.parse(body).idle;
      return res.writeHead(204).end();
    }
    if (req.url !== "/api/session/root" || req.method !== "GET")
      return res.writeHead(404).end();
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(
        JSON.stringify({
          data: { id: "root", time: { idle, viewed, busy: 10 } },
        }),
      );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as { port: number };
  t.mock.method(Service, "discover", async () => ({
    url: `http://127.0.0.1:${port}`,
  }));
  equal(await markRead("root", 90), false);
  equal(writes.length, 0);
  equal(await markRead("root", 100), false);
  fail = false;
  equal(await markRead("root", 100), true);
  equal(await markRead("root", 100), true);
  deepEqual(writes, [{ idle: 100 }, { idle: 100 }]);
});
import type { Snapshot } from "../src/types.ts";

test(
  "restores unread roots across pages and removes them on the TUI view event without writes",
  { timeout: 5000 },
  async (t) => {
    const idle = Date.now() - 86400000;
    const session = {
      id: "root",
      title: "Old completion",
      projectID: "p",
      location: { directory: "C:\\example" },
      time: { created: idle - 1000, updated: idle, busy: idle - 500, idle },
      outcome: "succeeded",
    };
    let stream: ServerResponse | undefined;
    const requests: string[] = [];
    const server = createServer((req, res) => {
      const url = new URL(req.url!, "http://localhost");
      requests.push(req.method!);
      if (url.pathname === "/api/event") {
        stream = res;
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(
          'data: {"id":"connected","type":"server.connected","data":{}}\n\n',
        );
        return;
      }
      const send = (body: unknown) =>
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(body));
      if (url.pathname === "/api/session") {
        if (url.searchParams.get("cursor") === "more")
          send({ data: [session], cursor: {} });
        else
          send({
            data: [
              {
                ...session,
                id: "read",
                time: { ...session.time, viewed: idle },
              },
            ],
            cursor: { next: "more" },
          });
      } else if (url.pathname === "/api/session/active") send({ data: {} });
      else if (url.pathname === "/api/project") send([]);
      else send({ data: [] });
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    t.mock.method(Service, "discover", async () => ({
      url: `http://127.0.0.1:${port}`,
    }));
    const cleared = Promise.withResolvers<void>();
    const snapshots: Snapshot[] = [];
    const stop = monitor((snapshot) => {
      if (!snapshot.connected) return;
      snapshots.push(snapshot);
      if (snapshots.length === 1) {
        stream?.write(
          `data: ${JSON.stringify({ id: "view", type: "session.viewed", created: Date.now(), data: { sessionID: "root", idle } })}\n\n`,
        );
      } else if (!snapshot.roots.length) cleared.resolve();
    });
    t.after(() => {
      stop();
      server.closeAllConnections();
      server.close();
    });
    await cleared.promise;
    deepEqual(
      snapshots[0].roots.map((r) => r.id),
      ["root"],
    );
    equal(
      requests.every((method) => method === "GET"),
      true,
    );
  },
);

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
        case "/api/experimental/job":
          if (request.url?.includes("kind=shell"))
            response.writeHead(503).end();
          else send({ data: [] });
          break;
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

test(
  "discovers idle shell owners and ancestors, resyncs generations, and waits for automatic resume",
  { timeout: 8_000 },
  async (t) => {
    const start = Date.now() - 180_000;
    const job = (id: string, started: number, persistent = false) => ({
      kind: "shell",
      sessionID: "child",
      id,
      shellID: id,
      command: "sh /private/rebuild.sh --secret value",
      status: "running",
      time: { started },
      persistent,
    });
    const old = job("build", start + 5);
    const persistent = job("service", start + 6, true);
    let jobs = [old, persistent];
    let stream: ServerResponse | undefined;
    let reconnecting = false;
    let terminal = false;
    let resumed = false;
    let busy: number | undefined;
    let idle = start + 10;
    let oldIdle = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finished = Promise.withResolvers<Snapshot>();
    const seen: Snapshot[] = [];
    const queried: string[] = [];
    const server = createServer((req, res) => {
      const url = new URL(req.url!, "http://127.0.0.1");
      const send = (value: unknown) =>
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(value));
      switch (url.pathname) {
        case "/api/event":
          stream = res;
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          res.write(
            'data: {"id":"connected","type":"server.connected","data":{}}\n\n',
          );
          break;
        case "/api/experimental/job":
          queried.push(url.searchParams.get("kind") ?? "");
          send({ data: url.searchParams.get("kind") === "shell" ? jobs : [] });
          break;
        case "/api/session/active":
          send({
            data: resumed && oldIdle ? { child: { type: "running" } } : {},
          });
          break;
        case "/api/session/root":
        case "/api/session/child": {
          const child = url.pathname.endsWith("/child");
          send({
            data: {
              id: child ? "child" : "root",
              parentID: child ? "root" : undefined,
              projectID: "p",
              title: child ? "Child session" : "Idle ancestor",
              location: { directory: "C:\\work\\project" },
              outcome: "succeeded",
              time: {
                created: start,
                updated: child ? idle : start + 10,
                busy: child ? (busy ?? start) : start,
                idle: child ? idle : start + 10,
              },
            },
          });
          break;
        }
        case "/api/project":
          send([]);
          break;
        default:
          send({ data: [] });
      }
    });
    t.after(() => {
      clearTimeout(timer);
      server.closeAllConnections();
      server.close();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const { port } = server.address() as { port: number };
    const discovery = t.mock.method(Service, "discover", async () => ({
      url: `http://127.0.0.1:${port}`,
    }));
    const write = (type: string, created: number, data: object) =>
      stream?.write(
        `data: ${JSON.stringify({ id: type, type, created, data })}\n\n`,
      );
    // Allow fake SSE and polling to race as in production; no actual jobs run.
    const stop = monitor((snapshot) => {
      seen.push(snapshot);
      const [root] = snapshot.roots;
      if (!snapshot.connected || root?.id !== "root") return;
      const [child] = root.children;
      if (!reconnecting && child?.status === "background") {
        reconnecting = true;
        jobs = [job("build", Date.now()), persistent];
        stream?.end();
      } else if (
        !terminal &&
        child?.background?.[0].start === jobs[0].time.started
      ) {
        terminal = true;
        const ended = Date.now();
        const completed = {
          ...jobs[0],
          status: "completed",
          time: { ...jobs[0].time, completed: ended },
        };
        jobs = [persistent];
        write("experimental.job.updated", ended, { info: completed });
        timer = setTimeout(() => {
          busy = Date.now();
          resumed = true;
          write("session.execution.started", busy, { sessionID: "child" });
          timer = setTimeout(() => {
            oldIdle = false;
            idle = Date.now();
            write("session.execution.succeeded", idle, { sessionID: "child" });
          }, 180);
        }, 300);
      }
      if (root.status === "finished") finished.resolve(snapshot);
    });
    t.after(stop);
    const result = await finished.promise;
    const root = result.roots[0];
    equal(discovery.mock.callCount(), 2);
    equal(queried.includes("shell"), true);
    equal(root.end, idle);
    equal(root.children[0].end, idle);
    equal(resumed && !oldIdle, true);
    equal(
      seen.some(
        ({ connected, roots }) => !connected && roots[0]?.end === undefined,
      ),
      true,
    );
    equal(
      seen.some(
        ({ connected, roots }) =>
          connected && roots[0]?.children[0]?.status === "working",
      ),
      true,
    );
    equal(JSON.stringify(seen).includes("--secret"), false);
  },
);
