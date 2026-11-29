# SaveYourGPA: going live

## What's in here

| Path | What it does |
|---|---|
| `public/index.html` | The site. It's the same as the Claude version, but it now uses real accounts, payments and Penguin |
| `api/config.js` | Gives the browser the public Supabase settings |
| `api/me.js` | Returns the logged-in student's plan |
| `api/trial.js` | The free 1-hour Premium trial, once per student |
| `api/checkout.js` | Opens Stripe Checkout for $6.99/month (or 7 days free with a card) |
| `api/portal.js` | Opens Stripe's billing page, where students can cancel, resume or change their card |
| `api/webhook.js` | Stripe calls this after payments. It's the only thing that turns paid Premium on or off |
| `api/penguin.js` | Professor Penguin. It calls the Anthropic API and enforces daily limits on the server |
| `supabase/schema.sql` | Database tables and security rules. Run it once |
| `.env.example` | Every secret the site needs and where to find each one |

Students log in with their @mylaurier.ca email and a 6-digit code. There are no passwords. The database rejects any other email.

## Setup, in order

### Step 1: Supabase (accounts and saved progress)
1. Go to supabase.com and sign up. Create a new project called `saveyourgpa`, pick the Canada (Central) region and save the database password somewhere.
2. Go to **SQL Editor**, then **New query**. Paste all of `supabase/schema.sql` and click **Run**.
3. Go to **Authentication**, then **Emails** (Templates). In both **Confirm signup** and **Magic Link**, replace the body with:
   `Your SaveYourGPA code is {{ .Token }}. It expires in 1 hour.`
4. Go to **Authentication**, then **URL Configuration**, and set Site URL to `https://saveyourgpa.ca`.
5. Go to **Project Settings**, then **API**. Copy the **Project URL**, the **anon public** key and the **service_role** key. The service_role key is secret, so never share it or put it in the page.

### Step 2: Domain and hosting (Vercel)
1. Buy `saveyourgpa.ca` (Namecheap, about $15/yr).
2. Put this folder on GitHub (a private repo), then go to vercel.com, choose **Add New Project** and import it.
3. Under **Settings**, then **Environment Variables**, add everything from `.env.example`.
4. Under **Settings**, then **Domains**, add `saveyourgpa.ca` and copy the DNS records Vercel shows into Namecheap.

### Step 3: Stripe (payments)
1. Go to stripe.com and create an account. Stay in **Test mode** for now.
2. Go to **Product catalogue**, then **Add product**: "SaveYourGPA Premium", $6.99 CAD, recurring monthly. Copy the **price ID** (`price_...`) into `STRIPE_PRICE_ID`.
3. Go to **Developers**, then **API keys**, and copy the secret key into `STRIPE_SECRET_KEY`.
4. Go to **Developers**, then **Webhooks**, then **Add endpoint**, and enter `https://saveyourgpa.ca/api/webhook`. Choose these events:
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`.
   Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Go to **Settings**, then **Billing**, then **Customer portal**. Turn on "cancel subscriptions" and "update payment methods".
6. Test it with card `4242 4242 4242 4242`, any future date and any CVC. When it works, switch to live mode and repeat steps 2 to 4 with the live keys.

### Step 4: Professor Penguin (Anthropic)
1. Go to console.anthropic.com, add billing and set a monthly spend limit (start with $20).
2. Create an API key and put it in `ANTHROPIC_API_KEY`.

### Step 5: Before real students
- **Email sending:** Supabase's built-in email only sends a few emails an hour. Set up custom SMTP: make a free Resend.com account, verify saveyourgpa.ca, then go to Supabase **Authentication**, then **SMTP Settings**.
- **Legal pages:** you need a privacy policy, terms and a refund policy.

## Daily Penguin limits (edit in `api/penguin.js`)
| | Free | Premium |
|---|---|---|
| Chat questions | 1 | 150 |
| Short-answer marking | 5 | 150 |
| Upload grading | 1 | 30 |
| Drafting course content | 2 | 20 |

## Known gaps (next steps)
- All course content, including Premium content, is still inside `index.html`. Anyone technical can read it in the page source. The fix is to serve Premium content from the server.
- Referral rewards aren't wired up yet. The page says they're coming soon.
- The "Add content" builder is visible to every student. It should be limited to your account.
