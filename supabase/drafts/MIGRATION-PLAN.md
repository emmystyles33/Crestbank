# CrestBank Supabase Migration Plan (Review Draft)

> **Draft only.** No Supabase project has been contacted, no SQL has been run,
> and no application files have been changed. The SQL files in this directory
> are not wired into an automatic migration or deployment process. No
> authoritative localStorage snapshot has been selected, and no application
> cutover is authorized.

## Review status and gates

- **Draft corrections completed:** the schema, RLS/function, Storage, and
  migration drafts have been aligned for static review. This is not evidence
  of runtime security or SQL validity.
- **BLOCKED — HUMAN DECISION REQUIRED:** approve the authoritative local
  snapshot, trusted Auth bootstrap/recovery authority, dedicated function-owner
  and RLS execution model, customer profile/image permissions, and Storage
  upload validation path listed below.
- **BLOCKED — RUNTIME TEST REQUIRED:** apply only to a disposable Supabase
  project after those decisions. Verify SQL behavior, role boundaries,
  function ownership/grants, trigger/RLS interaction, Auth session invalidation,
  and Storage metadata/policies before considering an application integration.
- **Never apply these drafts to production before** isolated testing, backup
  restore/reconciliation, resolved policy conflicts, independent review, and
  explicit production authorization. Do not connect application clients or
  expose service-role credentials as part of this preparation.

The immediate next implementation step is a human-approved isolated-test
deployment design (especially the function-owner/RLS model and Auth bootstrap
authority), followed by an isolated-project test run. Application integration
is a later, separately approved stage.

## 1. Scope and source-of-truth preparation

The current application is a browser-based demo whose customer/admin data is
stored in localStorage. The main store is `crestbank-demo-platform-v2` (schema
version 4); older browser state may also exist under
`crestbank-demo-admin-state`. Each browser profile can contain a different
snapshot. A previous browser smoke test saw Mary at `$4,500,000`, but that
single browser's data must not be assumed to represent every user's current
data.

Before any migration is approved:

1. Inventory every relevant browser profile/device and record its localStorage
   key, schema version, last known activity, customer IDs, and record counts.
   Compare the candidate snapshots by customer IDs and per-customer updated
   timestamps/history. The owner must designate one authoritative snapshot or
   approve a field-by-field merge; recency alone is not sufficient if
   snapshots diverge. Do not silently select or merge data.
2. Pause demo writes during the approved final export. Export the complete
   authoritative application data from `crestbank-demo-platform-v2` and any
   explicitly selected legacy source such as `crestbank-demo-admin-state`.
   Save an untouched, encrypted, access-controlled backup with browser/profile,
   export time, key/schema version, and a cryptographic checksum recorded
   separately. Verify that the backup can be read/restored before import.
3. Validate and report, before transformation/import:
   - each customer ID (including exact preservation of
     `customer-mary-king`), duplicate IDs, active/deleted state, and references;
   - every balance's currency, numeric value, precision, and non-negative
     constraint, and whether the current balance reconciles to complete
     adjustment history;
   - required/optional profile fields, email/phone formats, missing profiles,
     image data/paths, and duplicate identity values;
   - per-customer support records and values copied from the old global
     support settings;
   - notification IDs, customer ownership, content, timestamps, and history;
   - card-request IDs, customer ownership, allowed card type/status/employment
     values, amount ranges/precision, email/address fields, and available
     history; and
   - historical adjustment/activity records, actor/date/description values,
     duplicate IDs, incomplete histories, and the absence of fabricated
     transfer/deposit/swap preview records.
   Produce a per-row migration report and quarantine ambiguous, malformed, or
   conflicting records for owner review rather than silently dropping or
   rewriting them.
4. Do not export credentials, password verifiers, browser session tokens, or
   other authentication secrets as application data. Do not read `.env` files.
5. Compare transformed record counts, stable IDs, references, and retained
   history against the untouched backup. Require an owner-reviewed
   reconciliation report and a verified restore before any cutover.

If implementation is later approved, the reviewed schema must be created
in a disposable project first. The proposed controlled order is:

1. Review and apply the schema draft in that disposable project; verify
   extension/schema availability, constraints, indexes, and the unified view.
2. Run the approved backup/import transform through a trusted, access-controlled
   migration process. Preserve source IDs/timestamps; reconcile row counts and
   references. Import no authentication secrets.
3. Preserve Mary's profile and history, set her balance to exactly `$0.00`,
   and append the explicit administrative `migration_reset` audit record.
   Validate all imported balances and records before continuing.
