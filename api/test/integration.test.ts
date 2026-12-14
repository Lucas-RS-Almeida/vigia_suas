import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { io as socketClient, type Socket } from "socket.io-client";
import type { InjectOptions } from "fastify";
import { v4 as uuid } from "uuid";
import type {
  Appointment,
  PublicUser,
  Unit,
  Service,
  Municipality,
} from "@vigia/contracts";
import {
  DrizzleStore,
  type Database,
} from "../src/infrastructure/repositories/drizzle-store.js";
import { ArgonPasswords } from "../src/infrastructure/security/adapters.js";
import { seedDemo } from "../src/infrastructure/database/seed-demo.js";
import { createApp } from "../src/presentation/http/app.js";
import * as schema from "../src/infrastructure/database/schema.js";
import { SocketGateway } from "../src/infrastructure/realtime/socket-gateway.js";
import { todayInBrazil } from "@vigia/contracts";
const localities = {
  async states() { return [{ id: 26, sigla: "PE", nome: "Pernambuco" }, { id: 25, sigla: "PB", nome: "Paraíba" }]; },
  async municipalities(state: string) { return state === "PE" ? [{ id: 2611606, nome: "Recife" }, { id: 2604106, nome: "Caruaru" }] : [{ id: 2507507, nome: "João Pessoa" }]; },
};

const postgres = new PGlite();
const db = drizzle(postgres, { schema });
const store = new DrizzleStore(db as unknown as Database);
const origin = "http://localhost:5173";
const headers = { origin, "x-vigia-request": "1" };
const password = "Integration-Senha-2026";
function once(socket: Socket, event: string): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error("Tempo esgotado em " + event));
    }, 5000);
    const listener = (...args: unknown[]) => {
      clearTimeout(timer);
      resolve(args);
    };
    socket.once(event, listener);
  });
}
let app: Awaited<ReturnType<typeof createApp>>["app"];
let masterCookie: string;
let adminCookie: string;
let otherCookie: string;
let staffCookie: string;
let receptionistCookie: string;
let destinationCookie: string;
let master: PublicUser;
let admin: PublicUser;
let staff: PublicUser;
let targetStaff: PublicUser;
let municipality: Municipality;
let otherMunicipality: Municipality;
let unit: Unit;
let destinationUnit: Unit;
let service: Service;
let destinationService: Service;
let otherService: Service;
let item: Appointment;

async function request(
  method: InjectOptions["method"],
  url: string,
  cookie: string,
  payload?: unknown,
) {
  return app.inject({
    method,
    url: "/api" + url,
    headers: { ...headers, cookie },
    ...(payload ? { payload: payload as object } : {}),
  });
}
async function login(email: string) {
  const res = await request("POST", "/auth/login", "", {
    email,
    password,
    remember: true,
  });
  assert.equal(res.statusCode, 200, res.body);
  const cookie = res.cookies.find((c) => c.name === "vigia_session");
  assert.ok(cookie);
  return {
    cookie: "vigia_session=" + cookie.value,
    user: res.json().user as PublicUser,
    response: res,
  };
}
async function save<T>(
  kind: string,
  cookie: string,
  payload: object,
): Promise<T> {
  const res = await request("POST", "/" + kind, cookie, payload);
  assert.ok([200, 201].includes(res.statusCode), res.body);
  return res.json() as T;
}
test("registration requires an email-bound single-use invitation and validates IBGE state", async () => {
  const email = "pending-registration@test.local";
  const invitation = await request("POST", "/invitations", masterCookie, { email });
  assert.equal(invitation.statusCode, 201, invitation.body);
  const { token } = invitation.json();
  const payload = { name: "Cadastro por convite", email: email.toUpperCase(), password, token, state: "PE", ibgeCode: "2611606" };
  assert.equal((await request("POST", "/auth/register", "", { ...payload, token: undefined })).statusCode, 400);
  assert.equal((await request("POST", "/auth/register", "", { ...payload, role: "master" })).statusCode, 400);
  assert.equal((await request("POST", "/auth/register", "", { ...payload, email: "outro@test.local" })).statusCode, 400);
  assert.equal((await request("POST", "/auth/register", "", { ...payload, state: "PB" })).statusCode, 400);
  assert.equal((await request("GET", "/auth/invitations/" + token, "")).statusCode, 200);
  const registered = await request("POST", "/auth/register", "", payload);
  assert.equal(registered.statusCode, 201, registered.body);
  assert.equal(registered.cookies.length, 0);
  assert.equal(registered.json().user, undefined);
  const [pending] = await store.find("users", { email });
  assert.ok(pending);
  assert.equal(pending.active, true);
  assert.equal(pending.role, "admin");
  assert.ok(pending.municipalityId);
  assert.equal(pending.adminId, null);
  assert.notEqual(pending.passwordHash, password);
  assert.ok(await new ArgonPasswords().verify(pending.passwordHash, password));
  assert.equal((await request("POST", "/auth/register", "", payload)).statusCode, 410);
  assert.equal((await request("GET", "/auth/invitations/" + token, "")).statusCode, 410);
  const city = await store.get("municipalities", pending.municipalityId!);
  assert.equal(city?.name, "Recife");
  assert.equal(city?.active, false);
  assert.equal((await request("POST", "/auth/login", "", { email, password })).statusCode, 403);
  const listed = await request("GET", "/invitations", masterCookie);
  assert.equal(listed.json()[0].tokenHash, undefined);
  assert.ok(!listed.body.includes(token));
});

