import { z } from "zod";
import type { Localities } from "../../application/ports/localities.js";
import { AppError } from "../../domain/errors.js";

const locality = z.object({ id: z.number().int(), nome: z.string() });
const stateSchema = locality.extend({ sigla: z.string().regex(/^[A-Z]{2}$/) });
export class IbgeLocalities implements Localities {
  private cache = new Map<string, { expires: number; data: unknown }>();
  private async get<T>(path: string, schema: z.ZodType<T>): Promise<T> {
    const cached = this.cache.get(path);
    if (cached && cached.expires > Date.now()) return cached.data as T;
    try {
      const response = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/${path}?orderBy=nome`, {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("IBGE indisponível");
      const data = schema.parse(await response.json());
      this.cache.set(path, { data, expires: Date.now() + 86400000 });
      return data;
    } catch {
      throw new AppError(503, "Não foi possível consultar o IBGE. Tente novamente em instantes.");
    }
  }
  states() { return this.get("estados", z.array(stateSchema)); }
  municipalities(state: string) {
    const valid = z.string().regex(/^[A-Z]{2}$/).parse(state);
    return this.get(`estados/${valid}/municipios`, z.array(locality));
  }
}
