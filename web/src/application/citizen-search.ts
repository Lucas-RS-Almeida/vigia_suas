import type { Appointment } from "@vigia/contracts";

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim();

export function matchesCitizen(item: Pick<Appointment, "citizenName" | "cpf"> | undefined, search: string) {
  const term = normalize(search);
  if (!term) return true;
  if (!item) return false;
  if (normalize(item.citizenName).includes(term)) return true;
  const digits = term.replace(/\D/g, "");
  return /^[\d./\-\s]+$/.test(term) && !!digits && item.cpf.replace(/\D/g, "").includes(digits);
}
