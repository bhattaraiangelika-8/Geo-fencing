// LoRa receiver / monitoring station (ESP32 + SX1278 + 16x2 I2C LCD).
// Same display and Serial output as the field-test receiver, plus: every packet is uploaded
// to the server (POST /api/readings) over WiFi. Packets received while WiFi is down wait in a
// RAM queue and are sent later with age_ms, so the server still stamps the real receive time.
//
// Packet formats accepted from the cattle unit:
//   "C1,27.724109,85.544282"  (preferred: lets one station serve many animals)
//   "27.724109,85.544282"     (current transmitter; stored under DEFAULT_TAG)

#include <Arduino.h>
#include <SPI.h>
#include <LoRa.h>
#include <math.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

// ---------------- EDIT THESE ------------------------
#define WIFI_SSID     "your-wifi"
#define WIFI_PASS     "your-password"
// Online (Render):  "https://<your-service>.onrender.com/api/readings"
// Local PC instead: "http://192.168.1.10:8001/api/readings" (run: manage.py runserver 0.0.0.0:8001)
#define SERVER_URL    "http://192.168.1.10:8001/api/readings"
#define STATION_KEY   "dev-station-key"   // must equal STATION_API_KEY on the server
#define DEFAULT_TAG   "C1"                // used when a packet carries no id

// ---------------- LoRa Configuration ----------------
#define LORA_SS    5
#define LORA_RST   14
#define LORA_DIO0  26
#define LORA_FREQ  433E6

// ---------------- LCD Configuration -----------------
#define LCD_SDA 21
#define LCD_SCL 22
LiquidCrystal_I2C lcd(0x27, 16, 2);  // common I2C address: 0x27 or 0x3F

// ---------------- Local geofence (LCD only) ---------
// The server decides inside/outside for the database using the fence stored there.
// This copy only drives the LCD. Field-test centre, fitted from the experiment log:
const double fenceLat = 27.724076;
const double fenceLon = 85.544278;
const double fenceRadius = 50.0;

// ---------------- Upload queue ----------------------
// ponytail: RAM only, lost on power cut; 300 packets = 5 min of outage at 1 packet/s.
// Move to SPIFFS/SD if the station sits offline for long.
struct Packet { char id[12]; double lat, lon; int rssi; float snr; uint32_t rxMs; };
const int QUEUE_SIZE = 300;
Packet queue[QUEUE_SIZE];
int qHead = 0, qCount = 0;

void enqueue(const Packet& p) {
  if (qCount == QUEUE_SIZE) {             // full: drop the oldest
    qHead = (qHead + 1) % QUEUE_SIZE;
    qCount--;
  }
  queue[(qHead + qCount) % QUEUE_SIZE] = p;
  qCount++;
}

// Send the oldest queued packet. Returns true if it left the queue.
bool uploadOne() {
  if (!qCount || WiFi.status() != WL_CONNECTED) return false;
  const Packet& p = queue[qHead];

  char body[160];
  snprintf(body, sizeof(body), "id=%s&lat=%.6f&lon=%.6f&rssi=%d&snr=%.2f&age_ms=%lu",
           p.id, p.lat, p.lon, p.rssi, p.snr, (unsigned long)(millis() - p.rxMs));

  // ponytail: TLS without certificate check (traffic is encrypted, server identity not verified).
  // Add tls.setCACert(<root CA PEM>) to block a man-in-the-middle.
  static WiFiClientSecure tls;
  tls.setInsecure();
  HTTPClient http;
  http.setTimeout(5000);
  http.setReuse(true);  // keep the TLS connection open between packets (handshake costs ~1 s)
  if (strncmp(SERVER_URL, "https", 5) == 0) http.begin(tls, SERVER_URL);
  else http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/x-www-form-urlencoded");
  http.addHeader("X-API-Key", STATION_KEY);
  int code = http.POST(body);
  String reply = http.getString();
  http.end();

  Serial.printf("Upload %s -> %d %s (queued %d)\n", p.id, code, reply.c_str(), qCount);

  // Keep it for a retry on network errors, server errors and a wrong key (fixable).
  // 400 (bad data) / 404 (tag not registered) will never succeed, so drop those.
  if (code <= 0 || code >= 500 || code == 401) return false;
  qHead = (qHead + 1) % QUEUE_SIZE;
  qCount--;
  return true;
}

// ---------------- Distance Calculation --------------
double calculateDistance(double lat1, double lon1, double lat2, double lon2) {
  const double R = 6371000.0;
  double dLat = radians(lat2 - lat1), dLon = radians(lon2 - lon1);
  double a = sin(dLat / 2) * sin(dLat / 2) +
             cos(radians(lat1)) * cos(radians(lat2)) * sin(dLon / 2) * sin(dLon / 2);
  return R * 2 * atan2(sqrt(a), sqrt(1 - a));
}

