import { useState } from "react";
import { FiExternalLink } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { useAction } from "../application/queries";
export function WaitingLink({ unitId }: { unitId: string }) {
  const { gateway } = useApp();
  const [path, setPath] = useState("");
  const link = useAction(() => gateway.waitingLink(unitId), (result) => setPath(result.path));
  return <div className="waiting-link-control">{!path ? <button type="button" className="button" disabled={link.isPending} onClick={() => link.mutate(undefined)}><FiExternalLink />{link.isPending ? "Preparando painel..." : "Preparar tela de espera"}</button>
    : <a className="button primary" href={path} target="_blank" rel="noopener noreferrer"><FiExternalLink /> Abrir tela de espera em outra aba</a>}</div>;
}
