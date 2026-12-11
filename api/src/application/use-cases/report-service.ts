import {
  outcomeLabels,
  periodSchema,
  type PublicUser,
  type Report,
  type Outcome,
} from "@vigia/contracts";
import type { Store } from "../ports/store.js";
import { CareService } from "./care-service.js";
import { invariant } from "../../domain/errors.js";

export class ReportService {
  constructor(
    private store: Store,
    private care: CareService,
  ) {}
  async generate(actor: PublicUser, input: unknown): Promise<Report> {
    const filters = periodSchema.parse(input);
    if (filters.municipalityId && actor.role !== "master")
      invariant(filters.municipalityId === actor.municipalityId, 403, "Relatório fora do seu município.");
    const from = filters.from
      ? Date.parse(filters.from + "T00:00:00-03:00")
      : -Infinity;
    const to = filters.to
      ? Date.parse(filters.to + "T23:59:59.999-03:00")
      : Infinity;
    const appointments = (await this.care.list(actor)).filter(
      (a) =>
        Date.parse(a.createdAt) >= from &&
        Date.parse(a.createdAt) <= to &&
        (!filters.municipalityId || a.municipalityId === filters.municipalityId) &&
        (!filters.unitId || a.unitId === filters.unitId) &&
        (!filters.serviceId || a.serviceId === filters.serviceId),
    );
    const ids = new Set(appointments.map((a) => a.id));
    const referrals = (
      await this.store.find(
        "referrals",
        actor.role === "master"
          ? {}
          : { municipalityId: actor.municipalityId! },
      )
    ).filter((r) => ids.has(r.appointmentId));
    const units = actor.role === "coordinator"
      ? (actor.unitId ? [await this.store.get("units", actor.unitId)].filter((unit) => unit !== undefined) : [])
      : await this.store.find("units", actor.role === "master" ? (filters.municipalityId ? { municipalityId: filters.municipalityId } : {}) : { municipalityId: actor.municipalityId! });
    const demands = new Map<string, number>();
    for (const item of appointments)
      demands.set(item.demand, (demands.get(item.demand) ?? 0) + 1);
    return {
      total: appointments.length,
      withResult: appointments.filter((a) => a.outcome).length,
      waiting: appointments.filter((a) => a.status === "waiting").length,
      inProgress: appointments.filter((a) => a.status === "in_progress").length,
      referrals: referrals.length,
      units: units
        .map((u) => ({
          name: u.name,
          total: appointments.filter((a) => a.unitId === u.id).length,
          withResult: appointments.filter((a) => a.unitId === u.id && a.outcome)
            .length,
          referrals: referrals.filter(
            (r) =>
              appointments.find((a) => a.id === r.appointmentId)?.unitId ===
              u.id,
          ).length,
        }))
        .filter((u) => u.total > 0),
      outcomes: (Object.keys(outcomeLabels) as Outcome[]).map((outcome) => ({
        name: outcomeLabels[outcome],
        total: appointments.filter((a) => a.outcome === outcome).length,
      })),
      demands: Array.from(demands, ([name, total]) => ({ name, total })).sort(
        (a, b) => b.total - a.total,
      ),
      period: { from: filters.from, to: filters.to },
    };
  }
}