4. Provision Supabase Auth identities and server-owned membership/link rows
   through the trusted bootstrap described below. Verify exactly one Mother
   Admin and one Child Admin, with Child Admin assigned one active customer.
5. Apply/review RLS and protected functions only after data is in place; verify
   role behavior with separate test Auth identities and hostile direct API
   attempts. Event triggers should be enabled after historical import so the
   import itself does not create false new events.
6. Inspect all existing Storage bucket settings and policies. Only if the
   private bucket is absent or exactly matches the approved settings should
   bucket/policy setup proceed. The current Storage draft conservatively
   stops if any `storage.objects` policies exist, requiring a manual overlap
   review before adapting the draft. Stop on mismatches; do not silently alter
   or drop anything.
7. Migrate approved profile images to random object paths, validate references,
   then run the full pre-cutover checklist before any application switch.

This is a proposed sequence, not authorization to execute any file.

## 2. Table and relationship outline

The proposed table definitions, keys, constraints, indexes, and unified
`account_activity_feed` view are in [01_schema.sql](./01_schema.sql).

- `customer_accounts` is the stable account identity and active/soft-delete
  state. Preserve each current customer ID exactly, especially
  `customer-mary-king`.
- `customer_profiles` and `customer_support` are one-to-one with an account.
  Support email and phone are per customer, never global after migration.
- `account_balances` is the current simulated USD balance. It is not a real
  financial ledger or payment account.
- `balance_adjustments` is the append-only audit of initial balances and
  subsequent additions/deductions, including effective date, actor, and
  description. `migration_reset` is reserved for the explicit Mary balance
  reset described below.
- `account_activity` is for other approved, verified fictional account
  activity. It is not populated with guessed or preview-only events.
- `notifications` and `card_requests` belong to one customer; their event
  tables preserve event history and actor/time. The review draft
  [07_notification_read_state.sql](./07_notification_read_state.sql) adds
  customer-auth-user-scoped read markers for notifications without changing
  notification content or its immutable event history.
- `admin_memberships` maps Supabase Auth users to the mother/child admin
  roles. Partial unique indexes allow at most one non-deleted membership for
  either role; the trusted bootstrap must provision exactly one of each.
- `customer_auth_links` maps a customer Auth user to exactly one customer.
  Provisioning is trusted and must not be a public account-claim operation.
- The view unions balance adjustments and other account activity, labeling
  each source so the UI can distinguish them. `migration_reset` is exposed as
  `administrative_balance_reset` with neutral direction, not as a customer
  deposit, withdrawal, transfer, or swap.

The exact optional card-request fields and event history should be checked
against the selected local snapshot before approving the schema. `account_activity`
types are intentionally limited to modeled categories; do not treat them as
evidence that a particular activity already exists.

## 3. Mary and existing-data migration

1. Export Mary's exact current record and all related data from the selected
   authoritative snapshot. Preserve the ID `customer-mary-king`; preserve her
   profile fields and all real existing balance-adjustment, notification,
   notification-event, card-request, and card-request-event records.
2. Upsert the account and related records by their existing stable IDs, with
   duplicate/conflicting IDs stopped for review. Do not replace Mary with a
   newly generated customer ID.
3. Migrate her existing support email and phone into her own
   `customer_support` row. For other existing customers, copy the old global
   support details only where that customer has no customer-specific value;
   never overwrite a specific value already stored for that customer.
4. In one trusted migration transaction, lock/read Mary's current balance,
   set `account_balances.balance` to exactly `0.00`, and insert the
   `balance_adjustments` row with type `migration_reset`, description
   `Migration baseline reset to $0.00`, effective date of approved cutover,
   and amount equal to Mary's pre-reset balance from the selected authoritative
   snapshot (zero is allowed). If that source value cannot be established,
   stop for an explicit owner decision; do not guess an audit amount. This
   amount describes the administrative reset baseline/delta in the audit
   convention; it is not a transaction amount or customer withdrawal.
   Set its actor to the trusted migration identity or null if no real Auth
   actor exists. Commit both changes together or roll both back. Keep all
   imported history rows unchanged. This is an administrative audit event,
   not a customer withdrawal, transaction, or invented opening deposit. The
   unified view must label it `administrative_balance_reset` with neutral
   direction.
5. Treat the migrated current balance as authoritative. Do not recompute it by
   summing legacy history unless the owner has confirmed that every historical
   balance change is represented and reconciles exactly.
6. Preserve original IDs and timestamps for imported historical records where
   available. Record a deterministic old-ID-to-new-ID mapping if an ID must be
   transformed to resolve a verified collision; require review of every such
   mapping.

## 4. New customer and balance behavior

