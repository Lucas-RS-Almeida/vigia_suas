import { Link } from "react-router-dom";
import {
  FiActivity,
  FiClock,
  FiCheckCircle,
  FiSend,
  FiPlus,
  FiArrowUpRight,
  FiMapPin,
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
  const rows = query.data ?? [];
  const recent = [...rows].reverse().slice(0, 6);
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
            ? "Acompanhe a plataforma e administre o acesso dos municípios."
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
          label={user?.role === "master" ? "Municípios ativos" : "Encaminhados"}
          value={
            user?.role === "master"
              ? (catalog.data?.municipalities.filter((m) => m.active).length ??
                0)
              : rows.filter((r) => r.status === "referred").length
          }
          detail={
            user?.role === "master"
              ? "Cadastros habilitados"
              : "Com continuidade na rede"
          }
          icon={user?.role === "master" ? <FiMapPin /> : <FiSend />}
        />
      </div>
      <section className="card">
        <div className="section-heading">
          <div>
            <h2>Atendimentos recentes</h2>
            <p>Últimos registros disponíveis para o seu perfil.</p>
          </div>
          <Link to="/queue" className="text-link">
            Ver fila <FiArrowUpRight />
          </Link>
        </div>
        {!recent.length ? (
          <Empty
            action={
              <Link
                className="button"
                to={
                  user?.role === "master"
                    ? "/municipalities"
                    : canCreateAppointment(user?.role) ? "/appointments/new" : "/queue"
                }
              >
                {user?.role === "master"
                  ? "Cadastrar município"
                  : canCreateAppointment(user?.role) ? "Registrar atendimento" : "Consultar fila"}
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
                        catalog.data?.services.find((s) => s.id === r.serviceId)
                          ?.name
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
