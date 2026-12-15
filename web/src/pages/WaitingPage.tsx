import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { FiClock, FiMaximize, FiVolume2, FiVolumeX, FiActivity } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { ticket } from "../components/ui";
import "./waiting.css";

const time = (value: string) => new Date(value).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
export function WaitingPage() {
  const { key = "" } = useParams();
  const { gateway } = useApp();
  const client = useQueryClient();
  const [connection, setConnection] = useState("Conectando");
  const [sound, setSound] = useState(false);
  const [clock, setClock] = useState(new Date());
  const [fullscreenError, setFullscreenError] = useState("");
  const announced = useRef(new Set<string>());
  const initialized = useRef(false);
  const query = useQuery({ queryKey: ["waiting-board", key], queryFn: () => gateway.waitingBoard(key),
    enabled: /^[a-f0-9]{64}$/.test(key), refetchInterval: 15000, retry: false });
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const api = import.meta.env.VITE_API_URL?.trim();
    const origin = import.meta.env.VITE_SOCKET_URL?.trim() || (api ? new URL(api, window.location.origin).origin : window.location.origin);
    const socket = io(origin + "/waiting", {
      auth: { key }, withCredentials: true,
      transports: import.meta.env.VITE_SOCKET_POLLING === "true"
        ? ["polling"] : ["polling", "websocket"],
    });
    const refresh = () => void client.invalidateQueries({ queryKey: ["waiting-board", key] });
    socket.on("connect", () => { setConnection("Ao vivo"); refresh(); });
    socket.on("queue:changed", refresh);
    socket.on("disconnect", () => setConnection("Reconectando"));
    socket.on("connect_error", () => { setConnection("Reconectando"); refresh(); });
    socket.on("panel:unavailable", () => { setConnection("Indisponível"); refresh(); });
    return () => { socket.disconnect(); };
  }, [key, client]);
  useEffect(() => {
    const calls = query.data?.current;
    if (!calls) return;
    const fresh = calls.filter((call) => !announced.current.has(call.id));
    if (initialized.current && sound && "speechSynthesis" in window && fresh[0]) {
      const call = fresh[0];
      const utterance = new SpeechSynthesisUtterance(`Senha ${ticket(call.ticket)}. ${call.serviceName}. Dirija-se a ${call.destination}.`);
      utterance.lang = "pt-BR";
      window.speechSynthesis.speak(utterance);
    }
    for (const call of calls) announced.current.add(call.id);
    if (announced.current.size > 500) announced.current = new Set(calls.map((c) => c.id));
    initialized.current = true;
  }, [query.data, sound]);
  useEffect(() => () => { window.speechSynthesis?.cancel(); }, []);
  if (!/^[a-f0-9]{64}$/.test(key) || query.error) return <div className="waiting-unavailable"><h1>Painel indisponível</h1><p>{query.error?.message ?? "Solicite o link da unidade à recepção."}</p><button className="button" onClick={() => void query.refetch()}>Tentar novamente</button></div>;
  if (!query.data) return <div className="waiting-unavailable" role="status">Carregando painel de espera...</div>;
  const board = query.data;
  const current = board.current[0];
  const statuses = { called: "Chamando", arrived: "Compareceu", missed: "Não compareceu", recalled: "Chamada repetida" };
  return <div className="waiting-screen">
    <header className="waiting-header"><div><span className="waiting-brand">VigIA <b>SUAS</b> / PAINEL DE ESPERA</span><h1>{board.unit.name}</h1><p>{board.unit.municipality}</p></div>
      <div className="waiting-header-actions"><span className="waiting-live"><i />{connection}</span><strong>{clock.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</strong>
        <button aria-label={sound ? "Desativar avisos por voz" : "Ativar avisos por voz"} disabled={!("speechSynthesis" in window)} onClick={() => {
          if (!sound) { const message = new SpeechSynthesisUtterance("Avisos de senha ativados"); message.lang = "pt-BR"; window.speechSynthesis.speak(message); }
          else window.speechSynthesis.cancel(); setSound(!sound);
        }}>{sound ? <FiVolume2 /> : <FiVolumeX />} Som {sound ? "ligado" : "desligado"}</button>
        <button aria-label="Tela cheia" onClick={async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); } catch { setFullscreenError("Use F11 para abrir em tela cheia."); } }}><FiMaximize /></button>
      </div></header>
    {fullscreenError && <p className="waiting-tip">{fullscreenError}</p>}
    <main className="waiting-grid">
      <section className="waiting-call" aria-live="polite" key={current?.id ?? "idle"}>
        <span className="waiting-kicker"><FiActivity /> {current ? "SENHA CHAMADA" : "AGUARDE SUA CHAMADA"}</span>
        <div className="waiting-number">{current ? ticket(current.ticket) : "—"}</div>
        <h2>{current?.serviceName ?? "Em breve será a sua vez"}</h2><div className="waiting-destination">{current?.destination ?? "Acompanhe sua posição ao lado"}</div>
        {board.current.length > 1 && <div className="waiting-other-calls">{board.current.slice(1).map((c) => <div key={c.id}><strong>{ticket(c.ticket)}</strong><span>{c.serviceName} · {c.destination}</span></div>)}</div>}
      </section>
      <section className="waiting-queue"><div className="waiting-section-title"><div><span className="waiting-kicker">ORDEM DE ESPERA</span><h2>Próximas senhas</h2></div><span>{board.queue.length} aguardando</span></div>
        <div className="waiting-queue-scroll">{!board.queue.length ? <p className="waiting-empty">Nenhuma senha aguardando no momento.</p> : board.queue.map((a) => <div className="waiting-row" key={a.ticket}><strong>{ticket(a.ticket)}</strong><div><span>{a.serviceName}</span><small>{a.priority === "priority" ? "Prioritário · " : ""}{a.position}º neste serviço</small></div><b>{a.position}º</b></div>)}</div>
        <p className="waiting-footnote">A posição é por serviço e pode mudar com a chegada de fichas prioritárias.</p>
      </section>
      <section className="waiting-history"><div className="waiting-section-title"><div><span className="waiting-kicker">ACOMPANHE AS CHAMADAS</span><h2>Histórico de hoje</h2></div><FiClock /></div>
        <div className="waiting-history-list">{!board.history.length ? <p className="waiting-empty">As chamadas concluídas aparecerão aqui.</p> : board.history.map((c) => <article className={c.result === "missed" ? "missed" : ""} key={c.id}><strong>{ticket(c.ticket)}</strong><div><span>{c.serviceName}</span><small>{c.destination} · {time(c.calledAt)}</small></div><b>{statuses[c.result]}</b></article>)}</div>
      </section>
    </main><footer className="waiting-footer">Tenha sua ficha em mãos. Se não compareceu à chamada, procure a recepção.<span>Atualizado às {time(board.updatedAt)}</span></footer>
  </div>;
}
