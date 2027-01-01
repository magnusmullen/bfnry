# BFNRY

The code behind [bfnry.com](https://bfnry.com): a small, just-for-fun arcade and
social hub by Magnus, with a glossy Frutiger Aero look. Players bet a pretend
currency called **Suds**. No real money is involved.

This file is the starting point for anyone (or any AI assistant) working on the
site. Keep it current when you change how something works.

## Read this first

- **Pushing to `main` publishes the site.** bfnry.com has updated a minute or
  two after each push. Do unfinished work on a branch, and get Magnus's OK
  before pushing to `main`.
- **Keep the style.** Glass panels, glossy gradients, bubbles, aqua and green,
  rounded shapes, the M PLUS 1 font, and playful wording ("buffoons").
- **Never send secrets to the browser.** The blackjack shoe order and the
  dealer's hidden card stay on the server (`hideSecrets` in
  `app/blackjack/engine.ts`).
- **The live database has real accounts in it.** See [Database](#database)
  before changing a table.

## What's on the site

| Page | What it does | Main file |
| --- | --- | --- |
| `/` | The arcade: Suds & Symbols (slots), Bubble Garden, Blackjack, Odd or Even | `app/Arcade.tsx` |
| `/pulse` | The social hub: posts, comments and reactions | `app/social/Pulse.tsx` |
| `/skins` | The Skin Lab: paint a Minecraft skin in 3D and download it | `app/skins/SkinLab.tsx` |
| `/textures` | The Texture Lab: draw pixel art textures that repeat without seams | `app/textures/TextureLab.tsx` |

**Guests** can play right away. They're remembered by a cookie and start with
100 Suds.

**Accounts** need only a username and password, no email. Signing up moves the
guest's Suds and game history to the account. Only an admin can reset a
forgotten password, but anyone can change their own from their profile. Profiles
have a picture, a bio, Suds, win streaks and biggest wins.

**Posts and comments** are text, a drawing or a photo; drawings and photos can
have a caption. Guests can read but not post. Each person gets one reaction per
post: cheeky, sneaky, freaky or creepy. Hovering over someone's picture fades in a
short profile, and clicking it opens the full one.

**Admins** can delete any post or comment, and ban or unban accounts. Bans hide
everything the account posted and can be undone. From their own profile, admins
can also open **Accounts** to search every account and reset passwords.

## Running it

Needs Node.js 22.13 or newer.

```bash
npm install
npm run dev     # local site, with its own local database
npm test        # builds the site, then runs every test in tests/
npm run lint
```

- The **Test funds** button appears only in local development.
- Local data lives in `.wrangler/`, which Git ignores.
- `npm run lint` reports two known `set-state-in-effect` errors, in `Arcade.tsx`
  and `BlackjackTable.tsx`. Running `tsc` directly also complains about missing
  Cloudflare types. Neither stops the build.

## How it's built

React 19 with Next.js-style routing, run by
[vinext](https://github.com/cloudflare/vinext) on Cloudflare Workers, with a
Cloudflare D1 (SQLite) database. `.openai/hosting.json` holds the hosting
settings. There is no `wrangler.jsonc`.

```text
app/
  Arcade.tsx          Homepage, game tabs and Odd or Even
  player.ts           Works out who is playing: account, ChatGPT user or guest
  stats.ts            Win streaks and biggest wins
  slots/, blackjack/  Game rules (engine.ts) and styles
  slots/SlotMachine.tsx  The slot machine, its Bubble Bath free spins and paytable
  garden/             Bubble Garden: rules, prices and timings (engine.ts), the plot UI (Garden.tsx)
  skins/              Skin Lab: skin format and edits (engine.ts), the 3D view (view3d.ts), the page
  textures/           Texture Lab: edits and view math (engine.ts), the canvas (Board.tsx), saving (storage.ts), the page
  music/playlist.ts   Songs for the jukebox (currently empty)
  social/             Accounts, profiles, the Pulse, drawing pad, moderation
    rules.ts          Limits and checks shared by browser and server
    server.ts         Helpers for the social API routes
    client.ts         Types, API calls and photo shrinking for the browser
  api/                One folder per server route
db/setup.ts           Creates the database tables
scripts/slots-payback.mjs  Simulates the slots; run it after changing their odds
tests/                Node's built-in test runner; admin.test.mjs runs the built site
```

### Database

- Tables are created by `CREATE TABLE IF NOT EXISTS` in `db/setup.ts` the first
  time the database is needed. **Editing one of those statements does not change
  a table that already exists** on the live site. Add a new table, or write a
  careful `ALTER TABLE` step.
- `db/schema.ts`, `db/index.ts` and `drizzle/` are left over from the starter
  template. The site uses plain SQL through `env.DB`.
- Game tables identify players by `player_email`. It's an internal key, such as
  `guest-…@bfnry.local` or `user-…@bfnry.local`, and matches
  `accounts.player_key`. ChatGPT sign-ins use a real email there, so never show
  it publicly.
- An unfinished Bubble Bath (slots free spins) is kept in `slot_bonus_rounds`, one
  row per player, so it survives a reload. Each free spin is claimed there before
  it pays.

### Pictures

No file storage is set up (`r2` is `null`), so pictures are stored in the
`images` table. The browser shrinks them first, which also strips location data.
The server accepts PNG, JPEG or WebP up to 900 KB, and checks the actual bytes.
A much busier site should move them to R2.

### Accounts and security

- Passwords are salted and hashed with PBKDF2. Its 100,000 rounds are the most
  Cloudflare Workers allows.
- Sessions last 90 days. The browser holds a random token in an HttpOnly cookie,
  and the database stores only its hash.
- Logins, sign-ups, password changes and resets, posts and comments are rate limited.
- An admin's password reset (`app/api/admin/accounts/route.ts`) sets a random
  password, shows it to the admin once and signs the account out everywhere. Only
  its hash is saved; never log it. Each admin gets 10 resets an hour.
- Changing your own password (`change-password` in `app/api/auth/route.ts`) needs
  the current one, and signs out every other browser. Admins can do this too, but
  their passwords can't be reset, so a stolen admin session can't take over or
  lock out an admin.
- Admin routes call `requireAdmin` and list the columns they return. Never send
  password hashes, session tokens or player keys to the browser.

### Admin code

A signed-in person becomes an admin by entering the private admin code in the
"Have a code?" box on the homepage. Only its SHA-256 hash is in this repo
(`app/api/redeem/route.ts`). Magnus keeps the code itself, and a local copy may
be in `.env.admin-code`, which Git ignores. Never commit, print or share it. To
replace it, pick a long random lowercase code and update the hash. Existing
admins stay admins; they're listed in the `admins` table.

## Bubble Garden

Players buy seed packets (a random species, picked by weight in `SPECIES`),
plant them in plots, and water them when they ask. Each watering pays a few
Suds; after `WATERS_TO_GROW` waterings a plant grows up, pays more per watering
and makes Suds over time until it's thirsty again or its bubble is full. All
prices and timings are constants at the top of `app/garden/engine.ts`.

- **Adding a plant:** put its art (transparent, about 420px wide, WebP) in
  `public/garden/` and add an entry to `SPECIES`. A higher `weight` makes it
  more common. Each species sets how fast it makes Suds once grown
  (`produceEveryMs`) and what a grown watering pays (`waterReward`). Today:
  Bubble Daisy (Common, weight 3) and Jelly Raspberry (Uncommon, weight 1).
- Plants live in `garden_plants` (`plot` is null while the seed is in the
  pouch); owned plots are counted in `garden_players`. Each plant row has a
  random `rev`, so two taps at once can't water or collect twice.
- Unlike the other games, the garden doesn't call `recordRound`.

## Skin Lab

`/skins` runs entirely in the browser: no server routes, no database, no Suds.
The skin is saved in `localStorage` (`bfnry-skin`), so it stays on that device.

- `app/skins/engine.ts` knows where Minecraft keeps each body part in the 64×64
  picture, for classic (4 pixel) and slim (3 pixel) arms. Edits return a new
  skin, which is what makes undo work.
- The 3D view is plain WebGL in `view3d.ts`, with no 3D library. `pickTexel` in
  the engine turns a pointer position back into a square, so its camera math has
  to match the shader.
- The flat view's **Select** tool copies, pastes and drags squares, also between
  body parts. Moved squares remember what they covered until something else
  changes the skin (`Lifted` in `SkinLab.tsx`).
- **Just the head** opens a whole skin but only takes its head, both layers.
- The skin layer is always solid, because the game ignores see-through pixels
  there. Only the outer layer can be erased to nothing.
- Keep the "Not an official Minecraft product" line on the page, and don't add
  Mojang's own skins or art.

## Texture Lab

`/textures` also runs entirely in the browser. The texture, layers included, is
saved in IndexedDB (`bfnry-textures`), because big ones don't fit in
`localStorage`.

- Textures start at 128×128 and can be any size up to `MAX_SIZE` (512) a side.
- While **Repeat it** is on, squares past one edge wrap to the opposite edge, for
  every tool. That's the `wrap` argument all over `app/textures/engine.ts`. To
  check a seam, select all and drag: the whole layer slides around the edges.
- Edits return a new texture that shares its untouched layers with the old one.
  Undo keeps the last 60, each with the selection it had.
- Painting and filling stay inside the selection if there is one. A box selection is
  just a rectangle; a magic wand selection also has a `mask` of which squares count.
- `Board.tsx` measures in real screen pixels and only zooms in the steps in
  `ZOOMS`, so squares stay sharp and even.

## Slots controls

- **Space** or the big button spins, and pressing again while the reels turn (or
  tapping the reels) stops them early. The server has already decided the
  result, so stopping only skips the wait.
- Space is left alone while typing, on a focused button, in a dialog, or when the
  machine is off screen.
- Quick bets are `BET_PRESETS` in `app/slots/SlotMachine.tsx`. **Max** is the most
  the balance covers, up to `MAX_BET`.
- Winning lines are drawn in turn, then shown one at a time with their amounts.

## Adding a game

1. Put the rules in `app/<game>/engine.ts` and decide results on the server, in
   `app/api/<game>/route.ts`.
2. Call `recordRound(playerKey, game, net)` once per finished round, so streaks
   and biggest wins work. Add the game to the `Game` type in `app/stats.ts`.
3. Add its display name to `GAME_NAMES` in `app/social/client.ts`.
4. Add a tab in `app/Arcade.tsx`, and tests for the rules.

## Known gaps

- No account deletion.
- After an admin's reset, nothing makes the person change the password the admin
  saw.
- An admin who forgets their password can't get back in through the site.
- No button to remove someone's admin access.
- A banned person can sign up again under another username.
- The jukebox is hidden by `.jukebox{display:none}` in `app/jukebox.css`. To
  bring it back, add songs to `app/music/playlist.ts` and remove that rule (a
  test in `tests/slots.test.mjs` may need updating too).
