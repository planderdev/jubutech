import { Platform } from "react-native";
import * as Crypto from "expo-crypto";

/**
 * 네이티브(안드로이드·iOS)에는 WebCrypto 가 없다. 없으면 Supabase 로그인의 PKCE 가
 * 약한 방식(plain, 난수도 Math.random)으로 내려간다 — 2026-12-24 실제 APK 에서 경고로 확인.
 * expo-crypto 의 안전한 난수와 SHA-256 을 `crypto.getRandomValues`·`crypto.subtle.digest` 로 이어 붙여 S256 을 쓰게 한다.
 * 웹은 브라우저의 WebCrypto 를 그대로 쓴다. Supabase 클라이언트를 만들기 전에 불러와야 한다(`lib/supabase.ts` 첫 줄).
 */
if (Platform.OS !== "web") {
  const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown; subtle?: { digest?: unknown } } };
  const base = g.crypto ?? {};
  if (typeof base.getRandomValues !== "function" || typeof base.subtle?.digest !== "function") {
    g.crypto = {
      ...base,
      getRandomValues: typeof base.getRandomValues === "function" ? base.getRandomValues : Crypto.getRandomValues,
      subtle: {
        ...(base.subtle ?? {}),
        digest: (algorithm: string | { name: string }, data: BufferSource) => {
          const name = (typeof algorithm === "string" ? algorithm : algorithm.name).toUpperCase();
          if (name !== "SHA-256") return Promise.reject(new Error(`지원하지 않는 해시: ${name}`));
          return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data);
        },
      },
    };
  }
}
