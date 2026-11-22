-- The two original PDFs both have Traditional Chinese body text. The English
-- cover heading on the cat PDF is not a translation of the dog guide.
-- Move only these verified legacy documents. A published species slot takes
-- precedence, and the existing files and controlled download URLs stay intact.
do $$
declare
  guide record;
begin
  for guide in
    select asset.id, asset.is_published, known.*
    from (values
      (
        'b1bec8c0-529c-4776-8063-f1c3746dbfdb'::uuid,
        'e5f464844832c92728df510885cf37e9b995033aa56647c13af1d220fb4c1907',
        'adoption-guides/post-adoption-guide-zh-hk.pdf', 5001367,
        'post_adoption_guide_dog', '犬隻領養注意事項',
        '領養後須知', '領養後照顧及適應期的重要資訊。', '領養狗隻後的照顧及適應期建議。'
      ),
      (
        '2fe7b7f2-8f83-4bc0-aa3c-8fb6274551a2'::uuid,
        '487c14d89faa8ae46faffaa0653ce9c15c207f749cdd7f9c6b06baf71a5d8cfc',
        'adoption-guides/post-adoption-guide-en.pdf', 4051295,
        'post_adoption_guide_cat', '貓隻領養注意事項',
        'What you need to know after adopting a cat',
        'A practical guide for settling in and caring for a newly adopted cat.',
        '領養貓隻後的照顧及適應期建議。'
      )
    ) as known(asset_id, checksum, object_path, byte_size, slot_key, title, old_title, old_intro, intro)
    join public.document_assets asset on asset.id = known.asset_id
    where asset.kind = 'adoption_guide'
      and (
        asset.checksum_sha256 = known.checksum
        or (
          asset.checksum_sha256 is null
          and asset.bucket_name = 'site-documents'
          and asset.object_path = known.object_path
          and asset.mime_type = 'application/pdf'
          and asset.byte_size = known.byte_size
        )
      )
  loop
    update public.document_assets
    set title = guide.title,
        language = 'zh-HK',
        checksum_sha256 = guide.checksum,
        updated_at = now()
    where id = guide.id
      and (title, language, checksum_sha256)
          is distinct from (guide.title, 'zh-HK', guide.checksum);

    if guide.is_published and exists (
      select 1 from public.site_document_slots
      where slot_key = 'post_adoption_guide'
        and document_asset_id = guide.id
        and is_published
    ) then
      insert into public.site_document_slots as species_slot (
        slot_key, language, document_asset_id, is_published
      ) values (guide.slot_key, 'zh-HK', guide.id, true)
      on conflict (slot_key, language) do update
        set document_asset_id = excluded.document_asset_id,
            is_published = true,
            updated_at = now()
        where not species_slot.is_published;
    end if;

    -- Keep the old reference for history under a non-public key. A future
    -- release for one species must not retire the other's Knowledge post.
    update public.site_document_slots
    set slot_key = 'legacy_' || guide.slot_key,
        is_published = false,
        updated_at = now()
    where slot_key = 'post_adoption_guide'
      and document_asset_id = guide.id;

    update public.knowledge_posts
    set title = case when title = guide.old_title then guide.title else title end,
        short_intro = case when short_intro = guide.old_intro then guide.intro else short_intro end,
        revision = revision + 1,
        updated_at = now()
    where document_asset_id = guide.id
      and (title = guide.old_title or short_intro = guide.old_intro);
  end loop;
end;
$$;
