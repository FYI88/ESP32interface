# Smart Motor Guardian | Engineering handoff

**Deployment target** — One ESP32 and one operator PC on a trusted local network. The French dashboard runs on the PC. The ESP32 owns sensor acquisition, alarms and motor outputs. The Node process signs commands. Keep the server bound to loopback.

**Release status** — Bench prototype. The existing board previously reported successful Wi-Fi Start and Stop output transitions. A short run, a brownout and intermittent link timeouts were observed. The exact cause of the short run remains unresolved. The diagnostic firmware in this archive has not been verified on the physical board. No RPM feedback confirms shaft motion.

## Start here

1. Extract the archive and open a terminal in `SmartMotorGuardian`. Use Node.js 24 (tested with 24.22.3). No npm packages are required.
2. Run the offline checks and create the local pairing header.

   ```sh
   node test.cjs
   node init.cjs
   ```

3. Keep the motor and auxiliary actuator supplies disconnected. Configure the Arduino toolchain below and upload `GuardianWiFi/GuardianWiFi.ino` over USB. Use the generated header in the same folder.
4. Close Serial Monitor. Open `Setup.html` directly in desktop Chrome or Edge. Choose the board's USB port and enter the 2.4 GHz network details. The board stores them in Preferences. Record the IPv4 address from the displayed URL. If already provisioned, read the URL in Serial Monitor at 115200 baud after reset.
5. Start the server with the board's actual address. The address below is an example.

   ```sh
   node Dashboard.cjs 192.168.1.105
   ```

