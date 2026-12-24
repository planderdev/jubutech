import { Platform, useWindowDimensions } from "react-native";

/**
 * 웹 미리보기는 넓은 화면에서도 휴대폰 폭으로만 보인다(`app/+html.tsx` 의 CSS 가 화면을 가운데 450 폭으로 묶는다).
 * `useWindowDimensions()` 는 브라우저 창 폭을 그대로 주므로, 화면 폭으로 계산하는 곳(가로 페이징·2열 카드)은 이 훅을 쓴다.
 * 네이티브에서는 창 폭과 같다. 450 은 떠 있는 탭바(`floating-tab-bar.tsx`)의 최대 폭과 같은 값이다.
 */
export const WEB_FRAME_MAX = 450;

export function useScreenWidth(): number {
  const { width } = useWindowDimensions();
  return Platform.OS === "web" ? Math.min(width, WEB_FRAME_MAX) : width;
}
