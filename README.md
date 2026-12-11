# pocket-rave
Arduino UNO R4 music visualizer with OLED spectrum bars and synchronized lyrics

# Pocket Rave

Pocket Rave este un vizualizator muzical construit cu Arduino UNO R4
Minima și un ecran OLED SSD1306 de 128 × 64 pixeli.

Muzica este redată pe calculator, iar ecranul afișează bare verticale
care reacționează la sunet. Proiectul are două moduri de afișare:
„Bare” și „Bare cu versuri”.

## Ideea proiectului

Am pornit de la tutorialul
[Build a Pocket Rave with Arduino](https://www.codedex.io/projects/build-a-pocket-rave-with-arduino),
realizat de Shiyamaladevi R S și publicat pe Codédex.

După realizarea montajului și testarea animațiilor pe OLED, am extins
proiectul cu analiza sunetului din browser și afișarea versurilor
folosind poziția melodiei.

## Componente folosite

<img width="1297" height="1016" alt="WhatsApp Image 2026-12-11 at 16 37 47" src="https://github.com/user-attachments/assets/2dfdf1e1-996f-4bdc-af04-8c4c9e396468" />
<p>&nbsp;</p>

| Componentă | Cantitate | Rol |
| --- | :---: | --- |
| Arduino UNO R4 Minima | 1 | Controlează ecranul și primește datele prin USB. |
| Ecran OLED SSD1306, I²C, 128 × 64 pixeli | 1 | Afișează barele și versurile melodiei. |
| Fire Dupont | 4 | Conectează ecranul la Arduino: VCC, GND, SDA și SCL. |
| Cablu USB de date, cu mufă USB-C pentru Arduino | 1 | Alimentează placa și permite transferul de date. |
| Calculator cu port USB | 1 | Redă muzica și rulează aplicația de analiză audio. |

## Cum lucrează împreună?

Calculatorul analizează sunetul din fila browserului și trimite către
Arduino valorile necesare pentru desenarea barelor. Placa actualizează
imaginea pe OLED prin comunicația I²C.

<img width="2280" height="1073" alt="download" src="https://github.com/user-attachments/assets/5f4785d8-2250-4993-85e1-b49b8c54485a" />

## Montajul

<img width="773" height="713" alt="image" src="https://github.com/user-attachments/assets/bf16c4e6-25ab-4a39-99f0-1caf963fa8c5" />

Am conectat ecranul OLED la Arduino UNO R4 Minima folosind patru fire Dupont, cu placa deconectată de la USB.

| Pin OLED | Pin Arduino | Rolul conexiunii |
| --- | --- | --- |
| **VCC** | **3.3V** | Alimentează ecranul cu tensiunea de 3,3 V. |
| **GND** | **GND** | Completează circuitul și asigură masa comună. |
| **SDA** | **A4** | Transmite datele pentru afișarea textului și graficii. |
| **SCL** | **A5** | Furnizează semnalul de ceas care coordonează transmisia datelor. |

SDA și SCL formează legătura de comunicație I²C dintre Arduino
și ecran. După verificarea conexiunilor, am conectat placa la
calculator prin cablul USB de date.

## Software și biblioteci utilizate

### Instrumente software

| Instrument | Rol în proiect |
| --- | --- |
| **Arduino IDE** | Editarea, compilarea și încărcarea programului pe placa Arduino. |
| **Google Chrome** | Rularea interfeței Pocket Rave, partajarea sunetului filei și comunicarea cu placa prin Web Serial. |
| **Node.js** | Executarea serverului local, care pune la dispoziție pagina aplicației și transmite către aceasta datele primite de la extensie. |
| **Pocket Rave Sync** | Extensie Chrome realizată pentru proiect, care citește poziția și starea playerului pentru sincronizarea afișării versurilor. |

### Biblioteci Arduino

| Bibliotecă | Rol în proiect |
| --- | --- |
| **Adafruit SSD1306** | Inițializarea ecranului și transmiterea imaginii către controlerul SSD1306. |
| **Adafruit GFX Library** | Funcții grafice pentru desenarea dreptunghiurilor, liniilor și textului. |
| **Wire** | Comunicația I²C dintre placa Arduino și ecranul OLED. |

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