Password-based customer creation uses the Mother-Admin-only
`crestbank-provision-user` Edge Function. It creates the Auth user with the
password through `auth.admin.createUser()`, then calls the authenticated,
atomic `create_customer_with_auth_link` RPC with the caller's JWT. The RPC
creates the customer account, profile, zero simulated balance, support row,
initial-balance audit row, and customer-auth link in one database transaction.
If the database operation fails, the Edge Function removes the newly-created
Auth user; if cleanup itself fails, it reports that explicitly for operator
cleanup. The approved policy marks the new email confirmed, allowing immediate
password sign-in. Passwords are never stored in profile or audit data.
The existing invitation operation remains available for accounts created
through other approved flows.

Subsequent additions and deductions use `adjust_simulated_balance`, which
validates the amount, description, effective date, role, and customer scope,
locks the balance row, rejects a deduction larger than the current balance,
checks the resulting balance remains within the schema's `0.00` to
`1,000,000,000,000.00` bound, then updates the balance and appends the audit
row atomically. Clients receive no direct balance or balance-audit write
privilege. These operations only
change fictional demo values and do not move real money.

The admin Add Balance flow uses
`add_simulated_balance_with_notification` from
[08_atomic_balance_addition.sql](./08_atomic_balance_addition.sql). The
Mother Admin or assigned Child Admin is checked again inside the
`SECURITY DEFINER` RPC. It locks the active account and balance, then writes
the new balance, balance audit, account activity, and customer notification
in one transaction. A request UUID is stored as the account-activity
reference, so retrying the same submission cannot apply it twice. Clients
receive EXECUTE only through the authenticated role; the function rejects
callers without the existing admin permissions. This changes simulated values
only and does not move real money.

## 5. Activity and transaction history

- Do not seed the old hard-coded `$4,500,000` `opening-deposit` fixture in
  `dashboard/transactions/transaction-data.js`.
- Do not import transfer/swap previews or invent deposit, withdrawal, transfer,
  or other records to make the transaction screen look populated.
- Import only balance adjustments and other actual, approved historical
  activity evidenced in the chosen local data snapshot.
- New balance adjustments appear in `account_activity_feed` as
  `source_type = 'balance_adjustment'`, with effective date, actor, description,
  amount, and an incoming/outgoing direction derived from adjustment type.
- Other approved events are stored in `account_activity` and appear with
  `source_type = 'account_activity'`. Do not create these rows unless the
  corresponding application action is approved and persisted.
- Display the source/type clearly in the future transaction UI. A
  `migration_reset` is an administrative balance-baseline record, not a
  fabricated customer transaction.

The current transaction UI and receipt/detail pages read the static fixture;
those views must be migrated to the database-backed read model before the
application is switched over.

Card-request income/employment values are customer-supplied application
claims. Database range/allowlist validation prevents malformed or out-of-range
values, but does not independently verify their truth. Any eligibility or
identity verification must be performed by an approved trusted process; the
current local request handler does not persist the form's review-consent
checkbox, so that consent-recording requirement must be resolved before
customer card submissions are migrated.

## 6. Supabase Auth provisioning

The shared mother/child login page may remain visually shared, but its future
authentication must use Supabase Auth rather than browser-stored credentials.
After sign-in, the application obtains the authenticated user from Supabase;
authorization comes from server-side membership/link rows and RLS, not from
role IDs supplied by the browser or editable JWT metadata.

- Provision one mother-admin and one child-admin Auth user using an approved
  trusted operator/Edge Function flow. Link them in `admin_memberships`.
- The child-admin membership must point to exactly one active, non-deleted
  customer. A mother-only protected operation changes that assignment.
  Partial unique indexes enforce **at most** one non-deleted membership for
  each role; they do not enforce that either role exists. A trusted bootstrap
  must create one of each and fail closed unless all of these are true:
  (1) exactly one non-deleted Mother Admin membership exists and it is active;
  (2) exactly one non-deleted Child Admin membership exists and it is active;
  (3) the Child Admin membership has one non-null customer assignment;
  (4) that referenced customer exists, is active, and has `deleted_at is null`;
  and (5) no other non-deleted membership rows or conflicting role/user
  assignments remain. The customer assignment is a single FK column, not a
  multi-customer relation. The bootstrap must also verify no duplicate/conflict
  records remain and that all browser roles lack membership write privileges.
  These checks must run in the same controlled bootstrap transaction that
  provisions the users/membership rows. Serialize concurrent bootstrap
  attempts with a project-approved mechanism and verify the postcondition
  before commit; the unique indexes are a final duplicate guard, not an
  existence/active-state check. Browser clients cannot create or edit these
  rows.
  The protected `set_child_admin` function rechecks one active non-deleted
  mother and child, locks the child membership and destination account, and
  only accepts a reassignment to an active non-deleted customer. It rejects
  `p_is_active = false`; this draft intentionally provides no operation that
  disables the sole Child Admin.
