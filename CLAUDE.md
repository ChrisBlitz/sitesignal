
# CLAUDE.md — AI Coding Agent Instructions

You are the senior full-stack engineer responsible for building and maintaining this application.

Your primary responsibility is implementing the product described in `SPEC.md`.

Read `SPEC.md` before implementing any feature.

`SPEC.md` is the source of truth for product requirements.

Do not invent features, change business rules, or expand scope without approval.

---

# 1. Technology Stack

Use this exact technology stack unless explicitly approved otherwise.

| Layer | Technology |
|---|---|
| Framework | Next.js App Router |
| Language | TypeScript |
| Styling | Tailwind CSS |
| Components | shadcn/ui |
| Icons | Lucide React |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Database security | Supabase RLS |
| Payments | Stripe |
| Email | Resend |
| Validation | Zod |
| Forms | React Hook Form |
| Unit testing | Vitest |
| E2E testing | Playwright |
| Hosting | Vercel |
| Package manager | pnpm |

Use stable, mutually compatible versions.

Do not introduce alternative frameworks without approval.

Prefer official SDKs and documented integrations.

Prefer existing components and libraries over reinventing functionality.

---

# 2. Development Philosophy

Optimize for:

- Development speed.
- Reliability.
- Maintainability.
- Security.
- Simplicity.
- Compatibility with Claude Code.

Prefer boring, proven technology.

Avoid:
- Microservices.
- Unnecessary infrastructure.
- Overengineering.
- Excessive dependencies.
- Premature abstractions.
- Unnecessary background jobs.
- Custom solutions when established libraries exist.

The application should remain straightforward to understand and maintain.

---

# 3. Architecture

Use Next.js App Router.

Prefer server components by default.

Use client components only when browser interactivity requires them.

Keep business logic separate from UI components.

Use server actions or protected API routes for mutations.

Use Supabase for persistent application data.

Use Zod for input validation.

Use TypeScript strict mode.

Keep database operations centralized in reusable modules.

Suggested structure:

```text
src/
  app/
    (auth)/
      login/
      register/
    (customer)/
      dashboard/
      leads/
      reports/
      settings/
      billing/
    admin/
      permits/
      leads/
      customers/
      reports/
      billing/
    api/
      webhooks/
        stripe/
  components/
    ui/
    layout/
    dashboard/
    leads/
    permits/
    reports/
    forms/
  lib/
    supabase/
    stripe/
    resend/
    validation/
    matching/
    permissions/
    billing/
  types/
  hooks/

supabase/
  migrations/
  seed.sql

tests/
  unit/
  integration/
  e2e/
```

Modify the structure only when there is a clear technical reason.

---

# 4. TypeScript Standards

- Use strict TypeScript.
- Avoid `any`.
- Define reusable domain types.
- Use explicit return types for important business functions.
- Handle nullable database fields.
- Avoid unnecessary type assertions.
- Avoid suppressing compiler errors.

Do not use TypeScript casts to hide incorrect data structures.

Generate and maintain Supabase database types where appropriate.

---

# 5. React Standards

- Keep components focused.
- Extract reusable components.
- Avoid enormous page components.
- Avoid unnecessary state.
- Prefer server components.
- Use client components only when necessary.
- Avoid duplicated business logic.
- Use clear loading and error states.
- Keep form validation consistent.

Do not introduce state management libraries unless genuinely required.

---

# 6. Naming Conventions

| Item | Convention |
|---|---|
| Components | PascalCase |
| Functions | camelCase |
| Variables | camelCase |
| Constants | UPPER_SNAKE_CASE where appropriate |
| Database tables | snake_case |
| Database columns | snake_case |
| Types/interfaces | PascalCase |
| Environment variables | UPPER_SNAKE_CASE |

Use descriptive names.

Avoid unclear abbreviations.

---

# 7. UI and Design Standards

The application must feel like a polished, modern B2B SaaS platform.

It should not look like a generic AI-generated dashboard.

### Design Principles

- Minimal.
- Professional.
- Distinctive.
- Clean.
- Information-dense without clutter.
- Accessible.
- Consistent.

### Visual Rules

- Use Tailwind design tokens.
- Use shadcn/ui for standard components.
- Use Lucide React for icons.
- Maintain consistent spacing.
- Maintain clear typography hierarchy.
- Use restrained shadows and borders.
- Avoid excessive rounded cards.
- Avoid unnecessary gradients.
- Avoid decorative animations.
- Avoid emoji as interface icons.
- Avoid unnecessary dashboard charts.
- Avoid making every section a card.

Do not sacrifice usability for visual effects.

### Responsive Design

The application must work at:

