import type { ReactNode } from "react";
import { ScrollViewStyleReset } from "expo-router/html";

/**
 * 웹 정적 내보내기의 바깥 HTML (웹 전용 — 네이티브 앱에는 영향 없음).
 * 이 서비스는 모바일 앱이므로 웹 미리보기도 휴대폰 폭으로만 보여 준다: 창이 450 보다 넓으면 화면을 가운데 450 폭으로 묶고 양옆은 회색 바탕.
 * - `#root` 를 묶으면 그 안의 절대 위치 요소(떠 있는 탭바 등)도 같이 묶인다.
 * - 바텀시트(React Native `Modal`)는 `#root` 밖 body 에 붙으므로 `[aria-modal]` 을 따로 같은 폭으로 묶는다.
 * - 화면 폭으로 계산하는 컴포넌트는 `lib/frame.ts` 의 `useScreenWidth()` 를 쓴다(같은 450).
 */
const FRAME_CSS = `
@media (min-width: 451px) {
  html, body { background-color: #E9EAEE; }
  #root { width: 100%; max-width: 450px; margin-left: auto; margin-right: auto; position: relative; overflow: hidden; box-shadow: 0 0 0 1px rgba(0,0,0,0.06), 0 12px 40px rgba(0,0,0,0.10); }
  [aria-modal="true"] { left: 0 !important; right: 0 !important; width: 100% !important; max-width: 450px !important; margin-left: auto !important; margin-right: auto !important; overflow: hidden; }
}
`;

export default function Root({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        {/* 홈 화면에 추가했을 때 주소창 없이 앱처럼 열리게 한다(아이폰은 앱 파일 설치가 안 되므로 스토어 출시 전 시연·검토용). */}
        <title>주부테크</title>
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="주부테크" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="theme-color" content="#FFFFFF" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: FRAME_CSS }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
