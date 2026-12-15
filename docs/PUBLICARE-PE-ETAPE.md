# Publicarea codului în etape

Cele cinci pachete sunt incrementale: fiecare adaugă fișiere peste etapa anterioară, în același repository. Nu crea câte un repository separat pentru fiecare arhivă.

Repository verificat: [anaprepelita/pocket-rave](https://github.com/anaprepelita/pocket-rave). La verificare, acesta conținea doar `README.md`. Copia lui originală este salvată local în `build/github-readme-original.md`. Repository-ul online nu a fost modificat.

## Ordinea commiturilor

| Etapă | Conținut                                                              | Mesaj de commit                                        |
| ----- | --------------------------------------------------------------------- | ------------------------------------------------------ |
| 01    | Sketch Arduino, animație, montaj și convenții de bază                 | `feat(firmware): adaugă afișarea Pocket Rave pe OLED`  |
| 02    | Modulele pentru versuri, metadate, afișare și protocol; teste unitare | `feat(core): adaugă logica pentru versuri și protocol` |
| 03    | Extensia, comunicarea paginii cu extensia și testele aferente         | `feat(sync): adaugă citirea playerului din browser`    |
| 04    | Interfața, captura audio, build-ul și testele de integrare            | `feat(web): adaugă interfața și fluxul audio USB`      |
| 05    | GitHub Actions și documentația tehnică finală                         | `ci: verifică proiectul și completează documentația`   |

Titlurile sunt imperative, au sub 72 de caractere și nu se termină cu punct. Etapele descriu publicarea codului actual, nu pretind o cronologie anterioară de dezvoltare.

## Cum folosești pachetele

1. Deschide folderul local `build/publication`. `manifest.json` listează fiecare fișier, mesajul de commit și verificarea etapei.
2. Dezarhivează **01-firmware.zip**. În GitHub, din pagina principală a repository-ului, alege **Add file → Upload files** și adaugă conținutul extras, păstrând directoarele.
3. Verifică lista fișierelor și folosește mesajul etapei 01. Fă commit.
4. Continuă în aceeași ordine cu etapele 02–05. La fiecare etapă, verifică ce fișiere sunt noi sau înlocuite înainte de commit.
5. Arhivele sunt pentru extragere locală. Publică fișierele din ele, nu arhivele ZIP ca înlocuitor pentru codul sursă.

Nu copia folderul `node_modules`, directoarele de backup, datele IDE sau fișierele din `build/` în repository. Acestea nu fac parte din pachete. ZIP-urile pentru utilizatori și `dist/app.js` se generează prin `npm run build` și sunt excluse din Git.

## README-ul existent

Etapele 01–04 nu includ `README.md`. În etapa 05 este inclus conținutul README-ului tău de pe GitHub, doar formatat uniform. Textul și imaginile existente sunt păstrate. Dacă l-ai editat pe GitHub după pregătirea pachetelor, compară versiunea nouă înainte să o înlocuiești.

Prezentarea tehnică propusă este separată, în `docs/PREZENTARE-TEHNICA.md`. O poți consulta și integra ulterior în README; pachetele nu înlocuiesc documentația ta cu această prezentare.

## Verificarea fiecărei etape

- **01:** compilare pentru `arduino:renesas_uno:minima`; animația și cablarea se probează pe montajul real.
- **02:** cu Node.js 24 sau mai nou, rulează `node tests/core.test.cjs`.
- **03:** rulează `node tests/extension.test.cjs`, `node tests/page-bridge.test.cjs` și `node tests/badge-state.test.cjs`.
- **04:** rulează `npm ci`, apoi `npm run lint` și `npm test`.
- **05:** rulează `npm run check`. După push, verifică rezultatul din tabul **Actions** al repository-ului.

Interfața completă se poate construi după etapa 04. Până atunci, etapele sunt componente verificabile separat; nu reprezintă o pagină web completă. Activarea CI în etapa 05 evită rularea unui build incomplet în primele commituri.

## Regenerarea pachetelor

După alte modificări ale codului, rulează:

```powershell
npm run check
npm run publication:prepare
```

Pregătirea folosește lista explicită de fișiere din script și verifică arhivele generate. Un fișier sursă nou trebuie adăugat în lista etapei potrivite. Copia README de pe GitHub trebuie să fie disponibilă local înainte de regenerare.
