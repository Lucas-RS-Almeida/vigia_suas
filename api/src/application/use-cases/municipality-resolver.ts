import { v4 as uuid } from "uuid";
import type { Localities } from "../ports/localities.js";
import type { Store } from "../ports/store.js";
import { invariant } from "../../domain/errors.js";

export async function validateLocation(localities: Localities, state: string, ibgeCode: string) {
  const city = (await localities.municipalities(state)).find((m) => String(m.id) === ibgeCode);
  invariant(city, 400, "O município selecionado não pertence ao estado informado.");
  return { name: city.nome, state, ibgeCode };
}
export async function resolveMunicipality(store: Store, location: { name: string; state: string; ibgeCode: string }) {
  const normalize = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const existing = (await store.find("municipalities")).find((m) =>
    m.ibgeCode === location.ibgeCode || (m.state === location.state && normalize(m.name) === normalize(location.name)));
  if (existing) {
    invariant(!existing.ibgeCode || existing.ibgeCode === location.ibgeCode, 409, "Código IBGE diferente no cadastro existente.");
    return existing.ibgeCode ? existing : store.update("municipalities", existing.id, { ibgeCode: location.ibgeCode });
  }
  return store.insert("municipalities", {
    ...location, id: uuid(), active: false, accessStartsOn: null, accessEndsOn: null,
  });
}
