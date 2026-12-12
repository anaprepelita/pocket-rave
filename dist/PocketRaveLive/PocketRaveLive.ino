#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <string.h>
#include "video_frame.h"

// UNO R4 Minima, OLED SSD1306 I2C 128x64 at 0x3C.
// VCC -> 3.3V, GND -> GND, SDA -> A4, SCL -> A5.
// Audio and optional lyrics arrive over USB from the Pocket Rave browser page.
constexpr uint8_t SCREEN_WIDTH = 128;
constexpr uint8_t SCREEN_HEIGHT = 64;
constexpr uint8_t OLED_ADDRESS = 0x3C;
constexpr unsigned long AUDIO_TIMEOUT_MS = 700UL;
constexpr unsigned long TRACK_INFO_MS = 3000UL;
Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, -1);

// Display and USB connection state.
const uint8_t WAVE_COUNT = 48;
uint8_t waveform[WAVE_COUNT];
constexpr uint8_t MODE_BARS = 0;
constexpr uint8_t MODE_BARS_LYRICS = 1;
constexpr uint8_t MODE_LYRICS_ONLY = 2;
constexpr uint8_t MODE_BARS_LYRICS_NO_HEADER = 3;
uint8_t audioLevel = 0, bassLevel = 0, visualMode = MODE_BARS;

bool haveAudioFrame = false, haveLyrics = false;
bool pageConnected = false;
uint16_t welcomeFrame = 0;
unsigned long lastWelcomeFrame = 0;
char trackTitle[43] = {0}, trackArtist[43] = {0};
bool haveTrackInfo = false, trackIntroStarted = false;
unsigned long trackDurationSeconds = 0;
unsigned long trackInfoStarted = 0;

unsigned long lastAudioFrame = 0;
char lyricLines[3][22];
char receiveLine[256];
uint16_t receiveLength = 0;
bool discardLine = false;

const uint8_t AUDIO_PAYLOAD_SIZE = 53; // id, level, bass, beatLo, beatHi, 48 samples
uint8_t binaryState = 0;
uint8_t binaryIndex = 0;
uint8_t binaryChecksum = 0;
uint8_t binaryPayload[AUDIO_PAYLOAD_SIZE];
unsigned long receivedAudioFrames = 0;
unsigned long rejectedAudioFrames = 0;
unsigned long receivedBytes = 0;
unsigned long lastReceiveByte = 0;

void clearTrackInfo() {
  trackTitle[0] = '\0';
  trackArtist[0] = '\0';
  trackDurationSeconds = 0;
  haveTrackInfo = false;
  trackIntroStarted = false;
}