6. Open [the local dashboard](http://127.0.0.1:8765/wifi). Allow local network access if prompted. Confirm **ESP32 connecté**, **À l’arrêt** and fresh sensor readings. Expand **Diagnostic moteur**. Keep a single active dashboard tab. The page attempts to connect automatically. Opening index.html directly skips IP substitution and the signing service.

**Pairing and existing hardware.** Each fresh copy generates a different key. A new key requires a matching firmware upload. An existing board needs its original header transferred privately or an authorized reflash. Running init again preserves that header. Keep one protected working copy per device. Never commit Pairing.h, firmware binaries, credentials or build folders. Rebuild and reflash when rotating a key. Do not redistribute the old standalone .ino that embeds a key.

## Source map

| File | Responsibility |
| --- | --- |
| index.html | Modified UI, embedded assets, 3D view, simulation, connection logic, Wi-Fi controls and event history. Search for observeMotor, drawMotor, wifiStart and wifiStop. |
| Dashboard.cjs | Dependency-free HTTP server and command bridge. Replaces both __ESP32_IP__ tokens in memory. Serves /, /index.html and /wifi. |
| GuardianWiFi/GuardianWiFi.ino | Main loop, alarm logic, OLED, GPIO, Wi-Fi task, command verification, stop history and reset reporting. |
| init.cjs | Generates a local 32-byte random key encoded as 64 hex characters in GuardianWiFi/Pairing.h. |
| Setup.html | USB provisioning via Web Serial. Sends WIFI, SSID and password separated by tabs and terminated by LF. |
| test.cjs | Offline script parsing, button wiring and synthetic diagnostic checks. Does not contact hardware. |

## Arduino build

Use **ESP32 Dev Module** with Espressif's ESP32 core **3.3.12** and FQBN `esp32:esp32:esp32`. The original USB bridge was CP2102. Choose the detected port on the target machine. Install these libraries using Library Manager or Arduino CLI with the Espressif package index configured.

```sh
arduino-cli core install esp32:esp32@3.3.12
arduino-cli lib install "Adafruit SSD1306@2.5.18" "Adafruit GFX Library@2.0.1" "Adafruit BusIO@1.17.4" "Adafruit MPU6050@2.2.9" "Adafruit Unified Sensor@1.2.0" "OneWire@2.3.8" "DallasTemperature@4.1.0"
arduino-cli compile --fqbn esp32:esp32:esp32 GuardianWiFi
```

Use Arduino IDE Upload or select the port using `arduino-cli board list` before running `arduino-cli upload -p PORT --fqbn esp32:esp32:esp32 GuardianWiFi`. Replace PORT with the actual port. If auto-reset fails, hold BOOT during Connecting and release when writing begins. Keep the USB cable attached until verification completes.

| Function | GPIO |
| --- | --- |
| I²C SDA / SCL for MPU6050 and SSD1306 | 21 / 22 |
| DS18B20 data | 4 |
| Auxiliary vibration module | 27 |
| Green / yellow / red LEDs | 25 / 18 / 19 |
| Active-low buzzer | 26 |
| Start-stop / mute buttons | 32 / 33 |
| BTS7960 RPWM / LPWM | 13 / 14 |
| BTS7960 R_EN / L_EN | 5 / 23 |

The sketch initializes the 128×64 OLED at 0x3C before networking. A failed display initialization stalls setup. The MPU6050 and valid temperature readings are required for remote start. The same motorStart function drives the main output at full duty and enables the auxiliary vibration module. That module may affect vibration measurements. Verify the wiring and the physical power arrangement independently.

## Control and diagnostic behavior

- The browser polls the ESP32's HTTP /telemetry endpoint roughly once per second. Temperature is in °C and vibration in g. The current sketch supplies no measured RPM, voltage or current. The USB smg/1 help in the original UI describes a separate protocol. This firmware uses USB for provisioning and logs.
- The PC accepts POST /motor/{code} from its exact loopback origin with an X-Guardian tab ID. It obtains a fresh /nonce from the ESP32 and signs the command for POST /motor using HMAC-SHA256. Only the initiating tab may send keepalives. The device returns signed acceptance, running, remote and ready flags. Acceptance precedes execution. Verify subsequent status.
- P polls, S requests start, H maintains the remote run, X stops manually, B indicates a hidden or closed tab, L indicates lost dashboard telemetry and F indicates command failure. The last four are stop requests. The browser attempts a keepalive every 650 ms. The controller stops remote operation after a 3 s heartbeat gap or on Wi-Fi loss. A failed browser request can cause an earlier stop.
- Démarrer followed by Confirmer starts at full power. Arrêter requests stop. The confirmation window is four seconds with a 700 ms guard. A local button start is independent of browser heartbeats. Warning thresholds of 37 °C or 0.10 g inhibit and stop remote operation. The critical thresholds are 45 °C or 0.16 g. Critical conditions and invalid temperature trigger motorStop. Preserve these checks until the hardware team validates them.
- The device returns boot, reset, uptime and stops. Its four most recent completed output runs are in RAM. A reboot clears them. The browser retains up to 40 records in local storage, stamped at reception. Use ms for output duration and gap for heartbeat age in milliseconds. A reset may interrupt a run before a stop record is written. A power-on report alone cannot establish why power was lost.
- /state contains the last browser-reported text and can be stale. A displayed stop request is distinct from a device-confirmed output transition. A Wi-Fi disconnect cannot establish physical motor state.

## Deployment and acceptance checklist

1. Keep actuators isolated. Verify firmware boot, sensor plausibility, paired status and the physical stop mechanism. Check telemetry after a reset and confirm that the boot identifier changes.
2. With actuator power still isolated, validate manual stop, tab hiding, lost keepalives, alarms and reset reporting. Compare the ESP32 serial log with the dashboard. Record observed voltage during startup and investigate the earlier brownout before powered tests.
3. Require a guarded bench, a physical emergency disconnect and hardware review before powered testing. The network controls are not a safety-rated emergency stop. Do not rely on the browser to prevent unexpected motion.
4. Reserve an address for the ESP32 or restart Node with its new address after DHCP changes. Stop the server with Ctrl+C only after stopping and isolating the equipment. If port 8765 is occupied, identify the existing instance first. The firmware and bridge both pin the origin.
5. Keep the demo local. HTTP telemetry is unauthenticated and unencrypted. The pairing key lives in the device image and on the host. Origin checks are not operator authentication. Before any shared or Internet deployment, review access controls, transport security, key handling, concurrent clients, audit logging and independent hardware interlocks. Do not publish the entire project directory on a web server. Review embedded asset licenses before redistributing publicly.

**Recommended next work** — Capture the first real stop record and reset cause, correlate them with supply measurements, and test the auxiliary vibration module separately. Add measured shaft speed if the application needs proof of rotation. Preserve the previous approved firmware and key privately for rollback.