test("only master manages invitations; concurrent use, revocation and expiry are enforced", async () => {
  assert.equal((await request("POST", "/invitations", adminCookie, { email: "forbidden@test.local" })).statusCode, 403);
  assert.equal((await request("GET", "/invitations", staffCookie)).statusCode, 403);
  const email = "concurrent-invitation@test.local";
  const created = await request("POST", "/invitations", masterCookie, { email });
  const { token } = created.json();
  const payload = { name: "Concorrência", email, password, token, state: "PE", ibgeCode: "2611606" };
  const responses = await Promise.all([request("POST", "/auth/register", "", payload), request("POST", "/auth/register", "", payload)]);
  assert.deepEqual(responses.map((r) => r.statusCode).sort(), [201, 410]);
  assert.equal((await store.find("users", { email })).length, 1);
  assert.equal((await store.find("municipalities", { ibgeCode: "2611606" })).length, 1);
  for (const kind of ["revoked", "expired"]) {
    const invite = (await request("POST", "/invitations", masterCookie, { email: `${kind}@test.local` })).json();
    if (kind === "revoked") assert.equal((await request("POST", `/invitations/${invite.invitation.id}/revoke`, masterCookie)).statusCode, 200);
    else await store.update("invitations", invite.invitation.id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    assert.equal((await request("GET", "/auth/invitations/" + invite.token, "")).statusCode, 410);
    assert.equal((await request("POST", "/auth/register", "", { ...payload, email: `${kind}@test.local`, token: invite.token })).statusCode, 410);
    assert.equal((await store.find("users", { email: `${kind}@test.local` })).length, 0);
  }
});

test("attendant invitation enforces issuer-selected administrator and rolls back a mismatched city", async () => {
  const [responsible] = await store.find("users", { email: "pending-registration@test.local" });
  assert.ok(responsible);
  const email = "invited-attendant@test.local";
  const created = await request("POST", "/invitations", masterCookie, { email, role: "attendant", adminId: responsible.id });
  assert.equal(created.statusCode, 201, created.body);
  const { token } = created.json();
  const details = await request("GET", "/auth/invitations/" + token, "");
  assert.equal(details.json().municipality.id, responsible.municipalityId);
  const register = (payload: object) => app.inject({
    method: "POST", url: "/api/auth/register", headers, remoteAddress: "127.0.0.2", payload,
  });
  const payload = { name: "Atendente convidado", email, token, password, state: "PB", ibgeCode: "2507507" };
  assert.equal((await register(payload)).statusCode, 400);
  assert.equal((await store.find("municipalities", { ibgeCode: "2507507" })).length, 0);
  assert.equal((await request("GET", "/auth/invitations/" + token, "")).statusCode, 200);
  const registered = await register({ ...payload, state: "PE", ibgeCode: "2611606" });
  assert.equal(registered.statusCode, 201, registered.body);
  const [attendant] = await store.find("users", { email });
  assert.ok(attendant);
  assert.equal(attendant.role, "attendant");
  assert.equal(attendant.adminId, responsible.id);
  assert.equal(attendant.municipalityId, responsible.municipalityId);
});

test("internal user creation resolves IBGE municipality and municipal periods cover existing sessions", async () => {
  const response = await request("POST", "/users", masterCookie, {
    name: "Admin Caruaru", email: "caruaru@test.local", password, role: "admin", state: "PE", ibgeCode: "2604106",
  });
  assert.equal(response.statusCode, 201, response.body);
  const createdCity = await store.get("municipalities", response.json().municipalityId);
  assert.equal(createdCity?.name, "Caruaru");
  assert.equal(createdCity?.active, false);
  const today = todayInBrazil();
  const yesterday = todayInBrazil(new Date(Date.now() - 86400000));
  const tomorrow = todayInBrazil(new Date(Date.now() + 86400000));
  const savePeriod = (from: string | null, to: string | null) => request("PUT", `/municipalities/${municipality.id}`, masterCookie, {
    name: municipality.name, state: municipality.state, active: true, accessStartsOn: from, accessEndsOn: to,
  });
  assert.equal((await savePeriod(tomorrow, yesterday)).statusCode, 400);
  assert.equal((await request("PUT", `/municipalities/${municipality.id}`, adminCookie, { name: municipality.name, state: "PE" })).statusCode, 403);
  assert.equal((await savePeriod(today, today)).statusCode, 200);
  assert.equal((await request("GET", "/auth/me", adminCookie)).statusCode, 200);
  assert.equal((await savePeriod(yesterday, yesterday)).statusCode, 200);
  assert.equal((await request("GET", "/auth/me", adminCookie)).statusCode, 403);
  assert.equal((await request("GET", "/catalog", staffCookie)).statusCode, 403);
  assert.equal((await request("GET", "/auth/me", masterCookie)).statusCode, 200);
  assert.equal((await savePeriod(tomorrow, tomorrow)).statusCode, 200);
  assert.equal((await request("GET", "/catalog", adminCookie)).statusCode, 403);
  assert.equal((await savePeriod(today, tomorrow)).statusCode, 200);
  assert.equal((await request("GET", "/auth/me", adminCookie)).statusCode, 200);
  await savePeriod(null, null);
  const { municipalityAccess } = await import("@vigia/contracts");
  assert.equal(municipalityAccess({ ...municipality, accessEndsOn: today }, today), "active");
  assert.equal(todayInBrazil(new Date("2026-11-20T02:59:59Z")), "2026-11-19");
});

const record = (overrides: object = {}) => ({
  citizenName: "Cidadã de teste",
  cpf: "52998224725",
  demand: "Atualização cadastral",
  description: "Orientação e atualização de endereço cadastral.",
  unitId: unit.id,
  serviceId: service.id,
  requestId: uuid(),
  ...overrides,
});
before(async () => {
  const sql = await readFile(
    fileURLToPath(
      new URL("../drizzle/0000_wonderful_vermin.sql", import.meta.url),
    ),
    "utf8",
  );
  await postgres.exec(sql);
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0001_pending_registration.sql", import.meta.url)),
    "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0002_invitations_access_period.sql", import.meta.url)), "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0003_receptionist_role.sql", import.meta.url)), "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0004_receptionist_unit.sql", import.meta.url)), "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0005_waiting_board.sql", import.meta.url)), "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0006_appointment_room.sql", import.meta.url)), "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0007_service_room.sql", import.meta.url)), "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0008_coordinator_role.sql", import.meta.url)), "utf8",
  ));
  await postgres.exec(await readFile(
    fileURLToPath(new URL("../drizzle/0009_specialty_catalog.sql", import.meta.url)), "utf8",
  ));
  const id = uuid();
  await store.insert("users", {
    id,
    name: "Master",
    email: "master@test.local",
    role: "master",
    passwordHash: await new ArgonPasswords().hash(password),
    municipalityId: null,
    adminId: null,
    active: true,
  });
  ({ app } = await createApp(store, {
    NODE_ENV: "test",
    PORT: 3333,
    HOST: "127.0.0.1",
    DATABASE_URL: "test",
    JWT_SECRET: "integration-secret-with-at-least-32-characters",
    WEB_ORIGIN: origin,
    COOKIE_SECURE: false,
    COOKIE_SAME_SITE: "lax",
    TRUST_PROXY: false,
  }, new SocketGateway(), localities));
  await app.ready();
  const session = await login("master@test.local");
  masterCookie = session.cookie;
  master = session.user;
  const setCookie = session.response.headers["set-cookie"];
  assert.ok(String(setCookie).includes("HttpOnly"));
  assert.ok(String(setCookie).includes("Max-Age=604800"));
  municipality = await save("municipalities", masterCookie, {
    name: "Município Alfa",
    state: "PE",
  });
  otherMunicipality = await save("municipalities", masterCookie, {
    name: "Município Beta",
    state: "PB",
  });
  admin = await save("users", masterCookie, {
    name: "Admin Alfa",
    email: "admin@test.local",
    password,
    role: "admin",
    municipalityId: municipality.id,
  });
  await save("users", masterCookie, {
    name: "Admin Beta",
    email: "beta@test.local",
    password,
    role: "admin",
    municipalityId: otherMunicipality.id,
  });
  adminCookie = (await login("admin@test.local")).cookie;
  otherCookie = (await login("beta@test.local")).cookie;
  unit = await save("units", adminCookie, { name: "CRAS Centro" });
  destinationUnit = await save("units", adminCookie, {
    name: "Central Cadastro Único",
  });
  service = await save("services", adminCookie, {
    name: "Orientação social",
    unitId: unit.id,
  });
  destinationService = await save("services", adminCookie, {
    name: "Atualização cadastral",
    unitId: destinationUnit.id,
  });
  const betaUnit = await save<Unit>("units", otherCookie, {
    name: "CRAS Beta",
  });
  otherService = await save("services", otherCookie, {
    name: "Serviço Beta",
    unitId: betaUnit.id,
  });
  staff = await save("users", adminCookie, {
    name: "Atendente Origem",
    email: "origem@test.local",
    password,
    role: "attendant",
    assignments: [{ unitId: unit.id, serviceId: service.id }],
  });
  targetStaff = await save("users", adminCookie, {
    name: "Atendente Destino",
    email: "destino@test.local",
    password,
    role: "attendant",
    assignments: [
      { unitId: destinationUnit.id, serviceId: destinationService.id },
    ],
  });
  staffCookie = (await login("origem@test.local")).cookie;
  destinationCookie = (await login("destino@test.local")).cookie;
  await save("users", adminCookie, {
    name: "Recepção Alfa", email: "recepcao@test.local", password, role: "receptionist", unitId: unit.id,
  });
  receptionistCookie = (await login("recepcao@test.local")).cookie;
});
after(async () => {
  await app?.close();
  await postgres.close();
});