void clearAudio() {
  clearTrackInfo();
  haveAudioFrame = false;
  audioLevel = 0;
  bassLevel = 0;
  memset(waveform, 0, sizeof(waveform));
}
void clearLyricPage() {
  memset(lyricLines, 0, sizeof(lyricLines));
  haveLyrics = false;
}
int hexDigit(char c) {
  if (c >= '0' && c <= '9')
    return c - '0';
  if (c >= 'a' && c <= 'f')
    return c - 'a' + 10;
  if (c >= 'A' && c <= 'F')
    return c - 'A' + 10;
  return -1;
}
bool applyTextHex(const char *hex) {
  if (strlen(hex) != 126)
    return false;
  char incoming[3][22];
  for (uint8_t row = 0; row < 3; row++) {
    for (uint8_t column = 0; column < 21; column++) {
      const int index = (row * 21 + column) * 2;
      const int a = hexDigit(hex[index]), b = hexDigit(hex[index + 1]);
      if (a < 0 || b < 0)
        return false;
      const int value = a * 16 + b;
      if (value < 32 || value > 126)
        return false;
      incoming[row][column] = char(value);
    }
    incoming[row][21] = '\0';
  }
  memcpy(lyricLines, incoming, sizeof(lyricLines));
  haveLyrics = true;
  return true;
}
bool decodeTrackField(const char *hex, char *output) {
  for (uint8_t i = 0; i < 42; i++) {
    const int a = hexDigit(hex[i * 2]), b = hexDigit(hex[i * 2 + 1]);
    if (a < 0 || b < 0)
      return false;
    const int value = a * 16 + b;
    if (value < 32 || value > 126)
      return false;
    output[i] = char(value);
  }
  output[42] = '\0';
  for (int i = 41; i >= 0 && output[i] == ' '; i--)
    output[i] = '\0';
  return true;
}
bool applyTrackInfoHex(const char *hex) {
  // Two 42-character printable ASCII fields, followed by optional duration in seconds.
  const size_t length = strlen(hex);
  if (length < 169 || hex[84] != ',')
    return false;
  unsigned long durationSeconds = 0;
  if (length > 169) {
    if (length < 171 || length > 176 || hex[169] != ',')
      return false;
    for (size_t i = 170; i < length; i++) {
      if (hex[i] < '0' || hex[i] > '9')
        return false;
      durationSeconds = durationSeconds * 10 + (hex[i] - '0');
      if (durationSeconds > 604800UL)
        return false;
    }
  }
  char title[43], artist[43];
  if (!decodeTrackField(hex, title) || !decodeTrackField(hex + 85, artist) || !title[0])
    return false;
  memcpy(trackTitle, title, sizeof(trackTitle));
  memcpy(trackArtist, artist, sizeof(trackArtist));
  trackDurationSeconds = durationSeconds;
  haveTrackInfo = true;
  trackIntroStarted =
      haveAudioFrame && millis() - lastAudioFrame < AUDIO_TIMEOUT_MS && audioLevel > 2;
  trackInfoStarted = millis();
  return true;
}
void acceptAudioFrame() {
  pageConnected = true;
  audioLevel = binaryPayload[1];
  if (haveTrackInfo && !trackIntroStarted && audioLevel > 2) {
    trackIntroStarted = true;
    trackInfoStarted = millis();
  }
  bassLevel = binaryPayload[2];
  memcpy(waveform, binaryPayload + 5, WAVE_COUNT);
  lastAudioFrame = millis();
  haveAudioFrame = true;
  receivedAudioFrames++;
  Serial.print("ACK,");
  Serial.print(binaryPayload[0]);
  Serial.print(",");
  Serial.println(receivedAudioFrames);
}

void handleLine(const char *line) {
  if (strcmp(line, "H") == 0) {
    pageConnected = true;
    Serial.println("POCKET_RAVE_AUDIO_V3");
  } else if (strcmp(line, "X") == 0) {
    clearAudio();
    clearLyricPage();
  } else if (line[0] == 'M' && line[1] == ',' && line[2] >= '0' && line[2] <= '3' &&
             line[3] == '\0') {
    // The page sends M only after receiving our USB handshake reply.
    pageConnected = true;
    visualMode = line[2] - '0';
    Serial.print("MODE,");
    Serial.println(visualMode);
  } else if (strcmp(line, "N") == 0) {
    clearTrackInfo();
    Serial.println("TRACK_CLEARED");
  } else if (line[0] == 'N' && line[1] == ',') {
    Serial.println(applyTrackInfoHex(line + 2) ? "TRACK_OK" : "TRACK_BAD");
  } else if (line[0] == 'L' && line[1] == ',') {
    Serial.println(applyTextHex(line + 2) ? "TEXT_OK" : "TEXT_BAD");
  } else if (strcmp(line, "C") == 0) {
    clearLyricPage();
    Serial.println("TEXT_CLEARED");
  } else if (strcmp(line, "T") == 0) {
    Serial.print("TEXT,");
    for (uint8_t row = 0; row < 3; row++) {
      if (row)
        Serial.print("|");
      Serial.print(lyricLines[row]);
    }
    Serial.println();
  } else if (strcmp(line, "Q") == 0) {
    Serial.print("STATE,");
    Serial.print(receivedAudioFrames);
    Serial.print(",");
    Serial.print(rejectedAudioFrames);
    Serial.print(",");
    Serial.print(receivedBytes);
    Serial.print(",");
    Serial.print(haveAudioFrame ? 1 : 0);
    Serial.print(",");
    Serial.print(audioLevel);
    Serial.print(",");
    Serial.print(bassLevel);
    Serial.print(",");
    Serial.print(visualMode);
    Serial.print(",");
    Serial.println(haveLyrics ? 1 : 0);
  }
}

