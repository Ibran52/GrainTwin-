#include "wifi_provisioning.h"

#include <ArduinoJson.h>
#include <WiFi.h>

#include "graintwin_config.h"

namespace {
constexpr uint32_t kBaseRetryDelayMs = 1000;
constexpr uint32_t kMaximumRetryDelayMs = 60000;
constexpr uint32_t kPortalRetryIntervalMs = 5000;
constexpr uint32_t kPortalSuccessGraceMs = 5000;
constexpr uint32_t kMinimumCandidateConnectMs = 1500;
constexpr uint32_t kResetHoldDurationMs = 5000;
constexpr uint32_t kDnsPort = 53;
const IPAddress kPortalIp(192, 168, 4, 1);
const IPAddress kPortalMask(255, 255, 255, 0);

const char kProvisioningPage[] PROGMEM = R"rawliteral(
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#153a2e">
  <title>GrainTwin Wi-Fi Setup</title>
  <style>
    :root{font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#18352b;background:#f3f6f1}
    body{margin:0;padding:24px 14px}.card{max-width:520px;margin:auto;background:#fff;border-radius:18px;padding:24px;box-shadow:0 10px 35px #173a2d18}
    h1{margin:0;color:#153a2e;font-size:1.55rem}.sub{color:#60756b;margin:6px 0 20px}
    label{display:block;font-weight:650;margin:15px 0 6px}input,select,button{box-sizing:border-box;width:100%;font:inherit;border:1px solid #cbd7ce;border-radius:10px;padding:12px;background:#fff}
    button{border:0;background:#1f7555;color:white;font-weight:700;cursor:pointer;margin-top:12px}button.secondary{background:#e8f1eb;color:#174b36}
    .row{display:flex;gap:8px}.row>*{flex:1}.status{background:#eef5ef;padding:12px;border-radius:10px;margin-top:16px;min-height:24px}
    .small{font-size:.88rem;color:#60756b}.device{font-family:monospace}.toggle{width:auto;margin-right:6px}
  </style>
</head>
<body>
<main class="card">
  <h1>GrainTwin</h1><p class="sub">Connect your grain monitor to Wi-Fi</p>
  <p class="small">Device ID: <strong class="device">%DEVICE_ID%</strong></p>
  <button class="secondary" type="button" id="scan">Scan for Wi-Fi networks</button>
  <form id="setup">
    <label for="network">Available networks</label>
    <select id="network"><option value="">Scan or select a network</option></select>
    <label for="ssid">Wi-Fi name (SSID)</label>
    <input id="ssid" name="ssid" maxlength="32" required autocomplete="off">
    <label for="wifi_password">Wi-Fi password</label>
    <input id="wifi_password" name="wifi_password" type="password" maxlength="63" autocomplete="new-password">
    <label><input class="toggle" type="checkbox" id="show">Show Wi-Fi password</label>
    <label for="backend_url">Backend telemetry URL</label>
    <input id="backend_url" name="backend_url" type="url" maxlength="192" required value="%BACKEND_URL%">
    <label for="device_token">Backend device token</label>
    <input id="device_token" name="device_token" type="password" maxlength="128" autocomplete="new-password">
    <p class="small">Required on first setup. Leave blank to keep the saved token.</p>
    <button type="submit">Connect and save</button>
  </form>
  <div class="status" id="status" role="status">Ready for Wi-Fi setup.</div>
  <p class="small">Credentials are stored on this device. Passwords and tokens are never shown in Serial Monitor.</p>
</main>
<script>
const statusBox=document.getElementById('status');
const picker=document.getElementById('network');
document.getElementById('scan').onclick=async()=>{
  statusBox.textContent='Scanning for Wi-Fi networks…';
  try{
    const r=await fetch('/scan');const data=await r.json();
    if(data.status==='scanning'){setTimeout(()=>document.getElementById('scan').click(),1200);return}
    picker.innerHTML='<option value="">Select a network</option>';
    for(const n of data.networks||[]){const o=document.createElement('option');o.value=n.ssid;o.textContent=n.ssid+' ('+n.rssi+' dBm)'+(n.open?' · open':'');picker.appendChild(o)}
    statusBox.textContent=data.networks&&data.networks.length?'Choose a network or type its SSID.':'No networks found; you can type the SSID manually.';
  }catch(e){statusBox.textContent='Scan failed. Try again or enter the SSID manually.'}
};
picker.onchange=()=>{if(picker.value)document.getElementById('ssid').value=picker.value};
document.getElementById('show').onchange=e=>document.getElementById('wifi_password').type=e.target.checked?'text':'password';
document.getElementById('setup').onsubmit=async e=>{
  e.preventDefault();statusBox.textContent='Trying to connect…';
  try{
    const r=await fetch('/configure',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(new FormData(e.target))});
    const data=await r.json();statusBox.textContent=data.message||'Connection request received.';
  }catch(err){statusBox.textContent='Could not submit settings. Please retry.'}
};
async function poll(){try{const d=await (await fetch('/status')).json();if(d.connected){statusBox.textContent='Connected to Wi-Fi. IP: '+d.ip+' · '+d.message}else if(d.message){statusBox.textContent=d.message}}catch(e){}setTimeout(poll,2500)}
poll();
</script>
</body>
</html>
)rawliteral";

bool hasControlCharacters(const String &value) {
  for (size_t i = 0; i < value.length(); ++i) {
    const uint8_t ch = static_cast<uint8_t>(value[i]);
    if (ch < 32 || ch == 127) {
      return true;
    }
  }
  return false;
}
}  // namespace

WifiProvisioning::WifiProvisioning()
    : server_(80),
      configMutex_(nullptr),
      attemptStartedMs_(0),
      nextRetryMs_(0),
      resetPressedMs_(0),
      lastPortalAttemptMs_(0),
      portalCloseAfterMs_(0),
      consecutiveFailures_(0),
      activeCredentialSlot_(255),
      lastDisconnectReason_(0),
      portalActive_(false),
      routesRegistered_(false),
      savedCredentialsLoaded_(false),
      stationAttemptActive_(false),
      candidateAttemptActive_(false),
      scanStarted_(false),
      resetHandled_(false) {}

void WifiProvisioning::begin(const char *deviceId) {
  deviceId_ = deviceId;
  configMutex_ = xSemaphoreCreateMutex();
  WiFi.onEvent(
      [this](arduino_event_id_t event, arduino_event_info_t info) {
        if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED &&
            info.wifi_sta_disconnected.reason != WIFI_REASON_ASSOC_LEAVE &&
            info.wifi_sta_disconnected.reason != WIFI_REASON_UNSPECIFIED) {
          lastDisconnectReason_ = info.wifi_sta_disconnected.reason;
        }
      },
      ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  preferences_.begin("graintwin", false);
  pinMode(GRAINTWIN_WIFI_RESET_PIN, INPUT_PULLUP);
  WiFi.persistent(false);
  WiFi.setAutoReconnect(false);
  registerRoutes();
  loadBackendSettings();

  savedCredentialsLoaded_ = loadSavedCredentials();
  if (savedCredentialsLoaded_) {
    statusMessage_ = "Connecting to saved Wi-Fi credentials.";
    startSavedConnection();
  } else {
    startPortal("First-time setup: choose a Wi-Fi network.");
  }
}

void WifiProvisioning::registerRoutes() {
  if (routesRegistered_) {
    return;
  }
  server_.on("/", HTTP_GET, [this]() {
    String page = FPSTR(kProvisioningPage);
    page.replace("%DEVICE_ID%", htmlEscape(deviceId_));
    page.replace("%BACKEND_URL%", htmlEscape(backendUrl_));
    server_.send(200, "text/html; charset=utf-8", page);
  });
  server_.on("/scan", HTTP_GET, [this]() { handleScan(); });
  server_.on("/status", HTTP_GET, [this]() { handleStatus(); });
  server_.on("/configure", HTTP_POST, [this]() { handleConfigure(); });
  server_.on("/generate_204", HTTP_GET, [this]() { handleNotFound(); });
  server_.on("/hotspot-detect.html", HTTP_GET, [this]() { handleNotFound(); });
  server_.on("/connecttest.txt", HTTP_GET, [this]() { handleNotFound(); });
  server_.onNotFound([this]() { handleNotFound(); });
  routesRegistered_ = true;
}

void WifiProvisioning::startPortal(const String &message) {
  if (portalActive_) {
    statusMessage_ = message;
    return;
  }
  lastPortalAttemptMs_ = millis();
  portalCloseAfterMs_ = 0;
  WiFi.mode(WIFI_AP_STA);
  if (!WiFi.softAPConfig(kPortalIp, kPortalIp, kPortalMask) ||
      !WiFi.softAP(GRAINTWIN_SETUP_AP_SSID, GRAINTWIN_SETUP_AP_PASSWORD)) {
    statusMessage_ = "Could not start the protected setup access point.";
    Serial.println(statusMessage_.c_str());
    return;
  }
  dnsServer_.start(kDnsPort, "*", kPortalIp);
  server_.begin();
  portalActive_ = true;
  statusMessage_ = message;
  Serial.printf("Provisioning portal active: SSID %s, IP %s\n",
                GRAINTWIN_SETUP_AP_SSID, kPortalIp.toString().c_str());
}

void WifiProvisioning::stopPortal() {
  if (!portalActive_) {
    return;
  }
  dnsServer_.stop();
  server_.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  portalActive_ = false;
  portalCloseAfterMs_ = 0;
}

void WifiProvisioning::startSavedConnection() {
  if (!savedCredentialsLoaded_) {
    return;
  }
  WiFi.mode(portalActive_ ? WIFI_AP_STA : WIFI_STA);
  WiFi.disconnect(false, false);
  if (savedPassword_.isEmpty()) {
    WiFi.begin(savedSsid_.c_str());
  } else {
    WiFi.begin(savedSsid_.c_str(), savedPassword_.c_str());
  }
  attemptStartedMs_ = millis();
  stationAttemptActive_ = true;
  statusMessage_ = "Connecting to saved Wi-Fi credentials.";
}

void WifiProvisioning::loop() {
  const uint32_t now = millis();
  checkManualReset(now);

  if (portalActive_) {
    dnsServer_.processNextRequest();
    server_.handleClient();
  }

  if (WiFi.status() == WL_CONNECTED) {
    if (candidateAttemptActive_ &&
        (WiFi.SSID() != candidateSsid_ ||
         now - attemptStartedMs_ < kMinimumCandidateConnectMs)) {
      if (now - attemptStartedMs_ >= GRAINTWIN_WIFI_CONNECT_TIMEOUT_MS) {
           const int wifiStatus = static_cast<int>(WiFi.status());
        WiFi.disconnect(false, false);
        candidateAttemptActive_ = false;
        stationAttemptActive_ = false;
        nextRetryMs_ = now + retryDelayMs();
           statusMessage_ = connectionFailureMessage(wifiStatus);
           Serial.printf("Wi-Fi setup failed (status=%d, reason=%u %s); saved credentials were kept.\n",
                         wifiStatus,
                         static_cast<unsigned int>(lastDisconnectReason_),
                         WiFi.disconnectReasonName(
                             static_cast<wifi_err_reason_t>(lastDisconnectReason_)));
      }
      return;
    }
    stationAttemptActive_ = false;
    consecutiveFailures_ = 0;
    if (candidateAttemptActive_) {
      if (saveCredentials()) {
        candidateAttemptActive_ = false;
        savedCredentialsLoaded_ = true;
        portalCloseAfterMs_ = now + kPortalSuccessGraceMs;
        statusMessage_ = "Wi-Fi settings saved and connected.";
        Serial.printf("Wi-Fi connected; IP: %s\n", WiFi.localIP().toString().c_str());
      } else {
        candidateAttemptActive_ = false;
        statusMessage_ = "Connected, but settings could not be saved. Check device storage.";
        Serial.println("Wi-Fi credential persistence failed.");
      }
    } else if (savedCredentialsLoaded_) {
      statusMessage_ = "Connected to Wi-Fi.";
      if (portalActive_ &&
          (portalCloseAfterMs_ == 0 ||
           static_cast<int32_t>(now - portalCloseAfterMs_) >= 0)) {
        stopPortal();
      }
    }
    return;
  }

  if (candidateAttemptActive_) {
    if (now - attemptStartedMs_ >= GRAINTWIN_WIFI_CONNECT_TIMEOUT_MS) {
      const int wifiStatus = static_cast<int>(WiFi.status());
      WiFi.disconnect(false, false);
      candidateAttemptActive_ = false;
      stationAttemptActive_ = false;
      nextRetryMs_ = now + retryDelayMs();
      statusMessage_ = connectionFailureMessage(wifiStatus);
      Serial.printf("Wi-Fi setup failed (status=%d, reason=%u %s); saved credentials were kept.\n",
                    wifiStatus,
                    static_cast<unsigned int>(lastDisconnectReason_),
                    WiFi.disconnectReasonName(
                        static_cast<wifi_err_reason_t>(lastDisconnectReason_)));
    }
    return;
  }

  if (stationAttemptActive_ &&
      now - attemptStartedMs_ >= GRAINTWIN_WIFI_CONNECT_TIMEOUT_MS) {
    WiFi.disconnect(false, false);
    stationAttemptActive_ = false;
    if (consecutiveFailures_ < 255) {
      ++consecutiveFailures_;
    }
    statusMessage_ = "Wi-Fi connection failed; retry scheduled.";
    Serial.println(statusMessage_.c_str());
    if (consecutiveFailures_ >= GRAINTWIN_RECOVERY_FAILURE_THRESHOLD) {
      startPortal("Wi-Fi unavailable. Recovery setup is ready.");
    }
    nextRetryMs_ = now + retryDelayMs();
  }

  if (!stationAttemptActive_ && savedCredentialsLoaded_ &&
      static_cast<int32_t>(now - nextRetryMs_) >= 0) {
    startSavedConnection();
  }

  if (!portalActive_ && !candidateAttemptActive_ &&
      (!savedCredentialsLoaded_ ||
       consecutiveFailures_ >= GRAINTWIN_RECOVERY_FAILURE_THRESHOLD) &&
      now - lastPortalAttemptMs_ >= kPortalRetryIntervalMs) {
    startPortal("Wi-Fi unavailable. Recovery setup is ready.");
  }
}

void WifiProvisioning::handleScan() {
  const int result = WiFi.scanComplete();
  if (!scanStarted_ || result == WIFI_SCAN_FAILED) {
    WiFi.scanDelete();
    WiFi.scanNetworks(true, false);
    scanStarted_ = true;
    server_.send(200, "application/json", "{\"status\":\"scanning\"}");
    return;
  }
  if (result == WIFI_SCAN_RUNNING) {
    server_.send(200, "application/json", "{\"status\":\"scanning\"}");
    return;
  }

  JsonDocument document;
  document["status"] = "done";
  JsonArray networks = document["networks"].to<JsonArray>();
  for (int i = 0; i < result; ++i) {
    const String name = WiFi.SSID(i);
    if (name.isEmpty()) {
      continue;
    }
    JsonObject network = networks.add<JsonObject>();
    network["ssid"] = name;
    network["rssi"] = WiFi.RSSI(i);
    network["open"] = WiFi.encryptionType(i) == WIFI_AUTH_OPEN;
  }
  String response;
  serializeJson(document, response);
  WiFi.scanDelete();
  scanStarted_ = false;
  server_.send(200, "application/json", response);
}

void WifiProvisioning::handleStatus() {
  JsonDocument document;
  document["device_id"] = deviceId_;
  document["connected"] = WiFi.status() == WL_CONNECTED;
  document["portal_active"] = portalActive_;
  document["ip"] = WiFi.status() == WL_CONNECTED
                       ? WiFi.localIP().toString()
                       : kPortalIp.toString();
  document["message"] = statusMessage_;
  String response;
  serializeJson(document, response);
  server_.send(200, "application/json", response);
}

void WifiProvisioning::handleConfigure() {
  const String ssid = server_.arg("ssid");
  const String password = server_.arg("wifi_password");
  const String url = server_.arg("backend_url").isEmpty()
                         ? backendUrl_
                         : server_.arg("backend_url");
  const String tokenInput = server_.arg("device_token");
  const String token = tokenInput.isEmpty() ? deviceToken_ : tokenInput;

  if (!validText(ssid, 32, false) ||
      (!password.isEmpty() && (password.length() < 8 || password.length() > 63)) ||
      !validBackendUrl(url) || !validText(token, 128, false)) {
    server_.send(400, "application/json",
                 "{\"message\":\"Check SSID, Wi-Fi password, backend URL, and device token.\"}");
    return;
  }

  candidateSsid_ = ssid;
  candidatePassword_ = password;
  candidateBackendUrl_ = url;
  candidateToken_ = token;
  lastDisconnectReason_ = 0;
  candidateAttemptActive_ = true;
  stationAttemptActive_ = true;
  attemptStartedMs_ = millis();
  WiFi.mode(WIFI_AP_STA);
  WiFi.disconnect(false, false);
  if (candidatePassword_.isEmpty()) {
    WiFi.begin(candidateSsid_.c_str());
  } else {
    WiFi.begin(candidateSsid_.c_str(), candidatePassword_.c_str());
  }
  statusMessage_ = "Trying the selected Wi-Fi network. This may take a few seconds.";
  server_.send(202, "application/json", "{\"message\":\"Trying Wi-Fi; this page will show the result.\"}");
}

void WifiProvisioning::handleNotFound() {
  server_.sendHeader("Location", "http://192.168.4.1/", true);
  server_.send(302, "text/plain", "Open GrainTwin setup at http://192.168.4.1/");
}

void WifiProvisioning::checkManualReset(uint32_t now) {
  if (digitalRead(GRAINTWIN_WIFI_RESET_PIN) != LOW) {
    resetPressedMs_ = 0;
    resetHandled_ = false;
    return;
  }
  if (resetPressedMs_ == 0) {
    resetPressedMs_ = now;
    return;
  }
  if (!resetHandled_ && now - resetPressedMs_ >= kResetHoldDurationMs) {
    resetHandled_ = true;
    clearSavedCredentials();
    WiFi.disconnect(false, false);
    savedCredentialsLoaded_ = false;
    stationAttemptActive_ = false;
    candidateAttemptActive_ = false;
    consecutiveFailures_ = 0;
    startPortal("Wi-Fi settings reset. Choose a network to reconnect.");
    Serial.println("Wi-Fi configuration reset; backend settings were preserved.");
  }
}

void WifiProvisioning::loadBackendSettings() {
  String url = preferences_.getString("backend_url", GRAINTWIN_DEFAULT_BACKEND_URL);
  if (url == "http://192.168.1.100:8000/api/v1/telemetry" ||
      url == "http://192.168.2.202:8000/api/v1/telemetry") {
    if (preferences_.putString("backend_url", GRAINTWIN_DEFAULT_BACKEND_URL) == 0) {
      Serial.println("Could not update the saved backend URL.");
    } else {
      url = GRAINTWIN_DEFAULT_BACKEND_URL;
      Serial.println("Updated saved backend URL to the current LAN default.");
    }
  }
  const String token = preferences_.getString("device_token", "");
  if (configMutex_ != nullptr) {
    xSemaphoreTake(configMutex_, portMAX_DELAY);
  }
  backendUrl_ = url;
  deviceToken_ = token;
  if (configMutex_ != nullptr) {
    xSemaphoreGive(configMutex_);
  }
}

bool WifiProvisioning::loadSavedCredentials() {
  const uint8_t slot = preferences_.getUChar("active", 255);
  if (slot > 1) {
    return false;
  }
  const String ssidKey = slot == 0 ? "ssid0" : "ssid1";
  const String passwordKey = slot == 0 ? "pass0" : "pass1";
  const String ssid = preferences_.getString(ssidKey.c_str(), "");
  const String password = preferences_.getString(passwordKey.c_str(), "");
  if (!validText(ssid, 32, false) ||
      (!password.isEmpty() && (password.length() < 8 || password.length() > 63))) {
    return false;
  }
  activeCredentialSlot_ = slot;
  savedSsid_ = ssid;
  savedPassword_ = password;
  return true;
}

bool WifiProvisioning::saveCredentials() {
  const uint8_t nextSlot = activeCredentialSlot_ == 0 ? 1 : 0;
  const String ssidKey = nextSlot == 0 ? "ssid0" : "ssid1";
  const String passwordKey = nextSlot == 0 ? "pass0" : "pass1";
  if (preferences_.putString(ssidKey.c_str(), candidateSsid_) == 0 ||
      preferences_.putString(passwordKey.c_str(), candidatePassword_) == 0 ||
      preferences_.putString("backend_url", candidateBackendUrl_) == 0 ||
      preferences_.putString("device_token", candidateToken_) == 0 ||
      preferences_.putUChar("active", nextSlot) == 0) {
    return false;
  }

  activeCredentialSlot_ = nextSlot;
  savedSsid_ = candidateSsid_;
  savedPassword_ = candidatePassword_;
  if (configMutex_ != nullptr) {
    xSemaphoreTake(configMutex_, portMAX_DELAY);
  }
  backendUrl_ = candidateBackendUrl_;
  deviceToken_ = candidateToken_;
  if (configMutex_ != nullptr) {
    xSemaphoreGive(configMutex_);
  }
  return true;
}

void WifiProvisioning::clearSavedCredentials() {
  preferences_.remove("ssid0");
  preferences_.remove("pass0");
  preferences_.remove("ssid1");
  preferences_.remove("pass1");
  preferences_.remove("active");
  activeCredentialSlot_ = 255;
  savedSsid_ = "";
  savedPassword_ = "";
}

bool WifiProvisioning::validBackendUrl(const String &url) const {
  if (url.length() > 192 || hasControlCharacters(url) ||
      url.indexOf(' ') >= 0 ||
      (!url.startsWith("http://") && !url.startsWith("https://")) ||
      !url.endsWith("/api/v1/telemetry")) {
    return false;
  }
  const int hostStart = url.indexOf("://") + 3;
  const int pathStart = url.indexOf('/', hostStart);
  if (hostStart <= 2 || pathStart <= hostStart) {
    return false;
  }
  const String authority = url.substring(hostStart, pathStart);
  return !authority.isEmpty() && !authority.startsWith(":") &&
         authority.indexOf('@') < 0 && authority.indexOf('\\') < 0 &&
         authority.indexOf('?') < 0;
}

bool WifiProvisioning::validText(const String &value, size_t maxLength,
                                 bool allowEmpty) const {
  return (allowEmpty || !value.isEmpty()) &&
         value.length() <= maxLength &&
         !hasControlCharacters(value);
}

String WifiProvisioning::connectionFailureMessage(int wifiStatus) const {
  const wifi_err_reason_t reason =
      static_cast<wifi_err_reason_t>(lastDisconnectReason_);
  const String detail =
      " (Wi-Fi status " + String(wifiStatus) + ", reason " +
      String(static_cast<unsigned int>(lastDisconnectReason_)) + " " +
      WiFi.disconnectReasonName(reason) + ").";
  if (wifiStatus == WL_IDLE_STATUS) {
    return "ESP32 reached the Wi-Fi router but did not receive an IP address (DHCP). "
           "Check that router DHCP is enabled, its address pool has free leases, "
           "and device access controls allow new clients." +
           detail;
  }
  switch (reason) {
    case WIFI_REASON_NO_AP_FOUND:
      return "Wi-Fi network not found. Check the SSID and use a 2.4 GHz network." + detail;
    case WIFI_REASON_NO_AP_FOUND_W_COMPATIBLE_SECURITY:
      return "Router security is not compatible. Enable WPA2-Personal for 2.4 GHz Wi-Fi." + detail;
    case WIFI_REASON_AUTH_FAIL:
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_HANDSHAKE_TIMEOUT:
      return "Wi-Fi authentication failed. Recheck the password and router security settings." + detail;
    case WIFI_REASON_ASSOC_FAIL:
    case WIFI_REASON_ASSOC_TOOMANY:
      return "Router refused the connection. Check its device limit and access controls." + detail;
    case WIFI_REASON_BEACON_TIMEOUT:
      return "Wi-Fi signal was lost during connection. Move the ESP32 closer to the router." + detail;
    default:
      return "Wi-Fi did not connect within 30 seconds" + detail +
             " Check the SSID, password, and 2.4 GHz router settings.";
  }
}

String WifiProvisioning::htmlEscape(const String &value) const {
  String escaped;
  escaped.reserve(value.length() + 8);
  for (size_t i = 0; i < value.length(); ++i) {
    switch (value[i]) {
      case '&':
        escaped += F("&amp;");
        break;
      case '"':
        escaped += F("&quot;");
        break;
      case '<':
        escaped += F("&lt;");
        break;
      case '>':
        escaped += F("&gt;");
        break;
      default:
        escaped += value[i];
    }
  }
  return escaped;
}

uint32_t WifiProvisioning::retryDelayMs() const {
  const uint8_t maxRetries = GRAINTWIN_MAX_WIFI_RETRIES == 0
                                 ? 1
                                 : GRAINTWIN_MAX_WIFI_RETRIES;
  const uint8_t exponent = consecutiveFailures_ > maxRetries
                               ? maxRetries
                               : consecutiveFailures_;
  uint32_t delayMs = kBaseRetryDelayMs << exponent;
  if (delayMs > kMaximumRetryDelayMs) {
    delayMs = kMaximumRetryDelayMs;
  }
  return delayMs;
}

bool WifiProvisioning::connected() const {
  return WiFi.status() == WL_CONNECTED;
}

String WifiProvisioning::backendUrl() {
  if (configMutex_ != nullptr) {
    xSemaphoreTake(configMutex_, portMAX_DELAY);
  }
  const String result = backendUrl_;
  if (configMutex_ != nullptr) {
    xSemaphoreGive(configMutex_);
  }
  return result;
}

String WifiProvisioning::deviceToken() {
  if (configMutex_ != nullptr) {
    xSemaphoreTake(configMutex_, portMAX_DELAY);
  }
  const String result = deviceToken_;
  if (configMutex_ != nullptr) {
    xSemaphoreGive(configMutex_);
  }
  return result;
}
