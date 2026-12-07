# Daily console

A daily planner and journal, run as a web page. Add it to the Home Screen on an iPad or iPhone (Share, then Add to Home Screen).

Entries are saved on the device only, so back up often. Nothing here holds personal data.

## Calendar links (iCloud, Outlook, school apps)

Home > Calendars > Calendar links. Paste a calendar subscription link (webcal:// or https://). The page asks `/api/ics` (a Vercel function) to read it, because browsers can't read those links directly. You must be signed in. Links are saved privately to your account, never in this repository: anyone with a link can read that calendar.

Run the parser tests with `npm install` then `npm test`.
