# Demo customer data model

The browser-only data layer lives in `../demo-data.js`. Customer screens and admin UI must use its `CrestBankDemoStore` methods rather than reading or writing customer records directly.

## Local preview storage

- `crestbank-demo-platform-v2` stores the versioned platform record (currently schema version 4). Existing customer IDs are retained. Each customer record has an explicit ID, profile, simulated balance, active status, customer-specific support details, notifications and their history, card requests and their history, and balance adjustment history.
- `crestbank-demo-admin-state` is the earlier single-customer record. Migration preserves Mary as `customer-mary-king`, retains her profile, balance, notifications, and card requests, and stores the original raw snapshot in migration metadata. The legacy key is not deleted.
- The platform record contains the single child-admin settings record: fixed admin ID and role, configurable email, active status, exactly one active customer assignment, and an optional salted password verifier for a changed demo password. During the schema 3-to-4 normalization, the prior platform-wide support email and phone are copied to each existing customer that does not already have customer-level values. New customer records receive independent blank support values. The global support field is no longer used.
- Existing `crestbank-demo-*` UI preference keys are separate from customer records.

## Store operations and histories

`CrestBankDemoStore` is the storage boundary. It validates the current demo session at the data-access boundary. Mother-admin operations are limited to the mother role; child operations are limited to the assigned customer; customer-facing reads and card-request submission are limited to the active demo customer. Child access to platform data, customer lists, other customers, customer creation/deletion/status changes, and child-admin settings is rejected. `getCardRequests()` returns all requests with customer identity for mother admins, and only assigned-customer requests for the child admin. `createCustomer()` generates a unique ID and is mother-only.

Balance changes use `applyBalanceAdjustment(customerId, direction, amount, description, adjustmentDate)`. The admin forms require a valid adjustment date; callers that omit the optional date keep compatibility by defaulting to the local current date. Positive finite amounts and a non-empty description are required; deductions that would create a negative balance are rejected. The date is the user-selected effective date (`YYYY-MM-DD`); each successful adjustment also records its actual save timestamp. Every adjustment has a unique ID, customer ID, signed amount, date, timestamp, and description. `updateCustomer()` does not allow direct balance changes. Balances and all adjustments are simulated display data and do not initiate financial transfers.

Notification edits and deletions append to customer notification history. Card request status changes append to customer card-request history and require a description. Support is stored and updated against an explicit customer ID; one customer's support changes do not affect another customer's values. No record is stored against an implicit customer when an explicit customer ID is needed.

The assigned child-admin customer cannot be deactivated or deleted. The owner must first assign the child admin to another existing active customer. The store rejects missing or inactive assignments. Only the owner UI exposes child-admin status and assignment management. The child dashboard can manage only its assigned customer's profile, simulated balance adjustments, notifications, support details, and card requests. Customer status, child-admin settings, account creation, and other customers are not available through the child interface or the data-access operations.

## Demo authentication limitations

The shared login and role routes are a local frontend demonstration, not secure authentication or authorization. The mother demo credential remains visible in source. Owner-managed child passwords are not stored in plaintext: the browser computes and stores a salted PBKDF2 verifier through Web Crypto. This client-side verifier is **not secure authentication**; a person able to inspect or alter the browser or client code can bypass or replace the checks.

Before any real use, move password storage, secure hashing/verification, login, session management, account status checks, and authorization to a trusted backend using Supabase Auth or an equivalent service. Never treat a client-stored verifier or frontend role check as proof of identity.

## Supabase authorization requirements

When authentication and Supabase are added, enforce these rules in database policies and trusted server-side operations, not in JavaScript:

- The mother/owner can create customers and manage all customers, profiles, simulated balances, balance adjustment records, notifications, card requests, customer-specific support details, and child-admin assignments.
- The child admin can read and manage only the one customer assigned to that child: that customer's profile, simulated balance operations, notifications, card requests, and support details.
- The child admin cannot create customer accounts, access any other customer, manage another customer's support details, manage admins, or change its own role, status, or assignment.
- Enforce at most one child-admin identity and exactly one assigned active customer with database constraints and protected server-side operations.
- Prevent deactivating or deleting an assigned customer until a trusted operation changes the assignment to another active customer. Scope customer-owned rows and storage objects by customer ID; use Row Level Security for profiles, balance adjustment records, notifications, card requests, and support details.
- Keep credentials out of application tables. Use Supabase Auth, private image storage with scoped policies, and server-side balance adjustment/audit logic. Never expose a service-role key in the browser.

The local browser storage and JavaScript role checks are temporary fictional demo controls, not production-grade security: anyone able to control the browser can inspect or modify stored data, sessions, or client code. Do not store real customer data, real banking credentials, or perform real financial operations.
