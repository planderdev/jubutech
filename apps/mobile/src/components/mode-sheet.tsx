import { Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { Icon } from "@/components/icon";
import { BottomSheet } from "@/components/sheet";
import { Badge } from "@/components/ui";
import { MODE_ORDER, serviceMeta, setServiceMode, type ServiceMode } from "@/lib/service";
import { RAD, SP, T, typo } from "@/theme";

/**
 * 서비스 전환 시트 — PHP `mode-sheet`("어떤 일상을 시작할까요?"). 세 서비스를 `.list-row--choice` 로 보여 주고
 * 지금 서비스에는 "이용 중" 배지. 고르면 그 서비스 홈으로 가고 하단 탭이 그 서비스 것으로 바뀐다.
 */
export function ModeSheet({ open, current, onClose }: { open: boolean; current: ServiceMode; onClose: () => void }) {
  const router = useRouter();
  const choose = (key: ServiceMode) => {
    onClose();
    setServiceMode(key);
    router.navigate(`/${key}` as Href);
  };
  return (
    <BottomSheet open={open} title="어떤 일상을 시작할까요?" onClose={onClose}>
      <Text style={[typo("body2", "regular", T.label.alternative), s.lead]}>주부테크의 세 가지 서비스를 만나보세요.</Text>
      <View style={{ gap: SP[8] }}>
        {MODE_ORDER.map((key) => {
          const m = serviceMeta(key);
          const active = key === current;
          return (
            <Pressable key={key} onPress={() => choose(key)} accessibilityRole="button" accessibilityState={{ selected: active }} style={({ pressed }) => [s.row, active && s.rowActive, pressed && !active && { backgroundColor: T.fill.alternative }]}>
              <View style={[s.asset, active && { backgroundColor: T.primary.normal }]}>
                <Icon name={m.icon} size={24} color={active ? T.alias.staticWhite : T.label.neutral} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={typo("body1", "semibold")}>{m.name}</Text>
                <Text style={typo("label2", "regular", T.label.alternative)}>{m.description}</Text>
              </View>
              {active ? <View style={{ alignSelf: "center" }}><Badge label="이용 중" /></View> : <Icon name="chevron-right" size={20} color={T.label.assistive} />}
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  lead: { paddingHorizontal: SP[8], marginBottom: SP[16] },
  row: { flexDirection: "row", alignItems: "center", gap: SP[16], minHeight: SP[56], padding: SP[16], borderRadius: RAD.lg, borderWidth: 1, borderColor: T.line.normalNormal },
  rowActive: { borderColor: T.primary.normal, backgroundColor: T.primary.soft },
  asset: { width: SP[56], height: SP[56], borderRadius: RAD.lg, backgroundColor: T.fill.normal, alignItems: "center", justifyContent: "center" },
});