- The mother can initiate a child password reset through Supabase Auth or a
  trusted Edge Function, without reading or storing the child's password.
- Provision customer Auth users through a verified invitation/identity
  process, then insert the `customer_auth_links` row using a trusted backend.
  Public registration must not let a user attach themselves to an existing
  customer by submitting an ID or email address. Disable open customer signup
  unless there is a separate approved flow; if unlinked signups are allowed,
  they must receive no customer-row access until trusted provisioning verifies
  and creates the link.
- Keep any service-role key exclusively on the server/Edge Function. It must
  never be shipped to browser JavaScript or stored in ordinary application
  tables.
- During customer deactivation, soft deletion, or child reassignment, update
  the database-side session-valid-after marker so RLS rejects old JWTs. Also
  revoke Auth sessions through a trusted server flow where supported. Database
  checks remain authoritative even if a UI has stale session state.
- Inactive and soft-deleted customer accounts deny access to Mother Admin,
  Child Admin, and customer Auth sessions. Mother Admin may reactivate an
  inactive account only through the protected operation; this does not grant
  access to the account's data until it is active again.

Current demo credentials/verifiers must not be migrated as password data.
Existing local admin authentication and customer login previews are not
Supabase Auth accounts; account identity verification and the initial Auth
user provisioning process require owner approval.

## 7. RLS and protected operations

The detailed review draft is [02_security_and_rls.sql](./02_security_and_rls.sql).
At a high level:

- Every application table has RLS enabled. Policies use `auth.uid()` plus
  server-owned `admin_memberships`/`customer_auth_links`.
- Mother Admin can read/manage all permitted active, non-deleted customers.
  Child Admin can only read/manage their one assigned active customer.
  Customer Auth users can read only their own active account. Inactive and
  soft-deleted account data is denied to all three roles; Mother Admin can
  reactivate an inactive account only through its protected operation.
- No direct client writes are granted for customer account state, balances,
  balance adjustments, account activity, event histories, admin memberships,
  or customer-auth links.
- Profile update column grants are limited to editable profile fields, while
  the only profile UPDATE policy calls `can_manage_customer`; customers have
  no self-update policy and direct REST/PostgREST or SQL API updates are denied
  by RLS despite sharing the database `authenticated` role with admins.
  Customer self-service profile edits and customer profile-picture uploads are
  unapproved and need a separate explicit decision.
- Simulated balance changes use the atomic protected function. Customer
  creation/initial balance, customer activation/deactivation, soft deletion,
  and child reassignment have protected operations. The single Child Admin
  cannot be made inactive by the child-assignment RPC.
- Notification/card-request event rows are appended by database triggers in
  the same transaction as the corresponding mutation. Event rows cannot be
  directly inserted or edited by clients.
- Customer deactivation/soft deletion is blocked while that customer is the
  Child Admin's assigned account. Soft deletion retains financial and event
  history and disables linked customer access.
- Ordinary balance-adjustment operations require the customer to be active
  and not soft-deleted for both Mother and Child Admin. Historical balances
  and audit rows remain readable under the access policy for permitted active
  customers and are retained when a customer becomes inactive/deleted.
- The database helper checks reject stale admin/customer sessions after
  assignment or deactivation changes. Trusted Auth session revocation is an
  additional server-side step, not a client-side promise.

`02_security_and_rls.sql` is a design draft and must receive a PostgreSQL/
Supabase review before use. In particular, review function ownership,
PostgreSQL version support for `security_invoker` views, Supabase grants,
Auth session revocation behavior, and the trusted provisioning functions.
Apply it only in an isolated/maintenance window as one reviewed transaction
or equivalent controlled deployment so default function execution privileges
are not exposed between function creation and revocation.
Review every `SECURITY DEFINER` routine's exact owner, privileges, RLS
interaction, search path, qualified references, PUBLIC/anon/authenticated
EXECUTE grants, and trigger-only invocation. The draft requires a chosen
non-login, least-privilege owner but does not create that role; assigning the
functions safely remains unresolved. The chosen owner must also be able to
call the internal authorization helpers and append trigger-generated event
rows. Determine whether RLS bypass is required for those operations; a
table-owning or `BYPASSRLS` role is highly privileged and must not be granted
to browser roles. Test the JWT `iat` whole-second
comparison, one-second future cutoff, token refresh, and clock skew against
the target project. Review policy reruns and inspect existing policies rather
than dropping or replacing them automatically.

