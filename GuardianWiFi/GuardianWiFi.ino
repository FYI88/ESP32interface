#include <Wire.h>
#include <WiFi.h>
#include <WebServer.h>
#include <Preferences.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <OneWire.h>
#include <DallasTemperature.h>
#include <math.h>

// ---------------- PIN CONFIGURATION ----------------

// I2C
#define SDA_PIN 21
#define SCL_PIN 22

// Temperature sensor
#define TEMP_PIN 4

// Vibration motor module
#define VIB_MOTOR_PIN 27

// LEDs
#define GREEN_LED 25
#define YELLOW_LED 18
#define RED_LED 19

// Buzzer and buttons
#define BUZZER 26
#define START_BUTTON 32
#define MUTE_BUTTON 33

// BTS7960
#define RPWM 13
#define LPWM 14
#define R_EN 5
#define L_EN 23

// ---------------- OBJECTS ----------------

Adafruit_SSD1306 display(128, 64, &Wire, -1);
Adafruit_MPU6050 mpu;

OneWire oneWire(TEMP_PIN);
DallasTemperature tempSensor(&oneWire);

// ---------------- VARIABLES ----------------

bool motorRunning = false;
bool buzzerMuted = false;
bool mpuAvailable = false;
bool tempValid = false;

float temperature = 0;
float vibration = 0;

float sum = 0;
float sumSquares = 0;

int sampleCount = 0;

unsigned long lastSample = 0;
unsigned long lastDisplay = 0;
unsigned long lastTemp = 0;

bool tempRequested = false;

const float TEMP_WARNING = 37.0;
const float TEMP_CRITICAL = 45.0;

const float VIB_WARNING = 0.10;
const float VIB_CRITICAL = 0.16;

bool criticalAlarm = false;
bool warningAlarm = false;

WebServer server(80);
Preferences prefs;
String ssid, password, line;
bool online = false;
uint32_t retryTime = 0;

void joinNetwork() {
  if (online) server.stop();
  online = false;
  WiFi.disconnect();
  WiFi.begin(ssid.c_str(), password.c_str());
  retryTime = millis();
  Serial.println("JOINING");
}

// USB setup format: WIFI followed by a tab, SSID, tab, password and LF.
void readSetup() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r') continue;
    if (c != '\n') {
      if (line.length() < 105) line += c;
      continue;
    }
    int split = line.indexOf('\t', 5);
    if (line.startsWith("WIFI\t") && split > 5 && split <= 37 &&
        line.length() - split - 1 <= 64) {
      ssid = line.substring(5, split);
      password = line.substring(split + 1);
      joinNetwork();
    }
    line = "";
  }
}

portMUX_TYPE snapshotLock = portMUX_INITIALIZER_UNLOCKED;
bool vibrationReady = false;
float dashboardTemp, dashboardVib;
bool haveTemp, haveVib, isCritical = true, isWarning;

#include <mbedtls/md.h>
#include <esp_random.h>
#include "Pairing.h"

