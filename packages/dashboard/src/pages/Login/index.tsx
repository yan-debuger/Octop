import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CardContent, Input, Tray, TrayCard } from "@octop/ui";
import { message } from "@/utils/message";

import { Eye, EyeOff, Lock, User } from "lucide-react";
import { useTranslation } from "react-i18next";
import { setAuthToken } from "@/api";
import {
  authApi,
  type LdapStatus,
  type MfaChallengeResponse,
  type OauthProviderStatus,
} from "@/api/modules/auth";
import { apiErrorMessage } from "@/utils/apiError";
import { useBranding, wordmark } from "@/context/branding";
import { useTheme } from "@/context/ThemeContext";
import { refreshServerLabels } from "@/i18n";
import { applyUserLocale, applyGuestLocale } from "@/utils/locale";
import {
  isSsoPopup,
  isSsoPopupMessage,
  notifySsoOpener,
} from "@/utils/ssoPopup";
import {
  isConditionalMediationAvailable,
  isWebAuthnAbortError,
  isWebAuthnAvailable,
  isWebAuthnIpHost,
  webauthnErrorMessage,
  webauthnGetConditional,
} from "@/utils/webauthn";
import CaptchaField, { type CaptchaFieldHandle } from "./CaptchaField";
import { LoginMfaStep } from "./LoginMfaStep";
import ForgotPasswordModal from "./ForgotPasswordModal";
import { type PublicCaptchaConfig } from "./captchaAdapters";
import {
  desktopLocalAutoLoginHeld,
  isLocalDesktopUser,
  renewDesktopSession,
} from "@/api/desktopSession";
import { LoginAuthActions, type MfaStepMode } from "./LoginAuthActions";
import {
  probeLoginAuthStatus,
  runLocalDesktopLogin,
  runMfaCodeVerify,
  runMfaPasskeyVerify,
  runPasskeySignIn,
  runPasswordLogin,
  startLoginSsoFlow,
} from "./loginAuthFlows";

// Per page load, not per mount: the point is to stop a renew/refuse cycle from
// ping-ponging between /login and /chat.
let desktopAutoLoginTried = false;