void consumeSerialByte(uint8_t value) {
  if (binaryState == 1) {
    binaryState = value == 0x5A ? 2 : (value == 0xA5 ? 1 : 0);
    return;
  }
  if (binaryState == 2) {
    if (value != AUDIO_PAYLOAD_SIZE) {
      rejectedAudioFrames++;
      binaryState = value == 0xA5 ? 1 : 0;
      return;
    }
    binaryChecksum = value;
    binaryIndex = 0;
    binaryState = 3;
    return;
  }
  if (binaryState == 3) {
    binaryPayload[binaryIndex++] = value;
    binaryChecksum ^= value;
    if (binaryIndex == AUDIO_PAYLOAD_SIZE)
      binaryState = 4;
    return;
  }
  if (binaryState == 4) {
    binaryState = 0;
    if (value == binaryChecksum) {
      acceptAudioFrame();
    } else {
      rejectedAudioFrames++;
      Serial.print("NAK,");
      Serial.println(binaryPayload[0]);
    }
    return;
  }
  if (value == 0xA5) {
    receiveLength = 0;
    discardLine = false;
    binaryState = 1;
    return;
  }
  if (value == '\r')
    return;
  if (value == '\n') {
    if (!discardLine) {
      receiveLine[receiveLength] = '\0';
      handleLine(receiveLine);
    }
    receiveLength = 0;
    discardLine = false;
  } else if (value >= 32 && value <= 126 && !discardLine) {
    if (receiveLength < sizeof(receiveLine) - 1) {
      receiveLine[receiveLength++] = char(value);
    } else
      discardLine = true;
  }
}

void readControls() {
  if (binaryState && millis() - lastReceiveByte > 150UL) {
    binaryState = 0;
    rejectedAudioFrames++;
  }
  uint16_t consumed = 0;
  while (Serial.available() > 0 && consumed++ < 1024) {
    const int value = Serial.read();
    if (value < 0)
      break;
    lastReceiveByte = millis();
    receivedBytes++;
    consumeSerialByte(uint8_t(value));
  }
}

void drawBars(int top, int bottom) {
  // No baseline or peak markers. Suppress tiny residual bars in quiet audio.
  if (audioLevel <= 2)
    return;
  const int maximumHeight = bottom - top + 1;
  for (uint8_t i = 0; i < 16; i++) {
    const int level =
        (int(waveform[i * 3]) + int(waveform[i * 3 + 1]) + int(waveform[i * 3 + 2])) / 3;
    const int height = level * maximumHeight / 255;
    if (height >= 3)
      display.fillRect(i * 8 + 1, bottom - height + 1, 6, height, SSD1306_WHITE);
  }
}

void drawTrackField(const char *text, uint8_t top) {
  const size_t length = strlen(text);
  for (uint8_t row = 0; row < 2; row++) {
    display.setCursor(0, top + row * 8);
    for (uint8_t column = 0; column < 21; column++) {
      const uint8_t index = row * 21 + column;
      if (index >= length)
        break;
      display.write(uint8_t(text[index]));
    }
  }
}
void drawScrollingTrackLine(const char *raw, uint8_t top) {
  char text[43];
  uint8_t length = 0;
  for (uint8_t i = 0; raw[i] && length < 42; i++) {
    const char c = raw[i];
    if (c == ' ' && (length == 0 || text[length - 1] == ' '))
      continue;
    text[length++] = c;
  }
  while (length && text[length - 1] == ' ')
    length--;
  text[length] = '\0';
  const unsigned long elapsed = millis() - trackInfoStarted;
  const unsigned long afterIntro = elapsed > TRACK_INFO_MS ? elapsed - TRACK_INFO_MS : 0;
  const uint8_t offset =
      length > 21 && afterIntro > 1200 ? ((afterIntro - 1200) / 300) % (length + 3) : 0;
  display.setCursor(0, top);
  if (length <= 21) {
    display.print(text);
    return;
  }
  for (uint8_t i = 0; i < 21; i++) {
    const uint8_t index = (offset + i) % (length + 3);
    display.write(uint8_t(index < length ? text[index] : ' '));
  }
}
void drawTrackHeader() {
  drawScrollingTrackLine(trackArtist[0] ? trackArtist : "Artist indisponibil", 4);
  drawScrollingTrackLine(trackTitle, 14);
}
void drawTrackInfo() {
  drawTrackField(trackArtist[0] ? trackArtist : "Artist indisponibil", 4);
  drawTrackField(trackTitle, 28);

  display.setCursor(0, 46);
  if (trackDurationSeconds) {
    display.print("Durata: ");
    display.print(trackDurationSeconds / 60);
    display.print(":");
    if (trackDurationSeconds % 60 < 10)
      display.print("0");
    display.print(trackDurationSeconds % 60);
  } else {
    display.print("Durata indisponibila");
  }
}

