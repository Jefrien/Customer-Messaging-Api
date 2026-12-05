import type { FormEvent } from "react";
import { Bot, Check, ShieldCheck } from "lucide-react";
import type { AgentConfiguration } from "../lib/api";

interface AgentTestMode {
  enabled: boolean;
  phoneNumber: string;
}

interface SettingsPageProps {
  configuration: AgentConfiguration | null;
  loading: boolean;
  testMode: AgentTestMode;
  savingTestMode: boolean;
  onTestModeChange: (mode: AgentTestMode) => void;
  onSaveTestMode: (event: FormEvent<HTMLFormElement>) => void;
  openAiKey: string;
  openAiKeyConfigured: boolean;
  openAiKeySavedInDashboard: boolean;
  savingOpenAiKey: boolean;
  onOpenAiKeyChange: (key: string) => void;
  onSaveOpenAiKey: (event: FormEvent<HTMLFormElement>) => void;
  onClearOpenAiKey: () => void;
}

export function SettingsPage(props: SettingsPageProps) {
  const {
    configuration,
    loading,
    testMode,
    savingTestMode,
    onTestModeChange,
    onSaveTestMode,
    openAiKey,
    openAiKeyConfigured,
    openAiKeySavedInDashboard,
    savingOpenAiKey,
    onOpenAiKeyChange,
    onSaveOpenAiKey,
    onClearOpenAiKey,
  } = props;

  return (
    <section className="page-workspace admin-settings-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">ADMINISTRACIÓN SEGURA</span>
          <h1>Ajustes</h1>
          <p>
            Configura OpenAI y el acceso de prueba del agente. El asistente está
            disponible desde cualquier sección.
          </p>
        </div>
        {configuration && (
          <div className="version-badge">
            <span>CONFIGURACIÓN</span>
            <b>v{configuration.version}</b>
          </div>
        )}
      </header>
      {loading || !configuration ? (
        <div className="page-loading">Cargando ajustes…</div>
      ) : (
        <div className="admin-settings-layout">
          <section className="settings-section openai-key-section">
            <div className="settings-section-title">
              <div className="settings-icon gold">
                <Bot size={17} />
              </div>
              <div>
                <h2>Modo de prueba del agente</h2>
                <p>
                  Limita las respuestas automáticas a un número mientras validas
                  cambios.
                </p>
              </div>
              <span
                className={`key-status ${testMode.enabled ? "configured" : ""}`}
              >
                <i />
                {testMode.enabled ? "Activo" : "Inactivo"}
              </span>
            </div>
            <form className="openai-key-form" onSubmit={onSaveTestMode}>
              <label className="field-label">
                Número permitido
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  maxLength={32}
                  value={testMode.phoneNumber}
                  onChange={(event) =>
                    onTestModeChange({
                      ...testMode,
                      phoneNumber: event.target.value,
                    })
                  }
                  placeholder="+502 1234 5678"
                />
                <small>
                  Incluye el código de país. Los demás mensajes se guardan, pero
                  el agente no les responde.
                </small>
              </label>
              <div className="tool-toggle">
                <span>
                  <b>Restringir el agente a este número</b>
                  <small>
                    Se aplica inmediatamente, sin reiniciar API ni worker.
                  </small>
                </span>
                <button
                  type="button"
                  className={`switch ${testMode.enabled ? "on" : ""}`}
                  role="switch"
                  aria-checked={testMode.enabled}
                  onClick={() =>
                    onTestModeChange({
                      ...testMode,
                      enabled: !testMode.enabled,
                    })
                  }
                >
                  <i />
                </button>
              </div>
              <button className="primary-button" disabled={savingTestMode}>
                {savingTestMode ? "Guardando…" : "Guardar modo de prueba"}
                <Check size={15} />
              </button>
            </form>
          </section>
          <section className="settings-section openai-key-section">
            <div className="settings-section-title">
              <div className="settings-icon violet">
                <ShieldCheck size={17} />
              </div>
              <div>
                <h2>OpenAI API key</h2>
                <p>
                  La clave se cifra en el servidor y nunca vuelve a mostrarse.
                </p>
              </div>
              <span
                className={`key-status ${openAiKeyConfigured ? "configured" : ""}`}
              >
                <i />
                {openAiKeyConfigured ? "Configurada" : "Falta configurar"}
              </span>
            </div>
            <form className="openai-key-form" onSubmit={onSaveOpenAiKey}>
              <label className="field-label">
                {openAiKeySavedInDashboard
                  ? "Pega una nueva clave para reemplazarla"
                  : "API key"}
                <input
                  type="password"
                  autoComplete="new-password"
                  value={openAiKey}
                  onChange={(event) => onOpenAiKeyChange(event.target.value)}
                  placeholder={
                    openAiKeySavedInDashboard
                      ? "Clave guardada · no visible"
                      : "sk-…"
                  }
                />
              </label>
              <button
                className="primary-button"
                disabled={savingOpenAiKey || !openAiKey.trim()}
              >
                {savingOpenAiKey
                  ? "Guardando…"
                  : openAiKeySavedInDashboard
                    ? "Reemplazar clave"
                    : "Guardar clave"}
                <Check size={15} />
              </button>
              {openAiKeySavedInDashboard && (
                <button
                  type="button"
                  className="secondary-button remove-key-button"
                  disabled={savingOpenAiKey}
                  onClick={onClearOpenAiKey}
                >
                  Quitar clave guardada
                </button>
              )}
            </form>
            <p className="key-security-note">
              El worker toma los cambios sin reiniciarse. Para cifrar la clave,
              configura una vez <code>AGENT_SECRETS_ENCRYPTION_KEY</code> en el
              `.env` del servidor usando un valor aleatorio de 64 caracteres
              hexadecimales.
            </p>
          </section>
        </div>
      )}
    </section>
  );
}
