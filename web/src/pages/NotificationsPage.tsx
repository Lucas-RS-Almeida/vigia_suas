import { CitizenSearch } from "../components/CitizenSearch";
import { matchesCitizen } from "../application/citizen-search";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { Notification } from "@vigia/contracts";
import { FiBell, FiArrowRight, FiCheck } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { useNotifications, useAppointments, useAction } from "../application/queries";
import { Header, Loading, ErrorState, Empty, date } from "../components/ui";

export function NotificationsPage() {
  const { gateway, user, notice } = useApp();
  const client = useQueryClient();
  const query = useNotifications();
  const appointments = useAppointments();
  const [search, setSearch] = useState("");
  const navigate = useNavigate();
  const read = useAction(async (id: string) => {
    await gateway.read(id);
    return id;
  }, (id) => {
    client.setQueryData<Notification[]>(["notifications", user?.id], (rows) =>
      rows?.map((item) => item.id === id ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item),
    );
  });
  const readAll = useAction(() => gateway.readAllNotifications(), ({ ids, readAt }) => {
    const updated = new Set(ids);
    client.setQueryData<Notification[]>(["notifications", user?.id], (items) =>
      items?.map((item) => updated.has(item.id) ? { ...item, readAt: item.readAt ?? readAt } : item),
    );
    notice("Todas as notificações foram marcadas como lidas.");
  });
  if (query.isLoading || appointments.isLoading) return <Loading />;
  if (query.error || appointments.error)
    return (
      <ErrorState error={(query.error || appointments.error)!} retry={() => { void query.refetch(); void appointments.refetch(); }} />
    );
  const citizens = new Map(appointments.data?.map((item) => [item.id, item]));
  const rows = (query.data ?? []).filter((item) => matchesCitizen(item.appointmentId ? citizens.get(item.appointmentId) : undefined, search));
  return (
    <>
      <Header
        action={user?.role !== "coordinator" && <button
          type="button"
          className="button primary"
          disabled={readAll.isPending || read.isPending || !(query.data ?? []).some((item) => !item.readAt)}
          onClick={() => readAll.mutate(undefined)}
        ><FiCheck /> {readAll.isPending ? "Marcando…" : "Marcar todas como lidas"}</button>}
        title="Notificações"
        description="Chamados da equipe e atualizações dos atendimentos."
      />
      <div className="card">
        <div className="table-toolbar wrap directory-toolbar"><CitizenSearch value={search} onChange={setSearch} /><span className="muted">{rows.length} registros</span></div>
        {!rows.length ? (
          <Empty
            title={search.trim() ? "Nenhuma notificação neste filtro" : "Você está em dia"}
            description={search.trim() ? "Tente outro nome, CPF ou CNPJ para encontrar notificações de atendimentos." : "Novos atendimentos e encaminhamentos da sua equipe aparecerão aqui."}
          />
        ) : (
          <div className="notification-list">
            {rows.map((n) => (
              <article
                className={"notification-item " + (!n.readAt ? "unread" : "")}
                key={n.id}
              >
                <span className="icon-tile">
                  <FiBell />
                </span>
                <div>
                  <strong>{n.title}</strong>
                  <p>{n.message}</p>
                  <small>{date(n.createdAt)}</small>
                </div>
                <div className="notification-actions">
                  {user?.role !== "coordinator" && !n.readAt && (
                    <button
                      className="icon-button"
                      aria-label="Marcar como lida"
                      disabled={read.isPending || readAll.isPending}
                      onClick={() => read.mutate(n.id)}
                    >
                      <FiCheck />
                    </button>
                  )}
                  <button
                    className="button"
                    disabled={user?.role !== "coordinator" && (read.isPending || readAll.isPending)}
                    onClick={async () => {
                      try {
                        if (user?.role !== "coordinator" && !n.readAt) await read.mutateAsync(n.id);
                        navigate(
                          n.appointmentId
                            ? "/appointments/" + n.appointmentId
                            : "/referrals",
                        );
                      } catch {
                        // useAction displays the error so the user can retry before leaving.
                      }
                    }}
                  >
                    Abrir <FiArrowRight />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
