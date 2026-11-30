# GrainTwin ESP32-S3 wiring reference

This pin map matches `src/main.cpp` and the supplied GrainTwin circuit.

| Function / component | ESP32-S3 pin | Wiring |
|---|---:|---|
| MQ-135 analog output | GPIO4 | `AO` through a 10 kΩ / 10 kΩ divider to GPIO4. Leave `DO` unconnected. |
| MQ-7 analog output | GPIO5 | `AO`/`Aout` through a 10 kΩ / 10 kΩ divider to GPIO5. Leave `DO` unconnected. |
| DS18B20 data | GPIO6 | Data line to GPIO6; 4.7 kΩ pull-up from data to 3.3 V. Power probe from 3.3 V and common GND. |
| SHT41 SDA | GPIO8 | I²C data; power breakout from 3.3 V and common GND. |
| SHT41 SCL | GPIO9 | I²C clock. |
| Relay IN1 / 12 V fan | GPIO18 | 3.3 V compatible relay input. Fan's separate 12 V supply switches through relay COM/NO. |
| Relay IN2 / 5 V COB light | GPIO17 | 3.3 V compatible relay input. Light supply switches through relay COM/NO. |
| Red alert LED | GPIO16 | GPIO → 330 Ω resistor → LED → GND. |
| Yellow warning LED | GPIO3 | GPIO → 330 Ω resistor → LED → GND. |
| Green normal LED | GPIO2 | GPIO → 330 Ω resistor → LED → GND. |
| 5 V buzzer control | GPIO1 | GPIO is a control signal only; use a transistor/MOSFET driver for a 5 V buzzer. |
| Wi-Fi reset | GPIO0 / BOOT button | Hold the DevKitC-1 BOOT button for 5 seconds while firmware is running to clear Wi-Fi credentials and reopen setup. The pin can be changed with `GRAINTWIN_WIFI_RESET_PIN`; no sensor or actuator pin is reassigned. |

## Signal conditioning and supply rules

- Do not connect a 5 V MQ sensor analog output directly to an ESP32-S3 pin. For
  each divider, connect sensor AO to the first 10 kΩ resistor, join the two
  resistors at the GPIO tap, and connect the second 10 kΩ resistor from that
  tap to common GND. A 0–5 V input then becomes approximately 0–2.5 V.
- MQ sensor modules, relay inputs, and other externally powered circuits must
  share a logic reference with ESP32 GND unless the circuit is intentionally
  galvanically isolated. Confirm the MQ module AO maximum at its supply voltage.
- Put the DS18B20 4.7 kΩ pull-up between 3.3 V and the data line. Waterproof
  probe wire colors are not universal; identify VDD, GND, and data from the
  probe documentation.
- Keep the fan's 12 V supply and the COB light supply on the switched load side
  of their relays. Check relay contact voltage/current ratings and use COM/NO
  for normally-off loads. Match relay module VCC/JD-VCC wiring to its schematic;
  powering both from 5 V does not by itself guarantee opto-isolation.
- Do not power a 5 V buzzer from GPIO1. For a bare buzzer, use an NPN transistor
  or logic-level MOSFET driver with a suitable base/gate resistor and the buzzer
  on its 5 V rail. Add a flyback diode for an inductive buzzer. A buzzer module
  may connect directly only if its input is explicitly 3.3 V logic compatible.
- Verify every module's input threshold and current requirements before wiring.
  ESP32 GPIOs are 3.3 V logic and are not 5 V tolerant.

The firmware reads both MQ channels as 12-bit ADC values. Those values are raw
sensor readings, not calibrated gas concentration measurements.