export default function LoginPage() {
  const { t } = useTranslation();
  const { isDark } = useTheme();
  const branding = useBranding();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [providers, setProviders] = useState<OauthProviderStatus[]>([]);
  const [ldap, setLdap] = useState<LdapStatus | null>(null);
  const [ssoLoadingKind, setSsoLoadingKind] = useState<string | null>(null);
  const [captchaReady, setCaptchaReady] = useState(false);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [showCreateLocal, setShowCreateLocal] = useState(false);
  const [localAccountExists, setLocalAccountExists] = useState(false);
  const [localLoading, setLocalLoading] = useState(false);
  const [captcha, setCaptcha] = useState<PublicCaptchaConfig>({
    provider: "slider",
  });
  const captchaRef = useRef<CaptchaFieldHandle>(null);

  // MFA challenge — mfa_token stays in React state only (never localStorage).
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeResponse | null>(
    null,
  );
  const [mfaMode, setMfaMode] = useState<MfaStepMode>("totp");
  const [mfaCode, setMfaCode] = useState("");
  const [passkeyAvailable] = useState(() => isWebAuthnAvailable());
  const [passkeyIpHost] = useState(() => isWebAuthnIpHost());
  const [passwordlessLogin, setPasswordlessLogin] = useState(false);
  const [conditionalOk, setConditionalOk] = useState(false);
  const conditionalAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    void applyGuestLocale();
  }, []);

  // Desktop: landing here does not mean a signed-out user. The shell holds a
  // device credential and the wizard minted a password no human ever types, so
  // try a refresh before showing a form nobody can fill in. Runs once per page
  // load, so a server that keeps refusing cannot bounce us in a loop.
  useEffect(() => {
    if (desktopAutoLoginTried) return;
    desktopAutoLoginTried = true;
    // Logout of the local account sets this so the form stays up for other
    // accounts. The flag dies with the window; the next launch can enter again.
    if (desktopLocalAutoLoginHeld()) return;
    let cancelled = false;
    void renewDesktopSession().then((issued) => {
      if (
        cancelled ||
        !issued?.access_token ||
        !isLocalDesktopUser(issued.access_token)
      ) {
        return;
      }
      setAuthToken(issued.access_token, true);
      navigate("/chat", { replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  useEffect(() => {
    let cancelled = false;
    void isConditionalMediationAvailable().then((ok) => {
      if (!cancelled) setConditionalOk(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    probeLoginAuthStatus({
      isCancelled: () => cancelled,
      navigate,
      setShowCreateLocal,
      setLocalAccountExists,
      setProviders,
      setLdap,
      setPasswordlessLogin,
      setCaptcha,
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  useEffect(() => {
    const code = searchParams.get("oidc_error");
    if (!code) return;
    if (notifySsoOpener({ ok: false, error: code })) return;
    message.error(
      t(`login.oidcError.${code}`, {
        defaultValue: t("login.oidcError.generic"),
      }),
    );
    navigate("/login", { replace: true });
  }, [navigate, searchParams, t]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isSsoPopupMessage(event, window.location.origin) || !event.data.ok) {
        if (
          isSsoPopupMessage(event, window.location.origin) &&
          !event.data.ok
        ) {
          setSsoLoadingKind(null);
          const code = event.data.error || "generic";
          message.error(
            t(`login.oidcError.${code}`, {
              defaultValue: t("login.oidcError.generic"),
            }),
          );
        }
        return;
      }
      if (event.data.access_token) {
        setAuthToken(event.data.access_token, event.data.remember ?? true);
      }
      window.location.replace(event.data.redirect || "/chat");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [t]);

  const resetCaptcha = () => {
    setCaptchaReady(false);
    setCaptchaResetKey((k) => k + 1);
  };

  const finishLogin = useCallback(
    async (accessToken: string, locale: string | null | undefined) => {
      conditionalAbortRef.current?.abort();
      setAuthToken(accessToken, remember);
      setMfaChallenge(null);
      setMfaCode("");
      const applied = await applyUserLocale(locale);
      void refreshServerLabels(applied);
      navigate("/chat", { replace: true });
    },
    [navigate, remember],
  );

  // Conditional UI: passkeys appear in the username autofill when available.
  useEffect(() => {
    if (
      mfaChallenge ||
      !passwordlessLogin ||
      !passkeyAvailable ||
      passkeyIpHost ||
      !conditionalOk
    ) {
      return;
    }
    let cancelled = false;
    const ac = new AbortController();
    conditionalAbortRef.current = ac;
    void (async () => {
      try {
        const options = await authApi.passkeyLoginOptions();
        if (cancelled || ac.signal.aborted) return;
        const credential = await webauthnGetConditional(options, ac.signal);
        if (cancelled || ac.signal.aborted) return;
        setLoading(true);
        const res = await authApi.passkeyLoginVerify(credential);
        await finishLogin(res.access_token, res.user.locale);
      } catch (err) {
        if (cancelled || ac.signal.aborted || isWebAuthnAbortError(err)) {
          return;
        }
        // User dismissed autofill / no matching passkey — stay silent.
        const name =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: string }).name || "")
            : "";
        if (name === "NotAllowedError") return;
        message.error(
          webauthnErrorMessage(err, t) ??
            apiErrorMessage(err, t("login.passkeyFailed"), t),
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
      if (conditionalAbortRef.current === ac) {
        conditionalAbortRef.current = null;
      }
    };
  }, [
    conditionalOk,
    finishLogin,
    mfaChallenge,
    passkeyAvailable,
    passkeyIpHost,
    passwordlessLogin,
    t,
  ]);

  const clearMfaStep = () => {
    setMfaChallenge(null);
    setMfaCode("");
    setPassword("");
    resetCaptcha();
  };

  const onSso = (kind: string) =>
    startLoginSsoFlow({ kind, remember, setSsoLoadingKind, t });

  const handleLocalAccount = () =>
    runLocalDesktopLogin({
      localAccountExists,
      navigate,
      setLocalLoading,
      t,
    });

  const handleLogin = () =>
    runPasswordLogin({
      username,
      password,
      captchaReady,
      getCaptchaToken: () => captchaRef.current?.getToken(),
      setLoading,
      setMfaChallenge,
      setMfaMode,
      setMfaCode,
      setPassword,
      finishLogin,
      resetCaptcha,
      t,
    });

  const handleMfaVerify = () =>
    runMfaCodeVerify({
      mfaChallenge,
      mfaMode,
      mfaCode,
      setLoading,
      finishLogin,
      t,
    });

  const handleMfaPasskey = () =>
    runMfaPasskeyVerify({
      mfaChallenge,
      passkeyAvailable,
      passkeyIpHost,
      setLoading,
      finishLogin,
      t,
    });

  const handlePasskeyLogin = () =>
    runPasskeySignIn({
      passkeyAvailable,
      passkeyIpHost,
      abortConditional: () => conditionalAbortRef.current?.abort(),
      setLoading,
      finishLogin,
      t,
    });

  if (isSsoPopup() && searchParams.get("oidc_error")) {
    return null;
  }

  const logo = (
    <img
      src={wordmark(branding, isDark)}
      alt="Octop"
      className="mx-auto block h-12 w-auto max-w-65 object-contain"
    />
  );

  if (mfaChallenge) {
    return (
      <LoginMfaStep
        logo={logo}
        mfaChallenge={mfaChallenge}
        mfaMode={mfaMode}
        setMfaMode={setMfaMode}
        mfaCode={mfaCode}
        setMfaCode={setMfaCode}
        loading={loading}
        passkeyAvailable={passkeyAvailable}
        handleMfaVerify={handleMfaVerify}
        handleMfaPasskey={handleMfaPasskey}
        clearMfaStep={clearMfaStep}
      />
    );
  }

  return (
    <div className="login-screen box-border flex min-h-dvh items-center justify-center bg-sidebar p-6 pt-[max(24px,env(safe-area-inset-top,0px))] pr-[max(16px,env(safe-area-inset-right,0px))] pb-[max(24px,env(safe-area-inset-bottom,0px))] pl-[max(16px,env(safe-area-inset-left,0px))]">
      <Tray className="octop-blur-in w-full max-w-sm rounded-3xl">
        <TrayCard className="w-full gap-0 rounded-[18px] py-0 shadow-(--shadow-surface)">
          <CardContent className="flex flex-col items-center gap-5 px-8 pt-10 pb-8">
            {logo}

            <h2 className="m-0 text-center text-xl font-semibold tracking-tight text-foreground">
              {t("login.title")}
            </h2>

            <div className="relative w-full">
              <User className="login-field-icon pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input
                placeholder={t("login.username")}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete={
                  passwordlessLogin ? "username webauthn" : "username"
                }
                name="username"
                autoFocus
                className="h-10 rounded-lg pl-9"
              />
            </div>

            <div className="relative w-full">
              <Lock className="login-field-icon pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input
                type={passwordVisible ? "text" : "password"}
                placeholder={t("login.password")}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleLogin();
                }}
                autoComplete="current-password"
                name="password"
                className="h-10 rounded-lg pr-9 pl-9"
              />
              <button
                type="button"
                tabIndex={-1}
                aria-label={passwordVisible ? "hide password" : "show password"}
                onClick={() => setPasswordVisible((prev) => !prev)}
                className="login-eye absolute top-1/2 right-3 flex size-5 -translate-y-1/2 cursor-pointer items-center justify-center transition-colors"
              >
                {passwordVisible ? (
                  <EyeOff className="size-4" />
                ) : (
                  <Eye className="size-4" />
                )}
              </button>
            </div>

            {ldap?.enabled && (
              <p className="-mt-2 mb-0 w-full text-center text-xs leading-normal text-muted-foreground">
                {t("login.ldapHint", {
                  name: ldap.display_name.trim() || t("adminSso.ldap.kind"),
                })}
              </p>
            )}

            <CaptchaField
              ref={captchaRef}
              config={captcha}
              resetKey={captchaResetKey}
              slideHint={t("login.slideHint")}
              slideVerifiedLabel={t("login.slideVerified")}
              unsupportedLabel={t("login.unsupportedCaptcha")}
              onReadyChange={setCaptchaReady}
            />

            <ForgotPasswordModal
              open={showForgotHelp}
              onClose={() => setShowForgotHelp(false)}
            />

            <LoginAuthActions
              remember={remember}
              setRemember={setRemember}
              onOpenForgotHelp={() => setShowForgotHelp(true)}
              loading={loading}
              username={username}
              password={password}
              captchaReady={captchaReady}
              onLogin={() => void handleLogin()}
              passwordlessLogin={passwordlessLogin}
              passkeyAvailable={passkeyAvailable}
              passkeyIpHost={passkeyIpHost}
              conditionalOk={conditionalOk}
              onPasskeyLogin={() => void handlePasskeyLogin()}
              showCreateLocal={showCreateLocal}
              localAccountExists={localAccountExists}
              localLoading={localLoading}
              onLocalAccount={() => void handleLocalAccount()}
              providers={providers}
              ssoLoadingKind={ssoLoadingKind}
              onSso={(kind) => void onSso(kind)}
            />
          </CardContent>
        </TrayCard>
      </Tray>
    </div>
  );
}
