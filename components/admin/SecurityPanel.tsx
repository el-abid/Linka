"use client";

import { useEffect, useState } from "react";

type MfaStatus = {
  enabled: boolean;
  hasSecret: boolean;
  recoveryCodes: number;
};

type Setup = { secret: string; uri: string };

export function SecurityPanel() {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");

  async function load() {
    try {
      const response = await fetch("/api/admin/security/mfa", {
        cache: "no-store",
      });
      if (!response.ok) throw new Error("failed");
      setStatus((await response.json()) as MfaStatus);
    } catch {
      setError("Statut MFA indisponible.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function startSetup() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/security/mfa/setup", {
        method: "POST",
      });
      const data = (await response.json()) as Setup & { error?: string };
      if (!response.ok) {
        setError(
          data.error === "mfa_already_enabled"
            ? "La MFA est déjà active."
            : "Configuration impossible."
        );
        return;
      }
      setSetup(data);
      setCode("");
      setRecoveryCodes([]);
    } catch {
      setError("Configuration impossible. Vérifiez le serveur.");
    } finally {
      setBusy(false);
    }
  }

  async function enable() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/security/mfa/enable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await response.json()) as {
        recoveryCodes?: string[];
        error?: string;
      };
      if (!response.ok || !data.recoveryCodes) {
        setError("Code invalide. Vérifiez l'heure de votre téléphone.");
        return;
      }
      setRecoveryCodes(data.recoveryCodes);
      setSetup(null);
      setCode("");
      setNotice("MFA activée. Conservez les codes de secours.");
      await load();
    } catch {
      setError("Activation impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/security/mfa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) {
        setError("Code invalide. Impossible de désactiver la MFA.");
        return;
      }
      setRecoveryCodes([]);
      setCode("");
      setNotice("MFA désactivée.");
      await load();
    } catch {
      setError("Désactivation impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string, key: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1_500);
    } catch {
      setError("Copie impossible. Sélectionnez le texte manuellement.");
    }
  }

  return (
    <div className="sec">
      <header className="sec-head">
        <div>
          <span className="sec-kicker">Sécurité du compte</span>
          <h2>Double authentification admin</h2>
          <p>
            Protégez la console avec un code TOTP de 30 secondes, en plus du mot
            de passe. Compatible Google Authenticator, Authy et 1Password.
          </p>
        </div>
        <span className={`sec-state ${status?.enabled ? "is-on" : "is-off"}`}>
          <i />
          {status?.enabled ? "MFA active" : "MFA inactive"}
        </span>
      </header>

      {error ? <p className="sec-error">{error}</p> : null}
      {notice ? <p className="sec-notice">{notice}</p> : null}

      <div className="sec-grid">
        <section className="adm-panel sec-card">
          <header className="adm-panel__head">
            <b>État du compte</b>
            <span>admin</span>
          </header>
          <div className="sec-body">
            <div className="sec-line">
              <span>MFA</span>
              <b>{status?.enabled ? "Activée" : "Désactivée"}</b>
            </div>
            <div className="sec-line">
              <span>Codes de secours</span>
              <b>{status?.recoveryCodes ?? 0}</b>
            </div>
            <div className="sec-line">
              <span>Secret configuré</span>
              <b>{status?.hasSecret ? "Oui" : "Non"}</b>
            </div>
            <p className="sec-hint">
              La MFA reste optionnelle. Les comptes de démonstration sans MFA
              continuent de fonctionner.
            </p>
          </div>
        </section>

        <section className="adm-panel sec-card">
          <header className="adm-panel__head">
            <b>{status?.enabled ? "Désactiver la MFA" : "Configurer la MFA"}</b>
            <span>TOTP · 6 chiffres</span>
          </header>
          <div className="sec-body">
            {!status?.enabled && !setup ? (
              <button
                type="button"
                className="adm-btn adm-btn--primary"
                disabled={busy}
                onClick={startSetup}
              >
                {busy ? "Préparation…" : "Générer un secret"}
              </button>
            ) : null}

            {!status?.enabled && setup ? (
              <>
                <p className="sec-label">Secret à saisir dans l’application</p>
                <div className="sec-secret">
                  <code>{setup.secret}</code>
                  <button
                    type="button"
                    className="adm-btn adm-btn--ghost"
                    onClick={() => copy(setup.secret, "secret")}
                  >
                    {copied === "secret" ? "Copié" : "Copier"}
                  </button>
                </div>
                <a className="sec-link" href={setup.uri}>
                  Ouvrir dans l’application d’authentification
                </a>
                <label className="sec-label" htmlFor="mfa-enable-code">
                  Code à 6 chiffres
                </label>
                <input
                  id="mfa-enable-code"
                  className="adm-comment sec-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="123456"
                />
                <button
                  type="button"
                  className="adm-btn adm-btn--primary"
                  disabled={busy || code.length !== 6}
                  onClick={enable}
                >
                  {busy ? "Vérification…" : "Activer la MFA"}
                </button>
              </>
            ) : null}

            {status?.enabled ? (
              <>
                <label className="sec-label" htmlFor="mfa-disable-code">
                  Code TOTP ou code de secours
                </label>
                <input
                  id="mfa-disable-code"
                  className="adm-comment sec-code"
                  autoComplete="one-time-code"
                  maxLength={32}
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="123456"
                />
                <button
                  type="button"
                  className="adm-btn adm-btn--danger"
                  disabled={busy || code.trim().length < 6}
                  onClick={disable}
                >
                  {busy ? "Vérification…" : "Désactiver la MFA"}
                </button>
              </>
            ) : null}
          </div>
        </section>
      </div>

      {recoveryCodes.length > 0 ? (
        <section className="adm-panel sec-recovery">
          <header className="adm-panel__head">
            <b>Codes de secours</b>
            <span>affichés une seule fois</span>
          </header>
          <div className="sec-body">
            <p className="sec-hint">
              Chaque code remplace le TOTP une seule fois. Conservez-les hors
              ligne.
            </p>
            <div className="sec-codes">
              {recoveryCodes.map((item) => (
                <code key={item}>{item}</code>
              ))}
            </div>
            <button
              type="button"
              className="adm-btn"
              onClick={() => copy(recoveryCodes.join("\n"), "codes")}
            >
              {copied === "codes" ? "Copiés" : "Copier les codes"}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
