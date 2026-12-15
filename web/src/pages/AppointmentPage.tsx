import { useState, type FormEvent } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { formatDocument, outcomeLabels, canProvideCare, isAppointmentReservedForAnother, type Outcome } from "@vigia/contracts";
import {
  FiArrowLeft,
  FiCheck,
  FiMinus,
  FiX,
  FiArrowRight,
  FiTrash2,
} from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { useCatalog, useAction } from "../application/queries";
import { TicketActions } from "../components/TicketActions";
import { WaitingLink } from "../components/WaitingLink";
import {
  Header,
  Loading,
  ErrorState,
  Badge,
  date,
  ticket,
  Field,
  Primary,
  Tag,
} from "../components/ui";

export function AppointmentPage() {
  const { id = "" } = useParams();
  const { gateway, user, notice } = useApp();
  const catalog = useCatalog();
  const query = useQuery({
    queryKey: ["appointment", id],
    queryFn: () => gateway.detail(id),
  });
  const [outcome, setOutcome] = useState<Outcome>("resolved");
  const [notes, setNotes] = useState("");
  const [refer, setRefer] = useState(false);
  const [destination, setDestination] = useState("");
  const [reason, setReason] = useState("");
  const callDestination = user?.room?.trim() || "Sala de atendimento";
  const [providedServiceId, setProvidedServiceId] = useState("");
  const navigate = useNavigate();
  const call = useAction(() => gateway.call(id, callDestination), () => notice("Senha chamada no painel da unidade."));
  const noShow = useAction(() => gateway.noShow(id, callDestination), (result) => {
    notice(result.next ? "Não comparecimento registrado. Próxima senha chamada." : "Não comparecimento registrado. Não há outras senhas aguardando neste serviço.");
    navigate(result.next ? `/appointments/${result.next.id}` : "/queue");
  });
  const start = useAction(
    () => gateway.start(id),
    () => notice("Atendimento iniciado."),
  );
  const finish = useAction(
    () =>
      gateway.finish(id, {
        outcome,
        notes,
        providedServiceId: user?.role === "attendant" ? providedServiceId : undefined,
        action: refer ? "refer" : "complete",
        destinationSpecialtyId: refer ? destination : undefined,
        referralReason: refer ? reason : undefined,
      }),
    () =>
      notice(
        refer
          ? "Resultado salvo e encaminhamento enviado."
          : "Resultado registrado.",
      ),
  );
  const removeAppointment = useAction(() => gateway.deleteAppointment(id), () => {
    notice("Atendimento e histórico excluídos.");
    navigate("/appointments/records");
  });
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
  const { appointment: item, events, specialist } = query.data!;
  const reservedForAnother = isAppointmentReservedForAnother(user, item);
  const unit = catalog.data?.units.find((u) => u.id === item.unitId);
  const service = catalog.data?.services.find((s) => s.id === item.serviceId);
  const assignedServices = new Set(user?.assignments.map((assignment) => assignment.serviceId) ?? []);
  const activeSpecialties = new Set(catalog.data?.specialties.filter((specialty) => specialty.active).map((specialty) => specialty.id) ?? []);
  const providedServices = catalog.data?.services.filter((s) => s.active && (!s.specialtyId || activeSpecialties.has(s.specialtyId)) && s.unitId === item.unitId && (assignedServices.has(s.id) || (!!user?.specialtyId && s.specialtyId === user.specialtyId))) ?? [];
  const destinations = catalog.data?.specialties.filter((specialty) =>
    specialty.active && specialty.unitId !== item.unitId && specialty.municipalityId === item.municipalityId &&
    catalog.data?.units.some((u) => u.id === specialty.unitId && u.active) &&
    catalog.data?.services.some((service) => service.active && service.unitId === specialty.unitId && service.specialtyId === specialty.id),
  ) ?? [];
  const canFinish = user?.role !== "admin" &&
    canProvideCare(user?.role) &&
    item.status === "in_progress" &&
    (user?.role !== "attendant" || item.assignedTo === user.id);
  function submit(event: FormEvent) {
    event.preventDefault();
    finish.mutate(undefined);
  }
  return (
    <>
      <Link className="back-link" to={user?.role === "admin" ? "/appointments/records" : "/queue"}>
        <FiArrowLeft /> {user?.role === "admin" ? "Voltar aos atendimentos" : "Voltar à fila"}
      </Link>
      <Header
        title={
          canFinish
            ? "Registrar resultado"
            : "Detalhes do atendimento"
        }
        description={item.protocol + " · " + ticket(item.ticket)}
        action={<Badge status={item.status} />}
      />
      <div className="appointment-ticket-tools">{!reservedForAnother && user?.role !== "admin" && user?.role !== "master" && <TicketActions id={item.id} />}
        {user?.role === "receptionist" && <WaitingLink unitId={item.unitId} />}
        {user?.role === "admin" && <button type="button" className="button danger" disabled={removeAppointment.isPending} onClick={() => {
          if (window.confirm(`Excluir o atendimento ${item.protocol} de ${item.citizenName}? O histórico e as continuidades vinculadas também serão removidos.`)) removeAppointment.mutate(undefined);
        }}><FiTrash2 /> Excluir atendimento</button>}
      </div>
      <div className="case-ribbon">
        <div className="person">
          <div className="avatar">
            {item.citizenName
              .split(" ")
              .slice(0, 2)
              .map((s) => s[0])
              .join("")}
          </div>
          <div>
            <strong>{item.citizenName}</strong>
            <small>{item.cpf.length > 11 ? "CNPJ" : "CPF"} {user?.role === "admin" ? formatDocument(item.cpf) : item.cpf.length > 11 ? `**.***.***/****-${item.cpf.slice(-2)}` : `***.***.***-${item.cpf.slice(-2)}`}</small>
          </div>
        </div>
        <div>
          <small>{item.specialtyId ? "Especialidade" : "Especialista"}</small>
          <strong>{specialist?.name ?? "A definir"}{specialist?.specialty ? ` · ${specialist.specialty}` : ""}</strong>
          {service && <small>Serviço prestado: {service.name}</small>}
        </div>
        <div>
          <small>Unidade</small>
          <strong>{unit?.name}</strong>
        </div>
        <div>
          <small>Entrada</small>
          <strong>{date(item.createdAt)}</strong>
        </div>
      </div>
      <div className="content-grid detail-grid">
        <div>
          <section className="card form-card">
            <h2>Demanda registrada</h2>
            <h3 className="demand-title">{item.demand}</h3>
            <p className="text-block">{item.description}</p>
            <div className="info-row">
              <Tag>
                {item.priorityGroup ?? (item.priority === "priority" ? "Prioritário" : "Ordem padrão")}
              </Tag>
              {item.startedAt && (
                <span className="muted">Início em {date(item.startedAt)}</span>
              )}
            </div>
            {reservedForAnother && <div className="info-note">Esta senha está reservada para outro atendente.</div>}
            {!reservedForAnother && ["waiting", "called", "no_show"].includes(item.status) && user?.role === "attendant" && (
              <div className="form-actions">
                <Field label="Sala de atendimento"><input value={callDestination} readOnly /></Field>
                <button className="button" disabled={call.isPending || !callDestination.trim()} onClick={() => call.mutate(undefined)}>{item.status === "called" ? "Chamar novamente" : "Chamar senha"}</button>
                {item.status === "called" && <>
                <button
                  className="button primary"
                  disabled={start.isPending}
                  onClick={() => start.mutate(undefined)}
                >
                  {start.isPending ? "Iniciando…" : "Iniciar atendimento"}
                  <FiArrowRight />
                </button>
                <button className="button" disabled={noShow.isPending || !callDestination.trim()} onClick={() => noShow.mutate(undefined)}>Não compareceu · chamar próxima</button>
                </>}
              </div>
            )}
            {item.status === "called" && canProvideCare(user?.role) && user?.role !== "attendant" && user?.role !== "admin" && user?.role !== "master" && <div className="form-actions"><button className="button primary" disabled={start.isPending} onClick={() => start.mutate(undefined)}>{start.isPending ? "Iniciando…" : "Iniciar atendimento"}<FiArrowRight /></button></div>}
          </section>
          {canFinish && (
            <form className="card form-card mt" onSubmit={submit}>
              <h2>Resultado deste atendimento</h2>
              <div className="outcomes">
                {(["resolved", "partial", "unresolved"] as const).map(
                  (key, i) => {
                    const Icon = [FiCheck, FiMinus, FiX][i]!;
                    return (
                      <label
                        className={
                          "outcome " + (outcome === key ? "selected" : "")
                        }
                        key={key}
                      >
                        <input
                          type="radio"
                          name="outcome"
                          value={key}
                          checked={outcome === key}
                          onChange={() => setOutcome(key)}
                        />
                        <span className={"icon-tile " + key}>
                          <Icon />
                        </span>
                        <strong>{outcomeLabels[key]}</strong>
                      </label>
                    );
                  },
                )}
              </div>
              <Field label="Relato do atendimento" required>
                <textarea
                  required
                  rows={4}
                  minLength={5}
                  maxLength={5000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </Field>
              {user?.role === "attendant" && <Field label="Serviço prestado" required>
                <select required value={providedServiceId} onChange={(e) => setProvidedServiceId(e.target.value)}>
                  <option value="">Selecione o serviço realizado</option>
                  {providedServices.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                </select>
              </Field>}
              <label className="check">
                <input
                  type="checkbox"
                  checked={refer}
                  onChange={(e) => setRefer(e.target.checked)}
                />
                <span>
                  <strong>Encaminhar para outra unidade</strong>
                  <small>
                    O resultado e o encaminhamento são salvos juntos.
                  </small>
                </span>
              </label>
              {refer && (
                <div className="referral-fields">
                  <Field label="Especialidade de destino" required>
                    <select
                      required
                      value={destination}
                      onChange={(e) => setDestination(e.target.value)}
                    >
                      <option value="">Selecione outra unidade</option>
                      {destinations.map((specialty) => (
                        <option key={specialty.id} value={specialty.id}>
                          {
                            catalog.data?.units.find((u) => u.id === specialty.unitId)
                              ?.name
                          }{" "}
                          · {specialty.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Solicitação à equipe de destino" required>
                    <textarea
                      required
                      rows={3}
                      minLength={5}
                      maxLength={3000}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </Field>
                  {!destinations.length && (
                    <p className="form-error">
                      Cadastre uma especialidade com serviço ativo em outra unidade deste município.
                    </p>
                  )}
                </div>
              )}
              <div className="form-actions">
                <Primary pending={finish.isPending}>
                  {refer
                    ? "Salvar e enviar encaminhamento"
                    : "Salvar resultado"}
                </Primary>
              </div>
            </form>
          )}
          {item.outcome && (
            <section className="card form-card mt">
              <h2>Resultado registrado</h2>
              <Tag tone={item.outcome}>{outcomeLabels[item.outcome]}</Tag>
              <p className="text-block">{item.notes}</p>
              <p className="muted">Encerrado em {date(item.closedAt)}</p>
              {item.status === "referred" && (
                <Link className="text-link" to="/referrals">
                  Acompanhar encaminhamento <FiArrowRight />
                </Link>
              )}
            </section>
          )}
          {item.status === "in_progress" && !canFinish && (
            <div className="info-note mt">
              Este atendimento está sob responsabilidade de outro profissional.
            </div>
          )}
        </div>
        <section className="card timeline-card">
          <h2>Histórico do protocolo</h2>
          <ol className="timeline">
            {events.map((event) => (
              <li key={event.id}>
                <time>{date(event.createdAt)}</time>
                <strong>{event.title}</strong>
                <p>{event.detail}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
