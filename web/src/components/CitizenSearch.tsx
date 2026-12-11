import { FiSearch } from "react-icons/fi";

export function CitizenSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="search-input">
    <FiSearch aria-hidden="true" />
    <input type="search" aria-label="Buscar cidadão por nome, CPF ou CNPJ" placeholder="Buscar por nome, CPF ou CNPJ" value={value} onChange={(event) => onChange(event.target.value)} />
  </label>;
}
