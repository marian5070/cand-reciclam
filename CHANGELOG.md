# Jurnal de versiuni

Ce s-a schimbat în Când reciclăm, pe versiuni, cu cele mai noi sus. Versiunile sunt etichete git
(`git tag`). Datele sunt în ora României.

## 1.1.0 · 2 ianuarie 2027

Calendarul de colectare 2027 pentru Sectorul 1 și tot ce a fost nevoie ca trecerea dintre ani să nu
mai poată strica datele.

### Date

- **Calendarul Romprest 2027 este încărcat**: 4 234 de segmente de stradă, 8 462 de programe, dintre
  care 1 309 de reciclabil cu listă de date, de la 2 ianuarie la 29 decembrie 2027.
- Față de încărcarea din aprilie 2026: 52 de segmente noi, 34 scoase, 22 de zile de menajer mutate,
  câteva străzi redenumite de operator (de exemplu „Banul Manta” a devenit „Banu Manta”).
- Operatorul este sursa de adevăr. Datele sunt preluate și publicate exact cum le-a publicat el, fără
  corecturi și fără completări din partea noastră.

### Ce vede omul

- Când lista de date a operatorului s-a terminat și cea nouă nu e publicată, pagina adresei spune
  „programul următor nu e publicat încă”, cu ultima dată publicată și legătura la sursa oficială.
  Înainte nu afișa nimic și nu explica de ce. Nu se estimează nicio dată.
- Unealta MCP `recycling_collection_schedule` spune același lucru agenților: `calendarStatus`,
  `publishedThrough`, `calendarNote`.

### Culegerea și încărcarea datelor

- Anul datelor se citește din titlul paginii operatorului, nu din ceasul serverului. Rulat în ianuarie
  peste o pagină rămasă pe anul vechi, culegătorul ar fi scris date greșite cu aparență oficială.
- Culegătorul citește ambele forme ale listelor („Ianuarie: 14, 28” din 2026 și „Ianuarie 13, 27”
  din 2027) și refuză o listă care nu acoperă toate cele 12 luni.
- Încărcarea Sectorului 1 se face într-o singură tranzacție: reușește întreagă sau rămân datele
  vechi. Refuză să pornească dacă listele sunt din ani diferiți, dintr-un an trecut, sau dacă pagina
  a fost citită doar în parte.
- O stradă pe care este înregistrat un abonat la notificări nu se mai șterge la reîncărcare.

### Supraveghere

- Verificare zilnică a paginii operatorului (`check-s1-calendar`, 06:30 UTC). Anunță prin Healthchecks
  când apare un calendar nou sau când pagina nu se mai citește ca de obicei. Pe 1 ianuarie 2027 a
  raportat corect forma nouă a paginii, în loc să încarce în tăcere zero date.

### Pentru agenți (din decembrie 2026)

- Skill-ul `query-cand-reciclam` are o singură sursă (`skills/`), publicată pe site și servită prin MCP.
- Catalogul ARD servit ca `application/ai-catalog+json`; manifest Personal Agent Protocol 1.0;
  MCP Server Card; căutare pentru agenți la `/.well-known/search`.
- Un răspuns 5xx al API-ului nu mai conține textul erorii interne.

### Altele, de la 1.0.0 încoace

- Notificările push urmează listele de date ale operatorului și rulează pe ora Bucureștiului (octombrie 2026).
- Antete de securitate, HSTS și politică CSP aplicată (iulie 2026).
- Pagini `/chatgpt`, `/cum-functioneaza`, `/contact`; date structurate pentru motoare de căutare (iulie 2026).

Procedura de actualizare a calendarului: [docs/CALENDAR.md](./docs/CALENDAR.md).

## 1.0.0 · 13 aprilie 2026

Prima versiune publică (eticheta `v.1`): programul de colectare pe adresă pentru Sectorul 1 și parțial
Sectorul 2, starea de transparență pe sector, ghidul de sortare, notificări push, PWA.
