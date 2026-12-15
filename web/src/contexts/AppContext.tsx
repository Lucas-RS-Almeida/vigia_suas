import {
  createContext,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PublicUser, Notification, AppointmentReservation } from "@vigia/contracts";
import { applyAppointmentReservation } from "../application/queue-realtime";
import type { Gateway } from "../domain/gateway";
import { io } from "socket.io-client";
import { ApiError } from "../infrastructure/api-gateway";

interface ContextValue {
  gateway: Gateway;
  user: PublicUser | null;
  loading: boolean;
  connection: string;
  login: (data: {
    email: string;
    password: string;
    remember: boolean;
  }) => Promise<void>;
  logout: () => Promise<void>;
  notice: (message: string) => void;
  updateUser: (user: PublicUser) => void;
  clearSession: () => void;
}
const AppContext = createContext<ContextValue | null>(null);
export function AppProvider({
  gateway,
  children,
}: {
  gateway: Gateway;
  children: ReactNode;
}) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState("Conectando");
  const [toast, setToast] = useState("");
  const client = useQueryClient();
  const expire = () => {
    setUser(null);
    client.clear();
  };
  useEffect(() => {
    let current = true;
    gateway
      .me()
      .then((user) => {
        if (current) setUser(user);
      })
      .catch((error) => {
        if (current && !(error instanceof ApiError && error.status === 401))
          setToast(error.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [gateway]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!user) return;
    let current = true;
    const seen = new Set<string>();
    let notificationRevision = 0;
    const notificationKey = ["notifications", user.id];
    const apiUrl = import.meta.env.VITE_API_URL?.trim();
    const socketUrl = import.meta.env.VITE_SOCKET_URL?.trim() ||
      (apiUrl ? new URL(apiUrl, window.location.origin).origin : undefined);
    setConnection("Conectando");
    const socket = io(socketUrl, {
      withCredentials: true,
      // External Vercel rewrites carry Socket.IO over HTTP polling.
      transports: import.meta.env.VITE_SOCKET_POLLING === "true"
        ? ["polling"] : ["polling", "websocket"],
    });
    socket.on("connect", () => {
      setConnection("Tempo real ativo");
      void client.invalidateQueries();
    });
    socket.on("disconnect", () => setConnection("Reconectando"));
    socket.on("connect_error", () => setConnection("Reconectando"));
    socket.on("data:changed", () => {
      notificationRevision++;
      void client.invalidateQueries();
    });
    socket.on("appointment:called", (reservation: AppointmentReservation) => {
      if (current && reservation?.id && reservation.assignedTo && reservation.status === "called")
        void applyAppointmentReservation(client, user.id, reservation);
    });
    socket.on("notification:created", async ({ id }: { id: string }) => {
      if (!current || !id || seen.has(id)) return;
      seen.add(id);
      const revision = ++notificationRevision;
      if (seen.size > 500) seen.delete(seen.values().next().value!);
      try {
        // Fetch after the committed event, rather than reuse a request started before it.
        await client.cancelQueries({ queryKey: notificationKey });
        const notifications = await gateway.notifications();
        if (!current) return;
        if (revision === notificationRevision)
          client.setQueryData<Notification[]>(notificationKey, notifications);
        const notification = notifications.find((item) => item.id === id);
        if (notification && !notification.readAt)
          setToast(`${notification.title}: ${notification.message}`);
      } catch (error) {
        if (!current) return;
        if (error instanceof ApiError && [401, 403].includes(error.status ?? 0)) {
          expire();
          return;
        }
        setToast("Você recebeu uma nova notificação. Abra o sino para consultar.");
        void client.invalidateQueries({ queryKey: notificationKey });
      }
    });
    socket.on("session:expired", () => {
      expire();
      setToast(
        "A sessão foi encerrada ou suas permissões foram atualizadas. Entre novamente.",
      );
    });
    // Recovers missed events and detects revocation while the tab is suspended.
    const timer = setInterval(async () => {
      try {
        await gateway.me();
      } catch (error) {
        if (current && error instanceof ApiError && [401, 403].includes(error.status ?? 0))
          expire();
      }
    }, 30000);
    return () => {
      current = false;
      socket.disconnect();
      clearInterval(timer);
    };
  }, [user?.id, gateway, client]);
  async function login(data: {
    email: string;
    password: string;
    remember: boolean;
  }) {
    client.clear();
    setUser(await gateway.login(data));
  }
  async function logout() {
    await gateway.logout();
    expire();
  }
  return (
    <AppContext.Provider
      value={{
        gateway,
        user,
        loading,
        connection,
        login,
        logout,
        notice: setToast,
        updateUser: setUser,
        clearSession: expire,
      }}
    >
      {children}
      {toast && (
        <div role="status" className="toast">
          {toast}
          <button aria-label="Fechar mensagem" onClick={() => setToast("")}>
            ×
          </button>
        </div>
      )}
    </AppContext.Provider>
  );
}
export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("AppProvider ausente.");
  return context;
}
