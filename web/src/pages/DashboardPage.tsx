import { CitizenSearch } from "../components/CitizenSearch";
import { matchesCitizen } from "../application/citizen-search";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  FiActivity,
  FiClock,
  FiCheckCircle,
  FiSend,
  FiPlus,
  FiArrowUpRight,
} from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { canCreateAppointment } from "@vigia/contracts";
import { useAppointments, useCatalog } from "../application/queries";
import {
  Header,
  Loading,
  ErrorState,
  Stat,
  Badge,
  Empty,
  date,
  ticket,
} from "../components/ui";

export function DashboardPage() {
  const { user } = useApp();
  const [search, setSearch] = useState("");
  const [municipalityId, setMunicipalityId] = useState("");
  const query = useAppointments();
  const catalog = useCatalog();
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
  const rows = (query.data ?? []).filter((row) => !municipalityId || row.municipalityId === municipalityId);
  const recent = rows.filter((row) => matchesCitizen(row, search)).reverse().slice(0, 6);
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Recife",
  });
  const daily = rows.filter(
    (r) =>
      new Date(r.createdAt).toLocaleDateString("en-CA", {
        timeZone: "America/Recife",
      }) === today,
  );
  return (
    <>
      <Header
        title={"Olá, " + user?.name.split(" ")[0]}
        description={
          user?.role === "master"
            ? "Acompanhe a plataforma e os indicadores do município selecionado."
            : "Acompanhe os atendimentos e as demandas da sua rede."
        }
        action={canCreateAppointment(user?.role) &&
          <Link className="button primary" to="/appointments/new">
            <FiPlus /> Novo atendimento
          </Link>
        }
      />
      <div className="welcome-strip">
        <div>
          <span className="eyebrow">VISÃO DA REDE</span>
          <h2>Um histórico que acompanha o cidadão.</h2>
          <p>Da primeira escuta ao retorno da unidade de destino.</p>
        </div>
        <FiActivity />
      </div>
      {user?.role === "master" && <div className="report-filters">
        <label>Município
          <select value={municipalityId} onChange={(event) => setMunicipalityId(event.target.value)}>
            <option value="">Todos os municípios</option>
            {catalog.data?.municipalities.map((municipality) => <option key={municipality.id} value={municipality.id}>{municipality.name} · {municipality.state}</option>)}
          </select>
        </label>
      </div>}
      <div className="stats-grid">
        <Stat
          label="Registrados hoje"
          value={daily.length}
          detail="No seu escopo de acesso"
          icon={<FiActivity />}
        />
        <Stat
          label="Na fila"
          value={rows.filter((r) => r.status === "waiting").length}
          detail="Aguardando atendimento"
          icon={<FiClock />}
        />
        <Stat
          label="Com resultado"
          value={rows.filter((r) => r.outcome).length}
          detail="Histórico de atendimentos"
          icon={<FiCheckCircle />}
        />
        <Stat
          label="Encaminhados"
          value={rows.filter((r) => r.status === "referred").length}
          detail="Com continuidade na rede"
          icon={<FiSend />}
        />
      </div>
      <section className="card">
        <div className="section-heading">
          <div>
            <h2>Atendimentos recentes</h2>
            <p>Últimos registros disponíveis para o seu perfil.</p>
          </div>
          <Link to={user?.role === "admin" ? "/appointments/records" : "/queue"} className="text-link">
            {user?.role === "admin" ? "Ver atendimentos" : "Ver fila"} <FiArrowUpRight />
          </Link>
        </div>
        <div className="table-toolbar wrap directory-toolbar"><CitizenSearch value={search} onChange={setSearch} /></div>
        {!recent.length ? (
          <Empty
            action={
              <Link
                className="button"
                to={
                  user?.role === "master"
                    ? "/municipalities"
                    : user?.role === "admin" ? "/appointments/records" : canCreateAppointment(user?.role) ? "/appointments/new" : "/queue"
                }
              >
                {user?.role === "master"
                  ? "Cadastrar município"
                  : user?.role === "admin" ? "Ver atendimentos registrados" : canCreateAppointment(user?.role) ? "Registrar atendimento" : "Consultar fila"}
              </Link>
            }
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Cidadão</th>
                  <th>Serviço</th>
                  <th>Registro</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {recent.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link to={"/appointments/" + r.id}>
                        <strong>{r.citizenName}</strong>
                        <small>
                          {r.protocol} · {ticket(r.ticket)}
                        </small>
                      </Link>
                    </td>
                    <td>
                      {
                        r.specialtyId
                          ? catalog.data?.specialties.find((s) => s.id === r.specialtyId)?.name
                          : catalog.data?.services.find((s) => s.id === r.serviceId)?.name
                      }
                    </td>
                    <td>{date(r.createdAt)}</td>
                    <td>
                      <Badge status={r.status} />
                    </td>
                    <td>
                      <Link
                        className="icon-button"
                        aria-label={"Abrir atendimento de " + r.citizenName}
                        to={"/appointments/" + r.id}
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
      </section>
    </>
  );
}
