import { useState, lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  FiDownload,
  FiFileText,
  FiActivity,
  FiCheckCircle,
  FiSend,
  FiHome,
} from "react-icons/fi";
import type { ApexOptions } from "apexcharts";
import { useApp } from "../contexts/AppContext";
import { useCatalog } from "../application/queries";
import { exportPdf, exportXlsx } from "../infrastructure/export-report";
import { Header, Stat, Loading, Empty, ErrorState } from "../components/ui";

const Chart = lazy(() => import("react-apexcharts"));
export function ReportsPage() {
  const { gateway, notice, user } = useApp();
  const catalog = useCatalog();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [municipality, setMunicipality] = useState("");
  const [compareMunicipality, setCompareMunicipality] = useState("");
  const [unit, setUnit] = useState("");
  const [service, setService] = useState("");
  const [exporting, setExporting] = useState(false);
  const filters = Object.fromEntries(
    Object.entries({ from, to, municipalityId: municipality, unitId: unit, serviceId: service }).filter(
      ([, v]) => v,
    ),
  );
  const query = useQuery({
    queryKey: ["report", filters],
    queryFn: () => gateway.report(filters),
    enabled: !from || !to || from <= to,
  });
  const comparisonFilters = { from, to, municipalityId: compareMunicipality };
  const comparisonQuery = useQuery({
    queryKey: ["report-comparison", comparisonFilters],
    queryFn: () => gateway.report(Object.fromEntries(Object.entries(comparisonFilters).filter(([, value]) => value))),
    enabled: user?.role === "master" && !!municipality && !!compareMunicipality && (!from || !to || from <= to),
  });
  const report = query.data;
  const chartOptions: ApexOptions = {
    chart: {
      toolbar: { show: false },
      fontFamily: "inherit",
      animations: { enabled: false },
    },
    colors: ["#357b60", "#d3a353", "#b46b60"],
    labels: report?.outcomes.map((o) => o.name),
    dataLabels: { enabled: false },
    legend: { position: "bottom", fontSize: "12px" },
    stroke: { width: 0 },
    plotOptions: {
      pie: {
        donut: {
          size: "72%",
          labels: {
            show: true,
            total: {
              show: true,
              label: "Com resultado",
              formatter: () => String(report?.withResult ?? 0),
            },
          },
        },
      },
    },
  };
  async function download(type: "pdf" | "xlsx") {
    if (!report) return;
    setExporting(true);
    try {
      await (type === "pdf" ? exportPdf(report) : exportXlsx(report));
    } catch {
      notice("Não foi possível gerar o arquivo. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }
  return (
    <>
      <Header
        title="Relatórios e indicadores"
        description="Resultados e demandas por data de registro do atendimento."
        action={
          <div className="button-group">
            <button
              className="button"
              disabled={!report || exporting || !!query.error}
              onClick={() => void download("pdf")}
            >
              <FiFileText />
              PDF
            </button>
            <button
              className="button primary"
              disabled={!report || exporting || !!query.error}
              onClick={() => void download("xlsx")}
            >
              <FiDownload />
              Excel
            </button>
          </div>
        }
      />
      <div className="report-filters">
        {user?.role === "master" && <label>Município
          <select aria-label="Filtrar município" value={municipality} onChange={(e) => { setMunicipality(e.target.value); setCompareMunicipality(""); setUnit(""); setService(""); }}>
            <option value="">Todos os municípios</option>
            {catalog.data?.municipalities.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.state}</option>)}
          </select>
        </label>}
        {user?.role === "master" && <label>Comparar com
          <select value={compareMunicipality} disabled={!municipality} onChange={(e) => { setCompareMunicipality(e.target.value); setUnit(""); setService(""); }}>
            <option value="">Selecione outro município</option>
            {catalog.data?.municipalities.filter((item) => item.id !== municipality).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.state}</option>)}
          </select>
        </label>}
        <label>
          De
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Até
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          Unidade
          <select
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              setService("");
            }}
          >
            <option value="">Todas as unidades</option>
            {catalog.data?.units.filter((u) => !municipality || u.municipalityId === municipality).map((u) => (
              <option value={u.id} key={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Serviço
          <select value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">Todos os serviços</option>
            {catalog.data?.services
              .filter((s) => (!unit || s.unitId === unit) && (!municipality || s.municipalityId === municipality))
              .map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      {from && to && from > to ? (
        <div className="form-error">
          O início do período precisa ser anterior ao fim.
        </div>
      ) : query.isLoading ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        report && (
          <>
            {user?.role === "master" && compareMunicipality && <section className="card chart-card municipality-comparison">
              <h2>Comparação entre municípios</h2>
              <p>Indicadores para o mesmo período, considerando todas as unidades de cada município.</p>
              {comparisonQuery.isLoading ? <Loading /> : comparisonQuery.error ? <ErrorState error={comparisonQuery.error} retry={() => void comparisonQuery.refetch()} /> : comparisonQuery.data && <div className="table-wrap"><table>
                <thead><tr><th>Indicador</th><th>{catalog.data?.municipalities.find((item) => item.id === municipality)?.name}</th><th>{catalog.data?.municipalities.find((item) => item.id === compareMunicipality)?.name}</th></tr></thead>
                <tbody>
                  <tr><td>Atendimentos registrados</td><td>{report.total}</td><td>{comparisonQuery.data.total}</td></tr>
                  <tr><td>Com resultado</td><td>{report.withResult}</td><td>{comparisonQuery.data.withResult}</td></tr>
                  <tr><td>Encaminhamentos enviados</td><td>{report.referrals}</td><td>{comparisonQuery.data.referrals}</td></tr>
                  <tr><td>Unidades com registros</td><td>{report.units.length}</td><td>{comparisonQuery.data.units.length}</td></tr>
                </tbody>
              </table></div>}
            </section>}
            <div className="stats-grid">
              <Stat
                label="Atendimentos registrados"
                value={report.total}
                detail="Nos filtros selecionados"
                icon={<FiActivity />}
              />
              <Stat
                label="Com resultado registrado"
                value={report.withResult}
                detail={"De " + report.total + " atendimentos"}
                icon={<FiCheckCircle />}
              />
              <Stat
                label="Encaminhamentos enviados"
                value={report.referrals}
                detail="Entre unidades"
                icon={<FiSend />}
              />
              <Stat
                label="Unidades com registros"
                value={report.units.length}
                detail="No seu escopo de acesso"
                icon={<FiHome />}
              />
            </div>
            <div className="reports-grid">
              <section className="card chart-card">
                <h2>Demandas registradas</h2>
                <p>Motivo da visita · {report.total} registros</p>
                {!report.demands.length ? (
                  <Empty />
                ) : (
                  <div className="bars">
                    {report.demands.slice(0, 8).map((d) => (
                      <div className="bar-row" key={d.name}>
                        <div>
                          <span>{d.name}</span>
                          <strong>{d.total}</strong>
                        </div>
                        <div className="bar-track">
                          <i
                            style={{
                              width:
                                (100 * d.total) /
                                  Math.max(
                                    ...report.demands.map((d) => d.total),
                                  ) +
                                "%",
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <section className="card chart-card">
                <h2>Resultados do atendimento</h2>
                <p>Base de {report.withResult} atendimentos com resultado</p>
                {!report.withResult ? (
                  <Empty
                    title="Nenhum resultado registrado"
                    description="O gráfico aparece após o encerramento dos atendimentos."
                  />
                ) : (
                  <Suspense fallback={<Loading />}>
                    <Chart
                      type="donut"
                      width="100%"
                      height={286}
                      options={chartOptions}
                      series={report.outcomes.map((o) => o.total)}
                    />
                  </Suspense>
                )}
              </section>
            </div>
            <section className="card">
              <div className="section-heading">
                <h2>Indicadores por unidade</h2>
              </div>
              {!report.units.length ? (
                <Empty />
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Unidade</th>
                        <th>Registrados</th>
                        <th>Com resultado</th>
                        <th>Encaminhamentos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.units.map((u) => (
                        <tr key={u.name}>
                          <td>
                            <strong>{u.name}</strong>
                          </td>
                          <td>{u.total}</td>
                          <td>{u.withResult}</td>
                          <td>{u.referrals}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <p className="report-caption">
              Cada passagem por uma unidade conta como um atendimento. A
              continuidade mantém o protocolo e gera uma nova passagem. Período
              no horário de Recife.
            </p>
          </>
        )
      )}
    </>
  );
}
