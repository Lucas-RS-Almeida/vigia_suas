import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiActivity, FiClock, FiPhoneCall, FiRotateCw } from "react-icons/fi";
import { useAction, useAppointments, useCatalog } from "../application/queries";
import { useApp } from "../contexts/AppContext";
import { Header, Loading, ErrorState, Empty, Badge, Stat, ticket } from "../components/ui";

const dateTime = (value: string) => new Date(value).toLocaleString("pt-BR", {
  timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
const resultLabel = { called: "Chamando", arrived: "Compareceu", missed: "Não atendida", recalled: "Rechamada" } as const;

export function CallPanelPage() {
  const { gateway, user, notice } = useApp();
  const catalog = useCatalog();
  const appointments = useAppointments();
  const history = useQuery({
    queryKey: ["queue-call-history", user?.id],
    queryFn: () => gateway.queueCallHistory(),
    enabled: user?.role === "attendant",
    refetchInterval: 15000,
  });
  const [serviceId, setServiceId] = useState(user?.assignments[0]?.serviceId ?? "");
  const [destination, setDestination] = useState("Guichê 1");
  const callNext = useAction(() => gateway.callNext(serviceId, destination), (item) => {
    if (!item) notice("Não há senhas aguardando neste serviço.");
  });
  const retryCall = useAction((appointmentId: string) => gateway.call(appointmentId, destination), () => notice("Senha chamada novamente."));

  if (catalog.isLoading || appointments.isLoading || history.isLoading) return <Loading />;
  const error = catalog.error || appointments.error || history.error;
  if (error) return <ErrorState error={error} retry={() => {
    void catalog.refetch(); void appointments.refetch(); void history.refetch();
  }} />;

  const serviceIds = new Set(user?.assignments.map((assignment) => assignment.serviceId) ?? []);
  const services = catalog.data?.services.filter((service) => service.active && serviceIds.has(service.id)) ?? [];
  const service = services.find((item) => item.id === serviceId) ?? services[0];
  const rows = appointments.data ?? [];
  const waiting = rows.filter((item) => item.serviceId === service?.id && item.status === "waiting")
    .sort((a, b) => Number(b.priority === "priority") - Number(a.priority === "priority") || a.createdAt.localeCompare(b.createdAt));
  const active = rows.filter((item) => item.serviceId === service?.id && item.status === "called" && item.assignedTo === user?.id);
  const calls = (history.data ?? []).filter((item) => !service || item.serviceId === service.id);
  const missed = calls.filter((item) => item.result === "missed");

  return <>
    <Header title="Painel de chamadas" description="Chame as próximas senhas e acompanhe as chamadas do seu serviço." />
    <div className="card call-panel-toolbar">
      <label>Serviço
        <select value={service?.id ?? ""} onChange={(event) => setServiceId(event.target.value)}>
          {!services.length && <option value="">Nenhum serviço vinculado</option>}
          {services.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label>Local da chamada
        <input value={destination} maxLength={80} onChange={(event) => setDestination(event.target.value)} placeholder="Ex.: Sala 2 ou Guichê 1" />
      </label>
      <button className="button primary" disabled={!service || !waiting.length || !destination.trim() || callNext.isPending} onClick={() => callNext.mutate(undefined)}>
        <FiPhoneCall /> {callNext.isPending ? "Chamando…" : "Chamar próxima senha"}
      </button>
    </div>
    {!services.length ? <Empty title="Nenhum serviço vinculado" description="Peça à administração para vincular seu usuário a um serviço." /> : <>
      <div className="stats-grid three">
        <Stat label="Aguardando" value={waiting.length} detail="Neste serviço" icon={<FiClock />} />
        <Stat label="Chamadas ativas" value={active.length} detail="Aguardando comparecimento" icon={<FiActivity />} />
        <Stat label="Não atendidas" value={missed.length} detail="Podem ser chamadas novamente" icon={<FiRotateCw />} />
      </div>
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
            <button className="button" disabled={retryCall.isPending || !destination.trim()} onClick={() => retryCall.mutate(item.appointmentId)}><FiRotateCw /> Chamar novamente</button>
          </article>)}
        </section>
      </div>
      <section className="card call-panel-section call-history-section">
        <div className="section-heading"><div><span className="eyebrow">REGISTROS RECENTES</span><h2>Histórico de senhas chamadas</h2></div></div>
        {!calls.length ? <Empty title="Ainda não há chamadas" description="As chamadas realizadas neste serviço aparecerão aqui." /> : <div className="table-wrap"><table><thead><tr><th>Senha</th><th>Local</th><th>Data e hora</th><th>Resultado</th><th /></tr></thead><tbody>
          {calls.map((item) => <tr key={item.id}><td><span className="ticket">{ticket(item.ticket)}</span></td><td>{item.destination}</td><td>{dateTime(item.calledAt)}</td><td><span className={`call-result ${item.result}`}>{resultLabel[item.result]}</span></td><td><Link className="button" to={`/appointments/${item.appointmentId}`}>Ver atendimento</Link></td></tr>)}
        </tbody></table></div>}
        <div className="table-footer">Exibindo até 100 chamadas recentes deste serviço.</div>
      </section>
    </>}
  </>;
}
