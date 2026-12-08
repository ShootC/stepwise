# Stepwise — Step down the bad. Step up the good.

A phone web app for getting your life back on track. Habits you're cutting get a daily limit or weekly budget that steps down to a goal. Habits you're building start small and grow on a schedule. **Grow** has short daily lessons and hands-on tools, and **Journal** is a private journal with daily prompts.

**Open it:** https://shootc.github.io/stepwise/ (then add it to your home screen, see below).

It runs fully in the browser and works offline once installed. All data stays on the phone, in the browser's built-in database (IndexedDB). There are no accounts or tracking. Two optional servers: one for reminders, which only knows reminder times, and one for cloud backup, which stores an encrypted copy it cannot read (see below).

## Habit types

| Type | How you log it | Built in |
|---|---|---|
| Cut down | Tap +1 each time | Vape (puffs), Drinks, Caffeine, Junk food, or anything you name |
| Clock out | One tap when you stop | Work |
| Spending | Log an amount and category | Eating out, Extras |
| Done or not | One tap | Workout, Run, Yoga, Journal, Connect, or anything you name |
| Amount | +1, +10 min, or a timer | Water, Fruits and veggies, Walk, Read, Self-help, Learn a skill, Cleaning, Me time, Focus time |
| Sleep schedule | Going to bed and I'm up, or log it in the morning | Sleep schedule |

## Features

