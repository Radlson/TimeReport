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
- Flera tidsrader per dag (stämpla in/ut eller lägg in timmar manuellt). Lunch dras en gång per dag.
- Stämpling lagrar starttid internt och duration vid utstämpling; tider visas som decimaltimmar (t.ex. 7,5).
- Om ett öppet pass är äldre än 12 timmar avslutas det automatiskt med 12 h duration.
- Lunchavdrag är 45 minuter som standard och kan ändras per dag.

## Mobil

På telefon visas en sektion i taget: Idag, Översikt, Kalender och Inställningar. Byt flik med knapparna eller svep vänster/höger. Datorvyn är oförändrad.

### Lägg till på hemskärmen

**Android (Chrome):** öppna https://radlson.github.io/TimeReport/ → menyn ⋮ → **Installera appen** eller **Lägg till på startskärmen**.

**iPhone (Safari):** öppna samma adress → Dela → **Lägg till på hemskärmen**.

## Drift

Publishable-nyckeln i `config.js` är avsedd för webbläsaren. Service role-nyckeln används inte.

GitHub Pages ska publicera från `main` med sökvägen `/TimeReport/`. Relativa länkar används så att samma filer fungerar lokalt och på Pages.
