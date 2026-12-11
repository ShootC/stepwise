# Stepwise content format

Each Grow area is one JSON file in this folder, named after its id (for example `anger.json`). The app loads it when you open that area and caches it for offline use. `recipes.json` is different: see [Recipes](#recipes) at the end. Check a file with:

```
node scripts/validate-content.js content/anger.json
```

## File

```json
{
  "id": "anger",
  "title": "Anger toolkit",
  "icon": "🔥",
  "summary": "Up to 90 characters, shown in the list of paths",
  "intro": "2 to 4 sentences shown at the top of the path page",
  "safety": "Optional. 1 to 3 sentences shown on the path page and in SOS",
  "lessons": [],
  "tools": [],
  "prompts": [],
  "quotes": []
}
```

## Lesson

Lessons are read in order, about one a day.

```json
{
  "id": "anger-01",
  "title": "Sentence case, up to 60 characters",
  "minutes": 3,
  "blocks": [],
  "tool": "anger-meter",
  "practice": "Optional. One or two sentences: a small real-world thing to try today",
  "reflect": "One journal question. The answer is saved to the journal",
  "sources": [{ "label": "APA: Controlling anger", "url": "https://..." }]
}
```

- `id` is `<area>-NN`, numbered from 01.
- `blocks` total 250 to 550 words.
- `tool` is optional. It is the id of a tool in the same file, offered at the end of the lesson.
- `sources` lists 0 to 3 real, working links that support the lesson.

### Blocks

Each block is an object with one of these shapes:

| Block | Shape |
|---|---|
| Paragraph | `{ "p": "Text. Supports **bold** and *italic* only." }` |
| Subheading | `{ "h": "Short subheading" }` |
| Bullet list | `{ "list": ["item", "item"] }` |
| Numbered steps | `{ "steps": ["step", "step"] }` |
| Tip callout | `{ "tip": "One sentence" }` |
| Example | `{ "example": "A short, realistic example" }` |
| Quote | `{ "quote": "Exact text", "by": "Seneca", "work": "On Anger, Book III", "translator": "Aubrey Stewart (1900)" }` |

## Tool

A tool is a short, step-by-step exercise.

```json
{
  "id": "anger-meter",
  "title": "Anger meter",
  "icon": "🌡️",
  "summary": "Up to 70 characters",
  "minutes": 2,
  "save": "journal",
  "steps": []
}
```

`save` decides what happens to the answers:

- `"journal"`: the finished run becomes a journal entry.
- `"plan"`: the answers are kept as a personal plan you can reopen and edit, such as a cool-down plan.
- `"none"`: nothing is saved.

### Steps

Every step that collects an answer has a `key` that is unique within its tool.

| Type | Shape |
|---|---|
| Info | `{ "type": "info", "title": "...", "text": "..." }` |
| Scale | `{ "type": "scale", "key": "level", "title": "...", "min": 1, "max": 10, "labels": { "1": "Calm", "10": "Out of control" }, "advice": [{ "upTo": 3, "text": "..." }, { "upTo": 10, "text": "..." }] }` |
| Choice | `{ "type": "choice", "key": "cues", "title": "...", "options": ["...", "..."], "multi": true, "other": true }` |
| Text | `{ "type": "text", "key": "situation", "title": "...", "help": "optional", "placeholder": "optional", "long": false, "seconds": 0 }` |
| List | `{ "type": "list", "key": "signs", "title": "...", "help": "optional", "placeholder": "...", "min": 1, "max": 6 }` |
| Timer | `{ "type": "timer", "title": "...", "seconds": 1200, "text": "What to do while it runs", "breathe": true }` |

Notes:

- In a scale, `advice` entries are in increasing `upTo` order, and the last one covers `max`.
- A text step with `seconds` shows a countdown above the box, for timed writing.
- A timer with `"breathe": true` shows a breathing circle (in, hold, out, hold, 4 seconds each). Without it, the circle stays still and shows an optional `"label"` while it runs, such as `"Focus"`, or "Timer running" if there is none.

## Prompt

```json
{ "id": "anger-p01", "text": "A journal question", "when": "any", "tags": ["anger"] }
```

`when` is `"any"`, `"morning"` or `"evening"`.

## Quote

```json
{
  "id": "q-seneca-01",
  "text": "Exact text from a public-domain translation",
  "by": "Seneca",
  "work": "On Anger, Book I",
  "translator": "Aubrey Stewart (1900)",
  "url": "Link to the public-domain source text"
}
```

## Writing rules

- **Language:** plain, about an 8th-grade reading level. Write in the second person ("you"), in US English. Keep paragraphs to 3 sentences or fewer.
- **Tone:** warm, direct and practical. Never shaming.
- **Formatting:** use sentence case for titles. Don't put emoji in text, only in `icon` fields. The app shows the drawn icon that `icons.js` lists for that emoji; add one there when you use a new emoji, or it shows as plain emoji. Exclamation points should be rare.
- **Scope:** it's not therapy. Don't diagnose and don't give medication advice. Suggest professional help where it fits.
- **Safety:** content about anger, mood or relationships includes crisis resources where relevant.
- **Copyright:** write everything in your own words. Quote only from public-domain translations, copied exactly, with a link to the source text.
- **Accuracy:** don't invent statistics or studies. Every factual claim should be supported by a listed source.

## Recipes

`recipes.json` holds every recipe and every ingredient. Calories, protein, fiber and sugar aren't typed in: the app adds them up from the ingredients, so they stay right when something is swapped. Check it with:

```
node scripts/validate-recipes.js
```

Add `-v` to print every swap. The check tries each recipe with every food avoided, alone and in pairs, and fails if an avoided food is still in the recipe, its steps or the shopping list. It also tries some common mixes, such as no dairy and no wheat, and makes sure each still leaves at least 30 recipes for every meal.

| Key | What it is |
|---|---|
| `meals`, `aisles` | The four meals, and the order of the shopping list |
| `extras` | The two kinds of recipe that aren't meals, sauces and spice mixes: `[key, heading, name]` |
| `avoid` | Foods people can avoid: `[key, label, group, covers]`, where the group is `allergen`, `meat`, `kind` (a whole group such as legumes) or `food`. `covers` lists the other keys a whole group includes, so their package warnings show too |
| `foods` | Every ingredient by id: name, aisle, USDA nutrition per 100 g (`su` is sugar, and `ad` marks foods whose sugar is added), grams per unit, what it contains, and its swaps. `sz` marks a seasoning, which Bold raises by half. `hot` marks one that adds heat |
| `recipes` | `{ id, m: meal, t: title, sv: servings, min, wait, ic: icon, tags, i: ingredients, st: steps, tip, ways, go, per }`. `go` lists the sauces and mixes that suit a meal. `per` says how much one serving of a sauce or mix is, such as "2 tablespoons" |

`ways` holds a second set of steps for an air fryer or slow cooker: `{ air: { min, st } }` or `{ slow: { min, wait, st } }`. A recipe written for one of them from the start has the tag `air` or `slow` instead. The same checks run on both sets of steps.

Lunches and dinners need at least two seasonings, and other savory recipes at least one. Sauces and mixes have to be free of dairy, wheat and legumes, and low in sugar. The check fails if they aren't.

In a step, write foods as tokens so the words follow a swap:

| Token | Shows |
|---|---|
| `{chx}` | The name of the food really being used |
| `{chx@}` | How to tell that food is cooked, such as its safe inside temperature |
| `{shrimp#2 minutes a side}` | That time for shrimp, or the swapped food's own time (`air` in air fryer steps, `pan` everywhere else) |

- Don't type an amount of a spice in a step. Bold changes the amounts in the ingredients, and the step would no longer match.
- Never type an inside temperature for meat or fish. Use `{id@}`, or a swap could show the wrong one.
- Never offer raw meat as a swap in a recipe that isn't cooked. The check fails if you do.
- If a packaged food can hide an allergen, say so in its `may` notes. The app shows them to people who avoid that allergen.
