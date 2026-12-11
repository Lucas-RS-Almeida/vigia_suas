import { useState, type FormEvent } from "react";
import { FiUser, FiLock, FiSave, FiEye, FiEyeOff, FiAlertTriangle, FiTrash2 } from "react-icons/fi";
import { useNavigate } from "react-router-dom";
import { useApp } from "../contexts/AppContext";
import { useAction } from "../application/queries";
import { Header, Field, Primary, Modal } from "../components/ui";
import { profileSchema, changePasswordSchema, roleLabels } from "@vigia/contracts";

export function AccountPage() {
  const { user, gateway, notice, updateUser, clearSession } = useApp();
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const municipalAdmin = user?.role === "admin";
  const parts = user!.name.trim().split(/\s+/);
  const [firstName, setFirstName] = useState(parts[0] ?? "");
  const [lastName, setLastName] = useState(parts.slice(1).join(" "));
  const [email, setEmail] = useState(user!.email);
  const [emailPassword, setEmailPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const emailChanged = email.trim().toLowerCase() !== user!.email;
  const profile = useAction(async () => {
    const parsed = profileSchema.safeParse({ firstName, lastName, email: email.trim(), ...(emailChanged ? { currentPassword: emailPassword } : {}) });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
    return gateway.updateProfile(parsed.data);
  }, (updated) => {
    updateUser(updated);
    setFirstName(firstName.trim());
    setLastName(lastName.trim());
    setEmail(updated.email);
    setEmailPassword("");
    notice("Dados da conta atualizados.");
  });
  const password = useAction(async () => {
    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword, confirmPassword });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
    return gateway.changePassword(parsed.data);
  }, () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowPasswords(false);
    notice("Senha alterada. As outras sessões da sua conta foram encerradas.");
  });
  const deletion = useAction(() => gateway.deleteAccount({ currentPassword: deletePassword, confirmation: "EXCLUIR" }), () => {
    clearSession();
    notice("Conta excluída.");
    navigate("/login", { replace: true });
  });
  const busy = profile.isPending || password.isPending || deletion.isPending;
  function saveProfile(event: FormEvent) { event.preventDefault(); profile.mutate(undefined); }
  function savePassword(event: FormEvent) { event.preventDefault(); password.mutate(undefined); }

  return <>
    <Header title="Minha conta" description="Atualize seus dados pessoais e a segurança do seu acesso." />
    <div className="account-grid">
      <form className="card form-card" onSubmit={saveProfile}>
        <div className="account-section-heading"><span className="icon-tile"><FiUser /></span><div><h2>Dados pessoais</h2><p>{roleLabels[user!.role]}</p></div></div>
        <div className="form-grid">
          <Field label="Nome" required><input required autoComplete="given-name" maxLength={75} value={firstName} onChange={(event) => setFirstName(event.target.value)} /></Field>
          <Field label="Sobrenome" required><input required autoComplete="family-name" maxLength={74} value={lastName} onChange={(event) => setLastName(event.target.value)} /></Field>
        </div>
        <Field label="E-mail" required><input type="email" required autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
        {emailChanged && <Field label="Senha atual" required hint="Confirme sua senha para alterar o e-mail de acesso."><input type="password" required autoComplete="current-password" maxLength={128} value={emailPassword} onChange={(event) => setEmailPassword(event.target.value)} /></Field>}
        <div className="form-actions"><Primary pending={profile.isPending} disabled={busy}><FiSave /> Salvar alterações</Primary></div>
      </form>
      <form className="card form-card" onSubmit={savePassword}>
        <div className="account-section-heading"><span className="icon-tile"><FiLock /></span><div><h2>Alterar senha</h2><p>Proteja sua conta com uma nova senha.</p></div></div>
        <Field label="Senha atual" required><input type={showPasswords ? "text" : "password"} required autoComplete="current-password" maxLength={128} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></Field>
        <Field label="Nova senha" required hint="Use pelo menos 10 caracteres."><input type={showPasswords ? "text" : "password"} required autoComplete="new-password" minLength={10} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></Field>
        <Field label="Confirmar nova senha" required><input type={showPasswords ? "text" : "password"} required autoComplete="new-password" minLength={10} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></Field>
        <button className="button" type="button" aria-pressed={showPasswords} onClick={() => setShowPasswords(!showPasswords)}>{showPasswords ? <FiEyeOff /> : <FiEye />}{showPasswords ? "Ocultar senhas" : "Mostrar senhas"}</button>
        <div className="form-actions"><Primary pending={password.isPending} disabled={busy}><FiLock /> Atualizar senha</Primary></div>
      </form>
    </div>
    <section className="card account-danger-zone">
      <div className="account-section-heading"><span className="icon-tile"><FiAlertTriangle /></span><div><h2>Zona de perigo</h2><p>Exclusão de conta</p></div></div>
      <p>{municipalAdmin
        ? "Ao excluir sua conta de administrador municipal, todas as contas vinculadas ao seu município também serão excluídas, incluindo outros administradores e usuários inativos."
        : "Ao excluir sua conta, seu acesso ao sistema será encerrado definitivamente."}</p>
      <p className="account-danger-note">Os históricos de atendimento serão preservados. Esta ação não pode ser desfeita.</p>
      <div className="form-actions"><button type="button" className="button danger" disabled={busy} onClick={() => { setDeletePassword(""); setConfirmation(""); deletion.reset(); setDeleteOpen(true); }}><FiTrash2 /> Excluir minha conta</button></div>
    </section>
    {deleteOpen && <Modal title="Confirmar exclusão de conta" onClose={() => { if (!deletion.isPending) { setDeleteOpen(false); setDeletePassword(""); } }}>
      <form className="modal-body confirmation-body" onSubmit={(event) => { event.preventDefault(); if (confirmation === "EXCLUIR" && !deletion.isPending) deletion.mutate(undefined); }}>
        <div className="account-delete-warning" role="alert"><FiAlertTriangle /><p>{municipalAdmin
          ? "Você deseja mesmo excluir sua conta e todas as contas de usuários do seu município? Todos perderão o acesso imediatamente."
          : "Você deseja mesmo excluir sua conta? Você perderá o acesso imediatamente."}</p></div>
        <p>Esta ação é irreversível. Os históricos de atendimento serão preservados.</p>
        <Field label="Senha atual" required><input type="password" autoComplete="current-password" required maxLength={128} disabled={deletion.isPending} value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} /></Field>
        <Field label="Digite EXCLUIR para confirmar" required><input autoComplete="off" spellCheck={false} required pattern="EXCLUIR" disabled={deletion.isPending} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></Field>
        {deletion.error && <p className="form-error" role="alert">{deletion.error.message}</p>}
        <div className="form-actions"><button type="button" className="button" autoFocus disabled={deletion.isPending} onClick={() => { setDeleteOpen(false); setDeletePassword(""); }}>Cancelar</button><button type="submit" className="button danger" disabled={deletion.isPending || !deletePassword || confirmation !== "EXCLUIR"}><FiTrash2 />{deletion.isPending ? "Excluindo…" : municipalAdmin ? "Excluir contas do município" : "Excluir minha conta"}</button></div>
      </form>
    </Modal>}
  </>;
}
