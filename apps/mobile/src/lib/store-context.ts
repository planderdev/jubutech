import { createContext } from "react";
import type { DemoStore } from "@/lib/demo-store";

/** 화면이 `useDemo()` 로 읽는 저장소. 데모(`demo-store.tsx`)와 실제 회원(`live-store.tsx`)이 같은 자리에 값을 넣는다 */
export const StoreContext = createContext<DemoStore | null>(null);
