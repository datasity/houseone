# HotelOps

Hotel, bar and kitchen day book. One page app (`index.html`) plus small server functions in `api/` that read and write a Google Sheet.

## How the data is kept

- Google Sheet with one tab per table: Users, Rooms, Products, Bookings, Walkins, ShortRests, Payments, Debts, Expenses, BarDays, BarLines, MeatDays, DayClose, Meta, Audit.
- Staff never touch the sheet. Every save goes through `/api/sync`, which checks the person's role on the server.
- Deletes are soft: the row stays, with `deleted` stamped (date and who). History is never removed.
- PINs are stored as salted scrypt hashes, never as plain text.
- Every change is written to the Audit tab with the signed-in person's name.

## Vercel environment variables

| Name | What to put |
| --- | --- |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON key file |
| `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key file (the whole thing, including the BEGIN and END lines) |
| `SHEET_ID` | The ID of the Google Sheet |
| `SESSION_SECRET` | Any long random text (40+ characters) |
| `SETUP_KEY` | A password you choose, used once to set up the database |

Never put these in the code or commit them to GitHub.

## First run

1. Open the site. It shows "Set up the database".
2. Type the setup key and choose the three starting PINs.
3. Sign in.

## Roles

- Owner: everything.
- Front desk: rooms, rooms expenses and debts, rooms close of day.
- Bar: bar, kitchen, bar and meat debts, bar expenses, bar close of day.
