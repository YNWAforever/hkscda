-- Use the same positive retained amount rule in the CRM summary, filters and exports.
-- Preserve existing function signatures, role checks, and grants.

create or replace function private.crm_matching_supporters(p_filters jsonb)
returns setof public.supporter language sql stable set search_path = public, pg_temp as $$
 select s.* from public.supporter s
 where (coalesce((p_filters->>'includeDeleted')::boolean,false) or s.deleted_at is null)
 and (p_filters->>'tag' is null or s.tags @> array[p_filters->>'tag'])
 and (p_filters->>'role' is null or exists(select 1 from public.supporter_role r where r.supporter_id=s.id and r.role=p_filters->>'role'))
 and (p_filters->>'purpose' is null or exists(
   select 1 from public.donation d where d.supporter_id=s.id and d.purpose=p_filters->>'purpose'))
 and (p_filters->>'receiptNeeded' is null or exists(
   select 1 from public.donation d where d.supporter_id=s.id
   and d.status='succeeded' and d.receipt_requested and d.amount_cents-d.refunded_cents>=1
   and not exists(select 1 from public.receipt r where r.status='issued' and r.donation_ids @> array[d.id])
 )=(p_filters->>'receiptNeeded')::boolean)
 and ((p_filters->>'consentChannel' is null and p_filters->>'consentStatus' is null) or exists(
   select 1 from (select distinct on (c.channel) c.channel,c.status from public.consent c where c.supporter_id=s.id
     order by c.channel,c.timestamp desc,(c.status='opt_out') desc,c.id desc) latest
   where (p_filters->>'consentChannel' is null or latest.channel=p_filters->>'consentChannel')
   and (p_filters->>'consentStatus' is null or latest.status=p_filters->>'consentStatus')))
 and (nullif(trim(p_filters->>'q'),'') is null
   or lower(s.email::text)=lower(trim(p_filters->>'q'))
   or strpos(lower(s.name),lower(trim(p_filters->>'q')))>0
   or strpos(lower(coalesce(s.phone,'')),lower(trim(p_filters->>'q')))>0
   or exists(select 1 from public.donation d where d.supporter_id=s.id and
      (d.id::text=lower(trim(p_filters->>'q')) or d.purpose=trim(p_filters->>'q') or exists(
        select 1 from public.payment p where p.donation_id=d.id and
        (strpos(lower(coalesce(p.provider_ref,'')),lower(trim(p_filters->>'q')))>0 or strpos(lower(coalesce(p.bank_reference,'')),lower(trim(p_filters->>'q')))>0))))
   or exists(select 1 from public.receipt r where r.supporter_id=s.id and strpos(lower(r.receipt_no),lower(trim(p_filters->>'q')))>0));
$$;
revoke all on function private.crm_matching_supporters(jsonb) from public,anon,authenticated;

create or replace function private.crm_supporter_summary(p_supporter_id uuid)
returns jsonb language sql stable set search_path = public, pg_temp as $$
 select jsonb_build_object('id',s.id,'name',s.name,'email',s.email,'phone',s.phone,'language',s.language,'tags',s.tags,'deletedAt',s.deleted_at,
   'roles',coalesce((select jsonb_agg(r.role order by r.role) from public.supporter_role r where r.supporter_id=s.id),'[]'::jsonb),
   'lastGiftAt',last_gift.created_at,'lastGiftAmountCents',last_gift.amount_cents,
   'lifetimeAmountCents',totals.amount,'donationCount',totals.count,'receiptNeeded',totals.receipt,
   'emailConsent',(select c.status from public.consent c where c.supporter_id=s.id and c.channel='email' order by c.timestamp desc,(c.status='opt_out') desc,c.id desc limit 1),
   'whatsappConsent',(select c.status from public.consent c where c.supporter_id=s.id and c.channel='whatsapp' order by c.timestamp desc,(c.status='opt_out') desc,c.id desc limit 1))
 from public.supporter s
 cross join lateral(select coalesce(sum(d.amount_cents-d.refunded_cents) filter(where d.status='succeeded'),0) amount,count(*) count,
   coalesce(bool_or(
     d.status='succeeded' and d.receipt_requested and d.amount_cents-d.refunded_cents>=1
     and not exists(select 1 from public.receipt r where r.status='issued' and r.donation_ids @> array[d.id])
   ),false) receipt
   from public.donation d where d.supporter_id=s.id) totals
 left join lateral(select d.created_at,d.amount_cents-d.refunded_cents as amount_cents from public.donation d where d.supporter_id=s.id and d.status='succeeded' order by d.created_at desc,d.id desc limit 1) last_gift on true
 where s.id=p_supporter_id;
$$;
revoke all on function private.crm_supporter_summary(uuid) from public,anon,authenticated;

