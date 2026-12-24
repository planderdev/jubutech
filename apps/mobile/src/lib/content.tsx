import "@/lib/clock";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DEMO_ARTICLES, DEMO_CAMPAIGNS, DEMO_CATEGORIES, DEMO_NOTICES, appNow, demoHomeCategories, demoRegionalArticles, demoVisibleArticles, rowToArticle, rowToCampaign, toKst, type ArticleRow, type DemoArticle, type DemoCampaign, type DemoCategory, type DemoNotice } from "@jubutech/shared";
import { View } from "react-native";
import { demoMode, supabase, supabaseEnabled } from "@/lib/supabase";
import { T } from "@/theme";

/**
 * 로그인 없이 읽는 공개 콘텐츠: 재테크 정보(글·카테고리) · 체험단 · 공지 · 운영 규칙(app_settings).
 * 실제 빌드(로그인 켜짐)는 DB 에서 읽은 것만 보여 준다 — 읽지 못했거나 행이 없으면 빈 목록이고, 예시 글·예시 체험단으로 채우지 않는다.
 * 첫 읽기가 끝날 때까지(최대 6초)는 빈 바탕만 그려서 "없어요" 화면이 잠깐 비치지 않게 한다.
 * 검토용 데모 빌드(`demoMode`)만 예전처럼 데모 픽스처(PHP `fixtures.php` 와 같은 값)를 쓴다: 키가 없거나 읽기에 실패하면 전체를,
 * 묶음에 행이 없으면 그 묶음만 — `sources` 참고.
 * 공개 여부 판단 기준 시각은 언제나 지금 시각(`appNow()`). 데모 픽스처는 `lib/clock.ts` 가 오늘 기준으로 날짜를 옮겨 둔다.
 */
export type ContentSource = "demo" | "supabase";

/** 묶음별 출처. 화면 하단 디버그 표시와 점검 스크립트가 읽는다 */
export interface ContentSources { articles: ContentSource; campaigns: ContentSource; notices: ContentSource; rules: ContentSource }

interface ContentState {
  /** 재테크 정보(글·카테고리)의 출처 — 이전 이름 유지 */
  source: ContentSource;
  sources: ContentSources;
  /** 체험단 전체(노출 기간·모집 상태 판단은 화면에서 `demoVisibleCampaigns` 등으로) */
  campaigns: DemoCampaign[];
  /** 공지 (고정 먼저, 최신순 정렬은 화면에서) */
  notices: DemoNotice[];
  /** `app_settings` 행. 없으면 null → 기본 규칙. 기기 안 검토용 덮어쓰기가 이 위에 얹힌다 */
  ruleRows: { key: string; value: unknown }[] | null;
  /** 게시 중인 글 (PHP visibleArticle) */
  articles: DemoArticle[];
  /** 사용 중인 카테고리 전체 (order 순) */
  categories: DemoCategory[];
  /** 홈 숏컷 순서 (기본 카테고리 우선) */
  homeCategories: DemoCategory[];
  regionalArticles: (region: string) => DemoArticle[];
  now: string;
}

const ContentContext = createContext<ContentState | null>(null);

function build(source: ContentSource, articles: DemoArticle[], categories: DemoCategory[], extra: Pick<ContentState, "campaigns" | "notices" | "ruleRows"> & { sources: Omit<ContentSources, "articles"> }): ContentState {
  const now = appNow();
  const enabled = categories.filter((c) => c.enabled).sort((a, b) => a.order - b.order);
  return {
    source,
    sources: { articles: source, ...extra.sources },
    campaigns: extra.campaigns,
    notices: extra.notices,
    ruleRows: extra.ruleRows,
    now,
    articles: demoVisibleArticles(articles, now).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
    categories: enabled,
    homeCategories: demoHomeCategories(categories),
    regionalArticles: (region: string) => demoRegionalArticles(region, articles, now),
  };
}

type CategoryRow = { id: string; name: string; icon: string; sort: number; enabled: boolean };
type NoticeRow = { id: string; title: string; body: string; pinned: boolean; created_at: string };
type SettingRow = { key: string; value: unknown };

export interface LoadedContent {
  articles: DemoArticle[];
  categories: DemoCategory[];
  /** null = 읽지 못했거나 행이 없다 → 데모를 쓴다 */
  campaigns: DemoCampaign[] | null;
  notices: DemoNotice[] | null;
  ruleRows: SettingRow[] | null;
}

