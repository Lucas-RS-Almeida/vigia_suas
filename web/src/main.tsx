import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiGateway, ApiError } from "./infrastructure/api-gateway";
import { AppProvider, useApp } from "./contexts/AppContext";
import { Layout } from "./components/Layout";
import { Loading, Empty } from "./components/ui";
import { LoginPage } from "./pages/LoginPage";
import { RegistrationPage } from "./pages/RegistrationPage";
import { InvitationsPage } from "./pages/InvitationsPage";
import { WaitingPage } from "./pages/WaitingPage";
import { TicketPrintPage } from "./pages/TicketPrintPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DirectoryPage } from "./pages/DirectoryPage";
import { NewAppointmentPage } from "./pages/NewAppointmentPage";
import { QueuePage } from "./pages/QueuePage";
import { CallPanelPage } from "./pages/CallPanelPage";
import { AppointmentPage } from "./pages/AppointmentPage";
import { ReferralsPage } from "./pages/ReferralsPage";
import { NotificationsPage } from "./pages/NotificationsPage";
import { ReportsPage } from "./pages/ReportsPage";
import { AccountPage } from "./pages/AccountPage";
import type { ReactNode } from "react";
import { canCreateAppointment, canManageUsers } from "@vigia/contracts";
import "./styles.css";

const gateway = new ApiGateway();
const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      refetchOnWindowFocus: true,
      retry: (count, error) =>
        !(
          error instanceof ApiError &&
          [400, 401, 403, 404].includes(error.status ?? 0)
        ) && count < 1,
    },
  },
});
function Protected({
  children,
  manager = false,
  master = false,
  reception = false,
  attendant = false,
  administrator = false,
  noMaster = false,
}: {
  children: ReactNode;
  manager?: boolean;
  master?: boolean;
  reception?: boolean;
  attendant?: boolean;
  administrator?: boolean;
  noMaster?: boolean;
}) {
  const { user, loading } = useApp();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user)
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (
    (manager && !canManageUsers(user.role)) ||
    (reception && !canCreateAppointment(user.role)) ||
    (master && user.role !== "master") ||
    (attendant && user.role !== "attendant") ||
    (administrator && user.role !== "admin") ||
    (noMaster && user.role === "master")
  )
    return <Navigate to="/" replace />;
  return children;
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <AppProvider gateway={gateway}>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/cadastro" element={<RegistrationPage />} />
            <Route path="/espera/:key" element={<WaitingPage />} />
            <Route path="/appointments/:id/ficha" element={<Protected noMaster><TicketPrintPage /></Protected>} />
            <Route
              element={
                <Protected>
                  <Layout />
                </Protected>
              }
            >
              <Route index element={<DashboardPage />} />
              <Route path="/minha-conta" element={<AccountPage />} />
              <Route path="/convites" element={<Protected master><InvitationsPage /></Protected>} />
              <Route
                path="/appointments/new"
                element={<Protected reception><NewAppointmentPage /></Protected>}
              />
              <Route path="/appointments/:id" element={<AppointmentPage />} />
              <Route path="/queue" element={<QueuePage />} />
              <Route path="/appointments/records" element={<Protected administrator><QueuePage adminRecords /></Protected>} />
              <Route path="/call-panel" element={<Protected attendant><CallPanelPage /></Protected>} />
              <Route path="/referrals" element={<ReferralsPage />} />
              <Route path="/notifications" element={<Protected noMaster><NotificationsPage /></Protected>} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route
                path="/municipalities"
                element={
                  <Protected master>
                    <DirectoryPage
                      key="municipalities"
                      resource="municipalities"
                    />
                  </Protected>
                }
              />
              <Route
                path="/users"
                element={
                  <Protected manager>
                    <DirectoryPage key="users" resource="users" />
                  </Protected>
                }
              />
              <Route
                path="/units"
                element={
                  <Protected administrator>
                    <DirectoryPage key="units" resource="units" />
                  </Protected>
                }
              />
              <Route
                path="/services"
                element={
                  <Protected administrator>
                    <DirectoryPage key="services" resource="services" />
                  </Protected>
                }
              />
              <Route
                path="*"
                element={
                  <Empty
                    title="Página não encontrada"
                    description="Use o menu para continuar navegando."
                  />
                }
              />
            </Route>
          </Routes>
        </BrowserRouter>
      </AppProvider>
    </QueryClientProvider>
  </StrictMode>,
);
