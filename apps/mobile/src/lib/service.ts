import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useSyncExternalStore } from "react";
import { useSegments } from "expo-router";
import type { ServiceMode } from "@jubutech/shared";

/**
 * 서비스와 탭 — PHP 데모(`app/layouts/user.php`)와 같은 구조. (W6 의 "B안" 하단 5탭은 2026-12-23 대표 지시로 되돌렸다)
 * - 상단 제목이 서비스 전환 버튼이다(`.top-nav__mode` → 시트 "어떤 일상을 시작할까요?"). `components/mode-sheet.tsx`
 * - 하단 탭은 지금 서비스의 4개(PHP `$navs`): 재테크 = 홈·정보·커뮤니티·마이 / 주식 = 요약·일지·분석·마이 / 체험단 = 홈·탐색·내 응모·마이
 * - 지금 서비스는 라우트로 정한다: `/campaigns`·`/finance`·`/journal` 아래면 그 서비스, `/community` 는 재테크(PHP 와 같음),
 *   `/my` 와 상세 화면은 마지막으로 쓴 서비스(PHP 의 `?mode=`).
 */
export type { ServiceMode };

export interface ServiceTab {
  /** expo-router 화면 이름 (서비스 폴더 안의 파일명 / 루트 탭 이름) */
  name: string;
  label: string;
  icon: string;
  /** PHP 데모의 대응 경로 (참고용) */
  phpPath: string;
}

export interface ServiceMeta {
  key: ServiceMode;
  /** 헤더 제목 */
  name: string;
  /** 짧은 이름 (온보딩 버튼 등) */
  shortLabel: string;
  description: string;
  icon: string;
  /** 이 서비스의 하단 탭(커뮤니티·마이 제외) */
  tabs: ServiceTab[];
}

export const SERVICES: ServiceMeta[] = [
  {
    key: "campaigns",
    name: "체험단 응모",
    shortLabel: "체험단",
    description: "관심 있는 체험을 찾아보세요",
    icon: "gift",
    tabs: [
      { name: "index", label: "홈", icon: "house", phpPath: "/campaigns" },
      { name: "explore", label: "탐색", icon: "search", phpPath: "/campaigns/explore" },
      { name: "applications", label: "내 응모", icon: "clipboard-check", phpPath: "/applications" },
    ],
  },
  {
    key: "finance",
    name: "재테크 정보",
    shortLabel: "지원금",
    description: "생활에 도움 되는 돈 이야기",
    icon: "wallet",
    tabs: [
      { name: "index", label: "홈", icon: "house", phpPath: "/finance" },
      { name: "categories", label: "정보", icon: "newspaper", phpPath: "/finance/categories" },
    ],
  },
  {
    key: "journal",
    name: "주식매매일지",
    shortLabel: "주식",
    description: "나의 투자 과정을 기록해요",
    icon: "notebook-pen",
    tabs: [
      { name: "index", label: "요약", icon: "house", phpPath: "/journal" },
      { name: "entries", label: "일지", icon: "notebook-pen", phpPath: "/journal/entries" },
      { name: "analysis", label: "분석", icon: "chart-no-axes-combined", phpPath: "/journal/analysis" },
    ],
  },
];

/** 서비스 전환 시트에 보이는 순서 (PHP `$modes`) */
export const MODE_ORDER: ServiceMode[] = ["finance", "journal", "campaigns"];

/** 하단 탭 한 칸 — `route` 는 `(tabs)` 안의 화면 이름, `href` 는 주소 */
export interface NavItem { route: string; href: string; label: string; icon: string }
const COMMUNITY_TAB: NavItem = { route: "community", href: "/community", label: "커뮤니티", icon: "messages-square" };
const MY_TAB: NavItem = { route: "my", href: "/my", label: "마이", icon: "user-round" };

