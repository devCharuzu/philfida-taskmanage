-- Android through 1.9.2 reads Notifications directly. Newer releases request
-- the workspace by POST and discover updates independently on each device.
-- The existing restrictive staff_inbox policy always enforces ownership.
-- Request metadata controls presentation only, never identity or access.
alter table public."Notifications" add column "LegacyAndroidUpdate" boolean not null default false;

create policy legacy_android_update on public."Notifications" as restrictive
  for all to anon, authenticated
  using (
    not "LegacyAndroidUpdate" or (select
      current_setting('request.method',true) in ('GET','PATCH','DELETE') and
      (h->>'origin'='https://localhost' or h->>'user-agent' like '%; wv)%')
      from (select nullif(current_setting('request.headers',true),'')::jsonb as h) headers)
  );

-- A single informational entry for existing active accounts. There is no
-- task/chat push, and clearing this notice won't recreate it at the next login.
insert into public."Notifications" ("UserID","Message","Type","LegacyAndroidUpdate")
select "ID",'TaskFlow for Android has an update. Open My profile → Settings → Update TaskFlow. When the file is ready, open Downloads and tap the APK to install.','info',true
from public."Users" where "AccountStatus"='Active';
