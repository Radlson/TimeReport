# Arbetstid

Personlig tidrapport. Sajten är statisk och kan ligga på GitHub Pages. Stämplingar, saldon och lösenord lagras i Supabase, inte i det här repot.

## Första starten

1. Öppna den publicerade sidan.
2. Välj ett lösenord (minst 8 tecken) och bekräfta det.
3. Därefter räcker lösenordet för att logga in. Ingen e-postadress visas.

Lösenordet väljs av dig i webbläsaren. Det finns inget förvalt lösenord i repot.

## Regler

- 40 timmar per vecka, 8 timmar per vardag.
- Helger och svenska röda dagar har förväntad tid 0. Arbetad tid på en röd dag räknas fullt som plus.
- Röda dagar följer Lag (1989:253) om allmänna helgdagar. Antagande: julafton, nyårsafton, midsommarafton och påskafton är inte allmänna helgdagar.
- Saldot räknas från 2026-12-27.
- Flera in- och utstämplingar per dag räknas som separata pass. Lunch dras en gång per dag.
- Om ett pass är öppet i 12 timmar stämplas det ut automatiskt.
- Lunchavdrag är 45 minuter som standard och kan ändras per dag.

## Drift

Publishable-nyckeln i `config.js` är avsedd för webbläsaren. Service role-nyckeln används inte.

GitHub Pages ska publicera från `main` med sökvägen `/TimeReport/`. Relativa länkar används så att samma filer fungerar lokalt och på Pages.