// Controller events only. A run describes the drive output, not shaft motion.
uint32_t issued, queuedAt, leaseAt, lastVib, lastStop;
struct StopRecord {
  uint32_t id, at, duration, heartbeat;
  const char* reason;
  float temp, vib;
  bool remote;
};
StopRecord historyStops[4]={};
uint32_t stopSequence=0, runSince=0, bootTag=0;
const char* bootCause="unknown";
const char* getBootCause(){
  switch(esp_reset_reason()){
    case ESP_RST_POWERON:return "power";
    case ESP_RST_BROWNOUT:return "brownout";
    case ESP_RST_EXT:return "external";
    case ESP_RST_SW:return "software";
    case ESP_RST_PANIC:return "panic";
    case ESP_RST_INT_WDT:case ESP_RST_TASK_WDT:case ESP_RST_WDT:return "watchdog";
    default:return "unknown";
  }
}
const char* alarmCause(){
  if(!tempValid||!isfinite(temperature))return "temp_fault";
  if(temperature>=TEMP_CRITICAL)return "temp_critical";
  if(mpuAvailable&&vibration>=VIB_CRITICAL)return "vib_critical";
  if(temperature>=TEMP_WARNING)return "temp_warning";
  if(mpuAvailable&&vibration>=VIB_WARNING)return "vib_warning";
  if(!mpuAvailable||!vibrationReady||!isfinite(vibration))return "vib_fault";
  if(millis()-lastVib>=2200)return "vib_stale";
  if(WiFi.status()!=WL_CONNECTED)return "wifi";
  if(millis()-leaseAt>=3000)return "timeout";
  return "interlock";
}
void recordStop(const char* why,bool wasRemote){
  uint32_t now=millis();
  StopRecord event={stopSequence+1,now,now-runSince,wasRemote?now-leaseAt:0,why,
    tempValid?temperature:NAN,mpuAvailable&&vibrationReady?vibration:NAN,wasRemote};
  portENTER_CRITICAL(&snapshotLock);
  historyStops[stopSequence%4]=event;
  stopSequence++;
  portEXIT_CRITICAL(&snapshotLock);
  Serial.printf("STOP %s %lu ms\n",why,(unsigned long)event.duration);
}
void appendDiagnostics(String& json){
  StopRecord events[4];
  portENTER_CRITICAL(&snapshotLock);
  memcpy(events,historyStops,sizeof(events));
  uint32_t seq=stopSequence;
  portEXIT_CRITICAL(&snapshotLock);
  json+=",\"boot\":"+String(bootTag)+",\"reset\":\""+String(bootCause)+"\",\"uptime\":"+String(millis())+",\"stops\":[";
  for(uint32_t i=0;i<4 && i<seq;i++){
    StopRecord& e=events[(seq-(seq<4?seq:4)+i)%4];
    if(i)json+=",";
    json+="{\"id\":"+String(e.id)+",\"at\":"+String(e.at)+",\"ms\":"+String(e.duration);
    json+=",\"reason\":\""+String(e.reason)+"\",\"remote\":"+String(e.remote?"true":"false");
    if(e.remote)json+=",\"gap\":"+String(e.heartbeat);
    if(isfinite(e.temp))json+=",\"temp\":"+String(e.temp,2);
    if(isfinite(e.vib))json+=",\"vib\":"+String(e.vib,4);
    json+="}";
  }
  json+="]";
}
String signMessage(const String& msg) {
  uint8_t mac[32];
  if (mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256),
      (const uint8_t*)PAIR, 64, (const uint8_t*)msg.c_str(), msg.length(), mac)) return "";
  char out[65];
  for (int i=0;i<32;i++) snprintf(out+2*i,3,"%02x",mac[i]);
  return String(out);
}
String challenge;

char requestCode=0;
bool remoteRun=false, motorView=false, remoteView=false, readyView=false;

