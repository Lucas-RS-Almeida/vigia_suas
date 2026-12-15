import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { FiArrowRight, FiShield, FiEye, FiEyeOff } from "react-icons/fi";
import { useApp } from "../contexts/AppContext";
import { Brand } from "../components/Layout";
import { Field, Loading } from "../components/ui";

export function LoginPage() {
  const { user, login, loading } = useApp();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = (location.state as { from?: string } | null)?.from ?? "/";
  if (loading)
    return (
      <div className="login-auth-check">
        <Brand />
        <Loading title="Verificando sua sess�o" description="Estamos preparando seu acesso ao sistema." />
      </div>
    );
  if (user)
    return (
      <Navigate
        to={next.startsWith("/") && !next.startsWith("//") ? next : "/"}
        replace
      />
    );
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login({ email, password, remember });
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="login-shell">
      <section className="login-story">
        <Brand />
        <div>
          <span className="eyebrow">ASSIST�NCIA SOCIAL EM REDE</span>
          <h1>
            Cada atendimento.
            <br />
            Uma continuidade.
          </h1>
          <p>
            Organize a recep��o, conecte suas unidades e acompanhe o que a rede
            consegue resolver.
          </p>
          <div className="story-lines">
            <div>
              <i />
              Registro e acolhimento
            </div>
            <div>
              <i />
              Atendimento e encaminhamento
            </div>
            <div>
              <i />
              Resultados para a gest�o
            </div>
          </div>
        </div>
        <small>VigIA SUAS � Gest�o municipal de atendimentos</small>
      </section>
      <section className="login-form">
        <div className="login-form-inner">
          <span className="icon-tile">
            <FiShield />
          </span>
          <h2>Acesse sua unidade</h2>
          <p>Entre com o e-mail e a senha cadastrados pela administra��o.</p>
          <form onSubmit={submit}>
            <Field label="E-mail" required>
              <input
                autoFocus
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@municipio.gov.br"
                required
                maxLength={254}
              />
            </Field>
            <Field label="Senha" required>
              <span className="password-input">
                <input
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  maxLength={128}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={show ? "Ocultar senha" : "Mostrar senha"}
                  onClick={() => setShow(!show)}
                >
                  {show ? <FiEyeOff /> : <FiEye />}
                </button>
              </span>
            </Field>
            <label className="check">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />{" "}
              Manter conectado por 7 dias
            </label>
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            <button className="button primary full" disabled={busy}>
              {busy ? "Entrando." : "Entrar no sistema"}
              <FiArrowRight />
            </button>
          </form>
          <div className="login-help">
            Precisa de acesso ou de uma nova senha? Procure o administrador
            respons�vel pelo seu cadastro.
          </div>
        </div>
      </section>
    </div>
  );
}
