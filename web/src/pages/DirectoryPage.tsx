import { useState, type FormEvent } from "react";
import { FiEdit2, FiEye, FiEyeOff, FiPlus, FiSearch, FiTrash2, FiLock, FiUnlock, FiAlertTriangle } from "react-icons/fi";
import { useQuery } from "@tanstack/react-query";
import {
  roleLabels,
  isMunicipalStaff,
  type Assignment,
  type PublicUser,
  type Municipality,
  type Unit,
  type Service,
  type Specialty,
  type Role,
} from "@vigia/contracts";
import { useApp } from "../contexts/AppContext";
import { useAction, useCatalog } from "../application/queries";
import {
  Header,
  Field,
  Primary,
  Tag,
  Modal,
  Loading,
  ErrorState,
  Empty,
} from "../components/ui";
import { LocationFields } from "../components/LocationFields";
import { RefreshButton } from "../components/RefreshButton";

type Resource = "municipalities" | "users" | "units" | "services";
type RecordItem = Municipality | PublicUser | Unit | Service | Specialty;
interface Draft {
  id?: string;
  name: string;
  active: boolean;
  state: string;
  ibgeCode: string;
  address: string;
  priorityGroups: string[];
  municipalityId: string;
  email: string;
  password: string;
  specialtyId: string;
  room: string;
  rooms: string[];
  relatedServices: { id?: string; name: string; active: boolean }[];
  role: Role;
  adminId: string;
  unitId: string;
  assignments: Assignment[];
}
const metadata = {
  municipalities: {
    title: "Municípios",
    description: "Cadastre os municípios que utilizam a plataforma.",
    singular: "município",
  },
  users: {
    title: "Usuários e acessos",
    description: "Defina responsabilidades e vínculos de acesso.",
    singular: "usuário",
  },
  units: {
    title: "Unidades",
    description: "Organize as unidades de atendimento do município.",
    singular: "unidade",
  },
  services: {
    title: "Serviços prestados",
    description: "Cadastre especialidades, salas de atendimento e os serviços relacionados.",
    singular: "especialidade",
  },
};
export function DirectoryPage({ resource }: { resource: Resource }) {
  const { gateway, user, notice } = useApp();
  const catalog = useCatalog();
  const [search, setSearch] = useState("");
  const [municipalityFilter, setMunicipalityFilter] = useState("");
  const users = useQuery({
    queryKey: ["users", user?.id],
    queryFn: () => gateway.users(),
    enabled: resource === "users" || (resource === "municipalities" && user?.role === "master"),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [userDecision, setUserDecision] = useState<{ target: PublicUser; action: "delete" | "block" | "unblock" } | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [scopeDeletion, setScopeDeletion] = useState<{ resource: "municipalities" | "units"; target: RecordItem } | null>(null);
  const [scopeConfirmation, setScopeConfirmation] = useState("");
  const removeScope = useAction((decision: { resource: "municipalities" | "units"; target: RecordItem }) => gateway.deleteDirectory(decision.resource, decision.target.id, scopeConfirmation), () => {
    setScopeDeletion(null); setScopeConfirmation(""); notice("Cadastro e dados vinculados excluídos.");
  });
  const manage = useAction((decision: { target: PublicUser; action: "delete" | "block" | "unblock" }) => gateway.manageUser(decision.target.id, decision.action), (result) => {
    const label = userDecision?.action === "delete" ? "excluído(s)" : userDecision?.action === "block" ? "bloqueado(s)" : "desbloqueado(s)";
    setUserDecision(null);
    setDeleteConfirmation("");
    notice(`${result.affected} usuário(s) ${label}.`);
  });
  const info = metadata[resource];
  const action = useAction(
    (data: Draft) => {
      const common = { name: data.name, active: data.active };
      if (resource === "services") return gateway.saveSpecialty({ ...common, unitId: data.unitId, rooms: data.rooms, services: data.relatedServices }, data.id);
      const body = {
        municipalities: { ...common, state: data.state, ibgeCode: data.ibgeCode || null },
        units: {
          ...common,
          address: data.address,
          priorityGroups: data.priorityGroups.map((group) => group.trim()).filter(Boolean),
          municipalityId: data.municipalityId || undefined,
        },
        users: {
          ...common,
          email: data.email,
          password: data.password || undefined,
          role: data.role,
          specialtyId: data.role === "attendant" ? data.specialtyId || null : null,
          room: data.role === "attendant" ? data.room || null : null,
          municipalityId: data.municipalityId || null,
          ...(data.role !== "master" && data.ibgeCode ? { state: data.state, ibgeCode: data.ibgeCode } : {}),
          adminId: data.adminId || null,
          unitId: data.role === "attendant" || data.role === "receptionist" || data.role === "coordinator" ? data.unitId || null : null,
          assignments: [],
        },
      }[resource];
      return gateway.save(resource, body, data.id);
    },
    () => {
      setDraft(null);
      notice("Cadastro salvo.");
    },
  );
  if (catalog.isLoading || (resource === "users" && users.isLoading))
    return <Loading />;
  const error = catalog.error || (resource === "users" ? users.error : null);
  if (error)
    return (
      <ErrorState
        error={error}
        retry={() => {
          void catalog.refetch();
          void users.refetch();
        }}
      />
    );
  const data = catalog.data!;
  const rows: RecordItem[] = resource === "users" ? (users.data ?? []) : resource === "services" ? data.specialties : data[resource];
  const normalizedSearch = search.trim().toLocaleLowerCase("pt-BR");
  const visible = rows.filter((row) => {
    const matchesName = row.name.toLocaleLowerCase("pt-BR").includes(normalizedSearch);
    const matchesEmail = "email" in row && row.email.toLocaleLowerCase("pt-BR").includes(normalizedSearch);
    if (resource === "users") {
      return (matchesName || matchesEmail) &&
        (user?.role !== "master" || !municipalityFilter || ("municipalityId" in row && row.municipalityId === municipalityFilter));
    }
    return matchesName || matchesEmail;
  });
  function edit(item?: RecordItem) {
    setShowPassword(false);
    const municipality = item && "municipalityId" in item ? data.municipalities.find((m) => m.id === item.municipalityId)
      : user?.municipalityId ? data.municipalities.find((m) => m.id === user.municipalityId) : undefined;
    const relatedServices = item && "unitId" in item && resource === "services"
      ? data.services.filter((service) => service.specialtyId === item.id).map(({ id, name, active }) => ({ id, name, active }))
      : [];
    setDraft({
      name: item?.name ?? "",
      active: item?.active ?? true,
      id: item?.id,
      state: item && "state" in item ? item.state : municipality?.state ?? "",
      ibgeCode: item && "ibgeCode" in item ? item.ibgeCode ?? "" : municipality?.ibgeCode ?? "",
      address: item && "address" in item ? item.address : "",
      priorityGroups: item && "priorityGroups" in item ? [...(item.priorityGroups ?? [])] : [],
      municipalityId:
        item && "municipalityId" in item
          ? (item.municipalityId ?? "")
          : (user?.municipalityId ?? ""),
      email: item && "email" in item ? item.email : "",
      password: "",
      specialtyId: item && "specialtyId" in item ? item.specialtyId ?? "" : "",
      room: item && "room" in item ? item.room ?? "" : "",
      rooms: item && "rooms" in item && Array.isArray(item.rooms) ? item.rooms : resource === "services" ? [""] : [],
      relatedServices: resource === "services" && !relatedServices.length ? [{ name: "", active: true }] : relatedServices,
      role: item && "role" in item ? item.role : "attendant",
      adminId:
        item && "adminId" in item
          ? (item.adminId ?? "")
          : user?.role === "admin"
            ? user.id
            : "",
      unitId: item && "unitId" in item ? item.unitId ?? "" : "",
      assignments: item && "assignments" in item ? [...item.assignments] : [],
    });
  }
  const update = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  const draftMunicipality = draft?.municipalityId || user?.municipalityId;
  const availableUnits = data.units.filter(
    (u) =>
      (u.active || draft?.assignments.some((a) => a.unitId === u.id)) &&
      (!draftMunicipality || u.municipalityId === draftMunicipality),
  );
  const availableSpecialties = data.specialties.filter((specialty) =>
    specialty.unitId === draft?.unitId && (specialty.active || specialty.id === draft?.specialtyId));
  const selectedSpecialty = data.specialties.find((specialty) => specialty.id === draft?.specialtyId);
  const admins = (users.data ?? []).filter(
    (u) =>
      u.role === "admin" &&
      (u.active || u.id === draft?.adminId) &&
      u.municipalityId === draftMunicipality,
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (draft) action.mutate(draft);
  }
  const searchControl = <label className="search-input">
    <FiSearch aria-hidden="true" />
    <input
      aria-label={resource === "users" ? "Buscar usuário por nome ou e-mail" : "Buscar cadastro"}
      value={search}
      onChange={(event) => setSearch(event.target.value)}
      placeholder={resource === "users" ? "Buscar por nome ou e-mail" : "Buscar por nome"}
    />
  </label>;
  return (
    <>
      <Header
        title={info.title}
        description={info.description}
        action={
          <div className="directory-header-actions">
          {resource === "users" && <RefreshButton queries={[users, catalog]} />}
          <button className="button primary" onClick={() => edit()}>
            <FiPlus />
            Cadastrar {info.singular}
          </button>
          </div>
        }
      />
      <div className="card">
        <div className={`table-toolbar wrap directory-toolbar${resource === "users" ? " users-toolbar" : ""}`}>
          {resource === "users" && user?.role === "master" && <label className="directory-filter-field">
            <span>Município</span>
            <select aria-label="Filtrar usuários por município" value={municipalityFilter} onChange={(event) => setMunicipalityFilter(event.target.value)}>
              <option value="">Todos os municípios</option>
              {data.municipalities.map((municipality) => <option key={municipality.id} value={municipality.id}>
                {municipality.name} · {municipality.state}
              </option>)}
            </select>
          </label>}
          {resource === "users" ? <div className="directory-search-field">
            <span>Buscar usuário</span>
            {searchControl}
          </div> : searchControl}
          <span className="muted directory-record-count" aria-live="polite">{visible.length} registros</span>
        </div>
        {!visible.length ? (
          <Empty />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>
                    {resource === "users"
                      ? "Nível de acesso"
                      : resource === "municipalities"
                        ? "UF"
                        : "Vínculo"}
                  </th>
                  <th>Situação</th>
                  {resource === "municipalities" && <th>Usuários</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name}</strong>
                      {"email" in row && <small>{row.email}</small>}
                      {"address" in row && row.address && (
                        <small>{row.address}</small>
                      )}
                    </td>
                    <td>
                      {"role" in row ? (
                        <>
                          <span>{roleLabels[row.role]}</span>
                          <small>
                            {data.municipalities.find(
                              (m) => m.id === row.municipalityId,
                            )?.name ?? "Plataforma"}
                            {row.role === "attendant"
                              ? " · " + (data.specialties.find((specialty) => specialty.id === row.specialtyId)?.name || "Sem especialidade vinculada")
                              : ""}
                          </small>
                        </>
                      ) : "state" in row ? (
                        row.state
                      ) : "unitId" in row ? (
                        <>
                          {data.units.find((u) => u.id === row.unitId)?.name}
                          {resource === "services" && "rooms" in row && <small>Salas: {row.rooms.join(", ")}</small>}
                          {resource === "users" && "room" in row && row.room && <small>Sala: {row.room}</small>}
                          {resource === "services" && <small>{data.services.filter((service) => service.specialtyId === row.id && service.active).map((service) => service.name).join(", ") || "Sem serviços ativos"}</small>}
                        </>
                      ) : (
                        data.municipalities.find(
                          (m) => m.id === row.municipalityId,
                        )?.name
                      )}
                    </td>
                    <td>
                      <Tag tone={row.active ? "resolved" : "unresolved"}>
                        {row.active ? "Ativo" : "Desativado"}
                      </Tag>
                    </td>
                    {"state" in row && <td>{users.isPending ? "Carregando..." : users.error ? <button className="button" onClick={() => void users.refetch()}>Recarregar usuários</button> : (users.data ?? []).filter((u) => u.municipalityId === row.id).length}</td>}
                    <td>
                      <div className="user-row-actions"><button
                        className="icon-button"
                        onClick={() => edit(row)}
                        aria-label={"Editar " + row.name}
                      >
                        <FiEdit2 />
                      </button>
                      {(resource === "municipalities" && user?.role === "master" || resource === "units" && (user?.role === "master" || user?.role === "admin")) && <button type="button" className="icon-button danger" title={`Excluir ${row.name}`} aria-label={`Excluir ${row.name}`} onClick={() => { removeScope.reset(); setScopeConfirmation(""); setScopeDeletion({ resource: resource as "municipalities" | "units", target: row }); }}><FiTrash2 /></button>}
                      {resource === "users" && user?.role === "master" && "role" in row && row.id !== user.id && <>
                        <button type="button" className="icon-button" disabled={manage.isPending} title={row.active ? "Bloquear usuário" : "Desbloquear usuário"} aria-label={`${row.active ? "Bloquear" : "Desbloquear"} ${row.name}`} onClick={() => { manage.reset(); setUserDecision({ target: row, action: row.active ? "block" : "unblock" }); }}>{row.active ? <FiLock /> : <FiUnlock />}</button>
                        <button type="button" className="icon-button remove-row-button" disabled={manage.isPending} title="Excluir usuário" aria-label={`Excluir ${row.name}`} onClick={() => { manage.reset(); setDeleteConfirmation(""); setUserDecision({ target: row, action: "delete" }); }}><FiTrash2 /></button>
                      </>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {userDecision && <Modal title={userDecision.action === "delete" ? "Excluir usuário" : userDecision.action === "block" ? "Bloquear usuário" : "Desbloquear usuário"} onClose={() => { if (!manage.isPending) setUserDecision(null); }}>
        <form className="modal-body confirmation-body" onSubmit={(event) => { event.preventDefault(); if (!manage.isPending && (userDecision.action !== "delete" || deleteConfirmation === "EXCLUIR")) manage.mutate(userDecision); }}>
          <div className="account-delete-warning"><FiAlertTriangle /><p>Deseja realmente {userDecision.action === "delete" ? "excluir" : userDecision.action === "block" ? "bloquear" : "desbloquear"} <strong>{userDecision.target.name}</strong>?</p></div>
          {userDecision.target.role === "admin" && <p><strong>Esta ação também será aplicada a todos os usuários de {data.municipalities.find((item) => item.id === userDecision.target.municipalityId)?.name ?? "seu município"}, incluindo outros administradores e contas inativas.</strong></p>}
          <p>{userDecision.action === "delete" ? "A exclusão é irreversível. Os históricos de atendimento serão preservados." : userDecision.action === "block" ? "Os acessos serão bloqueados e as sessões abertas serão encerradas imediatamente." : "As contas afetadas poderão entrar novamente. Contas excluídas não serão restauradas."}</p>
          {userDecision.action === "delete" && <Field label="Digite EXCLUIR para confirmar" required><input autoComplete="off" spellCheck={false} pattern="EXCLUIR" required disabled={manage.isPending} value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} /></Field>}
          {manage.error && <p className="form-error" role="alert">{manage.error.message}</p>}
          <div className="form-actions"><button type="button" autoFocus className="button" disabled={manage.isPending} onClick={() => setUserDecision(null)}>Cancelar</button><button type="submit" className={userDecision.action === "unblock" ? "button primary" : "button danger"} disabled={manage.isPending || (userDecision.action === "delete" && deleteConfirmation !== "EXCLUIR")}>{manage.isPending ? "Aplicando…" : "Confirmar"}</button></div>
        </form>
      </Modal>}
      {scopeDeletion && <Modal title={`Excluir ${scopeDeletion.resource === "municipalities" ? "município" : "unidade"}?`} onClose={() => { if (!removeScope.isPending) setScopeDeletion(null); }}>
        <form className="modal-body confirmation-body" onSubmit={(event) => { event.preventDefault(); if (scopeConfirmation === "EXCLUIR") removeScope.mutate(scopeDeletion); }}>
          <div className="danger-note"><FiAlertTriangle /><span>Excluir permanentemente <strong>{scopeDeletion.target.name}</strong>?</span></div>
          <p>Serão excluídos os usuários vinculados, seus acessos, serviços, especialidades, atendimentos, filas, encaminhamentos, notificações e históricos relacionados{scopeDeletion.resource === "municipalities" ? ", incluindo todas as unidades do município" : ""}.</p>
          <p>Isso também remove os registros que dependem desses usuários ou encaminhamentos em outras unidades. A exclusão é irreversível.</p>
          <Field label="Digite EXCLUIR para confirmar" required><input required autoComplete="off" value={scopeConfirmation} disabled={removeScope.isPending} onChange={(event) => setScopeConfirmation(event.target.value)} /></Field>
          {removeScope.error && <p className="form-error" role="alert">{removeScope.error.message}</p>}
          <div className="form-actions"><button type="button" autoFocus className="button" disabled={removeScope.isPending} onClick={() => setScopeDeletion(null)}>Cancelar</button><button type="submit" className="button danger" disabled={removeScope.isPending || scopeConfirmation !== "EXCLUIR"}>{removeScope.isPending ? "Excluindo..." : "Excluir cadastro e dados"}</button></div>
        </form>
      </Modal>}
      {draft && (
        <Modal
          title={(draft.id ? "Editar " : "Cadastrar ") + info.singular}
          onClose={() => {
            if (!action.isPending) setDraft(null);
          }}
        >
          <form onSubmit={submit} className="modal-body">
            <Field label={resource === "services" ? "Especialidade" : "Nome"} required>
              <input
                required
                maxLength={150}
                minLength={2}
                value={draft.name}
                onChange={(e) => update("name", e.target.value)}
              />
            </Field>
            {resource === "municipalities" && (
              <Field label="UF" required>
                <select
                  required
                  value={draft.state}
                  onChange={(e) => update("state", e.target.value)}
                >
                  <option value="">Selecione</option>
                  {[
                    "AC",
                    "AL",
                    "AP",
                    "AM",
                    "BA",
                    "CE",
                    "DF",
                    "ES",
                    "GO",
                    "MA",
                    "MT",
                    "MS",
                    "MG",
                    "PA",
                    "PB",
                    "PR",
                    "PE",
                    "PI",
                    "RJ",
                    "RN",
                    "RS",
                    "RO",
                    "RR",
                    "SC",
                    "SP",
                    "SE",
                    "TO",
                  ].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
            )}
            {resource === "users" && (
              <>
                <div className="form-grid">
                  <Field label="E-mail" required>
                    <input
                      type="email"
                      required
                      maxLength={254}
                      value={draft.email}
                      onChange={(e) => update("email", e.target.value)}
                    />
                  </Field>
                  <Field
                    label={draft.id ? "Nova senha" : "Senha"}
                    required={!draft.id}
                    hint={
                      draft.id
                        ? "Preencha para redefinir a senha."
                        : "Mínimo de 10 caracteres."
                    }
                  >
                    <span className="password-input">
                      <input
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required={!draft.id}
                        minLength={10}
                        maxLength={128}
                        value={draft.password}
                        onChange={(e) => update("password", e.target.value)}
                      />
                      <button type="button" className="icon-button" aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"} title={showPassword ? "Ocultar senha" : "Mostrar senha"} onClick={() => setShowPassword((show) => !show)}>
                        {showPassword ? <FiEyeOff /> : <FiEye />}
                      </button>
                    </span>
                  </Field>
                </div>
                <Field
                  label="Nível de acesso"
                  required
                  hint={
                    draft.id
                      ? "O nível e o município são definidos na criação."
                      : undefined
                  }
                >
                  <select
                    disabled={!!draft.id}
                    value={draft.role}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        role: e.target.value as Role,
                        state: user?.role === "admin" ? draft.state : "",
                        ibgeCode: user?.role === "admin" ? draft.ibgeCode : "",
                        municipalityId: user?.role === "admin" ? (user.municipalityId ?? "") : "",
                        adminId: user?.role === "admin" ? user.id : "",
                        assignments: [],
                        unitId: "",
                        specialtyId: "",
                        room: "",
                      })
                    }
                  >
                    {(user?.role === "master"
                      ? ["master", "admin", "attendant", "receptionist", "coordinator"]
                      : ["attendant", "receptionist", "coordinator"]
                    ).map((r) => (
                      <option key={r} value={r}>
                        {roleLabels[r as Role]}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            {user?.role === "master" &&
              resource === "units" && (
                <Field label="Município" required>
                  <select
                    required
                    disabled={!!draft.id}
                    value={draft.municipalityId}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        municipalityId: e.target.value,
                        adminId: "",
                        assignments: [],
                      })
                    }
                  >
                    <option value="">Selecione o município</option>
                    {data.municipalities
                      .filter((m) => m.active || m.id === draft.municipalityId)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} · {m.state}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
            {resource === "users" && draft.role !== "master" && <LocationFields
              state={draft.state} ibgeCode={draft.ibgeCode}
              disabled={!!draft.id || user?.role !== "master"}
              municipalityName={data.municipalities.find((m) => m.id === draft.municipalityId)?.name}
              onChange={(state, ibgeCode, name) => {
                const selected = data.municipalities.find((m) => m.ibgeCode === ibgeCode || (m.state === state && m.name.localeCompare(name, "pt-BR", { sensitivity: "base" }) === 0));
                setDraft({ ...draft, state, ibgeCode, municipalityId: selected?.id ?? "", adminId: "", assignments: [], unitId: "", specialtyId: "" });
              }}
            />}
            {resource === "units" && (
              <Field label="Endereço">
                <input
                  maxLength={250}
                  value={draft.address}
                  onChange={(e) => update("address", e.target.value)}
                />
              </Field>
            )}
            {resource === "units" && <fieldset className="assignment-fieldset">
              <legend>Grupos prioritários</legend>
              {draft.priorityGroups.map((group, index) => <div className="related-entry-row" key={index}>
                <Field label={`Grupo ${index + 1}`}><input maxLength={80} value={group} onChange={(event) => update("priorityGroups", draft.priorityGroups.map((value, position) => position === index ? event.target.value : value))} placeholder="Ex.: Gestantes" /></Field>
                <button type="button" className="icon-button remove-row-button" aria-label={`Remover grupo ${index + 1}`} title="Remover grupo" onClick={() => update("priorityGroups", draft.priorityGroups.filter((_, position) => position !== index))}><FiTrash2 /></button>
              </div>)}
              <button type="button" className="button" disabled={draft.priorityGroups.length >= 20} onClick={() => update("priorityGroups", [...draft.priorityGroups, ""])}><FiPlus /> Adicionar grupo prioritário</button>
            </fieldset>}
            {resource === "services" && (
              <>
              <Field label="Unidade" required>
                <select
                  required
                  disabled={!!draft.id}
                  value={draft.unitId}
                  onChange={(e) => update("unitId", e.target.value)}
                >
                  <option value="">Selecione a unidade</option>
                  {data.units
                    .filter((u) => u.active || u.id === draft.unitId)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                        {user?.role === "master"
                          ? " · " +
                            data.municipalities.find(
                              (m) => m.id === u.municipalityId,
                            )?.name
                          : ""}
                      </option>
                    ))}
                </select>
              </Field>
              <fieldset className="assignment-fieldset">
                <legend>Salas de atendimento *</legend>
                <p>Adicione todas as salas desta especialidade. Cada atendente escolherá sua sala ao ser vinculado.</p>
                {draft.rooms.map((room, index) => <div className="related-entry-row" key={`room-${index}`}>
                  <Field label={`Sala ${index + 1}`} required>
                    <input required maxLength={80} value={room} onChange={(e) => update("rooms", draft.rooms.map((item, i) => i === index ? e.target.value : item))} placeholder="Ex.: Sala 2" />
                  </Field>
                  {draft.rooms.length > 1 && <button type="button" className="icon-button remove-row-button" title="Remover sala" aria-label={`Remover sala ${index + 1}`} onClick={() => update("rooms", draft.rooms.filter((_, i) => i !== index))}><FiTrash2 /></button>}
                </div>)}
                <button type="button" className="button" onClick={() => update("rooms", [...draft.rooms, ""])}><FiPlus /> Adicionar sala</button>
              </fieldset>
              <fieldset className="assignment-fieldset">
                <legend>Serviços relacionados *</legend>
                <p>Os atendentes desta especialidade poderão registrar esses serviços ao concluir o atendimento.</p>
                {draft.relatedServices.map((service, index) => <div className="related-entry-row" key={service.id ?? `new-${index}`}>
                  <Field label={`Serviço ${index + 1}`} required>
                    <input required minLength={2} maxLength={150} value={service.name} onChange={(e) => update("relatedServices", draft.relatedServices.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} />
                  </Field>
                  {draft.relatedServices.length > 1 && <button type="button" className="icon-button remove-row-button" title="Remover serviço" aria-label={`Remover serviço ${index + 1}`} onClick={() => update("relatedServices", draft.relatedServices.filter((_, i) => i !== index))}><FiTrash2 /></button>}
                </div>)}
                <button type="button" className="button" onClick={() => update("relatedServices", [...draft.relatedServices, { name: "", active: true }])}><FiPlus /> Adicionar serviço</button>
              </fieldset>
              </>
            )}
            {resource === "users" && isMunicipalStaff(draft.role) && (
              <>
                {draft.role === "attendant" && <>
                  <Field label="Unidade de atuação" required>
                    <select required value={draft.unitId} onChange={(e) => setDraft({ ...draft, unitId: e.target.value, specialtyId: "", room: "", assignments: [] })}>
                      <option value="">Selecione a unidade</option>
                      {availableUnits.filter((u) => u.active && u.municipalityId === draftMunicipality).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Especialidade" required hint="A sala e os serviços prestados vêm do cadastro da especialidade.">
                    <select required value={draft.specialtyId} disabled={!draft.unitId} onChange={(e) => setDraft({ ...draft, specialtyId: e.target.value, room: "" })}>
                      <option value="">Selecione a especialidade</option>
                      {availableSpecialties.map((specialty) => <option key={specialty.id} value={specialty.id}>{specialty.name}</option>)}
                    </select>
                    {selectedSpecialty && <small>Salas disponíveis: {selectedSpecialty.rooms.join(", ")} · Serviços: {data.services.filter((service) => service.specialtyId === selectedSpecialty.id && service.active).map((service) => service.name).join(", ") || "Nenhum serviço ativo"}</small>}
                  </Field>
                  {selectedSpecialty && <Field label="Sala de atendimento" required>
                    <select required value={draft.room} onChange={(e) => update("room", e.target.value)}>
                      <option value="">Selecione a sala</option>
                      {selectedSpecialty.rooms.map((room) => <option key={room} value={room}>{room}</option>)}
                    </select>
                  </Field>}
                </>}
                {user?.role === "master" && (
                  <Field label="Administrador responsável" required>
                    <select
                      required
                      value={draft.adminId}
                      onChange={(e) => update("adminId", e.target.value)}
                    >
                      <option value="">Selecione o admin</option>
                      {admins.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {draft.role === "attendant" && !availableSpecialties.length && draft.unitId && <p className="muted">Cadastre primeiro uma especialidade e seus serviços na página Serviços prestados.</p>}
                {(draft.role === "receptionist" || draft.role === "coordinator") && <>
                  <Field label={draft.role === "coordinator" ? "Unidade do coordenador" : "Unidade da recepção"} required hint={draft.role === "coordinator" ? "O coordenador poderá visualizar somente os dados desta unidade." : "Todos os serviços desta unidade ficam disponíveis automaticamente."}>
                    <select required value={draft.unitId} onChange={(e) => update("unitId", e.target.value)}>
                      <option value="">Selecione a unidade</option>
                      {availableUnits.filter((u) => u.active && u.municipalityId === draftMunicipality).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </Field>
                  {draft.role === "receptionist" && <div className="info-note">A recepção registra atendimentos para qualquer serviço da unidade escolhida e acompanha suas filas e encaminhamentos. Não é necessário selecionar serviços individualmente.</div>}
                </>}
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
                disabled={resource === "users" && !!draft.id && user?.role === "master"}
                checked={draft.active}
                onChange={(e) => update("active", e.target.checked)}
              />{" "}
              Cadastro ativo
            </label>
            {resource === "users" && draft.id && (
              <div className="info-note">
                Salvar alterações encerra as sessões deste usuário para aplicar
                seus novos vínculos.
              </div>
            )}
            <div className="form-actions">
              <button
                className="button"
                type="button"
                onClick={() => setDraft(null)}
                disabled={action.isPending}
              >
                Cancelar
              </button>
              <Primary pending={action.isPending}>Salvar cadastro</Primary>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