void issueChallenge(){
  char buf[33];
  for(int i=0;i<4;i++) snprintf(buf+i*8,9,"%08lx",(unsigned long)esp_random());
  challenge=buf;
  issued=millis();
  server.sendHeader("Cache-Control","no-store");
  server.send(200,"text/plain",challenge);
}
void commandHandler(){
  String body=server.arg("plain");
  if(body.length()!=65 || challenge.length()!=32 || millis()-issued>1200 ||
     !strchr("SXHPBLF",body[0])) {server.send(403);return;}
  String msg=challenge+body.substring(0,1);
  String expected=signMessage(msg);
  if(expected.length()!=64){server.send(503);return;}
  unsigned diff=0;
  for(int i=0;i<64;i++)diff|=expected[i]^body[i+1];
  if(diff){server.send(403);return;}
  challenge="";
  char cmd=body[0];
  portENTER_CRITICAL(&snapshotLock);
  bool accepted=cmd=='P'||strchr("XBLF",cmd)||(!requestCode && ((cmd=='S'&&readyView&&!motorView)||(cmd=='H'&&remoteView)));
  if(accepted&&cmd!='P'){requestCode=cmd;queuedAt=millis();}
  bool running=motorView,remote=remoteView,ready=readyView;
  portEXIT_CRITICAL(&snapshotLock);
  String flags=String(accepted?"1":"0")+(running?"1":"0")+(remote?"1":"0")+(ready?"1":"0");
  server.send(200,"text/plain",flags+signMessage(msg+flags));
}
bool conditionsOK(){
  return tempValid && isfinite(temperature) && mpuAvailable && vibrationReady &&
    isfinite(vibration) && millis()-lastVib<2200 && !criticalAlarm && !warningAlarm &&
    WiFi.status()==WL_CONNECTED;
}
void serviceMotor(){
  portENTER_CRITICAL(&snapshotLock);
  char cmd=requestCode;
  requestCode=0;
  uint32_t age=millis()-queuedAt;
  portEXIT_CRITICAL(&snapshotLock);
  if((cmd && strchr("XBLF",cmd))||(remoteRun&&(!conditionsOK()||millis()-leaseAt>=3000))){
    motorStop(cmd=='X'?"dashboard":cmd=='B'?"hidden":cmd=='L'?"offline":cmd=='F'?"request_failed":alarmCause());return;
  }
  if(age>400)return;
  if(cmd=='H'&&remoteRun)leaseAt=millis();
  if(cmd=='S'&&!motorRunning&&conditionsOK()&&digitalRead(START_BUTTON)==HIGH&&millis()-lastStop>1500){
    remoteRun=true;leaseAt=millis();motorStart();
  }
}

void refreshDashboard() {
  bool ok=conditionsOK() && millis()-lastStop>1500 && digitalRead(START_BUTTON)==HIGH;
  portENTER_CRITICAL(&snapshotLock);
  motorView=motorRunning; remoteView=remoteRun; readyView=ok;
  dashboardTemp = temperature;
  dashboardVib = vibration;
  haveTemp = tempValid;
  haveVib = mpuAvailable && vibrationReady;
  isCritical = criticalAlarm;
  isWarning = warningAlarm;
  portEXIT_CRITICAL(&snapshotLock);
}

void telemetry() {
  portENTER_CRITICAL(&snapshotLock);
  float t = dashboardTemp, v = dashboardVib;
  bool tOK = haveTemp, vOK = haveVib;
  const char* status = isCritical ? "critical" : (isWarning ? "warning" : "normal");
  portEXIT_CRITICAL(&snapshotLock);

  String payload = String("{\"status\":\"") + status + "\"";
  if (tOK && isfinite(t)) payload += ",\"temp\":" + String(t, 2);
  if (vOK && isfinite(v)) payload += ",\"vib\":" + String(v, 4);
  appendDiagnostics(payload);
  payload += "}";
  String origin = server.header("Origin");
  if (origin == "http://127.0.0.1:8765" || origin == "http://localhost:8765")
    server.sendHeader("Access-Control-Allow-Origin", origin);
  server.sendHeader("Cache-Control", "no-store");
  server.send(200, "application/json", payload);
}

void dashboardTask(void* arg) {
  const char* headers[] = {"Origin"};
  server.collectHeaders(headers, 1);
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  prefs.begin("guardian", false);
  ssid = prefs.getString("ssid", "");
  password = prefs.getString("pass", "");
  server.on("/nonce",HTTP_GET,issueChallenge);
  server.on("/motor",HTTP_POST,commandHandler);
  server.on("/telemetry", HTTP_GET, telemetry);
  if (ssid.length()) joinNetwork();
  else Serial.println("USB setup required");
  for (;;) {
  readSetup();
  if (WiFi.status() == WL_CONNECTED) {
    if (!online) {
      online = true;
      if (prefs.getString("ssid", "") != ssid) prefs.putString("ssid", ssid);
      if (prefs.getString("pass", "") != password) prefs.putString("pass", password);
      server.begin();
      Serial.printf("URL http://%s/telemetry\n", WiFi.localIP().toString().c_str());
    }
    server.handleClient();
  } else {
    if (online) { server.stop(); online = false; }
    if (ssid.length() && millis() - retryTime >= 25000) joinNetwork();
  }
    delay(10);
  }
}

// ---------------- MOTOR CONTROL ----------------

