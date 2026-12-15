import { CitizenSearch } from "../components/CitizenSearch";
import { RefreshButton } from "../components/RefreshButton";
import { matchesCitizen } from "../application/citizen-search";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiActivity, FiClock, FiPhoneCall, FiRotateCw } from "react-icons/fi";
import { useAction, useAppointments } from "../application/queries";
import { useApp } from "../contexts/AppContext";
import { Header, Loading, ErrorState, Empty, Badge, Stat, ticket } from "../components/ui";
import { isAppointmentReservedForAnother } from "@vigia/contracts";

const dateTime = (value: string) => new Date(value).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
const resultLabel = { called: "Senha chamada", arrived: "Compareceu", missed: "Não atendida", recalled: "Rechamada" } as const;

export function CallPanelPage() {
  const { gateway, user, notice } = useApp();
  const appointments = useAppointments();
  const [search, setSearch] = useState("");
  const history = useQuery({
    queryKey: ["queue-call-history", user?.id],
    queryFn: () => gateway.queueCallHistory(), enabled: user?.role === "attendant", refetchInterval: 15000,
  });
  const destination = user?.room?.trim() || "Sala de atendimento";
  const callNext = useAction(() => gateway.callNextForSpecialist(destination), (item) => {
    if (!item) notice("Não há senhas aguardando para seu atendimento.");
  });
  const retryCall = useAction((appointmentId: string) => gateway.call(appointmentId, destination), () => notice("Senha chamada novamente."));
  if (appointments.isLoading || history.isLoading) return <Loading />;
  const error = appointments.error || history.error;
  if (error) return <ErrorState error={error} retry={() => { void appointments.refetch(); void history.refetch(); }} />;
  const rows = appointments.data ?? [];
  const waiting = rows.filter((item) => (item.specialtyId ? item.specialtyId === user?.specialtyId && item.unitId === user?.unitId : item.specialistId === user?.id) && item.status === "waiting")
    .sort((a, b) => Number(b.priority === "priority") - Number(a.priority === "priority") || a.createdAt.localeCompare(b.createdAt));
  const ownCalled = rows.filter((item) => item.status === "called" && item.assignedTo === user?.id);
  const active = ownCalled.filter((item) => matchesCitizen(item, search));
  const citizens = new Map(rows.map((item) => [item.id, item]));
  const calls = (history.data ?? []).filter((item) => matchesCitizen(citizens.get(item.appointmentId), search));
  const missed = calls.filter((item, index) => item.result === "missed" && citizens.get(item.appointmentId)?.status === "no_show" && !calls.slice(0, index).some((previous) => previous.result === "missed" && previous.appointmentId === item.appointmentId));

  return <>
    <Header title="Painel de chamadas" description="Chame as senhas da sua fila e acompanhe os atendimentos." action={<RefreshButton queries={[appointments, history]} />} />
    <div className="card call-panel-toolbar">
      <div><small>Especialidade</small><strong>{user?.specialty || "Atendimento"}</strong></div>
      <div><small>Sala de atendimento</small><strong>{destination}</strong></div>
      <button className="button primary" disabled={!waiting.length || !!ownCalled.length || callNext.isPending || retryCall.isPending} onClick={() => callNext.mutate(undefined)}>
        <FiPhoneCall /> {callNext.isPending ? "Chamando…" : "Chamar próxima senha"}
      </button>
    </div>
    <div className="stats-grid three">
      <Stat label="Aguardando" value={waiting.length} detail="Na sua fila" icon={<FiClock />} />
      <Stat label="Chamadas ativas" value={active.length} detail="Aguardando comparecimento" icon={<FiActivity />} />
      <Stat label="Não atendidas" value={missed.length} detail="Podem ser chamadas novamente" icon={<FiRotateCw />} />
    </div>
    <div className="card table-toolbar wrap directory-toolbar"><CitizenSearch value={search} onChange={setSearch} /></div>
    <div className="call-panel-grid">
      <section className="card call-panel-section">
        <div className="section-heading"><div><span className="eyebrow">ACOMPANHAMENTO</span><h2>Chamadas ativas</h2></div></div>
        {!active.length ? <Empty title="Nenhuma senha chamada" description="As senhas chamadas por você aparecerão aqui." /> : active.map((item) => <article className="call-panel-row" key={item.id}>
          <strong className="ticket">{ticket(item.ticket)}</strong><div><Link to={`/appointments/${item.id}`}><strong>{item.citizenName}</strong></Link><small>{item.protocol}</small></div><Badge status={item.status} />
        </article>)}
      </section>
      <section className="card call-panel-section">
        <div className="section-heading"><div><span className="eyebrow">REPETIR CHAMADA</span><h2>Não atendidas</h2></div></div>
        {!missed.length ? <Empty title="Nenhuma senha não atendida" description="Quando alguém não comparecer, você poderá chamar a senha novamente por aqui." /> : missed.map((item) => <article className="call-panel-row" key={item.id}>
          <strong className="ticket">{ticket(item.ticket)}</strong><div><strong>{item.serviceName}</strong><small>{item.destination} · {dateTime(item.calledAt)}</small></div>
          <button className="button" disabled={retryCall.isPending || callNext.isPending || !!ownCalled.length} onClick={() => retryCall.mutate(item.appointmentId)}><FiRotateCw /> Chamar novamente</button>
        </article>)}
      </section>
    </div>
    <section className="card call-panel-section call-history-section">
      <div className="section-heading"><div><span className="eyebrow">REGISTROS RECENTES</span><h2>Histórico de senhas chamadas</h2></div></div>
      {!calls.length ? <Empty title="Ainda não há chamadas" description="As chamadas realizadas por você aparecerão aqui." /> : <div className="table-wrap"><table><thead><tr><th>Senha</th><th>Local</th><th>Data e hora</th><th>Resultado</th><th /></tr></thead><tbody>
        {calls.map((item) => <tr key={item.id}><td><span className="ticket">{ticket(item.ticket)}</span></td><td>{item.destination}</td><td>{dateTime(item.calledAt)}</td><td><span className={`call-result ${item.result}`}>{resultLabel[item.result]}</span></td><td>{citizens.has(item.appointmentId) && !isAppointmentReservedForAnother(user, citizens.get(item.appointmentId)!) ? <Link className="button" to={`/appointments/${item.appointmentId}`}>Ver atendimento</Link> : <span className="muted">Reservado para outro atendente</span>}</td></tr>)}
      </tbody></table></div>}
      <div className="table-footer">Exibindo até 100 chamadas recentes feitas por você.</div>
    </section>
  </>;
}
