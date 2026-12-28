import type { TFunction } from "i18next";
import { message } from "@/utils/message";
import {
  clearAuthToken,
  setAuthToken,
  setRememberLoginPreference,
} from "@/api";
import {
  authApi,
  isMfaChallenge,
  type LdapStatus,
  type MfaChallengeResponse,
  type MfaMethod,
  type OauthProviderStatus,
} from "@/api/modules/auth";
import type { PublicCaptchaConfig } from "./captchaAdapters";
import { isDesktopShell } from "@/utils/desktopBridge";
import { apiErrorMessage } from "@/utils/apiError";
import { openSsoPopup } from "@/utils/ssoPopup";
import {
  isWebAuthnAbortError,
  webauthnErrorMessage,
  webauthnGet,
} from "@/utils/webauthn";
import {
  isLocalDesktopUser,
  releaseDesktopLocalAutoLogin,
  renewDesktopSession,
} from "@/api/desktopSession";
import { defaultMfaMode, type MfaStepMode } from "./LoginAuthActions";

export function probeLoginAuthStatus({
  isCancelled,
  navigate,
  setShowCreateLocal,
  setLocalAccountExists,
  setProviders,
  setLdap,
  setPasswordlessLogin,
  setCaptcha,
}: {
  isCancelled: () => boolean;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  setShowCreateLocal: (v: boolean) => void;
  setLocalAccountExists: (v: boolean) => void;
  setProviders: (items: OauthProviderStatus[]) => void;
  setLdap: (status: LdapStatus) => void;
  setPasswordlessLogin: (enabled: boolean) => void;
  setCaptcha: (cfg: PublicCaptchaConfig) => void;
}): void {
  authApi
    .getAuthStatus()
    .then((status) => {
      if (isCancelled()) return;
      if (status.setup_required) {
        clearAuthToken();
        navigate("/setup", { replace: true });
        return;
      }
      if (isDesktopShell()) {
        setShowCreateLocal(true);
        setLocalAccountExists(status.local_account);
      }
      authApi
        .getOauthStatus()
        .then((next) => {
          if (!isCancelled()) {
            setProviders(next.providers.filter((item) => item.enabled));
          }
        })
        .catch(() => {});
      authApi
        .getLdapStatus()
        .then((next) => {
          if (!isCancelled()) setLdap(next);
        })
        .catch(() => {});
      authApi
        .getPasskeyLoginStatus()
        .then((next) => {
          if (!isCancelled()) {
            setPasswordlessLogin(next.passwordless_login === true);
          }
        })
        .catch(() => {});
      authApi
        .getCaptcha()
        .then((next) => {
          if (!isCancelled()) setCaptcha(next);
        })
        .catch(() => {
          if (!isCancelled()) setCaptcha({ provider: "slider" });
        });
    })
    .catch(() => {
      // Backend unreachable — let the user attempt login and show a real error.
    });
}

export async function startLoginSsoFlow({
  kind,
  remember,
  setSsoLoadingKind,
  t,
}: {
  kind: string;
  remember: boolean;
  setSsoLoadingKind: (
    value: string | null | ((current: string | null) => string | null),
  ) => void;
  t: TFunction;
}): Promise<void> {
  setSsoLoadingKind(kind);
  setRememberLoginPreference(remember);
  let popup: Window | null = null;
  if (kind !== "oidc") {
    popup = openSsoPopup();
  }
  try {
    const { authorization_url } = await authApi.startOauth(kind, "/chat");
    if (kind === "oidc") {
      window.location.href = authorization_url;
      return;
    }
    if (popup && !popup.closed) {
      popup.location.href = authorization_url;
      const timer = window.setInterval(() => {
        if (!popup || popup.closed) {
          window.clearInterval(timer);
          setSsoLoadingKind((current) => (current === kind ? null : current));
        }
      }, 400);
    } else {
      popup?.close();
      message.error(t("account.ssoPopupBlocked"));
      setSsoLoadingKind(null);
    }
  } catch (err) {
    popup?.close();
    message.error(apiErrorMessage(err, t("login.oidcStartFailed"), t));
    setSsoLoadingKind(null);
  }
}

export async function runLocalDesktopLogin({
  localAccountExists,
  navigate,
  setLocalLoading,
  t,
}: {
  localAccountExists: boolean;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  setLocalLoading: (v: boolean) => void;
  t: TFunction;
}): Promise<void> {
  if (!localAccountExists) {
    navigate("/setup?localAccount=1");
    return;
  }
  setLocalLoading(true);
  try {
    releaseDesktopLocalAutoLogin();
    const issued = await renewDesktopSession();
    if (!issued?.access_token || !isLocalDesktopUser(issued.access_token)) {
      message.error(t("login.localSignInFailed"));
      setLocalLoading(false);
      return;
    }
    setAuthToken(issued.access_token, true);
    navigate("/chat", { replace: true });
  } catch (err) {
    message.error(apiErrorMessage(err, t("login.localSignInFailed"), t));
  }
  setLocalLoading(false);
}