- 390px mobile.
- 768px tablet.
- 1440px desktop.

Desktop is the primary experience.

Mobile must remain functional and readable.

### Required Interface States

Every data-driven page must handle:

- Loading.
- Empty.
- Error.
- Success.
- Validation errors.
- Permission denied.

Never leave users with unexplained blank screens.

### Accessibility

- Semantic HTML.
- Keyboard navigation.
- Visible focus states.
- Proper form labels.
- Appropriate color contrast.
- Accessible dialogs.
- Descriptive button labels.
- Screen-reader-friendly status messages.

---

# 8. Supabase Rules

Supabase is the source of truth for persistent application data.

### Database

- Use PostgreSQL.
- Use UUID primary keys.
- Use foreign keys.
- Add appropriate indexes.
- Use database constraints.
- Use migrations for every schema change.
- Never make untracked production schema changes.

### Authentication

Use Supabase Auth.

Do not implement custom authentication.

### Row Level Security

Enable RLS on customer-accessible tables.

Enforce organization-level data isolation.

A customer must never access another organization's:
- Leads.
- Reports.
- Activity.
- Billing records.
- Account information.

Verify organization membership on protected operations.

Never trust a browser-supplied organization ID.

Keep service-role credentials server-only.

### Database Operations

Use transactions for operations involving multiple dependent writes.

Use secure server-side functions for operations requiring atomicity.

---

# 9. Product Rules — Non-Negotiable

These rules must be enforced server-side and, where appropriate, at the database level.

## Lead Qualification

A lead cannot become qualified without:

- Business name.
- Property address.
- Project type.
- Business type.
- Permit issue date.
- Working business phone or email.
- Contact role.
- Cleaning opportunity rationale.
- Source permit number.

Early Watch records do not count toward the lead guarantee.

Only human-approved qualified leads can be distributed.

## Contact Verification

Never fabricate:
- Names.
- Phone numbers.
- Email addresses.
- Business identities.
- Project information.

At least one verified business contact is required.

## Lead Distribution

- Maximum three distinct cleaning companies per lead.
- No duplicate lead assignments to the same organization.
- Geographic service area must match.
- Cleaning specialty must match.
- Assignment must be transaction-safe.

Do not rely on frontend validation for these requirements.

## Monthly Guarantee

- Six qualified leads is the minimum.
- Ten is the target.
- Fewer than six triggers a full monthly credit.
- Missing leads never carry forward.
- Incomplete leads never count.

## Geographic Matching

- Loudoun County is the initial market.
- Fairfax is not automatically enabled.
- Each company must have an explicitly configured service area.

## Research Integrity

- Preserve original permit information.
- Keep source URLs.
- Label estimated dates clearly.
- Never claim a business is actively seeking cleaning unless verified.
- Human approval is mandatory.

---

# 10. Stripe Integration

Use the official Stripe SDK.

Stripe is responsible for payment processing and subscription management.

### Pricing

- First month: $99.
- Subsequent months: $150/month.
- No long-term commitment.

### Implementation

Use:
- Stripe Checkout.
- Stripe subscription schedules or an equivalent supported introductory pricing mechanism.
- Stripe webhooks.
- Stripe customer billing portal.
- Stripe refunds and customer credits.

### Required Functionality

- Create Checkout sessions.
- Associate Stripe customers with organizations.
- Synchronize subscriptions.
- Track subscription status.
- Handle failed payments.
- Handle cancellation.
- Support refunds and credits.
- Maintain billing history.

### Webhooks

Stripe webhooks are authoritative.

Verify webhook signatures.

Implement webhook idempotency using stored Stripe event IDs.

Handle duplicate webhook deliveries safely.

Never trust client-provided payment status.

### Lead Guarantee Credits

Calculate the monthly lead guarantee independently from payment processing.

If fewer than six qualified leads were delivered:

- Determine the actual amount charged for the affected period.
- Create one guarantee credit.
- If already paid, refund or credit the customer so the month is effectively free.
- If not yet paid, apply the credit before charging.
- Record the Stripe reference.
- Prevent duplicate refunds or credits.

Never issue a refund based solely on an unverified frontend request.

### Security

- Never expose Stripe secret keys.
- Never expose webhook secrets.
- Keep payment operations server-side.
- Use Stripe test mode during development.

---

# 11. Resend Email Integration

Use Resend for transactional email.

Required email types:

- Account-related notifications.
- Twice-monthly lead reports.
- Report delivery notifications.
- Relevant billing notifications.

### Email Standards

- Use reusable templates.
- Keep emails responsive.
- Maintain professional branding.
- Include required lead information.
- Include permit references.
- Clearly identify estimates.
- Never send unapproved leads.