void drawWelcomeScreen() {
  const unsigned long now = millis();
  const unsigned long steps = (now - lastWelcomeFrame) / VIDEO_FRAME_DELAY_MS;
  if (steps) {
    welcomeFrame = (welcomeFrame + steps) % VIDEO_FRAME_COUNT;
    lastWelcomeFrame += steps * VIDEO_FRAME_DELAY_MS;
  }
  display.drawBitmap(0, 0, videoFrames[welcomeFrame], SCREEN_WIDTH, SCREEN_HEIGHT, SSD1306_WHITE);
  display.fillRect(0, 0, 128, 10, SSD1306_BLACK);
  display.fillRect(0, 54, 128, 10, SSD1306_BLACK);
  display.setCursor(31, 0);
  display.print("Pocket Rave");
  display.setCursor(13, 56);
  display.print("Conecteaza ARDUINO");
}
void drawConnectionStep() {
  if (!pageConnected) {
    drawWelcomeScreen();
    return;
  }
  display.setCursor(31, 0);
  display.print("Pocket Rave");
  display.setCursor(0, 16);
  display.print("Conectare reusita!");
  display.setCursor(0, 32);
  display.print("-> Alege fila cu");
  display.setCursor(0, 40);
  display.print("melodia");
  display.setCursor(0, 48);
  display.print("->");
  display.drawRect(18, 48, 7, 7, SSD1306_WHITE);
  display.drawLine(19, 51, 21, 53, SSD1306_WHITE);
  display.drawLine(21, 53, 24, 49, SSD1306_WHITE);
  display.setCursor(30, 48);
  display.print("Share tab audio");
  display.setCursor(0, 56);
  display.print("-> Share");
}

// Text-only mode uses the middle of the OLED. The combined layouts leave
// a blank gap above the bars; no horizontal separator is drawn.
bool modeShowsTrackInfo() {
  return visualMode == MODE_BARS || visualMode == MODE_BARS_LYRICS;
}

void drawVisualizer() {
  const bool showHeader = haveTrackInfo && modeShowsTrackInfo();
  if (showHeader)
    drawTrackHeader();
  if (visualMode == MODE_BARS) {
    drawBars(showHeader ? 25 : 3, 63);
    return;
  }
  const uint8_t lyricTop = visualMode == MODE_LYRICS_ONLY ? 20 : (showHeader ? 24 : 0);
  if (haveLyrics) {
    for (uint8_t row = 0; row < 3; row++) {
      display.setCursor(0, lyricTop + row * 8);
      display.print(lyricLines[row]);
    }
  } else {
    display.setCursor(0, lyricTop);
    display.print("Adauga versuri");
    display.setCursor(0, lyricTop + 8);
    display.print("in pagina de pe PC");
  }
  if (visualMode != MODE_LYRICS_ONLY)
    drawBars(showHeader ? 49 : 27, 63);
}

void setup() {
  Serial.begin(115200);
  if (!display.begin(SSD1306_SWITCHCAPVCC, OLED_ADDRESS))
    while (true)
      delay(100);
  display.stopscroll();
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.setTextWrap(false);
  clearAudio();
  clearLyricPage();
  lastWelcomeFrame = millis();
  display.clearDisplay();
  drawConnectionStep();
  display.display();
  Serial.println("POCKET_RAVE_AUDIO_V3");
}
void loop() {
  // Native USB Serial becomes false when the browser releases the port.
  if (pageConnected && !Serial) {
    pageConnected = false;
    clearAudio();
    clearLyricPage();
    receiveLength = 0;
    discardLine = false;
    binaryState = 0;
  }
  readControls();
  const bool audioFresh = haveAudioFrame && millis() - lastAudioFrame < AUDIO_TIMEOUT_MS;
  if (!audioFresh) {
    audioLevel = 0;
    bassLevel = 0;
    memset(waveform, 0, sizeof(waveform));
  }
  display.clearDisplay();
  if (!pageConnected) {
    drawConnectionStep();
  } else if (modeShowsTrackInfo() && haveTrackInfo &&
             (!trackIntroStarted || millis() - trackInfoStarted < TRACK_INFO_MS)) {
    drawTrackInfo();
  } else if (!audioFresh && !haveTrackInfo) {
    drawConnectionStep();
  } else {
    drawVisualizer();
  }
  display.display();
  delay(5);
}
