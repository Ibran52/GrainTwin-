#include <Arduino.h>
#include <ArduinoJson.h>
#include <DallasTemperature.h>
#include <HTTPClient.h>
#include <OneWire.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>
#include <Adafruit_SHT4x.h>
#include <time.h>

#include "graintwin_config.h"
#include "wifi_provisioning.h"

#define MQ135_PIN 4
#define MQ7_PIN 5
#define SHT41_SDA 8
#define SHT41_SCL 9
#define DS18B20_PIN 6

#define BUZZER_PIN 1
#define LED_GREEN 2
#define LED_YELLOW 3
#define LED_RED 16
#define RELAY_FAN 18
#define RELAY_LED 17

#define GRAINTWIN_ZONE_CODE 2
#define GRAINTWIN_TRAP_CODE 1
#define GRAINTWIN_SEVERITY_WEIGHT 2.0

namespace {
constexpr uint32_t kTelemetryIntervalMs = 10000;
constexpr uint32_t kSensorIntervalMs = 1000;
constexpr uint32_t kHttpTimeoutMs = 3000;
constexpr uint32_t kMaximumBackendRetryMs = 300000;
constexpr float kHendersonK = 2.3007e-5f;
constexpr float kHendersonN = 2.2857f;
constexpr float kHendersonC = 55.815f;

Adafruit_SHT4x sht4;
OneWire oneWire(DS18B20_PIN);
DallasTemperature grainTemperatureSensor(&oneWire);
WifiProvisioning wifiProvisioning;
bool sht41Available = false;
bool backendTimeSyncStarted = false;
uint32_t lastSensorReadMs = 0;
uint32_t grainConversionStartedMs = 0;
bool grainConversionPending = false;

struct SensorSnapshot {
  float airTemperature;
  float relativeHumidity;
  float grainTemperature;
  float grainMoisture;
  int mq135;
  int mq7;
  bool moistureValid;
};

struct ActuatorSnapshot {
  bool fan;
  bool light;
  bool greenLed;
  bool yellowLed;
  bool redLed;
  bool buzzer;
};

SensorSnapshot sensorSnapshot = {NAN, NAN, NAN, 11.0f, 0, 0, false};
ActuatorSnapshot remoteActuators = {false, false, false, false, false, false};
portMUX_TYPE sensorMux = portMUX_INITIALIZER_UNLOCKED;
portMUX_TYPE actuatorMux = portMUX_INITIALIZER_UNLOCKED;

bool estimateGrainMoisture(float temperature, float relativeHumidity,
                           float &moisturePct) {
  if (!isfinite(temperature) || !isfinite(relativeHumidity) ||
      relativeHumidity <= 0.0f || relativeHumidity >= 100.0f ||
      temperature + kHendersonC <= 0.0f) {
    return false;
  }
  const float rhFraction = relativeHumidity / 100.0f;
  const float inner = log1pf(-rhFraction) /
                     (-kHendersonK * (temperature + kHendersonC));
  if (!isfinite(inner) || inner <= 0.0f) {
    return false;
  }
  const float dryBasis = powf(inner, 1.0f / kHendersonN) / 100.0f;
  const float wetBasisPct = 100.0f * dryBasis / (1.0f + dryBasis);
  if (!isfinite(wetBasisPct) || wetBasisPct < 8.0f || wetBasisPct > 25.0f) {
    return false;
  }
  moisturePct = roundf(wetBasisPct * 100.0f) / 100.0f;
  return true;
}

SensorSnapshot copySensorSnapshot() {
  SensorSnapshot snapshot;
  portENTER_CRITICAL(&sensorMux);
  snapshot = sensorSnapshot;
  portEXIT_CRITICAL(&sensorMux);
  return snapshot;
}

void readSensors(uint32_t now) {
  if (now - lastSensorReadMs < kSensorIntervalMs) {
    return;
  }
  lastSensorReadMs = now;

  if (grainConversionPending &&
      now - grainConversionStartedMs >= 750) {
    const float reading = grainTemperatureSensor.getTempCByIndex(0);
    if (isfinite(reading) && reading != DEVICE_DISCONNECTED_C) {
      portENTER_CRITICAL(&sensorMux);
      sensorSnapshot.grainTemperature = reading;
      portEXIT_CRITICAL(&sensorMux);
    }
    grainConversionPending = false;
  } else if (!grainConversionPending) {
    grainTemperatureSensor.requestTemperatures();
    grainConversionStartedMs = now;
    grainConversionPending = true;
  }

  float airTemperature = NAN;
  float relativeHumidity = NAN;
  if (sht41Available) {
    sensors_event_t humidityEvent;
    sensors_event_t temperatureEvent;
    if (sht4.getEvent(&humidityEvent, &temperatureEvent)) {
      airTemperature = temperatureEvent.temperature;
      relativeHumidity = humidityEvent.relative_humidity;
    }
  }

  const int mq135 = analogRead(MQ135_PIN);
  const int mq7 = analogRead(MQ7_PIN);
  float moisturePct = 11.0f;
  const bool moistureValid =
      estimateGrainMoisture(airTemperature, relativeHumidity, moisturePct);

  portENTER_CRITICAL(&sensorMux);
  sensorSnapshot.airTemperature = airTemperature;
  sensorSnapshot.relativeHumidity = relativeHumidity;
  sensorSnapshot.grainMoisture = moistureValid ? moisturePct : 11.0f;
  sensorSnapshot.mq135 = mq135;
  sensorSnapshot.mq7 = mq7;
  sensorSnapshot.moistureValid = moistureValid;
  portEXIT_CRITICAL(&sensorMux);
}

void applyActuators() {
  const SensorSnapshot sensors = copySensorSnapshot();
  ActuatorSnapshot remote;
  portENTER_CRITICAL(&actuatorMux);
  remote = remoteActuators;
  portEXIT_CRITICAL(&actuatorMux);

  const bool hot = (isfinite(sensors.airTemperature) &&
                    sensors.airTemperature > GRAINTWIN_FAN_TEMP_THRESHOLD_C) ||
                   (isfinite(sensors.grainTemperature) &&
                    sensors.grainTemperature > GRAINTWIN_FAN_TEMP_THRESHOLD_C);
  const bool moist = sensors.moistureValid &&
                     sensors.grainMoisture > GRAINTWIN_FAN_MOISTURE_THRESHOLD_PCT;
  digitalWrite(RELAY_FAN, (remote.fan || hot || moist) ? HIGH : LOW);
  digitalWrite(RELAY_LED, remote.light ? HIGH : LOW);
  digitalWrite(LED_GREEN, remote.greenLed ? HIGH : LOW);
  digitalWrite(LED_YELLOW, remote.yellowLed ? HIGH : LOW);
  digitalWrite(LED_RED, remote.redLed ? HIGH : LOW);
  digitalWrite(BUZZER_PIN, remote.buzzer ? HIGH : LOW);
}

bool sendTelemetry() {
  if (!wifiProvisioning.connected()) {
    return false;
  }
  const String serverUrl = wifiProvisioning.backendUrl();
  const String token = wifiProvisioning.deviceToken();
  if (token.isEmpty()) {
    Serial.println("Backend token is not configured; use the setup portal.");
    return false;
  }
  if (serverUrl.startsWith("https://")) {
    if (strlen(GRAINTWIN_BACKEND_ROOT_CA) == 0) {
      Serial.println("HTTPS backend needs a configured CA certificate.");
      return false;
    }
    if (!backendTimeSyncStarted) {
      configTime(0, 0, "pool.ntp.org", "time.nist.gov");
      backendTimeSyncStarted = true;
    }
    if (time(nullptr) < 1704067200) {
      Serial.println("Waiting for system time before verified HTTPS.");
      return false;
    }
  } else if (!serverUrl.startsWith("http://")) {
    Serial.println("Backend URL must use HTTP or HTTPS.");
    return false;
  }

  const SensorSnapshot sensors = copySensorSnapshot();
  JsonDocument telemetry;
  telemetry["device_id"] = GRAINTWIN_DEVICE_ID;
  telemetry["zone_code"] = GRAINTWIN_ZONE_CODE;
  telemetry["trap_code"] = GRAINTWIN_TRAP_CODE;
  telemetry["severity_weight"] = GRAINTWIN_SEVERITY_WEIGHT;
  if (isfinite(sensors.airTemperature)) {
    telemetry["temperature_c"] = sensors.airTemperature;
  }
  if (isfinite(sensors.relativeHumidity)) {
    telemetry["relative_humidity_pct"] = sensors.relativeHumidity;
  }
  if (isfinite(sensors.grainTemperature)) {
    telemetry["grain_temperature_c"] = sensors.grainTemperature;
  }
  telemetry["mq135_raw"] = sensors.mq135;
  telemetry["mq7_raw"] = sensors.mq7;

  String payload;
  serializeJson(telemetry, payload);

  HTTPClient http;
  WiFiClient plainClient;
  WiFiClientSecure secureClient;
  bool initialized = false;
  if (serverUrl.startsWith("https://")) {
    secureClient.setCACert(GRAINTWIN_BACKEND_ROOT_CA);
    initialized = http.begin(secureClient, serverUrl);
  } else {
    initialized = http.begin(plainClient, serverUrl);
  }
  if (!initialized) {
    Serial.println("Could not initialize backend HTTP client.");
    return false;
  }

  http.setConnectTimeout(kHttpTimeoutMs);
  http.setTimeout(kHttpTimeoutMs);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + token);
  const int responseCode = http.POST(payload);
  const bool succeeded = responseCode >= 200 && responseCode < 300;
  if (succeeded) {
    const String response = http.getString();
    JsonDocument command;
    const DeserializationError error = deserializeJson(command, response);
    if (!error) {
      const JsonObjectConst actuators =
          command["actuators"].as<JsonObjectConst>();
      if (!actuators.isNull()) {
        portENTER_CRITICAL(&actuatorMux);
        remoteActuators.fan = actuators["fan"] | false;
        remoteActuators.light = actuators["light"] | false;
        remoteActuators.greenLed = actuators["green_led"] | false;
        remoteActuators.yellowLed = actuators["yellow_led"] | false;
        remoteActuators.redLed = actuators["red_led"] | false;
        remoteActuators.buzzer = actuators["buzzer"] | false;
        portEXIT_CRITICAL(&actuatorMux);
      }
    }
    Serial.printf("Telemetry accepted (HTTP %d).\n", responseCode);
  } else if (responseCode == 401) {
    Serial.println("Backend rejected device token; update it in the setup portal.");
  } else if (responseCode > 0) {
    Serial.printf("Backend returned HTTP %d.\n", responseCode);
  } else {
    Serial.printf("Backend request failed: %s\n",
                  HTTPClient::errorToString(responseCode).c_str());
  }
  http.end();
  return succeeded;
}