/** 그 서비스의 하단 4탭 (PHP `$navs[$mode]`). 커뮤니티 탭은 재테크에만 있다 */
export function serviceNav(key: ServiceMode): NavItem[] {
  const own = serviceMeta(key).tabs.map((t) => ({ route: `${key}/${t.name}`, href: t.name === "index" ? `/${key}` : `/${key}/${t.name}`, label: t.label, icon: t.icon }));
  return key === "finance" ? [...own, COMMUNITY_TAB, MY_TAB] : [...own, MY_TAB];
}

/** `(tabs)` 에 등록하는 화면 전체 — 탭바는 이 중 지금 서비스의 4개만 보여 준다 */
export const TAB_ROUTES: string[] = [...SERVICES.flatMap((s) => s.tabs.map((t) => `${s.key}/${t.name}`)), COMMUNITY_TAB.route, MY_TAB.route];

/** 온보딩에서 고르지 않으면 체험단 (기획안 1-4) */
export const DEFAULT_SERVICE: ServiceMode = "campaigns";
const STORAGE_KEY = "jubutech.service";
const ONBOARDED_KEY = "jubutech.onboarded";

export function isServiceMode(v: unknown): v is ServiceMode {
  return v === "finance" || v === "journal" || v === "campaigns";
}

export function serviceMeta(key: ServiceMode): ServiceMeta {
  return SERVICES.find((s) => s.key === key) ?? SERVICES[0];
}

/* 마지막으로 쓴 서비스 — `/my`·상세 화면처럼 주소에 서비스가 없는 곳에서 쓴다 */
let lastMode: ServiceMode = DEFAULT_SERVICE;
const modeListeners = new Set<() => void>();
const subscribeMode = (fn: () => void) => { modeListeners.add(fn); return () => { modeListeners.delete(fn); }; };

/** 서비스를 바꾼다(전환 시트·라우트 이동). 다음 실행 때 이 서비스 홈으로 연다 */
export function setServiceMode(key: ServiceMode): void {
  if (key === lastMode) return;
  lastMode = key;
  saveLastService(key);
  modeListeners.forEach((fn) => fn());
}

/** 지금 서비스. 주소에 서비스가 있으면 그것, 커뮤니티는 재테크, 그 밖에는 마지막으로 쓴 서비스 */
export function useServiceMode(): ServiceMode {
  const segments = useSegments() as string[];
  const fromRoute: ServiceMode | undefined = segments.find(isServiceMode) ?? (segments.includes("community") ? "finance" : undefined);
  const stored = useSyncExternalStore(subscribeMode, () => lastMode, () => lastMode);
  useEffect(() => { if (fromRoute) setServiceMode(fromRoute); }, [fromRoute]);
  return fromRoute ?? stored;
}

/** 지금 서비스의 이름·탭 */
export function useService(): ServiceMeta {
  return serviceMeta(useServiceMode());
}

/** 저장해 둔 마지막 서비스를 한 번 읽어 온다(앱을 `/my` 같은 주소로 바로 열었을 때) */
export function hydrateServiceMode(): void {
  loadLastService().then((v) => { if (lastMode === DEFAULT_SERVICE && v !== lastMode) { lastMode = v; modeListeners.forEach((fn) => fn()); } }).catch(() => {});
}

/** 마지막으로 쓴 서비스 — 앱 재시작 시 그 서비스 홈으로 연다. */
export async function loadLastService(): Promise<ServiceMode> {
  try {
    const v = await AsyncStorage.getItem(STORAGE_KEY);
    return isServiceMode(v) ? v : DEFAULT_SERVICE;
  } catch {
    return DEFAULT_SERVICE;
  }
}

export function saveLastService(key: ServiceMode): void {
  AsyncStorage.setItem(STORAGE_KEY, key).catch(() => {});
}

/** 첫 실행 온보딩을 마쳤는지 */
export async function loadOnboarded(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(ONBOARDED_KEY)) === "1";
  } catch {
    return false;
  }
}

export function saveOnboarded(done = true): void {
  (done ? AsyncStorage.setItem(ONBOARDED_KEY, "1") : AsyncStorage.removeItem(ONBOARDED_KEY)).catch(() => {});
}
