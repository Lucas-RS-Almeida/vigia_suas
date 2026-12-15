import { useState, useEffect, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FiArrowLeft, FiArrowRight, FiCheckCircle, FiEye, FiEyeOff, FiUserPlus } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { Brand } from "../components/Layout";
import { Field } from "../components/ui";
import { LocationFields } from "../components/LocationFields";

export function RegistrationPage() {
  const { gateway } = useApp();
  const [params] = useSearchParams();
  const token = params.get("convite") ?? "";
  const invitation = useQuery({
    queryKey: ["invitation", token], queryFn: () => gateway.invitation(token),
    enabled: /^[a-f0-9]{64}$/.test(token), retry: false, staleTime: 0, refetchInterval: 30000,
  });
  const [state, setState] = useState("");
  const [ibgeCode, setIbgeCode] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  useEffect(() => {
    if (!invitation.data) return;
    setEmail(invitation.data.email);
    if (invitation.data.municipality) {
      setState(invitation.data.municipality.state);
      setIbgeCode(invitation.data.municipality.ibgeCode ?? "");
    }
  }, [invitation.data]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError("As senhas precisam ser iguais.");
      return;
    }
    if (name.trim().length < 2) {
      setError("Informe seu nome com pelo menos dois caracteres.");
      return;
    }
    setBusy(true);
    try {
      const result = await gateway.register({ name: name.trim(), email: email.trim(), password, token,
        ...(invitation.data?.role === "master" ? {} : { state, ibgeCode }) });
      setSuccess(result.message);
      setPassword("");
      setConfirmation("");
      window.history.replaceState(null, "", "/cadastro");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Não foi possível enviar o cadastro.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-shell">
      <section className="login-story">
        <Brand />
        <div>
          <span className="eyebrow">ASSISTÊNCIA SOCIAL EM REDE</span>
          <h1>Uma rede conectada.<br />Começa com você.</h1>
          <p>Solicite seu acesso ao VigIA SUAS e participe da rede de atendimento do seu município.</p>
          <div className="story-lines">
            <div><i />Preencha seus dados</div>
            <div><i />Cadastre-se com seu convite exclusivo</div>
            <div><i />Acesse os serviços da sua unidade</div>
          </div>
        </div>
        <small>VigIA SUAS · Gestão municipal de atendimentos</small>
      </section>
      <section className="login-form">
        <div className="login-form-inner">
          <span className="icon-tile"><FiUserPlus /></span>
          <h2>Ative seu cadastro</h2>
          {success ? (
            <div role="status">
              <p><FiCheckCircle aria-hidden="true" /> {success}</p>
              <Link className="button primary full" to="/login">Ir para o login <FiArrowRight /></Link>
            </div>
          ) : !/^[a-f0-9]{64}$/.test(token) || invitation.error ? (
            <div role="alert"><p>{invitation.error?.message ?? "Você precisa de um convite válido para se cadastrar. Solicite um novo link ao master."}</p><Link to="/login" className="button">Voltar ao login</Link></div>
          ) : invitation.isPending ? <p role="status">Validando convite...</p> : (
            <>
              <p>Convite exclusivo para {invitation.data?.email}. O link será encerrado ao concluir seu cadastro.</p>
              <form onSubmit={submit}>
                <Field label="Nome completo" required>
                  <input autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={150} />
                </Field>
                <Field label="E-mail" required>
                  <input type="email" autoComplete="email" value={email} readOnly required maxLength={254} />
                </Field>
                {invitation.data?.role === "master" ? <div className="info-note">Convite para acesso master global.</div> :
                  <LocationFields state={state} ibgeCode={ibgeCode} onChange={(uf, code) => { setState(uf); setIbgeCode(code); }}
                    disabled={!!invitation.data?.municipality?.ibgeCode} municipalityName={invitation.data?.municipality?.name} />}
                {invitation.data?.role === "receptionist" && <Field label="Unidade da recepção"><input readOnly value={invitation.data.unit?.name ?? "Unidade definida pelo administrador"} /></Field>}
                <Field label="Senha (mínimo de 10 caracteres)" required>
                  <span className="password-input">
                    <input type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} maxLength={128} />
                    <button type="button" className="icon-button" aria-label={show ? "Ocultar senha" : "Mostrar senha"} onClick={() => setShow(!show)}>{show ? <FiEyeOff /> : <FiEye />}</button>
                  </span>
                </Field>
                <Field label="Confirme a senha" required>
                  <input type={show ? "text" : "password"} autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} required minLength={10} maxLength={128} />
                </Field>
                {error && <div className="form-error" role="alert">{error}</div>}
                <button className="button primary full" disabled={busy || (invitation.data?.role !== "master" && !ibgeCode)}>{busy ? "Enviando cadastro..." : "Concluir cadastro"}<FiArrowRight /></button>
              </form>
              <div className="login-help"><Link to="/login"><FiArrowLeft /> Voltar para o login</Link></div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