void motorStart() {
  runSince=millis();

  digitalWrite(R_EN, HIGH);
  digitalWrite(L_EN, HIGH);

  digitalWrite(LPWM, LOW);
  digitalWrite(RPWM, HIGH);

  // Activate vibration motor module
  digitalWrite(VIB_MOTOR_PIN, HIGH);

  motorRunning = true;
}

void motorStop(const char* reason) {
  bool wasRemote=remoteRun;
  remoteRun=false;
  lastStop=millis();

  digitalWrite(RPWM, LOW);
  digitalWrite(LPWM, LOW);

  digitalWrite(R_EN, LOW);
  digitalWrite(L_EN, LOW);

  // Stop vibration motor module
  digitalWrite(VIB_MOTOR_PIN, LOW);

  if(motorRunning)recordStop(reason,wasRemote);
  motorRunning = false;
}

// ---------------- BUTTONS ----------------

void checkButtons() {

  static bool oldStart = HIGH;
  static bool oldMute = HIGH;

  static unsigned long startTime = 0;
  static unsigned long muteTime = 0;

  bool startState = digitalRead(START_BUTTON);
  bool muteState = digitalRead(MUTE_BUTTON);

  if (oldStart == HIGH && startState == LOW &&
      millis() - startTime > 250) {

    startTime = millis();

    if (motorRunning) {
      motorStop("button");
    } else if (!criticalAlarm) {
      motorStart();
    }
  }

  if (oldMute == HIGH && muteState == LOW &&
      millis() - muteTime > 250) {

    muteTime = millis();

    buzzerMuted = !buzzerMuted;

    Serial.print("Buzzer muted: ");
    Serial.println(buzzerMuted ? "YES" : "NO");
  }

  oldStart = startState;
  oldMute = muteState;
}

// ---------------- TEMPERATURE ----------------

void readTemperature() {

  if (!tempRequested) {

    tempSensor.requestTemperatures();

    tempRequested = true;
    lastTemp = millis();
  }

  if (tempRequested && millis() - lastTemp >= 200) {

    temperature = tempSensor.getTempCByIndex(0);

    tempValid =
      temperature != DEVICE_DISCONNECTED_C &&
      temperature >= -55 &&
      temperature <= 125;

    tempRequested = false;

    Serial.print("Temperature: ");

    if (tempValid) {
      Serial.print(temperature);
      Serial.println(" C");
    } else {
      Serial.println("SENSOR ERROR");
    }
  }
}

// ---------------- VIBRATION MEASUREMENT ----------------

void readVibration() {

  if (!mpuAvailable) {
    vibration = 0;
    return;
  }

  if (millis() - lastSample >= 10) {

    lastSample = millis();

    sensors_event_t a, g, t;

    if(!mpu.getEvent(&a, &g, &t)){vibrationReady=false;return;}

    float magnitude = sqrt(
      a.acceleration.x * a.acceleration.x +
      a.acceleration.y * a.acceleration.y +
      a.acceleration.z * a.acceleration.z
    );

    sum += magnitude;
    sumSquares += magnitude * magnitude;

    sampleCount++;

    if (sampleCount >= 100) {

      float mean = sum / sampleCount;

      float variance =
        (sumSquares / sampleCount) - (mean * mean);

      if (variance < 0) {
        variance = 0;
      }

      vibration = sqrt(variance) / 9.81;
      vibrationReady = true; lastVib=millis();

      Serial.print("Vibration: ");
      Serial.print(vibration, 3);
      Serial.println(" g");

      sum = 0;
      sumSquares = 0;
      sampleCount = 0;
    }
  }
}

// ---------------- ALARMS ----------------

