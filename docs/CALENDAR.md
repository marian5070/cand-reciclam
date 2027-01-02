# Calendarul de colectare: actualizare anuală (Sectorul 1)

Romprest publică pentru casele din Sectorul 1 un calendar pe an: zilele săptămânale de menajer și,
pentru reciclabil, liste de date la două săptămâni („miercuri din săptămâna pară: 13, 27 ianuarie…”).
Listele sunt valabile un an calendaristic. Documentul acesta spune ce se întâmplă la trecerea dintre
ani, cum se încarcă un calendar nou și ce s-a întâmplat la cel din 2027.

Sursa: <https://programe.romprest.eu/sectorul-1/colectare-selectiva/program-colectare-case.html>

## Ce se întâmplă singur

| Moment | Ce face aplicația |
|---|---|
| Lista unei străzi s-a terminat, calendarul nou nu e publicat | Pagina adresei și unealta MCP spun „programul următor nu e publicat încă”, cu ultima dată și sursa. Menajerul, care nu are listă, merge mai departe. Notificările push pentru reciclabil nu pleacă. |
| În fiecare zi, 06:30 UTC | `check-s1-calendar` citește pagina operatorului și ultima dată din bază. Nu scrie nimic. |
| Operatorul publică un an mai nou | Verificarea trimite `/fail` în Healthchecks („new_calendar”): e timpul să încarci. |
| Pagina nu se mai citește (titlu fără an, zero liste) | Verificarea trimite `/fail` („unreadable”): forma paginii s-a schimbat, culegătorul trebuie privit înainte de orice încărcare. |

## Principiul

Operatorul este sursa de adevăr. Rolul aplicației este preluarea și publicarea: datele ajung la om exact
cum le-a publicat operatorul, cu legătura la pagina lui. Nu corectăm o dată care ni se pare greșită, nu
prelungim o cadență și nu ghicim un an. Verificările de la încărcare există ca să prindă greșelile
noastre de citire, nu ca să judece datele operatorului: ce iese din tipar se notează, nu se schimbă.

## Cum se încarcă un calendar nou

Totul se rulează din `api/`, pe server.

1. **Uită-te la pagină.** `node dist/scripts/check-s1-calendar.js` spune anul publicat și câte rânduri
   au liste de date. Dacă raportează „unreadable”, deschide pagina și compară forma listelor cu ce
   așteaptă `src/scrapers/sector1.ts`.
2. **Culege.** `npm run scrape:s1` scrie `data/s1_raw.json` (fișier urmărit în git: diferența față de
   anul trecut se vede în commit). Culegătorul se oprește singur dacă pagina nu numește anul sau dacă
   o listă nu acoperă 12 luni.
3. **Verifică înainte să încarci.** Cel puțin:
   - toate datele sunt în anul așteptat;
   - fiecare dată cade în ziua săptămânii scrisă pe rând;
   - între două date consecutive sunt 14 zile. O abatere care există și pe pagina operatorului este
     data lui, deci rămâne; se notează mai jos. O abatere care nu există pe pagină este greșeala
     noastră de citire și se repară în culegător;
   - numărul de rânduri și de străzi e apropiat de cel de anul trecut.
4. **Fă o copie a bazei de date.**
   `docker exec cand-reciclam-db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > /opt/apps/backups/<nume>/cand-reciclam.sql.gz`
5. **Încarcă.** `npx tsx src/scripts/load-s1.ts`. Înlocuiește tot Sectorul 1 într-o singură tranzacție.
   Refuză să pornească dacă listele sunt din ani diferiți, dintr-un an trecut, sau dacă a citit sub
   90 % din segmentele existente. Nu e nevoie de repornirea API-ului.
6. **Verifică prin producție.** Unealta MCP pentru o adresă cu listă (`recycling_collection_schedule`),
   pagina adresei în browser, apoi din nou `check-s1-calendar`, care trebuie să spună „current”.
7. **Notează în [CHANGELOG.md](../CHANGELOG.md)** ce s-a schimbat față de anul trecut și comite.

Ce păstrează încărcarea: identificatorii străzilor (după slug), deci legăturile salvate și adresele
abonaților rămân valabile. Ce nu păstrează: identificatorii de zonă și de program, care se refac.

## Ce s-a întâmplat la calendarul 2027

| Data | Eveniment |
|---|---|
| 19–30 dec. 2026 | Listele 2026 se termină pe rând. Aplicația afișa gol, fără explicație. Din 26 dec. spune „programul următor nu e publicat încă”. |
| 31 dec. 2026 | Romprest publică 2027, cu altă formă a listelor: fără două puncte după lună și cu rând nou între ziua săptămânii și luni. |
| 1–2 ian. 2027 | Verificarea zilnică raportează „unreadable” (an 2027, zero liste citite). Nimic greșit nu ajunge în bază. |
| 2 ian. 2027 | Culegătorul învață forma nouă. La verificarea de la pasul 3 se vede că ianuarie lipsea din toate listele: rândul nou lipea luna de cuvântul dinainte. Reparat, plus paza „lista acoperă 12 luni”. Încărcat: 4 234 de segmente, 1 309 liste, 2 ianuarie – 29 decembrie 2027. |

Observații, fără efect asupra datelor:

- **Decembrie 2027, miercuri.** Pe pagina operatorului, lista „săptămâna pară” are în decembrie 8 și
  22, iar cea „impară” 1, 15 și 29; până în noiembrie, ambele merg din 14 în 14 zile. Sunt publicate
  la noi exact așa. Dacă operatorul își schimbă pagina în cursul anului, verificarea zilnică nu
  observă: ea compară doar anul.
Rămas deschis:

- **Aplicația instalată poate arăta o dată programul vechi.** `pwa/public/sw.js` servește răspunsurile
  API din copia păstrată și le reîmprospătează în fundal, deci prima deschidere după o încărcare arată
  datele dinainte. Nerezolvat.
