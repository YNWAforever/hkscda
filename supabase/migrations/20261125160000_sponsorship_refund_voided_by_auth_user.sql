-- Sponsorship refunds recorded receipt.voided_by as the admin_user row id.
--
-- receipt.voided_by (20260623160506) is a plain uuid with no foreign key. Every other void path
-- stores the actor's auth user id there: void_receipt_with_audit (20260926082239, 20261010130000)
-- sets voided_by = p_actor, the same id it writes to audit_log.actor_user_id. The partial-refund
-- RPC record_sponsorship_refund (20260913081521, still the latest definition) resolved
-- v_actor := admin_user.id for its finance-role check and then also wrote that row id to
-- voided_by, so a receipt voided by a sponsorship refund named its voider in a different id
-- space from every other voided receipt and from the refund's own audit row.
--
-- The function below is the 20260913081521 definition verbatim except `voided_by=p_actor`.
-- v_actor (admin_user.id) is still used for sponsorship_payment_allocation.created_by, which is
-- unchanged here. record_sponsorship_full_refund delegates to this function and needs no change.

create or replace function public.record_sponsorship_refund(p_actor uuid,p_proof uuid,p_expected_revision bigint,p_expected_refunded integer,p_key uuid,p_amount integer,p_reference text,p_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_actor uuid;v_proof public.sponsorship_payment_proof%rowtype;v_source public.sponsorship_payment_source%rowtype;v_prior public.sponsorship_refund%rowtype;v_total integer;v_allocated bigint;v_excess bigint;v_reverse bigint;v_entry record;v_id uuid;
begin
 select id into v_actor from public.admin_user where auth_user_id=p_actor and status='active' and role in ('admin','treasurer');
 if v_actor is null then raise exception 'Finance role required' using errcode='42501';end if;
 if p_key is null or p_amount is null or p_amount<=0 or p_expected_refunded is null or length(trim(coalesce(p_reference,'')))<3 or length(trim(coalesce(p_reason,'')))<5 then raise exception 'Refund amount, expected total, key, transfer reference and reason required';end if;
 perform 1 from public.sponsorship_pledge where id=(select pledge_id from public.sponsorship_payment_proof where id=p_proof) for update;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_key::text,715));
 select * into v_prior from public.sponsorship_refund where actor_user_id=p_actor and idempotency_key=p_key;
 if found then
  if v_prior.proof_id<>p_proof or v_prior.amount_cents<>p_amount or v_prior.expected_revision<>p_expected_revision or v_prior.expected_refunded_cents<>p_expected_refunded or v_prior.bank_reference<>p_reference or v_prior.reason<>p_reason then raise exception 'Refund retry key reused for different facts';end if;
  return jsonb_build_object('kind','refunded','id',v_prior.id,'amountCents',v_prior.amount_cents,'replayed',true);
 end if;
 select * into v_proof from public.sponsorship_payment_proof where id=p_proof for update;
 if not found or v_proof.review_status<>'approved' or v_proof.revision<>p_expected_revision then raise exception 'Stale or unapproved proof';end if;
 select * into v_source from public.sponsorship_payment_source where proof_id=p_proof;
 if not found then raise exception 'Legacy payment must be reconciled before refund';end if;
 perform 1 from public.payment where id=v_source.payment_id for update;
 select coalesce(sum(amount_cents),0) into v_total from public.sponsorship_refund where proof_id=p_proof;
 if v_total<>p_expected_refunded then raise exception 'Refund total changed; reload the ledger';end if;
 if p_amount>v_proof.amount_cents-v_total then raise exception 'Refund exceeds retained received money';end if;
 select coalesce(sum(amount_cents),0) into v_allocated from public.sponsorship_payment_allocation where proof_id=p_proof;
 v_excess:=greatest(0,v_allocated-(v_proof.amount_cents-v_total-p_amount));
 -- Use unattributed money first, then reverse the latest allocations. Earlier
 -- months retain their facts; each partial reversal identifies its original.
 for v_entry in select a.id,a.period_id,a.amount_cents+coalesce((select sum(r.amount_cents) from public.sponsorship_payment_allocation r where r.reverses_allocation_id=a.id),0) net
 from public.sponsorship_payment_allocation a join public.sponsorship_period period on period.id=a.period_id
 where a.proof_id=p_proof and a.reverses_allocation_id is null order by period.period_month desc,a.created_at desc,a.id
 loop
  exit when v_excess=0;v_reverse:=least(v_excess,greatest(0,v_entry.net));
  if v_reverse>0 then insert into public.sponsorship_payment_allocation(period_id,proof_id,amount_cents,reverses_allocation_id,created_by,note) values(v_entry.period_id,p_proof,-v_reverse,v_entry.id,v_actor,p_reason);v_excess:=v_excess-v_reverse;end if;
 end loop;
 insert into public.sponsorship_refund(proof_id,payment_id,amount_cents,bank_reference,reason,actor_user_id,idempotency_key,expected_refunded_cents,expected_revision) values(p_proof,v_source.payment_id,p_amount,p_reference,p_reason,p_actor,p_key,p_expected_refunded,p_expected_revision) returning id into v_id;
 update public.payment set refunded_cents=v_total+p_amount,status=case when v_total+p_amount=amount_cents then 'refunded' else 'succeeded' end where id=v_source.payment_id;
 update public.donation set refunded_cents=v_total+p_amount,status=case when v_total+p_amount=amount_cents then 'refunded' else 'succeeded' end where id=v_source.donation_id;
 update public.receipt set status='void',voided_at=now(),voided_by=p_actor where v_source.donation_id=any(donation_ids) and status='issued';
 insert into public.audit_log(actor_user_id,action,entity,entity_id,detail) values(p_actor,'sponsorship_pledge.refund_recorded','sponsorship_pledge',v_proof.pledge_id::text,jsonb_build_object('proofId',p_proof,'paymentId',v_source.payment_id,'refundId',v_id,'amountCents',p_amount,'totalRefundedCents',v_total+p_amount,'reason',p_reason,'reference',p_reference));
 perform private.queue_sponsorship_transition(v_proof.pledge_id,p_proof,'refund_recorded','refund:'||v_id::text);
 update public.sponsorship_delivery_outbox set amount_cents=p_amount where scope='refund:'||v_id::text;
 return jsonb_build_object('kind','refunded','id',v_id,'amountCents',p_amount,'totalRefundedCents',v_total+p_amount);
end; $$;
revoke all on function public.record_sponsorship_refund(uuid,uuid,bigint,integer,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.record_sponsorship_refund(uuid,uuid,bigint,integer,uuid,integer,text,text) to service_role;

-- Backfill: rewrite the admin_user ids the old body stored to that admin's auth user id. Only
-- void receipts covering a sponsorship-refunded donation are touched, only where voided_by is an
-- admin_user id and not itself an auth user id, so rows written by the other void paths (which
-- already hold an auth user id) are never matched. Migrations run without a JWT, so the
-- audit_receipt trigger skips these rows; set_updated_at still bumps receipt.updated_at.
update public.receipt r
set voided_by = a.auth_user_id
from public.admin_user a
where r.status = 'void'
  and r.voided_by = a.id
  and a.auth_user_id <> a.id
  and not exists (select 1 from auth.users u where u.id = r.voided_by)
  and exists (
    select 1
    from public.sponsorship_payment_source s
    join public.sponsorship_refund sr on sr.payment_id = s.payment_id
    where s.donation_id = any(r.donation_ids)
  );
