import { formatDocument } from "@vigia/contracts";
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, Link } from "react-router-dom";
import { FiList, FiInfo } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { useCatalog, useAction } from "../application/queries";
import { WaitingLink } from "../components/WaitingLink";
import {
  Header,
  Field,
  Loading,
  ErrorState,
  Primary,
  Empty,
} from "../components/ui";

export function NewAppointmentPage() {
  const { gateway, user, notice } = useApp();
  const query = useCatalog();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [cpf, setCpf] = useState("");
  const [demand, setDemand] = useState("");
  const [description, setDescription] = useState("");
  const [unitId, setUnit] = useState(user?.role === "receptionist" ? user.unitId ?? "" : "");
  const [specialtyId, setSpecialty] = useState("");
  const [priority, setPriority] = useState("standard");
  const priorityGroups = query.data?.units.find((unit) => unit.id === unitId)?.priorityGroups ?? [];
  const selectedPriority = priority.startsWith("group:") && !priorityGroups.includes(priority.slice(6)) ? "standard" : priority;
  const priorityGroup = selectedPriority.startsWith("group:") ? selectedPriority.slice(6) : null;
  const [requestId] = useState(() => crypto.randomUUID());
  const specialists = useQuery({
    queryKey: ["unit-specialists", unitId],
    queryFn: () => gateway.specialists(unitId),
    enabled: !!unitId,
  });
  const action = useAction(
    () =>
      gateway.createAppointment({
        citizenName: name,
        cpf,
        demand,
        description,
        unitId,
        specialtyId,
        priority: priorityGroup ? "priority" : selectedPriority,
        priorityGroup,
        requestId,
      }),
    (item) => {
      notice(
        "Atendimento registrado. Senha S-" +
          item.ticket.toString().padStart(3, "0"),
      );
      navigate("/appointments/" + item.id);
    },
  );
  if (query.isLoading) return <Loading />;
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const catalog = query.data!;
  const allowed = catalog.services.filter(
    (s) =>
      s.active &&
      (user?.role !== "receptionist" || s.unitId === user.unitId) &&
      catalog.units.some((u) => u.id === s.unitId && u.active) &&
      catalog.municipalities.some(
        (m) => m.id === s.municipalityId && m.active,
      ) &&
      (user?.role !== "attendant" ||
        user.assignments.some(
          (a) => a.serviceId === s.id && a.unitId === s.unitId,
        )),
  );
  const units = catalog.units.filter((u) =>
    allowed.some((s) => s.unitId === u.id),
  );
  const unit = units.find((u) => u.id === unitId);
  const specialist = specialists.data?.find((item) => item.id === specialtyId);
  function submit(event: FormEvent) {
    event.preventDefault();
    action.mutate(undefined);
  }
  return (
    <>
      <Header
        title="Novo atendimento"
        description="Identifique o cidadão e registre o motivo da visita."
      />
      {!allowed.length ? (
        <div className="card">
          <Empty
            title="Nenhuma unidade disponível para o seu acesso"
            description={
              user?.role === "attendant"
                ? "Peça ao administrador o vínculo com uma unidade e serviços ativos."
                : "Cadastre um município ativo, suas unidades e os especialistas com serviços vinculados."
            }
            action={
              user?.role !== "attendant" ? (
                <Link className="button" to="/units">
                  Gerenciar unidades
                </Link>
              ) : undefined
            }
          />
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="content-grid">
            <div className="card form-card">
              <div className="section-heading compact">
                <div>
                  <h2>Dados do cidadão</h2>
                  <p>Informe o nome e o CPF ou CNPJ de quem busca atendimento.</p>
                </div>
              </div>
              <div className="form-grid">
                <Field label="CPF ou CNPJ" required>
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="CPF ou CNPJ"
                    pattern={String.raw`(?:\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2})`}
                    title="Informe um CPF com 11 dígitos ou um CNPJ com 14 dígitos."
                    maxLength={18}
                    value={cpf}
                    onChange={(e) => setCpf(formatDocument(e.target.value))}
                  />
                </Field>
                <Field label="Nome completo ou razão social" required>
                  <input
                    required
                    minLength={2}
                    maxLength={150}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
              </div>
              <hr />
              <h2 className="form-title">Demanda e especialista</h2>
              <div className="form-grid">
                <Field label="Unidade" required>
                  <select
                    required
                    value={unitId}
                    onChange={(e) => {
                      setUnit(e.target.value);
                      setPriority("standard");
                      setSpecialty("");
                    }}
                  >
                    <option value="">Selecione a unidade</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                        {user?.role === "master"
                          ? " · " +
                            catalog.municipalities.find(
                              (m) => m.id === u.municipalityId,
                            )?.name
                          : ""}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Especialidade" required hint="A fila ficará disponível para os atendentes vinculados a esta especialidade.">
                  <select
                    required
                    value={specialtyId}
                    onChange={(e) => setSpecialty(e.target.value)}
                    disabled={!unitId}
                  >
                    <option value="">{specialists.isPending ? "Carregando especialistas…" : "Selecione o especialista"}</option>
                    {specialists.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                  {specialists.error && <button type="button" className="button" onClick={() => void specialists.refetch()}>Tentar carregar especialistas novamente</button>}
                </Field>
              </div>
              <Field label="Demanda" required>
                <input
                  required
                  minLength={3}
                  maxLength={180}
                  value={demand}
                  onChange={(e) => setDemand(e.target.value)}
                  placeholder="Ex.: Atualização cadastral"
                  list="demands"
                />
                <datalist id="demands">
                  <option>Atualização cadastral</option>
                  <option>Orientação sobre benefícios</option>
                  <option>Acompanhamento familiar</option>
                  <option>Benefício eventual</option>
                </datalist>
              </Field>
              <Field label="Descrição da demanda" required>
                <textarea
                  required
                  minLength={5}
                  maxLength={3000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                />
              </Field>
              <Field label="Ordem de atendimento">
                <select
                  value={selectedPriority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="standard">Padrão</option>
                  <option value="priority">Prioritário</option>
                  {priorityGroups.map((group) => <option key={group} value={`group:${group}`}>{group}</option>)}
                </select>
              </Field>
            </div>
            <aside className="side-summary">
              {unitId && <WaitingLink key={unitId} unitId={unitId} />}
              <div className="card routing-card">
                <span className="icon-tile">
                  <FiList />
                </span>
                <h2>Entrada na fila</h2>
                <p>
                  O registro gera uma senha e direciona o atendimento para a
                  fila do especialista escolhido.
                </p>
                <dl>
                  <div>
                    <dt>Unidade</dt>
                    <dd>{unit?.name ?? "Selecione"}</dd>
                  </div>
                  <div>
                    <dt>Especialidade</dt>
                    <dd>{specialist?.name ?? "Selecione"}</dd>
                  </div>
                  <div>
                    <dt>Prioridade</dt>
                    <dd>
                      {priorityGroup ?? (selectedPriority === "priority" ? "Prioritário" : "Padrão")}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="info-note">
                <FiInfo />
                <span>
                  O especialista escolhido recebe uma notificação após o
                  cadastro.
                </span>
              </div>
            </aside>
          </div>
          <div className="form-actions wide">
            <span className="muted">* Campos obrigatórios</span>
            <Link to="/queue" className="button">
              Cancelar
            </Link>
            <Primary pending={action.isPending}>
              Registrar e entrar na fila
            </Primary>
          </div>
        </form>
      )}
    </>
  );
}
