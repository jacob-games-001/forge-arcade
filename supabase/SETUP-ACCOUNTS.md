# Switching on Forge Arcade accounts

**For a parent or guardian.** Takes about 10 minutes. Nothing here costs money.

Forge Arcade accounts work like Roblox: players pick a username, password and birthday. No email address is collected. Accounts are stored in **Supabase**, a database service with a free plan.

## 1. Create the Supabase project (5 minutes)

1. Go to **supabase.com** and click **Start your project**. Sign up with your own GitHub account or email.
2. Click **New project**.
   - **Name:** `forge-arcade`
   - **Database password:** click *Generate a password* and save it in your password manager.
   - **Region:** the one closest to where most players live.
3. Click **Create new project** and wait about a minute.

## 2. Set up the database (2 minutes)

1. In the left menu, open **SQL Editor** and click **New query**.
2. Open the file `supabase/setup.sql` from the ForgeArcade folder, copy **all** of it, and paste it in.
3. Click **Run**. You should see *"Success. No rows returned"*.
4. To check it worked, paste this into a new query and click **Run**:
   ```sql
   select count(*) as shop_items from public.shop_items;
   ```
   It should say **15**.

## 3. Turn off email confirmation (1 minute)

Players don't give an email, so Supabase mustn't try to send one.

1. In the left menu, open **Authentication → Sign In / Providers** and click **Email**.
2. Turn **Confirm email** **off** and click **Save**.

## 4. Connect Forge Arcade (2 minutes)

1. Open **Project Settings → API** (or **Data API**).
2. Copy the **Project URL** and the **anon public** key.
3. Open `config.js` in the ForgeArcade folder and paste them in:
   ```js
   window.FORGE_CONFIG = {
     supabaseUrl: 'https://xxxxxxxx.supabase.co',
     supabaseAnonKey: 'eyJ...',
   };
   ```
4. Upload `config.js` to GitHub.

The **anon public** key is designed to be public, so it's fine in the website. **Never** put the **service_role** key anywhere in the website, and never share it.

## 5. Before inviting players

- Read `terms.html` and `privacy.html`, replace **[parent/guardian email goes here]** with your contact email, and remove the "Draft" notice.
- Make a test account and check you can log in, check your balance, buy something and delete the account.
- If players under 13 will use Forge Arcade, check the rules where you live (in the US, the COPPA rule). Forge Arcade keeps only a username, scrambled password, birthday and ForgeBucks, and lets parents delete an account at any time.

## Good to know

- On the free plan, Supabase pauses a project after a week with no visits. Open the Supabase dashboard and click **Restore** if that happens.
- To see players: **Table Editor → profiles**. Passwords are never visible to anyone.
