import "reflect-metadata";
import "dotenv/config";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import fastifyCookie from "@fastify/cookie";
import fastifyMultipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { AppModule } from "./app.module";
import { UPLOAD_PART_BYTES } from "@pw/shared";
import { loadEnv, isProdLike } from "./config/env";
import { allowedOrigins } from "./config/cors";
import { applyBodyLimits, applyEmptyBody } from "./config/body-limits";
import { AllExceptionsFilter } from "./common/prisma-exception.filter";

async function bootstrap() {
  const env = loadEnv();

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true }),
  );
  applyBodyLimits(app.getHttpAdapter().getInstance());
  applyEmptyBody(app.getHttpAdapter().getInstance());

  // Baseline security headers on every response. Hand-rolled (no helmet dep).
  const isProd = isProdLike(env); // HSTS + secure headers for prod + staging
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook("onSend", (_req, reply, payload, done) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-DNS-Prefetch-Control", "off");
    if (isProd) {
      reply.header(
        "Strict-Transport-Security",
        "max-age=15552000; includeSubDomains",
      );
    }
    done(null, payload);
  });

  await app.register(fastifyCookie as any);
  await app.register(fastifyMultipart as any, {
    limits: { fileSize: 100 * 1024 * 1024 },
  });

  // One part of a video upload (see uploads/). Nothing else accepts raw bytes.
  app.useBodyParser("application/octet-stream", { bodyLimit: UPLOAD_PART_BYTES });

  // Serve dev media (local StorageProvider) at /media/*
  const storageDir = join(process.cwd(), env.STORAGE_LOCAL_DIR);
  mkdirSync(storageDir, { recursive: true });
  await app.register(fastifyStatic as any, {
    root: storageDir,
    prefix: "/media/",
    decorateReply: false,
  });

  app.enableCors({
    origin: allowedOrigins(env),
    credentials: true,
    // @fastify/cors defaults to GET,HEAD,POST — without this, every PATCH and
    // DELETE from the browser fails CORS preflight (profile edit, grievance
    // status, unpublish, deletes).
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "bypass-tunnel-reminder"],
  });

  // The full endpoint map is a development aid; don't publish it in production.
  const docsEnabled = env.NODE_ENV !== "production";
  if (docsEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("myTRS API")
      .setDescription("Creator-factory backend: auth, content, personalization, reach, scoring.")
      .setVersion("0.1.0")
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("docs", app, document);
  }

  const port = env.PORT ?? env.API_PORT;
  app.useGlobalFilters(new AllExceptionsFilter());

  await app.listen({ port, host: "0.0.0.0" });
  // eslint-disable-next-line no-console
  console.log(
    `[api] ready on ${env.API_BASE_URL}${docsEnabled ? ` — OpenAPI at ${env.API_BASE_URL}/docs` : ""}`,
  );
}

void bootstrap();
