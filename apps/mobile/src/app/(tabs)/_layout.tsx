import { useEffect } from "react";
import { Tabs } from "expo-router";
import { FloatingTabBar } from "@/components/floating-tab-bar";
import { TAB_ROUTES, hydrateServiceMode } from "@/lib/service";
import { T } from "@/theme";

/**
 * 하단 탭 — PHP 데모와 같이 지금 서비스의 4개만 보인다(`serviceNav`). 화면은 세 서비스의 탭 화면 전부 + 커뮤니티 + 마이를
 * 한 탭 내비게이터에 등록해 두고, 탭바(`FloatingTabBar`)가 서비스에 맞는 칸만 그린다. 서비스 전환은 상단 제목 버튼.
 */
export default function TabsLayout() {
  useEffect(() => { hydrateServiceMode(); }, []);
  return (
    <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: T.background.normalAlternative }, lazy: true }} tabBar={(props) => <FloatingTabBar {...props} />}>
      {TAB_ROUTES.map((name) => (
        <Tabs.Screen key={name} name={name} />
      ))}
    </Tabs>
  );
}