void showLCD(const char* line1, const char* line2) {
  lcd.clear();
  lcd.setCursor(0, 0); lcd.print(line1);
  lcd.setCursor(0, 1); lcd.print(line2);
}

// ---------------- Setup ------------------------------
void setup() {
  Serial.begin(115200);
  delay(1000);

  Wire.begin(LCD_SDA, LCD_SCL);
  lcd.init();
  lcd.backlight();
  showLCD("LIVESTOCK", "GEOFENCE SYSTEM");
  Serial.println("Livestock Geofence Receiver");
  delay(2000);

  // WiFi connects in the background; LoRa keeps receiving (and queueing) meanwhile.
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  showLCD("LoRa Starting", "Please Wait...");
  SPI.begin(18, 19, 23, LORA_SS);
  LoRa.setPins(LORA_SS, LORA_RST, LORA_DIO0);
  if (!LoRa.begin(LORA_FREQ)) {
    Serial.println("LoRa initialization failed!");
    showLCD("LoRa Error!", "Check Module");
    while (true) delay(1000);
  }

  // LoRa settings must match transmitter
  LoRa.setSpreadingFactor(7);
  LoRa.setSignalBandwidth(125E3);
  LoRa.setCodingRate4(5);
  LoRa.setSyncWord(0x12);
  LoRa.enableCrc();

  Serial.println("LoRa Receiver Ready!");
  Serial.println("Waiting for cattle location...");
  showLCD("LoRa Ready!", "Waiting for Data");
}

// ---------------- Main Loop -------------------------
void loop() {
  int packetSize = LoRa.parsePacket();

  if (!packetSize) {
    uploadOne();   // idle: drain the queue one packet at a time so LoRa stays responsive
    return;
  }

  uint32_t rxMs = millis();
  String message = "";
  while (LoRa.available()) message += (char)LoRa.read();
  int rssi = LoRa.packetRssi();
  float snr = LoRa.packetSnr();

  Serial.println("\n----------------------------");
  Serial.println("CATTLE DATA RECEIVED");
  Serial.print("Received Packet: ");
  Serial.println(message);

  // Optional "ID," prefix: three fields means the first is the animal tag.
  String id = DEFAULT_TAG;
  int first = message.indexOf(',');
  if (first > 0 && message.indexOf(',', first + 1) > 0) {
    id = message.substring(0, first);
    id.trim();
    message = message.substring(first + 1);
  }

  int commaIndex = message.indexOf(',');
  if (commaIndex <= 0 || id.length() == 0 || id.length() >= sizeof(Packet::id)) {
    Serial.println("Invalid packet format!");
    showLCD("Invalid Packet", "Check Transmitter");
    return;
  }

  String latString = message.substring(0, commaIndex);
  String lonString = message.substring(commaIndex + 1);
  double cattleLat = latString.toDouble();
  double cattleLon = lonString.toDouble();

  if (latString.length() == 0 || lonString.length() == 0 ||
      cattleLat < -90 || cattleLat > 90 || cattleLon < -180 || cattleLon > 180 ||
      (cattleLat == 0 && cattleLon == 0)) {
    Serial.println("Invalid GPS coordinates!");
    showLCD("Invalid GPS", "Coordinates");
    return;
  }

  Packet p;
  strncpy(p.id, id.c_str(), sizeof(p.id) - 1);
  p.id[sizeof(p.id) - 1] = '\0';
  p.lat = cattleLat; p.lon = cattleLon; p.rssi = rssi; p.snr = snr; p.rxMs = rxMs;
  enqueue(p);

  Serial.print("Device: ");           Serial.println(p.id);
  Serial.print("Cattle Latitude: ");  Serial.println(cattleLat, 6);
  Serial.print("Cattle Longitude: "); Serial.println(cattleLon, 6);

  double distance = calculateDistance(fenceLat, fenceLon, cattleLat, cattleLon);
  Serial.print("Distance from Centre: ");
  Serial.print(distance, 2);
  Serial.println(" metres");

  char line1[17];
  snprintf(line1, sizeof(line1), "%s %.1fm", p.id, distance);
  bool inside = distance <= fenceRadius;
  bool online = WiFi.status() == WL_CONNECTED;
  Serial.println(inside ? "STATUS: INSIDE GEOFENCE" : "STATUS: OUTSIDE GEOFENCE");
  Serial.println(inside ? "CONDITION: NORMAL" : "CONDITION: ALERT");
  showLCD(line1, inside ? (online ? "INSIDE - NORMAL" : "INSIDE - NO WIFI")
                        : (online ? "OUTSIDE - ALERT" : "OUTSIDE-ALERT NW"));

  Serial.printf("RSSI: %d dBm\n", rssi);
  Serial.printf("SNR: %.2f dB\n", snr);
  Serial.println("----------------------------");

  uploadOne();
}
