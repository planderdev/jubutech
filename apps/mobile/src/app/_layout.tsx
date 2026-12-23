import "@/lib/clock"; // 반드시 첫 줄: 시계 모드·데모 날짜 옮기기
import { useEffect, useState, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "@/lib/auth";
import { ContentProvider } from "@/lib/content";
import { DemoProvider } from "@/lib/demo-store";
import { appConfigured } from "@/lib/supabase";
import { SP, T, typo } from "@/theme";

/**
 * 루트 스택. `(tabs)` 가 하단 5탭(B안: 체험단·지원금·주식·커뮤니티·마이)이고 그 안에서 `/campaigns`·`/finance`·`/journal` 이 서비스 Stack 이다.
 * 상세 화면(`/campaign/[id]`, `/campaign/[id]/apply`, `/application/[id]`, `/wallet`, `/legal/[doc]`)은 이 스택 위에 쌓인다(탭바 없음, PHP 상세 페이지와 같음).
 * Pretendard 는 app.json 의 expo-font 플러그인으로 네이티브 번들.
 */
/**
 * 웹 정적 내보내기(미리보기 배포)는 화면을 빌드 시점에 HTML 로 구워 둔다. 시계가 실제 시각이 되면서 "D-3" 같은 문구가
 * 빌드한 날과 보는 날에 달라져 하이드레이션이 어긋나므로, 웹에서는 첫 마운트 뒤에 화면 내용을 그린다
 * (구운 HTML 에는 빈 바탕만 남는다). 한 번 마운트된 뒤 새로 쌓이는 화면은 바로 그린다. 네이티브는 처음부터 그린다.
 */
let mountedOnce = Platform.OS !== "web";
function ClientOnly({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(mountedOnce);
  useEffect(() => { mountedOnce = true; setReady(true); }, []);
  return ready ? <>{children}</> : <View style={{ flex: 1, backgroundColor: T.background.normalAlternative }} />;
}

/**
 * 로그인 설정이 빠진 빌드 — 예전에는 데모 계정(서연맘)으로 넘어갔지만, 실제 앱에 데모 계정 내용이 섞이지 않도록 안내만 보여 준다.
 * 검토용 데모가 필요하면 `EXPO_PUBLIC_DEMO=1` 로 따로 켠다.
 */
function SetupNeeded() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: SP[8], padding: SP[24], backgroundColor: T.background.normalNormal }}>
      <Text style={typo("headline1", "bold")}>지금은 앱을 이용할 수 없어요</Text>
      <Text style={[typo("body2", "regular", T.label.alternative), { textAlign: "center" }]}>잠시 후 다시 열어 주세요. 계속되면 주부테크로 문의해 주세요.</Text>
      {__DEV__ ? <Text style={[typo("caption1", "regular", T.label.assistive), { textAlign: "center", marginTop: SP[8] }]}>개발 안내: EXPO_PUBLIC_SUPABASE_URL · EXPO_PUBLIC_SUPABASE_ANON_KEY · EXPO_PUBLIC_AUTH_ENABLED=1 을 설정하거나, 검토용 데모는 EXPO_PUBLIC_DEMO=1 로 켜요.</Text> : null}
    </View>
  );
}

export default function RootLayout() {
  if (!appConfigured) return <SetupNeeded />;
  return (
    <AuthProvider>
    <ContentProvider>
    <DemoProvider>
      <StatusBar style="dark" />
      <Stack screenLayout={({ children }) => <ClientOnly>{children}</ClientOnly>} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: T.background.normalAlternative } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="onboarding" />
        <Stack.Screen name="login" options={{ presentation: "modal" }} />
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="campaign/[id]/index" />
        <Stack.Screen name="campaign/[id]/apply" />
        <Stack.Screen name="application/[id]/index" />
        <Stack.Screen name="application/[id]/review" />
        <Stack.Screen name="application/[id]/rate" />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="invite" />
        <Stack.Screen name="legal/[doc]" />
        <Stack.Screen name="community/[id]/index" />
        <Stack.Screen name="community/new" />
        <Stack.Screen name="my-posts" />
        <Stack.Screen name="article/[id]" />
        <Stack.Screen name="saved" />
        <Stack.Screen name="trust" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="subsidy-profile" />
        <Stack.Screen name="referral" />
        <Stack.Screen name="notices" />
        <Stack.Screen name="contact" />
        <Stack.Screen name="about" />
        <Stack.Screen name="settings" />
        <Stack.Screen name="journal-entry/form" />
        <Stack.Screen name="journal-entry/[id]/index" />
        <Stack.Screen name="journal-entry/[id]/share" />
      </Stack>
    </DemoProvider>
    </ContentProvider>
    </AuthProvider>
  );
}
