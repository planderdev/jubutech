import { useEffect, useState, type ReactNode } from "react";
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/icon";
import { IconButton } from "@/components/ui";
import { ELEV, P, RAD, SP, T, TOUCH, typo } from "@/theme";

const NATIVE_DRIVER = Platform.OS !== "web";

/**
 * 시트의 틀 — 어두운 배경은 제자리에서 서서히 나타나고(fade), 시트만 아래에서 올라온다(PHP `.dialog::backdrop` + `sheet-enter 250ms ease-out`).
 * `Modal animationType="slide"` 는 어두운 배경까지 통째로 밀어 올려서 검은 면이 같이 올라오는 것처럼 보였다 — 그래서 직접 움직인다.
 * 닫을 때는 시트가 내려가고 배경이 사라진 뒤에 Modal 을 내린다.
 */
export function SheetModal({ open, onClose, children, style }: { open: boolean; onClose: () => void; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(open);
  const [height, setHeight] = useState(480);
  const [progress] = useState(() => new Animated.Value(0));
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (!mounted) return;
    const anim = open
      ? Animated.timing(progress, { toValue: 1, duration: 250, easing: Easing.out(Easing.cubic), useNativeDriver: NATIVE_DRIVER })
      : Animated.timing(progress, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: NATIVE_DRIVER });
    anim.start(({ finished }) => { if (finished && !open) setMounted(false); });
    return () => anim.stop();
  }, [open, mounted, progress]);
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] });
  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={s.root}>
        <Animated.View style={[StyleSheet.absoluteFill, s.dim, { opacity: progress }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="닫기" />
        </Animated.View>
        <Animated.View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={[s.sheet, { paddingBottom: SP[16] + insets.bottom, transform: [{ translateY }] }, style]}>
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

/** PHP `sheetStart()` — 아래에서 올라오는 시트: 제목 + 닫기 + 본문 + (하단 버튼) */
export function BottomSheet({ open, title, onClose, children, footer }: { open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  return (
    <SheetModal open={open} onClose={onClose}>
      <View style={s.header}>
        <Text style={typo("heading2", "bold")}>{title}</Text>
        <IconButton name="x" label="닫기" onPress={onClose} />
      </View>
      <View style={s.body}>{children}</View>
      {footer ? <View style={s.footer}>{footer}</View> : null}
    </SheetModal>
  );
}

export interface SheetAction { label: string; icon: string; danger?: boolean; onPress: () => void }

/** PHP `contentActionsSheet()` — "글 관리" 같은 행동 목록 */
export function ActionSheet({ open, title, actions, onClose }: { open: boolean; title: string; actions: SheetAction[]; onClose: () => void }) {
  return (
    <BottomSheet open={open} title={title} onClose={onClose}>
      {actions.map((a) => (
        <Pressable key={a.label} onPress={() => { onClose(); a.onPress(); }} accessibilityRole="button" style={({ pressed }) => [s.action, pressed && { backgroundColor: T.fill.alternative }]}>
          <Icon name={a.icon} size={20} color={a.danger ? P.red[500] : T.label.normal} />
          <Text style={typo("body1", "regular", a.danger ? P.red[500] : T.label.normal)}>{a.label}</Text>
        </Pressable>
      ))}
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  /* `.dialog--sheet::backdrop` — 검정 40% */
  dim: { backgroundColor: "rgba(0, 0, 0, 0.4)" },
  sheet: { backgroundColor: T.background.normalNormal, borderTopLeftRadius: RAD.xl, borderTopRightRadius: RAD.xl, paddingTop: SP[8], maxHeight: "85%", ...ELEV.large },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: SP[24], paddingRight: SP[8], minHeight: SP[56] },
  body: { paddingHorizontal: SP[16] },
  footer: { flexDirection: "row", gap: SP[8], paddingHorizontal: SP[16], paddingTop: SP[16] },
  action: { flexDirection: "row", alignItems: "center", gap: SP[16], minHeight: TOUCH, paddingHorizontal: SP[8], paddingVertical: SP[8], borderRadius: RAD.md },
});