export async function runPasswordLogin({
  username,
  password,
  captchaReady,
  getCaptchaToken,
  setLoading,
  setMfaChallenge,
  setMfaMode,
  setMfaCode,
  setPassword,
  finishLogin,
  resetCaptcha,
  t,
}: {
  username: string;
  password: string;
  captchaReady: boolean;
  getCaptchaToken: () => Promise<string | undefined> | undefined;
  setLoading: (v: boolean) => void;
  setMfaChallenge: (v: MfaChallengeResponse | null) => void;
  setMfaMode: (v: MfaStepMode) => void;
  setMfaCode: (v: string) => void;
  setPassword: (v: string) => void;
  finishLogin: (
    accessToken: string,
    locale: string | null | undefined,
  ) => Promise<void>;
  resetCaptcha: () => void;
  t: TFunction;
}): Promise<void> {
  if (!username || !password || !captchaReady) return;
  setLoading(true);
  try {
    const token = await getCaptchaToken();
    const res = await authApi.login(username, password, token);
    if (isMfaChallenge(res)) {
      setMfaChallenge(res);
      setMfaMode(defaultMfaMode(res.methods));
      setMfaCode("");
      setPassword("");
      setLoading(false);
      return;
    }
    await finishLogin(res.access_token, res.user.locale);
  } catch (err) {
    message.error(apiErrorMessage(err, t("login.failed"), t));
    resetCaptcha();
  }
  setLoading(false);
}

export async function runMfaCodeVerify({
  mfaChallenge,
  mfaMode,
  mfaCode,
  setLoading,
  finishLogin,
  t,
}: {
  mfaChallenge: MfaChallengeResponse | null;
  mfaMode: MfaStepMode;
  mfaCode: string;
  setLoading: (v: boolean) => void;
  finishLogin: (
    accessToken: string,
    locale: string | null | undefined,
  ) => Promise<void>;
  t: TFunction;
}): Promise<void> {
  if (!mfaChallenge || !mfaCode.trim()) return;
  setLoading(true);
  try {
    const method: MfaMethod = mfaMode === "recovery" ? "recovery" : "totp";
    const res = await authApi.mfaVerify({
      mfa_token: mfaChallenge.mfa_token,
      method,
      code: mfaCode.trim(),
    });
    await finishLogin(res.access_token, res.user.locale);
  } catch (err) {
    message.error(apiErrorMessage(err, t("login.mfaFailed"), t));
  }
  setLoading(false);
}

export async function runMfaPasskeyVerify({
  mfaChallenge,
  passkeyAvailable,
  passkeyIpHost,
  setLoading,
  finishLogin,
  t,
}: {
  mfaChallenge: MfaChallengeResponse | null;
  passkeyAvailable: boolean;
  passkeyIpHost: boolean;
  setLoading: (v: boolean) => void;
  finishLogin: (
    accessToken: string,
    locale: string | null | undefined,
  ) => Promise<void>;
  t: TFunction;
}): Promise<void> {
  if (!mfaChallenge) return;
  if (!passkeyAvailable) {
    message.warning(t("login.mfaPasskeyUnavailable"));
    return;
  }
  if (passkeyIpHost) {
    message.warning(t("apiErrors.WEBAUTHN_INVALID_DOMAIN"));
    return;
  }
  setLoading(true);
  try {
    const options = await authApi.mfaPasskeyOptions(mfaChallenge.mfa_token);
    const credential = await webauthnGet(options);
    const res = await authApi.mfaVerify({
      mfa_token: mfaChallenge.mfa_token,
      method: "webauthn",
      credential,
    });
    await finishLogin(res.access_token, res.user.locale);
  } catch (err) {
    message.error(
      webauthnErrorMessage(err, t) ??
        apiErrorMessage(err, t("login.mfaFailed"), t),
    );
  }
  setLoading(false);
}

export async function runPasskeySignIn({
  passkeyAvailable,
  passkeyIpHost,
  abortConditional,
  setLoading,
  finishLogin,
  t,
}: {
  passkeyAvailable: boolean;
  passkeyIpHost: boolean;
  abortConditional: () => void;
  setLoading: (v: boolean) => void;
  finishLogin: (
    accessToken: string,
    locale: string | null | undefined,
  ) => Promise<void>;
  t: TFunction;
}): Promise<void> {
  if (!passkeyAvailable) {
    message.warning(t("login.passkeyHttpsRequired"));
    return;
  }
  if (passkeyIpHost) {
    message.warning(t("apiErrors.WEBAUTHN_INVALID_DOMAIN"));
    return;
  }
  abortConditional();
  setLoading(true);
  try {
    const options = await authApi.passkeyLoginOptions();
    const credential = await webauthnGet(options);
    const res = await authApi.passkeyLoginVerify(credential);
    await finishLogin(res.access_token, res.user.locale);
  } catch (err) {
    if (isWebAuthnAbortError(err)) {
      setLoading(false);
      return;
    }
    message.error(
      webauthnErrorMessage(err, t) ??
        apiErrorMessage(err, t("login.passkeyFailed"), t),
    );
  }
  setLoading(false);
}
