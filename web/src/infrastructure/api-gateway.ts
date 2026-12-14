import axios, { type AxiosInstance } from "axios";
import type { Gateway, CareDetail, ReferralView } from "../domain/gateway";
import type {
  Appointment,
  Catalog,
  Event,
  Notification,
  PublicUser,
  Report,
  RegistrationInput,
  WaitingBoard,
  QueueCallHistoryItem,
  SpecialistOption,
  Specialty,
  Invitation, InvitationDetails, InvitationInput, IbgeState, IbgeMunicipality,
} from "@vigia/contracts";
export class ApiGateway implements Gateway {
  private http: AxiosInstance;
  constructor() {
    this.http = axios.create({
      baseURL: (import.meta.env.VITE_API_URL ?? "") + "/api",
      withCredentials: true,
      headers: { "X-Vigia-Request": "1" },
      timeout: 15000,
    });
    this.http.interceptors.response.use(
      (r) => r,
      (error) => {
        const message =
          error.response?.data?.message ??
          "N�o foi poss�vel conectar. Verifique sua conex�o e tente novamente.";
        return Promise.reject(new ApiError(message, error.response?.status));
      },
    );
  }
  async register(body: RegistrationInput) {
    return (await this.http.post<{ message: string }>("/auth/register", body)).data;
  }
  async waitingBoard(key: string) { return (await this.http.get<WaitingBoard>(`/waiting/${encodeURIComponent(key)}`)).data; }
  async specialists(unitId: string) { return (await this.http.get<SpecialistOption[]>(`/units/${unitId}/specialists`)).data; }
  async queueCallHistory() { return (await this.http.get<QueueCallHistoryItem[]>("/queue/calls")).data; }
  async waitingLink(unitId: string, rotate = false) {
    return (await this.http.post<{ path: string }>(`/units/${unitId}/waiting-link${rotate ? "/rotate" : ""}`)).data;
  }
  async call(id: string, destination: string) { return (await this.http.post<Appointment>(`/appointments/${id}/call`, { destination })).data; }
  async callNext(id: string, destination: string) { return (await this.http.post<Appointment | null>(`/services/${id}/call-next`, { destination })).data; }
  async callNextForSpecialist(destination: string) { return (await this.http.post<Appointment | null>("/queue/call-next", { destination })).data; }
  async noShow(id: string, destination: string) {
    return (await this.http.post<{ missed: Appointment; next: Appointment | null }>(`/appointments/${id}/no-show`, { destination, callNext: true })).data;
  }
  async states() { return (await this.http.get<IbgeState[]>("/locations/states")).data; }
  async municipalitiesByState(state: string) {
    return (await this.http.get<IbgeMunicipality[]>(`/locations/states/${state}/municipalities`)).data;
  }
  async invitation(token: string) {
    return (await this.http.get<InvitationDetails>("/auth/invitations/" + encodeURIComponent(token))).data;
  }
  async invitations() { return (await this.http.get<Invitation[]>("/invitations")).data; }
  async invitationLink(id: string) { return (await this.http.get<{ token: string }>(`/invitations/${id}/link`)).data; }
  async renewInvitationLink(id: string) { return (await this.http.post<{ token: string }>(`/invitations/${id}/renew-link`)).data; }
  async createInvitation(body: InvitationInput) {
    return (await this.http.post<{ invitation: Invitation; token: string }>("/invitations", body)).data;
  }
  async revokeInvitation(id: string) { return (await this.http.post(`/invitations/${id}/revoke`)).data; }
  async me() {
    return (await this.http.get<{ user: PublicUser }>("/auth/me")).data.user;
  }
  async updateProfile(data: import("@vigia/contracts").ProfileInput) {
    return (await this.http.patch<{ user: PublicUser }>("/auth/profile", data)).data.user;
  }
  async changePassword(data: import("@vigia/contracts").ChangePasswordInput) {
    await this.http.patch("/auth/password", data);
  }
  async deleteAccount(data: import("@vigia/contracts").DeleteAccountInput) {
    await this.http.post("/auth/delete-account", data);
  }
  async login(body: { email: string; password: string; remember: boolean }) {
    return (await this.http.post<{ user: PublicUser }>("/auth/login", body))
      .data.user;
  }
  async logout() {
    await this.http.post("/auth/logout");
  }
  async catalog() {
    return (await this.http.get<Catalog>("/catalog")).data;
  }
  async users() {
    return (await this.http.get<PublicUser[]>("/users")).data;
  }
  async deleteDirectory(resource: "municipalities" | "units", id: string, confirmation: string) {
    return (await this.http.delete<{ deletedUsers: number; deletedAppointments: number }>(`/${resource}/${id}`, { data: { confirmation } })).data;
  }
  async manageUser(id: string, action: "delete" | "block" | "unblock") {
    return (await this.http.post<{ affected: number }>(`/users/${id}/access`, { action, confirmed: true })).data;
  }
  async save(
    resource: "users" | "municipalities" | "units" | "services",
    body: unknown,
    id?: string,
  ) {
    return (
      await this.http.request({
        method: id ? "PUT" : "POST",
        url: "/" + resource + (id ? "/" + id : ""),
        data: body,
      })
    ).data;
  }
  async saveSpecialty(body: unknown, id?: string) {
    return (await this.http.request<Specialty>({
      method: id ? "PUT" : "POST", url: "/specialties" + (id ? "/" + id : ""), data: body,
    })).data;
  }
  async appointments() {
    return (await this.http.get<Appointment[]>("/appointments")).data;
  }
  async deleteAppointment(id: string) {
    await this.http.delete("/appointments/" + id);
  }
  async createAppointment(data: unknown) {
    return (await this.http.post<Appointment>("/appointments", data)).data;
  }
  async detail(id: string) {
    return (await this.http.get<CareDetail>("/appointments/" + id)).data;
  }
  async start(id: string) {
    return (await this.http.post<Appointment>("/appointments/" + id + "/start"))
      .data;
  }
  async finish(id: string, data: unknown) {
    return (
      await this.http.post<Appointment>("/appointments/" + id + "/result", data)
    ).data;
  }
  async referrals() {
    return (await this.http.get<ReferralView[]>("/referrals")).data;
  }
  async referralHistory(id: string) {
    return (await this.http.get<Event[]>("/referrals/" + id + "/history")).data;
  }
  async accept(id: string) {
    return (await this.http.post<Appointment>("/referrals/" + id + "/accept"))
      .data;
  }
  async notifications() {
    return (await this.http.get<Notification[]>("/notifications")).data;
  }
  async read(id: string) {
    await this.http.patch("/notifications/" + id + "/read");
  }
  async readAllNotifications() {
    return (await this.http.patch<{ ids: string[]; readAt: string }>("/notifications/read-all")).data;
  }
  async report(filters: Record<string, string>) {
    return (await this.http.get<Report>("/reports", { params: filters })).data;
  }
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}
