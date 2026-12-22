import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@jubutech/shared/database";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const supabaseEnabled = !!(url && key);
/**
 * 로그인(카카오)은 Supabase 대시보드에 카카오 제공자를 켠 뒤 `EXPO_PUBLIC_AUTH_ENABLED=1` 로 따로 켠다.
 * 그 전에는 DB 콘텐츠는 읽되 계정은 데모(서연맘)로 둘러본다 — 키 없이 카카오 버튼이 실패하지 않게.
 */
export const authEnabled = supabaseEnabled && process.env.EXPO_PUBLIC_AUTH_ENABLED === "1";

/**
 * 웹 정적 내보내기·개발 서버는 화면을 Node 에서 한 번 그린다(서버 렌더). 거기엔 `window`(localStorage)가 없어서
 * AsyncStorage 를 그대로 쓰면 "window is not defined" 로 빌드가 죽는다 — 로그인을 켠 순간(2026-12-22 확인).
 * 서버 렌더에서는 세션을 읽지도 쓰지도 않고, 토큰 갱신 타이머도 돌리지 않는다. 기기·브라우저에서는 그대로 AsyncStorage.
 */
const serverRender = Platform.OS === "web" && typeof window === "undefined";
const sessionStorage = {
  getItem: (k: string) => (serverRender ? Promise.resolve(null) : AsyncStorage.getItem(k)),
  setItem: (k: string, v: string) => (serverRender ? Promise.resolve() : AsyncStorage.setItem(k, v)),
  removeItem: (k: string) => (serverRender ? Promise.resolve() : AsyncStorage.removeItem(k)),
};
const sessionOn = authEnabled && !serverRender;

/** 모바일용 Supabase 클라이언트 — 세션은 AsyncStorage 에 저장, 앱이 포그라운드일 때만 토큰 자동 갱신 */
export const supabase = createClient<Database>(url || "https://placeholder.supabase.co", key || "placeholder", {
  // PKCE: 카카오 OAuth 가 앱 딥링크로 `code` 를 돌려주면 `exchangeCodeForSession` 으로 세션을 만든다 (lib/auth.tsx)
  auth: { storage: sessionStorage, autoRefreshToken: sessionOn, persistSession: sessionOn, detectSessionInUrl: false, flowType: "pkce" },
});