Practical ownership proposal: use separate dedicated `NOLOGIN`,
`NOSUPERUSER` owners for (1) read/authorization helpers, (2) trigger-only
event/stamping functions, and (3) protected administrative RPCs. Grant each
owner only the required table privileges, helper `EXECUTE` rights, and
function ownership needed for its group; grant none of these roles to
`authenticated`, `anon`, or any browser-facing role. Keep PUBLIC/anon execute
revoked on all definers and internal trigger functions; expose only the
authenticated boolean helpers needed by RLS/Storage and the RPCs that enforce
Mother/Child role checks internally. This is a design proposal, not a grant
script. Whether these roles can operate with RLS enabled without a broader
bypass, and the exact role/table policy setup, are deployment blockers. Do not
silently assign a function to `postgres` or give a function owner `BYPASSRLS`.

Bootstrap must be serialized and verify exactly one active, non-deleted
membership of each admin role and one active, non-deleted assigned customer
for Child Admin before commit. Ordinary client grants and RLS contain no
membership writes. `set_child_admin` is the normal Mother-only reassignment
path and invalidates the old Child token using `session_valid_after`. Admin
identity replacement/emergency recovery is not an application RPC: it needs
an approved maintenance procedure that pauses client operations, serializes
on membership rows, revokes the replaced Auth user's sessions, atomically
retires/replaces membership, advances the cutoff, and verifies the invariant
before resuming. The emergency Mother recovery authority and exact Auth
session-revocation API remain human decisions.

The following inventory is a review requirement, not an owner assignment:

| SECURITY DEFINER routine | Purpose and data access | RLS / table permissions required from reviewed owner | Caller |
|---|---|---|---|
| `is_current_admin` | Reads `admin_memberships` for `auth.uid()`, role, active/deleted state, and JWT issue time. | `SELECT` on `admin_memberships`; verify safe RLS behavior (helper is used while evaluating policies). | Authenticated policy helper; also called internally by protected functions. |
| `is_linked_customer` | Reads `customer_auth_links` and `customer_accounts` for the caller's active link. | `SELECT` on both tables; verify safe RLS behavior. | Authenticated policy helper, Storage policy, and card-request trigger. |
| `can_access_customer` | Reads `customer_accounts`, calls admin/customer-link helpers, and checks child assignment. | `SELECT` on `customer_accounts` and `admin_memberships`, plus `EXECUTE` on nested helpers; verify policy recursion/RLS behavior. | Authenticated RLS and Storage policy. |
| `can_manage_customer` | Checks active account, Mother Admin membership, or the one Child Admin assignment. | `SELECT` on `customer_accounts` and `admin_memberships`, plus `EXECUTE` on nested helper; verify policy recursion/RLS behavior. | Authenticated RLS and Storage policy. |
| `record_notification_event` | Appends create/edit/delete snapshots to `notification_events`. | `INSERT` on `notification_events`; resolve RLS enforcement for trigger owner. | Trigger only; `EXECUTE` revoked from PUBLIC, anon, authenticated. |
| `record_card_request_event` | Appends submission/status/deletion events to `card_request_events`. | `INSERT` on `card_request_events`; resolve RLS enforcement for trigger owner. | Trigger only; `EXECUTE` revoked from PUBLIC, anon, authenticated. |
| `prepare_card_request` | On insert reads link/profile/account, generates ID and sets pending/customer email/actor/timestamps; on update locks immutable submission fields and stamps deletion/update time. | `SELECT` on `customer_auth_links`, `customer_profiles`, `customer_accounts`; helper `EXECUTE`; resolve RLS behavior. | Trigger only; `EXECUTE` revoked from PUBLIC, anon, authenticated. |
| `stamp_customer_support_actor` | Stamps actor and update time on support rows. | No independent table query/write; relies on trigger row update context. | Trigger only; `EXECUTE` revoked from PUBLIC, anon, authenticated. |
| `stamp_notification_actor` | Stamps notification actor and timestamps, prevents identity/tombstone tampering. | No independent table query/write; relies on trigger row update context. | Trigger only; `EXECUTE` revoked from PUBLIC, anon, authenticated. |
| `adjust_simulated_balance` | Checks admin/helper scope, locks account and balance, inserts `balance_adjustments`, updates `account_balances`. | `SELECT`/row lock on memberships, accounts, balances; `INSERT` on adjustments; `UPDATE` on balances; helper `EXECUTE`; resolve RLS behavior. | Authenticated Mother/Child Admin only; explicit grant. |
| `add_simulated_balance_with_notification` | Checks Mother/Child assignment, locks account/balance, idempotently updates balance and writes adjustment audit, account activity, and notification atomically. | `SELECT`/row lock on memberships/accounts/balances; `INSERT` on balance adjustments, account activity, notifications; `UPDATE` on balances; helper EXECUTE; owner must follow the reviewed SECURITY DEFINER/RLS model. | Authenticated Mother Admin or assigned Child Admin only; explicit grant. |
| `create_customer_with_initial_balance` | Checks Mother membership, inserts account/profile/balance/support/initial adjustment atomically. | `SELECT` membership; `INSERT` on `customer_accounts`, `customer_profiles`, `account_balances`, `customer_support`, `balance_adjustments`; helper `EXECUTE`; resolve RLS behavior. | Authenticated Mother Admin only; explicit grant. |
| `set_customer_active` | Locks Child membership and customer, blocks deactivating the assigned customer, updates account and invalidates customer sessions. | `SELECT`/row lock on memberships/accounts; `UPDATE` on `customer_accounts` and `customer_auth_links`; resolve RLS behavior. | Authenticated Mother Admin only; explicit grant. |
| `soft_delete_customer` | Locks Child membership and account, blocks deleting assigned customer; soft-deletes account/profile/support/notifications/card requests/customer links. | `SELECT`/row lock and `UPDATE` on those tables; resolve RLS behavior. | Authenticated Mother Admin only; explicit grant. |
| `set_child_admin` | Validates exact active admin memberships, locks membership and destination customer, then reassigns the Child Admin. | `SELECT`/row lock on memberships/accounts; `UPDATE` on `admin_memberships`; helper `EXECUTE`; resolve RLS behavior. | Authenticated Mother Admin only; explicit grant. |

