# Montaj și firmware

Montajul folosește o placă UNO R4 Minima, un OLED SSD1306 I²C de 128 × 64 pixeli și patru fire. Programul plăcii primește date prin USB; muzica este redată de calculator.

| OLED | Arduino |
| ---- | ------- |
| VCC  | 3.3V    |
| GND  | GND     |
| SDA  | A4      |
| SCL  | A5      |

Conectează firele cu USB-ul deconectat. Programul folosește adresa I²C `0x3C`.

Deschide `dist/PocketRaveLive/PocketRaveLive.ino` în Arduino IDE. Fișierul `video_frame.h` trebuie să rămână în același director. Instalează suportul UNO R4 și bibliotecile Adafruit GFX și Adafruit SSD1306. Alege **Arduino UNO R4 Minima**, selectează portul plăcii și încarcă programul.

Cele patru moduri sunt selectate prin comenzile USB `M,0`–`M,3`. Protocolul și pagina care trimite aceste comenzi sunt adăugate în etapele următoare. În această etapă se poate verifica independent compilarea sketch-ului și ecranul de pornire; sincronizarea muzicii necesită restul aplicației.
