# Fourfold

A light, colour-coded four-quadrant to-do list. Where a task sits says **when** you'll do it. Its colour says **who it's for**.

- **Red:** Exec & ROI (CEO, board, key clients, bottom line). Only ever set by you.
- **Blue:** Team.
- **Green:** You.
- **Grey:** Admin.

It's a plain web app (HTML, CSS and JavaScript) with no server and no build step. It installs like a normal app on Windows, Mac, iPhone and Android. Your tasks live on your device and, if you switch it on, in one file in your Google Drive.

## What's in version 1

- **The four quadrants:** Do now, Plan, Delegate and Later. Drag tasks between them on desktop, or tap a task to edit it.
- **Quick add:** type something like `Budget review @ceo tomorrow`. Fourfold suggests a colour, quadrant and due date, and shows where the task will land before you add it.
- **Red only when you confirm it:** words like @ceo, @board, €, "client" or ROI only *suggest* red. You tap **Confirm**, or pick Red yourself.
- **Brain dump:** paste rough notes from a meeting. They're split into separate to-dos by line, sentence or comma, and wait in the **Inbox**. Anything left untouched for 24 hours sorts itself using its suggestion.
- **Sort with Claude (optional):** one request covers the whole inbox, using a small model. Red is still only a suggestion.
- **Delete that learns:** when you remove a task, Fourfold asks why: *didn't get to it, someone else did it, wasn't important, duplicate* or *too vague*. Once the same reason comes up 3 times for a colour, removing that colour takes one tap with no question. **Undo** always works.
- **Colours panel:** shows how many open tasks each colour has, and doubles as the filter.
- **Waiting on:** lists delegated tasks. Each can have a follow-up date, which is optional and suggests one week out. Overdue follow-ups turn red.
- **Red alert:** a red task with no update for 3 days is flagged, with a "Still on it" button to clear the flag.
- **Send to Outlook:** downloads a `.ics` file. Every event is marked **private** and shown as **free**, coloured with Outlook categories (Fourfold Red, Blue, Green, Grey).
  - **Hybrid** (the default, needs no access): one all-day summary per day, plus private blocks for red tasks.
  - **Smart blocks** (once you import your calendar): each task becomes a private focus block, fitted between your meetings. It stays on until you disconnect. If your calendar file gets older than 8 days, Fourfold warns you instead of quietly switching back.
- **Sync** through Google Drive, a backup download, and offline use.

## Token use

Sorting, colours, splitting brain dumps, auto-sort, learning and calendar planning all run on simple rules in the app, so they cost **zero tokens**. Claude is used only when you tap **Sort with Claude**, which makes one small request for the whole inbox. The model is set in Settings and defaults to `claude-haiku-5-5`.

## 1. Try it on your computer (2 minutes)

Most features work when you simply open `index.html` in Chrome or Edge. To get everything working, including installing and Drive sync, run a local web server from this folder:

```
python -m http.server 8765
```

Then open http://localhost:8765.

## 2. Put it online so all your devices can use it (free)

Use one of these:

- **Netlify Drop:** go to app.netlify.com/drop and drag this folder onto the page. You get an `https://…netlify.app` address.
- **GitHub Pages:** put the files in a repository, then turn on Pages under Settings › Pages.

Open that address on each device and **install it**:

- **Chrome or Edge:** use the install icon in the address bar.
- **iPhone (Safari):** Share › Add to Home Screen.
- **Android (Chrome):** menu › Install app.

## 3. Switch on Google Drive sync (about 5 minutes, one time)

1. In the Google Cloud Console, create a project and enable the **Google Drive API**.
2. Set up the **OAuth consent screen**. Choose External, leave it in Testing, and add your own Google address as a test user.
3. Create an **OAuth client ID** of type **Web application**. Under *Authorised JavaScript origins*, add the address from step 2 (for example `https://yourname.netlify.app`) and `http://localhost:8765` if you test locally.
4. In Fourfold, open **Settings**, paste the Client ID, and tap **Connect Google Drive**.

Fourfold uses the narrow `drive.file` permission, so it can only see the one file it creates (`fourfold-data.json`) and nothing else in your Drive. Do steps 3–4 once per device with the same Client ID.

Sync merges task by task, so edits on your phone and laptop combine rather than overwrite each other. Google sign-ins last about an hour. When yours expires, the sync button says **Tap to reconnect Drive**, and one tap fixes it.

## 4. Into your own Outlook calendar with Power Automate (no IT needed)

Fourfold saves your planned focus blocks to **Google Drive › Fourfold calendar › fourfold-calendar.json**. A Power Automate flow, set up once, watches that folder. Whenever the file changes, the flow removes its previous blocks from your main Outlook calendar and adds the new ones: free, private and coloured with the categories *Fourfold Red*, *Fourfold Blue*, *Fourfold Green* and *Fourfold Grey*. Turn it on in the Calendar card with **Turn on**; Google Drive sync must be connected first. Step-by-step flow instructions are in the chat where this app was built.