The helper functions are granted to `authenticated` for policy evaluation and
Storage calls. Protected RPCs are granted to `authenticated` but enforce the
Mother/Child role internally. Trigger functions are never granted to clients.
However, because helper PUBLIC execution is revoked, the selected definer
owner must receive narrowly scoped `EXECUTE` on the helpers it calls. The
password-provisioning migration grants this only to `authenticated` for policy
evaluation and to the actual security-definer RPC owners for nested calls. It
supports either `private.is_current_admin(text)` or the draft
`public.is_current_admin(text)` and does not grant to PUBLIC or anon. Verify
the complete call graph, ownership, grants, FORCE/ENABLE RLS behavior,
trigger event inserts, and Storage helper policy calls in a disposable
Supabase project before production deployment.
The owner also needs only the required `EXECUTE` access to `auth.uid()`,
`auth.jwt()`, and `extensions.gen_random_uuid()` used by the functions; verify
their actual schemas and ACLs in the target project.
Do not grant service-role or `BYPASSRLS` access to browser roles.

If administrator login returns PostgreSQL `42501 permission denied for table
admin_memberships`, the deployment is missing the table-level SELECT privilege
even if the RLS policy exists. Apply
[06_restore_admin_membership_read.sql](./06_restore_admin_membership_read.sql):
it restores SELECT for `authenticated`, revokes table access from `PUBLIC` and
`anon`, and leaves RLS enabled so the existing membership policy remains the
row-level authorization boundary.

## 8. Profile-picture Storage

[03_storage_policies.sql](./03_storage_policies.sql) proposes a private
`customer-profile-images` bucket. Object names use
`<customer_id>/<32-character-lowercase-hex-random-name>.<extension>` and only
the path is stored in `customer_profiles.profile_picture_path`. The path
checks require exactly one customer folder and one filename, with a matching
JPEG/PNG/WebP extension and MIME metadata. Mother Admin can insert/delete all
permitted customer images; Child Admin can insert/delete only their assigned
active customer's image; customers can read their own image but cannot
upload, update, move, or delete it. There is deliberately **no client UPDATE
policy**: RLS `USING`/`WITH CHECK` validate old/new rows separately and cannot
reliably compare the old and new object folder IDs. Thus client-side object
moves/renames are denied for Mother Admin as well. To replace an image, upload
a new random object in the same customer folder and separately delete the old
object. If an atomic update/move is required, use a separately reviewed trusted
server operation that compares old/new customer IDs and validates both paths.
No anonymous/public read is granted.

