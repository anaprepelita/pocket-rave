# Pocket Rave Sync

Versiune: **1.4.2**

Extensie Chrome pentru citirea metadatelor și a poziției playerului din fila muzicii. Pagina Pocket Rave folosește aceste date pentru afișarea titlului, artistului și sincronizarea versurilor.

[Deschide Pocket Rave](https://pocketrave.ana-prepelita.workers.dev/)

## Instalare și activare

1. Dezarhivează pachetul într-un folder stabil.
2. În Chrome, deschide `chrome://extensions/` și activează **Developer mode**.
3. Apasă **Load unpacked** și selectează folderul `ChromeSync`, care conține `manifest.json`.
4. Fixează pictograma extensiei în bara browserului.
5. Deschide fila cu melodia, pornește redarea și apasă pictograma extensiei. Indicatorul **ON** confirmă primirea datelor playerului.
6. În pagina Pocket Rave, partajează aceeași filă cu sunet. Pentru versuri, alege un mod cu text și apasă cardul melodiei.

Titlul și artistul sunt folosite și în modul Bare. O nouă apăsare a pictogramei în fila selectată oprește sincronizarea.

## Actualizare

Actualizează fișierele din folderul încărcat, apoi apasă **Reload** la extensie. Reîncarcă fila melodiei și pagina Pocket Rave, apoi activează extensia în fila melodiei.

## Permisiuni și date

| Permisiune  | Utilizare                                                        |
| ----------- | ---------------------------------------------------------------- |
| `activeTab` | Acces la fila pe care utilizatorul apasă pictograma extensiei.   |
| `scripting` | Citirea playerului din fila selectată.                           |
| `storage`   | Păstrarea stării în sesiunea browserului prin `storage.session`. |

Adresa `http://127.0.0.1:8765/` este păstrată pentru compatibilitate cu varianta locală precedentă. Pagina publică poate funcționa fără acest server.

Paginile autorizate pot citi starea playerului selectat; nu pot selecta alte file prin acest canal. Extensia nu transmite sunetul către site. Poziția și metadatele sunt comunicate în browser.

Câmpul `key` din `manifest.json` este o cheie publică folosită pentru păstrarea identificatorului extensiei.
