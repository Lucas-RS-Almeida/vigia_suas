import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FiPlus,
  FiClock,
  FiUsers,
  FiActivity,
  FiSearch,
  FiArrowUpRight,
} from "react-icons/fi";
import { useAppointments, useCatalog } from "../application/queries";
import { useApp } from "../contexts/AppContext";
import { canCreateAppointment, compareQueue } from "@vigia/contracts";
import { WaitingLink } from "../components/WaitingLink";
import {
  Header,
  Stat,
  Badge,
  Empty,
  Loading,
  ErrorState,
  ticket,
  date,
} from "../components/ui";

export function QueuePage() {
  const { user } = useApp();
  const query = useAppointments();
  const catalog = useCatalog();
  const [unit, setUnit] = useState(user?.role === "receptionist" ? user.unitId ?? "" : "");
  const [service, setService] = useState("");
  const [status, setStatus] = useState("active");
  const [search, setSearch] = useState("");
  if (query.isLoading || catalog.isLoading) return <Loading />;
  if (query.error || catalog.error)
    return (
      <ErrorState
        error={(query.error || catalog.error)!}
        retry={() => {
          void query.refetch();
          void catalog.refetch();
        }}
      />
    );
  const rows = (query.data ?? []).filter(
    (r) =>
      (!unit || r.unitId === unit) &&
      (!service || r.serviceId === service) &&
      (!search ||
        (r.citizenName + " " + r.protocol + " " + ticket(r.ticket))
          .toLowerCase()
          .includes(search.toLowerCase())),
  );
  const waiting = rows
    .filter((r) => r.status === "waiting")
    .sort(compareQueue);
  const display = rows
    .filter(
      (r) =>
        status === "all" ||
        (status === "active"
          ? ["waiting", "called", "in_progress"].includes(r.status)
          : r.status === status),
    )
    .sort(
      (a, b) =>
        Number(b.priority === "priority") - Number(a.priority === "priority") ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
  const max = waiting.length
    ? Math.max(
        ...waiting.map((r) =>
          Math.max(
            0,
            Math.floor((Date.now() - Date.parse(r.createdAt)) / 60000),
          ),
        ),
      )
    : 0;
  return (
    <>
      <Header
        title="Fila de atendimento"
        description="Acompanhe a ordem de chamada e os atendimentos por serviço."
        action={<div className="queue-header-actions">{canCreateAppointment(user?.role) &&
          <Link className="button primary" to="/appointments/new">
            <FiPlus />
            Novo atendimento
          </Link>
        }{canCreateAppointment(user?.role) && unit && <WaitingLink key={unit} unitId={unit} />}</div>}
      />
      <div className="stats-grid three">
        <Stat
          label="Aguardando"
          value={waiting.length}
          detail="Nos filtros selecionados"
          icon={<FiUsers />}
        />
        <Stat
          label="Em atendimento"
          value={rows.filter((r) => r.status === "in_progress").length}
          detail="Neste momento"
          icon={<FiActivity />}
        />
        <Stat
          label="Maior espera"
          value={max + " min"}
          detail="Entre pessoas aguardando"
          icon={<FiClock />}
        />
      </div>
      <div className="card">
        <div className="table-toolbar wrap">
          <select
            aria-label="Filtrar unidade"
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              setService("");
            }}
          >
            <option value="">Todas as unidades</option>
            {catalog.data?.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filtrar serviço"
            value={service}
            onChange={(e) => setService(e.target.value)}
          >
            <option value="">Todos os serviços</option>
            {catalog.data?.services
              .filter((s) => !unit || s.unitId === unit)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
          <select
            aria-label="Filtrar situação"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="active">Fila ativa</option>
            <option value="all">Todo o histórico</option>
            <option value="waiting">Aguardando</option>
            <option value="called">Senhas chamadas</option>
            <option value="no_show">Não compareceu</option>
            <option value="in_progress">Em atendimento</option>
            <option value="completed">Concluídos</option>
            <option value="referred">Encaminhados</option>
          </select>
          <label className="search-input">
            <FiSearch />
            <input
              value={search}
              aria-label="Buscar atendimento"
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nome, protocolo ou senha"
            />
          </label>
        </div>
        {!display.length ? (
          <Empty
            title="Nenhum atendimento neste filtro"
            description="Registre um atendimento ou ajuste os filtros para acompanhar a fila."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Senha</th>
                  <th>Cidadão</th>
                  <th>Serviço e unidade</th>
                  <th>Entrada</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {display.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className="ticket">{ticket(row.ticket)}</span>
                      {row.priority === "priority" && (
                        <small className="priority-text">Prioritário</small>
                      )}
                    </td>
                    <td>
                      <Link to={"/appointments/" + row.id}>
                        <strong>{row.citizenName}</strong>
                        <small>{row.protocol}</small>
                      </Link>
                    </td>
                    <td>
                      {
                        catalog.data?.services.find(
                          (s) => s.id === row.serviceId,
                        )?.name
                      }
                      <small>
                        {
                          catalog.data?.units.find((u) => u.id === row.unitId)
                            ?.name
                        }
                      </small>
                    </td>
                    <td>{date(row.createdAt)}</td>
                    <td>
                      <Badge status={row.status} />
                    </td>
                    <td>
                      <Link
                        className="icon-button"
                        to={"/appointments/" + row.id}
                        aria-label={"Abrir atendimento de " + row.citizenName}
                      >
                        <FiArrowUpRight />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="table-footer">
          {display.length} registros{" "}
          <span>Prioridade e horário de entrada orientam a chamada.</span>
        </div>
      </div>
    </>
  );
}