The schema check requires `profile_picture_path` to be null or match the
customer's own folder and the random-name/extension format; it cannot prove an
object exists or validate image bytes. The workflow is: trusted validation of
actual bytes and size; upload the new object; update the matching profile path
after upload succeeds; commit the profile reference; then delete the old
object. On failure, clean up only confirmed unreferenced objects and record
orphan cleanup for review. Do not clear the old reference before replacement
is committed. Direct browser uploads can enforce access/path and declared MIME
but cannot prove actual content; decide whether admin upload must be routed
through a trusted validating endpoint before enabling it.

Before bucket setup, inspect `storage.buckets` for exact privacy, 5 MiB
(5,242,880-byte) limit, and allowed MIME configuration, and inspect **all**
`storage.objects` policies for overlapping permissive rules. The draft raises
an error if its bucket is mismatched or any object policies already exist; do
not drop/overwrite policies or silently adjust a bucket. Resolve conflicts
through a separately reviewed procedure. After bucket/policy setup, verify the
stored settings and effective policies manually.

Existing data-URL images must be extracted from the approved backup, decoded,
validated as actual supported image content and size, assigned random
filenames, uploaded to the private bucket through a trusted migration process,
then referenced by storage path. Do not embed image bytes in SQL. Existing
static asset paths need an explicit per-record decision before migration.
Bucket MIME metadata/declared Content-Type is not proof of actual file
contents. The `metadata ->> 'mimetype'` key and its reliability must be checked
against the target Supabase Storage version; do not treat metadata or the
client-supplied Content-Type as proof of actual image content. A trusted
upload/migration path must inspect bytes and enforce size/type. If the
Storage metadata field cannot be relied on, leave the corresponding policy
condition unresolved and fail closed pending target-project validation.

## 9. Application files expected to change in a later approved connection

No application files are changed by these drafts. A later Supabase integration
will likely need coordinated changes to:

- `dashboard/demo-data.js` — replace localStorage persistence with an
  authenticated Supabase data-access layer.
- `dashboard/admin/admin-auth.js`, `dashboard/admin/login.js`, and the shared
  admin login page — Supabase Auth sign-in, session refresh, and sign-out while
  preserving the current shared login UX.
- `dashboard/admin/admin.js` and `dashboard/admin/child.js` — use protected
  account operations, scoped customer reads, support, notification, card
  request, and balance operations.
- `dashboard/dashboard.js`, `dashboard/account-pages.js`,
  `dashboard/money-pages.js`, and `dashboard/cards/request/request.js` — read
  the authenticated customer's data and submit only allowed operations.
- `dashboard/transactions/transaction-data.js`,
  `dashboard/transactions/transactions.js`,
  `dashboard/transactions/transaction-details.js`, and
  `dashboard/transactions/receipt.js` — replace fixture-backed transaction
  rendering with `account_activity_feed`, preserving source and actor details.
- `dashboard/admin/index.html` and `dashboard/admin/child.html` plus their
  scripts — upload profile pictures to private Storage instead of storing
  data URLs.
- `dashboard/admin/DATA-MODEL.md` — document the Supabase data model, role
  boundaries, and migration from the demo-only browser store.

This is a likely impact list, not authorization to modify those files. Search
for all direct localStorage readers/writers again before implementation.
Support inbox/messages remain outside this database scope unless separately
approved.

## 10. Required pre-cutover verification

Before connecting the application or enabling production-like use, test in a
disposable Supabase project with non-production test identities and fixtures:

1. Schema application order, foreign keys, uniqueness, constraints, indexes,
   timestamps, soft-deletion behavior, and the view.
2. Exactly one mother and one child are provisioned; child assignment is one
   active customer; bootstrap validates this despite unique indexes enforcing
   only "at most one." Direct client membership/link writes are rejected.
3. Mother can read/manage all permitted active accounts and card requests;
   child can read/manage only the currently assigned active account; customer
   can access only its own active account. Inactive and soft-deleted accounts
   deny data access for all three roles.
4. Direct ID substitutions, manual URL edits, REST calls, and RPC calls cannot
   cross the account boundary or invoke owner-only work.
5. Child reassignment rejects the previous customer's data and the old child
   session; inactive child login and inactive/deleted customer access are
   rejected.
6. Customer deactivation and soft deletion fail for the assigned child
   customer until reassignment; histories and balances remain retained.
7. Balance creation preserves the exact initial amount and
   `Initial simulated balance` audit row. Addition/deduction, invalid inputs,
   insufficient-funds rejection, actor/date/description, and atomic rollback
   all behave as intended. Ordinary balance adjustments against inactive or
   soft-deleted customers are denied for both Mother and Child Admin while
   historical balance/audit rows remain retained.
