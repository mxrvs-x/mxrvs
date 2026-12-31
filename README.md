# mxrvs

This repository is split into separate mobile and web apps using npm workspaces.

- `apps/mobile` contains the Expo Router mobile app.
- `apps/web` contains the Next.js web app.

## Get Started

Install dependencies:

```bash
npm install
```

Start the mobile app:

```bash
npm run mobile
```

Start the web app:

```bash
npm run web
```

The mobile app keeps its Expo file-based routes in `apps/mobile/app`. The web app uses the Next.js app router in `apps/web/app`.

Apply `20261205000000_extend_personal_fitness_profile.sql` before deploying Personal Information and the new phase calculator. Set your date of birth, optional gender, and the sex parameter for the BMR equation in **Profile → Personal Information**. HERA receives derived age when it looks up your measurements. The app keeps the full date of birth in Supabase.

Apply the weigh-in migrations `20261206000000_add_weigh_in_conditions.sql` and `20261206010000_require_weigh_in_conditions.sql` with the updated weight logger. **Log Weight** requires all four conditions for a new or edited record. Notes are optional. Select the date in **Weight history** to view what was recorded. Update mobile clients for the new save requirement. Open any earlier offline entry marked **Add weigh-in conditions to sync** and complete its conditions.

Apply the mobile sync migration before deploying the updated mobile app. Build a new Android binary for account-scoped background step tracking and widget totals. Pending activity recorded by earlier versions without an account association is excluded from sync. Previously synced activity and queued workouts keep their existing records.

## Useful Scripts

- `npm run mobile` starts Expo.
- `npm run mobile:android` runs the Android development build.
- `npm run mobile:ios` runs the iOS development build.
- `npm run mobile:web` starts Expo web for the mobile project.
- `npm run web` starts the Next.js development server.
- `npm run web:build` builds the Next.js web app.
- `npm run lint` runs linting across workspaces.

## Environment

The Expo config in `apps/mobile/app.config.js` reads `.env` from either `apps/mobile/.env` or the repository root `.env`.

### Session calorie estimates

Apply `20261208000000_add_workout_calorie_estimates.sql` before deploying session calorie estimates. HERA calculates active calories when a workout or cardio session is submitted. Workouts use elapsed session time and logged set volume. Walks and runs use duration and distance to estimate pace. Both use the latest valid weight logged on or before the session date. Without a usable weight or session inputs, the session saves with an unavailable estimate. Mobile sessions saved offline get an estimate when they sync. Web cardio supports manual walk and run logging.

The estimator uses [Adult Compendium](https://pacompendium.com/) activity values as a starting point. Lifting volume per minute is a bounded heuristic for intensity. The estimate subtracts resting energy and does not alter nutrition targets.

### HERA

Set `GROQ_API_KEY` and `AI_ASSISTANT_USER_ID` in the Next.js server environment. For local development, use `apps/web/.env.local`. For deployment, set them in the web host's environment settings. The user ID is your UUID in Supabase under **Authentication → Users**.

The EAS `preview` APK profile sets `EXPO_PUBLIC_AI_API_URL` to `https://mxrvs-web.vercel.app/api/assistant`. For local development, set `EXPO_PUBLIC_AI_API_URL` to your local Next.js assistant endpoint and restart Expo.

Open **HERA** (Health, Exercise and Recovery Assistant) with the floating sparkles button on web or mobile. Ask about workout sets, cardio, activity, macros, sleep, weight, or creatine. The latest chat is saved on the current browser or phone for your account, up to 101 messages. Select **New chat** to clear it and get different suggested questions. The assistant sends recent conversation turns and relevant fitness records to Groq when you ask a question. Only the configured account can send messages, and the assistant reads records through that account's Supabase permissions.

The assistant combines permanent coaching rules, the current user profile, relevant Supabase records, and recent conversation turns. To set your profile, add optional JSON to `AI_ASSISTANT_PROFILE` in the web server environment. Both apps use the same profile.

```dotenv
AI_ASSISTANT_PROFILE='{"timeZone":"Asia/Manila","weekStartsOn":"sunday"}'
```

Add any current text fields that apply, such as `goal`, `phase`, `trainingExperience`, `equipment`, `trainingPreferences`, `foodPreferences`, `foodBudget`, or `schedule`. The optional `nutritionTargets` object accepts daily numbers for `calories`, `proteinGrams`, `carbGrams`, and `fatGrams`. The profile is sent to Groq with the chat. Update it when your goals or targets change. If you leave the profile empty, the assistant uses the device time zone, Sunday-start calendar weeks, and whatever relevant facts you share or have logged.

Manage cutting, lean bulking, bulking, maintenance, or body recomposition under **Profile → Fitness phase** on web or mobile. The latest phase that has started takes precedence over the environment profile's phase and nutrition targets. The target end date is a planning milestone. Apply the fitness phases migration before deploying.

In the phase editor, **Estimate with HERA** reviews workouts, cardio, and daily steps from the last 30 completed days. It needs at least 15 days with logged steps and a complete BMR profile. Apply the estimate to populate the draft, or enter a daily calorie target or estimated TDEE in **Macronutrient breakdown**. Automatic, grams per kilogram, manual grams, and percentages share the same calculator across web, mobile, and HERA. Select **Save phase** to persist targets. New phases store their original calculation inputs and results. Later changes to your profile or targets leave that snapshot intact.

Apply `20261207000000_add_fitness_phase_kinds.sql` before deploying the new phase options. HERA uses the existing authenticated assistant route and Groq configuration.

New estimates use the average daily weight from the last 30 completed days, with the latest logged weight as a fallback when the window is empty. The editor and HERA report weight and body-fat sample counts separately and show the latest weight. A difference of at least 1% from the reference gets flagged for review. The 28-day observed maintenance calculation still uses the first and last weekly average weights and intake coverage.

Automatic macro targets are starting points. The calculator varies protein by phase and logged training, uses estimated lean mass from weigh-ins where weight and body fat were recorded together, sets a 20% calorie floor for fat alongside a weight-based starting point, and allocates remaining calories to carbs. These defaults are informed by the [ISSN position stand on weight reduction](https://pmc.ncbi.nlm.nih.gov/articles/pmid/42867412/), the [off-season resistance-training review](https://pubmed.ncbi.nlm.nih.gov/31247944/), and the [National Academies dietary reference ranges](https://www.nationalacademies.org/read/27957/chapter/5).
