import { CitizenSearch } from "../components/CitizenSearch";
import { RefreshButton } from "../components/RefreshButton";
import { matchesCitizen } from "../application/citizen-search";
import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  FiPlus,
  FiClock,
  FiUsers,
  FiActivity,
  FiArrowUpRight,
  FiTrash2,
} from "react-icons/fi";
import { useAppointments, useCatalog } from "../application/queries";
import { useApp } from "../contexts/AppContext";
import { useAction } from "../application/queries";
import { canCreateAppointment, compareQueue, isAppointmentReservedForAnother } from "@vigia/contracts";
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

export function QueuePage({ adminRecords = false }: { adminRecords?: boolean }) {
  const { user, gateway, notice } = useApp();
  const query = useAppointments();
  const catalog = useCatalog();
  const remove = useAction((id: string) => gateway.deleteAppointment(id), () => notice("Atendimento excluído."));
  const [unit, setUnit] = useState(user?.role === "receptionist" ? user.unitId ?? "" : "");
  const [municipality, setMunicipality] = useState("");
  const [service, setService] = useState("");
  const [status, setStatus] = useState(adminRecords ? "all" : "active");
  const [search, setSearch] = useState("");
  if (user?.role === "admin" && !adminRecords) return <Navigate to="/appointments/records" replace />;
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
      (!municipality || r.municipalityId === municipality) &&
      (!unit || r.unitId === unit) &&
      (!service || r.serviceId === service) &&
      (matchesCitizen(r, search) ||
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
        title={adminRecords ? "Atendimentos registrados" : "Fila de atendimento"}
        description={user?.role === "master" ? "Consulte a fila por município. O master tem acesso somente para acompanhamento." : adminRecords ? "Consulte todos os atendimentos e seus históricos. A administração não opera a fila." : "Acompanhe a ordem de chamada e os atendimentos por serviço."}
        action={<div className="queue-header-actions"><RefreshButton queries={[query, catalog]} />{canCreateAppointment(user?.role) &&
          <Link className="button primary" to="/appointments/new">
            <FiPlus />
            Novo atendimento
          </Link>
        }{user?.role === "receptionist" && unit && <WaitingLink key={unit} unitId={unit} />}</div>}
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
          {user?.role === "master" && <select aria-label="Filtrar município" value={municipality} onChange={(e) => { setMunicipality(e.target.value); setUnit(""); setService(""); }}>
            <option value="">Todos os municípios</option>
            {catalog.data?.municipalities.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.state}</option>)}
          </select>}
          <select
            aria-label="Filtrar unidade"
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              setService("");
            }}
          >
            <option value="">Todas as unidades</option>
            {catalog.data?.units.filter((u) => !municipality || u.municipalityId === municipality).map((u) => (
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
              .filter((s) => (!unit || s.unitId === unit) && (!municipality || s.municipalityId === municipality))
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
          <CitizenSearch value={search} onChange={setSearch} />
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
                  <th>{adminRecords ? "Especialidade e unidade" : "Serviço e unidade"}</th>
                  <th>Entrada</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {display.map((row) => (
                  <tr key={row.id}>
                    <td className={adminRecords ? "appointment-row-actions" : undefined}>
                      <span className="ticket">{ticket(row.ticket)}</span>
                      {row.priority === "priority" && (
                        <small className="priority-text">{row.priorityGroup ?? "Prioritário"}</small>
                      )}
                    </td>
                    <td>
                      {isAppointmentReservedForAnother(user, row) ? <>
                        <strong>{row.citizenName}</strong><small>{row.protocol}</small>
                      </> : <Link to={"/appointments/" + row.id}>
                        <strong>{row.citizenName}</strong>
                        <small>{row.protocol}</small>
                      </Link>}
                    </td>
                    <td>
                      {row.specialtyId ? catalog.data?.specialties.find((s) => s.id === row.specialtyId)?.name : catalog.data?.services.find(
                        (s) => s.id === row.serviceId,
                      )?.name}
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
                      {isAppointmentReservedForAnother(user, row) ? <span className="muted">Reservado para outro atendente</span> : <Link
                        className="icon-button"
                        to={"/appointments/" + row.id}
                        aria-label={"Abrir atendimento de " + row.citizenName}
                      >
                        <FiArrowUpRight />
                      </Link>}
                      {adminRecords && <button type="button" className="icon-button remove-row-button" title="Excluir atendimento" aria-label={`Excluir atendimento ${row.protocol}`} disabled={remove.isPending} onClick={() => {
                        if (window.confirm(`Excluir o atendimento ${row.protocol} de ${row.citizenName}? O histórico e os dados de continuidade vinculados também serão removidos.`)) remove.mutate(row.id);
                      }}><FiTrash2 /></button>}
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
