import Fastify, { type FastifyRequest, type FastifyReply } from "fastify";
import middie from "@fastify/middie";
import rateLimit from "@fastify/rate-limit";
import cookieParser from "cookie-parser";
import cors from "cors";
import { serialize } from "cookie";
import { ZodError, z } from "zod";
import type { Env } from "../../config/env.js";
import type { Store } from "../../application/ports/store.js";
import type { PublicUser } from "@vigia/contracts";
import { AppError, invariant } from "../../domain/errors.js";
import {
  ArgonPasswords,
  JwtTokens,
} from "../../infrastructure/security/adapters.js";
import { AuthService } from "../../application/use-cases/auth-service.js";
import { DirectoryService } from "../../application/use-cases/directory-service.js";
import { CareService } from "../../application/use-cases/care-service.js";
import { ReportService } from "../../application/use-cases/report-service.js";
import { SocketGateway } from "../../infrastructure/realtime/socket-gateway.js";
import { InvitationService } from "../../application/use-cases/invitation-service.js";
import { IbgeLocalities } from "../../infrastructure/localities/ibge-localities.js";
import type { Localities } from "../../application/ports/localities.js";
import { QueueService } from "../../application/use-cases/queue-service.js";

declare module "fastify" {
  interface FastifyRequest {
    actor: PublicUser;
    sessionId: string;
  }
}
interface ParsedRequest {
  cookies?: Record<string, string>;
}
export async function createApp(
  store: Store,
  env: Env,
  gateway = new SocketGateway(),
  localities: Localities = new IbgeLocalities(),
) {
  const app = Fastify({
    logger:
      env.NODE_ENV !== "test"
        ? { redact: ["req.headers.cookie", "req.headers.authorization", "req.url"] }
        : false,
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 100000,
  });
  const passwords = new ArgonPasswords();
  const auth = new AuthService(
    store,
    passwords,
    new JwtTokens(env.JWT_SECRET),
    gateway,
    localities,
  );
  const directory = new DirectoryService(store, passwords, gateway, localities);
  const invitations = new InvitationService(store, env.JWT_SECRET);
  const care = new CareService(store, gateway);
  const queue = new QueueService(store, gateway);
  const reports = new ReportService(store, care);
  const origin = new URL(env.WEB_ORIGIN).origin;
  await app.register(middie);
  app.use(
    cors({
      origin,
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "X-Vigia-Request"],
    }),
  );
  const parseCookies = cookieParser();
  app.use((req, res, next) => parseCookies(req as never, res as never, next));
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  app.decorateRequest("actor");
  app.decorateRequest("sessionId", "");
  app.addHook("onSend", async (_request, reply) => {
    reply
      .header("Cache-Control", "no-store")
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "same-origin");
  });
  app.addHook("preHandler", async (request) => {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
    invariant(
      request.headers.origin === origin &&
        request.headers["x-vigia-request"] === "1",
      403,
      "Origem de requisição inválida.",
    );
  });
  const authenticated = async (request: FastifyRequest) => {
    const parsed = request.raw as typeof request.raw & ParsedRequest;
    const session = await auth.authenticate(parsed.cookies?.vigia_session);
    request.actor = session.user;
    request.sessionId = session.sessionId;
  };
  const idOf = (request: FastifyRequest) =>
    z.object({ id: z.uuid() }).parse(request.params).id;
  const cookieOptions = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE ?? "lax",
    path: "/api",
  };
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError)
      return reply
        .status(400)
        .send({ message: error.issues[0]?.message ?? "Dados inválidos." });
    if (error instanceof AppError)
      return reply
        .status(error.status)
        .send({ message: (error as Error).message });
    const pgError = error as {
      code?: string;
      cause?: { code?: string };
      statusCode?: number;
    };
    const code = pgError.cause?.code ?? pgError.code;
    if (code === "23505")
      return reply
        .status(409)
        .send({
          message:
            "Este registro já existe. Atualize a página e tente novamente.",
        });
    if (code === "23503" || code === "23514")
      return reply
        .status(400)
        .send({ message: "Há um vínculo inválido neste cadastro." });
    if (pgError.statusCode && pgError.statusCode < 500)
      return reply
        .status(pgError.statusCode)
        .send({ message: (error as Error).message });
    request.log.error({ err: error }, "Falha na requisição");
    return reply
      .status(500)
      .send({ message: "Não foi possível concluir. Tente novamente." });
  });
  app.get("/api/health", async () => ({ status: "ok" }));
  app.get("/api/waiting/:key", async (request, reply) => {
    reply.header("Referrer-Policy", "no-referrer");
    return queue.board(z.object({ key: z.string().max(128) }).parse(request.params).key);
  });
  app.get("/api/locations/states", () => localities.states());
  app.get("/api/locations/states/:state/municipalities", (request) =>
    localities.municipalities(z.object({ state: z.string().regex(/^[A-Z]{2}$/) }).parse(request.params).state));
  app.get("/api/auth/invitations/:token", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, (request) =>
    invitations.details(z.object({ token: z.string().max(128) }).parse(request.params).token));
  app.post(
    "/api/auth/register",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => reply.code(201).send(await auth.register(request.body)),
  );
  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const result = await auth.login(request.body);
      reply.header(
        "Set-Cookie",
        serialize("vigia_session", result.token, {
          ...cookieOptions,
          path: "/",
          maxAge: result.maxAge,
        }),
      );
      return { user: result.user };
    },
  );
  app.get("/api/auth/me", { preHandler: authenticated }, async (request) => ({
    user: request.actor,
  }));
  app.post(
    "/api/auth/logout",
    { preHandler: authenticated },
    async (request, reply) => {
      await auth.logout(request.sessionId, request.actor.id);
      reply.header(
        "Set-Cookie",
        serialize("vigia_session", "", {
          ...cookieOptions,
          path: "/",
          maxAge: 0,
        }),
      );
      return { ok: true };
    },
  );
  await app.register(
    async (protectedApp) => {
      protectedApp.addHook("preHandler", authenticated);
      protectedApp.post("/auth/delete-account", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request, reply) => {
        await auth.deleteAccount(request.actor, request.sessionId, request.body);
        reply.header("Set-Cookie", serialize("vigia_session", "", { ...cookieOptions, path: "/", maxAge: 0 }));
        return { ok: true };
      });
      protectedApp.patch("/auth/profile", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => ({ user: await auth.updateProfile(request.actor, request.sessionId, request.body) }));
      protectedApp.patch("/auth/password", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
        await auth.changePassword(request.actor, request.sessionId, request.body);
        return { ok: true };
      });
      protectedApp.post("/units/:id/waiting-link", (request) => queue.link(request.actor, idOf(request)));
      protectedApp.post("/units/:id/waiting-link/rotate", (request) => queue.link(request.actor, idOf(request), true));
      protectedApp.post("/appointments/:id/call", (request) => queue.call(request.actor, idOf(request), request.body));
      protectedApp.post("/appointments/:id/no-show", (request) => queue.noShow(request.actor, idOf(request), request.body));
      protectedApp.post("/services/:id/call-next", (request) => queue.callNext(request.actor, idOf(request), request.body));
      protectedApp.post("/queue/call-next", (request) => queue.callNextForSpecialist(request.actor, request.body));
      protectedApp.get("/queue/calls", (request) => queue.callHistory(request.actor));
      protectedApp.get("/units/:id/specialists", (request) => care.specialists(request.actor, idOf(request)));
      protectedApp.get("/invitations", (request) => invitations.list(request.actor));
      protectedApp.get("/invitations/:id/link", (request) => invitations.link(request.actor, idOf(request)));
      protectedApp.post("/invitations/:id/renew-link", (request) => invitations.renewLink(request.actor, idOf(request)));
      protectedApp.post("/invitations", async (request, reply) =>
        reply.code(201).send(await invitations.create(request.actor, request.body)));
      protectedApp.post("/invitations/:id/revoke", (request) => invitations.revoke(request.actor, idOf(request)));
      protectedApp.get("/catalog", (request) =>
        directory.catalog(request.actor),
      );
      protectedApp.get("/users", (request) => directory.users(request.actor));
      protectedApp.post("/users/:id/access", (request) => {
        const { action } = z.object({ action: z.enum(["delete", "block", "unblock"]), confirmed: z.literal(true) }).strict().parse(request.body);
        return directory.manageUser(request.actor, idOf(request), action);
      });
      protectedApp.post("/users", (request, reply) =>
        directory
          .saveUser(request.actor, request.body)
          .then((user) => reply.code(201).send(user)),
      );
      protectedApp.put("/users/:id", (request) =>
        directory.saveUser(request.actor, request.body, idOf(request)),
      );
      protectedApp.post("/municipalities", (request) =>
        directory.saveMunicipality(request.actor, request.body),
      );
      for (const resource of ["municipalities", "units"] as const) {
        protectedApp.delete(`/${resource}/:id`, (request) => {
          const { confirmation } = z.object({ confirmation: z.literal("EXCLUIR") }).strict().parse(request.body);
          return directory.delete(request.actor, resource, idOf(request), confirmation);
        });
      }
      protectedApp.put("/municipalities/:id", (request) =>
        directory.saveMunicipality(request.actor, request.body, idOf(request)),
      );
      protectedApp.post("/units", (request) =>
        directory.saveUnit(request.actor, request.body),
      );
      protectedApp.put("/units/:id", (request) =>
        directory.saveUnit(request.actor, request.body, idOf(request)),
      );
      protectedApp.post("/services", (request) =>
        directory.saveService(request.actor, request.body),
      );
      protectedApp.put("/services/:id", (request) =>
        directory.saveService(request.actor, request.body, idOf(request)),
      );
      protectedApp.post("/specialties", (request, reply) =>
        directory.saveSpecialty(request.actor, request.body).then((item) => reply.code(201).send(item)),
      );
      protectedApp.put("/specialties/:id", (request) =>
        directory.saveSpecialty(request.actor, request.body, idOf(request)),
      );
      protectedApp.get("/appointments", (request) => care.list(request.actor));
      protectedApp.delete("/appointments/:id", (request) => care.delete(request.actor, idOf(request)));
      protectedApp.post("/appointments", async (request, reply) =>
        reply.code(201).send(await care.create(request.actor, request.body)),
      );
      protectedApp.get("/appointments/:id", (request) =>
        care.detail(request.actor, idOf(request)),
      );
      protectedApp.post("/appointments/:id/start", (request) =>
        care.start(request.actor, idOf(request)),
      );
      protectedApp.post("/appointments/:id/result", (request) =>
        care.finish(request.actor, idOf(request), request.body),
      );
      protectedApp.get("/referrals", (request) =>
        care.referrals(request.actor),
      );
      protectedApp.get("/referrals/:id/history", (request) =>
        care.referralHistory(request.actor, idOf(request)),
      );
      protectedApp.post("/referrals/:id/accept", (request) =>
        care.accept(request.actor, idOf(request)),
      );
      protectedApp.get("/notifications", (request) =>
        care.notifications(request.actor),
      );
      protectedApp.patch("/notifications/read-all", (request) => care.readAllNotifications(request.actor));
      protectedApp.patch("/notifications/:id/read", async (request) => {
        await care.readNotification(request.actor, idOf(request));
        return { ok: true };
      });
      protectedApp.get("/reports", (request) =>
        reports.generate(request.actor, request.query),
      );
    },
    { prefix: "/api" },
  );
  gateway.attach(app.server, auth, origin, queue);
  app.addHook("onClose", async () => {
    await gateway.close();
  });
  return { app, auth, directory, care, reports };
}
