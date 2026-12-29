/* Stepwise — step down the bad habits, step up the good ones.
   Everything is stored on this device, in IndexedDB through store.js. No accounts. Two optional servers: the
   reminder server, which knows reminder times and nothing else (see reminders.js), and the backup server, which
   keeps an encrypted copy it can't read (see backup.js). */
'use strict';
(function () {
  const KEY = 'stepwise:v2';
  const OLD_KEY = 'puffdown:v1';
  const DAY = 864e5;
  let S = null;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* Drawn icons (icons.js). Saved data keeps its emoji: a known emoji shows as its drawn icon, any other as itself. */
  const ICONS = window.StepwiseIcons || { P: {}, E: {} };
  const iconOf = e => ICONS.E[String(e == null ? '' : e).replace(/\uFE0F/g, '')] || null;
  const svgI = (name, tone) => `<svg class="i${tone ? ' t-' + tone : ''}" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.P[name]}</svg>`;
  // A drawn icon placed inside a chart's SVG at (x, y), s units square, in the class's colour. Unknown emoji stay text.
  const glyphAt = (e, x, y, s, cls) => { const m = iconOf(e); return m ? `<svg class="${cls || 'gx'}" x="${x}" y="${y}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.P[m[0]]}</svg>` : `<text x="${x + s / 2}" y="${y + s * 0.8}" text-anchor="middle" font-size="${s}">${esc(e)}</text>`; };
  // An empty screen, always the same way: an icon, what will show up here, and at most one button.
  const emptyHTML = (e, title, text, btn) => `<div class="empty">${ico(e, 'xl')}<h2>${title}</h2>${text ? `<p class="muted">${text}</p>` : ''}${btn || ''}</div>`;
  // A tinted tile holding the icon of a habit, path, tool or area. cls: '' (36px), 'lg' or 'xl'.
  const ico = (e, cls) => { const m = iconOf(e); return `<span class="ic ict ${m ? 't-' + m[1] : 't-emoji'}${cls ? ' ' + cls : ''}" aria-hidden="true">${m ? svgI(m[0]) : esc(e)}</span>`; };
  // An icon in a line of text, a heading or a button.
  const glyph = e => { const m = iconOf(e); return m ? svgI(m[0], m[1]) : esc(e); };
  // A label that starts with an emoji, like "😠 Angry": the emoji as an icon, the rest as text.
  const lab = s => { const m = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/su.exec(String(s == null ? '' : s)); return m ? `${glyph(m[1])} ${esc(m[2])}` : esc(s); };
  const pad = n => String(n).padStart(2, '0');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d = 0) => { const n = parseFloat(v); return isFinite(n) ? n : d; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const clone = o => JSON.parse(JSON.stringify(o));
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const uid = () => 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const byStart = (a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);

  /* ---------- content ---------- */
  const TRIG = {
    vape: {
      list: ['Waking up', 'Stress', 'Boredom', 'After eating', 'Coffee', 'Driving', 'Work break', 'Alcohol', 'Social', 'Scrolling', 'Bedtime', 'Autopilot'],
      phrase: {
        'Waking up': 'I just woke up', 'Stress': "I'm stressed", 'Boredom': "I'm bored", 'After eating': "I've just eaten",
        'Coffee': "I'm having coffee", 'Driving': "I'm driving", 'Work break': "I'm on a break", 'Alcohol': "I'm drinking",
        'Social': "I'm around people who vape", 'Scrolling': "I'm scrolling my phone", 'Bedtime': "I'm getting ready for bed",
        'Autopilot': 'I reach for it without thinking'
      },
      idea: {
        'Waking up': 'leave the vape in another room and drink a full glass of water first',
        'Stress': 'step away and take 5 slow breaths before I decide',
        'Boredom': 'start the 5-minute SOS timer and keep my hands busy',
        'After eating': 'get up from the table and brush my teeth or chew gum',
        'Coffee': 'keep the vape out of reach until the cup is finished',
        'Driving': 'keep the vape in the trunk and put on a podcast',
        'Work break': 'take a short walk instead of a vape break',
        'Alcohol': 'hold my drink in my vape hand and tell a friend my plan',
        'Social': "tell people I'm cutting down and step away for 5 minutes",
        'Scrolling': 'put the phone down and stand up for a minute',
        'Bedtime': 'charge the vape outside the bedroom',
        'Autopilot': 'keep the vape in a bag, not my pocket, so every puff is a choice'
      }
    },
    drink: {
      list: ['After work', 'Stress', 'Social', 'Boredom', 'With dinner', 'Weekend', 'Bad mood', 'Celebrating', 'Watching TV', "Can't sleep", 'Autopilot'],
      phrase: {
        'After work': 'I get home from work', 'Stress': "I'm stressed", 'Social': "I'm out with friends", 'Boredom': "I'm bored",
        'With dinner': "I'm having dinner", 'Weekend': "it's the weekend", 'Bad mood': "I'm feeling down", 'Celebrating': "I'm celebrating",
        'Watching TV': 'I sit down to watch TV', "Can't sleep": "I can't sleep", 'Autopilot': 'I reach for a drink without thinking'
      },
      idea: {
        'After work': 'change clothes, drink a big glass of water and take a 10-minute walk before I decide',
        'Stress': 'take 5 slow breaths and text someone before I pour anything',
        'Social': 'order a non-alcoholic drink first and alternate every drink with water',
        'Boredom': 'start the SOS timer and do something with my hands',
        'With dinner': 'have sparkling water or a mocktail with the meal',
        'Weekend': 'decide my limit before the day starts and tell my partner',
        'Bad mood': 'go for a walk or call someone instead',
        'Celebrating': "toast with something I enjoy that isn't alcohol",
        'Watching TV': 'have a cold soda water or tea ready instead',
        "Can't sleep": 'read a few pages or do a breathing exercise instead',
        'Autopilot': 'keep no alcohol in the fridge so every drink is a choice'
      }
    },
    caffeine: {
      list: ['Waking up', 'Tired', 'Afternoon slump', 'Work', 'With food', 'Social', 'Boredom', 'Autopilot'],
      phrase: {
        'Waking up': 'I just woke up', 'Tired': "I'm tired", 'Afternoon slump': 'I hit the afternoon slump', 'Work': "I'm starting a work task",
        'With food': "I'm eating", 'Social': "I'm out with people", 'Boredom': "I'm bored", 'Autopilot': 'I reach for it without thinking'
      },
      idea: {
        'Waking up': 'drink a full glass of water and get some daylight before my first cup',
        'Tired': 'take a 10-minute walk or a short rest first',
        'Afternoon slump': 'step outside for 5 minutes and drink cold water',
        'Work': 'keep water or decaf at my desk instead',
        'With food': 'switch to water or decaf with meals',
        'Social': 'order decaf, herbal tea or sparkling water',
        'Boredom': 'stand up, stretch and drink some water',
        'Autopilot': 'brew a smaller cup so every cup is a choice'
      }
    },
    food: {
      list: ['Stress', 'Boredom', 'Tired', 'Late night', 'Watching TV', 'Skipped a meal', 'Sugar craving', 'Social', 'Reward', 'Autopilot'],
      phrase: {
        'Stress': "I'm stressed", 'Boredom': "I'm bored", 'Tired': "I'm tired", 'Late night': "it's late at night", 'Watching TV': "I'm watching TV",
        'Skipped a meal': "I skipped a meal and I'm starving", 'Sugar craving': 'I want something sweet', 'Social': "I'm out with people",
        'Reward': 'I want to treat myself', 'Autopilot': 'I snack without thinking'
      },
      idea: {
        'Stress': 'take 5 slow breaths and drink a glass of water first',
        'Boredom': 'go for a short walk or do something with my hands',
        'Tired': 'eat a real snack like fruit and nuts, then rest',
        'Late night': 'brush my teeth after dinner to close the kitchen',
        'Watching TV': 'have cut fruit or veggies ready instead of chips',
        'Skipped a meal': "keep a healthy backup snack with me so I don't get that hungry",
        'Sugar craving': 'eat a piece of fruit and wait 10 minutes',
        'Social': 'eat something filling before I go',
        'Reward': "pick a treat that isn't food, like a show or a walk",
        'Autopilot': 'keep junk food out of sight or out of the house'
      }
    },
    generic: {
      list: ['Stress', 'Boredom', 'Tired', 'Bad mood', 'Social', 'Reward', 'Scrolling', 'Autopilot'],
      phrase: {
        'Stress': "I'm stressed", 'Boredom': "I'm bored", 'Tired': "I'm tired", 'Bad mood': "I'm feeling down",
        'Social': "I'm with people who do it", 'Reward': 'I want to treat myself', 'Scrolling': "I'm scrolling my phone", 'Autopilot': 'I start without thinking'
      },
      idea: {
        'Stress': 'take 5 slow breaths and wait 5 minutes before I decide',
        'Boredom': 'start the SOS timer and do something with my hands',
        'Tired': 'drink some water and step outside for a minute',
        'Bad mood': 'text or call someone',
        'Social': "tell them I'm cutting down and step away for a few minutes",
        'Reward': "pick a different treat I've planned ahead",
        'Scrolling': 'put the phone down and stand up for a minute',
        'Autopilot': 'make it harder to reach so every time is a choice'
      }
    }
  };
  const STACK = {
    fruitveg: ['With breakfast', 'add a piece of fruit'],
    journal: ['Right before bed', 'write in my journal for 5 minutes'],
    eatout: ['When I feel like ordering takeout', 'check what I have at home and make something simple first'],
    extras: ["When I want to buy something that isn't planned", 'put it in my cart and wait 48 hours'],
    water: ['After I wake up', 'drink a full glass of water'],
    walk: ['After lunch', 'walk for 20 minutes'],
    run: ['On my run days, as soon as I get home', 'put on my running shoes and head out'],
    sleep: ['An hour before bed', 'put my phone on the charger outside the bedroom'],
    workout: ['When I get home on workout days', 'change into my gym clothes right away'],
    yoga: ['After my morning coffee', 'do 5 minutes of yoga'],
    read: ['When I get into bed', 'read for 10 minutes before I pick up my phone'],
    selfhelp: ['On Sunday evening', 'spend 10 minutes journaling about my week'],
    learn: ['After dinner', 'practice for 15 minutes'],
    clean: ['After dinner', 'tidy one room for 10 minutes'],
    metime: ['When I clock out', 'take 30 minutes just for me, no work'],
    work: ['15 minutes before my stop time', "write tomorrow's to-do list and wrap up"],
    focustime: ['After my morning coffee', 'put my phone in another room and focus for 25 minutes'],
    connect: ['After dinner', 'text or call one person I care about'],
    buildOther: ['After I', '']
  };
  const TPL = {
    vape: { kind: 'cut', name: 'Vape', icon: '💨', desc: 'Count puffs, step down to quit', unit: 'puff', units: 'puffs', pace: true, trig: 'vape', money: { kind: 'pack', price: 24.99, tax: 7, perWeek: 2 }, free: 0, help: 'nicotine', plan: { goal: 'quit', mode: 'adapt' } },
    drinks: { kind: 'cut', name: 'Drinks', icon: '🍺', desc: 'Count drinks, add dry days', unit: 'drink', units: 'drinks', pace: false, trig: 'drink', money: { kind: 'each', price: 6, tax: 0 }, free: 3, help: 'alcohol',
      plan: { goal: 'cut', target: 1, mode: 'amount', amount: 1, every: 7 },
      editorNote: 'If you drink heavily or every day, stopping suddenly can be dangerous. Cutting down step by step is the safer way, and a doctor can help you plan it.' },
    caffeine: { kind: 'cut', name: 'Caffeine', icon: '☕', desc: 'Coffee, energy drinks, soda', unit: 'cup', units: 'cups', pace: false, trig: 'caffeine', money: { kind: 'each', price: 0, tax: 0 }, free: 0,
      plan: { goal: 'cut', target: 2, mode: 'amount', amount: 1, every: 7 },
      editorNote: 'Cutting back about one cup at a time helps you avoid withdrawal headaches. Caffeine late in the day can also hurt your sleep.' },
    junkfood: { kind: 'cut', name: 'Junk food', icon: '🍟', desc: 'Snacks, sweets, fast food', unit: 'time', units: 'times', pace: false, trig: 'food', money: { kind: 'each', price: 0, tax: 0 }, free: 0,
      plan: { goal: 'cut', target: 1, mode: 'amount', amount: 1, every: 7 } },
    cutOther: { kind: 'cut', name: '', icon: '⛔', desc: 'Anything to do less of', unit: 'time', units: 'times', pace: false, trig: 'generic', money: { kind: 'each', price: 0, tax: 0 }, free: 0 },
    work: { kind: 'clock', name: 'Work', icon: '💼', desc: 'Clock out on time' },
    eatout: { kind: 'spend', name: 'Eating out', icon: '🍔', desc: 'Restaurants, takeout, delivery', cats: ['Restaurant', 'Takeout', 'Delivery', 'Fast food', 'Coffee shop'] },
    extras: { kind: 'spend', name: 'Extras', icon: '🛍️', desc: 'Shopping, impulse buys, subscriptions', cats: ['Shopping', 'Impulse buy', 'Entertainment', 'Subscriptions', 'Other'] },
    water: { kind: 'build', name: 'Water', icon: '💧', desc: 'Glasses a day', type: 'count', unit: 'glass', units: 'glasses', from: 5, to: 8, step: 1, every: 7, perWeek: 7, quick: 1, swap: 'Drink a glass of water', swapAmt: 1 },
    fruitveg: { kind: 'build', name: 'Fruits and veggies', icon: '🥦', desc: 'Servings a day', type: 'count', unit: 'serving', units: 'servings', from: 3, to: 5, step: 1, every: 14, perWeek: 7, quick: 1, swap: 'Eat a piece of fruit', swapAmt: 1, note: 'One serving: a piece of fruit, a cup of salad or half a cup of cooked veggies.' },
    walk: { kind: 'build', name: 'Walk', icon: '🚶', desc: 'More walking days each week', type: 'min', from: 20, to: 30, step: 5, every: 14, perWeek: 3, growBy: 'days', daysTo: 5, quick: 10, timer: true, swap: 'Walk for 5 minutes', swapAmt: 5 },
    run: { kind: 'build', name: 'Run', icon: '🏃', desc: 'Walk to run, 3 days a week', type: 'check', from: 3, to: 3, step: 0, every: 14, swap: '', swapAmt: 0, note: 'Walk to run: 9 weeks to 30 minutes of running.' },
    // Sleep schedule is its own kind of habit; sleep.js does the rest.
    sleep: { kind: 'sleep', name: 'Sleep schedule', icon: '🛏️', desc: 'A steady bedtime and wake time' },
    workout: { kind: 'build', name: 'Workout', icon: '🏋️', desc: 'Days a week', type: 'check', from: 2, to: 4, step: 1, every: 14, swap: 'Do 10 squats or push-ups', swapAmt: 0 },
    yoga: { kind: 'build', name: 'Yoga', icon: '🧘', desc: 'Days a week', type: 'check', from: 2, to: 4, step: 1, every: 14, swap: 'Do 5 minutes of yoga stretches', swapAmt: 1 },
    read: { kind: 'build', name: 'Read', icon: '📖', desc: 'Minutes a day', type: 'min', from: 10, to: 30, step: 5, every: 14, perWeek: 7, quick: 10, timer: true, swap: 'Read for 5 minutes', swapAmt: 5 },
    journal: { kind: 'build', name: 'Journal', icon: '📓', desc: 'Checks itself off when you write', type: 'check', from: 3, to: 5, step: 1, every: 14, swap: 'Write down what you feel for 2 minutes', swapAmt: 1 },
    selfhelp: { kind: 'build', name: 'Self-help', icon: '🌱', desc: 'Journaling, reflection, growth', type: 'min', from: 10, to: 10, step: 0, every: 14, perWeek: 4, quick: 10, timer: true, swap: 'Write down how you feel for 5 minutes', swapAmt: 5 },
    learn: { kind: 'build', name: 'Learn a skill', icon: '🧠', desc: 'Practice something useful', type: 'min', from: 15, to: 30, step: 5, every: 14, perWeek: 4, quick: 15, timer: true, swap: '', swapAmt: 0 },
    clean: { kind: 'build', name: 'Cleaning', icon: '🧹', desc: 'A few minutes a day', type: 'min', from: 10, to: 10, step: 0, every: 14, perWeek: 6, quick: 5, timer: true, swap: 'Tidy one spot for 5 minutes', swapAmt: 5 },
    metime: { kind: 'build', name: 'Me time', icon: '🛋️', desc: 'Guilt-free time for you', type: 'min', from: 30, to: 30, step: 0, every: 14, perWeek: 7, quick: 15, timer: true, swap: '', swapAmt: 0, note: "Guilt-free. It's part of the plan." },
    focustime: { kind: 'build', name: 'Focus time', icon: '🎯', desc: 'Minutes a day, phone away', type: 'min', from: 25, to: 50, step: 5, every: 14, perWeek: 5, quick: 25, timer: true, swap: '', swapAmt: 0, note: 'One task at a time, with your phone out of reach.' },
    connect: { kind: 'build', name: 'Connect', icon: '🤝', desc: 'Days a week you reach out to someone', type: 'check', from: 3, to: 5, step: 1, every: 14, swap: 'Text or call someone you care about', swapAmt: 1, note: 'A call, a visit, a real chat or phone-free time together all count.' },
    buildOther: { kind: 'build', name: '', icon: '⭐', desc: 'Anything to do more of', type: 'check', from: 3, to: 3, step: 0, every: 14, perWeek: 7, quick: 1, swap: '', swapAmt: 0 }
  };
  const TPL_ORDER = Object.keys(TPL);
  const CUSTOM = { cutOther: 1, buildOther: 1 };
  const REASON_IDEAS = ['My health', 'Save money', 'My family', 'More energy', 'Feel in control', 'Better sleep', 'Set an example', 'Feel proud of myself'];
  const MILESTONES = [
    [24, '1 day', 'One full day without nicotine. Levels in your blood are already dropping fast.'],
    [72, '3 days', 'Nicotine itself is out of your system. Withdrawal often peaks around now — it gets easier from here.'],
    [168, '1 week', 'Cravings usually start coming less often.'],
    [336, '2 weeks', 'Sleep, focus and mood are often settling down.'],
    [720, '1 month', 'Most physical withdrawal has usually faded by now.'],
    [2160, '3 months', 'Studies suggest brain nicotine receptors return to normal levels by about 6–12 weeks.'],
    [8760, '1 year', 'A full year nicotine-free.']
  ];
  const LEARN = [
    { g: 'build', t: 'Habits take about two months, and a missed day is fine',
      b: 'In a study that followed 96 people building a new daily habit, it took a median of 66 days for the habit to feel automatic (anywhere from 18 to 254). Missing a single day did not set people back. Being very inconsistent did.',
      app: 'weekly goals, and daily streaks that survive one missed day but not two in a row.',
      src: [['Lally et al., European Journal of Social Psychology', 'https://doi.org/10.1002/ejsp.674']] },
    { g: 'build', t: 'Tie a new habit to something you already do',
      b: 'Plans in the form “When X happens, I will do Y” had a medium-to-large effect on reaching goals across 94 studies. “After my morning coffee, I do 5 minutes of yoga” beats “I should do more yoga.”',
      app: 'add an if-then plan on any habit page. It shows on the habit\'s card.',
      src: [['Gollwitzer & Sheeran 2006', 'https://doi.org/10.1016/S0065-2601(06)38002-1']] },
    { g: 'build', t: 'Start small, then grow',
      b: 'A goal you can hit on a bad day is one you keep doing, and repetition is what builds the habit. Grow the goal once it feels routine, not before.',
      app: 'good habits can grow on a schedule, like 10 minutes of walking now and 5 more every week.',
      src: [] },
    { g: 'build', t: 'Track it, and show someone',
      b: 'A review of 138 studies found that keeping track of progress helps people reach goals. It helped more when progress was written down or shared with others.',
      app: 'one-tap logging, and a daily report you can text to your partner.',
      src: [['Harkin et al. 2016, Psychological Bulletin', 'https://doi.org/10.1037/bul0000025']] },
    { g: 'build', t: 'Any movement counts, and 150 minutes a week is the goal',
      b: 'The World Health Organization recommends adults get 150 to 300 minutes of moderate activity, like brisk walking, every week. It also says doing some is better than none, and that starting small and building up is the way to get there.',
      app: 'the Walk habit grows how many days you walk each week, so your minutes add up toward that goal one day at a time.',
      src: [['WHO guidelines on physical activity and sedentary behaviour, 2020', 'https://www.who.int/publications/i/item/9789240015128']] },
    { g: 'build', t: 'Specific goals beat "do your best"',
      b: 'Decades of goal-setting research found that clear, specific and challenging goals lead to better results than vague goals like "do your best", especially when you get regular feedback on how you are doing.',
      app: 'your life plan turns "get my life on track" into specific one-year goals with small steps, and the weekly review gives you that feedback.',
      src: [['Locke & Latham 2002, American Psychologist', 'https://doi.org/10.1037/0003-066X.57.9.705']] },
    { g: 'build', t: 'Moving beats cravings',
      b: 'A review of 14 studies found that even short, easy exercise cut cigarette cravings quickly, and the effect lasted up to 50 minutes.',
      app: 'SOS suggests a walk or a glass of water as a swap, and counts it toward that habit.',
      src: [['Taylor et al. 2007, Addiction', 'https://pubmed.ncbi.nlm.nih.gov/17286639/']] },
    { g: 'vape', t: 'Cutting down works — if it ends in a quit day',
      b: 'A Cochrane review of reduction-to-quit trials found that cutting down first worked about as well as stopping all at once (moderate-certainty evidence). The taper is the runway, not the destination: it has to land on a real quit date.',
      app: 'a vape plan always ends at 0 on a quit date.',
      src: [['Cochrane review CD013183', 'https://doi.org/10.1002/14651858.CD013183.pub2']] },
    { g: 'vape', t: 'Space it out on a schedule',
      b: '“Scheduled reduction” means spreading use evenly across the day instead of whenever. It did best of four approaches in a 1995 trial, and a 2023 trial of 916 people found scheduled reduction plus nicotine patches beat quitting cold turkey early on. Other trials found no extra benefit, so treat it as a helpful habit, not magic.',
      app: 'the vape card shows when your next puff fits your schedule.',
      src: [['Cinciripini et al. 1995', 'https://quittingschedule.mdanderson.org/Pdf/Smoking_1995.pdf'], ['JMIR Formative Research 2023', 'https://formative.jmir.org/2023/1/e39487']] },
    { g: 'vape', t: 'Cravings are waves — they pass',
      b: 'A single craving usually eases within a few minutes (most quit programs say 3–5; some sources say up to 15–20). Delaying 5–10 minutes, slow breathing, water and switching activity all help. “Urge surfing”, a mindfulness technique from psychologist Alan Marlatt, means watching the craving rise and fall without acting on it.',
      app: 'SOS gives you a 3, 5 or 10-minute timer with paced breathing.',
      src: [['Smokefree.gov: managing cravings', 'https://smokefree.gov/challenges-when-quitting/cravings-triggers/how-manage-cravings']] },
    { g: 'vape', t: 'Decide your if-then moves in advance',
      b: 'A meta-analysis of 12 studies found that people who wrote “If [situation], then I will [action]” plans for their high-risk moments quit more often (10.7% vs 4.9%; odds ratio 1.70).',
      app: 'tag your triggers, then make if-then plans for the top ones.',
      src: [['McWilliams et al. 2019, Health Psychology', 'https://eprints.whiterose.ac.uk/154864/']] },
    { g: 'vape', t: 'Put something on the line',
      b: 'A 2025 Cochrane review found financial incentives raise long-term quit rates (high-certainty evidence). People who put their own money into a deposit they could win back did as well as or better than people in reward-only programs.',
      app: 'a reward you are saving toward, plus an optional promise to your partner if you go over.',
      src: [['Cochrane review CD004307', 'https://doi.org/10.1002/14651858.CD004307.pub7']] },
    { g: 'vape', t: 'Ask about medication',
      b: 'For cigarettes, varenicline and combination nicotine replacement (a patch plus gum or lozenges) are among the most effective quit aids, and early trials suggest varenicline helps vapers too. The Cochrane cut-down review found reduction worked best alongside medication. Patches, gum and lozenges are sold over the counter; ask a pharmacist or doctor what fits you.',
      app: '',
      src: [['Cochrane review: quitting vaping', 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12645533/']] },
    { g: 'vape', t: 'A slip is information, not failure',
      b: 'One puff after quit day does not erase your progress. The danger is the “I blew it, so who cares” spiral. Log it, tag the trigger, add an if-then plan for it, and go straight back to the plan.',
      app: 'slips are logged honestly without resetting your plan.',
      src: [] },
    { g: 'drink', t: 'Cut back on alcohol safely',
      b: 'If you drink heavily or every day, stopping suddenly can cause dangerous withdrawal, including seizures. Step down gradually and talk to a doctor, who can help you plan and may offer medication. Get urgent care for shaking, confusion, hallucinations or a fever.',
      app: 'the drinks plan steps down gradually instead of all at once.',
      src: [['NIAAA: Rethinking Drinking', 'https://rethinkingdrinking.niaaa.nih.gov/']] },
    { g: 'drink', t: 'Dry days and simple swaps',
      b: 'Pick your dry days ahead of time. Decide your limit before you start, alternate every drink with water, keep less alcohol at home, and have a drink you enjoy that isn\'t alcohol ready.',
      app: 'set a weekly dry-day goal on the drinks habit.',
      src: [['NIAAA: Rethinking Drinking', 'https://rethinkingdrinking.niaaa.nih.gov/']] }
  ];
  const LEARN_GROUPS = [['build', 'Building habits'], ['vape', 'Quitting vaping'], ['drink', 'Drinking less']];

  /* ---------- dates ---------- */
  const RH = () => (S && isFinite(S.resetHour) ? S.resetHour : 4);
  const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dayKey = ts => keyOf(new Date(ts - RH() * 36e5));
  const today = () => dayKey(Date.now());
  function parseKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
  function addDays(k, n) { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); }
  const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / DAY);
  function dayStartTs(k) { const d = parseKey(k); d.setHours(RH(), 0, 0, 0); return d.getTime(); }
  const weekStart = k => addDays(k, -((parseKey(k).getDay() + 6) % 7));
  const fmtDate = (k, o = { month: 'short', day: 'numeric' }) => parseKey(k).toLocaleDateString(undefined, o);
  const fmtDay = k => fmtDate(k, { weekday: 'short', month: 'short', day: 'numeric' });
  function fmtRange(a, b) {
    if (a === b) return fmtDate(a);
    const A = parseKey(a), B = parseKey(b);
    return A.getMonth() === B.getMonth() ? `${fmtDate(a)}–${B.getDate()}` : `${fmtDate(a)} – ${fmtDate(b)}`;
  }
  const fmtTime = ts => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const fmtMin = m => new Date(2000, 0, 1, 0, Math.round(m)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const toHHMM = m => { const r = ((Math.round(m) % 1440) + 1440) % 1440; return `${pad(Math.floor(r / 60))}:${pad(r % 60)}`; };
  function hm(s) { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); }
  const nowMin = () => (Date.now() - dayStartTs(today())) / 6e4 + RH() * 60;
  const money = n => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function ago(ts) {
    const m = Math.floor((Date.now() - ts) / 6e4);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    return `${h} h ${m % 60} min ago`;
  }
  const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`; };

  /* ---------- state ---------- */
  const DEFAULTS = {
    v: 2, setupDone: false, news: 2,
    wake: '07:00', sleep: '23:00', resetHour: 4,
    reasons: [], pledge: '', stakes: '',
    partnerName: '', partnerPhone: '', rewardName: '', rewardCost: 0,
    habits: [], wins: [], ifThen: [], checkins: {}, stakesSeen: {}, timers: {},
    installDismissed: false, haptics: true,
    backup: { last: null, every: 7, snooze: 0 }
  };
  const fresh = () => clone(DEFAULTS);
  function normHabit(h) {
    const t = TPL[h.tpl] || {};
    const kind = h.kind || t.kind || 'build';
    const base = { id: uid(), tpl: kind === 'cut' ? 'cutOther' : kind === 'clock' ? 'work' : kind === 'spend' ? 'extras' : 'buildOther', kind, name: t.name || 'Habit', icon: t.icon || '⭐', archived: false, created: '', plans: [] };
    let extra;
    if (kind === 'cut') extra = { unit: t.unit || 'time', units: t.units || 'times', pace: !!t.pace, trig: t.trig || 'generic', money: clone(t.money || { kind: 'each', price: 0, tax: 0 }), free: t.free || 0, phase: 'plan', measureStart: null, baseline: 0, ts: [], tags: {} };
    else if (kind === 'clock') extra = { workdays: [1, 2, 3, 4, 5], days: {}, link: null };
    else if (kind === 'spend') extra = { cats: (t.cats || ['Other']).slice(), ents: [], baseline: 0 };
    else if (kind !== 'build') extra = { days: {} }; // a kind added by another file (sleep.js)
    else extra = { type: t.type || 'check', unit: t.unit || '', units: t.units || '', timer: !!t.timer, quick: t.quick || 1, swap: t.swap || '', swapAmt: t.swapAmt || 0, note: t.note || '', days: {} };
    const o = Object.assign(base, extra, h);
    o.kind = kind;
    if (!Array.isArray(o.plans)) o.plans = [];
    o.plans = o.plans.filter(p => p && p.start).sort(byStart);
    if (kind === 'cut') {
      if (!Array.isArray(o.ts)) o.ts = [];
      o.ts = o.ts.filter(x => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
      if (!isObj(o.tags)) o.tags = {};
      if (!isObj(o.money)) o.money = { kind: 'each', price: 0, tax: 0 };
    } else if (kind === 'spend') {
      if (!Array.isArray(o.ents)) o.ents = [];
      o.ents = o.ents.filter(e => e && isFinite(e.t) && isFinite(e.amt)).sort((a, b) => a.t - b.t);
      if (!Array.isArray(o.cats) || !o.cats.length) o.cats = ['Other'];
    } else {
      if (!isObj(o.days)) o.days = {};
      if (kind === 'clock' && !Array.isArray(o.workdays)) o.workdays = [1, 2, 3, 4, 5];
    }
    // Archived before v29, which didn't note the day: count it as archived from now.
    if (o.archived && !o.archivedAt) o.archivedAt = today();
    if (o.away) o.away = Array.isArray(o.away) ? o.away.filter(a => a && a.from && a.to) : [];
    if (!o.created) {
      const c = [];
      if (o.plans[0]) c.push(o.plans[0].start);
      if (o.measureStart) c.push(o.measureStart);
      if (kind === 'cut' && o.ts.length) c.push(dayKey(o.ts[0]));
      o.created = c.length ? c.sort()[0] : today();
    }
    return o;
  }
  function normalize(o) {
    const s = Object.assign(fresh(), o || {});
    ['reasons', 'wins', 'ifThen', 'habits'].forEach(k => { if (!Array.isArray(s[k])) s[k] = []; });
    ['checkins', 'stakesSeen', 'timers'].forEach(k => { if (!isObj(s[k])) s[k] = {}; });
    s.resetHour = clamp(Math.round(num(s.resetHour, 4)), 0, 6);
    s.backup = Object.assign({ last: null, every: 7, snooze: 0 }, isObj(s.backup) ? s.backup : {});
    s.haptics = s.haptics !== false;
    S = s;
    s.habits = s.habits.filter(isObj).map(normHabit);
    s.wins = s.wins.map(w => (typeof w === 'number' ? { t: w, h: '' } : w)).filter(w => w && isFinite(w.t));
    s.ifThen = s.ifThen.filter(x => x && x.when && x.action);
    s.v = 2;
    return s;
  }
  // Takes in data saved by another tab, or by a notification button (sw.js). Habits that are still there keep being the
  // same objects, because an open sheet or an Undo holds on to the habit it was opened for.
  function adopt(o) {
    const was = S, had = new Map(was.habits.map(h => [h.id, h])), now = normalize(o);
    now.habits = now.habits.map(h => {
      const old = had.get(h.id);
      if (!old || old.kind !== h.kind) return h;
      had.delete(h.id);
      Object.keys(old).forEach(k => delete old[k]);
      return Object.assign(old, h);
    });
    Object.keys(was).forEach(k => delete was[k]);
    S = Object.assign(was, now);
  }
  function migrateV1(o) {
    const s = { v: 2, setupDone: !!o.setupDone, news: o.setupDone ? 0 : 2 };
    ['wake', 'sleep', 'resetHour', 'reasons', 'pledge', 'stakes', 'partnerName', 'partnerPhone', 'rewardName', 'rewardCost', 'checkins', 'installDismissed']
      .forEach(k => { if (o[k] !== undefined) s[k] = o[k]; });
    s.habits = []; s.wins = []; s.ifThen = []; s.stakesSeen = {};
    if (o.setupDone) {
      s.habits.push({
        id: 'vape', tpl: 'vape', kind: 'cut', name: 'Vape', icon: '💨',
        money: { kind: 'pack', price: num(o.price, 24.99), tax: num(o.tax, 7), perWeek: num(o.perWeek, 2) },
        baseline: Math.round(num(o.baseline, 0)), phase: o.phase === 'measure' ? 'measure' : 'plan', measureStart: o.measureStart || null,
        plans: (Array.isArray(o.plans) ? o.plans : []).map(p => Object.assign({ target: 0 }, p)),
        ts: Array.isArray(o.puffs) ? o.puffs : [], tags: isObj(o.tags) ? o.tags : {}
      });
      s.wins = (Array.isArray(o.wins) ? o.wins : []).filter(t => typeof t === 'number').map(t => ({ t, h: 'vape' }));
      s.ifThen = (Array.isArray(o.ifThen) ? o.ifThen : []).map(x => Object.assign({ h: 'vape' }, x));
      Object.keys(isObj(o.stakesSeen) ? o.stakesSeen : {}).forEach(k => { s.stakesSeen['vape:' + k] = true; });
    }
    return normalize(s);
  }
  /* Data lives in IndexedDB through store.js, and boot() at the bottom loads it. Until then S is an empty
     placeholder and save() does nothing, so a slow start can never write over real data. */
  const DB = window.StepwiseDB;
  const MOVED = 'stepwise:movedToIDB', JKEY_OLD = 'stepwise:journal';
  let booted = false, persisted = null;
  S = normalize(fresh());
  function save() {
    if (!booted) return;
    DB.set('state', S);
    EXT.saved.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  }
  const lsJSON = k => { try { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } };
  const BUZZ = { tap: 12, done: 20, goal: [18, 70, 28], warn: [40, 60, 40], big: 30, alarm: [90, 60, 90] };
  function buzz(kind) {
    if (!S.haptics || !navigator.vibrate) return;
    try { navigator.vibrate(BUZZ[kind] || 12); } catch (e) { /* ignore */ }
  }

  /* ---------- habits ---------- */
  const H = id => S.habits.find(h => h.id === id) || null;
  const KORD = { cut: 0, clock: 1, spend: 2, build: 4 };
  const kord = k => (k in KORD ? KORD[k] : 3);
  const active = kind => S.habits.filter(h => !h.archived && (!kind || h.kind === kind)).sort((a, b) => kord(a.kind) - kord(b.kind));
  // Kinds of habit added by other files (sleep.js) through Stepwise.addKind. kx(h) is the kind's handlers, or null.
  const BASE = { cut: 1, clock: 1, spend: 1, build: 1 };
  const kx = h => (h && !BASE[h.kind] && EXT.kinds[h.kind]) || null;
  function kcall(h, fn, ...args) {
    const d = kx(h);
    if (!d || typeof d[fn] !== 'function') return null;
    try { return d[fn](h, ...args); } catch (e) { console.error(e); return null; }
  }
  function planFor(h, k) { let p = null; for (const q of h.plans) if (q.start <= k) p = q; return p; }
  const curPlan = h => h.plans[h.plans.length - 1] || null;
  const tplOf = h => TPL[h.tpl] || {};
  const isNicotine = h => tplOf(h).help === 'nicotine';
  const isAlcohol = h => tplOf(h).help === 'alcohol';
  const uWord = (h, n) => (n === 1 ? h.unit : h.units);
  const bUnit = (h, n) => (h.type === 'min' ? 'min' : n === 1 ? (h.unit || h.units) : h.units);
  const singular = w => String(w || '').trim().replace(/ies$/, 'y').replace(/(ss|sh|ch|x)es$/, '$1').replace(/s$/, '');

  /* ---------- cut habits: counts ---------- */
  let _cnt = new Map();
  const dirty = () => { _cnt = new Map(); };
  function counts(h) {
    let m = _cnt.get(h.id);
    if (!m) { m = {}; for (const t of h.ts) { const k = dayKey(t); m[k] = (m[k] || 0) + 1; } _cnt.set(h.id, m); }
    return m;
  }
  const countOn = (h, k) => counts(h)[k] || 0;
  const lastTs = h => (h.ts.length ? h.ts[h.ts.length - 1] : null);

  /* ---------- cut habits: the step-down schedule ---------- */
  const _sc = new Map();
  function sched(p) {
    const key = JSON.stringify([p.start, p.level, p.target, p.mode, p.quitDate, p.every, p.amount, p.percent, p.holds, p.next, p.mode === 'adapt' ? today() : '']);
    let r = _sc.get(key);
    if (!r) { if (_sc.size > 300) _sc.clear(); r = buildSchedule(p); _sc.set(key, r); }
    return r;
  }
  function buildSchedule(p) {
    // Sober days have no steps: the plan is already where it's going.
    if (p.mode === 'days') return { segs: [], quitIdx: 0, n: 7, T: p.level };
    // A limit that adapts: what comes next is an estimate, because it only drops after a good week.
    if (p.mode === 'adapt') return R.project(p.level, p.target, Math.max(daysBetween(p.start, p.next), daysBetween(p.start, today()) + 1), p.quitDate ? daysBetween(p.start, p.quitDate) : null, p.last);
    const n = Math.max(1, Math.round(num(p.every, 7)));
    const B = Math.max(1, Math.round(num(p.level, 1)));
    const T = clamp(Math.round(num(p.target, 0)), 0, B - 1);
    const levels = [], lens = [];
    if (p.mode === 'date') {
      const total = Math.max(1, daysBetween(p.start, p.quitDate || addDays(p.start, 28)));
      const want = Math.ceil(total / n);
      const N = Math.max(1, Math.min(want, B - T - 1 || 1));
      for (let k = 0; k < N; k++) {
        levels.push(Math.max(T + 1, T + Math.round((B - T) * (N - k) / (N + 1))));
        if (N === want) lens.push(k < N - 1 ? n : total - n * (N - 1));
        else lens.push(Math.floor((k + 1) * total / N) - Math.floor(k * total / N));
      }
    } else if (p.mode === 'amount') {
      const X = Math.max(1, Math.round(num(p.amount, 10)));
      for (let k = 0; k < 500; k++) { const L = B - X * (k + 1); if (L <= T) break; levels.push(L); lens.push(n); }
    } else {
      const r = clamp(num(p.percent, 20) / 100, 0.01, 0.9);
      let prev = B;
      for (let k = 0; k < 500; k++) {
        const L = Math.min(prev - 1, Math.round(B * Math.pow(1 - r, k + 1)));
        if (T > 0 ? L <= T : L < 3) break;
        levels.push(L); lens.push(n); prev = L;
      }
    }
    const holds = Array.isArray(p.holds) ? p.holds : [];
    const segs = [];
    let at = 0;
    levels.forEach((L, k) => {
      const len = lens[k] + holds.filter(x => x === k).length * n;
      segs.push({ k, start: at, end: at + len, limit: L });
      at += len;
    });
    return { segs, quitIdx: at, n, T };
  }
  const quitKey = p => addDays(p.start, sched(p).quitIdx);
  function limitFor(h, k) {
    const p = planFor(h, k);
    if (!p) return null;
    if (p.mode === 'adapt') return p.quitDate && k >= p.quitDate ? 0 : p.level;
    if (p.mode === 'days') return drinkDay(h, k) ? p.level : 0;
    const sc = sched(p), i = daysBetween(p.start, k);
    if (i >= sc.quitIdx) return sc.T;
    const seg = sc.segs.find(s => i >= s.start && i < s.end);
    return seg ? seg.limit : p.level;
  }
  function stepInfo(h, k) {
    const p = planFor(h, k);
    if (!p) return null;
    const sc = sched(p), i = daysBetween(p.start, k);
    if (i >= sc.quitIdx) return { p, sc, i, quit: true, idx: sc.segs.length };
    const idx = sc.segs.findIndex(s => i >= s.start && i < s.end);
    const seg = sc.segs[idx], next = sc.segs[idx + 1];
    return { p, sc, i, idx, seg, quit: false, daysLeft: seg.end - i, nextLimit: next ? next.limit : sc.T, nextKey: addDays(p.start, seg.end) };
  }
  /* ---------- cut habits: limits that adapt, the second line, drinking days (rules in limits.js) ---------- */
  const R = window.StepwiseLimits;
  const dowOf = k => parseKey(k).getDay();
  const drankBefore = (h, k) => [1, 2].filter(i => countOn(h, addDays(k, -i)) > 0).length; // on a Sunday: Friday and Saturday
  // Once that Sunday is over it keeps the plan it had, even if Friday or Saturday is corrected later.
  const drinkDay = (h, k) => R.drinkDay(dowOf(k), dowOf(k) === 0 && isObj(h.swaps) && h.swaps[k], k < today() ? 0 : drankBefore(h, k));
  const riskOf = d => (d.daysOk ? false : R.drinkRisk({ often: d.dqOften, most: d.dqMost, ill: d.dqIll }));
  const downTo = p => R.nextDown(p.level, p.target, p.last);
  const atLast = p => !(p.target > 0) && downTo(p) >= p.level; // as low as it goes before stopping
  // Where an adapting plan is headed, in a few words.
  const aimText = p => (p.quitDate ? `Quit day: ${fmtDay(p.quitDate)}` : p.target >= p.level ? `At your goal: ${p.target}/day` : atLast(p) ? (p.last ? 'As low as it goes. Next: days with none' : 'Next: pick your quit day') : `${p.target ? 'Goal' : 'Quit'} ${aboutDay(quitKey(p))} at this pace`);
  const soberPlan = (h, k) => { const p = planFor(h, k); return !!p && p.mode === 'days'; };
  // A limit of 0 means quit, except on a sober day.
  const quitOn = (h, k) => limitFor(h, k) === 0 && !soberPlan(h, k);
  // One day: within the limit, caught (over, but stopped by the second line) or over. Plans made before v30 have no line.
  function cutDay(h, k) {
    const L = limitFor(h, k), c = countOn(h, k), p = planFor(h, k), line = p && p.line && L > 0 ? R.line(L) : null;
    return { k, L, c, line, ok: L != null && c <= L, caught: line != null && c > L && c <= line };
  }
  const adapts = h => { const p = curPlan(h); return !!p && p.mode === 'adapt' && limitFor(h, today()) > 0; };
  const loggedDay = (h, k) => countOn(h, k) > 0 || !!(isObj(h.none) && h.none[k]);
  function judgeWeek(h) {
    const t = today(), limit = limitFor(h, t), days = [];
    for (let i = R.DAYS; i > 0; i--) { const k = addDays(t, -i); days.push({ c: countOn(h, k), L: k < h.created ? null : limitFor(h, k), known: !awayOn(h, k) && loggedDay(h, k) }); }
    return R.judge(days, { limit, top: num(h.baseline) || num(h.plans[0] && h.plans[0].level), target: num(curPlan(h).target), last: isAlcohol(h) ? 1 : undefined });
  }
  // Every change is a new plan from today, so past days keep the limit they had.
  function setLimit(h, to, why, r = {}) {
    const old = curPlan(h), e = num(old.eases);
    pushPlan(h, {
      mode: 'adapt', level: to, target: num(old.target), quitDate: '', every: R.DAYS, amount: 1, percent: 10, holds: [], line: isNicotine(h), last: isAlcohol(h) ? 1 : undefined,
      next: addDays(today(), why === 'start' ? 0 : R.DAYS), why, was: limitFor(h, today()), over: r.over || 0, good: r.good || 0, avg: r.avg || 0,
      eases: why === 'ease' ? e + 1 : why === 'undo' ? Math.max(0, e - (old.why === 'ease' ? 1 : 0)) : 0
    });
    h.adapts = true; save();
  }
  // Runs before each draw: it only acts once a week per habit, on finished days. Vaping starts adapting with v30.
  function adaptAll() {
    active('cut').forEach(h => {
      const p = curPlan(h), t = today();
      if (h.phase === 'measure' || !p || !(limitFor(h, t) > 0) || p.start > t || (p.mode === 'adapt' && p.quitDate)) return; // a quit day is picked: nothing moves until then
      const first = p.mode !== 'adapt';
      if (first ? !isNicotine(h) || h.adapts : t < p.next) return;
      const r = judgeWeek(h);
      if (r.act === 'drop' && countOn(h, t) > r.to) r.act = ''; // never puts today over: it drops tomorrow
      if (r.act) setLimit(h, r.to, r.act, r); else if (first) setLimit(h, limitFor(h, t), 'start', r);
    });
  }
  const aboutDay = k => { const d = parseKey(k), n = d.getDate(); return `around ${n <= 10 ? 'early ' : n <= 20 ? 'mid-' : 'late '}${d.toLocaleDateString('en-US', { month: 'long' })}`; };
  const canSunday = h => { const t = today(); return soberPlan(h, t) && dowOf(t) === 0 && nowMin() < 720 && !drinkDay(h, t) && drankBefore(h, t) < R.MOST; };

  const cutPlanOf = (d, start) => d.mode === 'days' ? { start, mode: 'days', level: clamp(Math.round(num(d.max, 3)), 1, 3), target: 0, every: 7, amount: 1, percent: 20, holds: [] }
    : d.mode === 'adapt' ? {
      start, mode: 'adapt', level: Math.round(num(d.level, 1)), target: d.goal === 'cut' ? Math.round(num(d.target, 0)) : 0, quitDate: d.goal === 'quit' && num(d.level) <= R.LAST && d.quitOn > start ? d.quitOn : '',
      every: R.DAYS, amount: 1, percent: 10, holds: [], line: tplOf(d).help === 'nicotine', last: tplOf(d).help === 'alcohol' ? 1 : undefined, next: addDays(start, R.DAYS), why: 'plan', eases: 0
    } : ({
    line: tplOf(d).help === 'nicotine', start,
    // After a risky answer the first step is the real amount, not one below it.
    level: Math.round(num(d.level, 1)) + (d.askNow && d.mode === 'amount' ? Math.round(num(d.amount, 1)) : 0), target: d.goal === 'cut' ? Math.round(num(d.target, 0)) : 0, mode: d.mode, quitDate: d.quitDate,
    every: Math.round(num(d.every, 7)), amount: Math.round(num(d.amount, 1)), percent: num(d.percent, 20), holds: []
  });

  /* ---------- pacing (scheduled reduction) ---------- */
  function wakeWindow() {
    const reset = RH() * 60;
    const w = (hm(S.wake) - reset + 1440) % 1440;
    let s = (hm(S.sleep) - reset + 1440) % 1440;
    if (s <= w) s += 1440;
    return { w, s };
  }
  function dayFrac() {
    const { w, s } = wakeWindow();
    const m = (Date.now() - dayStartTs(today())) / 6e4;
    return clamp((m - w) / (s - w), 0, 1);
  }
  function pace(L, c) {
    const { w, s } = wakeWindow();
    const buf = Math.max(2, Math.ceil(L * 0.05));
    const allowed = Math.min(L, Math.floor(L * dayFrac()) + buf);
    let next = null;
    if (c >= allowed && c < L) next = dayStartTs(today()) + (w + ((c + 1 - buf) / L) * (s - w)) * 6e4;
    return { allowed, next };
  }

  /* ---------- time in the archive ---------- */
  // Nothing is logged while a habit is archived, so those days are neither a success nor a miss. h.away lists the
  // spans, { from: the day it was archived, to: the day it came back }, and h.archivedAt is set while it's there.
  const awayOn = (h, k) => !!(h.archived && h.archivedAt && k >= h.archivedAt) || (h.away || []).some(a => k >= a.from && k < a.to);
  const awayIn = (h, ws, from) => [0, 1, 2, 3, 4, 5, 6].filter(i => { const d = addDays(ws, i); return d >= from && awayOn(h, d) && !loggedOn(h, d); }).length;
  const loggedOn = (h, k) => (h.kind === 'cut' ? countOn(h, k) > 0 : h.kind === 'spend' ? h.ents.some(e => dayKey(e.t) === k) : !!(h.days && h.days[k]));

  /* ---------- cut habits: money + streaks ---------- */
  function perUnit(h) {
    const m = h.money || {}, tax = 1 + num(m.tax) / 100;
    if (m.kind === 'pack') return h.baseline > 0 ? num(m.price) * tax * num(m.perWeek) / 7 / h.baseline : 0;
    return num(m.price) * tax;
  }
  function weeklySpend(h) {
    const m = h.money || {};
    if (m.kind === 'pack') return num(m.price) * (1 + num(m.tax) / 100) * num(m.perWeek);
    return perUnit(h) * num(h.baseline) * 7;
  }
  function savings(h) {
    const first = h.plans[0] && h.plans[0].start, t = today(), pu = perUnit(h);
    let avoided = 0;
    if (first && first <= t && h.baseline > 0) {
      for (let k = first; k < t; k = addDays(k, 1)) if (!awayOn(h, k)) avoided += h.baseline - countOn(h, k);
      if (h.pace) avoided += Math.max(0, h.baseline * dayFrac() - countOn(h, t));
    }
    return { avoided: Math.round(avoided), money: avoided * pu };
  }
  const totalSaved = () => active('cut').reduce((a, h) => a + Math.max(0, savings(h).money), 0) + active('spend').reduce((a, h) => a + Math.max(0, spendSavings(h)), 0);
  function dayResults(h) {
    const out = [], first = h.plans[0] && h.plans[0].start, t = today();
    if (!first) return out;
    for (let k = first; k < t; k = addDays(k, 1)) { if (awayOn(h, k)) continue; out.push(cutDay(h, k)); }
    return out;
  }
  function cutStreak(h) {
    const r = dayResults(h);
    let run = 0, best = 0;
    for (const d of r) { if (d.ok) { run++; best = Math.max(best, run); } else if (!d.caught) run = 0; } // a caught day pauses it
    return { cur: run, best, ok: r.filter(d => d.ok).length, total: r.length };
  }
  function freeDaysThisWeek(h) {
    const t = today();
    let n = 0;
    for (let k = weekStart(t); k < t; k = addDays(k, 1)) if (k >= h.created && !awayOn(h, k) && countOn(h, k) === 0) n++;
    return n;
  }
  const freeWord = h => (isAlcohol(h) ? 'dry days' : 'days with none');
  function quitSince(h) {
    const p = curPlan(h), qs = p ? dayStartTs(quitKey(p)) : Date.now(), lp = lastTs(h);
    // Time in the archive doesn't count as time free: it starts again on the day the habit came back.
    const back = (h.away || []).reduce((m, a) => Math.max(m, dayStartTs(a.to)), 0);
    return Math.max(back, lp != null && lp > qs - DAY ? lp : qs);
  }

  /* ---------- clock habit (work) ---------- */
  function cutoffFor(h, k) {
    const p = planFor(h, k);
    if (!p) return 18 * 60;
    const steps = p.step > 0 ? Math.floor(daysBetween(p.start, k) / Math.max(1, p.every)) : 0;
    return Math.max(p.to, p.from - p.step * steps);
  }
  const isWorkday = (h, k) => h.workdays.includes(parseKey(k).getDay());
  function outMin(h, k) { const e = h.days[k]; if (!e || !e.out) return null; return Math.round((e.out - dayStartTs(k)) / 6e4) + RH() * 60; }
  function clockStatus(h, k) {
    if (k < h.created) return 'pre';
    const m = outMin(h, k);
    if (!isWorkday(h, k)) return m == null ? 'off' : 'worked';
    if (m == null) return k < today() ? 'none' : 'open';
    return m <= cutoffFor(h, k) ? 'ok' : 'late';
  }
  const clockHit = s => s === 'ok' || s === 'off';
  function clockStats(h) {
    const t = today();
    let wd = 0, ok = 0, sum = 0, n = 0;
    for (let i = 1; i <= 14; i++) {
      const k = addDays(t, -i);
      if (k < h.created) break;
      if (awayOn(h, k)) continue;
      const s = clockStatus(h, k);
      if (isWorkday(h, k)) { wd++; if (s === 'ok') ok++; }
      const m = outMin(h, k);
      if (m != null && isWorkday(h, k)) { sum += m; n++; }
    }
    let run = clockHit(clockStatus(h, t)) && clockStatus(h, t) !== 'off' ? 1 : 0;
    for (let k = addDays(t, -1); k >= h.created; k = addDays(k, -1)) { if (awayOn(h, k)) continue; if (clockHit(clockStatus(h, k))) run++; else break; }
    return { wd, ok, avg: n ? sum / n : null, run };
  }

  /* ---------- build habits ---------- */
  function goalFor(h, k) {
    const p = planFor(h, k);
    if (!p) return null;
    const steps = p.step > 0 ? Math.floor(daysBetween(p.start, k) / Math.max(1, p.every)) : 0;
    const v = p.step > 0 ? Math.min(p.to, p.from + p.step * steps) : p.from;
    return p.grow === 'days' ? { goal: Math.max(1, Math.round(num(p.goal, 1))), perWeek: clamp(v, 1, 7) } : { goal: Math.max(1, v), perWeek: clamp(p.perWeek || 7, 1, 7) };
  }
  const valOn = (h, k) => num(h.days[k], 0);
  // A day's goal is met, or (planner.js) a week plan block of it that day is done: short versions count in full.
  function hitOn(h, k) {
    const g = goalFor(h, k);
    if (!g) return false;
    if (valOn(h, k) >= g.goal) return true;
    if (!EXT.plan.length || valOn(h, k) <= 0) return false;
    const r = planOn(h, k);
    return !!(r && r.due && r.done);
  }
  function weekInfo(h, k) {
    const ws = weekStart(k), t = today(), g = goalFor(h, k) || goalFor(h, addDays(ws, 6)) || { perWeek: 7, goal: 1 };
    const start = h.plans[0] ? h.plans[0].start : ws;
    const avail = 7 - clamp(daysBetween(ws, start), 0, 7);
    // Blocks let go in a week plan (planner.js) come off that week's target. off: there was nothing left to do.
    let less = 0;
    for (const f of EXT.less) { try { less += Math.max(0, Number(f(h, ws)) || 0); } catch (e) { /* ignore */ } }
    const away = h.away ? awayIn(h, ws, start) : 0;
    const target = Math.max(0, Math.min(g.perWeek, avail - away) - less);
    const days = [];
    let hits = 0, open = 0;
    for (let i = 0; i < 7; i++) {
      const d = addDays(ws, i), hit = d <= t && hitOn(h, d);
      if (hit) hits++;
      if (d >= t && d >= start && !hit) open++;
      days.push({ k: d, hit, v: d <= t ? valOn(h, d) : 0, fut: d > t, today: d === t, pre: d < start });
    }
    const left = Math.max(0, target - hits);
    return { hits, perWeek: target, full: g.perWeek, on: target > 0 && hits >= target, off: target === 0 && less + away > 0, days, left, reachable: left <= open };
  }
  function buildStreak(h) {
    const t = today(), start = h.plans[0] ? h.plans[0].start : t, g = goalFor(h, t);
    if (!g) return { n: 0, unit: 'day' };
    if (g.perWeek >= 7) {
      let n = hitOn(h, t) ? 1 : 0, miss = 0;
      for (let k = addDays(t, -1); k >= start; k = addDays(k, -1)) {
        if (hitOn(h, k)) { n++; miss = 0; } else if (letGo(h, k)) continue; else if (++miss >= 2) break;
      }
      return { n, unit: 'day' };
    }
    let n = weekInfo(h, t).on ? 1 : 0;
    for (let ws = addDays(weekStart(t), -7); ws >= weekStart(start); ws = addDays(ws, -7)) {
      const w = weekInfo(h, ws);
      if (w.off) continue; // everything let go that week: it neither adds nor breaks
      if (w.on) n++; else break;
    }
    return { n, unit: 'week' };
  }
  const streakText = s => (s.n ? `${plural(s.n, s.unit)} streak` : 'No streak yet');
  function missedYesterday(h) {
    const t = today(), y = addDays(t, -1), g = goalFor(h, t);
    return !!g && g.perWeek >= 7 && h.plans[0] && h.plans[0].start <= y && !hitOn(h, y) && !letGo(h, y) && !hitOn(h, t);
  }
  function addVal(h, k, d) {
    const v = Math.max(0, valOn(h, k) + d);
    if (v > 0) h.days[k] = v; else delete h.days[k];
  }
  function amtText(h, v) {
    if (h.type === 'check') return v >= 1 ? 'Done' : 'Not yet';
    return `${v} ${bUnit(h, v)}`;
  }

  /* ---------- spend habits (weekly money budget) ---------- */
  const cash = n => (n == null ? '—' : Math.abs(n - Math.round(n)) < 0.005 ? (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString() : money(n));
  function budgetFor(h, k) {
    const p = planFor(h, k);
    if (!p) return null;
    const steps = p.step > 0 ? Math.floor(daysBetween(p.start, k) / Math.max(1, p.every)) : 0;
    return Math.max(p.to, p.from - p.step * steps);
  }
  function spentOn(h, a, b) {
    let sum = 0;
    for (const e of h.ents) { const k = dayKey(e.t); if (k >= a && k <= (b || a)) sum += e.amt; }
    return Math.round(sum * 100) / 100;
  }
  function spendWeek(h, k) {
    const ws = weekStart(k), start = h.plans[0] ? h.plans[0].start : ws;
    const b = budgetFor(h, ws < start ? start : ws);
    const avail = 7 - clamp(daysBetween(ws, start), 0, 7);
    const away = h.away ? awayIn(h, ws, start) : 0;
    const budget = b == null ? null : Math.round(b * (avail - away) / 7 * 100) / 100;
    const spent = spentOn(h, ws, addDays(ws, 6));
    return { ws, budget, spent, left: budget == null ? 0 : budget - spent, on: budget != null && spent <= budget, partial: avail - away < 7 };
  }
  function spendSavings(h) {
    const first = h.plans[0] && h.plans[0].start, t = today();
    if (!first || first >= t || !(h.baseline > 0)) return 0;
    let days = 0, spent = 0;
    for (let k = first; k < t; k = addDays(k, 1)) if (!awayOn(h, k)) days++;
    for (const e of h.ents) { const k = dayKey(e.t); if (k >= first && k < t && !awayOn(h, k)) spent += e.amt; }
    return h.baseline / 7 * days - spent;
  }
  const weekAway = (h, ws) => [0, 1, 2, 3, 4, 5, 6].every(i => awayOn(h, addDays(ws, i)));
  function spendStats(h) {
    const t = today(), start = h.plans[0] ? h.plans[0].start : t, cur = weekStart(t);
    let ok = 0, total = 0, run = 0, sum = 0, n = 0;
    for (let ws = weekStart(start); ws < cur; ws = addDays(ws, 7)) { if (weekAway(h, ws)) continue; const w = spendWeek(h, ws); total++; if (w.on) { ok++; run++; } else run = 0; }
    for (let i = 1; i <= 4; i++) { const ws = addDays(cur, -7 * i); if (ws < weekStart(start)) break; if (weekAway(h, ws)) continue; sum += spendWeek(h, ws).spent; n++; }
    return { ok, total, run, avg: n ? sum / n : null };
  }

  /* ---------- weekly summaries and suggestions (used by the weekly review) ---------- */
  function weekSummary(h, ws) {
    const t = today(), days = [];
    for (let i = 0; i < 7; i++) { const d = addDays(ws, i); if (d <= t && d >= h.created && !awayOn(h, d)) days.push(d); }
    if (!days.length) return null;
    if (!BASE[h.kind]) return kcall(h, 'week', ws, days);
    if (h.kind === 'cut') {
      if (h.phase === 'measure') {
        const tot = days.reduce((a, d) => a + countOn(h, d), 0);
        return { status: 'none', text: `Counting your normal amount · about ${Math.round(tot / days.length)} a day` };
      }
      const rows = days.map(d => cutDay(h, d)).filter(r => r.L != null), caught = rows.filter(r => r.caught).length;
      if (!rows.length) return null;
      const under = rows.filter(r => r.c <= r.L).length, sum = rows.reduce((a, r) => a + r.c, 0), avg = Math.round(sum / rows.length);
      const over = rows.length - under - caught, status = under === rows.length ? 'good' : over <= 2 ? 'ok' : 'bad';
      if (days.some(d => soberPlan(h, d))) return { status, hits: under, target: rows.length, over, text: `${under} of ${rows.length} days on plan · ${plural(sum, h.unit)}` };
      if (rows.every(r => r.L === 0)) return { status, hits: under, target: rows.length, over: rows.length - under, text: sum ? `${plural(sum, 'slip')} this week` : 'None all week' };
      return { status, hits: under, target: rows.length, over, text: `${under} of ${rows.length} days under your limit${caught ? `, ${caught} caught` : ''} · about ${avg} ${uWord(h, avg)} a day` };
    }
    if (h.kind === 'clock') {
      const wd = days.filter(d => isWorkday(h, d));
      const ok = wd.filter(d => clockStatus(h, d) === 'ok').length, late = wd.filter(d => clockStatus(h, d) === 'late').length;
      const worked = days.filter(d => clockStatus(h, d) === 'worked').length;
      if (!wd.length && !worked) return { status: 'good', text: 'No work days this week' };
      return { status: !late && !worked && ok === wd.length ? 'good' : late + worked <= 1 ? 'ok' : 'bad', hits: ok, target: wd.length, over: late + worked,
        text: `On time ${ok} of ${wd.length} work days${worked ? ` · worked ${plural(worked, 'day')} off` : ''}` };
    }
    if (h.kind === 'spend') {
      const w = spendWeek(h, ws);
      if (w.budget == null) return null;
      return { status: w.on ? 'good' : w.spent <= w.budget * 1.15 ? 'ok' : 'bad', over: w.on ? 0 : 1, text: `${cash(w.spent)} of ${cash(w.budget)} budget` };
    }
    const end = addDays(ws, 6) < t ? addDays(ws, 6) : t, g = goalFor(h, end);
    if (!g) return null;
    const w = weekInfo(h, ws);
    if (!w.perWeek) return null;
    const open = addDays(ws, 6) > t, need = open ? Math.min(w.perWeek, days.length) : w.perWeek;
    return { status: w.hits >= need ? 'good' : w.hits >= need - 1 ? 'ok' : 'bad', hits: w.hits, target: w.perWeek,
      text: `${w.hits} of ${w.perWeek} days${open ? ' so far' : ''}${h.type !== 'check' ? ` · goal ${g.goal} ${bUnit(h, g.goal)} a day` : ''}` };
  }
  function suggestFor(h, ws) {
    const cur = weekSummary(h, ws), prev = weekSummary(h, addDays(ws, -7));
    if (!cur) return null;
    if (!BASE[h.kind]) return kcall(h, 'suggest', ws, cur, prev);
    if (h.kind === 'build') {
      const p = curPlan(h), g = goalFor(h, today());
      if (!p || !g) return null;
      const check = h.type === 'check' || p.grow === 'days', now = check ? g.perWeek : g.goal, growing = p.step > 0 && now < p.to;
      const word = v => (check ? `${plural(v, 'day')} a week` : `${v} ${bUnit(h, v)} a day`);
      if (cur.status === 'good' && prev && prev.status === 'good' && !growing) {
        const next = check ? Math.min(7, now + 1) : h.type === 'min' ? now + 5 : now + 1;
        if (next > now) return { h: h.id, tone: 'up', text: `${h.name}: two weeks on target. Ready to raise it to ${word(next)}?`, label: 'Raise it', value: next };
      }
      if (cur.status === 'bad' && prev && prev.status === 'bad') {
        const next = check ? Math.max(1, now - 1) : h.type === 'min' ? Math.max(5, now - 5) : Math.max(1, now - 1);
        if (next < now) return { h: h.id, tone: 'down', text: `${h.name} has been hard two weeks running. Make it easier for now: ${word(next)}? A goal you hit beats one you skip.`, label: 'Make it easier', value: next };
      }
      return null;
    }
    if (cur.status !== 'bad') return null;
    if (h.kind === 'cut') return { h: h.id, tone: 'warn', text: `${h.name} ${soberPlan(h, today()) ? 'went off plan' : 'went over your limit'} ${plural(cur.over, 'day')}. ${soberPlan(h, today()) ? 'Think about which day was hardest, and make an if-then plan for it.' : adapts(h) ? "If it stays this hard, the limit eases off by itself, up to where you started. An if-then plan for your top trigger can help too." : 'Think about holding this step, or add an if-then plan for your top trigger.'}`, label: `Open ${h.name}`, open: true };
    if (h.kind === 'spend') return { h: h.id, tone: 'warn', text: `${h.name} went over budget. See where it went and pick one thing to skip next week.`, label: `Open ${h.name}`, open: true };
    if (h.kind === 'clock') return { h: h.id, tone: 'warn', text: `You worked late ${plural(cur.over, 'time')}. A boundary plan can help you stop on time.`, label: 'Make a boundary plan', tool: 'boundary-plan' };
    return null;
  }
  // fixed: the goal stays at this value instead of growing on its own (the week plan sets it, planner.js).
  // days: value is days a week for any habit (planner.js), keeping its daily amount and how that grows.
  function setGoal(h, value, fixed, days) {
    if (!h || h.kind !== 'build') return;
    const d = draftFromHabit(h);
    if (h.type === 'check') { d.from = clamp(Math.round(value), 1, 7); d.grow = !!(d.grow && num(d.to) > d.from); }
    else if (days && d.growBy !== 'days') d.perWeek = clamp(Math.round(value), 1, 7);
    else if (d.growBy === 'days') { d.perWeek = clamp(Math.round(value), 1, 7); d.grow = !!(d.grow && num(d.daysTo) > d.perWeek); }
    else { d.from = Math.max(1, Math.round(value)); d.grow = !!(d.grow && num(d.to) > d.from); }
    if (fixed) d.grow = false;
    commitDraft(h, d);
  }

  /* ---------- timers ---------- */
  const timerOn = h => S.timers[h.id] || 0;
  function stopTimer(h) {
    const s = S.timers[h.id];
    if (!s) return 0;
    delete S.timers[h.id];
    const mins = clamp(Math.round((Date.now() - s) / 6e4), 1, 240);
    addVal(h, dayKey(s), mins);
    save();
    return mins;
  }

  /* ---------- misc ---------- */
  const winsOn = k => S.wins.filter(w => dayKey(w.t) === k).length;
  const winsFor = h => S.wins.filter(w => w.h === h.id).length;
  const ifThenFor = h => S.ifThen.filter(x => x.h === h.id);
  function trackStart() {
    const c = S.habits.map(h => h.created).filter(Boolean).sort();
    return c[0] || today();
  }

  /* ---------- small UI helpers ---------- */
  const C = 2 * Math.PI * 46;
  function ringSVG(pct, color, id) {
    return `<svg class="ring"${id ? ` id="${id}"` : ''} viewBox="0 0 100 100" aria-hidden="true"><circle class="track" cx="50" cy="50" r="46"/><circle class="prog" cx="50" cy="50" r="46" style="stroke:${color};stroke-dasharray:${(clamp(pct, 0, 1) * C).toFixed(1)} ${C.toFixed(1)};opacity:${pct > 0 ? 1 : 0}"/></svg>`;
  }
  const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isTyping = () => { const a = document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName); };
  const modalOpen = () => $('#modal-root').classList.contains('open');
  let toastFn = null;
  function toast(msg, label, fn) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>${label ? `<button data-act="toastAct">${esc(label)}</button>` : ''}`;
    toastFn = label ? fn : null;
    t.classList.toggle('act', !!label);
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(() => { t.classList.remove('show', 'act'); toastFn = null; }, label ? 4000 : 2400);
  }
  function smsLink(numStr, body) {
    const n = String(numStr || '').replace(/[^\d+]/g, '');
    return `sms:${n}${isIOS() ? '&' : '?'}body=${encodeURIComponent(body)}`;
  }
  // True when the phone asks for reduced motion: then nothing slides, fades or pops.
  const calm = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  let modalShut = 0;
  function modal(html) {
    const root = $('#modal-root');
    clearTimeout(modalShut); root.classList.remove('closing');
    root.innerHTML = `<div class="backdrop" data-act="closeModal" aria-hidden="true"></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
    root.classList.add('open');
    syncBack();
    return root;
  }
  function closeModal() {
    const r = $('#modal-root');
    clearTimeout(modalShut);
    syncBack();
    if (!r.classList.contains('open') || calm()) { r.classList.remove('open', 'closing'); r.innerHTML = ''; return; }
    r.classList.remove('open'); r.classList.add('closing'); // the sheet slides down, then it's gone
    modalShut = setTimeout(() => { r.classList.remove('closing'); r.innerHTML = ''; }, 220);
  }
  function confirmModal(title, bodyHTML, okLabel, onOk, danger) {
    modal(`<h2>${esc(title)}</h2><div class="muted">${bodyHTML}</div>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary${danger ? ' danger-btn' : ''}" id="cm-ok">${esc(okLabel)}</button></div>`);
    $('#cm-ok').onclick = () => { closeModal(); onOk(); };
  }
  function numberModal(title, sub, def, onOk) {
    modal(`<h2>${esc(title)}</h2><p class="muted small">${sub}</p>
      <input id="nm" type="number" inputmode="numeric" min="0" value="${def}">
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="nm-ok">Save</button></div>`);
    const inp = $('#nm');
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
    const go = () => { const v = Math.round(num(inp.value, -1)); if (v < 0) return toast('Enter a number'); closeModal(); onOk(v); };
    $('#nm-ok').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  function timeModal(title, sub, def, onSave, clearLabel, onClear) {
    modal(`<h2>${esc(title)}</h2><p class="muted small">${sub}</p><input id="tm-in" type="time" value="${esc(def)}">
      <div class="setup-nav">${onClear ? `<button class="ghost" id="tm-clear">${esc(clearLabel)}</button>` : '<button class="ghost" data-act="closeModal">Cancel</button>'}<button class="primary" id="tm-ok">Save</button></div>`);
    $('#tm-ok').onclick = () => { const v = $('#tm-in').value; if (!v) return toast('Pick a time'); closeModal(); onSave(hm(v)); };
    if (onClear) $('#tm-clear').onclick = () => { closeModal(); onClear(); };
  }
  const segHTML = (f, cur, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(cur) === String(v) ? 'on' : ''}" data-act="dset" data-f="${f}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const optsHTML = (vals, cur, label) => vals.map(n => `<option value="${n}" ${+cur === n ? 'selected' : ''}>${label ? label(n) : n}</option>`).join('');
  const evLabel = n => (n === 1 ? 'Every day' : n === 7 ? 'Every week' : n === 14 ? 'Every 2 weeks' : n === 21 ? 'Every 3 weeks' : n === 28 ? 'Every 4 weeks' : `Every ${n} days`);
  const WD = [[1, 'M'], [2, 'T'], [3, 'W'], [4, 'T'], [5, 'F'], [6, 'S'], [0, 'S']];
  const WDN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /* ---------- UI state ---------- */
  let view = 'today';
  let curH = null;
  let draft = null;
  let setup = { step: 0, picks: [], drafts: [] };
  let tagFor = null;
  let tagMsg = null;
  let sos = null;
  let urge = { h: null, sw: [] };
  let installEvt = null;
  let lastTap = 0;

  /* ---------- plan drafts (add habit / change plan / setup) ---------- */
  function newDraft(tid, ctx) {
    const t = TPL[tid], d = { tpl: tid, kind: t.kind, ctx, name: t.name, icon: t.icon, measure: false };
    if (t.kind === 'cut') {
      const pd = t.plan || {};
      Object.assign(d, {
        unit: t.unit, units: t.units, money: clone(t.money), free: t.free || 0, level: '', max: 3,
        goal: pd.goal || 'quit', target: pd.target || 1, mode: pd.mode || 'date', quitDate: addDays(today(), 28),
        every: pd.every || 3, amount: pd.amount || 1, amountSet: !!pd.amount, percent: 20
      });
    } else if (t.kind === 'spend') {
      Object.assign(d, { level: '', from: '', fromSet: false, lower: true, to: '', step: 10, every: 14 });
    } else if (t.kind === 'clock') {
      Object.assign(d, { cutoff: '18:00', earlier: false, to: '17:30', step: 15, every: 7, workdays: [1, 2, 3, 4, 5] });
    } else if (!BASE[t.kind]) {
      const x = EXT.kinds[t.kind];
      if (x && x.draft) x.draft(d, t);
    } else {
      const check = t.type === 'check';
      Object.assign(d, {
        type: t.type, unit: t.unit || '', units: t.units || '', from: t.from, perWeek: t.perWeek || 7,
        to: t.to > t.from ? t.to : check ? Math.min(7, t.from + 1) : t.from * 2,
        step: t.step || (t.type === 'min' ? 5 : 1), every: t.every || 14, grow: t.growBy === 'days' ? t.daysTo > (t.perWeek || 7) : t.to > t.from, growBy: t.growBy || 'goal', daysTo: t.daysTo || Math.min(7, (t.perWeek || 7) + 1), timer: !!t.timer, quick: t.quick || 1
      });
    }
    return d;
  }
  function draftFromHabit(h) {
    const d = newDraft(TPL[h.tpl] ? h.tpl : h.kind === 'cut' ? 'cutOther' : h.kind === 'clock' ? 'work' : h.kind === 'spend' ? 'extras' : 'buildOther', 'plan');
    d.hid = h.id; d.name = h.name; d.icon = h.icon;
    const k = today(), p = curPlan(h);
    if (h.kind === 'cut') {
      const L = limitFor(h, k);
      let lvl = L > 0 ? L : 0;
      if (!lvl) { let s = 0; for (let i = 1; i <= 3; i++) s += countOn(h, addDays(k, -i)); lvl = Math.round(s / 3) || h.baseline || 20; }
      Object.assign(d, { unit: h.unit, units: h.units, level: lvl, money: clone(h.money), free: h.free });
      if (p) {
        Object.assign(d, { mode: p.mode, every: p.every, amount: p.amount, percent: p.percent, goal: p.target > 0 ? 'cut' : 'quit', amountSet: true });
        if (p.target > 0) d.target = p.target;
        const q = quitKey(p);
        if (q > k) d.quitDate = q;
        if (p.mode === 'adapt') d.quitOn = p.quitDate;
        if (p.mode === 'days') Object.assign(d, { goal: 'cut', target: 1, max: p.level, level: p.level, daysOk: true, amount: 1 });
      }
    } else if (h.kind === 'spend') {
      const b = budgetFor(h, k) || 0, down = !!(p && p.step > 0 && p.to < b);
      Object.assign(d, { level: h.baseline || b, from: b, fromSet: true, lower: down, to: down ? p.to : Math.round(b * 0.75), step: p && p.step > 0 ? p.step : 10, every: p ? p.every : 14 });
    } else if (h.kind === 'clock') {
      const c = cutoffFor(h, k), down = !!(p && p.step > 0 && p.to < c);
      Object.assign(d, { cutoff: toHHMM(c), earlier: down, to: toHHMM(down ? p.to : c - 30), step: p && p.step > 0 ? p.step : 15, every: p ? p.every : 7, workdays: h.workdays.slice() });
    } else if (!BASE[h.kind]) {
      kcall(h, 'fromHabit', d);
    } else {
      const g = goalFor(h, k) || { goal: 1, perWeek: 7 }, check = h.type === 'check', cur = check ? g.perWeek : g.goal;
      const byDays = !check && !!p && p.grow === 'days', grow = !!(p && p.step > 0 && p.to > (byDays ? g.perWeek : cur));
      Object.assign(d, {
        type: h.type, unit: h.unit, units: h.units, from: cur, perWeek: g.perWeek, grow, timer: h.timer, quick: h.quick,
        growBy: byDays ? 'days' : 'goal', daysTo: byDays && grow ? p.to : Math.min(7, g.perWeek + 1),
        to: grow && !byDays ? p.to : check ? Math.min(7, cur + 1) : cur * 2, step: p && p.step > 0 && !byDays ? p.step : d.step, every: p ? p.every : 14
      });
    }
    return d;
  }
  function draftErrors(d, preview) {
    if (!preview && d.ctx !== 'plan' && CUSTOM[d.tpl] && !String(d.name || '').trim()) return 'Give this habit a name.';
    if (d.kind === 'cut') {
      if (d.measure) return '';
      if (d.mode === 'days') {
        const risk = riskOf(d);
        return risk == null ? 'Answer the three questions first.' : risk && !d.docOk ? 'Talk to a doctor before starting sober days.' : '';
      }
      if (!preview && d.ctx !== 'plan' && d.tpl === 'cutOther' && !String(d.units || '').trim()) return 'Say what you count (for example: cans).';
      const L = num(d.level);
      if (d.askNow && !(L >= 1)) return 'Enter about how many drinks a day you really have now.';
      if (d.askNow && L < 2) return 'At 1 a day there is no smaller step here. Ask a doctor about the safest way to stop.';
      if (!(L >= 1)) return `Enter how many ${d.units || 'times'} a day you're starting from.`;
      if (d.goal === 'cut') {
        const T = num(d.target, -1);
        if (!(T >= 1)) return 'Set a daily goal of 1 or more, or choose Quit completely.';
        if (T >= L) return `Your goal has to be lower than ${Math.round(L)} a day.`;
      }
      if (d.mode === 'date' && (!d.quitDate || d.quitDate <= today())) return 'Pick a date after today.';
      if (d.mode === 'amount' && !(num(d.amount) >= 1)) return `Drop at least 1 ${d.unit || 'time'} per step.`;
      if (d.mode === 'percent' && !(num(d.percent) >= 1 && num(d.percent) <= 90)) return 'Use a percent between 1 and 90.';
    } else if (d.kind === 'spend') {
      if (d.ctx !== 'plan' && !(num(d.level) >= 1)) return 'Enter about how much you spend a week right now.';
      if (!(num(d.from) >= 1)) return 'Set a weekly budget of at least $1.';
      if (d.lower) {
        if (!(num(d.to, -1) >= 0 && num(d.to) < num(d.from))) return 'Your goal budget has to be lower than where you start.';
        if (!(num(d.step) >= 1)) return 'Lower it by at least $1 each step.';
      }
    } else if (d.kind === 'clock') {
      if (!d.cutoff) return 'Pick a clock-out time.';
      if (d.earlier && !(hm(d.to) < hm(d.cutoff))) return 'Your final clock-out time has to be earlier than the starting one.';
      if (!d.workdays.length) return 'Pick at least one work day.';
    } else if (!BASE[d.kind]) {
      const x = EXT.kinds[d.kind];
      return x && x.errors ? x.errors(d, preview) || '' : '';
    } else {
      if (!preview && d.ctx !== 'plan' && d.type === 'count' && !String(d.units || '').trim()) return 'Say what you count (for example: pages).';
      const f = num(d.from);
      if (!(f >= 1)) return d.type === 'check' ? 'Pick at least 1 day a week.' : 'Set a daily goal of at least 1.';
      if (d.grow && d.type !== 'check' && d.growBy === 'days') {
        if (!(num(d.perWeek) < 7)) return "You're already at every day. Pick fewer days to start, or grow the minutes instead.";
        if (!(num(d.daysTo) > num(d.perWeek))) return 'The days you grow to have to be more than where you start.';
      } else if (d.grow) {
        if (!(num(d.to) > f)) return 'The goal you grow to has to be bigger than where you start.';
        if (d.type !== 'check' && !(num(d.step) >= 1)) return 'Grow by at least 1 each step.';
      }
    }
    return '';
  }
  function pushPlan(h, plan) { const k = today(); h.plans = h.plans.filter(p => p.start < k); plan.start = k; h.plans.push(plan); }
  function commitDraft(h, d) {
    if (h.kind === 'cut') {
      pushPlan(h, cutPlanOf(d, today()));
      if (d.ctx !== 'plan' || d.fromBaseline) h.baseline = d.mode === 'days' && !d.fromBaseline ? num(h.baseline) : Math.round(num(d.level));
      if (isAlcohol(h)) h.soberSeen = true;
      if (isNicotine(h)) h.adapts = true;
      if (d.mode === 'days') h.free = 5;
      h.phase = 'plan';
    } else if (h.kind === 'spend') {
      const from = Math.round(num(d.from) * 100) / 100;
      const to = d.lower ? Math.max(0, Math.min(from, num(d.to))) : from;
      pushPlan(h, { from, to, step: d.lower && to < from ? Math.max(1, num(d.step, 10)) : 0, every: Math.max(1, Math.round(num(d.every, 14))) });
      if (d.ctx !== 'plan') h.baseline = num(d.level);
    } else if (h.kind === 'clock') {
      const c = hm(d.cutoff);
      pushPlan(h, { from: c, to: d.earlier ? Math.min(c, hm(d.to)) : c, step: d.earlier ? num(d.step, 15) : 0, every: Math.max(1, num(d.every, 7)) });
      h.workdays = d.workdays.slice();
    } else if (!BASE[h.kind]) {
      const x = EXT.kinds[h.kind];
      if (x && x.commit) x.commit(h, d, pushPlan);
    } else if (h.type !== 'check' && d.grow && d.growBy === 'days') {
      const from = clamp(Math.round(num(d.perWeek, 3)), 1, 7), to = clamp(Math.round(num(d.daysTo, from)), from, 7);
      pushPlan(h, { grow: 'days', from, to, step: to > from ? 1 : 0, every: Math.max(1, Math.round(num(d.every, 14))), goal: Math.max(1, Math.round(num(d.from, 1))) });
    } else {
      const check = h.type === 'check';
      const from = check ? clamp(Math.round(num(d.from)), 1, 7) : Math.max(1, Math.round(num(d.from)));
      const to = d.grow ? (check ? clamp(Math.round(num(d.to)), from, 7) : Math.max(from, Math.round(num(d.to)))) : from;
      pushPlan(h, {
        grow: check ? 'days' : 'goal', from, to,
        step: d.grow && to > from ? (check ? 1 : Math.max(1, Math.round(num(d.step, 1)))) : 0,
        every: Math.max(1, Math.round(num(d.every, 14))), perWeek: check ? 7 : clamp(Math.round(num(d.perWeek, 7)), 1, 7)
      });
    }
    dirty(); save();
  }
  function createHabit(d) {
    const t = TPL[d.tpl];
    const id = !CUSTOM[d.tpl] && !S.habits.some(x => x.id === d.tpl) ? d.tpl : uid();
    const h = normHabit({ id, tpl: d.tpl, kind: t.kind, name: String(d.name || t.name || 'Habit').trim(), icon: d.icon || t.icon, created: today() });
    if (h.kind === 'cut') {
      if (d.tpl === 'cutOther') { h.units = String(d.units || 'times').trim(); h.unit = singular(h.units) || h.units; }
      h.money = clone(d.money); h.free = Math.round(num(d.free));
      if (d.measure) { h.phase = 'measure'; h.measureStart = today(); }
    } else if (h.kind === 'build') {
      if (d.tpl === 'buildOther') { h.type = d.type; h.units = d.type === 'count' ? String(d.units).trim() : ''; h.unit = singular(h.units) || h.units; h.timer = d.type === 'min'; h.quick = d.type === 'min' ? 10 : 1; }
    }
    S.habits.push(h);
    if (!(h.kind === 'cut' && d.measure)) commitDraft(h, d);
    if (h.tpl === 'metime') active('clock').forEach(w => { if (!w.link) w.link = h.id; });
    if (h.kind === 'clock') { const mt = active('build').find(x => x.tpl === 'metime'); if (mt) h.link = mt.id; }
    S.news = 2;
    save();
    return h;
  }

  /* ---------- plan editors ---------- */
  function editorHTML(d) {
    if (!BASE[d.kind]) return EXT.kinds[d.kind] ? EXT.kinds[d.kind].editor(d) : '';
    return d.kind === 'cut' ? cutEditorHTML(d) : d.kind === 'clock' ? clockEditorHTML(d) : d.kind === 'spend' ? spendEditorHTML(d) : buildEditorHTML(d);
  }
  function previewHTML(d) {
    if (!BASE[d.kind]) return EXT.kinds[d.kind] ? EXT.kinds[d.kind].preview(d) : '';
    return d.kind === 'cut' ? cutPreviewHTML(d) : d.kind === 'clock' ? clockPreviewHTML(d) : d.kind === 'spend' ? spendPreviewHTML(d) : buildPreviewHTML(d);
  }
  function moneyFieldsHTML(d) {
    const m = d.money;
    if (m.kind === 'pack') {
      return `<div class="grid2"><label class="fld"><span>Price per vape ($)</span><input type="number" inputmode="decimal" step="0.01" data-plan="money.price" value="${esc(m.price)}"></label>
        <label class="fld"><span>Sales tax (%)</span><input type="number" inputmode="decimal" step="0.1" data-plan="money.tax" value="${esc(m.tax)}"></label></div>
        <label class="fld"><span>Vapes per week</span><input type="number" inputmode="decimal" step="0.5" data-plan="money.perWeek" value="${esc(m.perWeek)}"></label>`;
    }
    return `<label class="fld"><span>Cost per ${esc(d.unit || 'one')} ($, optional)</span><input type="number" inputmode="decimal" step="0.01" data-plan="money.price" value="${m.price || ''}" placeholder="0"></label>`;
  }
  function spendLine(d) {
    const m = d.money || {}, tax = 1 + num(m.tax) / 100;
    const w = m.kind === 'pack' ? num(m.price) * tax * num(m.perWeek) : num(m.price) * tax * num(d.level) * 7;
    if (!(w > 0)) return '';
    return `<p class="bigspend">Right now that's about <b>${money(w)}</b> a week and <b>${money(w / 7 * 365)}</b> a year.</p>`;
  }
  function cutEditorHTML(d) {
    const isNew = d.ctx !== 'plan', u = esc(d.units || 'times'), drink = tplOf(d).help === 'alcohol', free = d.mode === 'adapt' || d.mode === 'days';
    const kinds = drink ? [['days', 'Sober days'], ['adapt', 'Follows me'], ['amount', 'Set steps']] : [['adapt', 'Follows how I do'], ['date', 'Set steps']];
    const kind = `<div class="fld"><span>What kind of plan?</span>${segHTML('mode', free ? d.mode : kinds[kinds.length - 1][0], kinds)}</div>`;
    if (d.mode === 'days') return kind + soberEditorHTML(d);
    return `${kind}${riskOf(d) ? riskCard(d) : ''}${isNew && d.tpl === 'cutOther' ? `<div class="grid2"><label class="fld"><span>Name</span><input data-plan="name" value="${esc(d.name)}" placeholder="Soda"></label>
        <label class="fld"><span>What you count</span><input data-plan="units" value="${esc(d.units === 'times' ? '' : d.units)}" placeholder="cans"></label></div>` : ''}
      <label class="fld"><span>${isNew ? `About how many ${u} a day right now?` : d.mode === 'adapt' ? d.askNow ? `About how many ${u} a day do you really have now?` : `Limit from today (${u} per day)` : d.askNow ? `About how many ${u} a day do you really have now?` : `Starting from (${u} per day)`}</span><input type="number" inputmode="numeric" min="1" data-plan="level" value="${esc(d.level)}" placeholder="${d.tpl === 'vape' ? '200' : '4'}"></label>
      ${isNew ? moneyFieldsHTML(d) : ''}
      <div class="fld"><span>Your goal</span>${segHTML('goal', d.goal, [['quit', 'Quit completely'], ['cut', 'Cut down to…']])}</div>
      ${d.goal === 'cut' ? `<label class="fld"><span>At most this many ${u} a day</span><input type="number" inputmode="numeric" min="1" data-plan="target" value="${esc(d.target)}"></label>` : ''}
      ${isNew && d.tpl === 'drinks' ? `<label class="fld"><span>Dry days each week</span><select data-plan="free" data-num="1">${optsHTML([0, 1, 2, 3, 4, 5, 6, 7], d.free, n => (n === 0 ? 'None' : n))}</select></label>` : ''}
      ${free ? '' : `<div class="fld"><span>How to step down</span>${segHTML('mode', d.mode, [['date', 'Pick a date'], ['amount', `Drop by ${u}`], ['percent', 'Drop by %']])}</div>`}
      ${d.mode === 'date' ? `<label class="fld"><span>${d.goal === 'quit' ? 'Quit date' : 'Reach my goal by'}</span><input type="date" data-plan="quitDate" min="${addDays(today(), 1)}" value="${esc(d.quitDate)}"></label>` : ''}
      ${d.mode === 'amount' ? `<label class="fld"><span>How many ${u} to drop each step</span><input type="number" inputmode="numeric" min="1" data-plan="amount" value="${esc(d.amount)}"></label>` : ''}
      ${d.mode === 'percent' ? `<label class="fld"><span>Percent to drop each step</span><input type="number" inputmode="numeric" min="1" max="90" data-plan="percent" value="${esc(d.percent)}"></label>` : ''}
      ${free ? '' : `<label class="fld"><span>How often the limit drops</span><select data-plan="every" data-num="1">${optsHTML([1, 2, 3, 4, 5, 7, 10, 14], d.every, evLabel)}</select></label>`}
      ${TPL[d.tpl] && TPL[d.tpl].editorNote ? `<p class="warnmsg">${esc(TPL[d.tpl].editorNote)}</p>` : ''}
      <div class="preview" id="pe-preview">${cutPreviewHTML(d)}</div>`;
  }
  const riskCard = d => `<div class="card"><div class="lbl">Talk to a doctor first</div><p class="small">From your answers, cutting back fast could make you ill. A doctor can make it much safer and easier. Stepping down gradually is safer than stopping, but it isn't risk-free. The free SAMHSA helpline is open 24/7: <a href="tel:18006624357">1-800-662-4357</a>.</p>
    ${d.mode !== 'days' ? '<p class="small">Get medical help right away if you feel shaky, sweaty, sick or confused. Call 911 for a seizure.</p>' : `<div class="row-btns"><button class="primary sm" data-act="dset" data-f="mode" data-v="amount">Step down gradually</button><button class="ghost sm" data-act="dset" data-f="docOk" data-v="true">${d.docOk ? '✓ ' : ''}A doctor said sober days are OK</button></div>`}</div>`;
  function soberEditorHTML(d) {
    const risk = riskOf(d);
    const ask = d.daysOk ? '' : `<p class="small muted">Three quick questions first, because stopping suddenly can be dangerous for some people. Your answers stay on this screen and are never saved.</p>
      <div class="fld"><span>How many days a week do you drink now?</span>${segHTML('dqOften', d.dqOften, [[0, '0 to 2'], [3, '3 or 4'], [5, '5 or more']])}</div>
      <div class="fld"><span>How many drinks on a heavy day?</span>${segHTML('dqMost', d.dqMost, [[1, '1 to 3'], [4, '4 or 5'], [6, '6 or more']])}</div>
      <div class="fld"><span>When you skip a day or two, do you get shaky, sweaty, sick or very anxious?</span>${segHTML('dqIll', d.dqIll, [['no', 'No'], ['yes', 'Yes'], ['unsure', 'Not sure']])}</div>`;
    const doc = risk ? riskCard(d) : '';
    return `${ask}${doc}
      <label class="fld"><span>Most drinks on a drinking day</span><select data-plan="max" data-num="1">${optsHTML([1, 2, 3], d.max)}</select></label>
      <p class="warnmsg">Get medical help right away if you feel shaky, sweaty, sick or confused after not drinking. Call 911 for a seizure or seeing things that aren't there.</p>
      <div class="preview" id="pe-preview">${cutPreviewHTML(d)}</div>`;
  }
  function cutPreviewHTML(d) {
    const err = draftErrors(Object.assign({}, d, { measure: false }), true);
    const spend = d.ctx !== 'plan' ? spendLine(d) : '';
    if (err) return `${spend}<p class="warnmsg">${esc(err)}</p>`;
    if (d.mode === 'days') return `<ul class="pv-list"><li><span>Monday to Thursday</span><b>Sober</b></li><li><span>Friday and Saturday</span><b>Up to ${num(d.max, 3)}</b></li><li><span>Sunday</span><b>Sober</b></li></ul><p class="small">Sunday can take the place of a Friday or Saturday you stayed sober, if you choose it by noon. Unused drinks don't carry over.</p>`;
    if (d.mode === 'adapt') {
      const p = cutPlanOf(d, today()), L = p.level, u = esc(d.units || 'times'), atGoal = p.target > 0 && L <= p.target;
      return `${spend}<div class="pv-sum">Limit from today: <b>${L} ${u} a day</b></div><p class="small">${atGoal || downTo(p) >= L ? '' : `After 5 good days in a week it drops a little, to ${downTo(p)}. `}If you go over on 4 days, it eases off to what you can manage. It changes once a week at most.</p><p class="small">${p.quitDate ? `Quit day: <b>${esc(fmtDay(p.quitDate))}</b>.` : atGoal || atLast(p) ? `${aimText(p)}.` : `If every week goes well, you'd ${p.target ? 'reach your goal' : 'quit'} <b>${aboutDay(quitKey(p))}</b>. That's an estimate, not a deadline.`}</p>`;
    }
    const p = cutPlanOf(d, today()), sc = sched(p), q = quitKey(p), T = sc.T;
    const list = sc.segs.slice(0, 6).map(s => `<li><span>${fmtDay(addDays(p.start, s.start))}</span><b>${s.limit}/day</b></li>`).join('')
      + (sc.segs.length > 6 ? `<li class="muted"><span>… ${plural(sc.segs.length - 6, 'more step')}</span><span></span></li>` : '')
      + `<li class="quitli"><span>${fmtDay(q)}</span><b>${T === 0 ? 'Quit day' : `Goal: ${T}/day`}</b></li>`;
    const warns = [];
    if (!sc.segs.length) warns.push(T === 0 ? 'This plan means quitting today — cold turkey.' : 'This plan drops you straight to your goal today.');
    else if (sc.segs[0].limit < p.level * 0.6) warns.push('Big first cut. Doable, but expect a rough few days.');
    if (sc.quitIdx > 90) warns.push("That's a long runway. Steady plans that land within a couple of months tend to keep their momentum.");
    return `${spend}<div class="pv-sum"><b>${plural(sc.segs.length, 'step')}</b> · ${T === 0 ? 'quit' : 'reach your goal'} in <b>${plural(sc.quitIdx, 'day')}</b></div>${stairSVG(null, p, false)}<ul class="pv-list">${list}</ul>${warns.map(w => `<p class="warnmsg">${w}</p>`).join('')}`;
  }
  function spendEditorHTML(d) {
    const isNew = d.ctx !== 'plan';
    return `${isNew ? `<label class="fld"><span>About how much do you spend on this a week right now? ($)</span><input type="number" inputmode="decimal" min="1" step="1" data-plan="level" value="${esc(d.level)}" placeholder="150"></label>` : ''}
      <label class="fld"><span>Weekly budget${d.lower ? ' to start' : ''} ($)</span><input type="number" inputmode="decimal" min="1" step="1" data-plan="from" value="${esc(d.from)}"></label>
      <div class="fld"><span>Over time</span>${segHTML('lower', d.lower, [[false, 'Keep it steady'], [true, 'Lower it']])}</div>
      ${d.lower ? `<div class="grid2"><label class="fld"><span>Goal budget ($)</span><input type="number" inputmode="decimal" min="0" step="1" data-plan="to" value="${esc(d.to)}"></label>
        <label class="fld"><span>Lower by ($)</span><input type="number" inputmode="decimal" min="1" step="1" data-plan="step" value="${esc(d.step)}"></label></div>
        <label class="fld"><span>How often</span><select data-plan="every" data-num="1">${optsHTML([7, 14, 28], d.every, evLabel)}</select></label>` : ''}
      <div class="preview" id="pe-preview">${spendPreviewHTML(d)}</div>`;
  }
  function spendPreviewHTML(d) {
    const err = draftErrors(d, true);
    if (err) return `<p class="warnmsg">${esc(err)}</p>`;
    const from = num(d.from), level = num(d.level);
    const save = level > from ? `<p class="bigspend">Sticking to it saves about <b>${cash(Math.round(level - from))}</b> a week, <b>${cash(Math.round((level - from) * 52))}</b> a year.</p>` : '';
    if (!d.lower) return `${save}<p>Budget: <b>${cash(from)}</b> a week. Weeks run Monday to Sunday.</p>`;
    const to = num(d.to), step = num(d.step, 10), every = num(d.every, 14), rows = [];
    for (let i = 0, m = from; rows.length < 10; i++) { rows.push({ k: addDays(today(), i * every), m }); if (m <= to) break; m = Math.max(to, m - step); }
    const end = level > to ? `<p class="small">At <b>${cash(to)}</b> a week you'd keep about <b>${cash(Math.round((level - to) * 52))}</b> a year.</p>` : '';
    return `${save}<ul class="pv-list">${rows.map(r => `<li><span>${fmtDay(r.k)}</span><b>${cash(r.m)} a week</b></li>`).join('')}</ul>${end}`;
  }
  // Takes out one entry: that very one, or its twin if the data was read again since.
  function dropEnt(h, e) {
    let i = h.ents.indexOf(e);
    if (i < 0) i = h.ents.findIndex(x => x.t === e.t && x.amt === e.amt && x.cat === e.cat && x.note === e.note);
    if (i >= 0) h.ents.splice(i, 1);
  }
  function spendModal(h) {
    let cat = h.cats[0];
    modal(`<h2>${glyph(h.icon)} Log ${esc(h.name.toLowerCase())}</h2>
      <label class="fld"><span>Amount ($)</span><input id="sp-amt" type="number" inputmode="decimal" step="0.01" min="0" placeholder="12.50"></label>
      <div class="fld"><span>Category</span><div class="chips" id="sp-cats">${h.cats.map((c, i) => `<button class="chip${i === 0 ? ' on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
      <div class="grid2"><label class="fld"><span>Note (optional)</span><input id="sp-note" placeholder="Lunch out"></label>
      <label class="fld"><span>Day</span><input id="sp-day" type="date" value="${today()}" max="${today()}"></label></div>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="sp-ok">Save</button></div>`);
    $('#sp-cats').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; cat = b.dataset.c; $$('#sp-cats .chip').forEach(x => x.classList.toggle('on', x === b)); };
    setTimeout(() => { const a = $('#sp-amt'); if (a) a.focus(); }, 60);
    $('#sp-ok').onclick = () => {
      const amt = Math.round(num($('#sp-amt').value, 0) * 100) / 100;
      if (!(amt > 0)) return toast('Enter an amount');
      const day = $('#sp-day').value || today();
      const e = { t: day >= today() ? Date.now() : dayStartTs(day) + 8 * 36e5, amt, cat, note: $('#sp-note').value.trim() };
      h.ents.push(e); h.ents.sort((a, b) => a.t - b.t); save(); buzz('tap'); closeModal(); render();
      const w = spendWeek(h, today());
      toast(`${money(amt)} logged${w.budget != null ? ` · ${w.left >= 0 ? `${cash(w.left)} left` : `${cash(-w.left)} over`} this week` : ''}`, 'Undo', () => { dropEnt(h, e); save(); render(); });
    };
  }
  function clockEditorHTML(d) {
    return `<label class="fld"><span>Clock out by</span><input type="time" data-plan="cutoff" value="${esc(d.cutoff)}"></label>
      <div class="fld"><span>Over time</span>${segHTML('earlier', d.earlier, [[false, 'Keep this time'], [true, 'Move it earlier']])}</div>
      ${d.earlier ? `<div class="grid2"><label class="fld"><span>Final clock-out time</span><input type="time" data-plan="to" value="${esc(d.to)}"></label>
        <label class="fld"><span>Earlier by</span><select data-plan="step" data-num="1">${optsHTML([10, 15, 30], d.step, n => `${n} min`)}</select></label></div>
        <label class="fld"><span>How often</span><select data-plan="every" data-num="1">${optsHTML([7, 14], d.every, evLabel)}</select></label>` : ''}
      <div class="fld"><span>Work days</span><div class="daypick">${WD.map(([v, l]) => `<button class="${d.workdays.includes(v) ? 'on' : ''}" data-act="dday" data-v="${v}" aria-label="${WDN[v]}">${l}</button>`).join('')}</div></div>
      <div class="preview" id="pe-preview">${clockPreviewHTML(d)}</div>`;
  }
  function clockPreviewHTML(d) {
    const err = draftErrors(d, true);
    if (err) return `<p class="warnmsg">${esc(err)}</p>`;
    const c = hm(d.cutoff), off = 7 - d.workdays.length;
    const note = `<p class="small muted">${off ? `Your ${plural(off, 'day')} off count as wins when you don't work. ` : ''}Tap “Clock out” when you stop for the day.</p>`;
    if (!d.earlier) return `<p>Clock out by <b>${fmtMin(c)}</b> on work days.</p>${note}`;
    const to = hm(d.to), step = num(d.step, 15), every = num(d.every, 7), rows = [];
    for (let i = 0, m = c; rows.length < 10; i++) { rows.push({ k: addDays(today(), i * every), m }); if (m <= to) break; m = Math.max(to, m - step); }
    return `<ul class="pv-list">${rows.map(r => `<li><span>${fmtDay(r.k)}</span><b>${fmtMin(r.m)}</b></li>`).join('')}</ul>${note}`;
  }
  function buildEditorHTML(d) {
    const isNew = d.ctx !== 'plan', check = d.type === 'check', byDays = !check && d.grow && d.growBy === 'days';
    const uw = d.type === 'min' ? 'minutes' : esc(d.units || 'times');
    const evs = [7, 14, 21, 28], wk = n => (n === 7 ? 'Every day' : n);
    const gm = d.grow ? (byDays ? 'days' : 'goal') : 'steady';
    return `${isNew && d.tpl === 'buildOther' ? `<label class="fld"><span>Name</span><input data-plan="name" value="${esc(d.name)}" placeholder="Stretch"></label>
        <div class="fld"><span>How you track it</span>${segHTML('type', d.type, [['check', 'Done or not'], ['min', 'Minutes'], ['count', 'Count']])}</div>
        ${d.type === 'count' ? `<label class="fld"><span>What you count</span><input data-plan="units" value="${esc(d.units)}" placeholder="pages"></label>` : ''}` : ''}
      ${check ? `<label class="fld"><span>Days a week${d.grow ? ' to start' : ''}</span><select data-plan="from" data-num="1">${optsHTML([1, 2, 3, 4, 5, 6, 7], d.from)}</select></label>`
        : `<div class="grid2"><label class="fld"><span>Daily goal${d.grow && !byDays ? ' to start' : ''} (${uw})</span><input type="number" inputmode="numeric" min="1" data-plan="from" value="${esc(d.from)}"></label>
          <label class="fld"><span>Days a week${byDays ? ' to start' : ''}</span><select data-plan="perWeek" data-num="1">${optsHTML([1, 2, 3, 4, 5, 6, 7], d.perWeek, wk)}</select></label></div>`}
      <div class="fld"><span>Over time</span>${check ? segHTML('grow', d.grow, [[false, 'Keep it steady'], [true, 'Grow it']])
        : segHTML('gm', gm, [['steady', 'Keep it steady'], ['goal', d.type === 'min' ? 'More minutes' : 'More each day'], ['days', 'More days']])}</div>
      ${d.grow ? (check
        ? `<div class="grid2"><label class="fld"><span>Grow to (days a week)</span><select data-plan="to" data-num="1">${optsHTML([2, 3, 4, 5, 6, 7], d.to)}</select></label>
            <label class="fld"><span>Add a day</span><select data-plan="every" data-num="1">${optsHTML(evs, d.every, evLabel)}</select></label></div>`
        : byDays
        ? `<div class="grid2"><label class="fld"><span>Grow to (days a week)</span><select data-plan="daysTo" data-num="1">${optsHTML([2, 3, 4, 5, 6, 7], d.daysTo, wk)}</select></label>
            <label class="fld"><span>Add a day</span><select data-plan="every" data-num="1">${optsHTML(evs, d.every, evLabel)}</select></label></div>`
        : `<div class="grid2"><label class="fld"><span>Grow to (${uw})</span><input type="number" inputmode="numeric" min="1" data-plan="to" value="${esc(d.to)}"></label>
            <label class="fld"><span>Add each step</span><input type="number" inputmode="numeric" min="1" data-plan="step" value="${esc(d.step)}"></label></div>
            <label class="fld"><span>How often</span><select data-plan="every" data-num="1">${optsHTML(evs, d.every, evLabel)}</select></label>`) : ''}
      <div class="preview" id="pe-preview">${buildPreviewHTML(d)}</div>`;
  }
  function buildPreviewHTML(d) {
    const err = draftErrors(d, true);
    if (err) return `<p class="warnmsg">${esc(err)}</p>`;
    const check = d.type === 'check', byDays = !check && d.grow && d.growBy === 'days';
    const from = Math.round(num(d.from)), pw = Math.round(num(d.perWeek, 7)), every = num(d.every, 14);
    const u = d.type === 'min' ? 'min' : null;
    const amt = v => `${v} ${u || (v === 1 ? (d.unit || singular(d.units) || 'time') : (d.units || 'times'))}`;
    const word = v => (check ? `${plural(v, 'day')} a week` : `${amt(v)} a day`);
    const list = rows => `<ul class="pv-list">${rows.map(r => `<li><span>${fmtDay(r.k)}</span><b>${r.w}</b></li>`).join('')}</ul>`;
    const guide = d.tpl === 'walk' && u ? '<p class="small muted">Health guidelines suggest at least 150 minutes a week of brisk walking or other moderate activity. Any amount is better than none.</p>' : '';
    if (byDays) {
      const to = Math.round(num(d.daysTo)), rows = [];
      for (let i = 0, v = pw; rows.length < 10; i++) { rows.push({ k: addDays(today(), i * every), w: `${plural(v, 'day')} a week` }); if (v >= to) break; v++; }
      return `<p>A day counts once you reach <b>${amt(from)}</b>. Any days of the week work.</p>${list(rows)}${u ? `<p class="small">That's ${from * pw} minutes a week to start and ${from * to} at the end.</p>` : ''}${guide}<p class="small muted">Start small on purpose. You can change the pace any time.</p>`;
    }
    const days = !check && pw < 7 ? `, ${plural(pw, 'day')} a week` : '';
    if (!d.grow) return `<p>Goal: <b>${word(from)}</b>${days}.</p>${u ? `<p class="small">That's ${from * pw} minutes a week.</p>` : ''}${guide}<p class="small muted">A goal you can hit on a bad day is the right size.</p>`;
    const to = Math.round(num(d.to)), step = check ? 1 : Math.round(num(d.step, 1)), rows = [];
    for (let i = 0, v = from; rows.length < 10; i++) { rows.push({ k: addDays(today(), i * every), w: word(v) }); if (v >= to) break; v = Math.min(to, v + step); }
    return `${list(rows)}${days ? `<p class="small">${plural(pw, 'day')} a week.</p>` : ''}${guide}<p class="small muted">Start small on purpose. You can change the pace any time.</p>`;
  }

  /* ---------- shared fragments ---------- */
  function tagChipsHTML(h) {
    const tg = TRIG[h.trig] || TRIG.generic;
    if (tagMsg && tagMsg.h === h.id && Date.now() < tagMsg.until) {
      const plan = S.ifThen.find(x => x.h === h.id && x.trigger === tagMsg.t);
      return `<div class="tagbox"><div class="top"><div class="lbl">Trigger: ${esc(tagMsg.t)}</div><button class="x" data-act="tagMsgClose" aria-label="Close">✕</button></div>
        ${plan ? `<p><b class="okc">Your plan:</b> If ${esc(plan.when)}, then I will ${esc(plan.action)}.</p>`
          : `<p class="small">Make an if-then plan for this moment so next time you already know what to do.</p><button class="ghost sm" data-act="addIfThen" data-h="${h.id}" data-t="${esc(tagMsg.t)}">Make a plan for “${esc(tagMsg.t)}”</button>`}</div>`;
    }
    if (!tagFor || tagFor.h !== h.id || Date.now() >= tagFor.until) return '';
    return `<div class="tagbox"><div class="top"><div class="lbl">What triggered that?</div><button class="x" data-act="tagClose" aria-label="Skip">✕</button></div>
      <div class="chips">${tg.list.map(t => `<button class="chip" data-act="tag" data-h="${h.id}" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
  }
  // Over today's limit in a step-down: an optional way into the "I slipped" walk-through (harddays.js).
  const takeMinute = (h, over) => (over && EXT.slip ? `<div class="hc-x"><button class="link small" data-act="slipOpen" data-h="${h.id}">Over today's limit? Take a minute ›</button></div>` : '');
  function whyCard(where) {
    const r = S.reasons.filter(x => x && String(x).trim());
    const ext = EXT.why.map(f => { try { return f(where || 'today') || ''; } catch (e) { return ''; } }).join('');
    if (!r.length && !S.pledge && !ext) return '';
    return `<div class="card"><div class="lbl">Why I'm doing this</div>${r.length ? `<ul class="reasons">${r.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${S.pledge ? `<div class="pledge">${esc(S.pledge)}</div>` : ''}${ext}</div>`;
  }
  // Daily check-in, saved as S.checkins[day] = { mood, energy, stress, sleep, crave }, each 1 to 5. Mood and urges
  // (crave) were the first two; energy, stress and sleep came later, so older days may only have some of them.
  // Sleep is about the night before. insights.js turns these into patterns. at is when it was last answered, so the
  // evening reminder still comes after a morning check-in (reminders.js).
  const CI_ROWS = [
    { f: 'mood', name: 'Mood', opts: ['😫', '😟', '😐', '🙂', '😄'], emoji: true },
    { f: 'energy', name: 'Energy', opts: ['Drained', 'Low', 'Okay', 'Good', 'Great'] },
    { f: 'stress', name: 'Stress', opts: ['None', 'Low', 'Some', 'High', 'Extreme'] },
    { f: 'sleep', name: 'Sleep last night', short: 'Sleep', opts: ['Awful', 'Poor', 'Okay', 'Good', 'Great'] },
    { f: 'crave', name: 'Urges', opts: ['None', 'Mild', 'Some', 'Strong', 'Intense'], cut: true }
  ];
  let ciEdit = '';
  function checkinCard(k) {
    const ci = S.checkins[k] || {};
    const rows = CI_ROWS.filter(r => !r.cut || active('cut').length);
    const full = rows.every(r => ci[r.f]);
    const more = EXT.views.patterns ? '<button class="link small" data-act="patternsOpen">See your patterns ›</button>' : '';
    if (full && ciEdit !== k) {
      const bits = rows.map(r => (r.emoji ? glyph(r.opts[ci[r.f] - 1]) : `${r.short || r.name} <b>${esc(r.opts[ci[r.f] - 1].toLowerCase())}</b>`));
      return `<div class="card"><div class="lbl">Daily check-in ✓</div>
        <div class="ci-sum">${bits.map((b, i) => `<span${i ? '' : ' class="em"'}>${b}</span>`).join('')}</div>
        <div class="ci-foot"><button class="ghost sm" data-act="ciEdit">Change</button>${more}</div></div>`;
    }
    return `<div class="card"><div class="lbl">Daily check-in${full ? ' ✓' : ''}</div>
      ${rows.map(r => `<div class="ci-row"><span>${esc(r.name)}</span><div class="ci${r.emoji ? '' : ' words'}">${r.opts.map((e, i) => `<button class="${ci[r.f] === i + 1 ? 'on' : ''}" data-act="ci" data-f="${r.f}" data-v="${i + 1}" aria-label="${esc(r.name)}: ${r.emoji ? i + 1 + ' of 5' : esc(e)}">${r.emoji ? glyph(e) : e}</button>`).join('')}</div></div>`).join('')}
      ${full ? `<div class="ci-foot"><button class="ghost sm" data-act="ciDone">Done</button>${more}</div>` : more ? `<div class="ci-foot">${more}</div>` : ''}</div>`;
  }
  function installBanner() {
    if (isStandalone() || S.installDismissed) return '';
    return `<div class="banner">${ico('📲')}<span class="grow">Add Stepwise to your home screen so it works offline and your data stays safe.</span><button class="link" data-act="installHelp">How</button><button class="x" data-act="dismissInstall" aria-label="Dismiss">✕</button></div>`;
  }
  function installCardHTML() {
    if (installEvt) return `<p class="muted small">Installing makes Stepwise open like an app and work offline.</p><button class="primary block" data-act="install">Install app</button>`;
    if (isIOS()) return `<p class="muted small">On iPhone, apps on the home screen work offline and iOS will not clear their data.</p><ol class="small"><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (square with an arrow).</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Open Stepwise from the new icon from now on.</li></ol>`;
    return `<p class="muted small">Installing makes Stepwise open like an app and work offline.</p><ol class="small"><li>Open the browser menu (⋮).</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li></ol>`;
  }
  function weekDots(h) {
    const w = weekInfo(h, today());
    return `<div class="wk" data-k="wk:${h.id}" data-on="${w.days.map(d => (d.hit ? 1 : 0)).join('')}" aria-label="${w.hits} of ${w.perWeek} days this week">${w.days.map((d, i) => `<span class="${d.hit ? 'on' : d.v > 0 ? 'part' : ''}${d.today ? ' today' : ''}">${WD[i][1]}</span>`).join('')}</div>`;
  }
  const DAYN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dayCls = d => (d.pre ? 'none' : d.fut ? 'fut' : d.hit ? 'ok' : d.v > 0 ? 'part' : 'zero');
  function weekStripHTML(h, w) {
    const check = h.type === 'check';
    return `<div class="wks">${w.days.map((d, i) => {
      const blank = d.pre || d.fut, val = blank ? '' : check ? (d.v ? '✓' : '–') : d.v ? String(d.v) : '–';
      return `<div class="${dayCls(d)}${d.today ? ' today' : ''}" role="img" aria-label="${esc(fmtDay(d.k))}: ${esc(blank ? 'not yet' : amtText(h, d.v))}"><b>${WD[i][1]}</b><span>${val}</span></div>`;
    }).join('')}</div>`;
  }
  function weekHistoryHTML(h) {
    const ws0 = weekStart(today()), start = h.plans[0] ? h.plans[0].start : h.created, hits = [0, 0, 0, 0, 0, 0, 0], seen = [0, 0, 0, 0, 0, 0, 0], rows = [];
    for (let j = 1; j <= 8; j++) {
      const ws = addDays(ws0, -7 * j);
      if (addDays(ws, 6) < start) break;
      const w = weekInfo(h, ws);
      w.days.forEach((d, i) => { if (!d.pre) { seen[i]++; if (d.hit) hits[i]++; } });
      if (j <= 5) rows.push(`<div class="wkr" role="img" aria-label="Week of ${esc(fmtDate(ws))}: ${w.hits} of ${w.perWeek} days"><span class="wl">${esc(fmtDate(ws))}</span>${w.days.map(d => `<i class="${dayCls(d)}"></i>`).join('')}<span class="wn${w.on ? ' on' : ''}">${w.hits}/${w.perWeek}${w.on ? ' ✓' : ''}</span></div>`);
    }
    if (!rows.length) return '';
    const usual = [0, 1, 2, 3, 4, 5, 6].filter(i => seen[i] >= 2 && hits[i] / seen[i] >= 0.5).sort((a, b) => hits[b] / seen[b] - hits[a] / seen[a] || a - b);
    const g = goalFor(h, today()), enough = !!g && g.perWeek < 7 && seen.some(n => n >= 2);
    const tip = !enough ? '' : usual.length ? `<p class="small">Your usual days: <b>${usual.map(i => DAYN[i]).join(', ')}</b>. Keeping the same days and time each week helps it become automatic.</p>`
      : enough ? '<p class="small">No set days yet. Picking the same days and time each week helps it become automatic.</p>' : '';
    return `<div class="lbl wkh">Past weeks</div><div class="wkr hd" aria-hidden="true"><span class="wl"></span>${WD.map(x => `<i>${x[1]}</i>`).join('')}<span class="wn"></span></div>${rows.join('')}${tip}`;
  }

  /* ---------- Today: habit cards ---------- */
  const card = (title, body, btns) => `<div class="card"><div class="lbl">${title}</div>${body}<div class="row-btns" style="justify-content:flex-start;margin-bottom:0">${btns}</div></div>`;
  const HELP_QUIT = '<p class="small">Two steps up in a row can mean the craving needs more than willpower. Nicotine patches or gum can take the edge off, and a doctor or pharmacist can help you pick. <a href="tel:18007848669">1-800-QUIT-NOW</a> is free coaching in the US, and it covers vaping.</p>';
  // What changed about a limit and why, the quit day question, and the offer of sober days.
  function limitCards() {
    const t = today();
    return active('cut').map(h => {
      const p = curPlan(h), L = p && h.phase !== 'measure' ? limitFor(h, t) : null, hid = `data-h="${h.id}"`, nm = esc(h.name);
      if (!(p && p.mode === 'days') && isAlcohol(h) && p && h.phase !== 'measure' && !h.soberSeen) {
        return card(`${nm}: sober days`, '<p class="small">You can now plan sober days Monday to Thursday, and a number set ahead for Friday and Saturday.</p>', `<button class="primary sm" data-act="limDrinks" ${hid}>Set it up</button><button class="ghost sm" data-act="limDrinksNo" ${hid}>Not now</button>`);
      }
      if (!p || p.mode !== 'adapt' || !(L > 0)) return '';
      let out = '';
      if (!p.seen && !p.quitDate && t < addDays(p.start, R.DAYS)) {
        const ok = `<button class="ghost sm" data-act="limOk" ${hid}>OK</button>`, undo = `<button class="ghost sm" data-act="limUndo" ${hid}>Undo, keep ${p.was}</button>`;
        if (p.why === 'ease') out = card(`Your ${nm} limit went up to ${L}`, `<p class="small">You went over on ${p.over} of the last 7 days${p.avg > p.was ? `, using about ${p.avg} a day` : ''}. ${p.was} was too much of a jump for now, so here's one you can keep. It drops again when you're ready.</p>${p.eases >= 2 && isNicotine(h) ? HELP_QUIT : ''}`, ok + undo);
        else if (p.why === 'drop') out = card(`Your ${nm} limit is now ${L}`, `<p class="small">You kept to it on ${p.good} of the last 7 days, so it came down from ${p.was}. If it's too hard, it eases off again.</p>`, ok + undo);
        else if (p.why === 'start') out = card(`Your ${nm} limit now follows how you're doing`, `<p class="small">It stays at ${L} for now. ${downTo(p) < L ? 'After 5 good days in a week it drops a little. ' : ''}If you go over on 4, it eases off to what you can manage.</p>`, ok);
      }
      if (atLast(p) && !p.last && !p.quitDate) out += card(`You're down to ${L}: pick your quit day`, '<p class="small">From here, one firm day works better than counting down 2, 1, 0. Choose one with a calm week after it.</p>', `<button class="primary sm" data-act="limQuit" ${hid}>Pick a day</button>`);
      return out;
    }).join('');
  }
  // "None" is worth a tap: a day with nothing logged could also be a day you forgot.
  function noneRow(h) {
    const t = today(), y = addDays(t, -1), p = curPlan(h);
    if (!adapts(h) && !(isNicotine(h) && limitFor(h, t) > 0)) return '';
    if (p && h.plans[0].start <= y && h.created <= y && !awayOn(h, y) && !loggedDay(h, y)) {
      return `<div class="hc-x small">Nothing logged yesterday. <button class="link small" data-act="limNone" data-h="${h.id}" data-k="${y}">I had none</button> · <button class="link small" data-act="fixDay" data-h="${h.id}" data-k="${y}">I forgot to log</button></div>`;
    }
    if (countOn(h, t) || nowMin() < 18 * 60) return '';
    return h.none && h.none[t] ? '<div class="hc-x small muted">None today ✓</div>' : `<div class="hc-x"><button class="link small" data-act="limNone" data-h="${h.id}" data-k="${t}">None today</button></div>`;
  }
  const planLine = h => { const x = ifThenFor(h)[0]; return x ? `<div class="hc-x small"><b>If</b> ${esc(x.when)}, <b>then</b> I will ${esc(x.action)}.</div>` : ''; };
  const sosRow = '<div class="hc-x"><button class="link small" data-act="goSOS">Open SOS ›</button></div>';
  const nextDrink = (h, k) => { for (let i = 1; i < 8; i++) { const d = addDays(k, i); if (drinkDay(h, d)) return i === 1 ? 'tomorrow' : WDN_LONG[dowOf(d)]; } return ''; };
  const WDN_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function soberCard(h, head, plusBtn) {
    const k = today(), L = limitFor(h, k), c = countOn(h, k), open = `<button class="hc-main" data-act="openHabit" data-h="${h.id}">`, u = n => `${n} ${esc(uWord(h, n))}`;
    if (L > 0) {
      const line = !c ? `Up to <b>${L}</b> tonight. That's decided now, before the first one.` : c < L ? `<b>${L - c}</b> left tonight` : c === L ? `<b>That's your ${L}. Done for tonight.</b>` : 'Past your number. Stopping now still helps, a lot.';
      return `<div class="hc"><div class="hc-row">${open}${head(`${c} of ${u(L)}`)}<div class="hbar"><i data-k="bar:${h.id}" style="width:${(clamp(c / L, 0, 1) * 100).toFixed(1)}%;background:${c >= L ? 'var(--warn)' : 'var(--accent)'}"></i></div>
        <div class="hc-s ${c >= L ? 'warnc' : ''}">${line}</div></button>${plusBtn('')}</div>${tagChipsHTML(h)}${c >= L ? planLine(h) + sosRow : ''}</div>`;
    }
    const sun = dowOf(k) === 0 && drankBefore(h, k) >= R.MOST ? "You've had your 2 drinking days." : `Next drinking day: ${nextDrink(h, k)}, up to ${curPlan(h).level}.`;
    return `<div class="hc${c ? '' : ' done'}"><div class="hc-row">${open}${head(c ? `${u(c)} today` : 'Sober day')}
      <div class="hc-s">${c ? `Sober day. ${c === 1 ? 'Stop at one, and' : 'Stop here, and'} the rest of your week still counts.` : sun}</div></button><button class="ghost sm" data-act="slip" data-h="${h.id}">Log a drink</button></div>${tagChipsHTML(h)}${c ? planLine(h) + sosRow : ''}
      ${canSunday(h) && !c ? `<div class="hc-x"><button class="link small" style="text-align:left" data-act="limSunday" data-h="${h.id}">Make today a drinking day instead of ${countOn(h, addDays(k, -1)) ? 'Friday' : 'Saturday'}? Until noon ›</button></div>` : ''}</div>`;
  }
  function cutCard(h) {
    const k = today(), c = countOn(h, k);
    const plusBtn = (cls, label) => `<button class="plus cut${cls}" data-act="log" data-h="${h.id}" aria-label="Log one ${esc(h.unit)}">${label || '+1'}</button>`;
    const head = (n) => `<div class="hc-t">${ico(h.icon)}<span class="nm">${esc(h.name)}</span>${n ? `<span class="hc-n">${n}</span>` : ''}</div>`;
    if (h.phase === 'measure') {
      const start = h.measureStart || k, dayNo = daysBetween(start, k) + 1, full = daysBetween(start, k);
      return `<div class="hc"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head(`${c} ${uWord(h, c)} today`)}
        <div class="hc-s">Counting your normal amount · day ${dayNo}${dayNo <= 3 ? ' of 3' : ''}</div>
        ${full >= 1 ? `<div class="hc-s okc"><b>Ready:</b> tap to build your plan</div>` : '<div class="hc-s">Use it like you normally would and log every one.</div>'}</button>${plusBtn('')}</div>${tagChipsHTML(h)}</div>`;
    }
    const L = limitFor(h, k);
    if (L == null) return `<div class="hc"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head('')}<div class="hc-s">No plan yet</div></button><button class="ghost sm" data-act="editPlan" data-h="${h.id}">Make a plan</button></div></div>`;
    if (soberPlan(h, k)) return soberCard(h, head, plusBtn);
    const info = stepInfo(h, k), day2 = cutDay(h, k);
    if (L === 0) {
      const ms = Math.max(0, Date.now() - quitSince(h));
      const d = Math.floor(ms / DAY), hh = Math.floor((ms % DAY) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
      return `<div class="hc done"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head('')}
        <div class="freesm">${d}<small>d</small> ${hh}<small>h</small> ${m}<small>m</small></div>
        <div class="hc-s">${isNicotine(h) ? 'Nicotine-free' : 'Free'} since your last one${c ? ` · ${plural(c, 'slip')} today` : ''}</div></button>
        <button class="ghost sm" data-act="slip" data-h="${h.id}">Log a slip</button></div>${tagChipsHTML(h)}</div>`;
    }
    const over = c > L, pct = c / L;
    const color = over ? (day2.line ? 'var(--warn)' : 'var(--c-over)') : pct >= 0.85 ? 'var(--warn)' : 'var(--accent)';
    let line, cls = '';
    if (over && day2.line) { cls = 'warnc'; line = day2.caught ? `<b>${c - L} over.</b> Stop by <b>${day2.line}</b> and your streak is safe.` : 'Stopping now still helps. Every one you skip makes tomorrow easier.'; }
    else if (over) { cls = 'badc'; line = `<b>${c - L} over</b> today's limit. Keep logging honestly.`; }
    else if (c === L) { cls = 'warnc'; line = "That's today's limit. Urge? Tap SOS."; }
    else if (h.pace) {
      const p = pace(L, c);
      if (c < p.allowed) line = `<b>${L - c}</b> left · on pace`;
      else { cls = 'warnc'; line = `<b>${L - c}</b> left · next fits at <b>${fmtTime(p.next)}</b>`; }
    } else line = `<b>${L - c}</b> left today`;
    const T = info.sc.T, q = quitKey(info.p), toQ = daysBetween(k, q);
    const ad = info.p.mode === 'adapt', stepLine = info.quit ? `At your goal: ${T}/day` : ad ? esc(aimText(info.p)) : `Step ${info.idx + 1} of ${info.sc.segs.length} · ${toQ === 1 ? `${T ? 'goal' : 'quit day'} tomorrow` : `${toQ} days to ${T ? 'goal' : 'quit'}`}`;
    const free = h.free > 0 ? ` · ${freeDaysThisWeek(h)} of ${h.free} ${freeWord(h)}` : '';
    return `<div class="hc${over && !day2.line ? ' over' : ''}"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head(`${c} of ${L} ${uWord(h, L)}`)}
      <div class="hbar"><i data-k="bar:${h.id}" style="width:${(clamp(pct, 0, 1) * 100).toFixed(1)}%;background:${color}"></i></div>
      <div class="hc-s ${cls}">${line}</div><div class="hc-s">${stepLine}${free}</div></button>${plusBtn(over && !day2.line ? ' over' : '')}</div>${tagChipsHTML(h) || takeMinute(h, over)}${over && day2.line ? sosRow : ''}${noneRow(h)}</div>`;
  }
  const durTxt = m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
  function clockCard(h) {
    const k = today(), s = clockStatus(h, k), cut = cutoffFor(h, k), m = outMin(h, k);
    const head = `<div class="hc-t">${ico(h.icon)}<span class="nm">${esc(h.name)}</span></div>`;
    let body, act = '', cls = '';
    if (s === 'open') {
      const late = nowMin() > cut;
      body = `<div class="hc-s">Clock out by <b>${fmtMin(cut)}</b>${late ? '' : ` · ${durTxt(Math.max(1, Math.round(cut - nowMin())))} to go`}</div>${late ? '<div class="hc-s warnc">Past your stop time. Wrap up and go.</div>' : ''}`;
      act = `<button class="primary sm" data-act="clockOut" data-h="${h.id}">Clock out</button>`;
    } else if (s === 'ok' || s === 'late') {
      cls = s === 'ok' ? ' done' : '';
      body = `<div class="hc-s">Clocked out at <b>${fmtMin(m)}</b></div><div class="hc-s ${s === 'ok' ? 'okc' : 'warnc'}">${s === 'ok' ? 'On time ✓' : `${Math.round(m - cut)} min past ${fmtMin(cut)}. Tomorrow's a new day.`}</div>`;
      act = `<button class="ghost sm" data-act="clockUndo" data-h="${h.id}">Undo</button>`;
    } else if (s === 'off') {
      cls = ' done';
      body = `<div class="hc-s">Day off. Enjoy it.</div>`;
      act = `<button class="ghost sm" data-act="workedOff" data-h="${h.id}">I worked</button>`;
    } else {
      body = `<div class="hc-s">Worked on a day off</div>`;
      act = `<button class="ghost sm" data-act="clockUndo" data-h="${h.id}">Undo</button>`;
    }
    let me = '';
    const mt = h.link && H(h.link);
    if ((s === 'ok' || s === 'late') && mt && !mt.archived && !hitOn(mt, k)) {
      const g = goalFor(mt, k);
      me = timerOn(mt)
        ? `<div class="tagbox"><b>${glyph(mt.icon)} ${esc(mt.name)} running</b> · <span class="tm" data-tm="${mt.id}">${mmss(Date.now() - timerOn(mt))}</span></div>`
        : `<div class="tagbox"><p style="margin:0 0 8px"><b>${esc(mt.name)} starts now.</b> ${g ? `${g.goal} min, ` : ''}guilt-free. It's part of the plan.</p><button class="primary sm" data-act="timerStart" data-h="${mt.id}">Start ${esc(mt.name.toLowerCase())} timer</button></div>`;
    }
    return `<div class="hc${cls}"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head}${body}</button>${act}</div>${me}</div>`;
  }
  function buildCard(h) {
    const k = today(), g = goalFor(h, k);
    if (!g) return '';
    const v = valOn(h, k), hit = v >= g.goal, w = weekInfo(h, k), run = timerOn(h);
    const check = h.type === 'check';
    const n = check ? `${w.hits} of ${w.perWeek} this week` : `${v} of ${g.goal} ${bUnit(h, g.goal)}`;
    const plan = ifThenFor(h)[0];
    let sub;
    if (missedYesterday(h)) sub = `<span class="warnc">Missed yesterday. Don't miss twice.</span>`;
    else if (plan && !hit) sub = esc(plan.when);
    else if (h.note && !hit) sub = esc(h.note);
    else { const st = buildStreak(h); sub = st.n ? streakText(st) : check ? (w.on ? 'Weekly goal hit ✓' : w.reachable ? `${plural(w.left, 'more day')} to go this week` : 'Fresh start next week') : ''; }
    let visual = '';
    if (check || g.perWeek < 7) visual = weekDots(h);
    else if (h.type === 'count' && g.goal <= 12) visual = `<div class="gdots" data-k="dots:${h.id}" data-on="${Array.from({ length: g.goal }, (_, i) => (i < v ? 1 : 0)).join('')}">${Array.from({ length: g.goal }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</div>`;
    else visual = `<div class="hbar"><i data-k="bar:${h.id}" style="width:${(clamp(v / g.goal, 0, 1) * 100).toFixed(1)}%;background:var(--accent)"></i></div>`;
    if (!check && g.perWeek < 7) sub = `${w.hits} of ${w.perWeek} days this week${w.on ? ' ✓' : ''}${sub ? ` · ${sub}` : ''}`;
    let act;
    if (check) act = `<button class="chk${v >= 1 ? ' on' : ''}" data-act="bCheck" data-h="${h.id}" aria-label="${v >= 1 ? 'Mark not done' : 'Mark done'}">✓</button>`;
    else if (run) act = `<button class="qbtn stop" data-act="timerStop" data-h="${h.id}" aria-label="Stop timer"><span class="tm" data-tm="${h.id}">${mmss(Date.now() - run)}</span> ■</button>`;
    else act = `<div class="acts"><button class="plus good" data-act="bAdd" data-h="${h.id}" aria-label="Add ${h.quick} ${esc(bUnit(h, h.quick))}">+${h.quick}</button>${h.timer ? `<button class="tbtn" data-act="timerStart" data-h="${h.id}" aria-label="Start timer">${glyph('▶')}</button>` : ''}</div>`;
    return `<div class="hc${hit ? ' done' : ''}" data-k="hc:${h.id}" data-done="${hit ? 1 : 0}"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">
      <div class="hc-t">${ico(h.icon)}<span class="nm">${esc(h.name)}</span><span class="hc-n">${n}</span>${hit ? '<span class="donechip">Done</span>' : ''}</div>
      ${visual}${sub ? `<div class="hc-s">${sub}</div>` : ''}</button>${act}</div></div>`;
  }
  function yesterdayCard() {
    const k = today(), y = addDays(k, -1), items = [];
    let stakes = '';
    active().forEach(h => {
      if (h.created > y || awayOn(h, y)) return;
      if (h.kind === 'cut') {
        const { L, c, ok, caught } = cutDay(h, y);
        if (L == null) return;
        items.push(`<span class="ychip ${ok ? 'ok' : caught ? '' : 'bad'}">${glyph(h.icon)} ${soberPlan(h, y) && !L ? (c ? `${c} on a sober day` : 'sober ✓') : `${c}/${L} ${ok ? '✓' : caught ? 'caught it' : '✗'}`}</span>`);
        if (!ok && !caught && S.stakes && !S.stakesSeen[`${h.id}:${y}`] && !stakes) {
          stakes = `<p class="small">${esc(h.name)} went over. You promised: <b>${esc(S.stakes)}</b>. Keep your word, then let it go. Today is a fresh start.</p><button class="ghost sm" data-act="stakesDone" data-h="${h.id}" data-k="${y}">Done</button>`;
        }
      } else if (h.kind === 'clock') {
        const s = clockStatus(h, y);
        if (s === 'pre') return;
        const label = { ok: 'on time ✓', late: 'late ✗', off: 'day off ✓', worked: 'worked ✗', none: 'not logged' }[s];
        items.push(`<span class="ychip ${clockHit(s) ? 'ok' : s === 'none' ? '' : 'bad'}">${glyph(h.icon)} ${label}</span>`);
      } else if (h.kind === 'build') {
        const g = goalFor(h, y);
        if (!g) return;
        // In a week plan a block that didn't happen moves to another day, so only a done one shows here.
        const pl = planOn(h, y);
        if (pl) { if (pl.done) items.push(`<span class="ychip ok">${glyph(h.icon)} ✓</span>`); return; }
        const hit = hitOn(h, y);
        if (g.perWeek >= 7 || hit) items.push(`<span class="ychip ${hit ? 'ok' : 'bad'}">${glyph(h.icon)} ${hit ? '✓' : '✗'}</span>`);
      } else {
        // { ok: true/false/null, text } from the kind's own file
        const c = kcall(h, 'ychip', y);
        if (c) items.push(`<span class="ychip ${c.ok === true ? 'ok' : c.ok === false ? 'bad' : ''}">${glyph(h.icon)} ${esc(c.text)}</span>`);
      }
    });
    if (!items.length) return '';
    return `<div class="card"><div class="lbl">Yesterday</div><div class="ychips">${items.join('')}</div>${stakes}</div>`;
  }
  function spendCard(h) {
    const k = today(), w = spendWeek(h, k);
    const head = n => `<div class="hc-t">${ico(h.icon)}<span class="nm">${esc(h.name)}</span>${n ? `<span class="hc-n">${n}</span>` : ''}</div>`;
    if (w.budget == null) return `<div class="hc"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head('')}<div class="hc-s">No budget yet</div></button><button class="ghost sm" data-act="editPlan" data-h="${h.id}">Set a budget</button></div></div>`;
    const over = w.spent > w.budget, pct = w.budget > 0 ? w.spent / w.budget : 1;
    const color = over ? 'var(--c-over)' : pct >= 0.85 ? 'var(--warn)' : 'var(--accent)';
    const daysLeft = 7 - daysBetween(w.ws, k);
    const line = over ? `<b>${cash(w.spent - w.budget)} over</b> this week's budget. Log it anyway.` : `<b>${cash(w.left)}</b> left · ${plural(daysLeft, 'day')} to go this week`;
    return `<div class="hc${over ? ' over' : ''}"><div class="hc-row"><button class="hc-main" data-act="openHabit" data-h="${h.id}">${head(`${cash(w.spent)} of ${cash(w.budget)}`)}
      <div class="hbar"><i data-k="bar:${h.id}" style="width:${(clamp(pct, 0, 1) * 100).toFixed(1)}%;background:${color}"></i></div>
      <div class="hc-s ${over ? 'badc' : ''}">${line}</div>${spentOn(h, k) > 0 || w.partial ? `<div class="hc-s">${[spentOn(h, k) > 0 ? `Today: ${cash(spentOn(h, k))}` : '', w.partial ? 'Part of a week, budget scaled to its days' : ''].filter(Boolean).join(' · ')}</div>` : ''}</button>
      <button class="plus cut" data-act="spendAdd" data-h="${h.id}" aria-label="Log spending">+$</button></div></div>`;
  }
  // A row of figures in one card, split by thin lines: [[value HTML, label], ...]
  const statCard = items => `<div class="card statcard">${items.map(([v, l]) => `<div><div class="tv">${v}</div><div class="tl">${esc(l)}</div></div>`).join('')}</div>`;
  const gearBtn = () => `<button class="gear" data-act="tab" data-tab="more" aria-label="Settings and help">${glyph('⚙')}</button>`;
  /* ---------- Today: summary ---------- */
  // Good habits that count on day d, by the same rule as the old "x of y done" chip.
  // A week plan (planner.js) can say a habit is due only on the days it's planned, and when its block is done.
  function planOn(h, d) { for (const f of EXT.plan) { try { const r = f(h, d); if (r) return r; } catch (e) { /* ignore */ } } return null; }
  // A day let go in the week plan, or spent in the archive: it neither adds to a streak nor breaks it.
  const letGo = (h, d) => { if (awayOn(h, d)) return true; const r = planOn(h, d); return !!(r && r.off); };
  const doneOn = (h, d) => { const r = planOn(h, d); return r ? !!r.done : hitOn(h, d); };
  const dueOn = (builds, d) => builds.filter(h => { const r = planOn(h, d); if (r) return !!r.due; const g = goalFor(h, d); return g && (g.perWeek >= 7 || hitOn(h, d) || !weekInfo(h, d).on); });
  function arcRing(frac, size, sw, key) {
    const r = (size - sw) / 2, c = 2 * Math.PI * r, m = size / 2, len = clamp(frac, 0, 1) * c;
    return `<svg class="mring" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle class="track" cx="${m}" cy="${m}" r="${r}" stroke-width="${sw}"/><circle class="prog" cx="${m}" cy="${m}" r="${r}" stroke-width="${sw}"${key ? ` data-k="${key}"` : ''} style="stroke-dasharray:${len.toFixed(2)} ${c.toFixed(2)}${len > 0 ? '' : ';opacity:0'}" transform="rotate(-90 ${m} ${m})"/></svg>`;
  }
  function summaryCard(builds, k) {
    const due = dueOn(builds, k);
    if (!due.length) return '';
    const left = due.filter(h => !doneOn(h, k)), done = due.length - left.length, nm = left.map(h => h.name);
    const next = !nm.length ? "Everything's done for today." : nm.length === 1 ? `${nm[0]} is next.` : nm.length === 2 ? `${nm[0]} and ${nm[1]} are next.` : `${nm[0]}, ${nm[1]} and ${nm.length - 2} more are next.`;
    const ws = weekStart(k);
    const cells = WD.map((w, i) => {
      const d = addDays(ws, i), fut = d > k, du = fut ? [] : dueOn(builds, d), n = du.length, dn = du.filter(h => doneOn(h, d)).length;
      const say = `${fmtDay(d)}: ${fut ? 'still to come' : n ? `${dn} of ${n} done` : 'nothing due'}`;
      const tag = fut ? 'div' : 'button', how = fut ? `role="img" aria-label="${esc(say)}"` : `data-act="dayOpen" data-k="${d}" aria-label="${esc(say)}. Show this day"`;
      return `<${tag} class="wd${d === k ? ' today' : ''}${fut ? ' fut' : ''}${n && dn === n ? ' full' : ''}" ${how}><span class="wl">${w[1]}</span><span class="wn">${Number(d.slice(8))}</span>${arcRing(n ? dn / n : 0, 24, 4, `wd:${d}`)}</${tag}>`;
    }).join('');
    const all = done === due.length;
    return `<div class="card sumcard" data-k="sum" data-done="${all ? 1 : 0}"><div class="sum-top"><div class="sum-ring">${arcRing(done / due.length, 64, 7, 'sumring')}<span class="sum-n">${all ? `<span class="sum-ok"><svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-label="All done"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>` : `<b>${done}</b>/${due.length}`}</span></div>
      <div class="grow"><div class="sum-t">${done} of ${due.length} done today</div><div class="muted small">${esc(next)}</div></div></div>
      <div class="wstrip">${cells}</div></div>`;
  }
  function todayHTML() {
    const k = today(), cuts = active('cut'), clocks = active('clock'), spends = active('spend'), builds = active('build');
    const others = active().filter(kx), oc = others.map(h => kcall(h, 'card') || '').join('');
    if (!active().length) {
      return `${installBanner()}<div class="hdr"><div><div class="eyebrow">${esc(fmtDay(k))}</div><h1>Today</h1></div><div class="hdr-r">${gearBtn()}</div></div>
        ${emptyHTML('🪜', 'No habits yet', "Your habits and today's steps show up here. Start with one to cut down and one or two easy ones to build.", '<button class="primary" data-act="openAdd">Add a habit</button>')}`;
    }
    const saved = totalSaved();
    let best = { n: 0, unit: 'day' };
    builds.forEach(h => { const s = buildStreak(h); if (s.n > best.n) best = s; });
    cuts.forEach(h => { const s = cutStreak(h); if (s.cur > best.n) best = { n: s.cur, unit: 'day' }; });
    const tiles = [];
    if (cuts.length || spends.length) tiles.push([money(saved), 'saved so far']);
    if (cuts.length || clocks.length || spends.length) tiles.push([winsOn(k), 'urges beaten today']);
    tiles.push([best.n, `best ${best.unit} streak going`]);
    const extra = EXT.today.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('');
    const top = EXT.todayTop.map(f => { try { return f() || ''; } catch (e) { console.error(e); return ''; } }).join('');
    const own = h => EXT.own.some(f => { try { return !!f(h); } catch (e) { return false; } });
    const shownB = builds.filter(h => !own(h));
    return `${installBanner()}
      <div class="hdr"><div><div class="eyebrow">${esc(fmtDay(k))}</div><h1>Today</h1></div><div class="hdr-r">${gearBtn()}</div></div>
      ${summaryCard(builds, k)}
      ${limitCards()}
      ${top}
      ${cuts.length || clocks.length || spends.length ? `<div class="sec">Cutting back</div>${cuts.map(cutCard).join('')}${clocks.map(clockCard).join('')}${spends.map(spendCard).join('')}
        <button class="sosbtn" data-act="goSOS">${glyph('🌊')} Urge? Ride it out with SOS</button>` : ''}
      ${shownB.length || oc ? `<div class="sec">Building</div>${oc}${shownB.map(buildCard).join('')}` : ''}
      <button class="ghost block addrow" data-act="openAdd">+ Add a habit</button>
      ${backupCard()}
      ${extra}
      ${statCard(tiles)}
      ${EXT.tiles.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('')}
      ${yesterdayCard()}
      ${checkinCard(k)}
      ${EXT.ci.map(f => { try { return f(k) || ''; } catch (e) { return ''; } }).join('')}
      ${whyCard('today')}`;
  }

  /* ---------- Habits list ---------- */
  function habitStatus(h) {
    const k = today();
    if (h.kind === 'cut') {
      if (h.phase === 'measure') return 'Counting your normal amount';
      const L = limitFor(h, k);
      if (L == null) return 'No plan yet';
      const p = curPlan(h), q = quitKey(p);
      if (p.mode === 'days') return L ? `${countOn(h, k)}/${L} tonight` : countOn(h, k) ? `${countOn(h, k)} on a sober day` : 'Sober day';
      if (L === 0) return `Free since ${fmtDate(q)}`;
      if (p.mode === 'adapt') return `${countOn(h, k)}/${L} today · ${p.quitDate ? `quit ${fmtDate(q)}` : p.target >= L ? 'at your goal' : atLast(p) ? (p.last ? 'as low as it goes' : 'pick a quit day') : `${p.target ? 'goal' : 'quit'} ${aboutDay(q)}`}`;
      return `${countOn(h, k)}/${L} today · ${sched(p).T ? 'goal' : 'quit'} ${fmtDate(q)}`;
    }
    if (h.kind === 'clock') return `Clock out by ${fmtMin(cutoffFor(h, k))}`;
    if (h.kind === 'spend') { const w = spendWeek(h, k); return w.budget == null ? 'No budget yet' : `${cash(w.spent)} of ${cash(w.budget)} this week`; }
    if (!BASE[h.kind]) return kcall(h, 'status') || '';
    const g = goalFor(h, k);
    if (!g) return '';
    const w = weekInfo(h, k);
    return h.type === 'check' ? `${w.hits} of ${w.perWeek} days this week` : `${amtText(h, valOn(h, k))} of ${g.goal} today${g.perWeek < 7 ? ` · ${w.hits}/${w.perWeek} days` : ''}`;
  }
  function habitsHTML() {
    const list = active(), arch = S.habits.filter(h => h.archived);
    const groups = [[h => h.kind === 'cut' || h.kind === 'clock' || h.kind === 'spend', 'Cutting back'], [h => h.kind === 'build' || !BASE[h.kind], 'Building']];
    const top = EXT.habitsTop.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('');
    return `<div class="hdr"><div><div class="eyebrow">Since ${esc(fmtDate(trackStart()))}</div><h1>Habits</h1></div><div class="hdr-r"><span class="chip-s">${list.length} active</span>${gearBtn()}</div></div>
      ${top ? `<div class="card list-card navlist">${top}</div>` : ''}
      ${progressHTML()}
      ${groups.map(([is, label]) => { const g = list.filter(is); return g.length ? `<h2 class="gh">${label}</h2><div class="card list-card">${g.map(h => `<button class="hrow" data-act="openHabit" data-h="${h.id}">${ico(h.icon)}<span class="grow"><b>${esc(h.name)}</b><small>${esc(habitStatus(h))}</small></span><span class="chev">›</span></button>`).join('')}</div>` : ''; }).join('')}
      ${list.length ? '' : emptyHTML('🌱', 'No habits yet', 'Every habit you cut down or build up shows up here, with its plan and progress.')}
      <button class="primary block" data-act="openAdd">+ Add a habit</button>
      <div class="card"><div class="lbl">One at a time</div><p class="small">Trying to change everything at once is the most common way people stall. Add a new habit once your current ones have felt steady for about two weeks.</p></div>
      ${accountabilityHTML()}
      ${arch.length ? `<h2 class="gh">Archived</h2><div class="card list-card">${arch.map(h => `<div class="hrow">${ico(h.icon)}<span class="grow"><b>${esc(h.name)}</b><small>History kept</small></span><button class="ghost sm" data-act="unarchive" data-h="${h.id}">Restore</button><button class="x" data-act="delHabit" data-h="${h.id}" aria-label="Delete ${esc(h.name)} permanently">${glyph('🗑')}</button></div>`).join('')}</div>` : ''}`;
  }
  function libraryHTML(mode) {
    const groups = [['To cut down', TPL_ORDER.filter(t => TPL[t].kind === 'cut')], ['Time and money', TPL_ORDER.filter(t => TPL[t].kind === 'clock' || TPL[t].kind === 'spend')], ['To build', TPL_ORDER.filter(t => TPL[t].kind === 'build' || (!BASE[TPL[t].kind] && EXT.kinds[TPL[t].kind]))]];
    const has = tid => !CUSTOM[tid] && S.habits.some(h => h.tpl === tid && !h.archived);
    return groups.map(([label, ids]) => `<div class="lbl" style="margin-top:14px">${label}</div><div class="lib">${ids.map(tid => {
      const t = TPL[tid], name = t.name || (tid === 'cutOther' ? 'Something else' : 'Something else');
      if (mode === 'pick') return `<button class="${setup.picks.includes(tid) ? 'on' : ''}" data-act="pickT" data-t="${tid}">${ico(t.icon)}<span><b>${esc(name)}</b><small>${esc(t.desc)}</small></span></button>`;
      const added = has(tid);
      return `<button class="${added ? 'added' : ''}" ${added ? 'disabled' : `data-act="addTpl" data-t="${tid}"`}>${ico(t.icon)}<span><b>${esc(name)}</b><small>${added ? 'Already added' : esc(t.desc)}</small></span></button>`;
    }).join('')}</div>`).join('');
  }
  function openAdd() {
    const n = active().length;
    modal(`<h2>Add a habit</h2>
      ${n >= 5 ? `<p class="warnmsg">You already have ${n} habits going. You'll do better adding one at a time, once the others feel steady.</p>` : '<p class="muted small">Pick one. You can always add more later.</p>'}
      ${libraryHTML('add')}
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Close</button></div>`);
  }
  function openDraftModal(title, sub, saveAct, extra) {
    modal(`<h2>${title}</h2>${sub ? `<p class="muted small">${sub}</p>` : ''}<div id="pe-wrap">${editorHTML(draft)}</div>
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" data-act="${saveAct}">Save</button></div>${extra || ''}`);
  }

  /* ---------- habit pages ---------- */
  function pageHead(h, eyebrow, chip) {
    return `<button class="back" data-act="tab" data-tab="habits">‹ Habits</button>
      <div class="phead">${ico(h.icon, 'lg')}<div class="grow"><div class="eyebrow">${eyebrow}</div><h1>${esc(h.name)}</h1>${chip ? `<div class="phead-c">${chip}</div>` : ''}</div></div>`;
  }
  // A bar from the baseline: 4px rounded data-end, square at the baseline (top < bot, in SVG units).
  function barD(x, w, top, bot) {
    const r = Math.max(0, Math.min(4, w / 2, bot - top)), f = v => v.toFixed(1);
    return `M${f(x)} ${f(bot)}V${f(top + r)}Q${f(x)} ${f(top)} ${f(x + r)} ${f(top)}H${f(x + w - r)}Q${f(x + w)} ${f(top)} ${f(x + w)} ${f(top + r)}V${f(bot)}Z`;
  }
  // One day's (or week's) bar against its limit: up to the limit in green, any part over it in coral above a
  // 2px gap, so "over" shows by where it sits as well as by colour. more: a goal to reach instead of a limit.
  function limitBar(x, w, c, L, y, more, cls) {
    if (!c) return '';
    const b = y(0), t = y(c), ex = cls ? ' ' + cls : '';
    if (L == null) return `<path class="b-n${ex}" d="${barD(x, w, t, b)}"/>`;
    if (more || c <= L) return `<path class="${!more || c >= L ? 'b-ok' : 'b-n'}${ex}" d="${barD(x, w, t, b)}"/>`;
    if (L <= 0) return `<path class="b-over${ex}" d="${barD(x, w, t, b)}"/>`;
    const yl = y(L), gap = Math.min(2, (yl - t) / 2), f = v => v.toFixed(1);
    return `<path class="b-ok${ex}" d="M${f(x)} ${f(b)}V${f(yl)}H${f(x + w)}V${f(b)}Z"/><path class="b-over${ex}" d="${barD(x, w, t, yl - gap)}"/>`;
  }
  function stairSVG(h, p, withActual) {
    const sc = sched(p);
    const W = 340, H2 = 160, pl = 30, pb = 22, pt = 12, pr = 8;
    const total = Math.max(sc.quitIdx + Math.max(2, Math.round(sc.quitIdx * 0.08)), 7);
    const ti = daysBetween(p.start, today());
    let maxY = p.level;
    const acts = [];
    if (withActual && h) {
      for (let i = 0; i <= Math.min(ti, total - 1); i++) {
        const k = addDays(p.start, i), c = countOn(h, k);
        acts.push({ i, c, L: limitFor(h, k) });
        if (c > maxY) maxY = c;
      }
    }
    maxY = Math.max(1, maxY) * 1.08;
    const x = i => pl + (i / total) * (W - pl - pr);
    const y = v => pt + (1 - v / maxY) * (H2 - pt - pb);
    const f = v => v.toFixed(1);
    let d = `M${f(x(0))},${f(y(sc.segs.length ? sc.segs[0].limit : sc.T))}`;
    sc.segs.forEach(s => { d += ` L${f(x(s.start))},${f(y(s.limit))} L${f(x(s.end))},${f(y(s.limit))}`; });
    d += ` L${f(x(sc.quitIdx))},${f(y(sc.T))} L${f(x(total))},${f(y(sc.T))}`;
    const area = `${d} L${f(x(total))},${f(y(0))} L${f(x(0))},${f(y(0))} Z`;
    const slot = (W - pl - pr) / total, bw = Math.max(1.5, slot * 0.62);
    let bars = '';
    acts.forEach(a => { bars += limitBar(x(a.i) + (slot - bw) / 2, bw, a.c, a.L, y, false, a.i === ti ? 'b-today' : ''); });
    const over = acts.filter(a => a.L != null && a.c > a.L).length, under = acts.filter(a => a.L != null && a.c <= a.L).length;
    const top = Math.round(maxY / 1.08), qx = x(sc.quitIdx);
    return `<svg class="chart" viewBox="0 0 ${W} ${H2}" role="img" aria-label="Step-down schedule${acts.length ? `, with ${plural(under, 'day')} under the limit and ${over} over so far` : ''}">
      <line class="base" x1="${pl}" x2="${W - pr}" y1="${f(y(0))}" y2="${f(y(0))}"/>
      <path class="stair-area" d="${area}"/>${bars}<path class="stair" d="${d}"/>
      ${withActual && ti >= 0 && ti < total ? `<line class="todayline" x1="${f(x(ti + 0.5))}" x2="${f(x(ti + 0.5))}" y1="${pt}" y2="${f(y(0))}"/>` : ''}
      <text class="ax" x="${pl - 5}" y="${f(y(top) + 3)}" text-anchor="end">${top}</text>
      <text class="ax" x="${pl - 5}" y="${f(y(0) + 3)}" text-anchor="end">0</text>
      <text class="ax" x="${pl}" y="${H2 - 5}">${esc(fmtDate(p.start))}</text>
      <text class="ax" x="${f(Math.min(qx, W - pr - 20))}" y="${H2 - 5}" text-anchor="${qx > W - 60 ? 'end' : 'middle'}">${sc.T ? 'Goal' : 'Quit'} ${esc(fmtDate(quitKey(p)))}</text>
    </svg>`;
  }
  function barsSVG(days, more, unit) {
    const W = 340, H2 = 150, pl = 30, pb = 20, pt = 10, pr = 4, n = days.length;
    const maxY = Math.max(more ? 1 : 10, ...days.map(d => Math.max(d.c, d.L || 0))) * 1.1;
    const slot = (W - pl - pr) / n, bw = Math.min(22, Math.max(4, slot * 0.62));
    const y = v => pt + (1 - v / maxY) * (H2 - pt - pb);
    const f = v => v.toFixed(1), t = today();
    let g = `<line class="base" x1="${pl}" x2="${W - pr}" y1="${f(y(0))}" y2="${f(y(0))}"/>`;
    let hit = 0, judged = 0;
    days.forEach((d, j) => {
      const x = pl + j * slot + (slot - bw) / 2;
      if (d.L != null) { judged++; if (more ? d.c >= d.L : d.c <= d.L) hit++; }
      g += limitBar(x, bw, d.c, d.L, y, more, d.k === t ? 'b-today' : '');
      if (d.L != null) g += `<line class="lim" x1="${f(x - 2)}" x2="${f(x + bw + 2)}" y1="${f(y(d.L))}" y2="${f(y(d.L))}"/>`;
      if (n <= 14 || j % 2 === 0) g += `<text class="ax" x="${f(x + bw / 2)}" y="${H2 - 5}" text-anchor="middle">${parseKey(d.k).getDate()}</text>`;
    });
    const top = Math.round(maxY / 1.1);
    g += `<text class="ax" x="${pl - 5}" y="${f(y(top) + 3)}" text-anchor="end">${top}</text><text class="ax" x="${pl - 5}" y="${f(y(0) + 3)}" text-anchor="end">0</text>`;
    const say = `Last ${plural(n, unit || 'day')}${judged ? `: ${hit} ${more ? 'reached the goal' : unit === 'week' ? 'on budget' : 'under the limit'}, ${judged - hit} ${more ? 'did not' : 'over'}` : ''}`;
    return `<svg viewBox="0 0 ${W} ${H2}" class="chart" role="img" aria-label="${esc(say)}">${g}</svg>`;
  }
  function calendarHTML(h) {
    const k = today(), ts = h.created;
    const s0 = addDays(weekStart(k), -28);
    let cells = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<div class="h">${d}</div>`).join('');
    for (let i = 0; i < 35; i++) {
      const d = addDays(s0, i);
      let cls = 'none', label = '';
      if (d > k) cls = 'fut';
      else if (d >= ts) {
        if (h.kind === 'cut') { const { L, c, ok, caught } = cutDay(h, d); cls = L == null ? 'meas' : ok ? 'ok' : caught ? 'part' : 'bad'; label = `${c} ${uWord(h, c)}${caught ? ', caught it' : ''}`; }
        else if (h.kind === 'clock') { const s = clockStatus(h, d); cls = { ok: 'ok', off: 'off', late: 'bad', worked: 'bad', none: 'zero', open: 'zero', pre: 'none' }[s]; label = s; }
        else { const v = valOn(h, d); cls = hitOn(h, d) ? 'ok' : v > 0 ? 'part' : 'zero'; label = amtText(h, v); }
      }
      if (d === k) cls += ' today';
      const click = d <= k && d >= ts;
      cells += `<${click ? 'button' : 'div'} class="c ${cls}" ${click ? `data-act="habitDay" data-h="${h.id}" data-k="${d}" aria-label="${esc(fmtDay(d))}: ${esc(label)}"` : ''}>${parseKey(d).getDate()}</${click ? 'button' : 'div'}>`;
    }
    return `<div class="cal">${cells}</div>`;
  }
  function triggerStats(h, days) {
    const since = dayStartTs(addDays(today(), -(days - 1)));
    const m = {};
    let tagged = 0, total = 0;
    for (let j = h.ts.length - 1; j >= 0; j--) {
      const t = h.ts[j];
      if (t < since) break;
      total++;
      const g = h.tags[t];
      if (g) { m[g] = (m[g] || 0) + 1; tagged++; }
    }
    return { list: Object.entries(m).sort((a, b) => b[1] - a[1]), tagged, total };
  }
  function hoursSVG(h) {
    const since = dayStartTs(addDays(today(), -6));
    const hr = new Array(24).fill(0);
    for (let j = h.ts.length - 1; j >= 0 && h.ts[j] >= since; j--) hr[new Date(h.ts[j]).getHours()]++;
    const max = Math.max(1, ...hr), W = 340, H2 = 90, pb = 16, slot = W / 24;
    let g = '';
    hr.forEach((v, i) => {
      const bh = (v / max) * (H2 - pb - 4);
      if (v) g += `<path class="b-n" d="${barD(i * slot + 1.5, slot - 3, H2 - pb - bh, H2 - pb)}"/>`;
    });
    [[0, '12a'], [6, '6a'], [12, '12p'], [18, '6p']].forEach(([i, l]) => { g += `<text class="ax" x="${(i * slot + 2).toFixed(1)}" y="${H2 - 3}">${l}</text>`; });
    return `<svg viewBox="0 0 ${W} ${H2}" class="chart" role="img" aria-label="By hour, last 7 days"><line class="base" x1="0" x2="${W}" y1="${H2 - pb}" y2="${H2 - pb}"/>${g}</svg>`;
  }
  function ifThenCard(h) {
    const list = ifThenFor(h), cut = h.kind === 'cut';
    return `<div class="card"><div class="lbl">${cut ? 'If-then plans' : 'When and where'}</div>
      <p class="muted small">${cut ? 'Decide now what you\'ll do in your riskiest moments.' : 'Tie it to something you already do every day.'}</p>
      ${list.length ? list.map(x => `<div class="it"><div>${cut ? `<b>If</b> ${esc(x.when)}, <b>then</b> I will ${esc(x.action)}.` : `<b>${esc(x.when)}</b>, I will ${esc(x.action)}.`}</div><button class="x" data-act="delIfThen" data-i="${S.ifThen.indexOf(x)}" aria-label="Delete plan">✕</button></div>`).join('') : ''}
      <button class="ghost block" style="margin-top:8px" data-act="addIfThen" data-h="${h.id}">+ Add a plan</button></div>`;
  }
  function settingsCard(h) {
    const f = (label, path, val, attrs) => `<label class="fld"><span>${label}</span><input data-hb="${path}" data-h="${h.id}" value="${esc(val)}" ${attrs || ''}></label>`;
    let extra = '';
    if (h.kind === 'cut') {
      const m = h.money;
      extra = `<div class="grid2">${f('One is called', 'unit', h.unit)}${f('Many are called', 'units', h.units)}</div>
        <div class="fld"><span>Pacing (spread across your waking hours)</span><div class="seg"><button class="${h.pace ? 'on' : ''}" data-act="hset" data-h="${h.id}" data-f="pace" data-v="1">On</button><button class="${h.pace ? '' : 'on'}" data-act="hset" data-h="${h.id}" data-f="pace" data-v="0">Off</button></div></div>
        ${m.kind === 'pack' ? `<div class="grid2">${f('Price per vape ($)', 'money.price', m.price, 'type="number" inputmode="decimal" step="0.01"')}${f('Sales tax (%)', 'money.tax', m.tax, 'type="number" inputmode="decimal" step="0.1"')}
          ${f('Vapes per week', 'money.perWeek', m.perWeek, 'type="number" inputmode="decimal" step="0.5"')}${f(`Baseline ${esc(h.units)}/day`, 'baseline', h.baseline || '', 'type="number" inputmode="numeric"')}</div>`
          : `<div class="grid2">${f(`Cost per ${esc(h.unit)} ($)`, 'money.price', m.price || '', 'type="number" inputmode="decimal" step="0.01"')}${f(`Baseline ${esc(h.units)}/day`, 'baseline', h.baseline || '', 'type="number" inputmode="numeric"')}</div>`}
        <label class="fld"><span>${isAlcohol(h) ? 'Dry days' : 'Days with none'} each week (goal)</span><select data-hb="free" data-h="${h.id}" data-num="1">${optsHTML([0, 1, 2, 3, 4, 5, 6, 7], h.free, n => (n === 0 ? 'No goal' : n))}</select></label>
        <p class="small muted" data-live="cost:${h.id}">${costText(h)}</p>`;
    } else if (h.kind === 'spend') {
      extra = `${f('Categories (separate with commas)', 'cats', h.cats.join(', '))}${f('What you used to spend a week ($)', 'baseline', h.baseline || '', 'type="number" inputmode="decimal"')}`;
    } else if (h.kind === 'clock') {
      const opts = active('build').filter(b => b.type === 'min');
      extra = `<div class="fld"><span>Work days</span><div class="daypick">${WD.map(([v, l]) => `<button class="${h.workdays.includes(v) ? 'on' : ''}" data-act="hday" data-h="${h.id}" data-v="${v}" aria-label="${WDN[v]}">${l}</button>`).join('')}</div></div>
        <label class="fld"><span>After I clock out, start</span><select data-hb="link" data-h="${h.id}"><option value="">Nothing</option>${opts.map(b => `<option value="${b.id}" ${h.link === b.id ? 'selected' : ''}>${glyph(b.icon)} ${esc(b.name)}</option>`).join('')}</select></label>`;
    } else if (!BASE[h.kind]) {
      extra = kcall(h, 'settings') || '';
    } else {
      extra = `${h.type !== 'check' ? `<label class="fld"><span>Quick add button</span><input data-hb="quick" data-h="${h.id}" type="number" inputmode="numeric" min="1" value="${h.quick}"></label>` : ''}
        ${h.type === 'min' ? `<div class="fld"><span>Timer button</span><div class="seg"><button class="${h.timer ? 'on' : ''}" data-act="hset" data-h="${h.id}" data-f="timer" data-v="1">On</button><button class="${h.timer ? '' : 'on'}" data-act="hset" data-h="${h.id}" data-f="timer" data-v="0">Off</button></div></div>` : ''}
        ${f('Swap to suggest during an urge (optional)', 'swap', h.swap, 'placeholder="Walk for 5 minutes"')}`;
    }
    return `<div class="card"><h2>Settings</h2><div class="grid2">${f('Name', 'name', h.name)}${f('Icon', 'icon', h.icon, 'maxlength="4"')}</div>${extra}</div>
      <button class="ghost block danger" data-act="archive" data-h="${h.id}">Archive this habit</button>`;
  }
  function costText(h) {
    const pu = perUnit(h), w = weeklySpend(h);
    if (!(pu > 0)) return 'Add a cost to see money saved.';
    return `About <b>${money(w)}</b> a week at your baseline · <b>${money(w / 7 * 365)}</b> a year · <b>$${pu < 0.1 ? pu.toFixed(3) : pu.toFixed(2)}</b> per ${esc(h.unit)}`;
  }
  // The habit page for a limit that adapts: this week, the changes so far, and how it works.
  function adaptWeekCard(h) {
    const p = curPlan(h), t = today(), r = judgeWeek(h), L = limitFor(h, t), wait = daysBetween(t, p.next);
    const say = p.quitDate ? 'It stays the same until your quit day.' : wait > 0 ? `It can change again in ${plural(wait, 'day')}.` : r.good < R.DROP && r.over < R.EASE ? 'It stays the same for now, and it checks again tomorrow.' : r.over >= R.EASE ? "It's already as high as where you started. That's a sign to get some help with this, not to give up." : p.last && atLast(p) ? "This is as low as it goes. If you feel fine on days without a drink, sober days are the next step. If you don't, talk to a doctor first." : "You're where you want to be.";
    return `<div class="card"><div class="lbl">How the last 7 days went</div><p class="small">Within your limit on <b>${r.good}</b>, over on <b>${r.over}</b>${r.known < 7 ? `, nothing logged on <b>${7 - r.known}</b>` : ''}. ${say}</p>
      ${cutDay(h, t).line ? `<p class="small">Second line: <b>${cutDay(h, t).line}</b>. Go over but stop by then, and your streak pauses instead of ending.</p>` : ''}
      ${(p.eases >= 2 || (wait <= 0 && r.over >= R.EASE)) && isNicotine(h) ? HELP_QUIT : ''}
      ${atLast(p) && !p.last ? `<div class="row-btns" style="justify-content:flex-start;margin-bottom:0"><button class="${p.quitDate ? 'ghost' : 'primary'} sm" data-act="limQuit" data-h="${h.id}">${p.quitDate ? 'Change my quit day' : 'Pick my quit day'}</button></div>` : ''}</div>`;
  }
  function limitLog(h) {
    const say = { ease: p => `eased off from ${p.was}`, drop: p => `down from ${p.was}`, undo: () => 'you undid a change', start: () => 'started adapting', plan: () => 'you changed the plan' };
    const rows = h.plans.filter(p => p.mode === 'adapt').slice(-12).reverse().map(p => `<li><span class="sl">${p.level}</span><span>${fmtDate(p.start)}</span><span class="sr">${(say[p.why] || say.plan)(p)}</span></li>`);
    return `<div class="card"><div class="lbl">Your limit so far</div><ul class="steps">${rows.join('')}</ul></div>`;
  }
  function soberWeekCard(h) {
    const k = today(), ws = weekStart(k), p = curPlan(h);
    return `<div class="card"><div class="lbl">This week</div><ul class="pv-list">${[0, 1, 2, 3, 4, 5, 6].map(i => { const d = addDays(ws, i), c = countOn(h, d), L = d < p.start ? null : limitFor(h, d); return `<li><span>${fmtDay(d)}${d === k ? ' · <b>today</b>' : ''}</span><b>${d > k ? (L ? `up to ${L}` : 'sober') : L ? `${c} of ${L}` : c ? `${c} ${esc(uWord(h, c))}` : 'sober'}</b></li>`; }).join('')}</ul></div>`;
  }
  function cutPageHTML(h) {
    const k = today();
    if (h.phase === 'measure') {
      const start = h.measureStart || k, done = [];
      for (let d = start; d < k; d = addDays(d, 1)) done.push({ d, c: countOn(h, d) });
      const avg = done.length ? Math.round(done.reduce((a, b) => a + b.c, 0) / done.length) : 0;
      return `${pageHead(h, 'Finding your baseline', '<span class="chip-s">No limit yet</span>')}
        <div class="card"><p>Use it like you normally would and log <b>every</b> one on the Today screen. Your real number makes a plan you can actually follow.</p>
        <p class="small muted">Today so far: <b>${countOn(h, k)}</b> ${esc(h.units)}</p></div>
        ${done.length ? `<div class="card"><div class="lbl">Baseline so far</div><ul class="pv-list">${done.map(x => `<li><span>${fmtDay(x.d)}</span><b>${x.c} ${esc(uWord(h, x.c))}</b></li>`).join('')}</ul><p>Average: <b>${avg}</b> a day</p></div>` : ''}
        ${done.length >= 3 && avg > 0 ? `<button class="primary block" data-act="buildFromBaseline" data-h="${h.id}">Build my plan from ${avg} a day</button>`
          : done.length >= 1 && avg > 0 ? `<button class="ghost block" data-act="buildFromBaseline" data-h="${h.id}">Build my plan now (${plural(done.length, 'day')} of data)</button>`
            : '<p class="muted small center">Your plan unlocks after your first full day of counting.</p>'}
        <div class="row-btns"><button class="ghost sm" data-act="undoCut" data-h="${h.id}">↶ Undo last</button><button class="ghost sm" data-act="addSeveral" data-h="${h.id}">+ Add several</button></div>
        ${settingsCard(h)}`;
    }
    const p = curPlan(h);
    if (!p) return `${pageHead(h, 'Cutting down')}${emptyHTML('🪜', 'No plan yet', 'A plan gives you a daily limit that steps down to your goal. Your steps and progress show up here.', `<button class="primary" data-act="editPlan" data-h="${h.id}">Make a plan</button>`)}${settingsCard(h)}`;
    const sc = sched(p), q = quitKey(p), i = daysBetween(p.start, k), toQ = daysBetween(k, q), T = sc.T;
    const curIdx = sc.segs.findIndex(s => i >= s.start && i < s.end);
    const L = limitFor(h, k), c = countOn(h, k), sv = savings(h), st = cutStreak(h);
    const rows = sc.segs.map((s, j) => {
      const from = addDays(p.start, s.start), to = addDays(p.start, s.end - 1);
      const status = i >= s.end ? 'done' : j === curIdx ? 'now' : 'next';
      let res = '';
      if (status !== 'next') {
        let under = 0, n = 0, sum = 0;
        for (let dd = s.start; dd <= Math.min(s.end - 1, i - 1); dd++) { const cc = countOn(h, addDays(p.start, dd)); n++; sum += cc; if (cc <= s.limit) under++; }
        res = n ? `${under}/${n} days under · avg ${Math.round(sum / n)}` : 'starts today';
      } else res = plural(s.end - s.start, 'day');
      return `<li class="${status}"><span class="sl">${s.limit}</span><span>${fmtRange(from, to)}${status === 'now' ? ' · <b>now</b>' : ''}</span><span class="sr">${res}</span></li>`;
    }).join('');
    const holds = (p.holds || []).length;
    const modeTxt = p.mode === 'date' ? `evenly down to your ${T ? 'goal' : 'quit'} date, cutting every ${plural(p.every, 'day')}`
      : p.mode === 'amount' ? `down by ${p.amount} every ${plural(p.every, 'day')}` : `down by ${p.percent}% every ${plural(p.every, 'day')}`;
    const days = [];
    for (let d = addDays(k, -13); d <= k; d = addDays(d, 1)) if (d >= h.created) days.push({ k: d, c: countOn(h, d), L: limitFor(h, d) });
    const tr = triggerStats(h, 14), trMax = tr.list.length ? tr.list[0][1] : 1;
    const ad = p.mode === 'adapt' && L > 0, sober = p.mode === 'days', own = ad || sober;
    const headTxt = sober ? 'Sober days and a set number' : ad ? esc(aimText(p)) : L === 0 ? `Quit day was ${fmtDate(q)}` : `${T ? 'Goal' : 'Quit'} date: ${fmtDay(q)}`;
    const chip = sober ? (L ? `Up to ${L} tonight` : 'Sober day') : ad ? 'Follows how you do' : toQ > 0 ? `${toQ} days to go` : 'Reached';
    const hrs = L === 0 ? (Date.now() - quitSince(h)) / 36e5 : 0;
    return `${pageHead(h, headTxt, `<span class="chip-s accent">${chip}</span>`)}
      <div class="tiles2">
        ${perUnit(h) > 0 && h.baseline > 0 ? `<div class="tile"><div class="tv okc">${money(Math.max(0, sv.money))}</div><div class="tl">money saved</div></div>` : ''}
        ${sober && !(h.baseline > 0) ? '' : `<div class="tile"><div class="tv">${Math.max(0, sv.avoided).toLocaleString()}</div><div class="tl">${esc(h.units)} avoided</div></div>`}
        <div class="tile"><div class="tv">${st.ok}<span class="muted" style="font-size:15px">/${st.total}</span></div><div class="tl">${sober ? 'days on plan' : 'days under limit'}</div></div>
        <div class="tile"><div class="tv">${st.cur} <span class="muted" style="font-size:15px">best ${st.best}</span></div><div class="tl">current streak</div></div>
        <div class="tile"><div class="tv">${winsFor(h)}</div><div class="tl">urges beaten</div></div>
        ${h.free > 0 ? `<div class="tile"><div class="tv">${freeDaysThisWeek(h)}<span class="muted" style="font-size:15px">/${h.free}</span></div><div class="tl">${freeWord(h)} this week</div></div>` : ''}
      </div>
      <div class="card"><div class="steprow"><div>${sober && L === 0 ? `Sober day${c ? `: <b>${c}</b> ${esc(uWord(h, c))}` : ''}` : L === 0 ? `Slips today: <b>${c}</b>` : `Today: <b>${c}</b> of ${L} ${esc(uWord(h, L))}`}</div></div>
        <div class="row-btns" style="justify-content:flex-start"><button class="ghost sm" data-act="undoCut" data-h="${h.id}">↶ Undo last</button><button class="ghost sm" data-act="addSeveral" data-h="${h.id}">+ Add several</button></div></div>
      ${ad ? adaptWeekCard(h) + limitLog(h) : sober ? soberWeekCard(h) : `<div class="card"><div class="lbl">Each day against your limit</div>${stairSVG(h, p, true)}
        <div class="legend"><span><i style="background:var(--c-ok)"></i>Under limit</span><span><i style="background:var(--c-over)"></i>Over limit</span><span><i class="lg-line"></i>Daily limit</span></div></div>`}
      ${own ? `<div class="row-btns"><button class="ghost" data-act="editPlan" data-h="${h.id}">✎ Change plan</button></div>` : curIdx >= 0 ? `<div class="row-btns"><button class="ghost" data-act="hold" data-h="${h.id}">${glyph('⏸')} Hold this step</button><button class="ghost" data-act="editPlan" data-h="${h.id}">✎ Change plan</button></div>`
        : `<div class="row-btns"><button class="ghost" data-act="editPlan" data-h="${h.id}">${T ? 'Change my goal' : 'Start a new taper'}</button></div>`}
      ${holds ? `<p class="muted small center">You've held ${plural(holds, 'step')}. Your ${T ? 'goal' : 'quit'} date moved back ${plural(holds * sc.n, 'day')}.</p>` : ''}
      ${own ? '' : `<div class="card"><div class="lbl">Steps · started at ${p.level}/day</div><ul class="steps">${rows}
        <li class="quit ${i >= sc.quitIdx ? 'now' : ''}"><span class="sl">${T}</span><span>${fmtDate(q)} onward</span><span class="sr">${T ? 'Goal' : 'Quit day'}</span></li></ul></div>`}
      ${L === 0 && !sober && isNicotine(h) ? `<div class="card"><div class="lbl">Milestones</div>${MILESTONES.map(([hh, t, txt]) => `<div class="ms ${hrs >= hh ? 'done' : ''}">${ico(hrs >= hh ? '✓' : '')}<div><b>${t}</b>${esc(txt)}</div></div>`).join('')}</div>
        <div class="card"><div class="lbl">Normal withdrawal</div><p class="small">Irritability, restlessness, trouble focusing, poor sleep and a bigger appetite are common in the first few weeks and fade with time.</p></div>` : ''}
      <div class="card"><div class="lbl">Last ${plural(days.length, 'day')}</div>${days.length ? barsSVG(days) : '<p class="muted">No data yet.</p>'}
        <div class="legend"><span><i style="background:var(--c-ok)"></i>Under</span><span><i style="background:var(--c-over)"></i>Over</span><span><i class="lg-tick"></i>Limit</span></div></div>
      <div class="card"><div class="lbl">Calendar · tap a day to see it</div>${calendarHTML(h)}</div>
      <div class="card"><div class="lbl">Top triggers · last 14 days</div>
        ${tr.list.length ? tr.list.slice(0, 6).map(([t, n]) => `<div class="hb"><span>${esc(t)}</span><span class="trk"><i style="width:${((n / trMax) * 100).toFixed(0)}%"></i></span><span class="n">${n}</span></div>`).join('') + `<p class="muted small">${tr.tagged} of ${tr.total} tagged.</p>`
          : '<p class="muted small">After you log one, tap what triggered it. Patterns show up here.</p>'}</div>
      ${ifThenCard(h)}
      <div class="card"><div class="lbl">By hour · last 7 days</div>${hoursSVG(h)}</div>
      <div class="card"><div class="lbl">How this works</div><p class="small">${sober ? `Sober Monday to Thursday, up to ${p.level} on Friday and Saturday. Sunday is sober unless it takes the place of a Friday or Saturday you stayed sober, chosen by noon. Unused drinks don't carry over, and drinks before ${RH()} AM count for the night before.</p>` : ad ? `Each morning it looks at the last 7 days. Within your limit on 5 or more, it drops by about 10%. Over on 4 or more, it eases off to about what you really had, never above where you started. Otherwise it stays. It changes once a week at most, and you can undo it.</p><p class="small">Days with nothing logged don't count unless you say you had none.</p>` : p.mode === 'adapt' ? "You've reached your quit day. A slip doesn't undo it: log it, and carry on. If you need to cut down first, start a new plan.</p>" : `Your limit steps ${modeTxt}. Stay at or under the limit each day. If a step feels truly impossible, <b>hold</b> it once rather than giving up. The date moves, but it never goes away.</p>`}
        ${isNicotine(h) ? '<p class="small muted">Studies of cutting down to quit find it works about as well as stopping all at once, as long as it ends on a firm quit day. Pairing it with nicotine replacement or medication makes it work better.</p>' : ''}
        ${isAlcohol(h) ? '<p class="small muted">If you drink heavily or every day, talk to a doctor. Stopping suddenly can cause dangerous withdrawal.</p>' : ''}</div>
      ${settingsCard(h)}`;
  }
  function buildPageHTML(h) {
    const k = today(), g = goalFor(h, k), p = curPlan(h);
    if (!g) return `${pageHead(h, 'Building')}<button class="primary block" data-act="editPlan" data-h="${h.id}">Set a goal</button>${settingsCard(h)}`;
    const v = valOn(h, k), w = weekInfo(h, k), st = buildStreak(h), check = h.type === 'check';
    const dayGoal = check || !!(p && p.grow === 'days');
    const total = Object.values(h.days).reduce((a, b) => a + num(b), 0);
    const mins = m => (m >= 120 ? `${(m / 60).toFixed(1)} hours` : `${m} min`);
    const totalTxt = check ? plural(total, 'day') : h.type === 'min' ? mins(total) : `${total} ${esc(bUnit(h, total))}`;
    const word = val => (check ? `${plural(val, 'day')} a week` : `${val} ${bUnit(h, val)} a day`);
    const sWord = val => (dayGoal ? `${plural(val, 'day')} a week` : word(val));
    const growing = !!(p && p.step > 0 && p.to > (dayGoal ? g.perWeek : g.goal));
    let steps = '';
    if (p && p.step > 0) {
      const rows = [];
      const i0 = Math.min(Math.floor(daysBetween(p.start, k) / p.every), Math.ceil((p.to - p.from) / p.step));
      for (let i = Math.max(0, i0 - 1); rows.length < 8; i++) {
        const val = Math.min(p.to, p.from + p.step * i), kk = addDays(p.start, i * p.every);
        rows.push(`<li class="${i === i0 ? 'now' : i < i0 ? 'done' : ''}"><span class="sl">${val}</span><span>${i === i0 ? 'Now' : `From ${fmtDate(kk)}`}</span><span class="sr">${esc(sWord(val))}</span></li>`);
        if (val >= p.to) break;
      }
      steps = `<ul class="steps">${rows.join('')}</ul>`;
    }
    const days = [];
    if (!check) for (let d = addDays(k, -13); d <= k; d = addDays(d, 1)) if (d >= h.created) { const gg = goalFor(h, d); days.push({ k: d, c: valOn(h, d), L: gg ? gg.goal : null }); }
    const wkSum = w.days.reduce((a, d) => a + d.v, 0);
    const weekMsg = w.on ? 'Weekly goal hit ✓ Anything more is a bonus.' : w.reachable ? `${plural(w.left, 'more day')} to hit this week's goal${w.perWeek < w.full ? ` (${w.perWeek} this first week)` : ''}.` : "This week's goal is out of reach. Next week is a fresh start.";
    return `${pageHead(h, 'Building', `<span class="chip-s accent">${streakText(st)}</span>`)}
      <div class="tiles2">
        <div class="tile"><div class="tv">${check ? (v ? '✓' : '—') : v}<span class="muted" style="font-size:15px">${check ? '' : `/${g.goal}`}</span></div><div class="tl">today${check ? '' : ` (${esc(bUnit(h, g.goal))})`}</div></div>
        <div class="tile"><div class="tv">${w.hits}<span class="muted" style="font-size:15px">/${w.perWeek}</span></div><div class="tl">days this week</div></div>
        <div class="tile"><div class="tv">${st.n}</div><div class="tl">${st.unit} streak${g.perWeek >= 7 ? ' (one day off allowed)' : ''}</div></div>
        <div class="tile"><div class="tv">${totalTxt}</div><div class="tl">total so far</div></div>
      </div>
      <div class="card"><div class="lbl">Week by week</div>${weekStripHTML(h, w)}
        <p class="small"><b>${w.hits} of ${w.perWeek} days</b>${h.type === 'min' && wkSum ? ` · ${mins(wkSum)} this week` : ''}. ${weekMsg}</p>
        ${!check && g.perWeek < 7 ? `<p class="small muted">A day counts once you reach ${g.goal} ${esc(bUnit(h, g.goal))}. Any days of the week work.</p>` : ''}
        ${weekHistoryHTML(h)}</div>
      <div class="card"><div class="lbl">Your goal</div><p><b>${esc(check ? word(g.perWeek) : word(g.goal))}</b>${!check && g.perWeek < 7 ? `, ${plural(g.perWeek, 'day')} a week` : ''}${growing ? `, growing to ${esc(sWord(p.to))}` : ''}.</p>${steps}
        <button class="ghost block" data-act="editPlan" data-h="${h.id}">✎ Change goal</button></div>
      ${days.length ? `<div class="card"><div class="lbl">Last ${plural(days.length, 'day')}</div>${barsSVG(days, true)}<div class="legend"><span><i style="background:var(--c-ok)"></i>Goal hit</span><span><i style="background:var(--c-n)"></i>Under goal</span><span><i class="lg-tick"></i>Goal</span></div></div>` : ''}
      <div class="card"><div class="lbl">Calendar · tap a day to see it</div>${calendarHTML(h)}</div>
      ${ifThenCard(h)}
      ${settingsCard(h)}`;
  }
  function clockPageHTML(h) {
    const k = today(), cut = cutoffFor(h, k), p = curPlan(h), cs = clockStats(h);
    let steps = '';
    if (p && p.step > 0 && p.to < cut) {
      const rows = [];
      const i0 = Math.floor(daysBetween(p.start, k) / p.every);
      for (let i = i0; rows.length < 8; i++) {
        const m = Math.max(p.to, p.from - p.step * i);
        rows.push(`<li class="${i === i0 ? 'now' : ''}"><span class="sl" style="font-size:15px">${fmtMin(m)}</span><span>${i === i0 ? 'Now' : `From ${fmtDate(addDays(p.start, i * p.every))}`}</span><span class="sr"></span></li>`);
        if (m <= p.to) break;
      }
      steps = `<ul class="steps">${rows.join('')}</ul>`;
    }
    return `${pageHead(h, 'Limiting', `<span class="chip-s accent">${cs.run}-day streak</span>`)}
      <div class="tiles2">
        <div class="tile"><div class="tv">${cs.ok}<span class="muted" style="font-size:15px">/${cs.wd}</span></div><div class="tl">work days on time (2 weeks)</div></div>
        <div class="tile"><div class="tv">${cs.avg != null ? fmtMin(cs.avg) : '—'}</div><div class="tl">average clock-out</div></div>
      </div>
      <div class="card"><div class="lbl">Your stop time</div><p>Clock out by <b>${fmtMin(cut)}</b> on ${h.workdays.length === 5 && !h.workdays.includes(0) && !h.workdays.includes(6) ? 'weekdays' : 'work days'}.</p>${steps}
        <p class="small muted">Days off count as wins when you don't work. Working on a day off counts against you.</p>
        <button class="ghost block" data-act="editPlan" data-h="${h.id}">✎ Change stop time</button></div>
      <div class="card"><div class="lbl">Calendar · tap a day to see it</div>${calendarHTML(h)}</div>
      ${ifThenCard(h)}
      ${settingsCard(h)}`;
  }
  function spendPageHTML(h) {
    const k = today(), p = curPlan(h);
    if (!p) return `${pageHead(h, 'Spending')}<button class="primary block" data-act="editPlan" data-h="${h.id}">Set a budget</button>${settingsCard(h)}`;
    const w = spendWeek(h, k), st = spendStats(h), sv = spendSavings(h), b = budgetFor(h, k);
    let steps = '';
    if (p.step > 0 && p.to < b) {
      const rows = [], i0 = Math.floor(daysBetween(p.start, k) / p.every);
      for (let i = i0; rows.length < 8; i++) {
        const m = Math.max(p.to, p.from - p.step * i);
        rows.push(`<li class="${i === i0 ? 'now' : ''}"><span class="sl" style="font-size:16px">${cash(m)}</span><span>${i === i0 ? 'Now' : `From ${fmtDate(addDays(p.start, i * p.every))}`}</span><span class="sr">a week</span></li>`);
        if (m <= p.to) break;
      }
      steps = `<ul class="steps">${rows.join('')}</ul>`;
    }
    const weeks = [];
    for (let i = 7; i >= 0; i--) { const ws = addDays(weekStart(k), -7 * i); if (addDays(ws, 6) < h.created) continue; const ww = spendWeek(h, ws); weeks.push({ k: ws, c: Math.round(ww.spent), L: ww.budget == null ? null : Math.round(ww.budget) }); }
    const since = addDays(k, -29), cat = {};
    h.ents.forEach(e => { if (dayKey(e.t) >= since) cat[e.cat] = (cat[e.cat] || 0) + e.amt; });
    const cats = Object.entries(cat).sort((a, c) => c[1] - a[1]), cmax = cats.length ? cats[0][1] : 1;
    const recent = h.ents.slice(-15).reverse();
    return `${pageHead(h, 'Spending', `<span class="chip-s accent">${plural(st.run, 'week')} on budget</span>`)}
      <div class="tiles2">
        <div class="tile"><div class="tv">${cash(w.spent)}<span class="muted" style="font-size:15px">/${cash(w.budget)}</span></div><div class="tl">this week${w.partial ? ' (first week)' : ''}</div></div>
        <div class="tile"><div class="tv okc">${money(Math.max(0, sv))}</div><div class="tl">saved vs. before</div></div>
        <div class="tile"><div class="tv">${st.ok}<span class="muted" style="font-size:15px">/${st.total}</span></div><div class="tl">weeks on budget</div></div>
        <div class="tile"><div class="tv">${st.avg != null ? cash(Math.round(st.avg)) : '—'}</div><div class="tl">average week (last 4)</div></div>
      </div>
      <button class="primary block" data-act="spendAdd" data-h="${h.id}">+ Log spending</button>
      <div class="card"><div class="lbl">Your budget</div><p><b>${cash(b)}</b> a week${p.step > 0 && p.to < b ? `, dropping to ${cash(p.to)}` : ''}.${h.baseline > 0 ? ` You used to spend about ${cash(h.baseline)}.` : ''}</p>${steps}
        <button class="ghost block" data-act="editPlan" data-h="${h.id}">✎ Change budget</button></div>
      ${weeks.length ? `<div class="card"><div class="lbl">By week (starting Monday)</div>${barsSVG(weeks, false, 'week')}<div class="legend"><span><i style="background:var(--c-ok)"></i>On budget</span><span><i style="background:var(--c-over)"></i>Over</span><span><i class="lg-tick"></i>Budget</span></div></div>` : ''}
      <div class="card"><div class="lbl">Where it goes · last 30 days</div>${cats.length ? cats.map(([c, v]) => `<div class="hb"><span>${esc(c)}</span><span class="trk"><i style="width:${(v / cmax * 100).toFixed(0)}%"></i></span><span class="n">${cash(Math.round(v))}</span></div>`).join('') : '<p class="muted small">Nothing logged yet.</p>'}</div>
      <div class="card list-card"><div class="lbl" style="padding-top:4px">Recent</div>${recent.length ? recent.map(e => `<div class="hrow"><span class="grow"><b>${money(e.amt)}</b> · ${esc(e.cat)}<small>${esc(fmtDay(dayKey(e.t)))}${e.note ? ` · ${esc(e.note)}` : ''}</small></span><button class="x" data-act="spendDel" data-h="${h.id}" data-t="${e.t}" data-i="${h.ents.indexOf(e)}" aria-label="Delete this entry">✕</button></div>`).join('') : '<p class="muted small">Nothing logged yet.</p>'}</div>
      ${ifThenCard(h)}
      ${settingsCard(h)}`;
  }
  function habitHTML() {
    const h = H(curH);
    if (!h) { view = 'habits'; return habitsHTML(); }
    const html = !BASE[h.kind] ? kcall(h, 'page') || `${pageHead(h, 'Habit')}${settingsCard(h)}`
      : h.kind === 'cut' ? cutPageHTML(h) : h.kind === 'clock' ? clockPageHTML(h) : h.kind === 'spend' ? spendPageHTML(h) : buildPageHTML(h);
    const ext = EXT.habit.map(f => { try { return f(h) || ''; } catch (e) { return ''; } }).join('');
    const mark = '<div class="card"><h2>Settings</h2>';
    const out = ext && html.includes(mark) ? html.replace(mark, () => ext + mark) : html + ext;
    // The stats sit in one row you can swipe, and each card's title moves above it, as in Settings.
    return groupCards(out.replace('<div class="tiles2">', '<div class="statrow">').replace(/<div class="card"([^>]*)>(\s*)<div class="lbl">([^<]+)<\/div>/g, '<h2 class="gh">$3</h2><div class="card"$1>$2'));
  }

  /* ---------- SOS ---------- */
  function sosHTML() {
    const cuts = active('cut'), clocks = active('clock'), spends = active('spend'), builds = active('build').filter(b => b.swap);
    if (urge.h === null) urge.h = cuts[0] ? cuts[0].id : '';
    const ext = EXT.sos.find(x => x.id === urge.h);
    const uh = !ext && urge.h ? H(urge.h) : null;
    const running = sos && !sos.done;
    const opts = [...cuts.map(h => [h.id, `${h.icon} ${h.name}`]), ...spends.map(h => [h.id, `${h.icon} ${h.name}`]), ...clocks.map(h => [h.id, `${h.icon} Work late`]), ...EXT.sos.map(x => [x.id, x.label]), ['', 'Something else']];
    const partner = S.partnerPhone ? `<a class="ghost block center" style="text-decoration:none;margin-top:8px" href="${esc(smsLink(S.partnerPhone, "I'm having a hard moment right now. Can you text or call me for a few minutes?"))}">${glyph('💬')} Text ${esc(S.partnerName || 'my partner')} for backup</a>` : '';
    const gave = uh && uh.kind === 'cut' ? `I gave in · log 1 ${esc(uh.unit)}` : uh && uh.kind === 'spend' ? 'I bought it · log it' : 'I gave in';
    const plans = uh ? ifThenFor(uh) : [];
    let panel = '';
    if (ext) { try { panel = ext.panel() || ''; } catch (e) { panel = ''; } }
    if (sos) {
      const what = uh ? uh.name : ext && ext.label ? String(ext.label).replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '') : '';
      return `<div class="sosfocus" role="region" aria-label="Breathing timer">
        <div class="eyebrow">Riding it out${what ? ` · ${esc(what)}` : ''}</div>
        <div class="sos-wrap">${ringSVG(running ? 1 : 0, 'var(--accent)', 'sos-ring')}
          <div class="breath" id="breath"><div class="breath-circle"></div><div class="breath-txt"><div id="breath-txt">${running ? 'Breathe in' : 'You made it'}</div><div class="sos-time" id="sos-time">${running ? '' : "Time's up"}</div></div></div></div>
        ${running ? `<p class="muted small">Breathe with the circle: in for 4, hold for 4, out for 4, hold for 4.</p><div class="row-btns"><button class="ghost" data-act="sosStop">Stop</button><button class="primary" data-act="sosWin">It passed. I won</button></div>`
          : `<h2>Did it pass?</h2><div class="row-btns"><button class="primary" data-act="sosWin">Yes, log the win</button><button class="ghost" data-act="sosStart" data-m="5">Still there, 5 more</button></div>`}
        <a class="sf-help" href="tel:988">${glyph('💚')} In crisis? Call or text 988</a></div>`;
    }
    return `<div class="hdr"><div><div class="eyebrow">SOS</div><h1>${ext && ext.title ? esc(ext.title) : 'Ride it out'}</h1></div><span class="chip-s">${S.wins.length} beaten</span></div>
      ${opts.length > 1 ? `<div class="lbl">What's going on?</div><div class="chips" style="margin-bottom:6px">${opts.map(([id, l]) => `<button class="chip${urge.h === id ? ' on' : ''}" data-act="urgeH" data-h="${id}">${lab(l)}</button>`).join('')}</div>` : ''}
      ${panel}
      <p class="muted small">${ext && ext.blurb ? esc(ext.blurb) : "An urge builds, peaks and fades, usually within minutes. You don't have to win an argument with it. Just outlast it."}</p>
      <div class="sos-wrap">${ringSVG(0, 'var(--accent)', 'sos-ring')}
        <div class="breath" id="breath"><div class="breath-circle"></div><div class="breath-txt"><div id="breath-txt">Pick a timer</div><div class="sos-time" id="sos-time">Breathe with the circle</div></div></div></div>
      ${`<div class="row-btns">${[3, 5, 10].map(m => `<button class="${m === 5 ? 'primary' : 'ghost'}" data-act="sosStart" data-m="${m}">${m} min</button>`).join('')}</div>
             <div class="center"><button class="ghost sm" data-act="sosWin">I already got through one, log it</button></div>`}
      ${builds.length && !ext ? `<div class="card"><div class="lbl">Try a swap instead</div><p class="muted small">Pick one or more. They count toward those habits when you log the win.</p>
        ${builds.map(b => `<button class="swap${urge.sw.includes(b.id) ? ' on' : ''}" data-act="swapT" data-h="${b.id}">${ico(b.icon)}<span class="grow"><b>${esc(b.swap)}</b><small>${b.swapAmt > 0 ? `Counts toward ${esc(b.name)}` : 'A quick healthy swap'}</small></span><span class="ck">${urge.sw.includes(b.id) ? '✓' : ''}</span></button>`).join('')}</div>` : ''}
      ${ext ? '' : `<div class="center"><button class="ghost sm" data-act="gaveIn">${gave}</button></div>`}
      <div class="card"><div class="lbl">The 4 D's</div><div class="dees">
        <div><b>Delay</b>Wait out the timer before you decide anything.</div>
        <div><b>Deep breathe</b>In 4, hold 4, out 4, hold 4.</div>
        <div><b>Drink water</b>A full glass, slowly. Cold is better.</div>
        <div><b>Do something else</b>Move, change rooms, use your hands.</div></div></div>
      ${EXT.sosCards.map(f => { try { return f(uh, urge.h) || ''; } catch (e) { return ''; } }).join('')}
      ${whyCard('sos')}
      ${plans.length ? `<div class="card"><div class="lbl">Your if-then plans</div>${plans.map(x => `<div class="it"><div>${uh.kind === 'cut' ? `<b>If</b> ${esc(x.when)}, <b>then</b> I will ${esc(x.action)}.` : `<b>${esc(x.when)}</b>, I will ${esc(x.action)}.`}</div></div>`).join('')}</div>` : ''}
      <details class="card learn"><summary>Urge surfing, step by step</summary><ol class="list small">
        <li>Notice where you feel it: mouth, chest, hands, stomach.</li>
        <li>Rate it from 1 to 10. Breathe slowly and just watch it.</li>
        <li>Picture it as a wave: it builds, crests and breaks. You're riding it, not fighting it.</li>
        <li>Re-rate it every minute. Notice it shrinking.</li></ol></details>
      ${partner}
      ${uh && isNicotine(uh) ? `<a class="ghost block center" style="text-decoration:none;margin-top:8px" href="tel:18007848669">${glyph('📞')} Call 1-800-QUIT-NOW (free coaching)</a>` : ''}
      ${uh && isAlcohol(uh) ? `<a class="ghost block center" style="text-decoration:none;margin-top:8px" href="tel:18006624357">${glyph('📞')} SAMHSA Helpline 1-800-662-4357 (free, 24/7)</a>` : ''}
      <a class="ghost block center" style="text-decoration:none;margin-top:8px" href="tel:988">${glyph('💚')} In crisis? Call or text 988</a>`;
  }
  function sosTick() {
    if (!sos || sos.done || view !== 'sos') return;
    const el = (Date.now() - sos.start) / 1000, rem = sos.dur - el;
    if (rem <= 0) { sos.done = true; buzz('alarm'); render(); return; }
    const prog = $('#sos-ring .prog');
    if (prog) prog.style.strokeDasharray = `${((rem / sos.dur) * C).toFixed(1)} ${C.toFixed(1)}`;
    const ph = Math.floor(el / 4) % 4;
    const b = $('#breath');
    if (b && b.className !== 'breath ph' + ph) b.className = 'breath ph' + ph;
    const bt = $('#breath-txt');
    if (bt) bt.textContent = ['Breathe in', 'Hold', 'Breathe out', 'Hold'][ph];
    const t = $('#sos-time');
    if (t) { const r = Math.ceil(rem); t.textContent = `${Math.floor(r / 60)}:${pad(r % 60)} left`; }
  }

  /* ---------- Progress ---------- */
  function reportText() {
    const k = today(), y = addDays(k, -1), lines = [`Stepwise check-in — ${fmtDay(k)}`];
    active().forEach(h => {
      if (h.kind === 'cut') {
        if (h.phase === 'measure') { lines.push(`${h.icon} ${h.name}: counting my baseline, ${countOn(h, k)} today`); return; }
        const L = limitFor(h, k);
        if (L == null) return;
        if (soberPlan(h, k) && !L) { lines.push(`${h.icon} ${h.name}: sober day${countOn(h, k) ? `, ${countOn(h, k)} logged ❌` : ' ✅'} · on plan ${cutStreak(h).ok}/${cutStreak(h).total} days`); return; }
        if (L === 0) { lines.push(`${h.icon} ${h.name}: free for ${Math.floor((Date.now() - quitSince(h)) / DAY)} days${countOn(h, k) ? `, ${plural(countOn(h, k), 'slip')} today` : ''}`); return; }
        const Ly = h.created <= y ? limitFor(h, y) : null, st = cutStreak(h);
        lines.push(`${h.icon} ${h.name}: ${countOn(h, k)} of ${L} today${Ly != null ? ` · yesterday ${countOn(h, y)}/${Ly} ${cutDay(h, y).ok ? '✅' : cutDay(h, y).caught ? '🟡 caught it' : '❌'}` : ''} · under limit ${st.ok}/${st.total} days`);
      } else if (h.kind === 'clock') {
        const s = clockStatus(h, k), m = outMin(h, k);
        lines.push(`${h.icon} ${h.name}: ${s === 'open' ? `stop time ${fmtMin(cutoffFor(h, k))}` : s === 'off' ? 'day off ✅' : s === 'worked' ? 'worked on a day off ❌' : `clocked out ${fmtMin(m)} ${s === 'ok' ? '✅' : '❌'}`}`);
      } else if (h.kind === 'spend') {
        const w = spendWeek(h, k);
        if (w.budget != null) lines.push(`${h.icon} ${h.name}: ${cash(w.spent)} of ${cash(w.budget)} this week ${w.on ? '✅' : '❌'}`);
      } else if (!BASE[h.kind]) {
        const l = kcall(h, 'report');
        if (l) lines.push(`${h.icon} ${h.name}: ${l}`);
      } else {
        const g = goalFor(h, k);
        if (!g) return;
        const w = weekInfo(h, k);
        lines.push(`${h.icon} ${h.name}: ${h.type === 'check' ? (valOn(h, k) ? 'done today ✅' : 'not yet today') : `${valOn(h, k)}/${g.goal} ${bUnit(h, g.goal)} today`} · ${w.hits}/${w.perWeek} days this week`);
      }
    });
    lines.push(`Urges beaten: ${S.wins.length}`);
    if (active('cut').some(h => perUnit(h) > 0) || active('spend').length) lines.push(`Money saved: ${money(totalSaved())}`);
    return lines.join('\n');
  }
  function progressHTML() {
    const k = today(), saved = totalSaved();
    let hits = 0, targets = 0;
    active('build').forEach(h => { const w = weekInfo(h, k); hits += Math.min(w.hits, w.perWeek); targets += w.perWeek; });
    const reward = S.rewardName && S.rewardCost > 0 ? saved / S.rewardCost : null;
    const tiles = [];
    if (active('cut').length || active('spend').length) tiles.push([`<span class="okc">${money(saved)}</span>`, 'money saved']);
    tiles.push([S.wins.length, 'urges beaten']);
    if (targets) tiles.push([`${hits}<span class="muted tvs">/${targets}</span>`, 'good-habit goals this week']);
    return `${statCard(tiles)}
      ${reward != null ? `<div class="card"><div class="lbl">Saving for: ${esc(S.rewardName)}</div><div class="bar"><i style="width:${(clamp(reward, 0, 1) * 100).toFixed(1)}%"></i></div>
        <p class="small">${money(saved)} of ${money(S.rewardCost)}${reward >= 1 ? ' — <b class="okc">you earned it!</b>' : ''}</p></div>` : ''}`;
  }
  function accountabilityHTML() {
    const partnerBtn = S.partnerPhone ? `<a class="primary block center" style="text-decoration:none" href="${esc(smsLink(S.partnerPhone, reportText()))}">${glyph('💬')} Text my report to ${esc(S.partnerName || 'my partner')}</a>` : '';
    return `<div class="card"><div class="lbl">Accountability</div>
      <p class="small">A daily check-in with someone you trust keeps you honest. Send it every evening.</p>
      ${partnerBtn}
      <button class="ghost block" style="margin-top:8px" data-act="share">Share report…</button>
      ${S.partnerPhone ? '' : '<p class="muted small">Add an accountability partner in Settings to text them in one tap.</p>'}</div>`;
  }

  /* ---------- More ---------- */
  // Settings reads as grouped lists: each card's title moves above it as a group heading.
  const groupCards = html => html.replace(/<div class="card"([^>]*)><h2>([^<]*)<\/h2>/g, '<h2 class="gh">$2</h2><div class="card"$1>');
  function moreHTML() {
    const ph = ['My health', 'More energy for my family', 'Feel in control of my days'];
    const groups = LEARN_GROUPS.filter(([g]) => g === 'build' || (g === 'vape' && S.habits.some(h => h.tpl === 'vape')) || (g === 'drink' && S.habits.some(h => h.tpl === 'drinks')));
    const hasVape = S.habits.some(h => h.tpl === 'vape' && !h.archived), hasDrink = S.habits.some(h => h.tpl === 'drinks' && !h.archived);
    return groupCards(`<div class="hdr"><div><div class="eyebrow">Settings and help</div><h1>More</h1></div></div>
      ${isStandalone() ? '' : `<div class="card"><h2>Install on your home screen</h2>${installCardHTML()}</div>`}
      <div class="card"><h2>Look and feel</h2>
        <div class="seg" role="group" aria-label="Appearance" style="margin:0">${[['', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button class="${(S.theme || '') === v ? 'on' : ''}" data-act="theme" data-v="${v}" aria-pressed="${(S.theme || '') === v}">${l}</button>`).join('')}</div>
        ${navigator.vibrate ? `<div class="kvrow solo" style="margin-top:14px"><span><b>Vibrate when you log</b><small>A short buzz on each tap, a longer one when you hit a goal.</small></span><button class="ghost sm" data-act="hapt" aria-label="Vibrate when you log" aria-pressed="${S.haptics}">${S.haptics ? 'On' : 'Off'}</button></div>` : ''}</div>
      ${EXT.more.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('')}
      ${dataCard()}
      <div class="card"><h2>Your why</h2>
        ${[0, 1, 2].map(i => `<label class="fld"><span>Reason ${i + 1}</span><input data-bind="reasons.${i}" value="${esc(S.reasons[i] || '')}" placeholder="${esc(ph[i])}"></label>`).join('')}
        <label class="fld"><span>My pledge</span><textarea data-bind="pledge" rows="3" placeholder="I'm becoming someone who takes care of myself.">${esc(S.pledge)}</textarea></label></div>
      <div class="card"><h2>Accountability</h2>
        <div class="grid2"><label class="fld"><span>Partner's name</span><input data-bind="partnerName" value="${esc(S.partnerName)}" placeholder="Name"></label>
        <label class="fld"><span>Partner's phone</span><input data-bind="partnerPhone" type="tel" inputmode="tel" value="${esc(S.partnerPhone)}" placeholder="Mobile number"></label></div>
        <label class="fld"><span>If I go over a limit, I will…</span><input data-bind="stakes" value="${esc(S.stakes)}" placeholder="Pay my partner $5"></label>
        <div class="grid2"><label class="fld"><span>Reward I'm saving for</span><input data-bind="rewardName" value="${esc(S.rewardName)}" placeholder="New headphones"></label>
        <label class="fld"><span>Its cost ($)</span><input data-bind="rewardCost" type="number" inputmode="decimal" step="1" value="${S.rewardCost || ''}" placeholder="250"></label></div></div>
      <div class="card"><h2>Your day</h2><p class="muted small">Used to pace your puffs across your waking hours.</p>
        <div class="grid2"><label class="fld"><span>Wake up</span><input type="time" data-bind="wake" value="${esc(S.wake)}"></label>
        <label class="fld"><span>Bedtime</span><input type="time" data-bind="sleep" value="${esc(S.sleep)}"></label></div>
        <label class="fld"><span>New day starts at</span><select data-bind="resetHour" data-type="num">${[0, 1, 2, 3, 4, 5, 6].map(h => `<option value="${h}" ${S.resetHour === h ? 'selected' : ''}>${h === 0 ? 'Midnight' : `${h}:00 AM`}</option>`).join('')}</select></label>
        <p class="muted small">Anything logged before this time counts toward the day before. Handy for late nights.</p></div>
      <div class="card"><h2>Free help</h2>
        ${hasVape ? `<a class="res" href="tel:18007848669">${ico('📞')}<span><b>1-800-QUIT-NOW</b><small>Free quit coaching in every US state. Many states also send free patches or gum.</small></span></a>
        <a class="res" href="${esc(smsLink('88709', 'EXPROGRAM'))}">${ico('💬')}<span><b>Text EXPROGRAM to 88709</b><small>Truth Initiative's free text program for quitting vaping.</small></span></a>
        <a class="res" href="https://smokefree.gov" target="_blank" rel="noopener">${ico('🌐')}<span><b>smokefree.gov</b><small>US National Cancer Institute quit guides and tools.</small></span></a>` : ''}
        ${hasDrink ? `<a class="res" href="tel:18006624357">${ico('📞')}<span><b>SAMHSA Helpline 1-800-662-4357</b><small>Free, confidential, 24/7 treatment referral and information.</small></span></a>
        <a class="res" href="https://rethinkingdrinking.niaaa.nih.gov/" target="_blank" rel="noopener">${ico('🌐')}<span><b>Rethinking Drinking</b><small>NIH tools for cutting back or quitting.</small></span></a>` : ''}
        <a class="res" href="tel:988">${ico('💚')}<span><b>988 Suicide and Crisis Lifeline</b><small>Call or text 988 any time you're struggling.</small></span></a></div>
      <div class="card"><h2>What the research says</h2>${groups.map(([g, label]) => `<div class="lbl" style="margin-top:12px">${label}</div>${LEARN.filter(l => l.g === g).map(l => `<details class="learn"><summary>${esc(l.t)}</summary><p>${esc(l.b)}</p>${l.app ? `<p class="inapp small">In Stepwise: ${esc(l.app)}</p>` : ''}${l.src.length ? `<p class="src">${l.src.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">${esc(n)}</a>`).join(' · ')}</p>` : ''}</details>`).join('')}`).join('')}</div>
      <p class="muted small center" style="margin:20px 8px">Stepwise is a self-help tracker, not medical advice. If you are pregnant or have a health condition, talk with a doctor about the safest way to change.</p>`);
  }
  function ifThenModal(hid, trigger) {
    const h = H(hid);
    if (!h) return;
    if (h.kind === 'cut') {
      const tg = TRIG[h.trig] || TRIG.generic, t = tg.list.includes(trigger) ? trigger : tg.list[0];
      modal(`<h2>New if-then plan</h2><p class="muted small">Specific beats vague. Name the moment, then the exact thing you'll do instead.</p>
        <label class="fld"><span>Trigger</span><select id="it-t">${tg.list.map(x => `<option ${x === t ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label class="fld"><span>If…</span><input id="it-w" value="${esc(tg.phrase[t])}"></label>
        <label class="fld"><span>…then I will</span><textarea id="it-a" rows="2">${esc(tg.idea[t])}</textarea></label>
        <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="it-ok">Save plan</button></div>`);
      $('#it-t').onchange = e => { const v = e.target.value; $('#it-w').value = tg.phrase[v] || ''; $('#it-a').value = tg.idea[v] || ''; };
    } else {
      const sug = STACK[h.tpl] || STACK.buildOther;
      modal(`<h2>When and where</h2><p class="muted small">Link ${esc(h.name.toLowerCase())} to something you already do, at a set time and place.</p>
        <label class="fld"><span>When…</span><input id="it-w" value="${esc(sug[0])}" placeholder="After my morning coffee"></label>
        <label class="fld"><span>…I will</span><textarea id="it-a" rows="2" placeholder="do 5 minutes of yoga">${esc(sug[1])}</textarea></label>
        <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="it-ok">Save plan</button></div>`);
    }
    $('#it-ok').onclick = () => {
      const when = $('#it-w').value.trim(), action = $('#it-a').value.trim();
      if (!when || !action) return toast('Fill in both parts');
      S.ifThen.push({ h: h.id, trigger: $('#it-t') ? $('#it-t').value : '', when, action });
      save(); closeModal(); if (tagMsg) tagMsg.until = Date.now() + 60000; toast('Plan saved'); render();
    };
  }

  /* ---------- setup ---------- */
  const setupSteps = () => ['welcome', 'pick', ...setup.drafts.map((_, i) => 'cfg' + i), 'why', 'acct', 'done'];
  function setupNav(nextLabel) {
    return `<div class="setup-nav">${setup.step > 0 ? '<button class="ghost" data-act="setupBack">Back</button>' : ''}<button class="primary" data-act="setupNext">${nextLabel || 'Next'}</button></div>`;
  }
  function setupHTML() {
    const steps = setupSteps(), id = steps[setup.step] || 'welcome';
    const dots = setup.step > 0 ? `<div class="dots">${steps.map((_, i) => `<i class="${i === setup.step ? 'on' : ''}"></i>`).join('')}</div>` : '';
    if (id === 'welcome') {
      const back = (act, e, t, s) => `<button class="hrow" data-act="${act}">${ico(e)}<span class="grow"><b>${t}</b><small>${s}</small></span><span class="chev" aria-hidden="true">›</span></button>`;
      return `<div class="setup-hero"><img src="icons/icon.svg" alt=""><h1>Stepwise</h1><p class="lead">Step down the bad. Step up the good.</p></div>
        <div class="card wcard"><p>Pick a few habits to change. The ones you're cutting step down to a goal. The ones you're building start small and grow.</p>
        <ul class="wfeat">
          <li>${ico('🪜')}<span><b>Plans that move in steps</b><small>A daily limit that steps down, or a goal that steps up.</small></span></li>
          <li>${ico('✅')}<span><b>One tap to log</b><small>Streaks that forgive a day off, and money saved.</small></span></li>
          <li>${ico('🌊')}<span><b>Help in hard moments</b><small>Breathing, healthy swaps and if-then plans.</small></span></li>
          <li>${ico('🔒')}<span><b>Yours alone</b><small>Everything stays on this phone. No account, no tracking.</small></span></li>
        </ul></div>${setupNav("Let's get started")}
        <h2 class="gh">Already use Stepwise?</h2><div class="card list-card">
          ${back('import', '💾', 'Restore a backup file', 'A file you saved from Stepwise')}
          ${EXT.welcome.map(f => { try { return f() || ''; } catch (e) { return ''; } }).join('')}
          ${DB.snaps().length ? back('snapList', '🗓', 'Go back to an earlier day', 'Copies kept on this phone') : ''}
        </div><input type="file" id="importFile" accept="application/json,.json" hidden>`;
    }
    if (id === 'pick') {
      const n = setup.picks.length;
      return `${dots}<h1>What do you want to change?</h1><p class="muted">Start with one habit to cut and two or three easy ones to build. You can add more any time.</p>
        ${libraryHTML('pick')}
        ${n > 4 ? `<p class="warnmsg">That's ${n} habits. You'll do better starting with fewer and adding more once they feel steady.</p>` : ''}
        ${setupNav(n ? `Next (${n})` : 'Next')}`;
    }
    if (id.startsWith('cfg')) {
      const d = setup.drafts[+id.slice(3)];
      draft = d;
      const sub = d.kind === 'cut' ? 'Set your starting point and how fast to cut. You can change it any time.' : d.kind === 'clock' ? 'Set the time you stop working each day.'
        : !BASE[d.kind] ? (EXT.kinds[d.kind] && EXT.kinds[d.kind].setupSub) || '' : 'Start small. You can grow it later.';
      return `${dots}<h1>${glyph(d.icon)} ${esc(d.name || (d.kind === 'cut' ? 'Something to cut' : 'Something to build'))}</h1><p class="muted">${sub}</p>
        <div class="card" id="pe-wrap">${editorHTML(d)}</div>${setupNav()}
        ${d.kind === 'cut' ? `<button class="ghost block" style="margin-top:10px" data-act="setupMeasure">I'm not sure. Count for 3 days first</button>` : ''}`;
    }
    if (id === 'why') {
      return `${dots}<h1>Your why</h1><p class="muted">You'll see these when urges hit. Tap an idea or write your own.</p>
        <div class="card"><div class="chips" style="margin-bottom:6px">${REASON_IDEAS.map(r => `<button class="chip" data-act="reasonIdea" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>
        ${[0, 1, 2].map(i => `<label class="fld"><span>Reason ${i + 1}</span><input data-bind="reasons.${i}" value="${esc(S.reasons[i] || '')}"></label>`).join('')}
        <label class="fld"><span>My pledge (optional)</span><textarea data-bind="pledge" rows="3" placeholder="I'm becoming someone who takes care of myself.">${esc(S.pledge)}</textarea></label></div>${setupNav()}`;
    }
    if (id === 'acct') {
      return `${dots}<h1>Accountability</h1><p class="muted">People who report to someone, and have something on the line, do better. All optional.</p>
        <div class="card"><div class="grid2"><label class="fld"><span>Partner's name</span><input data-bind="partnerName" value="${esc(S.partnerName)}" placeholder="Name"></label>
        <label class="fld"><span>Partner's phone</span><input data-bind="partnerPhone" type="tel" inputmode="tel" value="${esc(S.partnerPhone)}" placeholder="Mobile"></label></div>
        <p class="muted small">You'll be able to text them your daily report, or ask for backup, in one tap.</p>
        <label class="fld"><span>If I go over a limit, I will…</span><input data-bind="stakes" value="${esc(S.stakes)}" placeholder="Pay my partner $5"></label>
        <div class="grid2"><label class="fld"><span>Reward I'm saving for</span><input data-bind="rewardName" value="${esc(S.rewardName)}" placeholder="Weekend trip"></label>
        <label class="fld"><span>Its cost ($)</span><input data-bind="rewardCost" type="number" inputmode="decimal" value="${S.rewardCost || ''}" placeholder="300"></label></div></div>${setupNav()}`;
    }
    const sum = setup.drafts.map(d => {
      let t;
      if (d.kind === 'cut') {
        if (d.measure) t = `Count your normal amount for 3 days, then build a plan`;
        else if (d.mode === 'days') t = `Sober Monday to Thursday and Sunday. Up to <b>${num(d.max, 3)}</b> on Friday and Saturday`;
        else if (d.mode === 'adapt') t = `Limit: <b>${Math.round(num(d.level))}</b> ${esc(d.units)} a day. It follows how you do`;
        else { const p = cutPlanOf(d, today()), sc = sched(p); t = `Today's limit: <b>${sc.segs.length ? sc.segs[0].limit : sc.T}</b> ${esc(d.units)}. ${sc.T ? `Goal of ${sc.T}/day` : 'Quit day'}: <b>${esc(fmtDay(quitKey(p)))}</b>`; }
      } else if (d.kind === 'clock') t = `Clock out by <b>${fmtMin(hm(d.cutoff))}</b>`;
      else if (!BASE[d.kind]) t = EXT.kinds[d.kind] && EXT.kinds[d.kind].sum ? EXT.kinds[d.kind].sum(d) : '';
      else t = `Start at <b>${d.type === 'check' ? `${plural(+d.from, 'day')} a week` : `${d.from} ${d.type === 'min' ? 'min' : esc(d.units)} a day`}</b>${d.grow ? `, growing to ${d.to}` : ''}`;
      return `<li>${ico(d.icon)}<span><b>${esc(d.name)}</b><br><small>${t}</small></span></li>`;
    }).join('');
    return `${dots}<h1>You're set</h1><div class="card"><ul class="sumlist">${sum}</ul></div>
      ${isStandalone() ? '' : `<div class="card"><h2>One more thing: install it</h2>${installCardHTML()}</div>`}
      ${setupNav('Start')}`;
  }
  function finishSetup() {
    setup.drafts.forEach(d => createHabit(d));
    S.setupDone = true; S.news = 2;
    save();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(p => { persisted = !!p; }).catch(() => {});
    dailySnap();
    view = 'today';
    render();
    window.scrollTo(0, 0);
  }

  /* ---------- render ---------- */
  const EXT = { views: {}, tabs: {}, acts: {}, ticks: [], sos: [], backups: [], resets: [], today: [], dayInfo: [], after: [], habit: [], habitsTop: [], boot: [], store: [], more: [], saved: [], dos: [], welcome: [], ci: [], sosCards: [], why: [], tiles: [], todayTop: [], own: [], plan: [], less: [], slip: null, kinds: {} };
  /* ---------- appearance ---------- */
  // Light, Dark, or Match phone (no saved value). Mirrored to localStorage so index.html can apply it before the first paint.
  const THEME_KEY = 'stepwise:theme', BAR = { dark: '#0b0f0d', light: '#f3f5f4' };
  let themeNow = null;
  function applyTheme() {
    const t = S.theme === 'light' || S.theme === 'dark' ? S.theme : '';
    if (t === themeNow) return;
    themeNow = t;
    const root = document.documentElement;
    if (t) root.dataset.theme = t; else delete root.dataset.theme;
    try { if (t) localStorage.setItem(THEME_KEY, t); else localStorage.removeItem(THEME_KEY); } catch (e) { /* ignore */ }
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => { m.content = BAR[t || (/dark/.test(m.media) ? 'dark' : 'light')]; });
  }
  /* ---------- motion ---------- */
  // A new page slides or fades in. On the same page, bars and rings move to their new values, dots that
  // just filled pop in, and a card that just reached its goal celebrates. Nothing moves with reduced motion.
  const DEPTH = { today: 0, habits: 0, grow: 0, journal: 0, sos: 0, lesson: 2, tool: 2, run: 2, wellbeing: 2, recipes: 2, sauces: 2.5, recipe: 3, shopping: 3, week: 1, plansetup: 2, juststart: 1, jsrun: 2 };
  let shown = null; // the page on screen: the view, plus the habit for a habit page
  function turnPage(root, page) {
    const was = shown;
    shown = page;
    root.classList.remove('v-push', 'v-pop', 'v-fade');
    if (!was || calm()) return;
    const depth = p => { const d = DEPTH[p.split(':')[0]]; return d == null ? 1 : d; };
    const a = depth(was), b = depth(page);
    void root.offsetWidth;
    // SOS and Just start only fade: their full-screen timers can't sit inside a sliding page.
    const full = p => p === 'sos' || p === 'jsrun';
    root.classList.add(full(page) || full(was) || a === b ? 'v-fade' : b > a ? 'v-push' : 'v-pop');
  }
  function motionSnap(root) {
    const m = new Map();
    root.querySelectorAll('[data-k]').forEach(el => m.set(el.dataset.k, { w: el.style.width, da: el.style.strokeDasharray, on: el.dataset.on, done: el.dataset.done }));
    return m;
  }
  function motionPlay(root, before) {
    const moves = [];
    root.querySelectorAll('[data-k]').forEach(el => {
      const b = before.get(el.dataset.k);
      if (!b) return;
      if (b.w && b.w !== el.style.width) moves.push([el, 'width', b.w, el.style.width]);
      if (b.da && b.da !== el.style.strokeDasharray) moves.push([el, 'strokeDasharray', b.da, el.style.strokeDasharray]);
      const on = el.dataset.on;
      if (on && b.on) [...el.children].forEach((c, i) => { if (on[i] === '1' && b.on[i] !== '1') c.classList.add('pop'); });
      if (el.dataset.done === '1' && b.done === '0') el.classList.add('celebrate');
    });
    if (!moves.length) return;
    moves.forEach(([el, p, from]) => { el.style.transition = 'none'; el.style[p] = from; });
    root.getBoundingClientRect(); // start from the old values
    moves.forEach(([el, p, , to]) => { el.style.transition = ''; el.style[p] = to; });
  }
  // The button you tapped gives a small pop once the screen has redrawn.
  const POP = new Set(['bAdd', 'bCheck', 'spendAdd', 'ci']);
  function popAgain(el) {
    const d = el.dataset, sel = ['act', 'h', 'f', 'v'].filter(k => d[k] != null).map(k => `[data-${k}="${CSS.escape(d[k])}"]`).join('');
    const n = $('#view ' + sel);
    if (n) { n.classList.remove('pulse'); void n.offsetWidth; n.classList.add('pulse'); }
  }
  function render() {
    applyTheme();
    if (!booted) return;
    syncBack();
    const root = $('#view');
    if (S.setupDone) try { adaptAll(); } catch (e) { console.error(e); }
    document.body.classList.toggle('setup', !S.setupDone);
    if (!S.setupDone) { $('#tabs').hidden = true; root.innerHTML = setupHTML(); return; }
    $('#tabs').hidden = false;
    if (view === 'stats') view = 'habits';
    const views = { today: todayHTML, habits: habitsHTML, habit: habitHTML, sos: sosHTML, more: moreHTML };
    const fn = views[view] || EXT.views[view] || todayHTML;
    const page = view === 'habit' ? `habit:${curH}` : view, before = page === shown && !calm() ? motionSnap(root) : null;
    root.innerHTML = fn();
    if (before) motionPlay(root, before); else turnPage(root, page);
    const tab = view === 'habit' ? 'habits' : EXT.tabs[view] || view;
    $$('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    if (view === 'sos') sosTick();
    if (view === 'more') fillStorage();
    const ql = $('#ql-body');
    if (ql) ql.innerHTML = quickLogRows();
    EXT.after.forEach(f => { try { f(view); } catch (e) { console.error(e); } });
  }
  const go = v => { view = v; render(); window.scrollTo(0, 0); };

  /* ---------- the phone's Back button ---------- */
  // Anywhere but Today, Back takes one step back in the app instead of leaving it: it closes the open sheet,
  // stops the SOS timer, goes back a step in a step-by-step screen, or goes back a screen. On Today with
  // nothing open, Back leaves as usual. Two ways in, so it works everywhere: a close watcher, which Chrome on
  // Android asks before going back in history, and one extra history entry on top for other browsers.
  const TRAP = 'stepwiseBack';
  const inTrap = () => !!(history.state && history.state[TRAP]);
  const atRoot = () => !modalOpen() && (S.setupDone ? view === 'today' : !setup.step);
  // The step-by-step screens: their own Back (or Cancel, Close) button, in the order to try them.
  const STEPS_BACK = ['setupBack', 'toolBack', 'slipBack', 'valBack', 'wizBack', 'wizExit', 'rvBack', 'rvExit', 'mrBack', 'mrExit'];
  let backQ = 0, dropAt = 0, watcher = null;
  function syncBack() {
    clearTimeout(backQ);
    backQ = setTimeout(() => {
      if (!booted) return;
      const want = !atRoot();
      if (want && !watcher && window.CloseWatcher) {
        try {
          watcher = new CloseWatcher();
          watcher.addEventListener('close', () => { watcher = null; stepBack(); syncBack(); });
        } catch (e) { watcher = null; }
      } else if (!want && watcher) { const w = watcher; watcher = null; w.destroy(); }
      if (Date.now() - dropAt < 1000) return; // still taking the history entry off
      try {
        if (want && !inTrap()) history.pushState({ [TRAP]: 1 }, '');
        else if (!want && inTrap()) { dropAt = Date.now(); history.back(); }
      } catch (e) { /* ignore */ }
    }, 0);
  }
  function stepBack() {
    if (modalOpen()) return closeModal();
    if (view === 'sos' && sos) return ACT.sosStop();
    const v = $('#view');
    for (const a of STEPS_BACK) { const b = v.querySelector(`[data-act="${a}"]`); if (b) return b.click(); }
    const b = v.querySelector('.back');
    if (b) return b.click();
    if (S.setupDone && view !== 'today') { const t = EXT.tabs[view]; go(t && t !== view ? t : 'today'); }
  }
  window.addEventListener('popstate', () => {
    if (!booted) return;
    const mine = Date.now() - dropAt < 1000; // the app took the entry off itself
    dropAt = 0;
    if (mine) return syncBack();
    if (!inTrap()) stepBack();
    syncBack();
  });
  // The app puts the page where it belongs after Back (recipes.js returns to your place in the list), so the browser shouldn't.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  // A reload keeps the extra entry. Start clean.
  if (inTrap()) { try { history.replaceState(null, ''); } catch (e) { /* ignore */ } }

  /* ---------- a day up close ---------- */
  // Tap a day on Today's week strip, or on a habit's calendar, to see that day in a sheet. It only shows what
  // happened; on a habit's day, Fix opens the same editors as before. ‹ › step a day at a time.
  // One habit on day k, for a row: { sub, tag, cls }, where cls is 'good', 'bad' or '' (nothing to judge).
  function dayOf(h, k) {
    if (k < h.created) return null;
    if (!BASE[h.kind]) return kcall(h, 'day', k) || null;
    const now = k === today();
    if (h.kind === 'cut') {
      const c = countOn(h, k), L = limitFor(h, k), sf = now ? ' so far' : '';
      if (L == null) return { sub: `${c} ${uWord(h, c)}${sf}`, tag: 'Measuring', cls: '' };
      if (soberPlan(h, k) && !L) return { sub: c ? `${c} ${uWord(h, c)}${sf}` : `No ${h.units}${sf}`, tag: c ? 'Not sober' : 'Sober day', cls: c ? 'bad' : 'good' };
      if (cutDay(h, k).caught) return { sub: `${c} of ${L} ${uWord(h, L)}${sf}`, tag: 'Caught it', cls: '' };
      if (L === 0) return { sub: c ? `${c} ${uWord(h, c)}${sf}` : `No ${h.units}${sf}`, tag: c ? 'Slipped' : 'Free', cls: c ? 'bad' : 'good' };
      return { sub: `${c} of ${L} ${uWord(h, L)}${sf}`, tag: c <= L ? 'Under limit' : 'Over limit', cls: c <= L ? 'good' : 'bad' };
    }
    if (h.kind === 'clock') {
      const st = clockStatus(h, k), m = outMin(h, k), cut = cutoffFor(h, k), at = m != null ? `Stopped at ${fmtMin(m)}` : '';
      return ({
        ok: { sub: at, tag: 'On time', cls: 'good' },
        late: { sub: `${at}, ${durTxt(Math.round(m - cut))} late`, tag: 'Late', cls: 'bad' },
        off: { sub: 'Day off', tag: '', cls: '' },
        worked: { sub: `${at} on a day off`, tag: 'Worked', cls: 'bad' },
        none: { sub: 'Not logged', tag: '', cls: '' },
        open: { sub: `Stop by ${fmtMin(cut)}`, tag: '', cls: '' }
      })[st] || null;
    }
    if (h.kind === 'spend') {
      const es = h.ents.filter(e => dayKey(e.t) === k), sum = es.reduce((n, e) => n + e.amt, 0), cats = [...new Set(es.map(e => e.cat).filter(Boolean))];
      return { sub: es.length ? `${money(sum)}${cats.length ? ` · ${cats.join(', ')}` : ''}` : 'Nothing spent', tag: '', cls: '' };
    }
    const g = goalFor(h, k), v = valOn(h, k);
    if (h.type === 'check') return { sub: '', tag: v >= 1 ? 'Done' : now ? 'Not yet' : 'Not done', cls: v >= 1 ? 'good' : '' };
    if (!g) return { sub: amtText(h, v), tag: '', cls: '' };
    return { sub: `${v} of ${g.goal} ${bUnit(h, g.goal)}${now && v < g.goal ? ' so far' : ''}`, tag: v >= g.goal ? 'Goal met' : '', cls: v >= g.goal ? 'good' : '' };
  }
  function dayHead(k, first, h) {
    const t = today(), prev = addDays(k, -1), next = addDays(k, 1), hd = h ? ` data-h="${h.id}"` : '';
    const nav = (to, ok, label, ch) => `<button class="dnav" data-act="dayGo" data-k="${to}"${hd} aria-label="${label}"${ok ? '' : ' disabled'}>${ch}</button>`;
    const name = k === t ? 'Today' : k === addDays(t, -1) ? 'Yesterday' : fmtDate(k, { weekday: 'long' });
    const date = fmtDate(k, k.slice(0, 4) === t.slice(0, 4) ? { month: 'long', day: 'numeric' } : { month: 'long', day: 'numeric', year: 'numeric' });
    return `<div class="dayhd">${nav(prev, prev >= first, 'Day before', '‹')}<div class="grow"><div class="eyebrow">${h ? `${esc(h.name)} · ` : ''}${esc(name)}</div><h2>${esc(date)}</h2></div>${nav(next, next <= t, 'Day after', '›')}</div>`;
  }
  const dayTag = x => (x && x.tag ? `<span class="tag ${x.cls}">${esc(x.tag)}</span>` : '');
  function infoRow(x) {
    const el = x.act ? 'button' : 'div', data = x.act ? ` data-act="dayLink" data-go="${esc(x.act)}"${Object.entries(x.data || {}).map(([a, b]) => ` data-${a}="${esc(b)}"`).join('')}` : '';
    return `<${el} class="hrow${x.act ? ' go' : ''}"${data}>${ico(x.icon)}<span class="grow"><b>${esc(x.t)}</b>${x.s ? `<small>${esc(x.s)}</small>` : ''}</span></${el}>`;
  }
  // The whole day: every habit, the check-in, then what the other screens add (urges beaten, lessons, journal...).
  function dayHTML(k) {
    const t = today(), hs = active().filter(h => h.created <= k && (!awayOn(h, k) || loggedOn(h, k))), first = active().reduce((m, h) => (h.created < m ? h.created : m), t);
    const due = dueOn(hs.filter(h => h.kind === 'build'), k), dn = due.filter(h => doneOn(h, k)).length;
    const rows = hs.map(h => { const x = dayOf(h, k); return x ? `<button class="hrow" data-act="dayHabit" data-h="${h.id}">${ico(h.icon)}<span class="grow"><b>${esc(h.name)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</span>${dayTag(x)}</button>` : ''; }).join('');
    const ci = S.checkins[k] || {}, cis = CI_ROWS.filter(r => ci[r.f] >= 1 && ci[r.f] <= 5);
    const ciHTML = cis.length
      ? `<div class="ci-sum">${cis.map(r => (r.emoji ? `<span class="cim">${esc(r.name)} <span class="em" role="img" aria-label="${ci[r.f]} of 5">${glyph(r.opts[ci[r.f] - 1])}</span></span>` : `<span>${esc(r.short || r.name)} <b>${esc(r.opts[ci[r.f] - 1].toLowerCase())}</b></span>`)).join('')}</div>`
      : `<p class="muted small" style="margin:0">${k === t ? 'No check-in yet today.' : 'No check-in that day.'}</p>`;
    const more = [];
    EXT.dayInfo.forEach(f => { try { more.push(...(f(k) || [])); } catch (e) { console.error(e); } });
    return `${dayHead(k, first)}
      ${due.length ? `<div class="dsum">${arcRing(dn / due.length, 44, 6)}<div><b>${dn} of ${due.length}</b> good habits done${k === t && dn < due.length ? ' so far' : ''}</div></div>` : ''}
      ${rows ? `<div class="dlist">${rows}</div>` : '<p class="muted">No habits yet on this day.</p>'}
      <h3 class="gh">Check-in</h3>${ciHTML}
      ${more.length ? `<h3 class="gh">Also that day</h3><div class="dlist">${more.map(infoRow).join('')}</div>` : ''}
      <button class="ghost block dclose" data-act="closeModal">Close</button>`;
  }
  // One habit's day: the amount or time, how it compares with that day's goal or limit, the details, and Fix.
  function habitDayHTML(h, k) {
    const x = dayOf(h, k), t = today();
    let big = '', line = '', body = '', fix = 'Fix this day';
    if (h.kind === 'cut') {
      const c = countOn(h, k), L = limitFor(h, k), ts = h.ts.filter(v => dayKey(v) === k), tg = {};
      big = `${c}<small> ${esc(uWord(h, c))}</small>`;
      line = L == null ? 'No limit yet: you were measuring your usual amount.' : soberPlan(h, k) ? (L ? `A drinking day, up to ${L}.` : 'A sober day.') : L === 0 ? 'Your quit day had passed, so the goal was none.' : `The limit that day was ${L} ${esc(uWord(h, L))}.${cutDay(h, k).caught ? ' You went over, but stopped in time. Your streak paused instead of ending.' : ''}`;
      if (!c && L > 0 && adapts(h) && !loggedDay(h, k)) line += ' Nothing was logged.';
      ts.forEach(v => { const g = h.tags[v]; if (g) tg[g] = (tg[g] || 0) + 1; });
      const tgs = Object.entries(tg).sort((p, q) => q[1] - p[1]);
      if (ts.length) {
        body = `<h3 class="gh">${ts.length <= 24 ? 'Logged at' : 'Through the day'}</h3>${ts.length <= 24
          ? `<div class="dtimes">${ts.map(v => `<span>${esc(fmtTime(v))}${h.tags[v] ? ` <i>${esc(h.tags[v])}</i>` : ''}</span>`).join('')}</div>`
          : `<p class="small" style="margin:0">First at <b>${esc(fmtTime(ts[0]))}</b>, last at <b>${esc(fmtTime(ts[ts.length - 1]))}</b>.</p>`}
          ${tgs.length ? `<h3 class="gh">Triggers</h3><p class="small" style="margin:0">${tgs.map(([g, n]) => `${esc(g)} <b>×${n}</b>`).join(' · ')}</p>` : ''}`;
      }
      fix = 'Fix the count';
    } else if (h.kind === 'clock') {
      const m = outMin(h, k), wd = isWorkday(h, k);
      big = m != null ? esc(fmtMin(m)) : wd ? (k === t ? 'Not yet' : 'Not logged') : 'Day off';
      line = wd ? `${m != null ? 'When you stopped work. ' : ''}Your stop time was ${esc(fmtMin(cutoffFor(h, k)))}.` : m != null ? 'You worked on a day off.' : 'A day off.';
    } else if (h.kind === 'spend') {
      const es = h.ents.filter(e => dayKey(e.t) === k);
      big = esc(money(es.reduce((n, e) => n + e.amt, 0)));
      body = es.length ? `<div class="dlist">${es.map(e => `<div class="hrow"><span class="grow"><b>${esc(money(e.amt))}</b>${e.cat ? ` · ${esc(e.cat)}` : ''}<small>${esc(fmtTime(e.t))}${e.note ? ` · ${esc(e.note)}` : ''}</small></span></div>`).join('')}</div>` : '';
      fix = '';
    } else {
      const v = valOn(h, k), g = goalFor(h, k);
      big = h.type === 'check' ? (v >= 1 ? 'Done' : k === t ? 'Not yet' : 'Not done') : `${v}<small> ${esc(bUnit(h, v))}</small>`;
      if (g) line = h.type === 'check' ? (g.perWeek >= 7 ? 'The goal is every day.' : `The goal is ${g.perWeek} days a week.`) : `The goal that day was ${g.goal} ${esc(bUnit(h, g.goal))}.`;
      if (g && g.perWeek < 7) { const w = weekInfo(h, k); line += ` That week: ${w.hits} of ${w.perWeek} days.`; }
    }
    const done = h.type === 'check' && valOn(h, k) >= 1, act = `data-act="fixDay" data-from="day" data-h="${h.id}" data-k="${k}"`;
    const btn = h.kind === 'build' && h.type === 'check' ? `<button class="${done ? 'ghost' : 'primary'}" ${act}>${done ? 'Mark as not done' : 'Mark as done'}</button>`
      : fix ? `<button class="ghost" ${act}>${fix}</button>` : '';
    return `${dayHead(k, h.created, h)}
      <div class="dbig"><div class="dv${/^[A-Z]/.test(big) ? ' txt' : ''}">${big}</div>${x && x.tag && !(h.type === 'check' && h.kind === 'build') ? dayTag(x) : ''}</div>
      ${line ? `<p class="muted small" style="margin-top:0">${line}</p>` : ''}${body}
      <div class="setup-nav"><button class="ghost" data-act="closeModal">Close</button>${btn}</div>`;
  }
  // Opens the day (or one habit's day). If a day sheet is already open, swap its contents so it doesn't slide again.
  let dayAt = null; // the day on screen: { k, hid }
  function openDay(k, hid) {
    const h = hid ? H(hid) : null, t = today();
    if (hid && !h) return;
    if (!k || k > t) k = t;
    if (h && k < h.created) k = h.created;
    dayAt = { k, hid: h ? h.id : null };
    const html = h ? habitDayHTML(h, k) : dayHTML(k), sh = modalOpen() && $('#modal-root .sheet.daysheet');
    if (sh) { sh.innerHTML = html; sh.scrollTop = 0; } else modal(html).querySelector('.sheet').classList.add('daysheet');
  }
  // Urges beaten on SOS that day.
  EXT.dayInfo.push(k => {
    const ws = (S.wins || []).filter(w => w && dayKey(w.t) === k);
    if (!ws.length) return null;
    const names = [...new Set(ws.map(w => (H(w.h) || {}).name).filter(Boolean))];
    return [{ icon: '💪', t: `${plural(ws.length, 'urge')} beaten`, s: names.join(', ') }];
  });

  /* ---------- actions ---------- */
  function addUnitsOn(h, k, n) {
    if (k === today()) { const now = Date.now(); for (let i = 0; i < n; i++) h.ts.push(now - i * 1000); }
    else { const base = dayStartTs(k) + 8 * 36e5; for (let i = 0; i < n; i++) h.ts.push(base + i * 1000); }
    h.ts.sort((a, b) => a - b);
    dirty(); save();
  }
  function removeUnitsOn(h, k, n) {
    for (let j = h.ts.length - 1; j >= 0 && n > 0; j--) {
      if (dayKey(h.ts[j]) === k) { delete h.tags[h.ts[j]]; h.ts.splice(j, 1); n--; }
    }
    dirty(); save();
  }
  function logCut(h) {
    const now = Date.now();
    h.ts.push(now);
    dirty(); save();
    tagFor = { h: h.id, until: now + 120000 }; tagMsg = null;
    buzz('tap');
    return now;
  }
  function unlogCut(h, t) {
    const i = h.ts.lastIndexOf(t);
    if (i < 0) return false;
    h.ts.splice(i, 1); delete h.tags[t]; dirty(); save();
    return true;
  }
  // The real record behind one slip, for the "I slipped" walk-through (harddays.js). Today is left out of
  // the 30-day and baseline figures so one bad day is seen next to the rest, not mixed into them.
  function slipFacts(h) {
    const k = today(), L = h.phase === 'measure' ? null : limitFor(h, k), c = countOn(h, k);
    const p = curPlan(h), first = h.plans[0] && h.plans[0].start, info = stepInfo(h, k), sv = savings(h);
    let days = 0, free = 0, under = 0, used = 0, overDays = 0, overUnits = 0;
    for (let i = 1; i <= 30 && first; i++) {
      const d = addDays(k, -i);
      if (d < first) break;
      const n = countOn(h, d), lim = limitFor(h, d);
      days++; used += n; if (!n) free++; if (lim != null && n <= lim) under++;
    }
    for (let i = 0; i < 7 && first; i++) {
      const d = addDays(k, -i);
      if (d < first) break;
      const n = countOn(h, d), lim = limitFor(h, d);
      if (lim != null && n > lim) { overDays++; overUnits += n - lim; }
    }
    // Once quit: the days since the quit date, and how many of them were free.
    const qd = p ? quitKey(p) : null;
    let qDays = 0, qFree = 0;
    if (quitOn(h, k) && qd) for (let d = qd; d < k && qDays < 1000; d = addDays(d, 1)) { qDays++; if (!countOn(h, d)) qFree++; }
    return {
      L, c, quit: quitOn(h, k), sober: soberPlan(h, k), adapts: adapts(h), line: cutDay(h, k).line, caught: cutDay(h, k).caught, tomorrow: L == null ? null : limitFor(h, addDays(k, 1)), days, free, under, avg: days ? used / days : null, baseline: num(h.baseline, 0),
      avoided: sv.avoided, saved: sv.money, quitDate: qd, qDays, qFree, goal: info ? info.sc.T : null,
      canHold: !!(info && !info.quit && !adapts(h) && info.p === p), holdDays: info ? info.sc.n : 0, overDays, overUnits, nicotine: isNicotine(h)
    };
  }
  const hOf = el => H(el.dataset.h);
  const ACT = {
    tab: el => { curH = null; go(el.dataset.tab); },
    spendAdd: el => { const h = hOf(el); if (h) spendModal(h); },
    spendDel: el => {
      // Entries for the same past day share a time, so the place in the list says which one.
      const h = hOf(el), e = h && h.ents[+el.dataset.i];
      if (!e || String(e.t) !== el.dataset.t) return render();
      dropEnt(h, e); save(); render();
      toast(`Deleted ${money(e.amt)}`, 'Undo', () => { h.ents.push(e); h.ents.sort((a, b) => a.t - b.t); save(); render(); });
    },
    openHabit: el => { curH = el.dataset.h; go('habit'); },
    dayOpen: el => openDay(el.dataset.k),
    habitDay: el => openDay(el.dataset.k, el.dataset.h),
    dayGo: el => openDay(el.dataset.k, el.dataset.h),
    dayLink: el => { const f = ACT[el.dataset.go] || EXT.acts[el.dataset.go]; if (!f) return; closeModal(); f(el); },
    dayHabit: el => { if (!H(el.dataset.h)) return; closeModal(); curH = el.dataset.h; go('habit'); },
    goSOS: () => go('sos'),
    closeModal: () => closeModal(),
    toastAct: () => { const f = toastFn; toastFn = null; $('#toast').classList.remove('show', 'act'); if (f) f(); },
    log: el => {
      const h = hOf(el), now = Date.now();
      if (!h || now - lastTap < 450) return;
      lastTap = now;
      const t = logCut(h);
      render();
      $$(`.plus[data-h="${h.id}"]`).forEach(b => { b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse'); });
      const k = today(), L = limitFor(h, k), c = countOn(h, k);
      if (L && c > L) buzz('warn');
      const line = cutDay(h, k).line;
      const undo = () => { const i = h.ts.lastIndexOf(t); if (i >= 0) { h.ts.splice(i, 1); delete h.tags[t]; dirty(); save(); render(); } };
      if (L && c === L && soberPlan(h, k)) toast(`That's your ${L}. Done for tonight.`, 'Undo', undo);
      else if (L && line && c === L + 1) toast(`1 over. Stop by ${line} and your streak is safe.`, 'Undo', undo);
      else if (L && c === L) toast("That's your limit for today. You've got this.", 'Undo', undo);
      else if (L && c === L + 1) toast('Over the limit. Log it honestly and keep going.', 'Undo', undo);
      else toast(`${h.name}: ${c} ${uWord(h, c)} today`, 'Undo', undo);
    },
    undoCut: el => {
      const h = hOf(el), k = today();
      if (!countOn(h, k)) return toast('Nothing to undo today');
      removeUnitsOn(h, k, 1); toast(`Removed one ${h.unit}`); render();
    },
    addSeveral: el => {
      const h = hOf(el);
      numberModal(`Add several ${h.units}`, 'Forgot to log? Add them now so your count stays honest.', 3, n => { if (n > 0) { addUnitsOn(h, today(), n); tagFor = { h: h.id, until: Date.now() + 120000 }; toast(`Added ${n} ${uWord(h, n)}`); render(); } });
    },
    tag: el => {
      const h = hOf(el), t = el.dataset.t, now = Date.now();
      let n = 0;
      for (let j = h.ts.length - 1; j >= 0 && h.ts[j] > now - 10 * 6e4; j--) { if (!h.tags[h.ts[j]]) { h.tags[h.ts[j]] = t; n++; } }
      if (!n && h.ts.length) h.tags[h.ts[h.ts.length - 1]] = t;
      save(); tagFor = null; tagMsg = { h: h.id, t, until: now + 90000 }; render();
    },
    tagClose: () => { tagFor = null; render(); },
    tagMsgClose: () => { tagMsg = null; render(); },
    slip: el => {
      const h = hOf(el);
      if (!h) return;
      // harddays.js logs it right away (with Undo) and walks through what happened.
      if (EXT.slip) { const t = logCut(h); tagFor = null; EXT.slip(h, t, true); return; }
      confirmModal('Log a slip?', '<p>One slip does not erase your progress. Log it honestly, tag what triggered it, and get straight back on track.</p>', 'Log slip', () => { logCut(h); render(); });
    },
    stakesDone: el => { S.stakesSeen[`${el.dataset.h}:${el.dataset.k}`] = true; save(); render(); },
    bAdd: el => {
      const h = hOf(el), k = today(), n = h.type === 'min' || h.type === 'count' ? Math.max(1, Math.round(num(h.quick, 1))) : 1;
      const wasHit = hitOn(h, k);
      addVal(h, k, n); save();
      buzz(!wasHit && hitOn(h, k) ? 'goal' : 'tap');
      render();
      const g = goalFor(h, k);
      toast(!wasHit && hitOn(h, k) ? `${h.name} goal hit for today` : `${h.name}: ${amtText(h, valOn(h, k))}${g ? ` of ${g.goal}` : ''}`, 'Undo', () => { addVal(h, k, -n); save(); render(); });
    },
    bCheck: el => {
      const h = hOf(el), k = today(), was = valOn(h, k) >= 1;
      if (was) delete h.days[k]; else h.days[k] = 1;
      save();
      if (!was) { const w0 = weekInfo(h, k); buzz(w0.on && w0.hits === w0.perWeek ? 'goal' : 'done'); }
      render();
      if (!was) { const w = weekInfo(h, k); toast(w.on && w.hits === w.perWeek ? `${h.name}: weekly goal hit` : `${h.name} done. ${w.hits} of ${w.perWeek} this week`); }
    },
    timerStart: el => {
      const h = hOf(el);
      if (!h) return;
      S.timers[h.id] = Date.now(); save(); render();
      toast(`${h.name} timer started`);
    },
    timerStop: el => {
      const h = hOf(el), m = stopTimer(h);
      if (m) buzz(hitOn(h, today()) ? 'goal' : 'done');
      render();
      if (m) toast(`Logged ${m} min of ${h.name.toLowerCase()}`, 'Undo', () => { addVal(h, today(), -m); save(); render(); });
    },
    clockOut: el => {
      const h = hOf(el), k = today();
      h.days[k] = { out: Date.now() }; save();
      const s = clockStatus(h, k);
      const mt = h.link && H(h.link);
      buzz(s === 'ok' ? 'goal' : 'tap');
      render();
      toast(s === 'ok' ? `Clocked out on time.${mt && !mt.archived ? ` ${mt.name} starts now.` : ''}` : 'Clocked out. Done for today.');
    },
    clockUndo: el => { const h = hOf(el); delete h.days[today()]; save(); render(); },
    workedOff: el => {
      const h = hOf(el);
      confirmModal('Worked on a day off?', '<p>Log it honestly. It counts against your streak, and that\'s okay. Tomorrow is a fresh start.</p>', 'Log it', () => { h.days[today()] = { out: Date.now() }; save(); render(); });
    },
    ci: el => {
      const k = today(), was = S.checkins[k] || {};
      S.checkins[k] = Object.assign({}, was, { [el.dataset.f]: +el.dataset.v, at: Date.now() });
      // Stay open while changing answers; a fresh check-in folds up once the last answer is in.
      if (!ciEdit && was[el.dataset.f]) ciEdit = k;
      save(); buzz('tap'); render();
    },
    ciEdit: () => { ciEdit = today(); render(); },
    ciDone: () => { const c = S.checkins[today()]; if (c) { c.at = Date.now(); save(); } ciEdit = ''; render(); },
    installHelp: () => modal(`<h2>Install Stepwise</h2>${installCardHTML()}<div class="setup-nav"><button class="primary" data-act="closeModal">Got it</button></div>`),
    dismissInstall: () => { S.installDismissed = true; save(); render(); },
    install: async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { /* ignore */ } installEvt = null; closeModal(); render(); },
    openAdd: () => openAdd(),
    addTpl: el => {
      draft = newDraft(el.dataset.t, 'new');
      const t = TPL[draft.tpl];
      openDraftModal(`${glyph(t.icon)} ${t.name ? `Add ${esc(t.name)}` : 'Add a habit'}`, '', 'saveNew',
        draft.kind === 'cut' ? '<button class="ghost block" style="margin-top:10px" data-act="saveNewMeasure">I\'m not sure. Count for 3 days first</button>' : '');
    },
    saveNew: () => {
      const err = draftErrors(draft);
      if (err) return toast(err);
      const h = createHabit(draft);
      closeModal(); curH = null; go('today'); toast(`${h.name} added`);
    },
    saveNewMeasure: () => {
      draft.measure = true;
      const err = draftErrors(draft);
      if (err) { draft.measure = false; return toast(err); }
      const h = createHabit(draft);
      closeModal(); go('today'); toast(`Counting ${h.units} for 3 days`);
    },
    dset: el => {
      if (!draft) return;
      const f = el.dataset.f, raw = el.dataset.v;
      const v = raw === 'true' ? true : raw === 'false' ? false : /^\d+$/.test(raw) ? +raw : raw;
      draft[f] = v;
      if (/^dq/.test(f)) draft.docOk = false;
      // The limit in the app may be far below what they drink, so a safe step down needs the real number.
      if (f === 'mode' && v !== 'days' && !draft.askNow && riskOf(draft)) Object.assign(draft, { askNow: true, level: '', goal: 'cut', target: 1 });
      if (f === 'gm') {
        draft.grow = v !== 'steady';
        if (v !== 'steady') draft.growBy = v;
        if (v === 'days') {
          if (num(draft.perWeek, 7) >= 7) Object.assign(draft, { perWeek: 3, daysTo: 5 });
          else if (!(num(draft.daysTo) > num(draft.perWeek))) draft.daysTo = Math.min(7, num(draft.perWeek) + 2);
        }
      }
      if (f === 'type') Object.assign(draft, v === 'check' ? { from: 3, to: 4, step: 1 } : v === 'min' ? { from: 10, to: 20, step: 5 } : { from: 1, to: 3, step: 1 });
      const w = $('#pe-wrap');
      if (w) w.innerHTML = editorHTML(draft);
    },
    dday: el => {
      if (!draft) return;
      const v = +el.dataset.v, i = draft.workdays.indexOf(v);
      if (i >= 0) draft.workdays.splice(i, 1); else draft.workdays.push(v);
      const w = $('#pe-wrap');
      if (w) w.innerHTML = editorHTML(draft);
    },
    editPlan: el => {
      const h = hOf(el);
      draft = draftFromHabit(h);
      if (el.dataset.mode) draft.mode = el.dataset.mode;
      const title = h.kind === 'cut' ? 'Change your plan' : h.kind === 'clock' ? 'Change your stop time' : kx(h) && kx(h).title ? kx(h).title : 'Change your goal';
      openDraftModal(title, 'The new plan starts today. Past days keep the goals they had.', 'savePlan');
    },
    buildFromBaseline: el => {
      const h = hOf(el), k = today(), start = h.measureStart || k, done = [];
      for (let d = start; d < k; d = addDays(d, 1)) done.push(countOn(h, d));
      const avg = done.length ? Math.round(done.reduce((a, b) => a + b, 0) / done.length) : 0;
      if (avg < 1) return toast('Log at least one full day first');
      draft = draftFromHabit(h); draft.level = avg; draft.fromBaseline = true;
      openDraftModal('Build your plan', `Your baseline is <b>${avg}</b> ${esc(h.units)} a day.`, 'savePlan');
    },
    savePlan: () => {
      const h = H(draft && draft.hid);
      if (!h) return closeModal();
      const err = draftErrors(draft);
      if (err) return toast(err);
      commitDraft(h, draft); closeModal(); render(); toast('Saved. The new plan starts today.');
    },
    limOk: el => { curPlan(hOf(el)).seen = true; save(); render(); },
    limUndo: el => { const h = hOf(el), p = curPlan(h); if (p.mode !== 'adapt' || !p.was) return; setLimit(h, p.was, 'undo'); toast(`Back to ${p.was} a day`); render(); },
    limNone: el => { const h = hOf(el); h.none = Object.assign({}, h.none, { [el.dataset.k]: true }); save(); toast('None. Nice work.'); render(); },
    limDrinks: el => ACT.editPlan({ dataset: { h: el.dataset.h, mode: 'days' } }),
    limDrinksNo: el => { hOf(el).soberSeen = true; save(); render(); toast("It's on the habit's page under Change plan"); },
    limSunday: el => {
      const h = hOf(el), t = today();
      if (!canSunday(h)) return render();
      h.swaps = Object.assign({}, h.swaps, { [t]: true }); save(); render();
      toast(`Today is a drinking day, up to ${curPlan(h).level}`, 'Undo', () => { delete h.swaps[t]; save(); render(); });
    },
    limQuit: el => {
      const h = hOf(el), p = curPlan(h), min = addDays(today(), 1);
      if (p.mode !== 'adapt' || !(limitFor(h, today()) > 0)) return;
      modal(`<h2>Pick your quit day</h2><p class="muted small">Your limit stays at ${p.level} until then. Within the next two weeks works well for most people.</p>
        <label class="fld"><span>Quit day</span><input type="date" id="lq-in" min="${min}" value="${esc(p.quitDate > today() ? p.quitDate : addDays(today(), 7))}"></label>
        <div class="setup-nav"><button class="ghost" data-act="closeModal">Cancel</button><button class="primary" id="lq-ok">Save</button></div>`);
      $('#lq-ok').onclick = () => { const v = $('#lq-in').value; if (!v || v < min) return toast('Pick a day after today'); p.quitDate = v; save(); closeModal(); render(); toast(`Quit day: ${fmtDay(v)}`); };
    },
    hold: el => {
      const h = hOf(el), info = stepInfo(h, today());
      if (!info || info.quit || info.p !== curPlan(h) || adapts(h)) return;
      const n = info.sc.n, oldQ = quitKey(info.p), newQ = addDays(oldQ, n);
      confirmModal('Hold this step?', `<p>Stay at <b>${info.seg.limit}</b> ${esc(h.units)} a day for ${plural(n, 'more day')}. Your date moves from ${esc(fmtDay(oldQ))} to <b>${esc(fmtDay(newQ))}</b>.</p><p class="small">Use a hold when a step is genuinely too hard, not as a habit. ${(info.p.holds || []).length >= 2 && isNicotine(h) ? 'If you keep needing holds, nicotine patches or gum can make the steps easier. Ask a pharmacist.' : ''}</p>`, 'Hold step', () => {
        info.p.holds = (info.p.holds || []).concat(info.idx); save(); toast('Step held'); render();
      });
    },
    hset: el => { const h = hOf(el); h[el.dataset.f] = el.dataset.v === '1'; if (el.dataset.f === 'timer' && !h.timer) delete S.timers[h.id]; save(); render(); },
    hday: el => {
      const h = hOf(el), v = +el.dataset.v, i = h.workdays.indexOf(v);
      if (i >= 0) { if (h.workdays.length === 1) return toast('Keep at least one work day'); h.workdays.splice(i, 1); } else h.workdays.push(v);
      save(); render();
    },
    archive: el => {
      const h = hOf(el);
      confirmModal(`Archive ${h.name}?`, '<p>It disappears from Today but keeps its history. You can restore it from the Habits tab.</p>', 'Archive', () => {
        h.archived = true; h.archivedAt = today(); delete S.timers[h.id]; S.habits.forEach(x => { if (x.link === h.id) x.link = null; }); save(); curH = null; go('habits');
      });
    },
    unarchive: el => { const h = hOf(el), t = today(); if (h.archivedAt && h.archivedAt < t) h.away = (h.away || []).concat({ from: h.archivedAt, to: t }); delete h.archivedAt; h.archived = false; save(); render(); toast(`${h.name} restored`); },
    delHabit: el => {
      const h = hOf(el);
      confirmModal(`Delete ${h.name} for good?`, '<p>This permanently deletes the habit and all of its history from this phone. It cannot be undone.</p>', 'Delete', () => {
        S.habits = S.habits.filter(x => x !== h); S.ifThen = S.ifThen.filter(x => x.h !== h.id); save(); render();
      }, true);
    },
    sosStart: el => { sos = { start: Date.now(), dur: (+el.dataset.m || 5) * 60, done: false }; render(); },
    sosStop: () => { sos = null; render(); },
    urgeH: el => { urge.h = el.dataset.h; render(); },
    swapT: el => { const id = el.dataset.h, i = urge.sw.indexOf(id); if (i >= 0) urge.sw.splice(i, 1); else urge.sw.push(id); render(); },
    sosWin: () => {
      const k = today(), done = [];
      urge.sw.forEach(id => {
        const b = H(id);
        if (!b || !(b.swapAmt > 0)) return;
        if (b.type === 'check') { if (valOn(b, k) < 1) b.days[k] = 1; } else addVal(b, k, b.swapAmt);
        done.push(b.type === 'check' ? b.name : `+${b.swapAmt} ${bUnit(b, b.swapAmt)} ${b.name.toLowerCase()}`);
      });
      S.wins.push({ t: Date.now(), h: urge.h || '', sw: urge.sw.slice() });
      save(); sos = null; urge.sw = [];
      buzz('big');
      toast(`Urge beaten! That's ${S.wins.length}${done.length ? ` · ${done.join(', ')}` : ''}`);
      render();
    },
    gaveIn: () => {
      const h = urge.h ? H(urge.h) : null;
      sos = null; urge.sw = [];
      if (h && h.kind === 'cut') {
        const t = logCut(h), L = h.phase === 'measure' ? null : limitFor(h, today());
        // Over the limit (any use once quit) counts as a slip; under it, logging is enough.
        if (EXT.slip && L != null && countOn(h, today()) > L) { tagFor = null; EXT.slip(h, t, true); return; }
        go('today'); toast("Logged. Tag what triggered it, then back to the plan.");
      }
      else if (h && h.kind === 'spend') { go('today'); spendModal(h); }
      else { go('today'); toast("That's okay. Every urge you ride out makes the next one easier."); }
    },
    fixDay: el => {
      const h = hOf(el), k = el.dataset.k;
      if (!h) return;
      const back = () => { if (el.dataset.from === 'day') openDay(k, h.id); };
      if (!BASE[h.kind]) { kcall(h, 'fix', k); return; }
      if (h.kind === 'cut') {
        const c = countOn(h, k), L = limitFor(h, k);
        numberModal(`Fix ${fmtDay(k)}`, `Logged: <b>${c}</b> ${esc(uWord(h, c))}${L != null ? ` · limit was ${L}` : ''}. Enter the correct total.`, c, v => {
          if (!v) h.none = Object.assign({}, h.none, { [k]: true });
          if (v > c) addUnitsOn(h, k, v - c); else if (v < c) removeUnitsOn(h, k, c - v);
          save(); toast('Day updated'); render(); back();
        });
      } else if (h.kind === 'clock') {
        const m = outMin(h, k);
        timeModal(`Fix ${fmtDay(k)}`, `When did you stop working? ${isWorkday(h, k) ? `Stop time was ${fmtMin(cutoffFor(h, k))}.` : 'This was a day off.'}`, m != null ? toHHMM(m) : toHHMM(cutoffFor(h, k)), mins => {
          let rel = mins - RH() * 60;
          if (rel < 0) rel += 1440;
          h.days[k] = { out: dayStartTs(k) + rel * 6e4 }; save(); toast('Day updated'); render(); back();
        }, "Didn't work", () => { delete h.days[k]; save(); toast('Day updated'); render(); back(); });
      } else if (h.type === 'check') {
        if (valOn(h, k) >= 1) delete h.days[k]; else h.days[k] = 1;
        save(); toast(`${fmtDay(k)}: ${valOn(h, k) ? 'done' : 'not done'}`); render(); back();
      } else {
        const v = valOn(h, k), g = goalFor(h, k);
        numberModal(`Fix ${fmtDay(k)}`, `Logged: <b>${esc(amtText(h, v))}</b>${g ? ` · goal was ${g.goal}` : ''}. Enter the correct total.`, v, nv => {
          if (nv > 0) h.days[k] = nv; else delete h.days[k];
          save(); toast('Day updated'); render(); back();
        });
      }
    },
    share: async () => {
      const text = reportText();
      if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(text); toast('Report copied. Paste it anywhere'); } catch (e) { modal(`<h2>Your report</h2><textarea rows="8" readonly>${esc(text)}</textarea><div class="setup-nav"><button class="primary" data-act="closeModal">Done</button></div>`); }
    },
    addIfThen: el => ifThenModal(el.dataset.h, el.dataset.t),
    delIfThen: el => { S.ifThen.splice(+el.dataset.i, 1); save(); render(); },
    reasonIdea: el => {
      const r = el.dataset.r;
      if (S.reasons.includes(r)) return;
      const i = [0, 1, 2].find(j => !S.reasons[j] || !String(S.reasons[j]).trim());
      if (i === undefined) return toast('All three are filled. Edit one below');
      S.reasons[i] = r; save(); render();
    },
    export: async () => {
      const name = `stepwise-backup-${today()}.json`;
      const blob = new Blob([JSON.stringify(backupData())], { type: 'application/json' });
      try {
        const file = new File([blob], name, { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Stepwise backup' }); backedUp(); return; }
      } catch (e) { if (e && e.name === 'AbortError') return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      backedUp();
    },
    import: () => { const f = $('#importFile'); if (f) f.click(); },
    reset: () => confirmModal('Reset everything?', `<p>This deletes every habit, plan, log, journal entry and setting on this phone.${S.setupDone && DB.mode() === 'idb' ? ' A copy is kept on this phone for a while, so you can still undo it from the welcome screen.' : ' It cannot be undone.'} ${cloudOn() ? 'Your cloud backup is not deleted, so you can restore everything with your recovery code.' : 'Back up first if you might want it.'}</p>`, 'Delete all', async () => {
      await takeSnap('reset');
      DB.del('state');
      [KEY, OLD_KEY, MOVED].forEach(k => { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } });
      EXT.resets.forEach(f => { try { f(); } catch (e) { /* ignore */ } });
      S = normalize(fresh()); dirty(); _sc.clear(); view = 'today'; curH = null; setup = { step: 0, picks: [], drafts: [] }; render(); window.scrollTo(0, 0);
    }, true),
    backupLater: () => { S.backup.snooze = Date.now() + 2 * DAY; save(); render(); toast("Okay. I'll remind you in 2 days"); },
    hapt: () => { S.haptics = !S.haptics; save(); buzz('tap'); render(); },
    theme: el => { const v = el.dataset.v; if (v === 'light' || v === 'dark') S.theme = v; else delete S.theme; save(); render(); },
    snapList: () => snapModal(),
    snapPick: el => {
      const s = DB.snaps().find(x => x.id === el.dataset.id);
      if (!s) return;
      const l = snapLabel(s);
      confirmModal('Go back to this copy?', `<p>Everything goes back to how it was ${esc(l.when)}. Anything newer is replaced.${S.setupDone ? ' A copy of how things are right now is saved first, so you can undo this.' : ''}</p>`, 'Go back', async () => {
        const data = await DB.snapGet(s.id).catch(() => null);
        if (!data) return toast("Couldn't open that copy");
        await takeSnap('restore');
        restoreData(data, `Back to how things were ${l.when}`);
      });
    },
    snapClear: () => confirmModal('Delete the saved copies?', '<p>This deletes the copies kept on this phone. Your habits and journal are not touched. A new daily copy is saved the next time you open the app.</p>', 'Delete copies', async () => { await DB.snapClear(); toast('Copies deleted'); render(); }, true),
    pickT: el => {
      const t = el.dataset.t, i = setup.picks.indexOf(t);
      if (i >= 0) setup.picks.splice(i, 1); else setup.picks.push(t);
      setup.picks.sort((a, b) => TPL_ORDER.indexOf(a) - TPL_ORDER.indexOf(b));
      render();
    },
    setupNext: () => {
      const steps = setupSteps(), id = steps[setup.step];
      if (id === 'pick') {
        if (!setup.picks.length) return toast('Pick at least one habit');
        setup.drafts = setup.picks.map(t => setup.drafts.find(d => d.tpl === t) || newDraft(t, 'new'));
      }
      if (id.startsWith('cfg')) {
        const d = setup.drafts[+id.slice(3)];
        d.measure = false;
        const err = draftErrors(d);
        if (err) return toast(err);
      }
      if (id === 'done') return finishSetup();
      setup.step++;
      render(); window.scrollTo(0, 0);
    },
    setupBack: () => { setup.step = Math.max(0, setup.step - 1); render(); window.scrollTo(0, 0); },
    setupMeasure: () => {
      const id = setupSteps()[setup.step], d = setup.drafts[+id.slice(3)];
      if (d.tpl === 'cutOther' && (!String(d.name || '').trim() || !String(d.units || '').trim())) return toast('Give it a name and say what you count first');
      d.measure = true; setup.step++; render(); window.scrollTo(0, 0);
    }
  };

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const f = ACT[el.dataset.act] || EXT.acts[el.dataset.act];
    if (!f) return;
    e.preventDefault();
    f(el, e);
    if (POP.has(el.dataset.act) && !calm()) popAgain(el);
  });
  function backupData() {
    const o = Object.assign({}, S), ex = {};
    EXT.backups.forEach(b => { try { const v = b.get(); if (v != null) ex[b.key] = v; } catch (e) { /* ignore */ } });
    if (Object.keys(ex).length) o.extras = ex;
    return o;
  }
  // Replaces everything with a backup file or a saved copy. Takes v2 data, or v1 data from the first version.
  function restoreData(src, msg, fromFile) {
    const data = Object.assign({}, src), extras = data.extras;
    delete data.extras;
    S = Array.isArray(data.habits) ? normalize(data) : migrateV1(data); dirty(); _sc.clear();
    if (fromFile) S.backup.last = Date.now(); // the file just restored is itself an up-to-date backup
    save();
    if (extras) EXT.backups.forEach(b => { if (extras[b.key] !== undefined) { try { b.set(extras[b.key]); } catch (e) { /* ignore */ } } });
    view = 'today'; curH = null; closeModal(); toast(msg); render(); window.scrollTo(0, 0);
  }

  /* ---------- backups ---------- */
  function backedUp() { S.backup.last = Date.now(); S.backup.snooze = 0; save(); if (!modalOpen()) render(); }
  // Cloud backup (backup.js) keeps its own record, outside S, so a cloud upload doesn't count as a change to back up.
  const cloudRec = () => { const c = DB.get('cloud'); return c && c.code ? c : null; };
  const cloudOn = () => !!cloudRec();
  const lastBackup = () => Math.max(S.backup.last || 0, (cloudRec() || {}).last || 0) || null;
  function backupDue() {
    const b = S.backup, now = Date.now(), last = lastBackup();
    if (!S.setupDone || !(b.every > 0) || now < (b.snooze || 0)) return false;
    if (last) return now - last >= b.every * DAY;
    // Never backed up: wait until there are a few days of progress worth keeping.
    const first = S.habits.map(h => h.created).filter(Boolean).sort()[0];
    return !!first && daysBetween(first, today()) >= 3;
  }
  function backupCard() {
    if (!backupDue()) return '';
    const last = lastBackup(), d = last ? Math.floor((Date.now() - last) / DAY) : 0;
    const cloud = EXT.acts.cloudStart && !cloudOn();
    return `<div class="card bkcard"><div class="bk-t">${ico('💾')}<div><b>Time for a backup</b>
      <p class="muted small">${last ? `Your last backup was ${plural(d, 'day')} ago.` : "You haven't saved a backup yet."} A backup file keeps your progress safe if this phone is lost or reset.${cloud ? ' Or turn on cloud backup, and it happens by itself.' : ''}</p></div></div>
      <div class="row-btns"><button class="primary sm" data-act="export">Back up now</button>${cloud ? '<button class="ghost sm" data-act="cloudStart">Cloud backup</button>' : ''}<button class="ghost sm" data-act="backupLater">Later</button></div></div>`;
  }
  const fmtBytes = b => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
  function dataCard() {
    const b = S.backup, idb = DB.mode() === 'idb', lb = lastBackup();
    const ago = lb ? Math.floor((Date.now() - lb) / DAY) : 0;
    const last = lb ? `${new Date(lb).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${ago ? `${plural(ago, 'day')} ago` : 'today'}` : 'Not yet';
    const cloud = cloudOn(), push = !!DB.get('push');
    const where = (cloud ? 'Everything is stored on this phone. Cloud backup keeps an encrypted copy that only your recovery code unlocks.' : 'Everything is stored only on this phone.')
      + (push ? ' With reminders on, only reminder times are sent to the reminder server.' : cloud ? '' : ' Nothing is uploaded anywhere.');
    const opts = [[7, 'Every week'], [14, 'Every 2 weeks'], [30, 'Every month'], [0, 'Never']];
    const keep = persisted == null ? '' : `<div class="kvrow"><span>Protected from browser clean-up</span><b>${persisted ? 'Yes' : 'No'}</b></div>${persisted ? '' : `<p class="muted small">${isStandalone() ? 'If the phone runs very low on space, the browser may clear app data. Regular backups keep you safe.' : 'Install Stepwise on your home screen so the browser keeps your data safe.'}</p>`}`;
    return `<div class="card"><h2>Your data</h2><p class="muted small">${where}</p>
      <div class="kvrow"><span>Last backup</span><b>${last}</b></div>
      <label class="fld"><span>Remind me to back up</span><select data-bind="backup.every" data-type="num">${opts.map(([v, l]) => `<option value="${v}" ${b.every === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="row-btns"><button class="ghost sm" data-act="export">Back up now</button><button class="ghost sm" data-act="import">Restore a backup</button></div>
      ${idb ? `<div class="lbl" style="margin-top:18px">Daily copies</div><p class="muted small">Stepwise also keeps a copy of everything from each of the last 14 days, on this phone. Made a mistake? Go back to one.</p>
      <div class="row-btns"><button class="ghost sm" data-act="snapList">Go back to an earlier day</button></div>` : ''}
      <div class="kvrow"><span>Space used</span><b id="st-size">…</b></div>
      ${keep}
      <div class="row-btns" style="margin-top:16px"><button class="ghost sm danger" data-act="reset">Reset everything</button></div>
      <input type="file" id="importFile" accept="application/json,.json" hidden></div>`;
  }
  function fillStorage() {
    if (!$('#st-size')) return;
    DB.estimate().then(e => { const n = $('#st-size'); if (n) n.textContent = e && e.usage != null ? fmtBytes(e.usage) : 'Unknown'; });
  }

  /* ---------- daily copies (snapshots) ---------- */
  function snapInfo() {
    let n = 0;
    S.habits.forEach(h => { n += h.kind === 'cut' ? h.ts.length : h.kind === 'spend' ? h.ents.length : Object.keys(h.days || {}).length; });
    return { h: active().length, n };
  }
  function takeSnap(kind) {
    if (!booted || DB.mode() !== 'idb' || !S.setupDone) return Promise.resolve(false);
    return DB.snap(kind, today(), backupData(), snapInfo());
  }
  // The first time a new version opens, save a copy of the data exactly as the last version left it, before
  // anything new runs. Bump VERSION with CACHE in sw.js on every release.
  const VERSION = 31, VER_KEY = 'stepwise:version';
  function updateSnap() {
    let seen = 0;
    try { seen = num(localStorage.getItem(VER_KEY), 0); } catch (e) { /* ignore */ }
    if (seen >= VERSION) return;
    const mark = () => { try { localStorage.setItem(VER_KEY, String(VERSION)); } catch (e) { /* ignore */ } };
    const st = DB.get('state');
    if (DB.mode() !== 'idb' || !st || !st.setupDone) { mark(); return; }
    const data = Object.assign({}, st), j = DB.get('journal');
    if (j != null) data.extras = { journal: j };
    DB.snap('update', today(), data, snapInfo()).then(ok => { if (ok) mark(); });
  }
  function dailySnap() {
    if (!booted || DB.mode() !== 'idb' || !S.setupDone) return;
    const id = `daily:${today()}`;
    if (!DB.snaps().some(s => s.id === id)) takeSnap('daily');
  }
  function snapLabel(s) {
    const k = today();
    if (s.kind === 'daily') {
      const day = s.day === k ? 'today' : s.day === addDays(k, -1) ? 'yesterday' : fmtDate(s.day, { weekday: 'short', month: 'short', day: 'numeric' });
      return { t: `Start of ${day}`, when: `at the start of ${day}`, sub: `Saved at ${fmtTime(s.t)}` };
    }
    const at = `${new Date(s.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}, ${fmtTime(s.t)}`;
    const what = s.kind === 'reset' ? 'reset' : s.kind === 'update' ? 'app update' : 'restore';
    return { t: `Just before ${what === 'app update' ? 'an' : 'a'} ${what}`, when: `just before the ${what} on ${at}`, sub: at };
  }
  function snapModal() {
    const list = DB.snaps();
    const info = s => (s.info && s.info.h != null ? ` · ${plural(s.info.h, 'habit')} · ${(s.info.n || 0).toLocaleString()} ${s.info.n === 1 ? 'log' : 'logs'}` : '');
    modal(`<h2>Go back to an earlier day</h2><p class="muted small">Stepwise keeps a copy of everything from the start of each of the last 14 days, and one from just before any restore, reset or app update. They stay on this phone. Pick one to go back to it.</p>
      ${list.length ? `<div class="snaps">${list.map(s => { const l = snapLabel(s); return `<button class="snaprow" data-act="snapPick" data-id="${esc(s.id)}"><span><b>${esc(l.t)}</b><small>${esc(l.sub + info(s))}</small></span><span class="chev" aria-hidden="true">›</span></button>`; }).join('')}</div>` : '<p class="muted">No copies yet. One is saved each day you open the app.</p>'}
      <div class="setup-nav">${list.length ? '<button class="ghost" data-act="snapClear">Delete copies</button>' : ''}<button class="primary" data-act="closeModal">Close</button></div>`);
  }

  /* ---------- quick log (home-screen shortcut) ---------- */
  function quickLogRows() {
    const k = today(), rows = [];
    const row = (h, sub, btn) => `<div class="qlrow">${ico(h.icon)}<span class="ql-t"><b>${esc(h.name)}</b><small>${sub}</small></span>${btn}</div>`;
    active().forEach(h => {
      if (h.kind === 'cut') {
        const c = countOn(h, k), L = h.phase === 'measure' ? null : limitFor(h, k);
        if (soberPlan(h, k) && !L) rows.push(row(h, c ? `${c} on a sober day` : 'Sober day', `<button class="ghost sm" data-act="slip" data-h="${h.id}">Log a drink</button>`));
        else if (L === 0) rows.push(row(h, `Free${c ? ` · ${plural(c, 'slip')} today` : ''}`, `<button class="ghost sm" data-act="slip" data-h="${h.id}">Log a slip</button>`));
        else rows.push(row(h, L != null ? `${c} of ${L} ${esc(uWord(h, L))} today` : `${c} ${esc(uWord(h, c))} today`, `<button class="plus cut${L != null && c > L ? ' over' : ''}" data-act="log" data-h="${h.id}" aria-label="Log one ${esc(h.unit)}">+1</button>`));
      } else if (h.kind === 'build') {
        const g = goalFor(h, k);
        if (!g) return;
        const v = valOn(h, k), run = timerOn(h);
        if (h.type === 'check') rows.push(row(h, v >= 1 ? 'Done today ✓' : 'Not done yet today', `<button class="chk${v >= 1 ? ' on' : ''}" data-act="bCheck" data-h="${h.id}" aria-label="${v >= 1 ? 'Mark not done' : 'Mark done'}">✓</button>`));
        else rows.push(row(h, `${v} of ${g.goal} ${esc(bUnit(h, g.goal))} today${v >= g.goal ? ' ✓' : ''}`, run
          ? `<button class="qbtn stop" data-act="timerStop" data-h="${h.id}" aria-label="Stop timer"><span class="tm" data-tm="${h.id}">${mmss(Date.now() - run)}</span> ■</button>`
          : `<button class="plus good" data-act="bAdd" data-h="${h.id}" aria-label="Add ${h.quick} ${esc(bUnit(h, h.quick))}">+${h.quick}</button>`));
      } else if (h.kind === 'clock') {
        if (clockStatus(h, k) === 'open') rows.push(row(h, `Clock out by ${fmtMin(cutoffFor(h, k))}`, `<button class="primary sm" data-act="clockOut" data-h="${h.id}">Clock out</button>`));
      } else if (h.kind === 'spend') rows.push(row(h, `${cash(spentOn(h, k))} today`, `<button class="plus cut" data-act="spendAdd" data-h="${h.id}" aria-label="Log spending">+$</button>`));
      else {
        const q = kcall(h, 'quick');
        if (q) rows.push(row(h, q.sub, q.btn || ''));
      }
    });
    return rows.length ? rows.join('') : '<p class="muted">Nothing to log right now.</p>';
  }
  function openQuickLog() {
    modal(`<h2>Quick log</h2><div id="ql-body">${quickLogRows()}</div><div class="setup-nav"><button class="primary" data-act="closeModal">Done</button></div>`);
  }
  function setPath(obj, path, v) {
    const parts = path.split('.');
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) { if (!isObj(o[parts[i]]) && !Array.isArray(o[parts[i]])) o[parts[i]] = /^\d+$/.test(parts[i + 1]) ? [] : {}; o = o[parts[i]]; }
    o[parts[parts.length - 1]] = v;
  }
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.bind) {
      let v = el.value;
      if (el.type === 'number' || el.dataset.type === 'num') v = num(el.value, 0);
      setPath(S, el.dataset.bind, v);
      if (el.dataset.bind === 'resetHour') { S.resetHour = clamp(Math.round(num(v, 4)), 0, 6); dirty(); }
      save();
    } else if (el.dataset.hb) {
      const h = H(el.dataset.h);
      if (!h) return;
      let v = el.value;
      if (el.type === 'number' || el.dataset.num) v = num(el.value, 0);
      if (el.dataset.hb === 'link') v = el.value || null;
      if (['name', 'icon', 'unit', 'units'].includes(el.dataset.hb) && !String(v).trim()) return;
      if (el.dataset.hb === 'quick') v = Math.max(1, Math.round(num(v, 1)));
      if (el.dataset.hb === 'cats') { v = String(el.value).split(',').map(x => x.trim()).filter(Boolean); if (!v.length) return; }
      setPath(h, el.dataset.hb, v);
      save();
      $$('[data-live]').forEach(n => { if (n.dataset.live === 'cost:' + h.id) n.innerHTML = costText(h); });
    } else if (el.dataset.plan && draft) {
      const f = el.dataset.plan;
      let v = el.value;
      if (el.type === 'number' || el.dataset.num) v = el.value === '' ? '' : num(el.value, 0);
      setPath(draft, f, v);
      if (f === 'amount') draft.amountSet = true;
      if (f === 'level' && !draft.amountSet) draft.amount = Math.max(1, Math.round(num(v) * 0.15));
      if (f === 'units') draft.unit = singular(v);
      if (f === 'from') draft.fromSet = true;
      if (f === 'level' && draft.kind === 'spend' && !draft.fromSet) { draft.from = v; const fi = document.querySelector('[data-plan="from"]'); if (fi) fi.value = v; }
      const pv = $('#pe-preview');
      if (pv) pv.innerHTML = previewHTML(draft);
    }
  });
  document.addEventListener('change', e => {
    if (e.target.dataset && e.target.dataset.hb && view === 'habit' && ['link', 'free'].includes(e.target.dataset.hb)) render();
    if (e.target.id !== 'importFile' || !e.target.files || !e.target.files[0]) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(r.result);
        const v2 = data && Array.isArray(data.habits), v1 = data && Array.isArray(data.puffs);
        if (!v2 && !v1) throw new Error('bad');
        const desc = v2 ? `It has ${plural(data.habits.length, 'habit')}${data.extras && data.extras.journal ? ' and your journal' : ''}.` : `It's a backup from the first version of the app, with ${data.puffs.length.toLocaleString()} puffs logged.`;
        confirmModal('Restore this backup?', `<p>${desc} This replaces everything currently on this phone.${S.setupDone && DB.mode() === 'idb' ? ' A copy of what is here now is saved first, so you can undo it.' : ''}</p>`, 'Restore', async () => {
          await takeSnap('restore');
          restoreData(data, 'Backup restored', true);
        });
      } catch (err) { toast("That file isn't a Stepwise backup"); }
    };
    r.readAsText(e.target.files[0]);
    e.target.value = '';
  });

  /* ---------- timers ---------- */
  let lastDay = today();
  setInterval(() => {
    if (view === 'sos' && sos && !sos.done) sosTick();
    $$('[data-tm]').forEach(n => { const s = S.timers[n.dataset.tm]; if (s) n.textContent = mmss(Date.now() - s); });
    EXT.ticks.forEach(f => { try { f(); } catch (e) { /* ignore */ } });
  }, 250);
  setInterval(() => {
    const k = today();
    const rolled = k !== lastDay;
    lastDay = k;
    if (rolled) dailySnap();
    if (!S.setupDone || modalOpen() || isTyping()) return;
    if (rolled || view === 'today') render();
  }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) return; dailySnap(); if (S.setupDone && !modalOpen() && !isTyping()) render(); });
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (!modalOpen() && !isTyping()) render(); });
  window.addEventListener('appinstalled', () => { installEvt = null; render(); });
  // Other open tabs: store.js says when they save something (see DB.onChange in boot below).

  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  window.Stepwise = {
    get S() { return S; }, get view() { return view; },
    save, render, go, toast, modal, closeModal, confirmModal, modalOpen, isTyping,
    esc, pad, clamp, num, plural, money, mmss, ringSVG, C, uid,
    today, dayKey, addDays, daysBetween, dayStartTs, weekStart, fmtDate, fmtDay, fmtTime,
    H, active, valOn, hitOn, goalFor, weekInfo, cutoffFor, clockStatus, countOn, limitFor, spentOn,
    ciRows: CI_ROWS,
    ico, glyph, lab, iconOf, glyphAt, emptyHTML,
    hm, toHHMM, fmtMin, isStandalone, isIOS, WD, WDN,
    markDone(tpl) {
      const h = S.habits.find(x => x.tpl === tpl && !x.archived && x.kind === 'build');
      if (!h || !goalFor(h, today())) return null;
      const k = today();
      if (h.type === 'check') { if (valOn(h, k) >= 1) return null; h.days[k] = 1; } else addVal(h, k, h.quick || 1);
      save();
      return h;
    },
    addView(name, fn, tab) { EXT.views[name] = fn; if (tab) EXT.tabs[name] = tab; },
    addActs(o) { Object.assign(EXT.acts, o); },
    addTick(f) { EXT.ticks.push(f); },
    addSos(o) { EXT.sos.push(o); },
    addBackup(o) { EXT.backups.push(o); },
    onReset(f) { EXT.resets.push(f); },
    addTodayCard(f) { EXT.today.push(f); },
    // A card right under the summary at the top of Today (planner.js: today's plan).
    addTodayTop(f) { EXT.todayTop.push(f); },
    // f(habit) true: that habit's card stays off Today's Building list, because another card shows it.
    ownToday(f) { EXT.own.push(f); },
    // f(habit, day) returns { due, done } for the summary ring and the day sheet, or null to leave it to the habit's goal.
    planDay(f) { EXT.plan.push(f); },
    // f(habit, week start) returns how many of that habit's blocks were let go that week; they come off its target.
    planLess(f) { EXT.less.push(f); },
    // More lines for the day sheet: f(day) returns a list of { icon, t, s, act, data } or nothing.
    addDayInfo(f) { EXT.dayInfo.push(f); },
    // Redraws the day sheet if it is open (when something it shows has just loaded).
    refreshDay() { if (dayAt && modalOpen() && $('#modal-root .sheet.daysheet')) openDay(dayAt.k, dayAt.hid); },
    onRender(f) { EXT.after.push(f); },
    addHabitCard(f) { EXT.habit.push(f); },
    addHabitsTop(f) { EXT.habitsTop.push(f); },
    // Cards right under the daily check-in on Today; f(dayKey).
    addCheckinExtra(f) { EXT.ci.push(f); },
    // Cards on the SOS screen just above "Why I'm doing this"; f(habit or null, chosen id).
    addSosCard(f) { EXT.sosCards.push(f); },
    // Extra lines inside "Why I'm doing this"; f('today' or 'sos').
    addWhy(f) { EXT.why.push(f); },
    // A line right under the tiles on Today (progress.js: "How far you've come").
    addAfterTiles(f) { EXT.tiles.push(f); },
    // Takes over "Log a slip", SOS "I gave in" when over the limit, and "Take a minute"; f(habit, ts, justLogged).
    onSlip(f) { EXT.slip = f; },
    slipFacts, unlogCut, trigFor: h => TRIG[h.trig] || TRIG.generic, ifThenFor,
    weekSummary, suggestFor, smsLink, totalSaved, cash,
    // The app's own sums, for the progress screen and reviews (progress.js, reviews.js). Read-only.
    calc: { perUnit, savings, spendSavings, sched, quitKey, curPlan, planFor, stepInfo, quitSince, outMin, isWorkday, uWord, bUnit, buildStreak, cutStreak, cutDay, quitOn, soberPlan, limits: R, spendWeek, budgetFor, trackStart, isAlcohol, amtText, awayOn },
    setGoal(id, v, fixed, days) { setGoal(H(id), v, fixed, days); },
    // A new kind of habit (sleep.js). def holds that kind's own parts, each optional except editor and preview:
    // draft(d, tpl), fromHabit(h, d), errors(d, preview), commit(h, d, pushPlan), editor(d), preview(d), card(h),
    // status(h), page(h), settings(h), ychip(h, day), fix(h, day), week(h, ws, days), suggest(h, ws, cur, prev),
    // report(h), quick(h) => { sub, btn }, sum(d), setupSub, title. Its habits keep only a days object of their own.
    addKind(kind, def) { if (!BASE[kind]) EXT.kinds[kind] = def; },
    // Pieces of the app's own screens, for kinds added that way.
    ui: { pageHead, ifThenCard, settingsCard, segHTML, optsHTML, evLabel, timeModal },
    db: DB, buzz,
    onBoot(f) { if (booted) f(); else EXT.boot.push(f); },
    onStore(f) { EXT.store.push(f); },
    addMoreCard(f) { EXT.more.push(f); },
    onSave(f) { EXT.saved.push(f); },
    // Handles ./?do=<name> links that the built-in ones don't (home-screen shortcuts, notification taps).
    onDo(f) { EXT.dos.push(f); },
    addWelcome(f) { EXT.welcome.push(f); },
    // Everything a backup holds, and restoring from it (a copy of what is here now is saved first).
    backupData,
    async restoreFrom(data, msg) { await takeSnap('restore'); restoreData(data, msg, true); },
    openLink(url) {
      const q = new URL(url, location.href).searchParams, want = q.get('do');
      if (!want || !booted || !S.setupDone) return;
      if (modalOpen()) closeModal();
      doLink(want, q);
    },
    // Runs a data-act action from code, as if a button with these data- attributes was tapped.
    run(act, data) { const f = ACT[act] || EXT.acts[act]; if (f) f({ dataset: data || {} }); }
  };

  /* ---------- start-up ---------- */
  // Opening the database starts right away. boot() waits for the page and the other scripts too.
  const dbReady = DB ? DB.init(['state', 'journal', 'snapIndex', 'push', 'remlog', 'cloud', 'drafts']) : Promise.reject(new Error('store.js did not load'));
  dbReady.catch(() => {});
  async function boot() {
    try {
      await dbReady;
      const st = DB.get('state');
      if (st != null) S = normalize(st);
      else {
        // First start since the move to IndexedDB: copy everything over from localStorage.
        // The old copy stays as a fallback and is removed 30 days later.
        const v2 = lsJSON(KEY), v1 = v2 ? null : lsJSON(OLD_KEY);
        if (v2 || v1) {
          S = v2 ? normalize(v2) : migrateV1(v1);
          let ok = await DB.set('state', S);
          if (DB.mode() === 'idb') {
            const j = lsJSON(JKEY_OLD);
            if (j && DB.get('journal') == null) ok = (await DB.set('journal', j)) && ok;
            if (ok) { try { localStorage.setItem(MOVED, String(Date.now())); } catch (e) { /* ignore */ } }
          }
        } else S = normalize(fresh());
      }
    } catch (e) {
      console.error(e);
      bootFailed(e);
      return;
    }
    try {
      const at = num(localStorage.getItem(MOVED), 0);
      if (DB.mode() === 'idb' && DB.has('state') && at && Date.now() - at > 30 * DAY) [KEY, OLD_KEY, JKEY_OLD, MOVED].forEach(k => localStorage.removeItem(k));
    } catch (e) { /* ignore */ }
    booted = true;
    lastDay = today();
    updateSnap();
    EXT.boot.forEach(f => { try { f(); } catch (e) { console.error(e); } });
    let errAt = 0;
    DB.onError(e => { console.error(e); if (Date.now() - errAt > 15000) { errAt = Date.now(); toast('Could not save. Is storage full?'); } });
    DB.onChange(k => {
      // Another tab saved. Pick up its copy.
      if (k === 'state') {
        adopt(DB.get('state') || fresh()); dirty(); _sc.clear();
        if (!modalOpen() && !isTyping()) render();
      }
      EXT.store.forEach(f => { try { f(k); } catch (e) { console.error(e); } });
    });
    if (S.setupDone && navigator.storage && navigator.storage.persisted) {
      navigator.storage.persisted().then(p => p || (navigator.storage.persist ? navigator.storage.persist() : false))
        .then(p => { persisted = !!p; if (view === 'more' && !modalOpen() && !isTyping()) render(); }).catch(() => {});
    }
    render();
    dailySnap();
    // Home-screen shortcuts open ./?do=log, ./?do=sos or ./?do=journal. Reminders add their own (see reminders.js).
    const q = new URLSearchParams(location.search), want = q.get('do');
    if (want) {
      history.replaceState(null, '', location.pathname + location.hash);
      if (S.setupDone) doLink(want, q);
    }
  }
  function doLink(want, q) {
    if (want === 'log') openQuickLog();
    else if (want === 'sos') go('sos');
    else if (want === 'journal' && EXT.views.journal) go('journal');
    else if (want === 'habit' && H(q.get('h'))) { curH = q.get('h'); go('habit'); }
    else EXT.dos.forEach(f => { try { f(want, q); } catch (e) { console.error(e); } });
  }
  function bootFailed(e) {
    // Without the database there may be nothing to save a copy of; an empty file would only look like a backup.
    const have = !!((DB && DB.get('state')) || lsJSON(KEY) || lsJSON(OLD_KEY));
    $('#view').innerHTML = `<div class="card" style="margin-top:40px"><h2>Stepwise couldn't open your data</h2>
      <p class="muted">Nothing has been changed or deleted. Close the app completely and open it again.${have ? " If this keeps happening, save a copy of your data so it's safe." : ' If this keeps happening, restart the phone. Please don\'t clear the app\'s data: that would delete it.'}</p>
      <div class="row-btns"><button class="primary sm" id="bf-retry">Try again</button>${have ? '<button class="ghost sm" id="bf-save">Save a copy</button>' : ''}</div>
      <p class="muted small">${esc(String((e && e.message) || e))}</p></div>`;
    $('#bf-retry').onclick = () => location.reload();
    if (have) $('#bf-save').onclick = () => {
      let st = null, j = null;
      try { st = DB && DB.get('state'); j = DB && DB.get('journal'); } catch (err) { /* ignore */ }
      const data = Object.assign({}, st || lsJSON(KEY) || lsJSON(OLD_KEY) || {});
      const jj = j || lsJSON(JKEY_OLD);
      if (jj) data.extras = { journal: jj };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      a.download = `stepwise-rescue-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else setTimeout(boot, 0);
})();