## 4b. Alternative: Outlook feed (separate calendars) (automatic, no IT access needed)

Fourfold keeps **four private calendar links** up to date, one per colour, in a *secret* GitHub gist. A secret gist is unlisted: only people with the link can open it. You subscribe to the links once in Outlook, and Outlook refreshes them by itself. The events are **free**, **private**, and visible only to you.

1. **Create a GitHub token.** On GitHub, go to profile picture › **Settings** › **Developer settings** › **Personal access tokens** › **Tokens (classic)** › **Generate new token (classic)**.
   - **Note:** Fourfold feed
   - **Expiration:** 1 year
   - Tick **only** `gist`
   - Click **Generate token**, then copy the token (it starts with `ghp_`).
2. **Publish the feed.** In Fourfold on your computer, open **Settings** › **Outlook feed**, paste the token, and click **Publish now**. Four links appear.
3. **Subscribe in Outlook.** For each link: **Calendar** › **Add calendar** › **Subscribe from web**. Paste the link, name it (for example *Fourfold Red*), pick the matching colour, and click **Import**.

**Good to know:**
- Outlook refreshes subscribed calendars on its own schedule, usually every few hours but sometimes up to a day, so a change doesn't show instantly.
- To fit blocks around your meetings, import your calendar file once a week (see section 7).
- If your company has rules about work information on outside services, tick **Hide task names**. Outlook then shows "Focus block (Red)" instead of the task name.
- **Stop feed** in Settings deletes the links on GitHub.

## 5. Optional: connect Outlook directly (needs IT access)

This lets Fourfold read when you're busy and keep **private focus blocks**, shown as free and coloured per Fourfold colour, in your work calendar by itself, with no files to download.

1. Sign in to the **Microsoft Entra admin center** (entra.microsoft.com) with your work account, then go to **App registrations** › **New registration**.
2. Fill in the form:
   - **Name:** Fourfold
   - **Supported account types:** *Accounts in this organizational directory only*
   - **Redirect URI:** platform **Single-page application (SPA)**, address `https://joisu01.github.io/fourfold/` (with the slash at the end)
   - Click **Register**.
3. On the app's **Overview** page, copy the **Application (client) ID** and the **Directory (tenant) ID**.
4. Go to **API permissions** › **Add a permission** › **Microsoft Graph** › **Delegated permissions**, tick **Calendars.ReadWrite** and **MailboxSettings.ReadWrite** (lets Fourfold create its colour categories), then click **Add permissions**.
5. In Fourfold on your computer, open **Settings**, paste both IDs under **Outlook**, and click **Connect Outlook**.

**If the company blocks it:** you may see "Need admin approval", or be unable to create the registration at all. In that case, ask IT to register the app or "grant admin consent" for Calendars.ReadWrite and MailboxSettings.ReadWrite.

**How it behaves once connected:**
- Fourfold syncs when you open it, a few seconds after you change tasks, and every 15 minutes while it's open.
- Blocks already in your calendar stay where they are. They only move or disappear when a meeting lands on them, or when the task is done or removed.
- Microsoft asks you to sign in again about once a day. One tap does it.
- Connecting on one computer is enough. Your phone shows the same blocks through Drive sync.

## 6. Optional: Claude sorting

Get an API key from console.anthropic.com and paste it into **Settings**. The key stays on that device and is never synced.

## 7. Outlook without connecting (files)

- **Sending tasks to Outlook:** tap **Download for Outlook (.ics)** and open the file. Outlook adds the events. Sending a newer file should update those events rather than add copies.
- **Getting your meetings in (for smart blocks):** export your calendar as a `.ics` file and use **Import calendar file**.
  - In classic Outlook: File › Save Calendar.
  - In new Outlook or Outlook on the web: Settings › Calendar › Shared calendars › Publish a calendar, if your company allows it. Open the ICS link to download the file.
  - Fourfold keeps only the busy times for the next 3 weeks, never meeting titles.

## Known limits of version 1

- **No auto-updating subscription feed.** A link that Outlook refreshes on its own needs a small server, so it's planned for version 2. For now, download a new `.ics` file when your plan changes.
- **Published-calendar links often fail.** Outlook usually doesn't let other web apps read its link directly. If **Use published link** fails, download the file from that link and import it.
- **Time zones:** meeting times are read in your own time zone. That's correct when your calendar and computer share the same zone.
- **Recurring meetings:** daily, weekly, monthly and yearly repeats are handled, which covers what Outlook normally uses. Very unusual repeat rules may be missed.
- **Reminders only appear while the app is open.** Overdue follow-ups are shown in the app, but there are no phone notifications yet.

## Files

| File | What it is |
|---|---|
| `index.html` | The page |
| `styles.css` | The look |
| `app.js` | All the logic: tasks, learning, calendar, sync, Claude |
| `sw.js` | Lets the app work offline |
| `manifest.webmanifest`, `icon*` | Makes it installable |
