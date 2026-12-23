import { useEffect, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/icon";
import { ModeSheet } from "@/components/mode-sheet";
import { IconButton } from "@/components/ui";
import { useDemo } from "@/lib/demo-store";
import { useService } from "@/lib/service";
import { CTRL, RAD, SHELL, SP, T, typo } from "@/theme";

/**
 * `.app-header > .top-nav--app` — 왼쪽 서비스 전환 버튼(`.top-nav__mode`: 서비스 이름 + 아래 화살표), 오른쪽 검색·알림.
 * 버튼을 누르면 서비스 전환 시트(`ModeSheet`)가 열린다. `heading` 을 주면 전환 버튼 대신 그 제목만 보여 준다.
 * 상세 화면(뒤로가기 + 가운데 제목)은 `title`·`onBack` 을 주면 된다.
 *
 * `overlay`(홈 계열) — PHP `.app-header{position:sticky}` + `.top-nav--app[data-scrolled=true]` 와 같이 본문 위에 떠 있다.
 * 맨 위에서는 배경이 없어 캔버스와 한 면이고, 스크롤하면 반투명 흰색 + 블러(유리)로 120ms 동안 바뀐다. 본문은 헤더 아래로 지나간다.
 * (예전에는 흰 막대 + 아래 선이어서 본문이 헤더 선에서 뚝 잘려 보였다)
 */
export function AppHeader({ title, heading, onBack, right, scrolled, overlay }: { title?: string; heading?: string; onBack?: () => void; right?: React.ReactNode; scrolled?: boolean; overlay?: boolean }) {
  const insets = useSafeAreaInsets();
  const service = useService();
  const router = useRouter();
  const { notifications, member } = useDemo();
  const unread = notifications.filter((n) => n.memberId === member.id && !n.read).length;
  // 헤더 검색은 그 서비스의 검색 화면으로 (커뮤니티·마이 탭은 체험단 탐색)
  const searchHref = service.key === "finance" ? "/finance/categories" : service.key === "journal" ? "/journal/entries" : "/campaigns/explore";
  const name = heading ?? service.name;
  const [modeOpen, setModeOpen] = useState(false);
  const [glass] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!overlay) return;
    Animated.timing(glass, { toValue: scrolled ? 1 : 0, duration: 120, useNativeDriver: Platform.OS !== "web" }).start();
  }, [glass, overlay, scrolled]);

  return (
    <View style={[s.header, overlay ? s.overlay : scrolled && s.headerScrolled, { paddingTop: insets.top }]}>
      {overlay ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, GLASS, { opacity: glass }]} /> : null}
      {onBack ? (
        <View style={s.bar}>
          <IconButton name="chevron-left" label="뒤로가기" onPress={onBack} />
          <Text style={[typo("headline1", "bold"), s.title]} numberOfLines={1}>{title}</Text>
          {right ?? <View style={{ width: CTRL.md }} />}
        </View>
      ) : (
        <View style={[s.bar, { paddingLeft: SHELL.gutter }]}>
          {heading ? (
            <Text style={[typo("heading2", "bold"), { flexShrink: 1 }]} numberOfLines={1} accessibilityRole="header">{name}</Text>
          ) : (
            <Pressable onPress={() => setModeOpen(true)} accessibilityRole="button" accessibilityLabel={`${name}, 서비스 바꾸기`} style={({ pressed }) => [s.mode, pressed && { opacity: 0.61 }]}>
              <Text style={[typo("heading2", "bold"), { flexShrink: 1 }]} numberOfLines={1}>{name}</Text>
              <Icon name="chevron-down" size={24} color={T.label.normal} />
            </Pressable>
          )}
          <View style={s.actions}>
            <IconButton name="search" label={`${name} 검색`} onPress={() => router.push(searchHref as Href)} />
            <View>
              <IconButton name="bell" label={`알림 ${unread}건`} onPress={() => router.push("/notifications" as Href)} />
              {unread ? <View style={s.dot} accessibilityElementsHidden /> : null}
            </View>
          </View>
        </View>
      )}
      {onBack || heading ? null : <ModeSheet open={modeOpen} current={service.key} onClose={() => setModeOpen(false)} />}
    </View>
  );
}

/** `.top-nav--app[data-scrolled=true]` — 웹은 반투명 + 블러, 블러가 없는 네이티브는 PHP 의 대체값(surface-raised)처럼 불투명 흰색 */
const GLASS: ViewStyle = Platform.OS === "web"
  ? ({ backgroundColor: T.background.transparentNormal, backdropFilter: "blur(24px) saturate(140%)", WebkitBackdropFilter: "blur(24px) saturate(140%)" } as ViewStyle)
  : { backgroundColor: T.background.elevatedNormal };

const s = StyleSheet.create({
  header: { backgroundColor: T.background.normalNormal, zIndex: 10 },
  overlay: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: "transparent" },
  headerScrolled: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: T.line.solidNormal },
  bar: { height: SHELL.headerHeight, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SHELL.gutter - SP[8] },
  title: { flex: 1, textAlign: "center" },
  mode: { flexDirection: "row", alignItems: "center", gap: SP[8], minHeight: CTRL.lg, flexShrink: 1 },
  actions: { flexDirection: "row", alignItems: "center", gap: SP[8] },
  dot: { position: "absolute", right: 12, top: SP[8], width: 4, height: 4, borderRadius: RAD.full, backgroundColor: T.primary.normal },
});
