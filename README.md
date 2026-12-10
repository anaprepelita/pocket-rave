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

Cele patru fire dintre Arduino și ecran sunt:
- VCC — alimentarea ecranului;
- GND — masa comună;
- SDA — transmiterea datelor;
- SCL — semnalul de ceas care coordonează transmisia.

În această variantă, muzica se aude prin calculator. Montajul nu
folosește un difuzor sau un modul MP3 separat.

