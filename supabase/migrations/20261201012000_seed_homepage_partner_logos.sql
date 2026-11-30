-- Bring the original homepage into the editor only if staff have not curated a list yet.
insert into public.site_partner_logo (name, image_path, width, height, sort_order)
select defaults.*
from (values
  ('Maple Vet', 'partners/maple-vet.png', 106, 106, 0),
  ('景峰動物醫療中心', 'partners/primeview.png', 106, 106, 1),
  ('CAT PLUS', 'partners/cat-plus.png', 106, 106, 2),
  ('Buddy Bites', 'partners/buddy-bites.png', 106, 106, 3),
  ('Brabançonne', 'partners/brabanconne.png', 230, 153, 4),
  ('ástkatta', 'partners/astkatta.jpg', 230, 153, 5),
  ('浪浪 Strayless', 'partners/strayless.jpg', 230, 153, 6)
) as defaults(name, image_path, width, height, sort_order)
where not exists (select 1 from public.site_partner_logo)
on conflict (image_path) do nothing;
