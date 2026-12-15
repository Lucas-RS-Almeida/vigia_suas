import { Server } from "socket.io";
import type { Server as HttpServer } from "node:http";
import cookieParser from "cookie-parser";
import type { AuthService } from "../../application/use-cases/auth-service.js";
import type { Realtime } from "../../application/ports/security.js";
import type { AppointmentReservation } from "@vigia/contracts";

export class SocketGateway implements Realtime {
  private io?: Server;
  attach(server: HttpServer, auth: AuthService, origin: string, waiting?: { boardUnit(key: string): Promise<{ unit: { id: string } }> }) {
    const allowedOrigins = new Set([origin]);
    const configuredOrigin = new URL(origin);
    if (["localhost", "127.0.0.1", "[::1]"].includes(configuredOrigin.hostname)) {
      const port = configuredOrigin.port ? `:${configuredOrigin.port}` : "";
      for (const host of ["localhost", "127.0.0.1", "[::1]"])
        allowedOrigins.add(`${configuredOrigin.protocol}//${host}${port}`);
    }
    this.io = new Server(server, {
      cors: { origin: [...allowedOrigins], credentials: true },
      allowRequest: (request, callback) => {
        // Same-origin polling GETs may omit Origin. Validate Referer instead;
        // an explicit Origin always takes precedence, including a foreign one.
        let requestOrigin = request.headers.origin;
        if (!requestOrigin && request.headers.referer) {
          try { requestOrigin = new URL(request.headers.referer).origin; }
          catch { /* Reject malformed referrers below. */ }
        }
        callback(null, !!requestOrigin && allowedOrigins.has(requestOrigin));
      },
    });
    this.io.use(async (socket, next) => {
      try {
        const parsed: {
          headers: Record<string, string>;
          cookies?: Record<string, string>;
        } = {
          headers: { cookie: socket.request.headers.cookie ?? "" },
        };
        cookieParser()(parsed as never, {} as never, () => {});
        const session = await auth.authenticate(parsed.cookies?.vigia_session);
        socket.data.userId = session.user.id;
        socket.data.token = parsed.cookies?.vigia_session;
        socket.data.sessionId = session.sessionId;
        await socket.join("user:" + session.user.id);
        await socket.join("session:" + session.sessionId);
        next();
      } catch {
        next(new Error("Sessão inválida."));
      }
    });
    this.io.on("connection", (socket) => {
      // Permissions and sessions are checked again for every periodic lease.
      const timer = setInterval(async () => {
        try {
          await auth.authenticate(socket.data.token as string);
        } catch {
          socket.emit("session:expired");
          socket.disconnect(true);
        }
      }, 30000);
      timer.unref();
      socket.on("disconnect", () => clearInterval(timer));
    });
    const display = this.io.of("/waiting");
    display.use(async (socket, next) => {
      try {
        const key = socket.handshake.auth?.key;
        if (typeof key !== "string" || !waiting) throw new Error("Painel inválido");
        const { unit } = await waiting.boardUnit(key);
        socket.data.unitId = unit.id;
        socket.data.waitingKey = key;
        await socket.join("unit:" + unit.id);
        next();
      } catch { next(new Error("Painel de espera indisponível.")); }
    });
    display.on("connection", (socket) => {
      const timer = setInterval(async () => {
        try { await waiting!.boardUnit(socket.data.waitingKey as string); }
        catch { socket.emit("panel:unavailable"); socket.disconnect(true); }
      }, 30000);
      timer.unref();
      socket.on("disconnect", () => clearInterval(timer));
    });
  }
  changed(userIds: string[]) {
    for (const id of new Set(userIds))
      this.io?.to("user:" + id).emit("data:changed");
  }
  appointmentCalled(reservation: AppointmentReservation, userIds: string[]) {
    for (const id of new Set(userIds))
      this.io?.to("user:" + id).emit("appointment:called", reservation);
  }
  notificationCreated(notifications: { id: string; userId: string }[]) {
    for (const { id, userId } of notifications)
      this.io?.to("user:" + userId).emit("notification:created", { id });
  }
  unitChanged(unitId: string) {
    this.io?.of("/waiting").to("unit:" + unitId).emit("queue:changed");
  }
  revoke(userIds: string[]) {
    for (const id of new Set(userIds)) {
      this.io?.to("user:" + id).emit("session:expired");
      this.io?.in("user:" + id).disconnectSockets(true);
    }
  }
  endSession(sessionId: string) {
    this.io?.to("session:" + sessionId).emit("session:expired");
    this.io?.in("session:" + sessionId).disconnectSockets(true);
  }
  async close() {
    await this.io?.close();
  }
}
