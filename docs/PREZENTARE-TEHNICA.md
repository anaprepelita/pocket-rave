# Pocket Rave — Muzică în pixeli

Pocket Rave transformă sunetul unei file din browser în bare reactive și versuri pe un OLED de 128 × 64 pixeli, controlat de Arduino UNO R4 Minima. Muzica se aude prin calculator. Montajul nu folosește un difuzor sau un modul MP3 separat.

[Deschide pagina publică](https://pocketrave.ana-prepelita.workers.dev/) · [Arhitectură și protocol](ARHITECTURA.md) · [Revizie tehnică](REVIZIE-TEHNICA.md)

## Ce face proiectul

| Mod OLED                             | Afișare                             |
| ------------------------------------ | ----------------------------------- |
| Bare                                 | Artist, melodie și 16 bare reactive |
| Bare cu versuri                      | Artist, melodie, versuri și bare    |
| Doar versuri                         | Versuri fără bare și metadate       |
| Bare cu versuri fără titlu și artist | Versuri și bare, fără antet         |

La pornire apare animația Scuba Kitty. După conectarea plăcii, OLED-ul indică pasul de partajare a filei. În primele două moduri, introducerea cu artistul și melodia durează 3 secunde; apoi metadatele rămân deasupra barelor.

Barele analizează direct sunetul partajat. Extensia **Pocket Rave Sync**, activată pe aceeași filă, furnizează titlul, artistul și poziția playerului. Cardul clipului caută versuri cu timpi în LRCLIB. Pagina afișează versul curent și timpul sursei; pauza și saltul în melodie sunt urmărite prin extensie. Disponibilitatea și alinierea versurilor depind de datele găsite pentru înregistrare.

## Componente și montaj

| Componentă                                               | Cantitate |
| -------------------------------------------------------- | --------: |
| Arduino UNO R4 Minima sau placă compatibilă              |         1 |
| OLED SSD1306 I²C, 128 × 64                               |         1 |
| Fire Dupont potrivite conectorilor                       |         4 |
| Cablu USB-C de date, compatibil cu portul calculatorului |         1 |
| Calculator cu Chrome sau Edge și port USB                |         1 |

| OLED | Arduino | Rol         |
| ---- | ------- | ----------- |
| VCC  | 3.3V    | Alimentare  |
| GND  | GND     | Masă comună |
| SDA  | A4      | Date I²C    |
| SCL  | A5      | Ceas I²C    |

Montajul se face cu USB-ul deconectat. Sketch-ul folosește adresa OLED `0x3C`.

## Pornire

1. În Arduino IDE, instalează suportul pentru **Arduino UNO R4 Minima**, **Adafruit GFX Library** și **Adafruit SSD1306**.
2. Deschide `dist/PocketRaveLive/PocketRaveLive.ino`, păstrând `video_frame.h` în același folder. Selectează placa și portul corecte, apoi încarcă programul.
3. Închide Serial Monitor. Deschide pagina publică și apasă **Conectează Arduino**.
4. Pornește melodia într-o altă filă. Din Pocket Rave, selectează acea filă și bifează **Share tab audio**.
5. Pentru metadate și versuri, activează extensia pe aceeași filă și selectează un mod cu versuri. Apasă cardul pentru sincronizare.

[Instrucțiunile extensiei](../ChromeSync/README.md)

## Structura codului

| Director / fișier       | Responsabilitate                                         |
| ----------------------- | -------------------------------------------------------- |
| `src/app.js`            | Interfață, conexiune USB și ciclul capturii audio        |
| `src/core/lyrics.mjs`   | Citirea LRC, paginare și selectarea înregistrării        |
| `src/core/metadata.mjs` | Titlu, artist, identificarea sursei și timpul playerului |
| `src/core/protocol.mjs` | Codarea mesajelor trimise către Arduino                  |
| `src/core/display.mjs`  | Text pentru OLED și formatarea timpilor                  |
| `dist/`                 | Pagina statică, analiza audio și pachetele de publicat   |
| `dist/PocketRaveLive/`  | Sursele firmware-ului și animația                        |
| `ChromeSync/`           | Extensia: citirea playerului și comunicarea cu pagina    |
| `tests/`                | Teste de logică și integrare simulată                    |
| `scripts/`              | Build și verificarea fișierelor/pachetelor               |

`dist/app.js` este generat. Modificările logicii paginii se fac în `src/`, apoi se rulează build-ul.

## Dezvoltare și verificare

Este necesar **Node.js 24 sau mai nou** pentru uneltele proiectului.

```powershell
npm ci
npm run check
```

`npm run check` verifică analiza statică, formatarea, build-ul, pachetele și testele. Fluxul GitHub Actions rulează aceeași comandă la push și pull request.

```powershell
npm run format    # formatează sursele web și documentația
npm run build     # generează pagina și cele două pachete ZIP
```

Prettier, ESLint, esbuild și fflate sunt unelte de dezvoltare. Pagina publicată rulează în browser, fără un server Node.js. Stilul C++ este definit în `.clang-format`; headerul animației este o resursă generată și nu se reformatează.

## Publicare

Rulează `npm run build`, apoi încarcă folderul **dist** într-un **New deployment** al Worker-ului Cloudflare. După publicare, reîncarcă pagina cu **Ctrl + F5**. Actualizarea firmware-ului se face separat, prin Arduino IDE.

## Inspirație și contribuții

Proiectul pornește de la tutorialul [Build a Pocket Rave with Arduino](https://www.codedex.io/projects/build-a-pocket-rave-with-arduino) de Shiyamaladevi R S, publicat pe Codédex. Această versiune adaugă analiza audio din browser, transportul USB cu confirmare, cele patru moduri OLED, metadatele melodiei și sincronizarea versurilor prin extensie.

Fonturile păstrează licențele OFL în `dist/assets/fonts/`.
