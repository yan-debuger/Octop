import { type ReactNode } from "react";
import { KeyRound } from "lucide-react";
import type { MfaMethod, OauthProviderStatus } from "@/api/modules/auth";
import feishuIcon from "@/assets/channels/feishu.svg";
import dingtalkIcon from "@/assets/channels/dingtalk.svg";
import wecomIcon from "@/assets/channels/wecom.svg";
import googleIcon from "@/assets/providers/google.svg";
import { Button, Checkbox, Label, Separator, Spinner } from "@octop/ui";
import { Fingerprint } from "lucide-react";
import { useTranslation } from "react-i18next";

export type MfaStepMode = "totp" | "recovery" | "passkey";

export function spacedTwoHan(label: string): string {
  // antd inserts a space between a two-character Chinese label.
  if (/^[\u4e00-\u9fff]{2}$/.test(label)) return `${label[0]} ${label[1]}`;
  return label;
}

export function loginProviderLabel(
  provider: OauthProviderStatus,
  t: (key: string, opts?: Record<string, string>) => string,
): string {
  const name = provider.display_name.trim();
  if (name) return name;
  return t(`login.providerKind.${provider.kind}`, {
    defaultValue: provider.kind,
  });
}

export function loginProviderIcon(provider: OauthProviderStatus): ReactNode {
  if (provider.kind === "feishu") {
    return (
      <img src={feishuIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  if (provider.kind === "dingtalk") {
    return (
      <img src={dingtalkIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  if (provider.kind === "wecom") {
    return (
      <img src={wecomIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  const name = provider.display_name.trim().toLowerCase();
  if (
    provider.kind === "oidc" &&
    (name === "google" || name.includes("google"))
  ) {
    return (
      <img src={googleIcon} alt="" width={18} height={18} draggable={false} />
    );
  }
  return <KeyRound size={18} />;
}

export function defaultMfaMode(methods: MfaMethod[]): MfaStepMode {
  if (methods.includes("totp")) return "totp";
  if (methods.includes("webauthn")) return "passkey";
  if (methods.includes("recovery")) return "recovery";
  return "totp";
}

export function LoginAuthActions({
  remember,
  setRemember,
  onOpenForgotHelp,
  loading,
  username,
  password,
  captchaReady,
  onLogin,
  passwordlessLogin,
  passkeyAvailable,
  passkeyIpHost,
  conditionalOk,
  onPasskeyLogin,
  showCreateLocal,
  localAccountExists,
  localLoading,
  onLocalAccount,
  providers,
  ssoLoadingKind,
  onSso,
}: {
  remember: boolean;
  setRemember: (v: boolean) => void;
  onOpenForgotHelp: () => void;
  loading: boolean;
  username: string;
  password: string;
  captchaReady: boolean;
  onLogin: () => void;
  passwordlessLogin: boolean;
  passkeyAvailable: boolean;
  passkeyIpHost: boolean;
  conditionalOk: boolean;
  onPasskeyLogin: () => void;
  showCreateLocal: boolean;
  localAccountExists: boolean;
  localLoading: boolean;
  onLocalAccount: () => void;
  providers: OauthProviderStatus[];
  ssoLoadingKind: string | null;
  onSso: (kind: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      <div className="flex w-full items-center justify-between gap-3">
        <Label
          htmlFor="login-remember"
          className="cursor-pointer font-normal text-muted-foreground"
        >
          <Checkbox
            id="login-remember"
            aria-label={t("login.remember")}
            checked={remember}
            onCheckedChange={(checked) => setRemember(checked)}
          />
          <span>{t("login.remember")}</span>
        </Label>
        <Button
          type="button"
          variant="link"
          size="sm"
          data-testid="login-forgot-password-toggle"
          onClick={onOpenForgotHelp}
          className="h-auto shrink-0 p-0 text-xs font-normal text-muted-foreground hover:text-foreground"
        >
          {t("login.forgotPassword", "Forgot password?")}
        </Button>
      </div>

      <Button
        type="button"
        size="lg"
        className="h-11 w-full rounded-lg font-medium"
        onClick={onLogin}
        disabled={loading || !username || !password || !captchaReady}
      >
        {loading ? <Spinner className="size-4" /> : null}
        {spacedTwoHan(t("login.submit"))}
      </Button>

      {passwordlessLogin ? (
        passkeyAvailable && !passkeyIpHost ? (
          conditionalOk ? (
            <Button
              type="button"
              variant="link"
              className="h-9 w-full font-medium"
              disabled={loading}
              onClick={onPasskeyLogin}
            >
              {loading ? (
                <Spinner className="size-4" />
              ) : (
                <Fingerprint className="size-4" />
              )}
              {t("login.passkeySignIn")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-11 w-full rounded-lg font-medium"
              disabled={loading}
              onClick={onPasskeyLogin}
            >
              {loading ? (
                <Spinner className="size-4" />
              ) : (
                <Fingerprint className="size-4" />
              )}
              {t("login.passkeySignIn")}
            </Button>
          )
        ) : (
          <p className="-mt-2 mb-0 w-full text-center text-xs leading-normal text-muted-foreground">
            {passkeyIpHost
              ? t("apiErrors.WEBAUTHN_INVALID_DOMAIN")
              : t("login.passkeyHttpsRequired")}
          </p>
        )
      ) : null}

      {(showCreateLocal || providers.length > 0) && (
        <div className="flex w-full items-center gap-3 text-xs text-muted-foreground">
          <Separator className="flex-1" />
          <span>{t("login.or")}</span>
          <Separator className="flex-1" />
        </div>
      )}

      {showCreateLocal && (
        <Button
          type="button"
          variant="outline"
          size="lg"
          data-testid="login-create-local"
          className="h-11 w-full rounded-lg font-medium"
          disabled={localLoading}
          onClick={onLocalAccount}
        >
          {localLoading ? <Spinner className="size-4" /> : null}
          {t(
            localAccountExists
              ? "login.signInLocalAccount"
              : "login.createLocalAccount",
          )}
        </Button>
      )}

      {providers.length > 0 && (
        <>
          {providers.map((provider) => (
            <Button
              key={provider.kind}
              type="button"
              variant="outline"
              size="lg"
              className="h-11 w-full rounded-lg font-medium"
              disabled={ssoLoadingKind === provider.kind}
              onClick={() => onSso(provider.kind)}
            >
              {ssoLoadingKind === provider.kind ? (
                <Spinner className="size-4" />
              ) : (
                loginProviderIcon(provider)
              )}
              {t("login.oidcWith", { name: loginProviderLabel(provider, t) })}
            </Button>
          ))}
        </>
      )}
    </>
  );
}
