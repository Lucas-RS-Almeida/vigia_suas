import { useLayoutEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiPrinter } from "react-icons/fi";
import { compareQueue } from "@vigia/contracts";
import { useApp } from "../contexts/AppContext";
import { useCatalog, useAppointments } from "../application/queries";
import { Loading, ErrorState, ticket, date } from "../components/ui";
import "./ticket-print.css";
export function TicketPrintPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const requested = params.get("formato");
  const format = requested === "a4" || requested === "58mm" ? requested : "80mm";
  const width = format === "58mm" ? 58 : 80;
  const { gateway } = useApp();
  const query = useQuery({ queryKey: ["appointment", id], queryFn: () => gateway.detail(id) });
  const catalog = useCatalog();
  const appointments = useAppointments();
  const paper = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(160);
  useLayoutEffect(() => {
    if (paper.current) setHeight(Math.max(100, Math.ceil(paper.current.getBoundingClientRect().height * 25.4 / 96) + 8));
  }, [query.data, catalog.data, appointments.data, format]);
  if (query.isPending || catalog.isPending || appointments.isPending) return <Loading />;
  const error = query.error || catalog.error || appointments.error;
  if (error) return <ErrorState error={error} retry={() => { void query.refetch(); void catalog.refetch(); void appointments.refetch(); }} />;
  const item = query.data!.appointment;
  const specialist = query.data!.specialist;
  const unit = catalog.data?.units.find((u) => u.id === item.unitId);
  const municipality = catalog.data?.municipalities.find((m) => m.id === item.municipalityId);
  const service = catalog.data?.services.find((s) => s.id === item.serviceId);
  const position = (appointments.data ?? []).filter((a) => (item.specialistId ? a.specialistId === item.specialistId : a.serviceId === item.serviceId) && a.status === "waiting").sort(compareQueue).findIndex((a) => a.id === item.id) + 1;
  return <div className={`ticket-print-page format-${format}`}>
    <style>{`@page { size: ${format === "a4" ? "A4 portrait" : `${width}mm ${height}mm`}; margin: ${format === "a4" ? "12mm" : "2mm"}; }`}</style>
    <div className="ticket-print-controls"><div><h1>Ficha de atendimento</h1><p>Confira o papel e selecione a impressora na janela de impressão.</p></div>
      <select aria-label="Papel da impressora" value={format} onChange={(e) => setParams({ formato: e.target.value })}>
        <option value="a4">A4 · impressora padrão</option><option value="80mm">Bobina térmica · 80 mm</option><option value="58mm">Bobina térmica · 58 mm</option>
      </select><button className="button primary" onClick={() => window.print()}><FiPrinter /> Imprimir</button>
      <small>Em impressoras térmicas, selecione o papel correspondente, escala de 100% e desative os cabeçalhos e rodapés do navegador.</small>
    </div>
    <article className="ticket-paper" ref={paper}>
      <header><strong>VigIA SUAS</strong><p>{municipality?.name} · {municipality?.state}</p><h2>{unit?.name}</h2><p>{unit?.address}</p></header>
      <div className="ticket-paper-number"><span>SUA SENHA</span><strong>{ticket(item.ticket)}</strong><b>{item.priorityGroup ?? (item.priority === "priority" ? "Prioritário" : "Padrão")}</b></div>
      <dl><div><dt>Especialista</dt><dd>{specialist?.name ? `${specialist.name}${specialist.specialty ? ` · ${specialist.specialty}` : ""}` : service?.name ?? "Atendimento"}</dd></div><div><dt>Cidadão</dt><dd>{item.citizenName}</dd></div><div><dt>{item.cpf.length > 11 ? "CNPJ" : "CPF"}</dt><dd>{item.cpf.length > 11 ? "**.***.***/****-" : "***.***.***-"}{item.cpf.slice(-2)}</dd></div>
        <div><dt>Registrado em</dt><dd>{date(item.createdAt)}</dd></div><div><dt>Protocolo</dt><dd>{item.protocol}</dd></div>
        {position > 0 && <div><dt>Posição nesta fila ao emitir</dt><dd>{position}º</dd></div>}
      </dl><footer><strong>Acompanhe sua senha no painel desta unidade.</strong><p>A ordem pode mudar devido às prioridades. Se perder a chamada, procure a recepção.</p><small>Emissão: {date(new Date().toISOString())}</small></footer>
    </article>
  </div>;
}
