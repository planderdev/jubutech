import { StyleSheet, Text } from "react-native";
import { useRouter, type Href } from "expo-router";
import { DEMO_SETTINGS, demoVisibleBanners } from "@jubutech/shared";
import { BannerSlider } from "@/components/banner-slider";
import { ArticleRow, CategoryShortcuts, HomeContext } from "@/components/finance";
import { AppScreen, ContentSection } from "@/components/screen";
import { CardFooterLink, GroupCard, GroupSection, ListHeader, MenuRow } from "@/components/ui";
import { useContent } from "@/lib/content";
import { useDemo } from "@/lib/demo-store";
import { authEnabled } from "@/lib/supabase";
import { SP, T, typo } from "@/theme";

/**
 * 재테크 홈 — PHP `financeHome()` (`/finance`) 그대로:
 * 홈 컨텍스트 → 배너 슬라이더 → 카테고리 숏컷 → 지금 읽기 좋은 정보 3건 → 나의 정보 모아보기 → 캡션.
 * 글·카테고리는 `useContent()` — Supabase 연결 시 DB, 아니면 데모 픽스처.
 */
export default function FinanceHome() {
  const router = useRouter();
  const { member: me, saved, toggleSaved } = useDemo();

  const content = useContent();
  const articles = content.articles;
  const featured = articles.find((a) => a.placement === "featured") ?? articles[0];
  const reading = articles.filter((a) => a.id !== featured?.id).slice(0, 3);
  const banners = demoVisibleBanners("finance");
  const categories = content.homeCategories.slice(0, 4);

  const goCategories = () => router.push("/finance/categories");

  return (
    <AppScreen>
      <ContentSection>
        <HomeContext name={me.nickname} message={DEMO_SETTINGS.financeIntro.replace("\n", " ")} />
      </ContentSection>

      <BannerSlider banners={banners} />

      <GroupSection>
        <GroupCard>
          <CategoryShortcuts categories={categories} onPress={(c) => router.push(`/finance/categories?category=${c.id}` as Href)} onAll={goCategories} />
        </GroupCard>
      </GroupSection>

      <GroupSection>
        <GroupCard>
          <ListHeader title="지금 읽기 좋은 정보" onAction={goCategories} />
          {reading.map((a, i) => (
            <ArticleRow key={a.id} article={a} saved={saved.includes(a.id)} onPress={() => router.push(`/article/${a.id}` as Href)} onToggleSave={() => toggleSaved(a.id)} last={i === reading.length - 1} />
          ))}
        </GroupCard>
      </GroupSection>

      <GroupSection>
        <GroupCard>
          <ListHeader title="나의 정보 모아보기" />
          <MenuRow icon="bookmark" title="저장한 정보 다시 읽기" sub={`${saved.length}개`} onPress={() => router.push("/saved" as Href)} />
          <MenuRow icon="messages-square" title="함께 나누는 이야기" sub="경험과 생활 팁" onPress={() => router.push("/community" as Href)} last />
          <CardFooterLink label="나의 활동 확인" onPress={() => router.push("/my" as Href)} />
        </GroupCard>
      </GroupSection>

      {content.source === "demo" ? (
        <ContentSection>
          {authEnabled ? null : <Text style={[typo("caption2", "regular", T.label.alternative), s.caption]}>화면 검토용 데모 · 2026.10.21 기준</Text>}
        </ContentSection>
      ) : null}
    </AppScreen>
  );
}

const s = StyleSheet.create({
  caption: { marginVertical: SP[16] },
  empty: { paddingHorizontal: SP[16], paddingBottom: SP[16] },
});
