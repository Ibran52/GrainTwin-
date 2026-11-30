#pragma once

#include <Arduino.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <WebServer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

class WifiProvisioning {
 public:
  WifiProvisioning();
  void begin(const char *deviceId);
  void loop();

  bool connected() const;
  String backendUrl();
  String deviceToken();

 private:
  void registerRoutes();
  void startPortal(const String &message);
  void stopPortal();
  void startSavedConnection();
  void handleScan();
  void handleStatus();
  void handleConfigure();
  void handleNotFound();
  void checkManualReset(uint32_t now);
  void loadBackendSettings();
  bool loadSavedCredentials();
  bool saveCredentials();
  void clearSavedCredentials();
  bool validBackendUrl(const String &url) const;
  bool validText(const String &value, size_t maxLength, bool allowEmpty) const;
  String connectionFailureMessage(int wifiStatus) const;
  String htmlEscape(const String &value) const;
  uint32_t retryDelayMs() const;

  WebServer server_;
  DNSServer dnsServer_;
  Preferences preferences_;
  SemaphoreHandle_t configMutex_;

  String deviceId_;
  String backendUrl_;
  String deviceToken_;
  String savedSsid_;
  String savedPassword_;
  String candidateSsid_;
  String candidatePassword_;
  String candidateBackendUrl_;
  String candidateToken_;
  String statusMessage_;

  uint32_t attemptStartedMs_;
  uint32_t nextRetryMs_;
  uint32_t resetPressedMs_;
  uint32_t lastPortalAttemptMs_;
  uint32_t portalCloseAfterMs_;
  uint8_t consecutiveFailures_;
  uint8_t activeCredentialSlot_;
  volatile uint16_t lastDisconnectReason_;
  bool portalActive_;
  bool routesRegistered_;
  bool savedCredentialsLoaded_;
  bool stationAttemptActive_;
  bool candidateAttemptActive_;
  bool scanStarted_;
  bool resetHandled_;
};
