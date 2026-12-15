# Pocket Rave

Pocket Rave este un vizualizator muzical construit cu Arduino UNO R4 Minima și un ecran OLED SSD1306 de 128 × 64 pixeli.

Muzica este redată pe calculator, iar ecranul afișează bare verticale care reacționează la sunet și versuri sincronizate. Utilizatorul poate alege între patru moduri de afișare.

## Demonstrație

<details>
<summary>Vezi conectarea și utilizarea aplicației</summary>

https://github.com/user-attachments/assets/2133636d-6d97-4531-ad67-50b2554c5f11

</details>

### Montajul în funcțiune

Demonstrație cu melodia „Seal It with a Kiss” - Britney Spears, pornirea montajului, conectarea la aplicație și schimbarea modurilor de afișare pe OLED.

https://github.com/user-attachments/assets/77021968-b89f-4db5-89e8-862f48c962b4

## Ideea proiectului

Am pornit de la tutorialul
[Build a Pocket Rave with Arduino](https://www.codedex.io/projects/build-a-pocket-rave-with-arduino),
realizat de Shiyamaladevi R S și publicat pe Codédex.

După realizarea montajului și testarea animațiilor pe OLED, am extins proiectul cu:

- **Analiza audio în browser**, pentru ca barele să reacționeze la sunetul melodiei redate.
- **Transmiterea datelor prin USB**, pentru actualizarea afișării pe Arduino în timpul redării.
- **Extensia Pocket Rave Sync**, care citește metadatele și poziția playerului pentru afișarea titlului, artistului și sincronizarea versurilor.
- **Patru moduri de afișare**, care permit alegerea combinației de bare, versuri și metadate vizibile pe OLED.

Pentru aplicația web și extensie, am lucrat cu un asistent AI care a generat codul JavaScript pe baza cerințelor mele. Eu am realizat montajul, am testat funcțiile și am cerut ajustări în funcție de rezultatele obținute.

## Funcționalități

Utilizatorul poate selecta unul dintre cele patru moduri:

| Mod                                  | Conținut afișat pe OLED                              |
| ------------------------------------ | ---------------------------------------------------- |
| Bare                                 | Titlul melodiei, artistul și bare reactive la sunet. |
| Bare cu versuri                      | Titlul melodiei, artistul, versurile și barele.      |
| Doar versuri                         | Versurile, fără bare, titlu sau artist.              |
| Bare cu versuri fără titlu și artist | Versurile și barele reactive.                        |

Versurile cu timpi sunt căutate în LRCLIB. Disponibilitatea și alinierea lor depind de înregistrarea aleasă.

## Componente folosite

<img width="900" alt="Componentele proiectului Pocket Rave" src="https://github.com/user-attachments/assets/2dfdf1e1-996f-4bdc-af04-8c4c9e396468" />

| Componentă                                      | Cantitate | Rol                                                  |
| ----------------------------------------------- | :-------: | ---------------------------------------------------- |
| Arduino UNO R4 Minima                           |     1     | Controlează ecranul și primește datele prin USB.     |
| Ecran OLED SSD1306, I²C, 128 × 64 pixeli        |     1     | Afișează barele și versurile melodiei.               |
| Fire Dupont                                     |     4     | Conectează ecranul la Arduino: VCC, GND, SDA și SCL. |
| Cablu USB de date, cu mufă USB-C pentru Arduino |     1     | Alimentează placa și permite transferul de date.     |
| Calculator cu port USB                          |     1     | Redă muzica și rulează aplicația de analiză audio.   |

## Cum lucrează împreună?

Aplicația Pocket Rave analizează sunetul din fila partajată a browserului și trimite prin USB datele către Arduino. Placa actualizează ecranul OLED prin comunicația I²C, afișând bare verticale care reacționează la muzică.

Extensia Pocket Rave Sync citește titlul, artistul și poziția curentă a melodiei. Aplicația folosește aceste informații pentru a afișa versurile în ritmul înregistrării, urmărind pauzele și schimbările de poziție din player.

Muzica se aude prin calculator, fără un difuzor sau un modul MP3 separat.

<img width="1000" alt="Schema de funcționare Pocket Rave" src="https://github.com/user-attachments/assets/5f4785d8-2250-4993-85e1-b49b8c54485a" />

## Montajul

<img width="773" alt="Schema conexiunilor dintre Arduino și OLED" src="https://github.com/user-attachments/assets/bf16c4e6-25ab-4a39-99f0-1caf963fa8c5" />

Am conectat ecranul OLED la Arduino UNO R4 Minima folosind patru fire Dupont, cu placa deconectată de la USB.

| Pin OLED | Pin Arduino | Rolul conexiunii                                                 |
| -------- | ----------- | ---------------------------------------------------------------- |
| **VCC**  | **3.3V**    | Alimentează ecranul cu tensiunea de 3,3 V.                       |
| **GND**  | **GND**     | Completează circuitul și asigură masa comună.                    |
| **SDA**  | **A4**      | Transmite datele pentru afișarea textului și graficii.           |
| **SCL**  | **A5**      | Furnizează semnalul de ceas care coordonează transmisia datelor. |

SDA și SCL formează legătura de comunicație I²C dintre Arduino
și ecran. După verificarea conexiunilor, am conectat placa la
calculator prin cablul USB de date.

## Software, biblioteci și tehnologii

### Instrumente software

| Instrument           | Rol în proiect                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Arduino IDE**      | Editarea, compilarea și încărcarea programului pe placa Arduino.                                                                                        |
| **Google Chrome**    | Rularea interfeței Pocket Rave, partajarea sunetului filei și comunicarea cu placa prin Web Serial.                                                     |
| **Node.js**          | Pregătirea aplicației web și rularea verificărilor automate.                                                                                            |
| **Pocket Rave Sync** | Extensie Chrome dezvoltată pentru proiect, care citește titlul, artistul și poziția playerului pentru afișarea metadatelor și sincronizarea versurilor. |

### Biblioteci Arduino

| Bibliotecă               | Rol în proiect                                                              |
| ------------------------ | --------------------------------------------------------------------------- |
| **Adafruit SSD1306**     | Inițializarea ecranului și transmiterea imaginii către controlerul SSD1306. |
| **Adafruit GFX Library** | Funcții grafice pentru desenarea dreptunghiurilor, liniilor și textului.    |
| **Wire**                 | Comunicația I²C dintre placa Arduino și ecranul OLED.                       |

Bibliotecile Adafruit sunt instalate prin Library Manager.
Adafruit BusIO este o dependență a bibliotecii Adafruit GFX.

Pachetul Arduino UNO R4 Boards oferă suportul necesar plăcii
UNO R4 Minima și include biblioteca Wire.

### Tehnologii folosite

Programul plăcii este scris în C++. Interfața folosește HTML pentru
structură, CSS pentru aspect și JavaScript pentru comportamentul
aplicației.

Analiza audio se realizează în browser, folosind Web Audio API
și un AudioWorklet. Datele pentru afișare sunt trimise către Arduino
prin Web Serial API, prin conexiunea USB.

## Instalare

### Pregătirea plăcii

În această etapă se instalează suportul necesar plăcii și bibliotecile pentru OLED, apoi se încarcă programul Arduino.

1. **Instalează Arduino IDE.**  
   Acest program permite deschiderea, verificarea și încărcarea codului pe placă.

2. **Instalează suportul pentru UNO R4 Minima.**  
   Deschide **Boards Manager** din bara laterală, caută **Arduino UNO R4 Boards** și instalează pachetul. Acesta permite compilarea programului pentru placa folosită în proiect.

3. **Instalează bibliotecile ecranului.**  
   În **Library Manager**, caută și instalează **Adafruit SSD1306** și **Adafruit GFX Library**. Dacă sunt propuse biblioteci suplimentare ca dependențe, acceptă instalarea lor.

4. **Deschide programul proiectului.**  
   După descărcarea și dezarhivarea proiectului, deschide `dist/PocketRaveLive/PocketRaveLive.ino`. Păstrează fișierul `video_frame.h` în același folder: acesta conține cadrele animației Scuba Kitty.

5. **Conectează și selectează placa.**  
   Folosește un cablu USB de date. În selectorul Arduino IDE, alege **Arduino UNO R4 Minima** și portul corespunzător. Numărul portului poate fi diferit de la un calculator la altul.

6. **Verifică și încarcă programul.**  
   Apasă **Verify** pentru compilare. Dacă nu apar erori, apasă **Upload** și așteaptă finalizarea încărcării.

7. **Verifică ecranul de pornire.**  
   Cu montajul conectat corect, OLED-ul trebuie să afișeze animația Scuba Kitty, titlul „Pocket Rave” și mesajul „Conecteaza ARDUINO”.

După încărcare, închide **Serial Monitor**, pentru ca pagina Pocket Rave să poată utiliza portul USB. La actualizările ulterioare ale programului, deconectează mai întâi placa din pagina web.

### Instalarea și activarea extensiei

Pocket Rave Sync citește titlul, artistul și poziția playerului din fila aleasă. Aceste informații sunt folosite pentru afișarea metadatelor și sincronizarea versurilor.

1. **Localizează folderul extensiei.**  
   În proiectul dezarhivat, găsește folderul `ChromeSync`. Acesta trebuie să conțină fișierul `manifest.json`.

2. **Deschide pagina extensiilor Chrome.**  
   Introdu `chrome://extensions/` în bara de adrese.

3. **Activează Developer mode.**  
   Această opțiune permite încărcarea extensiei direct din fișierele proiectului.

4. **Încarcă extensia.**  
   Apasă **Load unpacked** și selectează folderul `ChromeSync`, nu arhiva ZIP și nici folderul întregului proiect. Pocket Rave Sync trebuie să apară în lista extensiilor.

5. **Fixează pictograma în bara browserului.**  
   Deschide meniul extensiilor, reprezentat printr-o piesă de puzzle, și fixează Pocket Rave Sync pentru acces rapid.

6. **Selectează fila muzicii.**  
   Deschide fila cu melodia, pornește redarea și apasă o singură dată pictograma Pocket Rave Sync. Indicatorul **ON** de pe pictogramă confirmă primirea datelor playerului.

Activarea extensiei în lista Chrome nu selectează automat fila muzicii. Este necesară apăsarea pictogramei în fila pe care o vei partaja cu Pocket Rave.

Păstrează folderul `ChromeSync` în locația din care l-ai încărcat. O nouă apăsare a pictogramei în fila selectată oprește sincronizarea.

### Pornirea și utilizarea aplicației

1. **Deschide pagina Pocket Rave.**  
   Accesează [aplicația](https://pocketrave.ana-prepelita.workers.dev/) în Google Chrome și păstrează placa conectată prin USB.

2. **Conectează placa din pagină.**  
   Apasă **Conectează Arduino** și selectează portul plăcii. Mesajul de confirmare indică stabilirea comunicării cu Arduino.

3. **Revino la fila cu melodia.**  
   Folosește aceeași filă în care ai activat Pocket Rave Sync. Pornește redarea și verifică indicatorul **ON**. Dacă indicatorul nu este ON, apasă pictograma extensiei pentru activare.
4. **Partajează sunetul melodiei.**  
   Revino în Pocket Rave și apasă **Alege fila cu muzică**. Selectează fila melodiei, bifează **Share tab audio**, apoi apasă **Share**. Fila aleasă trebuie să fie aceeași în care ai activat extensia.

5. **Selectează modul de afișare.**  
   Alege între **Bare**, **Bare cu versuri**, **Doar versuri** și **Bare cu versuri fără titlu și artist**. În modurile cu bare, acestea trebuie să reacționeze la sunetul partajat.

6. **Sincronizează versurile.**  
   Într-un mod cu versuri, apasă cardul melodiei. Dacă sunt găsite versuri cu timpi potrivite înregistrării, aplicația le afișează urmărind poziția playerului.

7. **Verifică sincronizarea.**  
   Pune melodia pe pauză și schimbă poziția redării. Afișarea versurilor trebuie să urmărească aceste modificări.

Pentru oprire, apasă **Oprește sunetul**. Înainte de a încărca un alt program din Arduino IDE, apasă **Deconectează Arduino** pentru a elibera portul USB.

## Organizarea codului și verificări

| Fișier sau director    | Rol                                                           |
| ---------------------- | ------------------------------------------------------------- |
| `src/app.js`           | Coordonează interfața, captura audio și conexiunea USB.       |
| `src/core/`            | Conține logica pentru versuri, metadate și codarea mesajelor. |
| `dist/rave-worklet.js` | Analizează sunetul și calculează valorile pentru bare.        |
| `dist/PocketRaveLive/` | Conține programul Arduino și animația de pornire.             |
| `ChromeSync/`          | Conține extensia pentru citirea datelor playerului.           |
| `tests/`               | Conține testele automate.                                     |
| `scripts/`             | Pregătește aplicația și pachetele de publicat.                |

Pentru verificarea codului este necesar Node.js 24 sau mai nou.

Din directorul proiectului, rulează:

```bash
npm ci
npm run check
```

Verificările includ analiza statică, formatarea, construirea aplicației și testele automate pentru procesarea audio, mesajele USB, versuri și comunicarea cu extensia.

Funcționarea pe montajul fizic este prezentată în secțiunea „Demonstrație”.
