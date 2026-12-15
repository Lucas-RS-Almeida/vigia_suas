import { useEffect, useRef, type ReactNode } from "react";
import { FiX, FiAlertCircle, FiArrowRight, FiInbox, FiClock, FiRefreshCw } from "react-icons/fi";
import { statusLabels, type Status } from "@vigia/contracts";

export const date = (value: string | null | undefined, withTime = true) =>
  value
    ? new Date(value).toLocaleString("pt-BR", {
        timeZone: "America/Recife",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        ...(withTime ? ({ hour: "2-digit", minute: "2-digit" } as const) : {}),
      })
    : "-";
export const ticket = (value: number) =>
  "S-" + value.toString().padStart(3, "0");
export function Header({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </header>
  );
}
export function Badge({ status }: { status: Status }) {
  return (
    <span className={"badge " + status}>
      <i />
      {statusLabels[status]}
    </span>
  );
}
export function Tag({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={"badge " + tone}>{children}</span>;
}
export function Loading({ title = "Carregando informa��es", description = "Estamos preparando seus dados. Aguarde um instante." }: { title?: string; description?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite" aria-atomic="true">
      <div className="loading-content">
        <div className="loading-illustration" aria-hidden="true">
          <span className="loading-orbit" />
          <span className="loading-symbol"><FiClock /></span>
          <span className="loading-satellite"><FiRefreshCw /></span>
        </div>
        <div className="loading-copy">
          <span className="loading-eyebrow">Um momento para conectar</span>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
        <div className="loading-dots" aria-hidden="true"><i /><i /><i /></div>
      </div>
    </div>
  );
}
export function ErrorState({
  error,
  retry,
}: {
  error: Error;
  retry?: () => void;
}) {
  return (
    <div className="empty error" role="alert">
      <FiAlertCircle />
      <h3>N�o foi poss�vel carregar</h3>
      <p>{error.message}</p>
      {retry && (
        <button className="button" onClick={retry}>
          Tentar novamente
        </button>
      )}
    </div>
  );
}
export function Empty({
  title = "Nenhum registro encontrado",
  description = "Os registros aparecer�o aqui ap�s o cadastro.",
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <FiInbox />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Field({
  label,
  children,
  required,
  hint,
}: {
  label: string;
  children: ReactNode;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>
        {label}
        {required && <em> *</em>}
      </span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    const cancel = (event: Event) => {
      event.preventDefault();
      closeRef.current();
    };
    el?.addEventListener("cancel", cancel);
    return () => {
      el?.removeEventListener("cancel", cancel);
      el?.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-top">
        <h2 id="modal-title">{title}</h2>
        <button className="icon-button" aria-label="Fechar" onClick={onClose}>
          <FiX />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Stat({
  label,
  value,
  detail,
  icon,
}: {
  label: string;
  value: number | string;
  detail: string;
  icon: ReactNode;
}) {
  return (
    <section className="card stat">
      <div>
        <span>{label}</span>
        <i>{icon}</i>
      </div>
      <strong>{value}</strong>
      <small>{detail}</small>
    </section>
  );
}
export function Primary({
  children,
  pending = false,
  disabled = false,
}: {
  children: ReactNode;
  pending?: boolean;
  disabled?: boolean;
}) {
  return (
    <button className="button primary" type="submit" disabled={pending || disabled}>
      {pending ? "Salvando." : children}
      {!pending && <FiArrowRight />}
    </button>
  );
}