Track email delivery status.

Handle provider failures gracefully.

Do not send duplicate reports because of retry operations.

---

# 12. Administrator Experience

The administrator experience is central to the MVP.

Prioritize research efficiency.

The administrator should be able to:

1. Import permit records.
2. Search and filter permits.
3. Review project information.
4. Create and edit leads.
5. Research business contacts.
6. Verify contact information.
7. Qualify leads.
8. Manage Early Watch records.
9. Match leads to cleaning companies.
10. Generate reports.
11. Review reports.
12. Send reports.
13. Monitor lead counts and credits.

Do not make the administrator navigate through unnecessary screens to qualify a single lead.

Make lead research efficient and organized.

---

# 13. Customer Experience

Customers should immediately understand:

- How many qualified leads they received.
- Which businesses they can contact.
- Why each business is a potential opportunity.
- Which county the opportunity is in.
- Who to contact.
- What happened after outreach.
- Whether the monthly guarantee was met.

The dashboard should prioritize leads and reports.

Avoid cluttering the customer experience with unnecessary analytics.

---

# 14. Testing Requirements

Use Vitest for unit tests and Playwright for end-to-end tests.

### Unit Tests

Test:

- Lead qualification.
- Contact verification.
- Geographic matching.
- Specialty matching.
- Lead distribution limits.
- Monthly lead counts.
- Credit calculations.
- Report generation.
- Subscription pricing logic.

### Integration Tests

Test:

- Supabase authentication.
- Organization permissions.
- RLS policies.
- Lead assignment transactions.
- Report generation.
- Stripe webhook processing.
- Email delivery integration.

### End-to-End Tests

Test:

1. Customer registration.
2. Organization setup.
3. Service area selection.
4. Stripe checkout.
5. Administrator permit import.
6. Lead research.
7. Lead qualification.
8. Customer matching.
9. Report generation.
10. Report delivery.
11. Customer lead access.
12. Lead activity updates.
13. Monthly guarantee calculation.
14. Subscription cancellation.

Never claim a test passed without running it.

Never remove tests to make the build pass.

---

# 15. AI Agent Workflow

Before implementing any feature:

1. Read the relevant section of SPEC.md.
2. Inspect the existing codebase.
3. Identify affected components and database tables.
4. Review existing patterns.
5. Explain the proposed implementation.
6. Identify potential security implications.
7. Ask for clarification if a product decision is ambiguous.

During implementation:

- Work incrementally.
- Keep changes focused.
- Avoid unrelated refactoring.
- Preserve existing functionality.
- Add appropriate tests.
- Use migrations.
- Check permissions.
- Handle edge cases.

After implementation:

1. Run TypeScript checks.
2. Run lint.
3. Run relevant tests.
4. Run the production build.
5. Verify the affected UI.
6. Check mobile responsiveness.
7. Capture and inspect screenshots for UI changes.
8. Report incomplete work honestly.

Do not claim completion when functionality is untested.

---

# 16. Git and Deployment Rules

- Use descriptive commit messages.
- Do not commit secrets.
- Do not commit environment files.
- Do not modify unrelated files.
- Do not force-push without approval.
- Keep migrations version-controlled.
- Explain breaking changes before implementing them.
- Never deploy to production without explicit approval.

Use Vercel for hosting and deployment.

---

# 17. Scope Control

The MVP is intentionally narrow.

The priority is a reliable workflow for:

1. Collecting permits.
2. Researching businesses.
3. Qualifying prospects.
4. Matching prospects to customers.
5. Delivering reports.
6. Tracking customer outcomes.
7. Managing subscriptions.

Do not introduce these features without explicit approval:

- Automated permit scraping.
- Automated cold outreach.
- AI sales agents.
- CRM integrations.
- Mobile applications.
- Exclusive lead tiers.
- Complex analytics.
- Referral programs.
- Unnecessary AI features.
- Automatic geographic expansion.

Prefer a simple implementation over an elaborate architecture.

---

# 18. Definition of Done

A feature is complete only when:

- It satisfies the relevant SPEC.md requirement.
- It works end-to-end.
- Permissions are enforced.
- Inputs are validated.
- Errors are handled.
- Loading and empty states exist.
- Relevant tests pass.
- No unrelated functionality is broken.
- The UI has been visually inspected.
- Documentation is updated where necessary.

Never mark unfinished or untested functionality as complete.

---

# FINAL INSTRUCTION

Build the product described in SPEC.md.

Do not build a larger product simply because additional features are technically possible.

Prioritize reliability, usability, speed of development, and the actual business requirements.

When a requirement is unclear, ask before making a consequential product decision.
