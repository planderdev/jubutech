-- 0010 회원 쓰기 규칙 (2026-12-23 초안). 데모가 아니라 실제 회원이 쓰기 전에 필요한 서버 쪽 규칙이다.
-- 지금까지는 응모·후기·글쓰기 판단을 앱(기기)이 했다. 앱을 거치지 않고 API 를 직접 부르면 그 판단을 건너뛸 수 있으므로 같은 규칙을 DB 에 둔다.
--  1) 포인트: 원장(point_logs)에 쌓이면 잔액(profiles.points)에 반영 — 적립은 서버 함수만 한다.
--  2) 응모: 모집 중인 캠페인에만, 상태는 '신청 완료'로만. 회원은 취소·재응모·배송지만 바꾼다(스스로 '선정'으로 못 바꾼다).
--  3) 후기: 선정된 응모에만. 검수 결과·별점은 회원이 못 바꾼다. 결과 확정은 decide_review() 한 곳에서(리워드·생활력·알림 함께).
--  4) 커뮤니티: 금칙어·홍보 링크·종목 권유 판단을 서버에서. 신고 누적 자동 숨김, 도움된 답글 생활력.
--  5) 초대 코드·문의·광고주 평가·정보 글 읽기 범위 정리.
-- 가드 트리거는 0007 과 같은 방식이다: 호출자 권한으로 돌고, API 역할(anon·authenticated)이면서 관리자가 아닐 때만 막는다.
-- service_role·SECURITY DEFINER 함수 안에서는 current_user 가 함수 소유자라 걸리지 않는다.

