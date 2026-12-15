# Cum funcționează Pocket Rave

## Cele trei componente

1. **Pagina web** primește prin partajare sunetul unei file. AudioWorklet-ul calculează nivelul general, basul și 16 benzi de frecvență, apoi pagina trimite datele prin Web Serial.
2. **Arduino** validează mesajele USB și desenează barele, titlul, artistul și versurile pe OLED prin I²C. Placa nu redă muzica.
3. **Extensia** citește metadatele și poziția elementului audio/video din fila activată de utilizator. Pagina folosește aceste date pentru titlu și pentru timpul versurilor.

Partajarea audio și activarea extensiei sunt două operații distincte. Trebuie aleasă aceeași filă în ambele. Captura audio singură nu oferă în mod garantat titlul, artistul sau poziția playerului. Cardul de sincronizare folosește metadatele și timpul playerului activ. Pentru un ID YouTube valid este afișată miniatura clipului; dacă identificatorul lipsește, cardul rămâne disponibil cu o imagine generică pentru sursa audio.

## Sunet și afișare

AudioWorklet-ul procesează sunetul separat de interfață, în aproximativ 30 de cadre pe secundă. Cele 16 filtre acoperă frecvențe centrale între 45 Hz și 6200 Hz. Valorile sunt limitate la 0–255 și sunt netezite pentru desenarea barelor. Ieșirea worklet-ului este silențioasă, astfel încât pagina nu dublează sunetul original.

Protocolul transmite fiecare bandă de trei ori pentru compatibilitate cu formatul de 48 de valori. În lipsa unor cadre proaspete timp de 700 ms, placa golește barele. În modurile Bare și Bare cu versuri, introducerea cu artist, titlu și durată durează 3 secunde și începe când este detectat sunet; ulterior rămâne antetul cu artist și titlu. Modurile Doar versuri și Bare cu versuri fără titlu și artist ascund atât antetul, cât și introducerea. Nu se desenează separatoare, iar barele reziduale mai mici de 3 pixeli sunt omise.

## Versuri

Căutarea LRCLIB folosește titlul, artistul și durata clipului. Sunt selectate rezultate cu titlu și artist compatibile și o diferență de durată de cel mult 2 secunde. Această potrivire reduce erorile, dar nu garantează că fiecare înregistrare are versuri perfect aliniate. Versiunile live, introducerile suplimentare, remixurile și datele greșite din sursă pot să nu aibă un rezultat potrivit. În lipsa unor timpi compatibili este afișat un mesaj de indisponibilitate.

Versurile primite de la serviciu conțin timpi expliciți în format LRC, inclusiv ajustarea opțională `[offset:…]`. Sunt afișate în pagina web cu marcajul temporal curent. Nu există controale de încărcare/lipire a versurilor, iar textul fără timpi este respins. OLED-ul afișează cel mult 3 rânduri a câte 21 de caractere pentru versuri. Accentele sunt transliterate pentru fontul ASCII folosit pe placă.

Pauza, saltul în melodie și viteza playerului sunt urmărite prin extensie. Dacă sursa nu mai trimite date, timpul textului se oprește. Oprirea capturii, schimbarea clipului sau ștergerea versurilor invalidează răspunsurile asincrone vechi.

## Protocol USB

Portul este deschis la **115200 baud**. Pagina trimite comanda `H` și așteaptă răspunsul `POCKET_RAVE_AUDIO_V3` înainte de trimiterea datelor.

| Mesaj                         | Rol                                                                                                |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| Cadru binar, 57 octeți        | Antet A5 5A, dimensiune payload 53, ID, nivel, bas, contor de impulsuri, 48 valori și checksum XOR |
| `ACK,id,total` / `NAK,id`     | Confirmarea sau respingerea unui cadru audio                                                       |
| `M,0` / `M,1` / `M,2` / `M,3` | Bare / Bare cu versuri / Doar versuri / Bare cu versuri fără titlu și artist                       |
| `N,titluHex,artistHex,durată` | Titlu și artist, fiecare maximum 42 caractere ASCII; durata în secunde                             |
| `N`                           | Ștergerea metadatelor                                                                              |
| `L,hex`                       | O pagină de versuri: 63 caractere ASCII, codate în 126 cifre hexazecimale                          |
| `C`                           | Ștergerea versurilor de pe placă                                                                   |
| `X`                           | Oprirea vizualizării audio și golirea datelor afișate                                              |
| `Q` / `T`                     | Diagnostic pentru stare / textul curent                                                            |

Comenzile text se termină cu newline. Pagina păstrează un singur cadru audio neconfirmat și înlocuiește cadrele intermediare cu cel mai nou, ca să nu se acumuleze întârziere.

## Date și conexiuni externe

Analiza audio se face în browser; aplicația nu trimite sunetul către un serviciu de recunoaștere. Căutarea versurilor trimite titlul și artistul la LRCLIB. Miniatura clipului este încărcată de la YouTube. Extensia păstrează starea în sesiunea browserului și expune datele doar paginilor autorizate. Compatibilitatea cu serverul local din versiunea anterioară este păstrată, dar pagina publică nu depinde de acesta.

Titlul unui videoclip nu este o bază de date muzicală: dacă artistul nu poate fi dedus, apare „Artist indisponibil”. Un canal de încărcare obișnuit nu este tratat drept artist. Sufixul de canal „- Topic” este eliminat.

## Surse și pachete

Logica paginii este în `src/`, iar build-ul publicat este în `dist/`, ale extensiei în `ChromeSync/`, iar sketch-ul curent este `dist/PocketRaveLive/PocketRaveLive.ino`. Comanda `npm run package` regenerează cele două ZIP-uri și copia compatibilă a firmware-ului din rădăcina `dist/`. Arhivele includ doar fișierele necesare; folderele extrase și setările IDE nu sunt incluse. `npm run build` generează atât aplicația din modulele `src/core/`, cât și pachetele. Marcajele temporale din pagină păstrează timpul frazei LRC, chiar când OLED-ul împarte fraza în mai multe pagini.

Verificările automate folosesc semnale audio sintetice și simulări de browser/USB/extensie. Compilarea pentru UNO R4 Minima verifică sketch-ul, dar nici simulările, nici compilarea nu înlocuiesc o probă cu placa și OLED-ul conectate.
