import { useState, type FormEvent } from "react";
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
  const [serviceId, setService] = useState("");
  const [priority, setPriority] = useState("standard");
  const [requestId] = useState(() => crypto.randomUUID());
  const action = useAction(
    () =>
      gateway.createAppointment({
        citizenName: name,
        cpf,
        demand,
        description,
        unitId,
        serviceId,
        priority,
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
  const service = allowed.find((s) => s.id === serviceId);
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
            title="Nenhum serviço disponível para o seu acesso"
            description={
              user?.role === "attendant"
                ? "Peça ao administrador o vínculo com uma unidade e serviço ativos."
                : "Cadastre um município ativo, suas unidades e os serviços prestados."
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
                  <p>Informe o nome e o CPF de quem busca atendimento.</p>
                </div>
              </div>
              <div className="form-grid">
                <Field label="CPF" required>
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="000.000.000-00"
                    maxLength={14}
                    value={cpf}
                    onChange={(e) => {
                      const n = e.target.value.replace(/\D/g, "").slice(0, 11);
                      setCpf(
                        n
                          .replace(/(\d{3})(\d)/, "$1.$2")
                          .replace(/(\d{3})(\d)/, "$1.$2")
                          .replace(/(\d{3})(\d{1,2})$/, "$1-$2"),
                      );
                    }}
                  />
                </Field>
                <Field label="Nome completo" required>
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
              <h2 className="form-title">Demanda e serviço</h2>
              <div className="form-grid">
                <Field label="Unidade" required>
                  <select
                    required
                    value={unitId}
                    onChange={(e) => {
                      setUnit(e.target.value);
                      setService("");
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
                <Field label="Serviço desejado" required>
                  <select
                    required
                    value={serviceId}
                    onChange={(e) => setService(e.target.value)}
                    disabled={!unitId}
                  >
                    <option value="">Selecione o serviço</option>
                    {allowed
                      .filter((s) => s.unitId === unitId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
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
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                >
                  <option value="standard">Padrão</option>
                  <option value="priority">Prioritário</option>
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
                  equipe do serviço.
                </p>
                <dl>
                  <div>
                    <dt>Unidade</dt>
                    <dd>{unit?.name ?? "Selecione"}</dd>
                  </div>
                  <div>
                    <dt>Serviço</dt>
                    <dd>{service?.name ?? "Selecione"}</dd>
                  </div>
                  <div>
                    <dt>Prioridade</dt>
                    <dd>
                      {priority === "priority" ? "Prioritário" : "Padrão"}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="info-note">
                <FiInfo />
                <span>
                  A equipe vinculada ao serviço recebe uma notificação após o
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