test("login persistente restaura o usuário e falha sem sessão", async () => {
  assert.equal(
    (await request("GET", "/auth/me", staffCookie)).json().user.id,
    staff.id,
  );
  assert.equal((await request("GET", "/appointments", "")).statusCode, 401);
  assert.equal(
    (
      await request("POST", "/auth/login", "", {
        email: "origem@test.local",
        password: "errada",
      })
    ).statusCode,
    401,
  );
});
test("hierarquia bloqueia escalada, administrações alheias e municípios diferentes", async () => {
  assert.equal(
    (
      await request("POST", "/municipalities", adminCookie, {
        name: "Indevido",
        state: "PE",
      })
    ).statusCode,
    403,
  );
  assert.equal((await request("GET", "/users", staffCookie)).statusCode, 403);
  assert.equal(
    (
      await request("POST", "/users", adminCookie, {
        name: "Escalada",
        email: "bad@test.local",
        password,
        role: "master",
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await request("PUT", "/units/" + unit.id, otherCookie, {
        name: "Invasão",
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await request(
        "POST",
        "/appointments",
        receptionistCookie,
        record({
          unitId: otherService.unitId,
          serviceId: otherService.id,
        }),
      )
    ).statusCode,
    403,
  );
  const otherAdmin = await save<PublicUser>("users", masterCookie, {
    name: "Outro admin Alfa",
    email: "outro-admin@test.local",
    password,
    role: "admin",
    municipalityId: municipality.id,
  });
  assert.equal(
    (
      await request("PUT", "/users/" + otherAdmin.id, adminCookie, {
        ...otherAdmin,
        password,
        role: "attendant",
      })
    ).statusCode,
    403,
  );
});
test("origem CSRF e vínculos inconsistentes são rejeitados", async () => {
  const res = await app.inject({
    method: "POST",
    url: "/api/units",
    headers: {
      cookie: adminCookie,
      origin: "https://intruso.local",
      "x-vigia-request": "1",
    },
    payload: { name: "Invasão" },
  });
  assert.equal(res.statusCode, 403);
  assert.equal(
    (
      await request("POST", "/users", adminCookie, {
        name: "Inválido",
        email: "badlink@test.local",
        password,
        role: "attendant",
        assignments: [{ unitId: unit.id, serviceId: otherService.id }],
      })
    ).statusCode,
    400,
  );
});
test("registro é idempotente e não aparece no município ou serviço alheio", async () => {
  const data = record();
  const results = await Promise.all([
    request("POST", "/appointments", receptionistCookie, data),
    request("POST", "/appointments", receptionistCookie, data),
  ]);
  assert.equal(results[0].statusCode, 201, results[0].body);
  assert.equal(results[1].statusCode, 201, results[1].body);
  item = results[0].json();
  assert.equal(item.id, results[1].json().id);
  assert.match(item.createdAt, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  assert.equal(
    (await request("GET", "/appointments", otherCookie)).json().length,
    0,
  );
  assert.equal(
    (await request("GET", "/appointments", destinationCookie)).json().length,
    0,
  );
  assert.equal(
    (await request("GET", "/appointments/" + item.id, otherCookie)).statusCode,
    403,
  );
  assert.equal(
    (await request("GET", "/appointments/" + item.id, destinationCookie))
      .statusCode,
    403,
  );
});
test("dois profissionais concorrentes não assumem o mesmo atendimento", async () => {
  const results = await Promise.all([
    request("POST", "/appointments/" + item.id + "/start", staffCookie),
    request("POST", "/appointments/" + item.id + "/start", adminCookie),
  ]);
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [200, 409]);
  item = (await request("GET", "/appointments/" + item.id, adminCookie)).json()
    .appointment;
  const correct = item.assignedTo === staff.id ? staffCookie : adminCookie;
  const repeat = await request(
    "POST",
    "/appointments/" + item.id + "/start",
    correct,
  );
  assert.equal(repeat.statusCode, 200);
});
test("encaminhamento inválido faz rollback do resultado e da transição", async () => {
  const res = await request(
    "POST",
    "/appointments/" + item.id + "/result",
    adminCookie,
    {
      outcome: "partial",
      notes: "Orientação prestada, atualização pendente.",
      action: "refer",
      destinationServiceId: otherService.id,
      referralReason: "Encaminhamento para outra equipe.",
    },
  );
  assert.equal(res.statusCode, 403, res.body);
  const detail = (
    await request("GET", "/appointments/" + item.id, adminCookie)
  ).json();
  assert.equal(detail.appointment.status, "in_progress");
  assert.equal(detail.appointment.outcome, null);
});
test("encaminhamento e aceite concorrente preservam histórico e criam uma continuidade", async () => {
  let res = await request(
    "POST",
    "/appointments/" + item.id + "/result",
    adminCookie,
    {
      outcome: "partial",
      notes: "Documentos informados. Atualização pendente.",
      action: "refer",
      destinationServiceId: destinationService.id,
      referralReason: "Realizar atualização de endereço.",
    },
  );
  assert.equal(res.statusCode, 200, res.body);
  res = await request("GET", "/referrals", destinationCookie);
  const referral = res.json()[0];
  assert.ok(referral.canReceive);
  assert.equal(
    (
      await request(
        "POST",
        "/referrals/" + referral.id + "/accept",
        staffCookie,
      )
    ).statusCode,
    403,
  );
  const accepted = await Promise.all([
    request("POST", "/referrals/" + referral.id + "/accept", destinationCookie),
    request("POST", "/referrals/" + referral.id + "/accept", destinationCookie),
  ]);
  assert.equal(accepted[0].statusCode, 200, accepted[0].body);
  assert.equal(accepted[1].statusCode, 200, accepted[1].body);
  const next = accepted[0].json() as Appointment;
  assert.equal(next.id, accepted[1].json().id);
  assert.notEqual(next.id, item.id);
  assert.equal(next.protocol, item.protocol);
  assert.equal(next.caseId, item.caseId);
  assert.equal(next.status, "waiting");
  assert.notEqual(next.ticket, item.ticket);
  const detail = (
    await request("GET", "/appointments/" + next.id, destinationCookie)
  ).json();
  assert.equal(detail.events.length, 5);
  assert.equal(
    (await request("GET", "/appointments", adminCookie)).json().length,
    2,
  );
  assert.equal(
    (await request("GET", "/appointments", destinationCookie)).json().length,
    1,
  );
  assert.equal(
    (await request("GET", "/referrals", otherCookie)).json().length,
    0,
  );
  await request(
    "POST",
    "/appointments/" + next.id + "/start",
    destinationCookie,
  );
  const finish = await request(
    "POST",
    "/appointments/" + next.id + "/result",
    destinationCookie,
    {
      outcome: "resolved",
      notes: "Endereço atualizado com sucesso.",
      action: "complete",
    },
  );
  assert.equal(finish.statusCode, 200, finish.body);
});
test("relatórios têm bases consistentes, filtros e escopo do atendente", async () => {
  const report = (await request("GET", "/reports", adminCookie)).json();
  assert.equal(report.total, 2);
  assert.equal(report.withResult, 2);
  assert.equal(report.referrals, 1);
  assert.equal(
    report.units.reduce((s: number, u: { total: number }) => s + u.total, 0),
    2,
  );
  assert.equal(
    report.outcomes.reduce((s: number, u: { total: number }) => s + u.total, 0),
    2,
  );
  assert.equal((await request("GET", "/reports", staffCookie)).json().total, 1);
  assert.equal((await request("GET", "/reports", otherCookie)).json().total, 0);
  assert.equal(
    (
      await request(
        "GET",
        "/reports?from=2099-01-01&to=2099-12-31",
        adminCookie,
      )
    ).json().total,
    0,
  );
  assert.equal(
    (
      await request(
        "GET",
        "/reports?from=2026-12-01&to=2026-01-01",
        adminCookie,
      )
    ).statusCode,
    400,
  );
});
test("notificações só podem ser lidas pelo destinatário", async () => {
  const notifications = (
    await request("GET", "/notifications", staffCookie)
  ).json();
  assert.ok(notifications.length);
  assert.equal(
    (
      await request(
        "PATCH",
        "/notifications/" + notifications[0].id + "/read",
        otherCookie,
      )
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await request(
        "PATCH",
        "/notifications/" + notifications[0].id + "/read",
        staffCookie,
      )
    ).statusCode,
    200,
  );
});
test("receptionist creates appointments and observes queues without professional or management permissions", async () => {
  const missingUnit = await request("POST", "/users", adminCookie, { name: "Sem unidade", email: "sem-unidade@test.local", password, role: "receptionist" });
  assert.equal(missingUnit.statusCode, 400);
  const wrongUnit = await request("POST", "/users", adminCookie, { name: "Outra unidade", email: "outra-unidade@test.local", password, role: "receptionist", unitId: otherService.unitId });
  assert.equal(wrongUnit.statusCode, 400);
  const catalog = (await request("GET", "/catalog", receptionistCookie)).json();
  assert.deepEqual(catalog.units.map((u: { id: string }) => u.id), [unit.id]);
  assert.ok(catalog.services.every((s: { unitId: string }) => s.unitId === unit.id));
  const before = (await request("GET", "/appointments", receptionistCookie)).json().length;
  assert.equal((await request("POST", "/appointments", staffCookie, record())).statusCode, 403);
  assert.equal((await request("GET", "/appointments", receptionistCookie)).json().length, before);
  assert.equal((await request("GET", "/users", receptionistCookie)).statusCode, 403);
  assert.equal((await request("POST", "/units", receptionistCookie, { name: "Indevida" })).statusCode, 403);
  assert.equal((await request("POST", "/invitations", receptionistCookie, { email: "indevido@test.local" })).statusCode, 403);
  const created = await request("POST", "/appointments", receptionistCookie, record());
  assert.equal(created.statusCode, 201, created.body);
  const id = created.json().id;
  assert.equal((await request("GET", `/appointments/${id}`, receptionistCookie)).statusCode, 200);
  assert.equal((await request("GET", "/referrals", receptionistCookie)).statusCode, 200);
  assert.ok((await request("GET", "/referrals", receptionistCookie)).json().every((r: { canReceive: boolean }) => !r.canReceive));
  assert.equal((await request("POST", `/appointments/${id}/start`, receptionistCookie)).statusCode, 403);
  assert.equal((await request("POST", `/appointments/${id}/result`, receptionistCookie, { outcome: "resolved", notes: "Resultado indevido." })).statusCode, 403);
  assert.equal((await request("POST", `/referrals/${uuid()}/accept`, receptionistCookie)).statusCode, 403);
  assert.equal((await request("POST", "/appointments", receptionistCookie, record({ unitId: otherService.unitId, serviceId: otherService.id }))).statusCode, 403);
  assert.equal((await request("POST", "/appointments", receptionistCookie, record({ unitId: destinationUnit.id, serviceId: destinationService.id }))).statusCode, 403);
  const otherUnitAppointment = await request("POST", "/appointments", adminCookie, record({ unitId: destinationUnit.id, serviceId: destinationService.id }));
  assert.equal(otherUnitAppointment.statusCode, 201);
  assert.equal((await request("GET", `/appointments/${otherUnitAppointment.json().id}`, receptionistCookie)).statusCode, 403);
  assert.ok((await request("GET", "/appointments", receptionistCookie)).json().every((a: { unitId: string }) => a.unitId === unit.id));
  const newService = await save<Service>("services", adminCookie, { name: "Novo serviço da unidade", unitId: unit.id });
  assert.equal((await request("POST", "/appointments", receptionistCookie, record({ serviceId: newService.id }))).statusCode, 201);
  assert.equal((await request("GET", `/appointments/${id}`, otherCookie)).statusCode, 403);
  assert.equal((await request("GET", `/appointments/${id}`, staffCookie)).statusCode, 200);
});

test("master can invite a receptionist with a fixed administrator and municipality", async () => {
  const [admin] = await store.find("users", { email: "pending-registration@test.local" });
  assert.ok(admin);
  const email = "invited-reception@test.local";
  const invitationUnit = await store.insert("units", { id: uuid(), name: "Recepção Recife", municipalityId: admin.municipalityId!, address: "", active: true });
  const invite = await request("POST", "/invitations", masterCookie, { email, role: "receptionist", adminId: admin.id, unitId: invitationUnit.id });
  assert.equal(invite.statusCode, 201, invite.body);
  const result = await app.inject({
    method: "POST", url: "/api/auth/register", remoteAddress: "127.0.0.3", headers,
    payload: { name: "Recepção convidada", email, password, token: invite.json().token, state: "PE", ibgeCode: "2611606" },
  });
  assert.equal(result.statusCode, 201, result.body);
  const [reception] = await store.find("users", { email });
  assert.ok(reception);
  assert.equal(reception.role, "receptionist");
  assert.equal(reception.adminId, admin.id);
  assert.equal(reception.municipalityId, admin.municipalityId);
  assert.equal(reception.unitId, invitationUnit.id);
});

test("socket autentica cookie e recebe invalidação sem dados de outro município", async () => {
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port;
  const connect = (cookie: string) =>
    socketClient(url, {
      transports: ["websocket"],
      extraHeaders: { Cookie: cookie, Origin: origin },
      reconnection: false,
      timeout: 3000,
    });
  const staffSocket = connect(staffCookie);
  const receptionistSocket = connect(receptionistCookie);
  const destinationSocket = connect(destinationCookie);
  const betaSocket = connect(otherCookie);
  const unauth = connect("");
  try {
    await Promise.all([
      once(staffSocket, "connect"),
      once(receptionistSocket, "connect"),
      once(destinationSocket, "connect"),
      once(betaSocket, "connect"),
      once(unauth, "connect_error"),
    ]);
    let betaUpdates = 0;
    let receptionistNotifications = 0;
    let staffNotifications = 0;
    staffSocket.on("notification:created", () => staffNotifications++);
    receptionistSocket.on("notification:created", () => receptionistNotifications++);
    let betaNotifications = 0;
    let destinationNotifications = 0;
    betaSocket.on("data:changed", () => betaUpdates++);
    betaSocket.on("notification:created", () => betaNotifications++);
    destinationSocket.on("notification:created", () => destinationNotifications++);
    const changed = once(staffSocket, "data:changed");
    const notified = once(staffSocket, "notification:created");
    const response = await request(
      "POST",
      "/appointments",
      receptionistCookie,
      record(),
    );
    assert.equal(response.statusCode, 201, response.body);
    const payload = await changed;
    assert.deepEqual(payload, []);
    const [signal] = await notified;
    assert.ok(signal && typeof signal === "object" && "id" in signal);
    assert.deepEqual(Object.keys(signal), ["id"]);
    const rows = (await request("GET", "/notifications", staffCookie)).json();
    const received = rows.find((n: { id: string }) => n.id === signal.id);
    assert.equal(received?.title, "Novo atendimento na fila");
    assert.equal(received?.appointmentId, response.json().id);
    assert.equal(received?.userId, staff.id);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(betaUpdates, 0);
    assert.equal(betaNotifications, 0);
    assert.equal(receptionistNotifications, 1);
    assert.equal(destinationNotifications, 0);
    const newId = response.json().id;
    const startedQueue = once(staffSocket, "data:changed");
    const startedReception = once(receptionistSocket, "notification:created");
    assert.equal((await request("POST", `/appointments/${newId}/start`, staffCookie)).statusCode, 200);
    await Promise.all([startedQueue, startedReception]);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(staffNotifications, 1, "Atendente recebe o novo atendimento, mas não o alerta de início");
    const staffNotices = (await request("GET", "/notifications", staffCookie)).json();
    assert.ok(staffNotices.every((n: { title: string }) => n.title !== "Atendimento iniciado"));
    const adminNotices = (await request("GET", "/notifications", adminCookie)).json();
    assert.ok(adminNotices.some((n: { title: string; appointmentId: string }) => n.title === "Atendimento iniciado" && n.appointmentId === newId));
    const storedStarted = await store.find("notifications", { appointmentId: newId, title: "Atendimento iniciado" });
    assert.ok(storedStarted.length > 0);
    for (const notice of storedStarted) {
      const recipient = await store.get("users", notice.userId);
      assert.ok(recipient?.role === "admin" || (recipient?.role === "receptionist" && recipient.unitId === unit.id));
    }
    const referred = once(destinationSocket, "notification:created");
    const finished = await request("POST", `/appointments/${newId}/result`, staffCookie, {
      outcome: "partial", notes: "Necessita atendimento na unidade de destino.", action: "refer",
      destinationServiceId: destinationService.id, referralReason: "Continuar acompanhamento na unidade de destino.",
    });
    assert.equal(finished.statusCode, 200, finished.body);
    const [referralSignal] = await referred;
    assert.ok(referralSignal && typeof referralSignal === "object" && "id" in referralSignal);
    const destinationRows = (await request("GET", "/notifications", destinationCookie)).json();
    assert.equal(destinationRows.find((n: { id: string }) => n.id === referralSignal.id)?.title, "Encaminhamento recebido");
    const referrals = (await request("GET", "/referrals", destinationCookie)).json();
    const referral = referrals.find((r: { appointmentId: string }) => r.appointmentId === newId);
    assert.ok(referral);
    const continuity = once(destinationSocket, "notification:created");
    const accepted = await request("POST", `/referrals/${referral.id}/accept`, destinationCookie);
    assert.equal(accepted.statusCode, 200, accepted.body);
    const [continuitySignal] = await continuity;
    assert.ok(continuitySignal && typeof continuitySignal === "object" && "id" in continuitySignal);
    const latest = (await request("GET", "/notifications", destinationCookie)).json();
    assert.equal(latest.find((n: { id: string }) => n.id === continuitySignal.id)?.title, "Continuidade na fila");
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(betaUpdates, 0);
    assert.equal(betaNotifications, 0);
    assert.equal(receptionistNotifications, 2);
  } finally {
    staffSocket.disconnect();
    receptionistSocket.disconnect();
    destinationSocket.disconnect();
    betaSocket.disconnect();
    unauth.disconnect();
  }
});
test("unit waiting board isolates public data, prioritizes tickets and tracks missed and recalled calls", async () => {
  assert.equal((await request("POST", `/units/${unit.id}/waiting-link`, staffCookie)).statusCode, 403);
  assert.equal((await request("POST", `/units/${destinationUnit.id}/waiting-link`, receptionistCookie)).statusCode, 403);
  assert.equal((await request("POST", `/units/${unit.id}/waiting-link`, otherCookie)).statusCode, 403);
  const link = await request("POST", `/units/${unit.id}/waiting-link`, receptionistCookie);
  assert.equal(link.statusCode, 200, link.body);
  const key = link.json().path.split("/").at(-1);
  assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal((await request("POST", `/units/${unit.id}/waiting-link`, receptionistCookie)).json().path, link.json().path);
  const destinationLink = await request("POST", `/units/${destinationUnit.id}/waiting-link`, adminCookie);
  const destinationKey = destinationLink.json().path.split("/").at(-1);
  const boardService = await save<Service>("services", adminCookie, { name: "Serviço do painel", unitId: unit.id });
  const normal = await request("POST", "/appointments", receptionistCookie, record({ serviceId: boardService.id }));
  const priority = await request("POST", "/appointments", receptionistCookie, record({ serviceId: boardService.id, priority: "priority" }));
  const third = await request("POST", "/appointments", receptionistCookie, record({ serviceId: boardService.id }));
  for (const res of [normal, priority, third]) assert.equal(res.statusCode, 201, res.body);
  await store.update("appointments", normal.json().id, { createdAt: new Date(Date.now() - 3000).toISOString() });
  await store.update("appointments", priority.json().id, { createdAt: new Date(Date.now() - 2000).toISOString() });
  const board = (await request("GET", `/waiting/${key}`, "")).json();
  assert.equal(board.unit.id, unit.id);
  const positions = board.queue.filter((a: { serviceId: string }) => a.serviceId === boardService.id);
  assert.deepEqual(positions.map((a: { position: number }) => a.position), [1, 2, 3]);
  assert.equal(positions[0].ticket, priority.json().ticket);
  const publicText = JSON.stringify(board);
  for (const forbidden of ["citizenName", "cpf", "description", "notes", "passwordHash", "waitingKey", normal.json().citizenName, normal.json().cpf]) assert.ok(!publicText.includes(forbidden));
  const destinationBoard = (await request("GET", `/waiting/${destinationKey}`, "")).json();
  assert.ok(!destinationBoard.queue.some((a: { ticket: number }) => a.ticket === normal.json().ticket));
  assert.equal((await request("GET", `/waiting/${"0".repeat(64)}`, "")).statusCode, 404);
  assert.ok(!(await request("GET", "/catalog", adminCookie)).body.includes(key));
  const address = app.server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/waiting`;
  const connect = (displayKey?: string) => socketClient(url, { auth: { key: displayKey }, transports: ["websocket"], extraHeaders: { Origin: origin }, reconnection: false });
  const display = connect(key);
  const otherDisplay = connect(destinationKey);
  const unauthenticated = connect();
  try {
    await Promise.all([once(display, "connect"), once(otherDisplay, "connect"), once(unauthenticated, "connect_error")]);
    let otherUpdates = 0;
    otherDisplay.on("queue:changed", () => otherUpdates++);
    const change = once(display, "queue:changed");
    assert.equal((await request("POST", `/services/${boardService.id}/call-next`, receptionistCookie, { destination: "Sala 2" })).statusCode, 403);
    assert.equal((await request("POST", `/appointments/${normal.json().id}/call`, destinationCookie, { destination: "Sala 2" })).statusCode, 403);
    const called = await request("POST", `/services/${boardService.id}/call-next`, adminCookie, { destination: "Sala 2" });
    assert.equal(called.statusCode, 200, called.body);
    assert.equal(called.json().id, priority.json().id);
    assert.equal(called.json().status, "called");
    assert.deepEqual(await change, []);
    const during = (await request("GET", `/waiting/${key}`, "")).json();
    assert.ok(during.current.some((c: { ticket: number; destination: string }) => c.ticket === priority.json().ticket && c.destination === "Sala 2"));
    const missed = await request("POST", `/appointments/${priority.json().id}/no-show`, adminCookie, { destination: "Sala 2", callNext: true });
    assert.equal(missed.statusCode, 200, missed.body);
    assert.equal(missed.json().missed.status, "no_show");
    assert.equal(missed.json().next.id, normal.json().id);
    const missedBoard = (await request("GET", `/waiting/${key}`, "")).json();
    assert.ok(missedBoard.history.some((c: { ticket: number; result: string }) => c.ticket === priority.json().ticket && c.result === "missed"));
    assert.equal((await request("POST", `/appointments/${priority.json().id}/call`, adminCookie, { destination: "Sala 2" })).statusCode, 409);
    assert.equal((await request("POST", `/appointments/${normal.json().id}/start`, adminCookie)).statusCode, 200);
    assert.equal((await request("POST", `/appointments/${priority.json().id}/call`, adminCookie, { destination: "Sala 2" })).statusCode, 200);
    assert.equal((await request("POST", `/appointments/${priority.json().id}/call`, adminCookie, { destination: "Sala 2" })).statusCode, 200);
    assert.equal((await request("POST", `/appointments/${priority.json().id}/start`, adminCookie)).statusCode, 200);
    const calls = await store.find("queueCalls", { appointmentId: priority.json().id });
    assert.deepEqual(calls.map((c) => c.result).sort(), ["arrived", "missed", "recalled"]);
    const fourth = await request("POST", "/appointments", receptionistCookie, record({ serviceId: boardService.id }));
    assert.equal(fourth.statusCode, 201, fourth.body);
    const concurrent = await Promise.all([
      request("POST", `/services/${boardService.id}/call-next`, adminCookie, { destination: "Guichê A" }),
      request("POST", `/services/${boardService.id}/call-next`, masterCookie, { destination: "Guichê B" }),
    ]);
    assert.ok(concurrent.every((r) => r.statusCode === 200), concurrent.map((r) => r.body).join(" "));
    assert.notEqual(concurrent[0].json().id, concurrent[1].json().id);
    assert.equal((await request("POST", `/appointments/${normal.json().id}/no-show`, adminCookie, { destination: "Sala 2" })).statusCode, 409);
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(otherUpdates, 0);
    const rotated = await request("POST", `/units/${unit.id}/waiting-link/rotate`, adminCookie);
    assert.equal(rotated.statusCode, 200);
    assert.notEqual(rotated.json().path, link.json().path);
    assert.equal((await request("GET", `/waiting/${key}`, "")).statusCode, 404);
  } finally { display.disconnect(); otherDisplay.disconnect(); unauthenticated.disconnect(); }
});

test("cadastros preservam vínculos existentes quando um serviço é desativado", async () => {
  const disabled = await request(
    "PUT",
    "/services/" + service.id,
    adminCookie,
    { ...service, active: false },
  );
  assert.equal(disabled.statusCode, 200, disabled.body);
  const updated = await request("PUT", "/users/" + staff.id, adminCookie, {
    ...staff,
    name: "Atendente Origem Atualizado",
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().assignments[0].serviceId, service.id);
  const enabled = await request("PUT", "/services/" + service.id, adminCookie, {
    ...service,
    active: true,
  });
  assert.equal(enabled.statusCode, 200, enabled.body);
});

test("atualização de vínculos revoga sessão e impede reutilização do cookie", async () => {
  const response = await request("PUT", "/users/" + staff.id, adminCookie, {
    ...staff,
    assignments: [
      { unitId: destinationUnit.id, serviceId: destinationService.id },
    ],
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal((await request("GET", "/auth/me", staffCookie)).statusCode, 401);
  const session = await login("origem@test.local");
  assert.equal(session.user.assignments[0]?.serviceId, destinationService.id);
});
test("desativação do admin responsável e do município bloqueiam acessos", async () => {
  const res = await request("PUT", "/users/" + admin.id, masterCookie, {
    ...admin,
    active: false,
    assignments: [],
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(
    (await request("GET", "/auth/me", destinationCookie)).statusCode,
    403,
  );
  const city = await request(
    "PUT",
    "/municipalities/" + otherMunicipality.id,
    masterCookie,
    { ...otherMunicipality, active: false },
  );
  assert.equal(city.statusCode, 200, city.body);
  assert.equal(
    (await request("GET", "/appointments", otherCookie)).statusCode,
    403,
  );
});
test("logout revoga a sessão no servidor", async () => {
  const result = await request("POST", "/auth/logout", masterCookie);
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(
    (await request("GET", "/auth/me", masterCookie)).statusCode,
    401,
  );
});

test("a carga de demonstração é transacional e inclui a recepção no fluxo", async () => {
  const demo = await seedDemo(store, password, { changed() {}, revoke() {} });
  const demoUsers = await store.find("users", {
    municipalityId: demo.municipalityId,
  });
  const demoAppointments = await store.find("appointments", {
    municipalityId: demo.municipalityId,
  });
  assert.equal(demoUsers.length, 4);
  assert.ok(demoUsers.some((u) => u.role === "receptionist"));
  assert.equal(demoAppointments.length, 5);
  assert.equal(
    (await store.find("referrals", { municipalityId: demo.municipalityId }))
      .length,
    1,
  );
  await assert.rejects(
    seedDemo(store, password, { changed() {}, revoke() {} }),
  );
  assert.equal(
    (await store.find("appointments", { municipalityId: demo.municipalityId }))
      .length,
    5,
  );
});

