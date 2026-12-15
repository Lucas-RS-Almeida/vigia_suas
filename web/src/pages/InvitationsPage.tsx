import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { FiCopy, FiLink, FiPlus, FiXCircle } from "react-icons/fi";
import { roleLabels, isMunicipalStaff, type InvitationInput, type Invitation } from "@vigia/contracts";
import { useApp } from "../contexts/AppContext";
import { useAction, useCatalog } from "../application/queries";
import { Header, Field, Modal, Primary, Tag, Loading, ErrorState, Empty, date } from "../components/ui";

export function InvitationsPage() {
  const { gateway, notice } = useApp();
  const invitations = useQuery({ queryKey: ["invitations"], queryFn: () => gateway.invitations(), refetchInterval: 30000 });
  const users = useQuery({ queryKey: ["invitation-admins"], queryFn: () => gateway.users() });
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InvitationInput["role"]>("admin");
  const [adminId, setAdminId] = useState("");
  const [unitId, setUnitId] = useState("");
  const catalog = useCatalog();
  const [validHours, setValidHours] = useState(72);
  const [link, setLink] = useState("");
  const [renewing, setRenewing] = useState<Invitation | null>(null);
  const recover = useAction((id: string) => gateway.invitationLink(id), (result) => setLink(`${window.location.origin}/cadastro?convite=${result.token}`));
  const renew = useAction((id: string) => gateway.renewInvitationLink(id), (result) => { setRenewing(null); setLink(`${window.location.origin}/cadastro?convite=${result.token}`); });
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const create = useAction((data: InvitationInput) => gateway.createInvitation(data), (result) => {
    setLink(`${window.location.origin}/cadastro?convite=${result.token}`);
    setOpen(false); setEmail(""); notice("Convite criado. Copie o link e envie ao destinatário.");
  });
  const revoke = useAction((id: string) => gateway.revokeInvitation(id), () => {
    setRevoking(null); notice("Convite revogado.");
  });
  async function copy() {
    try { await navigator.clipboard.writeText(link); notice("Link copiado."); }
    catch { notice("Selecione e copie o link exibido abaixo."); }
  }
  function submit(event: FormEvent) {
    event.preventDefault(); create.mutate({ email: email.trim(), role, adminId: isMunicipalStaff(role) ? adminId : null, unitId: isMunicipalStaff(role) ? unitId : null, validHours });
  }
  if (invitations.isPending) return <Loading />;
  if (invitations.error) return <ErrorState error={invitations.error} retry={() => void invitations.refetch()} />;
  return <>
    <Header title="Convites de acesso" description="Gere links exclusivos, com validade e uso único, para cadastrar usuários."
      action={<button className="button primary" onClick={() => setOpen(true)}><FiPlus /> Criar convite</button>} />
    {link && <Modal title="Link do convite" onClose={() => setLink("")}><div className="modal-body invitation-result">
      <h3><FiLink /> Convite pronto para enviar</h3>
      <p>O link deixa de funcionar após o primeiro cadastro ou ao vencer o prazo.</p>
      <div className="invitation-link"><input aria-label="Link do convite" readOnly value={link} onFocus={(e) => e.target.select()} />
        <button className="button primary" onClick={() => void copy()}><FiCopy /> Copiar link</button></div>
      <button className="button" onClick={() => setLink("")}>Fechar link</button>
    </div></Modal>}
    <div className="card"><div className="table-wrap">
      {!invitations.data?.length ? <Empty title="Nenhum convite criado" description="Crie um convite e envie o link para o usuário." /> :
        <table><thead><tr><th>E-mail</th><th>Nível</th><th>Validade</th><th>Situação</th><th /></tr></thead>
          <tbody>{invitations.data.map((invite) => {
            const available = !invite.usedAt && !invite.revokedAt && new Date(invite.expiresAt).getTime() > Date.now();
            return <tr key={invite.id}><td><strong>{invite.email}</strong><small>Criado em {date(invite.createdAt)}</small></td>
              <td>{roleLabels[invite.role]}</td><td>{date(invite.expiresAt)}</td>
              <td><Tag tone={available ? "resolved" : "neutral"}>{invite.usedAt ? "Utilizado" : invite.revokedAt ? "Revogado" : available ? "Disponível" : "Expirado"}</Tag></td>
              <td>{available && <div className="user-row-actions">
                {invite.canRecoverLink && <button type="button" className="button" disabled={recover.isPending} onClick={() => recover.mutate(invite.id)}><FiLink /> Ver link</button>}
                <button type="button" className="button" onClick={() => { renew.reset(); setRenewing(invite); }}><FiPlus /> Gerar novo link</button>
                <button type="button" className="button" onClick={() => setRevoking(invite)}><FiXCircle /> Revogar</button>
              </div>}</td></tr>;
          })}</tbody></table>}
    </div></div>
    {open && <Modal title="Criar convite de cadastro" onClose={() => { if (!create.isPending) setOpen(false); }}>
      <form className="modal-body" onSubmit={submit}>
        <Field label="E-mail do destinatário" required><input type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Nível autorizado" required><select value={role} onChange={(e) => { setRole(e.target.value as typeof role); setUnitId(""); }}>
          <option value="master">Master</option><option value="admin">Admin municipal</option><option value="attendant">Atendente</option><option value="receptionist">Recepcionista</option><option value="coordinator">Coordenador</option>
        </select></Field>
        {isMunicipalStaff(role) && <Field label="Administrador responsável" required>
          <select value={adminId} required disabled={users.isPending || !!users.error} onChange={(e) => { setAdminId(e.target.value); setUnitId(""); }}>
            <option value="">Selecione o administrador</option>
            {users.data?.filter((u) => u.role === "admin" && u.active).map((u) => <option value={u.id} key={u.id}>{u.name} — {u.email}</option>)}
          </select>
          {users.error && <div role="alert">{users.error.message}<button type="button" onClick={() => void users.refetch()}>Tentar novamente</button></div>}
        </Field>}
        {isMunicipalStaff(role) && <Field label={role === "coordinator" ? "Unidade do coordenador" : role === "attendant" ? "Unidade de atuação do especialista" : "Unidade da recepção"} required hint={role === "coordinator" ? "O usuário poderá visualizar somente os dados desta unidade." : role === "attendant" ? "O administrador vinculará a especialidade e os serviços após o cadastro." : "O usuário terá acesso a todos os serviços desta unidade."}>
          <select required value={unitId} disabled={!adminId || catalog.isPending || !!catalog.error} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">Selecione a unidade</option>
            {catalog.data?.units.filter((u) => u.active && u.municipalityId === users.data?.find((a) => a.id === adminId)?.municipalityId)
              .map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          {catalog.error && <button type="button" onClick={() => void catalog.refetch()}>Tentar carregar unidades novamente</button>}
        </Field>}
        <Field label="Validade do link (horas)" hint="De 1 a 720 horas. O link também é encerrado assim que for usado." required>
          <input type="number" min={1} max={720} step={1} required value={validHours} onChange={(e) => setValidHours(Number(e.target.value))} />
        </Field>
        <div className="info-note">{role === "master" ? "O convidado terá acesso master global, com as mesmas permissões administrativas. Não será vinculado a município ou unidade." : "O município será escolhido no cadastro. Para usuários municipais, ele deve ser o mesmo do administrador responsável."}</div>
        <div className="form-actions"><button className="button" type="button" onClick={() => setOpen(false)} disabled={create.isPending}>Cancelar</button><Primary pending={create.isPending}>Gerar link</Primary></div>
      </form>
    </Modal>}
    {renewing && <Modal title="Gerar novo link?" onClose={() => { if (!renew.isPending) setRenewing(null); }}>
      <div className="modal-body confirmation-body"><p>Gerar outro link para <strong>{renewing.email}</strong>?</p><p>O link anterior deixará de funcionar. A validade e o destinatário serão mantidos.</p>
        {renew.error && <p className="form-error" role="alert">{renew.error.message}</p>}
        <div className="form-actions"><button type="button" className="button" disabled={renew.isPending} onClick={() => setRenewing(null)}>Cancelar</button><button type="button" className="button primary" disabled={renew.isPending} onClick={() => renew.mutate(renewing.id)}>{renew.isPending ? "Gerando…" : "Gerar novo link"}</button></div>
      </div>
    </Modal>}
    {revoking && <Modal title="Revogar convite?" onClose={() => { if (!revoke.isPending) setRevoking(null); }}>
      <div className="modal-body"><p>O link enviado para <strong>{revoking.email}</strong> deixará de funcionar.</p>
        <div className="form-actions"><button className="button" disabled={revoke.isPending} onClick={() => setRevoking(null)}>Cancelar</button><button className="button primary" disabled={revoke.isPending} onClick={() => revoke.mutate(revoking.id)}>Revogar convite</button></div>
      </div>
    </Modal>}
  </>;
}
