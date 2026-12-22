-- Soepay hosted payment page processes new credit-card and Alipay donations.
-- The Stripe and COD providers stay valid for historical rows.
alter table public.payment drop constraint if exists payment_provider_check;
alter table public.payment add constraint payment_provider_check check
  (provider in ('stripe', 'payme', 'fps', 'paypal', 'manual', 'cod', 'alipayhk', 'give_asia', 'soepay'));

alter table public.webhook_event drop constraint if exists webhook_event_provider_check;
alter table public.webhook_event add constraint webhook_event_provider_check check
  (provider in ('stripe', 'paypal', 'payme', 'fps', 'resend', 'whatsapp', 'cod', 'soepay'));

notify pgrst, 'reload schema';