- **Step-down plans for bad habits.** Pick a date, or drop by a set amount or a percentage, every day, every few days or weekly. Plans end at zero on a quit day, or at a daily goal you choose (for example, 2 cups of coffee). Optional dry-day goals. You can hold a step once if it's too hard.
- **Weekly spending budgets.** Log what you spend on eating out or extras. The budget can step down over time, and money you don't spend counts toward your savings.
- **Grow plans for good habits.** Start small, for example 3 servings of fruits and veggies, then add one every two weeks. Minute habits can grow either way: more minutes a day, or more days a week at the same minutes. Walk starts at 20 minutes, 3 days a week, and adds a day every two weeks.
- **Week by week.** Each good habit shows a Monday-to-Sunday tracker with your minutes for each day, your past weeks, and which days you usually manage.
- **Work clock-out.** Set a stop time on your work days, optionally moving it earlier over time. Clocking out can start your Me time timer.
- **Streaks that forgive.** Daily habits survive one missed day but not two in a row. Weekly habits count weeks on target.
- **SOS.** Pick what's going on: an urge (vape, drinks, caffeine, junk food, spending), working late, anger, anxiety or a low mood. Use a breathing timer, healthy swaps that count toward good habits, for anger your own cool-down plan and a time-out timer, and for anxiety or low mood grounding, muscle relaxation, a thought record, one small step or self-compassion.
- **Grow.** Thirteen paths of short daily lessons with exercises that save to your journal: Anger toolkit, Journaling, Mental health, Eating well, Money, Communication, Assertiveness, Philosophy and ethics, Sleep, Stress, Focus, Closer relationships, and Walk to run. Matching habits link to their path (Work and Me time link to Stress). The Tools list on the Grow page is grouped by path.
- **Sleep schedule.** Set a wake-up time and a bedtime, and optionally move bedtime 15 minutes earlier each week until you reach your goal. Tap **Going to bed** and **I'm up**, or log last night in the morning. A night is on schedule when you're in bed by your bedtime (with 30 minutes' grace) and up within 30 minutes of your wake time, and the week goal is 5 nights. The habit page shows the week, your average time in bed, how steady your wake time is, a chart of time in bed, bedtime or wake time, and every night (tap one to fix it). The Sleep path has a wind-down plan, what to do when you can't sleep, and a racing-mind exercise.
- **Walk to run.** A 9-week program from brisk walking to about 30 minutes of easy running, three sessions a week. A guided timer says when to run and when to walk, with a beep and a buzz at each change, keeps the screen on where the browser allows it, and keeps time even if you close the app. Finishing a session checks off your Run habit. Repeat any week, or switch to any week. Open it from the Walk to run path, or from the Run or Walk habit.
- **Stress, Focus and Closer relationships.** Eight lessons each. Stress covers the stress response, sorting what you can change, problem-solving in 5 steps, slow breathing, daily recovery, cutting your load, stress and old habits, and burnout, with a Stress check, a Problem solver and a Recovery plan. Focus covers task switching, procrastination, a daily top 3, your phone, focus sessions with breaks, when-then plans, mind wandering, and sleep and movement, with a 25-minute Focus session, Unstick and Daily top 3. Closer relationships covers why connection matters, noticing bids for attention, specific thanks, celebrating good news, phone-free time, going deeper, making up after a fight and keeping friendships going, with an Appreciation note, a Repair talk planner and a Connection plan. Two new habits go with them: **Focus time** (minutes a day with a timer, starting at 25 minutes 5 days a week) and **Connect** (days a week you reach out to someone, starting at 3).
- **Journal.** Daily prompts for morning and evening, guided exercises, moods, search, and an optional passcode that encrypts entries on the phone (AES-GCM).
- **Life plan ("where I want to be").** Rate six areas of your life (health, mind, money, relationships, work and rest, growth) on a life wheel, pick one to three to focus on, describe where you want to be in a year, and set goals with small steps. Habits and lessons link to their area, and the wheel shows how your ratings change.
- **Weekly review.** About five minutes, nudged on Sundays: a scorecard for every habit, what went well and what got in the way, one-tap suggestions to raise a goal you hit two weeks running or ease one you keep missing, a check-in on your life plan, one focus for next week, and a summary you can text to your partner. It saves to your journal.
- **Accountability.** Text a daily report covering every habit to a partner in one tap, plus a reward you save toward.
- **Backup and restore.** Saves everything, including the journal (still encrypted if it has a passcode), as a JSON file. Today shows a reminder when a backup is due (weekly by default, adjustable under More).
- **Cloud backup.** Optional. An encrypted copy of everything, uploaded a couple of minutes after each change and kept for the newest 14 days. The phone locks it with a key made from a 24-character recovery code before upload, so the server cannot read it. The code can be saved in the browser's password manager. To move to a new phone, tap **Restore from cloud backup** on the welcome screen and enter the code; the new phone then takes the backup over. Turn it on under **More → Cloud backup**.
- **Daily check-in.** About 15 seconds on Today: mood, energy, stress, how you slept last night, and urges if you're cutting something back. Once it's done it folds into a one-line summary.
- **Your patterns.** Under **Habits → Your patterns** (or **See your patterns** on the check-in):
  - Which habits go with your better days, for example "Mood averages 3.5 on days you did it, vs 2.7 on days you didn't." For a sleep schedule it's the day after a night on schedule. A pattern shows only once there are at least 5 days on each side and the averages differ by 0.3 or more.
  - Week-by-week averages for each check-in question over the last 12 weeks, with the numbers as a table too.
  - A mood calendar with one square per day. Tap a month to see each day's check-in.
  - What lifts your mood: your mood before and after each small step you've done, for example "Walk outside: 1.7 → 3.3 (3 times)".
- **After a slip.** **Log a slip**, or **I gave in** on SOS when it puts you over the limit, logs it right away (with Undo) and opens a short walk-through. When you're over a step-down limit, **Take a minute** opens it without logging anything new. Four screens: your real record (free days since you quit, down from your old normal, money saved) and why one slip feels so big; what triggered it, saved as the tag; your if-then plan for that trigger and what got in the way, or a new plan to save; then back on track. After 3 or more slips in a week it offers to hold the step or change the plan, and keeping it as it is is fine too. You can save it to your journal.
- **Small steps for low moods.** A 😫 or 😟 check-in suggests three small things to do, favoring ones that lifted your mood before. Pick one and it stays on Today with a Done button, which asks how you feel now. About 15 ideas to move, connect, enjoy, get something done or help someone; add your own and remove any. **SOS → Low → One small step** opens the same list.
- **Values.** In the life plan, pick three to five values and write one line on what living each looks like (picks from Grow's "My values" carry over). Link a habit to a value on its page and a goal when you edit it. Your values show on SOS ("Remember what matters"), after a slip, and in "Why I'm doing this" on Today.
- **Monthly well-being check.** The WHO-5, five questions about the last two weeks, scored 0 to 100 and charted month by month. Today nudges once a month, or it's part of the monthly review when that's due. A low score gently suggests talking to a doctor.
- **How far you've come.** Under **Habits → How far you've come** (or the link under the tiles on Today): days since you started, money saved, puffs (or drinks) avoided, urges beaten, check-ins and journal entries. Then, for each habit, then vs now with a week-by-week chart (for example "Then: 120 puffs a day. Now: 0.1 a day", or your usual stop time then and now), and how you feel: your first month of check-ins vs the last 30 days, your first and latest well-being score, and your first and latest life wheel. Each comparison waits for two weeks of data and says when to check back.
- **Milestones.** Reached on their own from what you already log: time free after quitting (1 day up to 1 year), each step down, halfway and quit day, money saved ($50 up, then every $1,000), urges beaten, weeks in a row on target and totals for good habits (for example 10 hours of walking), nights and weeks on your sleep schedule, each Walk to run week, and check-ins and journal entries. A new one shows once on Today with a buzz. The progress screen lists them all with dates and what's next ("2 weeks free in 3 days"). A slip never takes one away.
- **Monthly and quarterly reviews.** About five minutes, nudged on Today in the first week of a month: last month in numbers next to the month before, the well-being check when it's due, what you're proudest of, what was hardest and one thing to change, and a focus for the month ahead that shows on the progress screen and in weekly reviews. The reviews in January, April, July and October also re-rate the life wheel against three months ago, go through your goals, rate how well you lived each value, and pick focus areas for the next three months. They save to your journal.
- **Daily copies.** The app keeps a copy of everything from the start of each of the last 14 days, plus one from just before any restore, reset or app update (the first time a new version opens, before it runs). **More → Your data → Go back to an earlier day** undoes a mistake, and the welcome screen offers it after a reset.
- **Home-screen shortcuts.** On Android, press and hold the app icon for **Quick log**, **Urge SOS** and **Journal**. Quick log lists every habit with its one-tap button.
- **Haptics.** A short buzz on each log and a longer one when you hit a goal, where the phone supports it. Turn it off under More.
- **Reminders.** Optional notifications that arrive even when the app is closed: a reminder for any good habit (pick a time and days), a nudge at or before your work stop time, a time to wind down before bed, an evening check-in and the Sunday weekly review. A reminder is skipped when you have already done it, and for the rest of the week once a weekly goal is hit. Notifications have buttons to log it (Done, +1, Clock out, Going to bed) or to be reminded again later. Turn them on under **More → Reminders**. On iPhone they need iOS 16.4 or later and the app on the home screen.

## Code layout

- `store.js`: storage. Keeps the data in IndexedDB with an in-memory copy, so reads are instant and saves happen in the background. Also keeps the daily copies. Falls back to localStorage where IndexedDB is unavailable. On the first start after the move from localStorage, `app.js` copies the data over and leaves the old copy in place for 30 days.
- `app.js`: habits, plans, Today, Habits, SOS, settings, backups, quick log, and the `window.Stepwise` hooks the other modules use. Other files can add a kind of habit with `Stepwise.addKind`; its habits keep only a `days` object of their own.
- `journal.js`: the Journal tab, encryption, and the content loader.
- `grow.js`: the Grow tab, lesson reader, step-by-step exercise engine, and the SOS anger, anxious and low options.
- `life.js`: the life plan, life wheel, goals, and the weekly review.
- `insights.js`: the Your patterns screen (habit comparisons, weekly chart, mood calendar) and the monthly well-being check. It only reads habits and check-ins; the one thing it saves is the well-being scores.
- `values.js`: the values exercise and where values show up (habit pages, goals, SOS, Today). Saves `values`, plus a `value` link on habits and goals.
- `harddays.js`: the after-a-slip walk-through and small steps for low moods. Saves `lifts` (your list and the steps you've done); the slip itself, its trigger and any plan go where they always have.
- `progress.js`: the How far you've come screen and milestones. It only reads; the one thing it saves is `milestones` (the ones you've seen, so they stay even if the numbers behind them change).
- `reviews.js`: the monthly and quarterly reviews. Saves `periodReviews` (focus, well-being score, value ratings and focus areas; what you write goes to the journal) and `monthSnooze`.
- `sleep.js`: the Sleep schedule habit (a kind added with `addKind`): Today card, habit page, editor and wind-down timing. Each night is saved on the habit as `days[date of the evening] = { bed, wake }`.
- `run.js`: Walk to run, the 9-week program and its guided timer. Saves `run` (the week you're on, every session, and the one going on now) once you start.
- `reminders.js`: reminder settings, and keeping the reminder server up to date with reminder times and which ones are already done today.
- `backup-crypto.js`: cloud backup encryption. Makes and checks recovery codes, turns a code into a backup id, an access value and an AES-256 key (HKDF-SHA256), and compresses and locks the copy (AES-GCM).
- `backup.js`: cloud backup. Turning it on, uploading after changes, restoring, and handing the backup over between phones.
- `sw.js`: the service worker. Caches the app for offline use, shows reminders when they arrive (writing the words from the data on the phone), and handles the notification buttons.
- `server/`: the reminder server, a Cloudflare Worker with a D1 database. It stores a push address, time zone, reminder times and random ids, never habit names or notes. Messages are encrypted for the phone (RFC 8291) and signed (VAPID, RFC 8292) using only WebCrypto. A cron trigger checks for due reminders every minute. The same folder holds the backup server, a second Worker (`src/backup.js`, `wrangler.backup.jsonc`) with its own D1 database, which stores only locked copies and a hash of the access value. See [server/README.md](server/README.md).
- `old-address/`: the page that keeps the old address (shootc.github.io/puffdown) forwarding here. It is published from the separate [ShootC/puffdown](https://github.com/ShootC/puffdown) repo.
- `scripts/serve.js`: local dev server. Run `node scripts/serve.js` and open http://localhost:8765/stepwise/ (the old address is at /puffdown/).
- `content/*.json`: lesson content, one file per area. The format is in [content/README.md](content/README.md). Check a file with `node scripts/validate-content.js content/<file>.json`.

## Install on your phone

- **iPhone:** open the site in Safari, tap Share, then **Add to Home Screen**. Use the home screen icon from then on. Safari can clear data for sites that aren't on the home screen.
- **Android:** open the site in Chrome, open the ⋮ menu, then tap **Install app**.
- **Coming from the old address?** On Android or in a browser your data is already there. An iPhone home screen app keeps its own storage: open the old icon, tap **Save a backup**, add the new address to your home screen, then tap **I have a backup. Restore it**.

## Evidence behind the methods

- New habits took a median of 66 days to become automatic, and a single missed day didn't matter: [Lally et al.](https://doi.org/10.1002/ejsp.674)
- If-then plans have a medium-to-large effect on reaching goals: [Gollwitzer & Sheeran 2006](https://doi.org/10.1016/S0065-2601(06)38002-1); for quitting smoking: [McWilliams et al. 2019](https://eprints.whiterose.ac.uk/154864/).
- Tracking progress helps people reach goals, more so when it's recorded or shared: [Harkin et al. 2016](https://doi.org/10.1037/bul0000025).
- Specific, challenging goals with regular feedback beat "do your best": [Locke & Latham 2002](https://doi.org/10.1037/0003-066X.57.9.705).
- Adults should aim for 150 to 300 minutes of moderate activity, like brisk walking, a week, and some is better than none: [WHO 2020 guidelines](https://www.who.int/publications/i/item/9789240015128).
- Short bouts of exercise reduce cravings: [Taylor et al. 2007](https://pubmed.ncbi.nlm.nih.gov/17286639/).
- Cutting down before quitting worked about as well as quitting abruptly: Cochrane review [CD013183](https://doi.org/10.1002/14651858.CD013183.pub2).
- Scheduled reduction: [Cinciripini 1995](https://quittingschedule.mdanderson.org/Pdf/Smoking_1995.pdf) and a [2023 RCT](https://formative.jmir.org/2023/1/e39487).
- Incentives and deposit contracts: Cochrane review [CD004307](https://doi.org/10.1002/14651858.CD004307.pub7).
- Anger skills: [SAMHSA anger management workbook](https://library.samhsa.gov/sites/default/files/anger_management_workbook_508_compliant.pdf) and [APA](https://www.apa.org/topics/anger/control). Each lesson lists its own sources.
- Cutting back on alcohol safely: [NIAAA Rethinking Drinking](https://rethinkingdrinking.niaaa.nih.gov/).
- Relapse prevention, including the "abstinence violation effect" that turns one slip into a relapse: [Larimer, Palmer & Marlatt 1999](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6760427/).
- Behavioral activation (doing small rewarding things to lift a low mood) works for depression: [Ekers et al. 2014](https://doi.org/10.1371/journal.pone.0100100).
- Acceptance and commitment therapy, which includes values work: [A-Tjak et al. 2015](https://doi.org/10.1159/000365764).
- A steady sleep schedule matters: irregular sleep timing was linked to higher mortality, independent of how long people slept: [Windred et al. 2024](https://doi.org/10.1093/sleep/zsad253). Adults need 7 or more hours a night: [Watson et al. 2015](https://doi.org/10.5664/jcsm.4758).
- For lasting trouble sleeping, cognitive behavioral therapy for insomnia (CBT-I) is the first treatment guidelines recommend; getting up when you can't sleep comes from it: [Qaseem et al. 2016](https://doi.org/10.7326/M15-2175), [Edinger et al. 2021](https://doi.org/10.5664/jcsm.8986).
- Caffeine even 6 hours before bed cut sleep by about an hour: [Drake et al. 2013](https://doi.org/10.5664/jcsm.3170). Writing a to-do list at bedtime helped people fall asleep faster: [Scullin et al. 2018](https://doi.org/10.1037/xge0000374).
- Any amount of running was linked to a lower risk of death: [Pedisic et al. 2020](https://doi.org/10.1136/bjsports-2018-100493). New runners who increase their weekly distance too fast get more injuries: [Nielsen et al. 2014](https://doi.org/10.2519/jospt.2014.5164). Each lesson lists its own sources.
- The WHO-5 Well-Being Index, its cut-offs (50 or below suggests low well-being, 28 or below likely depression) and the 10-point change that counts as real: [Topp et al. 2015](https://doi.org/10.1159/000376585).
- Stress: problem-solving therapy helps with depression ([Cuijpers et al. 2007](https://doi.org/10.1016/j.eurpsy.2006.11.001)); workplace stress programs work, cognitive-behavioral ones best ([Richardson & Rothstein 2008](https://doi.org/10.1037/1076-8998.13.1.69)); slow breathing is linked to calmer body and mood ([Zaccaro et al. 2018](https://doi.org/10.3389/fnhum.2018.00353)).
- Focus: switching between tasks costs time, more so for complex tasks ([Rubinstein, Meyer & Evans 2001](https://doi.org/10.1037/0096-1523.27.4.763)); procrastination is driven by unpleasant tasks, low confidence, distant rewards and impulsiveness ([Steel 2007](https://doi.org/10.1037/0033-2909.133.1.65)); set breaks left students less tired and more focused than breaks taken at will ([Biwer et al. 2023](https://doi.org/10.1111/bjep.12593)).
- Closer relationships: stronger social ties go with longer life ([Holt-Lunstad, Smith & Layton 2010](https://doi.org/10.1371/journal.pmed.1000316)); responding to good news with enthusiasm builds closeness ([Gable et al. 2004](https://doi.org/10.1037/0022-3514.87.2.228)); thanks that praise the other person bring couples closer ([Algoe, Kurtz & Hilaire 2016](https://doi.org/10.1177/1948550616651681)). Each lesson lists its own sources.

Stepwise is a self-help tracker, not medical advice or therapy. If you drink heavily or every day, talk to a doctor before cutting back: stopping suddenly can cause dangerous withdrawal. If you're in crisis, call or text 988.
