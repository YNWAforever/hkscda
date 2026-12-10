-- The admin glossary (docs/admin-glossary.md) writes "approve" as 批核. The seeded approved
-- statuses said 配對批准 and 已批准, so a case page showed 配對批准 on the match while the
-- completion panel asked for an 已批核配對.
--
-- Status labels are editable on the status settings page, so only a row that still carries
-- the seeded wording is renamed; a label an admin has already changed is left alone.
update public.coordinator_status
set label_zh = '已批核'
where (category = 'match' and key = 'approved' and label_zh = '配對批准')
   or (category = 'adoption_case' and key = 'approved' and label_zh = '已批准');
