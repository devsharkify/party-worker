import type { FastifyInstance } from "fastify";

const MB = 1024 * 1024;

/**
 * Routes that legitimately receive large JSON bodies (base64 images/videos and
 * CSV text). Everything else keeps Fastify's 1 MB default, so a stranger can't
 * make the server buffer big payloads on public routes.
 */
export const LARGE_BODY_ROUTES: Record<string, number> = {
  "/users/me/photo": 8 * MB,
  "/feed/:creativeId/render": 25 * MB,
  "/voters/import": 12 * MB,
  "/org/members/import": 5 * MB,
};

/** A request that forgot its body is checked like an empty one and refused politely, not with a server error. */
export function applyEmptyBody(fastify: FastifyInstance): void {
  fastify.addHook("preHandler", (request, _reply, done) => {
    if (request.method !== "GET" && !request.isMultipart?.() && request.body == null) request.body = {};
    done();
  });
}

/** Must run before Nest registers its routes (i.e. right after create()). */
export function applyBodyLimits(fastify: FastifyInstance): void {
  fastify.addHook("onRoute", (route) => {
    const limit = LARGE_BODY_ROUTES[route.url];
    if (limit) route.bodyLimit = limit;
  });
}