/** 실패한 묶음은 null 로 돌려 그 묶음만 데모로 남긴다 (글·카테고리가 실패하면 전체 null) */
export async function fetchContent(): Promise<LoadedContent | null> {
  if (!supabaseEnabled) return null;
  const [a, c, cp, n, st] = await Promise.all([
    supabase.from("info_articles").select("*").eq("status", "published").order("published_at", { ascending: false }),
    supabase.from("info_categories").select("*").order("sort"),
    // RLS "campaigns: public read when live" 가 초안·검수 중 캠페인을 걸러 준다
    supabase.from("campaigns").select("*").order("recruitment_end_at", { ascending: true }),
    supabase.from("notices").select("*").order("created_at", { ascending: false }),
    supabase.from("app_settings").select("key,value"),
  ]);
  if (a.error || c.error || !a.data || !c.data) return null;
  const rows = <T,>(r: { error: unknown; data: unknown[] | null }): T[] | null => (!r.error && r.data && r.data.length ? (r.data as T[]) : null);
  const campaignRows = rows<Parameters<typeof rowToCampaign>[0]>(cp);
  const noticeRows = rows<NoticeRow>(n);
  return {
    articles: a.data.map((r) => rowToArticle(r as unknown as ArticleRow)),
    categories: (c.data as CategoryRow[]).map((r) => ({ id: r.id, name: r.name, icon: r.icon, order: r.sort, enabled: r.enabled })),
    campaigns: campaignRows ? campaignRows.map(rowToCampaign) : null,
    notices: noticeRows ? noticeRows.map((r) => ({ id: r.id, title: r.title, body: r.body, pinned: r.pinned, createdAt: toKst(r.created_at) })) : null,
    ruleRows: rows<SettingRow>(st),
  };
}

const DEMO_EXTRA = { campaigns: DEMO_CAMPAIGNS, notices: DEMO_NOTICES, ruleRows: null, sources: { campaigns: "demo", notices: "demo", rules: "demo" } } as const;

const REAL_SOURCES = { campaigns: "supabase", notices: "supabase", rules: "supabase" } as const;
/** 실제 빌드에서 첫 읽기를 기다리는 한도 — 넘으면 빈 목록으로 먼저 그리고, 읽기가 끝나면 채운다 */
const FIRST_LOAD_WAIT_MS = 6000;

export function ContentProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState<LoadedContent | null>(null);
  const [settled, setSettled] = useState(demoMode);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => alive && setSettled(true), FIRST_LOAD_WAIT_MS);
    fetchContent()
      .then((r) => { if (alive && r && (r.categories.length || !demoMode)) setLoaded(r); })
      .catch(() => { /* 네트워크 실패 → 데모 빌드는 데모 콘텐츠, 실제 빌드는 빈 목록 */ })
      .finally(() => { clearTimeout(timer); if (alive) setSettled(true); });
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const value = useMemo(() => {
    if (!demoMode) return build("supabase", loaded?.articles ?? [], loaded?.categories ?? [], { campaigns: loaded?.campaigns ?? [], notices: loaded?.notices ?? [], ruleRows: loaded?.ruleRows ?? null, sources: REAL_SOURCES });
    if (!loaded) return build("demo", DEMO_ARTICLES, DEMO_CATEGORIES, { ...DEMO_EXTRA, campaigns: [...DEMO_EXTRA.campaigns], notices: [...DEMO_EXTRA.notices] });
    return build("supabase", loaded.articles, loaded.categories, {
      campaigns: loaded.campaigns ?? DEMO_CAMPAIGNS,
      notices: loaded.notices ?? DEMO_NOTICES,
      ruleRows: loaded.ruleRows,
      sources: { campaigns: loaded.campaigns ? "supabase" : "demo", notices: loaded.notices ? "supabase" : "demo", rules: loaded.ruleRows ? "supabase" : "demo" },
    });
  }, [loaded]);
  if (!settled) return <View style={{ flex: 1, backgroundColor: T.background.normalAlternative }} />;
  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>;
}

export function useContent(): ContentState {
  const v = useContext(ContentContext);
  if (!v) throw new Error("useContent 는 ContentProvider 안에서만 쓴다");
  return v;
}
