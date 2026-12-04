import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { Notification } from "@vigia/contracts";
import { FiBell, FiArrowRight, FiCheck } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { useNotifications, useAction } from "../application/queries";
import { Header, Loading, ErrorState, Empty, date } from "../components/ui";

export function NotificationsPage() {
  const { gateway, user } = useApp();
  const client = useQueryClient();
  const query = useNotifications();
  const navigate = useNavigate();
  const read = useAction(async (id: string) => {
    await gateway.read(id);
    return id;
  }, (id) => {
    client.setQueryData<Notification[]>(["notifications", user?.id], (rows) =>
      rows?.map((item) => item.id === id ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item),
    );
  });
  if (query.isLoading) return <Loading />;
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const rows = query.data ?? [];
  return (
    <>
      <Header
        title="Notificações"
        description="Chamados da equipe e atualizações dos atendimentos."
      />
      <div className="card">
        {!rows.length ? (
          <Empty
            title="Você está em dia"
            description="Novos atendimentos e encaminhamentos da sua equipe aparecerão aqui."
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
                  {!n.readAt && (
                    <button
                      className="icon-button"
                      aria-label="Marcar como lida"
                      disabled={read.isPending}
                      onClick={() => read.mutate(n.id)}
                    >
                      <FiCheck />
                    </button>
                  )}
                  <button
                    className="button"
                    disabled={read.isPending}
                    onClick={async () => {
                      try {
                        if (!n.readAt) await read.mutateAsync(n.id);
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
