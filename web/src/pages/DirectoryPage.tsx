import { useState, type FormEvent } from "react";
import { FiEdit2, FiPlus, FiSearch } from "react-icons/fi";
import { useQuery } from "@tanstack/react-query";
import {
  roleLabels,
  isMunicipalStaff,
  type Assignment,
  type PublicUser,
  type Municipality,
  type Unit,
  type Service,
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

type Resource = "municipalities" | "users" | "units" | "services";
type RecordItem = Municipality | PublicUser | Unit | Service;
interface Draft {
  id?: string;
  name: string;
  active: boolean;
  state: string;
  ibgeCode: string;
  address: string;
  room: string;
  municipalityId: string;
  email: string;
  password: string;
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
    description: "Defina os serviços oferecidos por cada unidade.",
    singular: "serviço",
  },
};
export function DirectoryPage({ resource }: { resource: Resource }) {
  const { gateway, user, notice } = useApp();
  const catalog = useCatalog();
  const [search, setSearch] = useState("");
  const users = useQuery({
    queryKey: ["users", user?.id],
    queryFn: () => gateway.users(),
    enabled: resource === "users" || (resource === "municipalities" && user?.role === "master"),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const info = metadata[resource];
  const action = useAction(
    (data: Draft) => {
      const common = { name: data.name, active: data.active };
      const body = {
        municipalities: { ...common, state: data.state, ibgeCode: data.ibgeCode || null },
        units: {
          ...common,
          address: data.address,
          municipalityId: data.municipalityId || undefined,
        },
        services: { ...common, unitId: data.unitId, room: data.room.trim() || null },
        users: {
          ...common,
          email: data.email,
          password: data.password || undefined,
          role: data.role,
          municipalityId: data.municipalityId || null,
          ...(data.role !== "master" && data.ibgeCode ? { state: data.state, ibgeCode: data.ibgeCode } : {}),
          adminId: data.adminId || null,
          unitId: data.role === "receptionist" ? data.unitId || null : null,
          assignments: data.role === "attendant" ? data.assignments : [],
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
  const rows: RecordItem[] =
    resource === "users" ? (users.data ?? []) : data[resource];
  const visible = rows.filter(
    (r) =>
      r.name.toLowerCase().includes(search.toLowerCase()) ||
      ("email" in r && r.email.includes(search.toLowerCase())),
  );
  function edit(item?: RecordItem) {
    const municipality = item && "municipalityId" in item ? data.municipalities.find((m) => m.id === item.municipalityId)
      : user?.municipalityId ? data.municipalities.find((m) => m.id === user.municipalityId) : undefined;
    setDraft({
      name: item?.name ?? "",
      active: item?.active ?? true,
      id: item?.id,
      state: item && "state" in item ? item.state : municipality?.state ?? "",
      ibgeCode: item && "ibgeCode" in item ? item.ibgeCode ?? "" : municipality?.ibgeCode ?? "",
      address: item && "address" in item ? item.address : "",
      room: item && "room" in item ? item.room ?? "" : "",
      municipalityId:
        item && "municipalityId" in item
          ? (item.municipalityId ?? "")
          : (user?.municipalityId ?? ""),
      email: item && "email" in item ? item.email : "",
      password: "",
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
  const availableServices = data.services.filter(
    (s) =>
      (s.active || draft?.assignments.some((a) => a.serviceId === s.id)) &&
      availableUnits.some((u) => u.id === s.unitId),
  );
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
  return (
    <>
      <Header
        title={info.title}
        description={info.description}
        action={
          <button className="button primary" onClick={() => edit()}>
            <FiPlus />
            Cadastrar {info.singular}
          </button>
        }
      />
      <div className="card">
        <div className="table-toolbar">
          <label className="search-input">
            <FiSearch />
            <input
              aria-label="Buscar cadastro"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome ou e-mail…"
            />
          </label>
          <span className="muted">{visible.length} registros</span>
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
                              ? " · " + row.assignments.length + " serviços"
                              : ""}
                          </small>
                        </>
                      ) : "state" in row ? (
                        row.state
                      ) : "unitId" in row ? (
                        <>
                          {data.units.find((u) => u.id === row.unitId)?.name}
                          {"room" in row && row.room && <small>Sala: {row.room}</small>}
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
                      <button
                        className="icon-button"
                        onClick={() => edit(row)}
                        aria-label={"Editar " + row.name}
                      >
                        <FiEdit2 />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {draft && (
        <Modal
          title={(draft.id ? "Editar " : "Cadastrar ") + info.singular}
          onClose={() => {
            if (!action.isPending) setDraft(null);
          }}
        >
          <form onSubmit={submit} className="modal-body">
            <Field label="Nome" required>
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
                    <input
                      type="password"
                      autoComplete="new-password"
                      required={!draft.id}
                      minLength={10}
                      maxLength={128}
                      value={draft.password}
                      onChange={(e) => update("password", e.target.value)}
                    />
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
                      })
                    }
                  >
                    {(user?.role === "master"
                      ? ["master", "admin", "attendant", "receptionist"]
                      : ["attendant", "receptionist"]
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
                setDraft({ ...draft, state, ibgeCode, municipalityId: selected?.id ?? "", adminId: "", assignments: [], unitId: "" });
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
              <Field label="Sala de atendimento" hint="Esta sala será anunciada quando uma senha deste serviço for chamada.">
                <input maxLength={80} value={draft.room} onChange={(e) => update("room", e.target.value)} placeholder="Ex.: Sala 2" />
              </Field>
              </>
            )}
            {resource === "users" && isMunicipalStaff(draft.role) && (
              <>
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
                {draft.role === "attendant" && <fieldset className="assignment-fieldset">
                  <legend>Vínculos de unidade e serviço *</legend>
                  <p>O atendente acessa as filas dos serviços selecionados.</p>
                  {availableServices.map((s) => (
                    <label className="check" key={s.id}>
                      <input
                        type="checkbox"
                        checked={draft.assignments.some(
                          (a) => a.serviceId === s.id,
                        )}
                        onChange={(e) =>
                          update(
                            "assignments",
                            e.target.checked
                              ? [
                                  ...draft.assignments,
                                  { unitId: s.unitId, serviceId: s.id },
                                ]
                              : draft.assignments.filter(
                                  (a) => a.serviceId !== s.id,
                                ),
                          )
                        }
                      />
                      <span>
                        <strong>{s.name}</strong>
                        <small>
                          {data.units.find((u) => u.id === s.unitId)?.name}
                        </small>
                      </span>
                    </label>
                  ))}
                  {!availableServices.length && (
                    <p>Cadastre uma unidade e seus serviços ativos.</p>
                  )}
                </fieldset>}
                {draft.role === "receptionist" && <>
                  <Field label="Unidade da recepção" required hint="Todos os serviços desta unidade ficam disponíveis automaticamente.">
                    <select required value={draft.unitId} onChange={(e) => update("unitId", e.target.value)}>
                      <option value="">Selecione a unidade</option>
                      {availableUnits.filter((u) => u.active && u.municipalityId === draftMunicipality).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </Field>
                  <div className="info-note">A recepção registra atendimentos para qualquer serviço da unidade escolhida e acompanha suas filas e encaminhamentos. Não é necessário selecionar serviços individualmente.</div>
                </>}
              </>
            )}
            <label className="check">
              <input
                type="checkbox"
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
