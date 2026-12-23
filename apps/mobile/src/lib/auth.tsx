import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import type { Session } from "@supabase/supabase-js";
import { supabase, authEnabled } from "@/lib/supabase";

/**
 * 모바일 로그인 — Supabase Auth + 카카오(OAuth) · iOS 는 Apple 로그인도(심사 지침 4.8). 네이티브 카카오 SDK 없이 브라우저 창으로 로그인하므로 Expo Go 에서도 된다.
 * 흐름: signInWithOAuth(kakao, redirectTo=앱 딥링크, PKCE) → 시스템 브라우저 → 카카오 동의 → Supabase 콜백 → 앱 딥링크(?code=) → exchangeCodeForSession.
 * 가입과 동시에 `profiles` 행은 DB 트리거(handle_new_user)가 만든다. 웹(Auth.js)과 계정 통합은 W8 에서.
 * 로그인이 꺼진 빌드는 검토용 데모(`EXPO_PUBLIC_DEMO=1`, 서연맘으로 둘러보기)뿐이다 — 실제 빌드에는 데모 계정이 없다(`lib/supabase.ts`).
 */
WebBrowser.maybeCompleteAuthSession();

export type AuthStatus = "loading" | "guest" | "signed-in" | "demo";

export interface AuthUser {
  id: string;
  nickname: string;
  avatarUrl?: string;
  email?: string;
  provider?: string;
}

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  session: Session | null;
  /** 카카오 로그인 — 성공·취소·오류를 돌려준다. 데모 모드면 `{ ok: false, reason: "disabled" }` */
  signInWithKakao: () => Promise<{ ok: true } | { ok: false; reason: "disabled" | "cancelled" | "error"; message?: string }>;
  /**
   * Apple 로 로그인 — iOS 전용(App Store 심사 지침 4.8: 다른 소셜 로그인이 있으면 Apple 로그인도 있어야 한다).
   * 이름·이메일은 요청하지 않는다(식별자만). Supabase 에 Apple 제공자가 켜져 있어야 한다(Client ID = 앱 번들 ID).
   */
  signInWithApple: () => Promise<{ ok: true } | { ok: false; reason: "disabled" | "cancelled" | "error"; message?: string }>;
  /** 이 기기에서 Apple 로그인 버튼을 보여 줄지 (iOS 13+ 이고 로그인이 켜져 있을 때) */
  appleAvailable: boolean;
  signOut: () => Promise<void>;
  /** 계정 삭제(Apple 5.1.1·Google 요건). 서버 RPC `delete_my_account` 는 W8 에서 들어오고, 그 전엔 세션만 끊고 접수 안내 */
  deleteAccount: () => Promise<{ ok: boolean; message: string }>;
  /** 딥링크로 받은 콜백 URL 을 세션으로 바꾼다 (app/auth/callback.tsx 에서 사용) */
  completeFromUrl: (url: string) => Promise<boolean>;
}

const Ctx = createContext<AuthState | null>(null);

/** 콜백 딥링크 — Expo Go: exp://…/--/auth/callback, 빌드: jubutech://auth/callback. 둘 다 Supabase Redirect URLs 에 등록 */
export const authRedirectUri = () => Linking.createURL("auth/callback");

