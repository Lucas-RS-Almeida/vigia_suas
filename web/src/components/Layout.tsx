import { NavLink, Outlet, Link } from "react-router-dom";
import { useState } from "react";
import {
  FiGrid,
  FiPlus,
  FiList,
  FiPhoneCall,
  FiBell,
  FiSend,
  FiBarChart2,
  FiUsers,
  FiMapPin,
  FiHome,
  FiLayers,
  FiLogOut,
  FiMenu,
  FiX,
  FiSettings,
} from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import {
  useCatalog,
  useNotifications,
  useAction,
} from "../application/queries";
import { roleLabels, canCreateAppointment, canManageUsers } from "@vigia/contracts";

export function Brand() {
  return (
    <div className="brand">
      <div className="brand-mark">
        <span />
        <span />
        <span />
      </div>
      <div>
        <strong>VigIA SUAS</strong>
        <small>Rede socioassistencial</small>
      </div>
    </div>
  );
}
export function Layout() {
  const { user, logout, connection } = useApp();
  const { data: catalog } = useCatalog();
  const { data: notifications = [] } = useNotifications();
  const [open, setOpen] = useState(false);
  const logOut = useAction(async () => logout());
  const unread = notifications.filter((n) => !n.readAt).length;
  const municipality = catalog?.municipalities.find(
    (m) => m.id === user?.municipalityId,
  );
  const menu = [
    { to: "/", name: "Visão geral", icon: FiGrid, group: "ACOMPANHAMENTO" },
    ...(canCreateAppointment(user?.role) ? [{
      to: "/appointments/new",
      name: "Novo atendimento",
      icon: FiPlus,
      group: "ATENDIMENTO",
    }] : []),
    ...(user?.role === "admin"
      ? [{ to: "/appointments/records", name: "Atendimentos registrados", icon: FiList }]
      : [{ to: "/queue", name: "Fila de atendimento", icon: FiList }]),
    ...(user?.role === "attendant" ? [{ to: "/call-panel", name: "Chamado de senhas", icon: FiPhoneCall, group: "ATENDIMENTO" }] : []),
    ...(user?.role !== "master" ? [{ to: "/notifications", name: "Notificações", icon: FiBell }] : []),
    { to: "/referrals", name: "Encaminhamentos", icon: FiSend },
    { to: "/reports", name: "Relatórios", icon: FiBarChart2, group: "GESTÃO" },
    ...(user?.role === "master"
      ? [
          {
            to: "/municipalities",
            name: "Municípios",
            icon: FiMapPin,
            group: "ADMINISTRAÇÃO",
          },
          { to: "/convites", name: "Convites de acesso", icon: FiSend },
        ]
      : []),
    ...(canManageUsers(user?.role)
      ? [
          { to: "/users", name: "Usuários e acessos", icon: FiUsers },
        ]
      : []),
    ...(user?.role === "admin"
      ? [
          { to: "/units", name: "Unidades", icon: FiHome },
          { to: "/services", name: "Serviços prestados", icon: FiLayers },
        ]
      : []),
    { to: "/minha-conta", name: "Minha conta", icon: FiSettings, group: "CONTA" },
  ];
  return (
    <div className="app-shell">
      {open && (
        <button
          className="menu-overlay"
          onClick={() => setOpen(false)}
          aria-label="Fechar navegação"
        />
      )}
      <aside className={"sidebar " + (open ? "open" : "")}>
        <Brand />
        <button
          className="mobile-close icon-button"
          aria-label="Fechar menu"
          onClick={() => setOpen(false)}
        >
          <FiX />
        </button>
        <nav>
          {menu.map((item) => (
            <div key={item.to}>
              {item.group && <div className="nav-label">{item.group}</div>}
              <NavLink
                end={item.to === "/" || item.to === "/appointments/new"}
                to={item.to}
                onClick={() => setOpen(false)}
              >
                <item.icon />
                {item.name}
                {item.to === "/notifications" && unread > 0 && (
                  <b>{unread > 99 ? "99+" : unread}</b>
                )}
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="sidebar-profile">
          <div className="avatar inverse">
            {user?.name
              .split(" ")
              .slice(0, 2)
              .map((s) => s[0])
              .join("")}
          </div>
          <div>
            <strong>{user?.name}</strong>
            <small>{roleLabels[user!.role]}</small>
          </div>
          <button
            className="icon-button"
            title="Sair"
            aria-label="Sair da conta"
            disabled={logOut.isPending}
            onClick={() => logOut.mutate(undefined)}
          >
            <FiLogOut />
          </button>
        </div>
      </aside>
      <div className="main-shell">
        <div className="topbar">
          <div className="location">
            <button
              className="icon-button mobile-toggle"
              onClick={() => setOpen(true)}
              aria-label="Abrir menu"
            >
              <FiMenu />
            </button>
            <span className="icon-tile">
              <FiHome />
            </span>
            <div>
              <small>
                {user?.role === "master"
                  ? "Gestão da plataforma"
                  : "Município ativo"}
              </small>
              <strong>
                {municipality
                  ? municipality.name + " · " + municipality.state
                  : "Todos os municípios"}
              </strong>
            </div>
          </div>
          <div className="topbar-right">
            <span
              className={
                "live " + (connection === "Tempo real ativo" ? "online" : "")
              }
            >
              <i />
              {connection}
            </span>
            {user?.role !== "master" && <Link
              className="notification-button"
              to="/notifications"
              aria-label={unread + " notificações não lidas"}
            >
              <FiBell />
              {unread > 0 && <b>{unread > 99 ? "99+" : unread}</b>}
            </Link>}
            <div className="avatar">{user?.name.slice(0, 1)}</div>
          </div>
        </div>
        <main className="main">
          <Outlet />
        </main>
        <footer className="app-footer">
          VigIA SUAS <span>Atendimento e articulação da rede municipal</span>
        </footer>
      </div>
    </div>
  );
}