void updateAlarms() {

  bool sensorError = !tempValid;

  criticalAlarm =
    (tempValid && temperature >= TEMP_CRITICAL) ||
    (mpuAvailable && vibration >= VIB_CRITICAL) ||
    sensorError;

  warningAlarm =
    (tempValid && temperature >= TEMP_WARNING) ||
    (mpuAvailable && vibration >= VIB_WARNING);

  digitalWrite(GREEN_LED, LOW);
  digitalWrite(YELLOW_LED, LOW);
  digitalWrite(RED_LED, LOW);

  if (criticalAlarm) {

    digitalWrite(RED_LED, HIGH);
    motorStop(alarmCause());

  } else if (warningAlarm) {

    digitalWrite(YELLOW_LED, HIGH);

  } else {

    digitalWrite(GREEN_LED, HIGH);
  }

  // Active-LOW buzzer
  if (!buzzerMuted && (criticalAlarm || warningAlarm)) {
    digitalWrite(BUZZER, LOW);
  } else {
    digitalWrite(BUZZER, HIGH);
  }
}

// ---------------- OLED DISPLAY ----------------

void updateDisplay() {

  display.clearDisplay();

  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);

  display.setCursor(0, 0);
  display.println("SMART MOTOR GUARDIAN");

  display.setCursor(0, 15);
  display.print("Temp: ");

  if (tempValid) {
    display.print(temperature, 1);
    display.println(" C");
  } else {
    display.println("SENSOR ERROR");
  }

  display.setCursor(0, 28);

  if (mpuAvailable) {
    display.print("Vibration: ");
    display.print(vibration, 2);
    display.println(" g");
  } else {
    display.println("MPU NOT DETECTED");
  }

  display.setCursor(0, 42);
  display.print("Motor: ");
  display.println(motorRunning ? "ON" : "OFF");

  display.setCursor(0, 54);

  if (criticalAlarm) {
    display.println("STATUS: CRITICAL!");
  } else if (warningAlarm) {
    display.println("STATUS: WARNING");
  } else {
    display.println("STATUS: NORMAL");
  }

  display.display();
}

// ---------------- SETUP ----------------

void setup() {

  Serial.begin(115200);

  pinMode(GREEN_LED, OUTPUT);
  pinMode(YELLOW_LED, OUTPUT);
  pinMode(RED_LED, OUTPUT);

  pinMode(BUZZER, OUTPUT);
  digitalWrite(BUZZER, HIGH);

  pinMode(START_BUTTON, INPUT_PULLUP);
  pinMode(MUTE_BUTTON, INPUT_PULLUP);

  pinMode(VIB_MOTOR_PIN, OUTPUT);
  digitalWrite(VIB_MOTOR_PIN, LOW);

  pinMode(RPWM, OUTPUT);
  pinMode(LPWM, OUTPUT);
  pinMode(R_EN, OUTPUT);
  pinMode(L_EN, OUTPUT);

  motorStop("boot");
  bootTag=esp_random();
  bootCause=getBootCause();

  Wire.begin(SDA_PIN, SCL_PIN);

  // OLED
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {

    Serial.println("OLED not detected!");

    while (1) {
      delay(10);
    }
  }

  // MPU6050
  if (mpu.begin()) {

    mpuAvailable = true;

    mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
    mpu.setGyroRange(MPU6050_RANGE_500_DEG);
    mpu.setFilterBandwidth(MPU6050_BAND_44_HZ);

    Serial.println("MPU6050 detected!");

  } else {

    mpuAvailable = false;

    Serial.println("MPU6050 not detected!");
  }

  // Temperature sensor
  tempSensor.begin();
  tempSensor.setResolution(10);

  if (xTaskCreate(dashboardTask, "dashboard", 8192, nullptr, 1, nullptr) != pdPASS) Serial.println("WiFi task failed");
  Serial.println("Smart Motor Guardian Ready");

  display.clearDisplay();
  display.setCursor(0, 15);
  display.setTextSize(1);
  display.setTextColor(SSD1306_WHITE);
  display.println("SMART MOTOR GUARDIAN");
  display.setCursor(0, 30);
  display.println("SYSTEM READY");
  display.display();

  lastTemp = millis();
  lastDisplay = millis();
}

// ---------------- MAIN LOOP ----------------

void loop() {

  checkButtons();

  readTemperature();

  readVibration();

  updateAlarms();
  serviceMotor();
  refreshDashboard();

  if (millis() - lastDisplay >= 500) {

    updateDisplay();

    lastDisplay = millis();
  }
}




