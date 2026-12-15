# Revizie tehnică pentru prezentarea proiectului

Evaluarea urmărește ce poate verifica un intervievator în cod: responsabilități clare, comportament în caz de eroare, teste utile și instrucțiuni reproductibile.

## Modificări făcute

- Logica fără dependențe de browser este separată în module pentru versuri, metadate, protocol și formatarea afișării. Interfața și resursele audio/USB rămân în controlerul aplicației.
- Build-ul generează pagina și descărcările din sursele canonice. Testele protocolului importă modulul real, fără extragerea funcțiilor din textul codului.
- ESLint verifică variabilele nefolosite, numele nedefinite, ramurile inaccesibile și comparațiile. Prettier și clang-format uniformizează stilul.
- Codul și stilurile controalelor manuale eliminate au fost curățate. Interfața păstrează cardul sursei și versurile curente cu timpi.
- Datele nevalide din răspunsurile serviciului de versuri sunt filtrate, ajustările LRC sunt verificate, iar cache-ul căutărilor este limitat.
- Paginarea unei fraze nu mai poate depăși începutul frazei următoare. Marcajul temporal afișat este cel al frazei LRC originale, inclusiv precizia în milisecunde.
- Opririle simultane folosesc aceeași operație de eliberare a resurselor. Deconectarea USB așteaptă închiderea contextului audio.
- GitHub Actions rulează verificările web și ale extensiei la fiecare push și pull request. Fișierele generate și copiile extrase local sunt excluse din Git.

## Dovezi automate

`npm run check` acoperă analiza statică, formatarea, build-ul și testele pentru:

- semnale audio sintetice, liniște, benzi de frecvență și limitele valorilor;
- cadre USB, checksum, ACK întârziat, controlul fluxului și eliberarea conexiunii;
- cele patru moduri, cardul fără ID video și păstrarea capturii în timpul sincronizării;
- LRC cu timpi rapizi, offset, salt înapoi și precizia marcajelor temporale;
- răspunsuri asincrone întârziate și operații de oprire suprapuse;
- selectarea filei din extensie, verificarea originii mesajelor și expirarea datelor;
- concordanța arhivelor de descărcat cu sursele actuale.

Aceste teste folosesc simulări pentru browser, USB și extensie. Fluxul GitHub Actions este pregătit în proiect; rularea lui pe GitHub poate fi verificată după încărcarea fișierelor în repository.

## Rezultatele verificării locale — 12 decembrie 2026

| Verificare                                    | Rezultat                                                                             |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| `npm run check`                               | Trecut: lint, formatare, build, verificarea pachetelor și cele șase suite JavaScript |
| Compilare pentru `arduino:renesas_uno:minima` | Trecut: 116.716 octeți flash (44%), 6.016 octeți RAM global (18%)                    |
| Rulare GitHub Actions                         | Flux pregătit; urmează rularea după publicarea în repository                         |
| Browser și montaj fizic după această revizie  | Nu au fost testate în această etapă                                                  |

## Pentru demonstrația la interviu

Arată montajul și o sesiune reală: conectare, partajarea audio, schimbarea modurilor, pauză, salt în melodie și deconectare. O înregistrare scurtă a acestei probe oferă dovezi pe care testele simulate și compilarea nu le pot înlocui.

Explică contribuțiile față de tutorial și traseul datelor: audio în browser → analiză → USB → Arduino → I²C → OLED. Explică separat de ce barele pot funcționa cu orice audio partajat, iar versurile necesită metadate și timpi potriviți înregistrării. Titlurile ambigue, reclamele și versiunile live rămân limite reale ale surselor externe.

## Verificare suplimentară pentru publicare în etape

Au fost reproduse cu teste care eșuau înainte de corecție două probleme: revenirea aceleiași surse după întrerupere nu relansa încărcarea versurilor, iar un eșec întârziat al injectării extensiei putea șterge selecția unei file noi. Ambele au teste de regresie și corecții în cod. Extensia pregătită este versiunea 1.4.2, cu aceleași permisiuni și același identificator.

[Ordinea publicării și mesajele de commit](PUBLICARE-PE-ETAPE.md) separă firmware-ul, modulele, extensia, aplicația web și verificările finale. Pachetele sunt incrementale și nu conțin dependențe instalate, backupuri sau setări IDE.