8. Mary's exact stable ID/profile/history survive import, her resulting balance
   is `$0.00`, and the explicit migration reset record is accurate.
9. Support details remain independent per customer; notification/card-request
   changes append correct, scoped histories; notification read markers are
   visible only within the linked customer's scope and writable only by that
   linked customer Auth user; mother sees requests across all
   customers while child sees only the assigned customer's requests.
   Verify notification creation, title/message edits, and soft deletion each
   produce exactly the intended immutable actor/time snapshot; deleted
   notifications cannot be changed or restored. Verify card-request
   transitions (`pending` to `reviewing`/`approved`/`rejected`, then
   `reviewing` to `approved`/`rejected` only), terminal statuses, deletion,
   immutable submission fields, and event actors/timestamps.
   Card-request insert attempts with non-pending status, forged actor/timestamps,
   arbitrary customer email, invalid card type/employment/country, out-of-range
   or invalid-step amounts, oversized address, and admin-controlled updates
   must be rejected or server-normalized as specified. Verify trigger event
   actors/timestamps cannot be supplied by a client.
10. The transaction read model excludes the old hard-coded fixture and contains
    no fabricated events; adjustments and only approved account activity are
    displayed with correct type, date, actor, amount, and description.
11. Storage objects are private, MIME/size constraints work, and object paths
    cannot be read or changed across customer scopes. Test nested/malformed
    names, extension/MIME mismatch, random-name pattern, attempted updates and
    cross-folder moves (all client UPDATEs should be denied), inactive/deleted
    customers, profile path/customer-folder mismatch and failed upload/reference
    cleanup, and conflicting existing bucket/policies. Verify whether
    `metadata ->> 'mimetype'` matches the target Storage metadata contract;
    metadata alone does not establish image content.
12. Auth provisioning, password reset, refresh, sign-out, session revocation,
    and role/assignment changes work without exposing service-role credentials.
13. Backups restore successfully and imported record counts/IDs/references
    reconcile before any cutover.

Do not switch the application to Supabase until all tests pass, discrepancies
are resolved, restore has been verified, and the owner explicitly approves
the connection/cutover stage.
 
## 11. Clarifications and risks before database creation

- Which browser/localStorage snapshot is authoritative, and are multiple
  snapshots to be merged? Their contents can differ.
- Confirm which exact local customer, notification, card-request, support, and
  history fields are authoritative, including how to resolve duplicate record
  IDs or incomplete event histories.
- Confirm whether imported historical balance adjustments have enough
  completeness to reconcile to old balances. The proposed migration does not
  infer a ledger from current balance.
- Confirm the intended policy for customer self-service profile edits and
  profile-picture uploads. This draft grants customers read access only and
  keeps image writes to mother/child admins.
- Confirm whether the mother must be able to view/manage soft-deleted records,
  and define any retention/purge policy. The draft hides soft-deleted customer
  rows while preserving their audit/activity history.
- Confirm whether card-request status choices and all existing card-request
  form fields match the constraints in the schema.
- Confirm whether the owner accepts the current card-request allowlists and
  numeric step limits. Income/employment are self-reported and are not
  independently verified by the database. Decide how customer review consent
  will be captured: the current browser handler checks the consent box but does
  not persist a consent record.
- Confirm Mary’s baseline reset should be represented as the explicit
  `migration_reset` audit entry described above. Her current balance may vary
  by browser snapshot.
- Decide the trusted Auth provisioning/Edge Function architecture, how admin
  email/login identity changes are made, and how Auth sessions are revoked in
  the selected Supabase project.
- Verify Supabase/PostgreSQL version and extension/schema privileges for
  `pgcrypto`, the `extensions` UUID helper, `storage.foldername`, RLS policies
  on Storage, and `security_invoker` view support (PostgreSQL 15+).
- Select and review a dedicated non-login least-privilege owner for all
  `SECURITY DEFINER` functions; verify ownership, RLS behavior, and grants in a
  disposable project before approval. Confirm the owner can invoke internal
  helper functions and append event rows without creating an unsafe broad
  privilege path.
- Confirm the one-second JWT `iat` invalidation boundary and clock/refresh
  behavior; in-flight requests and same-second token issuance require explicit
  testing.
- Confirm Storage bucket limits, MIME behavior, image-content validation,
  existing policy conflicts, and the manual stop/resolve/review procedure.
- Confirm every existing customer ID is compatible with the proposed Storage
  folder-name character rules; stop and review any outlier rather than silently
  rewriting stable IDs.
- Client-side JavaScript and localStorage are not production security
  boundaries. RLS and trusted server-side provisioning are required; never
  expose a service-role key to the browser.
