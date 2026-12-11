import { CitizenSearch } from "../components/CitizenSearch";
import { RefreshButton } from "../components/RefreshButton";
import { matchesCitizen } from "../application/citizen-search";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiArrowRight, FiSend } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { useAction, useCatalog } from "../application/queries";
import type { ReferralView } from "../domain/gateway";
import {
  Header,
  Loading,
  ErrorState,
  Empty,
  Tag,
  Modal,
  date,
} from "../components/ui";

export function ReferralsPage() {
  const { gateway, notice, user } = useApp();
  const catalog = useCatalog();
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["referrals"],
    queryFn: () => gateway.referrals(),
    refetchInterval: 30000,
  });
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState("pending");
  const [municipalityId, setMunicipalityId] = useState("");
  const [selected, setSelected] = useState<ReferralView | null>(null);
  const history = useQuery({
    queryKey: ["referral-history", selected?.id],
    queryFn: () => gateway.referralHistory(selected!.id),
    enabled: !!selected,
  });
  const accept = useAction(
    (id: string) => gateway.accept(id),
    (item) => {
      notice("Encaminhamento aceito. Continuidade adicionada à fila.");
      setSelected(null);
      navigate("/appointments/" + item.id);
    },
  );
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
    (r) => (!municipalityId || r.origin.municipalityId === municipalityId) && (tab === "all" || r.status === tab) && matchesCitizen(r.origin, search),
  );
  const serviceName = (id: string | null) => {
    if (!id) return "Serviço a definir";
    const known = query.data?.find((r) => r.origin.serviceId === id || r.destinationServiceId === id);
    const label = known?.origin.serviceId === id ? known.originLabel : known?.destinationLabel;
    if (label) return label;
    const s = catalog.data?.services.find((s) => s.id === id);
    return (
      catalog.data?.units.find((u) => u.id === s?.unitId)?.name +
      " · " +
      s?.name
    );
  };
  return (
    <>
      <Header
        action={<RefreshButton queries={[query, catalog, ...(selected ? [history] : [])]} />}
        title="Encaminhamentos"
        description="Acompanhe o envio e o recebimento de demandas entre unidades."
      />
      {user?.role === "master" && <div className="report-filters">
        <label>Município
          <select aria-label="Filtrar município" value={municipalityId} onChange={(event) => setMunicipalityId(event.target.value)}>
            <option value="">Todos os municípios</option>
            {catalog.data?.municipalities.map((municipality) => <option key={municipality.id} value={municipality.id}>{municipality.name} · {municipality.state}</option>)}
          </select>
        </label>
      </div>}
      <div className="card">
        <div className="table-toolbar wrap directory-toolbar"><CitizenSearch value={search} onChange={setSearch} /><span className="muted">{rows.length} registros</span></div>
        <div className="tabs">
          {[
            { id: "pending", label: "Aguardando aceite" },
            { id: "accepted", label: "Recebidos na fila" },
            { id: "all", label: "Todos" },
          ].map((t) => (
            <button
              className={tab === t.id ? "active" : ""}
              key={t.id}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {!rows.length ? (
          <Empty
            title="Nenhum encaminhamento neste filtro"
            description="Os encaminhamentos aparecem após o registro do resultado na unidade de origem."
          />
        ) : (
          <div className="referral-list">
            {rows.map((r) => (
              <button
                key={r.id}
                className="referral-item"
                onClick={() => setSelected(r)}
              >
                <span className="icon-tile">
                  <FiSend />
                </span>
                <div>
                  <strong>{r.origin.citizenName}</strong>
                  <small>
                    {r.origin.protocol} · {date(r.createdAt)}
                  </small>
                  <p>
                    {serviceName(r.origin.serviceId)} <FiArrowRight />{" "}
                    {r.destinationLabel}
                  </p>
                </div>
                <Tag tone={r.status === "pending" ? "partial" : "resolved"}>
                  {r.status === "pending"
                    ? "Aguardando aceite"
                    : "Recebido na fila"}
                </Tag>
                <FiArrowRight />
              </button>
            ))}
          </div>
        )}
      </div>
      {selected && (
        <Modal
          title="Continuidade do atendimento"
          onClose={() => {
            if (!accept.isPending) setSelected(null);
          }}
        >
          <div className="modal-body">
            <div className="case-ribbon">
              <div>
                <strong>{selected.origin.citizenName}</strong>
                <small>{selected.origin.protocol}</small>
              </div>
            </div>
            <dl className="details">
              <div>
                <dt>Origem</dt>
                <dd>{serviceName(selected.origin.serviceId)}</dd>
              </div>
              <div>
                <dt>Destino</dt>
                <dd>{selected.destinationLabel}</dd>
              </div>
              <div>
                <dt>Situação</dt>
                <dd>
                  {selected.status === "pending"
                    ? "Aguardando aceite"
                    : "Aceito em " + date(selected.acceptedAt)}
                </dd>
              </div>
            </dl>
            <div className="info-note">
              <div>
                <strong>Solicitação da origem</strong>
                <p className="text-block">{selected.reason}</p>
              </div>
            </div>
            <h3>Histórico do protocolo</h3>
            {history.isLoading ? (
              <Loading />
            ) : history.error ? (
              <ErrorState error={history.error} />
            ) : (
              <ol className="timeline">
                {history.data?.map((e) => (
                  <li key={e.id}>
                    <time>{date(e.createdAt)}</time>
                    <strong>{e.title}</strong>
                    <p>{e.detail}</p>
                  </li>
                ))}
              </ol>
            )}
            <div className="form-actions">
              {selected.status === "pending" && selected.canReceive ? (
                <button
                  className="button primary"
                  disabled={accept.isPending}
                  onClick={() => accept.mutate(selected.id)}
                >
                  {accept.isPending
                    ? "Recebendo…"
                    : "Assumir e colocar na fila"}
                  <FiArrowRight />
                </button>
              ) : selected.status === "accepted" && selected.canReceive ? (
                <Link
                  className="button primary"
                  to={"/appointments/" + selected.nextAppointmentId}
                >
                  Abrir continuidade <FiArrowRight />
                </Link>
              ) : (
                <p className="muted">
                  A equipe vinculada à especialidade de destino pode aceitar a
                  solicitação.
                </p>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