function toUser(session: Session | null): AuthUser | null {
  if (!session?.user) return null;
  const m = (session.user.user_metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return {
    id: session.user.id,
    nickname: str(m.nickname) ?? str(m.name) ?? str(m.full_name) ?? str(m.preferred_username) ?? `주부${session.user.id.slice(0, 4)}`,
    avatarUrl: str(m.avatar_url) ?? str(m.picture),
    email: session.user.email ?? undefined,
    provider: session.user.app_metadata?.provider,
  };
}

/** 콜백 URL 에서 `code`(PKCE) 또는 `#access_token`(implicit) 을 꺼내 세션으로 */
async function sessionFromUrl(url: string): Promise<boolean> {
  const parsed = Linking.parse(url);
  const code = parsed.queryParams?.code;
  if (typeof code === "string" && code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return !error;
  }
  const hash = url.split("#")[1];
  if (hash) {
    const q = new URLSearchParams(hash);
    const access_token = q.get("access_token");
    const refresh_token = q.get("refresh_token");
    if (access_token && refresh_token) {
      const { error } = await supabase.auth.setSession({ access_token, refresh_token });
      return !error;
    }
  }
  return false;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(authEnabled);

  useEffect(() => {
    if (!authEnabled) return;
    let alive = true;
    supabase.auth
      .getSession()
      .then(({ data }) => alive && setSession(data.session))
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => alive && setSession(s));
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signInWithKakao = useCallback<AuthState["signInWithKakao"]>(async () => {
    if (!authEnabled) return { ok: false, reason: "disabled" };
    try {
      const redirectTo = authRedirectUri();
      const { data, error } = await supabase.auth.signInWithOAuth({ provider: "kakao", options: { redirectTo, skipBrowserRedirect: true } });
      if (error || !data.url) return { ok: false, reason: "error", message: error?.message };
      if (Platform.OS === "web") {
        window.location.assign(data.url);
        return { ok: true };
      }
      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo, { preferEphemeralSession: false });
      if (result.type !== "success") return { ok: false, reason: "cancelled" };
      const ok = await sessionFromUrl(result.url);
      return ok ? { ok: true } : { ok: false, reason: "error", message: "로그인 응답을 세션으로 바꾸지 못했어요." };
    } catch (e) {
      return { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) };
    }
  }, []);

  const [appleAvailable, setAppleAvailable] = useState(false);
  useEffect(() => {
    if (!authEnabled || Platform.OS !== "ios") return;
    let alive = true;
    AppleAuthentication.isAvailableAsync().then((ok) => alive && setAppleAvailable(ok)).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const signInWithApple = useCallback<AuthState["signInWithApple"]>(async () => {
    if (!authEnabled || Platform.OS !== "ios") return { ok: false, reason: "disabled" };
    try {
      // 재사용 공격 방지용 일회 값: Apple 에는 해시를, Supabase 에는 원문을 준다(Supabase 가 토큰 안의 해시와 맞춰 본다)
      const rawNonce = Crypto.randomUUID() + Crypto.randomUUID();
      const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
      const credential = await AppleAuthentication.signInAsync({ nonce: hashedNonce });
      if (!credential.identityToken) return { ok: false, reason: "error", message: "Apple 에서 로그인 정보를 받지 못했어요." };
      const { error } = await supabase.auth.signInWithIdToken({ provider: "apple", token: credential.identityToken, nonce: rawNonce });
      return error ? { ok: false, reason: "error", message: "Apple 로그인을 완료하지 못했어요. 잠시 후 다시 시도해 주세요." } : { ok: true };
    } catch (e) {
      if ((e as { code?: string } | null)?.code === "ERR_REQUEST_CANCELED") return { ok: false, reason: "cancelled" };
      return { ok: false, reason: "error", message: "Apple 로그인에 실패했어요. 잠시 후 다시 시도해 주세요." };
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!authEnabled) return;
    await supabase.auth.signOut().catch(() => {});
    setSession(null);
  }, []);

  const completeFromUrl = useCallback(async (url: string) => (authEnabled ? sessionFromUrl(url) : false), []);

  const deleteAccount = useCallback(async () => {
    if (!authEnabled || !session) return { ok: false, message: "로그인한 계정이 없어요." };
    // 서버 측 삭제 함수(auth.users + 프로필·응모·지갑)는 데이터 연결(W8)에서 추가. 없으면 세션을 끊고 접수로 처리해 문의 경로로 넘긴다
    const rpc = (supabase as unknown as { rpc: (fn: string) => Promise<{ error: { message: string } | null }> }).rpc;
    const { error } = await rpc("delete_my_account").catch((e: unknown) => ({ error: { message: e instanceof Error ? e.message : String(e) } }));
    await supabase.auth.signOut().catch(() => {});
    setSession(null);
    return error ? { ok: true, message: "계정 삭제를 접수했어요. 서버 처리는 문의로 확인할 수 있어요." } : { ok: true, message: "계정이 삭제됐어요." };
  }, [session]);

  const value = useMemo<AuthState>(() => {
    const user = toUser(session);
    const status: AuthStatus = !authEnabled ? "demo" : loading ? "loading" : user ? "signed-in" : "guest";
    return { status, user, session, signInWithKakao, signInWithApple, appleAvailable, signOut, completeFromUrl, deleteAccount };
  }, [session, loading, signInWithKakao, signInWithApple, appleAvailable, signOut, completeFromUrl, deleteAccount]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error("AuthProvider 안에서만 useAuth 를 쓸 수 있어요");
  return v;
}
