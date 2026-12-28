# Test the registration protection on hosted Supabase

**Status: not yet run. Hosted Supabase is unverified until every check below passes.**

The attack: a stranger registers *your* email address with *their* password, hoping you click the confirmation link. After you confirm, their password must not work.

## Use a separate test project

Create a new project for this and delete it afterwards. Production is never touched.

A pass shows that hosted Supabase behaves as the local copy does. It does not check your production project's settings, so **repeat this test on production before the first real customer.**

## What you need

- A new, throwaway email inbox. This plays the real owner.
- A [Resend](https://resend.com) account **signed up with that same inbox**, and one API key from it.
- A [Supabase](https://supabase.com/dashboard) account. A free project is enough.
- This project on your computer.

Why Resend: new free Supabase projects [cannot edit email templates](https://supabase.com/docs/guides/auth/auth-email-templates) with the built-in email service, and the app needs its own templates. Without a verified domain, Resend sends from `onboarding@resend.dev` [only to your own Resend address](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain), which is why the two must match.

I have not been able to try this combination. Resend's [Supabase guide](https://resend.com/docs/send-with-supabase-smtp) lists a verified domain as a requirement, so if no email arrives in step 6, stop and tell me. Do not buy a domain just for this.

Never paste a secret key (`sb_secret_...`) anywhere in this test. It is not needed.

## 1. Create the project

In the Supabase dashboard, choose **New project**, name it `sitesignal-test`, and save the database password. Note the project ref: the 20 letters in the dashboard address.

## 2. Install the database

Open Terminal. Run these one at a time, replacing `YOUR_REF`:

```sh
cd ~/secondApp
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:$PATH"
pnpm exec supabase login
pnpm exec supabase link --project-ref YOUR_REF
pnpm exec supabase db push --remote --dry-run
```

The last command should list **6 migrations** and change nothing. If so:

```sh
pnpm exec supabase db push --remote
```

If it shows an error, stop and send it to me. Do not edit anything to get past it. Do not run `config push`.

## 3. Set the project up in the dashboard

**Email sending** ([SMTP settings](https://supabase.com/dashboard/project/_/auth/smtp)): turn on custom SMTP.

| Field | Value |
| --- | --- |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | your Resend API key |
| Sender email | `onboarding@resend.dev` |
| Sender name | `SiteSignal test` |

**Email templates** ([templates](https://supabase.com/dashboard/project/_/auth/templates)):

| Template | Subject | Body: paste the whole file |
| --- | --- | --- |
| Confirm signup | `Confirm your email` | `supabase/templates/confirmation.html` |
| Reset password | `Reset your password` | `supabase/templates/recovery.html` |

**Addresses** ([URL configuration](https://supabase.com/dashboard/project/_/auth/url-configuration)): set Site URL to `http://localhost:3000`.

**Sign-in settings** ([providers](https://supabase.com/dashboard/project/_/auth/providers)). Menus move; search the Authentication settings if one is not where you expect.

| Setting | Value |
| --- | --- |
| Confirm email | on |
| Anonymous sign-ins, Phone | off |
| Secure password change | on |
| Minimum password length | 10 |
| Email OTP length | 10 |

## 4. Check the protection is installed

In the dashboard's **SQL Editor**, run:

```sql
select tgname, tgenabled from pg_trigger where tgname = 'before_auth_user_update';
```

Expected: one row, `before_auth_user_update` and `O` (which means on). No row means stop.

## 5. Start the app against the test project

Find the **Project URL** and **publishable key** (`sb_publishable_...`) with the dashboard's **Connect** button. In the same Terminal window, replace the two values and run:

```sh
NEXT_PUBLIC_SUPABASE_URL="https://YOUR_REF.supabase.co" \
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="sb_publishable_YOURS" \
NEXT_PUBLIC_APP_URL="http://localhost:3000" \
pnpm dev
```

These override your `.env.local` for this run only; the file is not changed. Leave the window open.

## 6. Play the stranger

Open a **second** Terminal window. Replace the three values, then paste the whole block:

```sh
URL="https://YOUR_REF.supabase.co"
KEY="sb_publishable_YOURS"
EMAIL="your-throwaway-inbox@example.com"

signin() {
  curl -s "$URL/auth/v1/token?grant_type=password" -H "apikey: $KEY" -H "Content-Type: application/json" \
    -d "{\"email\":\"$EMAIL\",\"password\":\"$1\"}" | grep -oE '"error_code":"[a-z_]+"|"access_token"'
}
```

Register your address with the stranger's password:

```sh
curl -s "$URL/auth/v1/signup" -H "apikey: $KEY" -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"Stranger-Password-123\"}" | grep -oE '"confirmation_sent_at"|"access_token"|"error_code":"[a-z_]+"'
```

Then try to sign in, first with the stranger's password and then with a wrong one:

```sh
signin "Stranger-Password-123"
signin "Not-The-Password-999"
```

| Check | Expected output |
| --- | --- |
| A. Registration | `"confirmation_sent_at"` and **no** `"access_token"` |
| B. Stranger, before confirmation | `"error_code":"email_not_confirmed"` |
| C. Wrong password, before confirmation | `"error_code":"invalid_credentials"` |

B and C differ, which shows the stranger's password really is stored at this point.

**If a command prints nothing, the test did not run.** Check the URL and key.

## 7. Play the real owner

1. On the same computer, open the email in the throwaway inbox (check spam).
2. Click **Confirm my email**, then the **Confirm my email** button on the page.
3. You should land on **account setup**. Do not fill it in yet.

Now the important check, in the second window:

```sh
signin "Stranger-Password-123"
```

| Check | Expected output |
| --- | --- |
| D. Stranger, after confirmation | `"error_code":"invalid_credentials"` |

**`"access_token"` here means the protection failed. Stop and tell me.**

## 8. Finish setup

In the browser, enter a name, the company name `Takeover Test`, and a **new** password of your own. Do not reuse a real one. You should reach the dashboard. Log out, then log in again with that password.

Back in the second window, replacing `YOUR-NEW-PASSWORD`:

```sh
signin 'YOUR-NEW-PASSWORD'
signin "Stranger-Password-123"
```

| Check | Expected |
| --- | --- |
| E. Account setup, then log out and in, in the browser | works |
| F. Owner's password | `"access_token"` |
| G. Stranger, after setup | `"error_code":"invalid_credentials"` |

## 9. Clean up

1. In the first window press `Ctrl+C`.
2. Run `pnpm exec supabase unlink`.
3. In the dashboard, delete the `sitesignal-test` project (**Project Settings**, **General**, **Delete project**). This removes the test user and company.
4. In Resend, delete the API key.

## 10. Send me the results

For each check A to G: pass, or exactly what it printed. Do not send keys or passwords. The protection is verified on hosted Supabase only if **all seven** pass.
