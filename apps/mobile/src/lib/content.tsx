import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DEMO_ARTICLES, DEMO_CAMPAIGNS, DEMO_CATEGORIES, DEMO_NOTICES, DEMO_NOW, demoHomeCategories, demoRegionalArticles, demoVisibleArticles, rowToArticle, rowToCampaign, toKst, type ArticleRow, type DemoArticle, type DemoCampaign, type DemoCategory, type DemoNotice } from "@jubutech/shared";
import { supabase, supabaseEnabled } from "@/lib/supabase";

/**
 * 로그인 없이 읽는 공개 콘텐츠: 재테크 정보(글·카테고리) · 체험단 · 공지 · 운영 규칙(app_settings).
 * Supabase 키가 있으면 DB 를 읽고, 없거나 읽기에 실패하면 데모 픽스처(PHP `fixtures.php` 와 같은 값)를 그대로 쓴다.
 * 묶음마다 따로 판단한다(W8 2차): 글은 DB 에 있어도 체험단 행이 아직 없으면 체험단만 데모를 쓴다 — `sources` 참고.
 * 공개 여부 판단 기준 시각: DB 에서 읽은 글은 지금 시각(운영자가 오늘 게시한 글이 바로 보이게), 데모는 DEMO_NOW.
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
  const now = source === "supabase" ? new Date().toISOString() : DEMO_NOW;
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

export function ContentProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState<LoadedContent | null>(null);

  useEffect(() => {
    let alive = true;
    fetchContent()
      .then((r) => { if (alive && r && r.categories.length) setLoaded(r); })
      .catch(() => { /* 네트워크 실패 → 데모 콘텐츠 유지 */ });
    return () => { alive = false; };
  }, []);

  const value = useMemo(() => {
    if (!loaded) return build("demo", DEMO_ARTICLES, DEMO_CATEGORIES, { ...DEMO_EXTRA, campaigns: [...DEMO_EXTRA.campaigns], notices: [...DEMO_EXTRA.notices] });
    return build("supabase", loaded.articles, loaded.categories, {
      campaigns: loaded.campaigns ?? DEMO_CAMPAIGNS,
      notices: loaded.notices ?? DEMO_NOTICES,
      ruleRows: loaded.ruleRows,
      sources: { campaigns: loaded.campaigns ? "supabase" : "demo", notices: loaded.notices ? "supabase" : "demo", rules: loaded.ruleRows ? "supabase" : "demo" },
    });
  }, [loaded]);
  return <ContentContext.Provider value={value}>{children}</ContentContext.Provider>;
}

export function useContent(): ContentState {
  const v = useContext(ContentContext);
  if (!v) throw new Error("useContent 는 ContentProvider 안에서만 쓴다");
  return v;
}