-- ───────── 운영 규칙 읽기 (app_settings 는 공개 읽기) ─────────
create or replace function public.setting_int(k text, fallback int) returns int
language sql stable set search_path = public as $$
  select coalesce((select (value #>> '{}')::int from public.app_settings where key = k and jsonb_typeof(value) = 'number'), fallback)
$$;
create or replace function public.setting_bool(k text, fallback boolean) returns boolean
language sql stable set search_path = public as $$
  select coalesce((select (value #>> '{}')::boolean from public.app_settings where key = k and jsonb_typeof(value) = 'boolean'), fallback)
$$;
create or replace function public.setting_text(k text, fallback text) returns text
language sql stable set search_path = public as $$
  select coalesce((select value #>> '{}' from public.app_settings where key = k and jsonb_typeof(value) = 'string'), fallback)
$$;

-- ───────── 1) 포인트 원장 → 잔액 ─────────
-- '받은 제품 가치'(product_value)는 현금성 잔액이 아니라 기록이므로 잔액에 더하지 않는다.
create or replace function public.apply_point_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind <> 'product_value' then
    update public.profiles set points = points + new.amount where id = new.profile_id;
  end if;
  return new;
end $$;
revoke execute on function public.apply_point_log() from public, anon, authenticated;
drop trigger if exists on_point_log_insert on public.point_logs;
create trigger on_point_log_insert after insert on public.point_logs for each row execute function public.apply_point_log();

-- 가입: 잔액은 0 으로 만들고 원장에 가입 리워드를 넣는다(위 트리거가 잔액에 더한다). 금액은 운영 규칙 reward.signupAmount, 없으면 1,000.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare amount int := public.setting_int('reward.signupAmount', 1000);
begin
  insert into public.profiles (id, nickname, name, points, badges)
  values (new.id,
          coalesce(nullif(btrim(new.raw_user_meta_data->>'nickname'), ''), nullif(btrim(new.raw_user_meta_data->>'name'), ''), nullif(btrim(new.raw_user_meta_data->>'full_name'), ''), '주부' || left(new.id::text, 4)),
          coalesce(new.raw_user_meta_data->>'name', new.raw_user_meta_data->>'full_name'),
          0, array['첫 가입']);
  if amount > 0 then
    insert into public.point_logs (profile_id, amount, kind, reason) values (new.id, amount, 'event', '가입 축하 포인트');
  end if;
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
insert into public.app_settings (key, value) values ('reward.signupAmount', '1000') on conflict (key) do nothing;

-- ───────── 알림 넣기 (서버 함수 전용) ─────────
-- 운영에서 그 종류를 껐거나(notify.*) 회원이 껐으면(notify_prefs) 넣지 않는다.
create or replace function public.notify_member(p_profile uuid, p_category text, p_title text, p_body text, p_href text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.setting_bool('notify.' || p_category, true) then return; end if;
  if exists (select 1 from public.notify_prefs n where n.profile_id = p_profile
             and ((p_category = 'selection' and not n.selection) or (p_category = 'review' and not n.review) or (p_category = 'subsidy' and not n.subsidy))) then
    return;
  end if;
  insert into public.notifications (profile_id, title, body, href) values (p_profile, p_title, p_body, p_href);
end $$;
revoke execute on function public.notify_member(uuid, text, text, text, text) from public, anon, authenticated;

-- 알림은 서버만 만든다. 회원은 자기 알림을 읽고, 읽음 표시하고, 지운다.
drop policy if exists "notifications: own" on public.notifications;
create policy "notifications: own read" on public.notifications for select using (auth.uid() = profile_id);
create policy "notifications: own mark read" on public.notifications for update using (auth.uid() = profile_id) with check (auth.uid() = profile_id);
create policy "notifications: own delete" on public.notifications for delete using (auth.uid() = profile_id);
create policy "notifications: admin all" on public.notifications for all using (public.is_admin()) with check (public.is_admin());

-- ───────── 2) 응모 ─────────
-- 후기 기한을 넘긴 뒤 penalty.lateBlockDays 동안 응모 제한. 생활력 이력은 회원이 못 읽으므로 본인 것만 알려 주는 함수로 둔다(앱 안내에도 쓴다).
create or replace function public.my_apply_block_until() returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when t > now() then t end
  from (select max(e.created_at) + make_interval(days => public.setting_int('penalty.lateBlockDays', 30)) as t
        from public.trust_events e where e.profile_id = auth.uid() and e.kind = 'review_overdue') s
$$;
revoke execute on function public.my_apply_block_until() from public, anon;
grant execute on function public.my_apply_block_until() to authenticated;

create or replace function public.assert_can_apply(p_campaign uuid) returns void
language plpgsql stable set search_path = public as $$
declare c record; blocked timestamptz;
begin
  select publication_status, status, recruitment_start_at, recruitment_end_at into c from public.campaigns where id = p_campaign;
  if not found or c.publication_status <> 'published' or c.status <> 'open'
     or (c.recruitment_start_at is not null and now() < c.recruitment_start_at)
     or (c.recruitment_end_at is not null and now() > c.recruitment_end_at) then
    raise exception '현재 응모할 수 없는 캠페인이에요.' using errcode = 'P0001';
  end if;
  if (select account_status from public.profiles where id = auth.uid()) is distinct from 'active' then
    raise exception '이용이 제한된 계정이에요. 문의로 알려 주세요.' using errcode = 'P0001';
  end if;
  blocked := public.my_apply_block_until();
  if blocked is not null then
    raise exception '후기 기한을 넘긴 적이 있어 %까지 응모할 수 없어요.', to_char(blocked at time zone 'Asia/Seoul', 'FMMM"월" FMDD"일"') using errcode = 'P0001';
  end if;
end $$;

create or replace function public.guard_application_write() returns trigger
language plpgsql set search_path = public as $$
declare editable text[];
begin
  -- 선정 시각은 누가 바꾸든 한 번 찍는다
  if tg_op = 'UPDATE' and new.status = 'selected' and old.status is distinct from 'selected' and new.selected_at is null then
    new.selected_at := now();
  end if;
  if current_user not in ('anon', 'authenticated') or public.is_admin() then return new; end if;

  if tg_op = 'INSERT' then
    perform public.assert_can_apply(new.campaign_id);
    new.status := 'pending'; new.created_at := now();
    new.selected_at := null; new.submitted_at := null; new.completed_at := null;
    new.feedback := null; new.shipping := null; new.submission_url := null; new.submission_note := null;
    return new;
  end if;

  if auth.uid() = old.profile_id then
    -- 회원 본인: 취소, 취소한 응모 다시 넣기, 선정 뒤 배송지
    editable := array['status', 'shipping'];
    if new.status is distinct from old.status then
      if old.status = 'pending' and new.status = 'cancelled' then
        null;
      elsif old.status = 'cancelled' and new.status = 'pending' then
        perform public.assert_can_apply(new.campaign_id);
        new.created_at := now();
        editable := array['status', 'shipping', 'answers', 'consent', 'channel', 'channel_url', 'message', 'created_at'];
      else
        raise exception '응모 상태는 직접 바꿀 수 없어요.' using errcode = '42501';
      end if;
    end if;
    if new.shipping is distinct from old.shipping and old.status <> 'selected' then
      raise exception '배송지는 선정된 뒤에 입력할 수 있어요.' using errcode = '42501';
    end if;
  else
    -- 캠페인 광고주: 선정·미선정과 메모만
    editable := array['status', 'selected_at', 'feedback'];
    if new.status not in ('pending', 'selected', 'rejected') or old.status = 'cancelled' then
      raise exception '바꿀 수 없는 응모 상태예요.' using errcode = '42501';
    end if;
  end if;
  if (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
    raise exception '응모 내용은 직접 바꿀 수 없어요.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.guard_application_write() from public, anon, authenticated;
drop trigger if exists applications_guard_write on public.applications;
create trigger applications_guard_write before insert or update on public.applications
  for each row execute function public.guard_application_write();

-- 선정 결과 알림
create or replace function public.on_application_decided() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_brand text;
begin
  if new.status is distinct from old.status and new.status in ('selected', 'rejected') then
    select brand into v_brand from public.campaigns where id = new.campaign_id;
    if new.status = 'selected' then
      perform public.notify_member(new.profile_id, 'selection', v_brand || ' 체험단에 선정되었어요', '체험 일정과 후기 미션을 확인해 주세요.', '/application/' || new.id);
    else
      perform public.notify_member(new.profile_id, 'selection', v_brand || ' 체험단 결과가 나왔어요', '이번에는 함께하지 못했어요. 다른 체험도 둘러보세요.', '/application/' || new.id);
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_application_decided() from public, anon, authenticated;
drop trigger if exists applications_after_decided on public.applications;
create trigger applications_after_decided after update on public.applications
  for each row execute function public.on_application_decided();

-- ───────── 3) 후기 ─────────
-- 회원: 선정된 자기 응모에만 내고, 검토 대기·보완 요청일 때만 다시 낸다. 결과·별점·검수자 칸은 손댈 수 없다(값을 되돌려 놓는다).
create or replace function public.guard_review_write() returns trigger
language plpgsql set search_path = public as $$
declare a_status public.application_status;
begin
  if current_user not in ('anon', 'authenticated') or public.is_admin() then return new; end if;
  if tg_op = 'INSERT' then
    select status into a_status from public.applications where id = new.application_id and profile_id = auth.uid();
    if a_status is distinct from 'selected' then
      raise exception '후기 제출 대상이 아니에요.' using errcode = 'P0001';
    end if;
    new.created_at := now();
    new.rating := null; new.reviewed_at := null; new.reviewed_by := null;
  else
    new.application_id := old.application_id; new.created_at := old.created_at;
    new.rating := old.rating; new.reviewed_at := old.reviewed_at; new.reviewed_by := old.reviewed_by;
  end if;
  new.status := 'pending'; new.feedback := null; new.submitted_at := now();
  return new;
end $$;
revoke execute on function public.guard_review_write() from public, anon, authenticated;
drop trigger if exists reviews_guard_write on public.reviews;
create trigger reviews_guard_write before insert or update on public.reviews
  for each row execute function public.guard_review_write();

-- 광고주가 후기 행을 직접 고치던 정책(칸 제한 없음)을 없앤다. 결과 확정은 아래 함수로만.
drop policy if exists "reviews: campaign owner decide" on public.reviews;

-- 후기 결과 확정 — 관리자 또는 그 캠페인의 광고주. 승인이면 리워드·받은 제품 가치·생활력·알림을 한 번에(같은 후기에 두 번 쌓지 않는다).
create or replace function public.decide_review(p_review uuid, p_status public.review_status, p_feedback text default null, p_rating int default null) returns void
language plpgsql security definer set search_path = public as $$
declare r public.reviews; a public.applications; c public.campaigns; v_amount int; v_feedback text := nullif(btrim(coalesce(p_feedback, '')), '');
begin
  select * into r from public.reviews where id = p_review for update;
  if not found then raise exception '후기를 찾을 수 없어요.' using errcode = 'P0001'; end if;
  select * into a from public.applications where id = r.application_id;
  select * into c from public.campaigns where id = a.campaign_id;
  if auth.uid() is null or not (public.is_admin() or auth.uid() = c.advertiser_id) then
    raise exception '후기를 검수할 권한이 없어요.' using errcode = '42501';
  end if;
  if p_status not in ('approved', 'revision', 'rejected') then raise exception '결과는 승인·보완 요청·반려 중 하나예요.' using errcode = 'P0001'; end if;
  if r.status in ('approved', 'rejected') then raise exception '이미 결과가 확정된 후기예요.' using errcode = 'P0001'; end if;
  if p_rating is not null and p_rating not between 1 and 5 then raise exception '별점은 1~5 예요.' using errcode = 'P0001'; end if;

  update public.reviews set status = p_status, feedback = v_feedback, rating = coalesce(p_rating, rating), reviewed_at = now(), reviewed_by = auth.uid() where id = r.id;

  if p_status = 'approved' then
    v_amount := public.setting_int('reward.reviewAmount', 1000);
    if v_amount > 0 and not exists (select 1 from public.point_logs where ref_type = 'review' and ref_id = r.id) then
      insert into public.point_logs (profile_id, amount, kind, reason, ref_type, ref_id) values (a.profile_id, v_amount, 'review', '후기 리워드 · ' || c.brand, 'review', r.id);
    end if;
    if coalesce(c.benefit_value, 0) > 0 and not exists (select 1 from public.point_logs where profile_id = a.profile_id and ref_type = 'campaign' and ref_id = c.id) then
      insert into public.point_logs (profile_id, amount, kind, reason, ref_type, ref_id) values (a.profile_id, c.benefit_value, 'product_value', '받은 제품 · ' || coalesce(c.benefit, c.reward_desc), 'campaign', c.id);
    end if;
    if not exists (select 1 from public.trust_events where kind = 'review_approved' and ref_type = 'review' and ref_id = r.id) then
      insert into public.trust_events (profile_id, kind, delta, ref_type, ref_id, note) values (a.profile_id, 'review_approved', public.setting_int('trust.delta.reviewApproved', 10), 'review', r.id, '후기 승인');
    end if;
    if p_rating is not null and not exists (select 1 from public.trust_events where kind = 'review_rated' and ref_type = 'review' and ref_id = r.id) then
      insert into public.trust_events (profile_id, kind, delta, ref_type, ref_id, note) values (a.profile_id, 'review_rated', (p_rating - 3) * public.setting_int('trust.delta.ratingPerStar', 3), 'review', r.id, '후기 별점 ' || p_rating);
    end if;
    perform public.notify_member(a.profile_id, 'review', '후기가 승인되었어요', c.brand || ' 리워드 ' || to_char(v_amount, 'FM999,999,999') || '원이 지갑에 들어왔어요.', '/wallet');
  elsif p_status = 'revision' then
    perform public.notify_member(a.profile_id, 'review', '후기를 조금 보완해 주세요', coalesce(v_feedback, c.brand || ' 후기에 보완 요청이 있어요.'), '/application/' || a.id);
  else
    perform public.notify_member(a.profile_id, 'review', '후기가 반려되었어요', coalesce(v_feedback, c.brand || ' 후기 검토 결과를 확인해 주세요.'), '/application/' || a.id);
  end if;
end $$;
revoke execute on function public.decide_review(uuid, public.review_status, text, int) from public, anon;
grant execute on function public.decide_review(uuid, public.review_status, text, int) to authenticated;

-- ───────── 4) 커뮤니티 ─────────
-- 글·댓글 자동 판단 (packages/shared/src/moderation.ts 의 moderateText 와 같은 규칙)
create or replace function public.moderate_text(p_title text, p_body text, p_topic text, out status text, out note text)
language plpgsql stable set search_path = public as $$
declare
  raw text := coalesce(p_title, '') || E'\n' || coalesce(p_body, '');
  norm text := lower(regexp_replace(raw, '\s+', '', 'g'));
  reasons text[] := '{}'; hide boolean := false; w record; link text;
begin
  for w in select word, action from public.moderation_words where btrim(word) <> '' loop
    if position(lower(regexp_replace(w.word, '\s+', '', 'g')) in norm) > 0 then
      reasons := reasons || format('금칙어 "%s"', w.word);
      if w.action = 'hide' then hide := true; end if;
    end if;
  end loop;
  if public.setting_bool('moderation.blockPromoLinks', true) then
    link := (regexp_match(raw, '((https?://|www\.)[^\s]+|[a-z0-9-]+\.(com|net|kr|co\.kr|me|ly|gl)(/[^\s]*)?)', 'i'))[1];
    if link is not null and (link ~* '(open\.kakao\.com|forms\.gle|bit\.ly|me2\.do|naver\.me|t\.me)'
       or norm ~ '(체험단|서포터즈|리뷰어|부업|재택알바|알바모집|수익보장|모집중|모집합니다|신청하세요|가입하세요)') then
      reasons := reasons || '다른 모집·홍보 링크로 보여요'::text;
    end if;
  end if;
  if public.setting_bool('moderation.stockGuard', true) and position('주식' in coalesce(p_topic, '')) > 0
     and norm ~ '(매수추천|종목추천|추천종목|풀매수|급등주|무조건오른|꼭사세요|지금사세요|사야합니다|지금이매수)' then
    reasons := reasons || '특정 종목 권유 표현으로 보여요'::text;
  end if;
  status := case when hide then 'hidden' when cardinality(reasons) > 0 then 'review' else 'published' end;
  note := nullif(array_to_string(reasons, ' · '), '');
end $$;

-- 글: 공개 여부는 서버가 정한다. 작성자는 제목·본문·주제를 고치고 지울 수만 있다(조회수·협찬 표시·작성자는 못 바꾼다).
create or replace function public.guard_post_write() returns trigger
language plpgsql set search_path = public as $$
declare m record;
begin
  if current_user not in ('anon', 'authenticated') or public.is_admin() then return new; end if;
  if (select account_status from public.profiles where id = auth.uid()) is distinct from 'active' then
    raise exception '이용이 제한된 계정이에요. 문의로 알려 주세요.' using errcode = 'P0001';
  end if;
  if btrim(coalesce(new.title, '')) = '' or btrim(coalesce(new.body, '')) = '' then
    raise exception '제목과 내용을 적어 주세요.' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    new.views := 0; new.sponsored := false; new.created_at := now();
    select * into m from public.moderate_text(new.title, new.body, new.topic);
    new.status := m.status; new.moderation_note := m.note;
    return new;
  end if;
  new.author_id := old.author_id; new.views := old.views; new.sponsored := old.sponsored; new.created_at := old.created_at;
  if old.status = 'deleted' then raise exception '지운 글은 고칠 수 없어요.' using errcode = 'P0001'; end if;
  if new.status = 'deleted' then
    new.moderation_note := old.moderation_note;                         -- 지우기
  elsif old.status = 'hidden' and old.moderation_note like '신고%' then
    new.status := old.status; new.moderation_note := old.moderation_note; -- 신고로 가려진 글은 고쳐도 운영자가 풀 때까지 그대로
  elsif new.title is distinct from old.title or new.body is distinct from old.body or new.topic is distinct from old.topic then
    select * into m from public.moderate_text(new.title, new.body, new.topic);
    new.status := m.status; new.moderation_note := m.note;
  else
    new.status := old.status; new.moderation_note := old.moderation_note;
  end if;
  return new;
end $$;
revoke execute on function public.guard_post_write() from public, anon, authenticated;
drop trigger if exists posts_guard_write on public.posts;
create trigger posts_guard_write before insert or update on public.posts
  for each row execute function public.guard_post_write();

-- 작성자는 검토 대기·가려진 자기 글도 본다(공개 읽기는 published 만)
drop policy if exists "posts: author read own" on public.posts;
create policy "posts: author read own" on public.posts for select using (auth.uid() = author_id);

-- 댓글: 공개된 글에만, 판단에 걸리면 남기지 못한다
create or replace function public.guard_comment_write() returns trigger
language plpgsql set search_path = public as $$
declare m record;
begin
  if current_user not in ('anon', 'authenticated') or public.is_admin() then return new; end if;
  if (select account_status from public.profiles where id = auth.uid()) is distinct from 'active' then
    raise exception '이용이 제한된 계정이에요. 문의로 알려 주세요.' using errcode = 'P0001';
  end if;
  if btrim(coalesce(new.body, '')) = '' then raise exception '댓글 내용을 적어 주세요.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.posts p where p.id = new.post_id and p.status = 'published') then
    raise exception '댓글을 남길 수 없는 글이에요.' using errcode = 'P0001';
  end if;
  select * into m from public.moderate_text(null, new.body, null);
  if m.status <> 'published' then raise exception '운영 정책에 맞지 않는 표현이 있어 남길 수 없어요.' using errcode = 'P0001'; end if;
  new.status := 'published'; new.created_at := now();
  return new;
end $$;
revoke execute on function public.guard_comment_write() from public, anon, authenticated;
drop trigger if exists comments_guard_write on public.comments;
create trigger comments_guard_write before insert on public.comments
  for each row execute function public.guard_comment_write();

drop policy if exists "comments: public read" on public.comments;
create policy "comments: public read" on public.comments for select using (status = 'published' or auth.uid() = author_id);
drop policy if exists "comments: admin all" on public.comments;
create policy "comments: admin all" on public.comments for all using (public.is_admin()) with check (public.is_admin());

-- 신고: 내가 한 신고는 본다(이미 신고했는지 표시). 서로 다른 신고자가 report.autoHideCount 명이면 글을 우선 가리고 작성자 생활력을 깎는다(글마다 한 번).
drop policy if exists "reports: reporter read own" on public.reports;
create policy "reports: reporter read own" on public.reports for select using (auth.uid() = reporter_id);

create or replace function public.on_report_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int := public.setting_int('report.autoHideCount', 3); v_author uuid;
begin
  if new.target_type = 'post'
     and (select count(distinct reporter_id) from public.reports where target_type = 'post' and target_id = new.target_id and status <> 'dismissed') >= n then
    update public.posts set status = 'hidden', moderation_note = format('신고 %s명 누적', n)
      where id = new.target_id and status = 'published' returning author_id into v_author;
    if v_author is not null and not exists (select 1 from public.trust_events where kind = 'post_hidden' and ref_type = 'post' and ref_id = new.target_id) then
      insert into public.trust_events (profile_id, kind, delta, ref_type, ref_id, note)
        values (v_author, 'post_hidden', public.setting_int('trust.delta.postHidden', -10), 'post', new.target_id, '신고 누적 숨김');
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_report_insert() from public, anon, authenticated;
drop trigger if exists reports_after_insert on public.reports;
create trigger reports_after_insert after insert on public.reports for each row execute function public.on_report_insert();

-- 도움된 답글: 남이 처음 눌렀을 때 작성자 생활력 조금(댓글·누른 사람마다 한 번 — 눌렀다 뗐다 해도 다시 쌓이지 않는다).
-- 앱에서 누른 것만 센다: 시드·SQL 편집기처럼 서버에서 직접 넣은 행은 생활력을 따로 넣으므로 건너뛴다.
create or replace function public.award_comment_like(p_comment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_author uuid; me uuid := auth.uid(); v_note text;
begin
  -- 방금 누른 사람만: 실제로 누른 기록이 있어야 한다(함수만 따로 불러도 쌓이지 않는다)
  if me is null or not exists (select 1 from public.comment_likes where comment_id = p_comment and profile_id = me) then return; end if;
  v_note := 'liker:' || me;
  select author_id into v_author from public.comments where id = p_comment;
  if v_author is not null and v_author <> me
     and not exists (select 1 from public.trust_events where kind = 'comment_liked' and ref_type = 'comment' and ref_id = p_comment and note = v_note) then
    insert into public.trust_events (profile_id, kind, delta, ref_type, ref_id, note)
      values (v_author, 'comment_liked', public.setting_int('trust.delta.commentLiked', 1), 'comment', p_comment, v_note);
  end if;
end $$;
revoke execute on function public.award_comment_like(uuid) from public, anon;
grant execute on function public.award_comment_like(uuid) to authenticated;

create or replace function public.on_comment_like_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') then perform public.award_comment_like(new.comment_id); end if;
  return new;
end $$;
revoke execute on function public.on_comment_like_insert() from public, anon, authenticated;
drop trigger if exists comment_likes_after_insert on public.comment_likes;
create trigger comment_likes_after_insert after insert on public.comment_likes for each row execute function public.on_comment_like_insert();

-- ───────── 5) 초대 코드 · 문의 · 광고주 평가 · 정보 글 ─────────
alter table public.invite_codes drop constraint if exists invite_codes_format;
alter table public.invite_codes add constraint invite_codes_format check (code ~ '^JUBU-[A-Z0-9]{4,12}$');

-- 내 코드는 쓸 수 없다. 보너스가 '생활력'이면 양쪽에 쌓는다('우선권'은 선정 때 관리자가 본다).
create or replace function public.guard_invite_use() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_admin() then return new; end if;
  if exists (select 1 from public.invite_codes i where i.code = new.code and i.owner_id = auth.uid()) then
    raise exception '내 초대 코드는 쓸 수 없어요.' using errcode = 'P0001';
  end if;
  new.created_at := now();
  return new;
end $$;
revoke execute on function public.guard_invite_use() from public, anon, authenticated;
drop trigger if exists invite_uses_guard on public.invite_uses;
create trigger invite_uses_guard before insert on public.invite_uses for each row execute function public.guard_invite_use();

create or replace function public.on_invite_use() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid; d int := public.setting_int('trust.delta.inviteBonus', 5);
begin
  if public.setting_text('invite.bonus', 'priority') = 'trust' then
    select owner_id into v_owner from public.invite_codes where code = new.code;
    insert into public.trust_events (profile_id, kind, delta, ref_type, note) values (new.profile_id, 'invite_bonus', d, 'invite', '초대받아 가입 · ' || new.code);
    if v_owner is not null then
      insert into public.trust_events (profile_id, kind, delta, ref_type, note) values (v_owner, 'invite_bonus', d, 'invite', '친구 초대 · ' || new.code);
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.on_invite_use() from public, anon, authenticated;
drop trigger if exists invite_uses_after_insert on public.invite_uses;
create trigger invite_uses_after_insert after insert on public.invite_uses for each row execute function public.on_invite_use();

-- 문의: 회원은 남기고 읽기만 한다(답변·상태는 운영자가)
drop policy if exists "inquiries: owner" on public.inquiries;
create policy "inquiries: owner read" on public.inquiries for select using (auth.uid() = profile_id);
create policy "inquiries: owner create" on public.inquiries for insert with check (auth.uid() = profile_id and status = 'open' and answer is null);

-- 광고주 평가: 후기가 승인된 자기 응모에만
drop policy if exists "brand_ratings: owner insert" on public.brand_ratings;
create policy "brand_ratings: owner insert" on public.brand_ratings for insert with check (
  auth.uid() = profile_id and status = 'visible'
  and exists (select 1 from public.applications a join public.reviews r on r.application_id = a.id
              where a.id = application_id and a.profile_id = auth.uid() and a.campaign_id = brand_ratings.campaign_id and r.status = 'approved'));

-- 정보 글: 숨긴 글은 운영자만
drop policy if exists "info_articles: public read" on public.info_articles;
create policy "info_articles: public read" on public.info_articles for select using (status = 'published' or public.is_admin());
