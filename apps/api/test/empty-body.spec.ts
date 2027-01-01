import fastifyMultipart from "@fastify/multipart";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { AllExceptionsFilter } from "../src/common/prisma-exception.filter";
import { applyEmptyBody } from "../src/config/body-limits";

describe("a request that forgot its body", () => {
  it("is checked like an empty one", async () => {
    const app = Fastify();
    applyEmptyBody(app);
    app.post("/x", async (request) => ({ got: request.body }));
    const send = (payload?: string) => app.inject({ method: "POST", url: "/x", payload, headers: payload ? { "content-type": "application/json" } : {} });
    expect((await send()).json()).toEqual({ got: {} });
    expect((await send("null")).json()).toEqual({ got: {} });
    expect((await send('{"a":1}')).json()).toEqual({ got: { a: 1 } });
    await app.close();
  });

  it("gets a clear refusal, not a server error, when the file is missing", async () => {
    const app = Fastify();
    await app.register(fastifyMultipart);
    let caught: unknown;
    app.post("/upload", async (request) => request.file().catch((e: unknown) => { caught = e; return {}; }));
    await app.inject({ method: "POST", url: "/upload", payload: {} });
    await app.close();

    const reply = { status: vi.fn().mockReturnThis(), send: vi.fn() };
    new AllExceptionsFilter().catch(caught, { switchToHttp: () => ({ getResponse: () => reply, getRequest: () => ({}) }) } as never);
    expect(reply.status).toHaveBeenCalledWith(406);
  });
});
