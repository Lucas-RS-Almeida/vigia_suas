import { useState } from "react";
import { FiRefreshCw } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";

interface RefreshQuery {
  isFetching: boolean;
  refetch: (options?: { throwOnError?: boolean }) => Promise<unknown>;
}

export function RefreshButton({ queries }: { queries: RefreshQuery[] }) {
  const { notice } = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const busy = refreshing || queries.some((query) => query.isFetching);
  async function refresh() {
    setRefreshing(true);
    try {
      await Promise.all(queries.map((query) => query.refetch({ throwOnError: true })));
    } catch {
      notice("Não foi possível atualizar todos os dados. Tente novamente.");
    } finally {
      setRefreshing(false);
    }
  }
  return <button type="button" className="button" disabled={busy} aria-busy={busy} onClick={() => void refresh()}>
    <FiRefreshCw className={busy ? "refresh-spinning" : undefined} aria-hidden="true" />
    {busy ? "Atualizando…" : "Atualizar dados"}
  </button>;
}
