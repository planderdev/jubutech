import { MyPage } from "@/components/my-page";
import { useServiceMode } from "@/lib/service";

/** 마이 탭 — PHP `/mypage?mode=…`. 지금 서비스에 따라 하단 탭과 나의 활동 순서가 달라진다 */
export default function Screen() {
  return <MyPage mode={useServiceMode()} />;
}
