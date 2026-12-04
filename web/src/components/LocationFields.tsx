import { useQuery } from "@tanstack/react-query";
import { useApp } from "../contexts/AppContext";
import { Field } from "./ui";

export function LocationFields({ state, ibgeCode, onChange, disabled = false, municipalityName }: {
  state: string; ibgeCode: string; onChange: (state: string, code: string, name: string) => void;
  disabled?: boolean; municipalityName?: string;
}) {
  const { gateway } = useApp();
  const states = useQuery({ queryKey: ["ibge-states"], queryFn: () => gateway.states(), staleTime: 86400000, retry: 1 });
  const municipalities = useQuery({
    queryKey: ["ibge-municipalities", state], queryFn: () => gateway.municipalitiesByState(state),
    enabled: !!state, staleTime: 86400000, retry: 1,
  });
  const error = states.error || municipalities.error;
  return <>
    <div className="form-grid">
      <Field label="Estado" required>
        <select value={state} disabled={disabled || states.isPending} required onChange={(e) => onChange(e.target.value, "", "")}>
          <option value="">{states.isPending ? "Carregando estados..." : "Selecione o estado"}</option>
          {state && !states.data?.some((s) => s.sigla === state) && <option value={state}>{state}</option>}
          {states.data?.map((s) => <option key={s.id} value={s.sigla}>{s.nome} ({s.sigla})</option>)}
        </select>
      </Field>
      <Field label="Município" required>
        <select value={ibgeCode} disabled={disabled || !state || municipalities.isPending || !!municipalities.error} required onChange={(e) =>
          onChange(state, e.target.value, municipalities.data?.find((m) => String(m.id) === e.target.value)?.nome ?? "")}>
          <option value="">{disabled && municipalityName ? municipalityName : !state ? "Selecione primeiro o estado" : municipalities.isPending ? "Carregando municípios..." : "Selecione o município"}</option>
          {ibgeCode && !municipalities.data?.some((m) => String(m.id) === ibgeCode) && <option value={ibgeCode}>{municipalityName ?? ibgeCode}</option>}
          {municipalities.data?.map((m) => <option key={m.id} value={String(m.id)}>{m.nome}</option>)}
        </select>
      </Field>
    </div>
    {error && <div className="form-error" role="alert">{error.message} <button className="button" type="button" onClick={() => {
      void states.refetch(); if (state) void municipalities.refetch();
    }}>Tentar novamente</button></div>}
  </>;
}