void telemetryTask(void *) {
  uint32_t retryDelayMs = kTelemetryIntervalMs;
  uint32_t nextAttemptMs = millis() + 3000;
  bool wasConnected = false;
  for (;;) {
    const uint32_t now = millis();
    const bool wifiConnected = wifiProvisioning.connected();
    if (!wifiConnected) {
      wasConnected = false;
      vTaskDelay(pdMS_TO_TICKS(100));
      continue;
    }
    if (!wasConnected) {
      wasConnected = true;
      retryDelayMs = kTelemetryIntervalMs;
      nextAttemptMs = now;
    }
    if (static_cast<int32_t>(now - nextAttemptMs) >= 0) {
      const bool succeeded = sendTelemetry();
      if (succeeded) {
        retryDelayMs = kTelemetryIntervalMs;
      } else if (retryDelayMs < kMaximumBackendRetryMs) {
        retryDelayMs *= 2;
        if (retryDelayMs > kMaximumBackendRetryMs) {
          retryDelayMs = kMaximumBackendRetryMs;
        }
      }
      nextAttemptMs = millis() + retryDelayMs;
    }
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}
}  // namespace

void setup() {
  Serial.begin(115200);
  Serial.println();
  Serial.println("================================");
  Serial.println("      GRAINTWIN STARTING");
  Serial.println("================================");

  Serial.println("Initializing sensors...");
  analogReadResolution(12);
  Wire.begin(SHT41_SDA, SHT41_SCL);

  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_GREEN, OUTPUT);
  pinMode(LED_YELLOW, OUTPUT);
  pinMode(LED_RED, OUTPUT);
  pinMode(RELAY_FAN, OUTPUT);
  pinMode(RELAY_LED, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  digitalWrite(LED_GREEN, LOW);
  digitalWrite(LED_YELLOW, LOW);
  digitalWrite(LED_RED, LOW);
  digitalWrite(RELAY_FAN, LOW);
  digitalWrite(RELAY_LED, LOW);

  sht41Available = sht4.begin();
  if (!sht41Available) {
    Serial.println("SHT41 sensor not found; humidity will be omitted.");
  } else {
    sht4.setPrecision(SHT4X_HIGH_PRECISION);
  }
  grainTemperatureSensor.begin();
  grainTemperatureSensor.setWaitForConversion(false);
  grainTemperatureSensor.requestTemperatures();
  grainConversionStartedMs = millis();
  grainConversionPending = true;

  wifiProvisioning.begin(GRAINTWIN_DEVICE_ID);
  const BaseType_t taskCreated =
      xTaskCreate(telemetryTask, "graintwin_net", 12288, nullptr, 1, nullptr);
  if (taskCreated != pdPASS) {
    Serial.println("Could not start telemetry worker; local monitoring continues.");
  }
}

void loop() {
  const uint32_t now = millis();
  wifiProvisioning.loop();
  readSensors(now);
  applyActuators();
  vTaskDelay(pdMS_TO_TICKS(5));
}