create or replace function public.crm_export_donations(p_filters jsonb)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
 with matches as materialized(
  select d.*,s.name supporter_name,s.email supporter_email from private.crm_matching_supporters(p_filters - 'receiptNeeded') s join public.donation d on d.supporter_id=s.id
  where (p_filters->>'purpose' is null or d.purpose=p_filters->>'purpose')
  and (p_filters->>'receiptNeeded' is null or (
    d.status='succeeded' and d.receipt_requested and d.amount_cents-d.refunded_cents>=1
    and not exists(select 1 from public.receipt r where r.status='issued' and r.donation_ids @> array[d.id])
  )=(p_filters->>'receiptNeeded')::boolean)
 ), total as(select count(*) n from matches),
 page as(select * from matches where (select n<=5000 from total) order by created_at desc,id desc limit 5000)
 select jsonb_build_object('total',total.n,'overflow',total.n>5000,'donations',coalesce((
 select jsonb_agg(jsonb_build_object('supporterId',d.supporter_id,'supporterName',d.supporter_name,'supporterEmail',d.supporter_email,'donationId',d.id,'amountCents',d.amount_cents,'refundedCents',case when d.status='refunded' then d.amount_cents else d.refunded_cents end,
 'purpose',d.purpose,'customPurpose',d.custom_purpose,'status',d.status,'method',d.method,'receiptRequested',d.receipt_requested,'createdAt',d.created_at,
 'receiptNo',(select r.receipt_no from public.receipt r where r.supporter_id=d.supporter_id and r.status='issued' and r.donation_ids @> array[d.id] order by r.issued_at desc,r.id desc limit 1)) order by d.created_at desc,d.id desc) from page d
 ),'[]'::jsonb)) from total;
$$;
revoke all on function public.crm_export_donations(jsonb) from public,anon,authenticated;
grant execute on function public.crm_export_donations(jsonb) to service_role;

create or replace function public.enqueue_crm_export_job(p_actor uuid,p_kind text,p_filters jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_ids uuid[]; v_job public.crm_export_job%rowtype;
begin
  if not private.crm_export_actor_allowed(p_actor) then
    raise exception 'crm_export_forbidden' using errcode='42501';
  end if;
  if p_kind not in ('supporters','donations') or jsonb_typeof(p_filters)<>'object' then
    raise exception 'invalid_crm_export_request' using errcode='22023';
  end if;
  if p_kind='supporters' then
    select coalesce(array_agg(s.id order by s.created_at desc,s.id desc),'{}'::uuid[])
      into v_ids from private.crm_matching_supporters(p_filters) s;
  else
    select coalesce(array_agg(d.id order by d.created_at desc,d.id desc),'{}'::uuid[])
      into v_ids from private.crm_matching_supporters(p_filters - 'receiptNeeded') s
      join public.donation d on d.supporter_id=s.id
      where (p_filters->>'purpose' is null or d.purpose=p_filters->>'purpose')
        and (p_filters->>'receiptNeeded' is null or (
          d.status='succeeded' and d.receipt_requested and d.amount_cents-d.refunded_cents>=1
          and not exists(select 1 from public.receipt r where r.status='issued' and r.donation_ids @> array[d.id])
        )=(p_filters->>'receiptNeeded')::boolean);
  end if;
  if cardinality(v_ids)>20000 then
    raise exception 'crm_export_too_large' using errcode='P4130';
  end if;
  insert into public.crm_export_job(actor_user_id,kind,filters,item_ids)
    values(p_actor,p_kind,p_filters,v_ids) returning * into v_job;
  insert into public.audit_log(actor_user_id,action,entity,entity_id,timestamp,detail)
    values(p_actor,'export.job.create','crm_export',v_job.id::text,clock_timestamp(),
      jsonb_build_object('kind',p_kind,'rowCount',v_job.total));
  return jsonb_build_object('id',v_job.id,'kind',v_job.kind,'total',v_job.total,
    'status',v_job.status,'processed',0,'expiresAt',v_job.expires_at);
end;
$$;
revoke all on function public.enqueue_crm_export_job(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.enqueue_crm_export_job(uuid,text,jsonb) to service_role;

-- Correct the original FAQ copy when it has not been replaced by an editor.
update public.faq_entry
set answer_zh = '任何金額的捐款均可索取捐款收據。認可慈善捐款合計達 HK$100，可按稅務局規定申請扣稅。',
    answer_en = 'You can request a receipt for any donation amount. Approved charitable donations totalling HK$100 or more may qualify for a deduction under Inland Revenue Department rules.',
    revision = revision + 1
where category = 'tax_receipt'
  and answer_zh = 'HKSCDA 是持牌慈善機構。一般來說，捐款金額在 HK$100 或以上即可申請報稅收據。此助理只會提供收據流程，不能提供個人稅務意見。'
  and answer_en = 'HKSCDA is an approved charitable institution. In general, donations of HK$100 or above can request an IRD Section 88 charitable donation receipt through the receipt process. This help assistant only explains the receipt process and cannot provide personal tax advice.';
