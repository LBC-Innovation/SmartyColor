-- Reminders for prepaid books (book packages) that haven't been sent to print yet: a first nudge
-- once the album has sat for a day, and one follow-up two weeks later. ref_id is the package's
-- purchase_codes id, so each goes once per package.

alter table public.lifecycle_emails drop constraint if exists lifecycle_emails_kind_check;
alter table public.lifecycle_emails add constraint lifecycle_emails_kind_check
  check (kind in ('unfinished_book', 'review_request', 'referral_credit',
                  'welcome_expiry_soon', 'welcome_expiry_today',
                  'prepaid_book', 'prepaid_book_again'));
