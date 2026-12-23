# Smart Motor Guardian

## Version actuelle — GuardianWiFi

**Démo : <https://gsea2f.vercel.app> · Guide matériel actuel : [HANDOFF.md](HANDOFF.md)**

La vue initiale affiche uniquement **température et vibrations**, avec leurs courbes.
Le bouton **Grafana** affiche ces deux mesures uniquement ; le bouton d’agrandissement
permet d’étendre le panneau et de choisir la durée des courbes.
**Démarrer / Arrêter**, la connexion **ESP32**, le journal et la configuration
restent disponibles. En démo, les boutons commandent seulement la simulation.

Ouvrez **Paramètres** pour ajouter la vitesse, la tension, le courant, les graphiques /
Grafana ou les réglages de vitesse avancés. Les choix restent dans ce navigateur ;
**Rétablir la vue simple** rétablit température et vibrations avec leurs graphiques.
Les mesures optionnelles restent numériques ; Grafana est réservé à température et vibrations.
Une option d’affichage n’ajoute pas de capteur :
le firmware GuardianWiFi ne fournit ni RPM mesuré, ni tension, ni courant.

### Utilisation locale du nouveau firmware

1. Installez Node.js 24 et lancez `node test.cjs`.
2. Suivez [HANDOFF.md](HANDOFF.md) pour le câblage, l’appairage et le téléversement.
3. Sur le PC opérateur : `node Dashboard.cjs <adresse-IPv4-ESP32>`.
4. Ouvrez `http://127.0.0.1:8765/wifi` dans Chrome ou Edge.

**Sécurité : prototype de banc.** Le démarrage Wi-Fi demande confirmation et fonctionne
à pleine puissance ; aucun réglage de vitesse n’est prévu dans ce firmware. Gardez les
protections, les arrêts sur défaut et le dispositif d’arrêt physique. N’exposez jamais
le serveur local ni `GuardianWiFi/Pairing.h` sur Internet. N’utilisez pas la démo comme
arrêt d’urgence. Aucun nouvel essai sur matériel réel n’est validé par cette mise à jour.

### Publication et vérification

- `node test.cjs` : diagnostics et préférences d’affichage hors ligne.
- `node browser-test.cjs` avec Playwright installé : tests du navigateur sans matériel.
- `node build.cjs` : copie uniquement `index.html` vers `public/` pour Vercel.
- `vercel.json` publie exclusivement `public/`, pas le firmware, le serveur local ou les clés.
- La page publique démarre en simulation, sans connexion automatique à une adresse locale.
- La commande USB historique `smg/1` reste soumise à son autorisation et à ses vérifications ;
  la consigne avancée est disponible dans Paramètres, pas dans la barre principale.

---

## Documentation historique de l’interface précédente

**Les sections ci-dessous décrivent l’ancienne configuration multi-capteurs et l’ancien
firmware. Leurs broches, seuils et instructions ne s’appliquent pas à GuardianWiFi :
utilisez [HANDOFF.md](HANDOFF.md), qui fait foi pour la version actuelle.**

[![Démo en ligne](https://img.shields.io/badge/d%C3%A9mo-gsea2f.vercel.app-ffa62b?logo=vercel&logoColor=1a1a1a)](https://gsea2f.vercel.app)
[![Stars](https://img.shields.io/github/stars/FYI88/ESP32interface?label=stars&color=42e3a4)](https://github.com/FYI88/ESP32interface/stargazers)
[![Dernier commit](https://img.shields.io/github/last-commit/FYI88/ESP32interface?label=dernier%20commit&color=69c8ff)](https://github.com/FYI88/ESP32interface/commits/main)
![Dépendances](https://img.shields.io/badge/d%C3%A9pendances-0-42e3a4)
![Build](https://img.shields.io/badge/build-aucun-69c8ff)
![Fichier](https://img.shields.io/badge/interface-1%20fichier-9eb0ff)
![Cible](https://img.shields.io/badge/cible-ESP32%20%C2%B7%20LittleFS-e7352c)
![3D](https://img.shields.io/badge/3D-WebGL%202-9eb0ff)

Supervision temps réel du banc **Smart Motor Guardian** : motoréducteur **ZGB37RG 12 V
(300 tr/min)** piloté par un **ESP32 DevKit V1** via un pont en H **BTS7960**, instrumenté
par MPU6050, DS18B20, INA226 et TCRT5000, avec écran OLED SSD1306, trois voyants et un
buzzer.

L'interface tient dans **un seul fichier `index.html`** : laboratoire 3D du banc, télémétrie,
journal des événements et nomenclature. HTML / CSS / JavaScript natifs, Three.js embarqué
dans la page, polices et icônes en `data:` — **aucune requête réseau, aucun build**. Le
fichier se dépose tel quel dans le LittleFS de l'ESP32 et s'ouvre aussi par double-clic.

**Démo en ligne : <https://gsea2f.vercel.app>**

![Laboratoire 3D et télémétrie](docs/apercu-banc.webp)

| Télémétrie — disposition Grafana | Essai 3 — poche chaude, état Critique |
| --- | --- |
| ![Grafana](docs/apercu-grafana.webp) | ![Critique](docs/apercu-critical.webp) |

Vue mobile (390 px) :

<img src="docs/apercu-mobile.webp" alt="Vue mobile du laboratoire 3D" width="300">

---

## 1. Aperçu

Trois états, hérités du cahier des charges :

| État | Signification | Sorties locales |
| --- | --- | --- |
| **Normal** | Tout est dans les limites | LED verte · aucune alarme |
| **Alerte** | Un seuil d'alerte est franchi | LED ambre · bip court |
| **Critique** | Un seuil critique est franchi | LED rouge · buzzer continu · défaut mémorisé |

Le moteur n'est pas seulement mesuré : il est **représenté**. La scène 3D est un jumeau
numérique du banc — disque qui tourne à la vitesse mesurée, écran OLED texturé avec les
mêmes valeurs, masse de lestage ou poche chauffante pendant les essais, voyants et
signalisation.

Cinq grandeurs sont suivies : **vitesse**, **tension**, **courant**, **température** et
**vibrations**, chacune avec sa courbe. La fenêtre par défaut couvre 60 secondes ; dans la
disposition Grafana avec graphiques agrandis, un sélecteur choisit **1 min**, **5 min**,
**15 min** ou **1 h**.

## 2. Démarrage rapide

| Mode | Comment | Ce que vous voyez |
| --- | --- | --- |
| **Simulation** | ouvrir `index.html` | banc animé, 60 s d'historique, les trois essais |
| **Serveur local** | `python -m http.server 8080` puis `http://localhost:8080/` | idem, avec Web Serial disponible |
| **ESP32 (point d'accès)** | rejoindre le Wi-Fi `SmartMotor`, ouvrir `http://192.168.4.1` | la page servie par le banc |
| **ESP32 (USB série)** | bouton **ESP32** → *USB série*, 115200 bauds | une ligne JSON par mesure |
| **ESP32 (Wi-Fi / HTTP)** | bouton **ESP32** → *Wi-Fi / HTTP*, URL du point (ex. `http://192.168.4.1/data`) | sondage JSON à 1 Hz |

Le dialogue **Connexion ESP32** documente lui-même le format attendu et le protocole de
commande optionnel.

> [!NOTE]
> **USB série (Web Serial)** demande Chrome ou Edge sur ordinateur, et une page servie en
> HTTPS ou en `localhost`. C'est la liaison qui fonctionne aussi depuis la démo Vercel.
>
> **Wi-Fi / HTTP** ne peut pas interroger `http://192.168.4.1` depuis une page servie en
> HTTPS : le navigateur bloque le contenu mixte. Ouvrez la page du banc (servie par
> l'ESP32) pour cette liaison.

En mode ESP32, rien n'est inventé : pas d'historique fabriqué, pas d'essai simulé (ils se
font sur le banc physique). L'état affiché est celui transmis par le firmware, le bandeau
indique la liaison (`ESP32 · USB série` ou `ESP32 · Wi-Fi`) et la reconnexion est
automatique.

## 3. L'interface

Une seule scène, quatre zones :

| Zone | Contenu |
| --- | --- |
| **Bandeau** | Nom, fiche **ZGB37RG**, état (Normal / Alerte / Critique), liaison · **Journal**, **Nomenclature**, **ESP32** |
| **Scène 3D** | Banc complet, orbite à la souris ou au doigt, molette pour zoomer, clic sur une pièce → fiche d'inspection ; colonne caméra (recentrer, zoom, rotation automatique, repères, plein écran) |
| **Télémétrie** | Cinq cartes avec valeur, seuils et sparkline 60 s ; le bouton **Grafana** déplie les jauges à seuils et les courbes détaillées, et **agrandir** (icône à côté) élargit le panneau jusqu'à 820 px et affiche le choix de durée des courbes (1 min à 1 h) |
| **Barre du bas** | **Essai** (Normal / Déséquilibre / Poche chaude), **Vitesse simulée** (0–300 tr/min), **Plateau** (Studio / Paillasse), **Disposition** (Compact / Grafana / Immersif) |

Deux boutons de la barre du bas changent le décor sans toucher aux mesures : **Paillasse**
(plan de travail) ou **Studio** (fond neutre). La disposition **Immersif** masque les
panneaux ; le bouton flottant ou `Échap` les rétablit.

Les fenêtres gardent leur en-tête fixe et défilent à l'intérieur ; un clic sur le fond les
ferme, comme il referme la fiche d'inspection ouverte sur la scène.

Le **Journal** conserve les 250 derniers événements dans `localStorage` : alertes de seuil,
essais, connexion, trames reçues ou messages envoyés par le firmware. Filtre par niveau
(Informations / Alertes / Erreurs) et **export CSV**. Un panneau **Archives des sessions**
enregistre en plus, dans IndexedDB (`smg-session-archive`), chaque session avec ses
événements et ses mesures à 1 Hz ; il permet de choisir une session, d'exporter son
**Journal CSV** ou ses **Mesures CSV** (séparateur `;`, horodatage ISO) et de demander un
stockage persistant. Les archives restent locales au navigateur : pensez à exporter.
**Nomenclature** liste le matériel du banc avec la légende « Configuration du banc » et
les repères `+` (23 références retenues sur 39) ; chaque ligne ouvre la fiche 3D
correspondante.

Accessibilité : navigation clavier complète, focus visible, `Échap` pour fermer panneaux et
dialogues, contrastes AA, animations coupées avec `prefers-reduced-motion`. Sans WebGL 2,
la scène est remplacée par un message et la télémétrie reste pleinement utilisable. Les
graphiques ASCII décoratifs du Journal et de la Nomenclature sont `aria-hidden`,
purement visuels et figés avec `prefers-reduced-motion`.

## 4. Du capteur à l'écran

L'ESP32 crée son propre réseau Wi-Fi et sert lui-même la page : aucun routeur, aucun accès
Internet, aucune dépendance à un service extérieur.

```mermaid
flowchart TB
  HOST["Téléphone / ordinateur<br/>navigateur"]
  ESP["ESP32 DevKit V1<br/>point d'accès Wi-Fi<br/>serveur Web + seuils"]
  HOST <-->|"Wi-Fi « SmartMotor »<br/>page + JSON, ou USB série"| ESP

  subgraph ENTREES["Entrées — capteurs"]
    M1["MPU6050<br/>vibration · I²C"]
    M2["INA226<br/>courant · tension · I²C"]
    M3["DS18B20<br/>température · GPIO 4"]
    M4["TCRT5000<br/>vitesse · GPIO 27"]
  end

  subgraph SORTIES["Sorties"]
    O1["LED verte / ambre / rouge<br/>GPIO 25 / 26 / 14"]
    O2["Buzzer<br/>GPIO 13"]
    O3["OLED SSD1306<br/>I²C"]
    O4["BTS7960 IBT-2<br/>PWM GPIO 32"]
  end

  M1 --> ESP
  M2 --> ESP
  M3 --> ESP
  M4 --> ESP
  ESP --> O1
  ESP --> O2
  ESP --> O3
  ESP --> O4
  O4 --> MOT["ZGB37RG 12 V<br/>300 tr/min"]
  ALIM["Alimentation 12 V 5 A<br/>fusible 5 A"] --> MOT
  ALIM --> BUCK["LM2596 → 5 V"] --> ESP
```

### La boucle, une fois par seconde

```mermaid
sequenceDiagram
  autonumber
  participant N as Navigateur
  participant E as ESP32
  participant C as Capteurs
  participant S as Sorties

  N->>E: GET / (une seule fois)
  E-->>N: index.html
  N->>E: Connexion USB série ou Wi-Fi / HTTP
  loop toutes les secondes
    E->>C: lecture
    C-->>E: °C · g · A · V · tr/min
    E->>E: seuils → status
    E->>S: LED, OLED, buzzer
    E-->>N: trame JSON (ligne série ou GET /data)
    N->>N: jauges, courbes, 3D, journal
  end
```

## 5. Câblage

Tout se câble **hors tension**. Toutes les masses (GND) doivent être communes : borne
moins de l'alimentation 12 V, ESP32, LM2596 et IBT-2.

### Côté 12 V

| Du | Vers |
| --- | --- |
| +12 V alimentation | porte-fusible 5 A, puis INA226 `VIN+` |
| INA226 `VIN−` | IBT-2 `B+` |
| INA226 `VBS` (si la carte en dispose) | INA226 `VIN−` |
| −12 V alimentation | IBT-2 `B−`, LM2596 `IN−` |
| sortie du fusible (12 V) | LM2596 `IN+` |
| IBT-2 `M+` et `M−` | le moteur |

> **Régler le buck avant tout.** Alimenter le seul LM2596, tourner la vis avec un
> multimètre sur sa sortie jusqu'à lire **5,0 V**, et seulement ensuite brancher l'ESP32.

### Côté 5 V

| Du | Vers |
| --- | --- |
| LM2596 `OUT+` | ESP32 `VIN`, IBT-2 `VCC`, `R_EN` et `L_EN` |
| LM2596 `OUT−` | ESP32 `GND` |

### Capteurs et sorties

| Élément | Broche | ESP32 |
| --- | --- | --- |
| MPU6050, INA226, OLED | `VCC` | `3V3` |
| MPU6050, INA226, OLED | `GND` | `GND` |
| MPU6050, INA226, OLED | `SDA` | GPIO 21 |
| MPU6050, INA226, OLED | `SCL` | GPIO 22 |
| DS18B20 | rouge | `3V3` |
| DS18B20 | noir | `GND` |
| DS18B20 | data | GPIO 4 |
| DS18B20 | 4,7 kΩ | entre data et `3V3` |
| TCRT5000 | `VCC` | `3V3` |
| TCRT5000 | `GND` | `GND` |
| TCRT5000 | `DO` | GPIO 27 |
| LED verte | 330 Ω puis LED vers `GND` | GPIO 25 |
| LED ambre | 330 Ω puis LED vers `GND` | GPIO 26 |
| LED rouge | 330 Ω puis LED vers `GND` | GPIO 14 |
| Buzzer | `I/O` | GPIO 13 |
| IBT-2 | `RPWM` | GPIO 32 |
| IBT-2 | `LPWM` | `GND` |

### Brochage récapitulatif

| GPIO | Usage |
| --- | --- |
| 4 | DS18B20 (1-Wire, 4,7 kΩ vers 3V3) |
| 13 | Buzzer |
| 14 | LED rouge (Critique) |
| 21 / 22 | I²C : MPU6050, INA226, OLED |
| 25 / 26 | LED verte (Normal) / LED ambre (Alerte) |
| 27 | TCRT5000 (impulsion par tour) |
| 32 | IBT-2 `RPWM` (PWM 20 kHz) |

Remarques de montage :

- Pour les LED, 330 Ω convient. La nomenclature ne prévoit que du 4,7 kΩ : cela fonctionne,
  mais l'éclairage est faible.
- Coller le MPU6050 sur le corps du moteur et le DS18B20 contre la carcasse métallique.
  Poser le marqueur réfléchissant sur le disque, face au TCRT5000.
- Pour piloter les deux sens, `LPWM` peut passer sur GPIO 33 ; ici le banc ne tourne que
  dans un sens, `LPWM` reste à `GND`.

> [!WARNING]
> **Le moteur démarre à pleine vitesse dès la mise sous tension.** Pour les premiers
> essais, débrancher l'IBT-2 et le moteur, et alimenter l'ESP32 par USB seulement.
> Ne jamais brancher l'USB et le 5 V du LM2596 en même temps ; lors du téléversement,
> couper le 12 V.

## 6. Firmware ESP32

### Installer l'environnement

1. Installer **Arduino IDE 2** depuis arduino.cc.
2. *File → Preferences*, champ **Additional boards manager URLs** :
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`.
3. *Tools → Board → Boards Manager*, chercher `esp32`, installer **esp32 by Espressif Systems**.
4. *Tools → Manage Libraries*, installer `OneWire`, `DallasTemperature` et
   `Adafruit SSD1306` (accepter « Install all » pour les bibliothèques annexes).
5. Décompresser `smg_esp32.zip` en gardant le dossier nommé `smg_esp32` : l'IDE exige que
   le dossier porte le nom du `.ino`.

### Téléverser

1. Brancher l'ESP32 en USB, **12 V coupé**.
2. *File → Open* → `smg_esp32/smg_esp32.ino`.
3. *Tools → Board → esp32 → **ESP32 Dev Module***.
4. *Tools → Port* → le nouveau port COM (installer le pilote CP210x ou CH340 s'il est absent).
5. Cliquer sur **Upload**. Si `Connecting......` stagne, maintenir le bouton **BOOT**.
6. Ouvrir le moniteur série à **115200 bauds** : une ligne par seconde avec température,
   vibration, courant, tension, vitesse et état.

### Voir la page

1. Sur le téléphone, rejoindre le Wi-Fi **`SmartMotor`**, mot de passe **`12345678`**.
   L'appareil peut annoncer « pas d'Internet » : rester connecté.
2. Ouvrir `http://192.168.4.1`. La page se charge depuis le LittleFS de l'ESP32.
3. Dans le bandeau, ouvrir **ESP32** et choisir la liaison : **Wi-Fi / HTTP** vers
   `http://192.168.4.1/data`, ou **USB série** à 115200 bauds sur l'ordinateur.
4. Pour contrôler les données brutes : `http://192.168.4.1/data` renvoie une ligne JSON.

> [!IMPORTANT]
> La page pèse ~1,55 Mo : le schéma de partitions par défaut (1,5 Mo de SPIFFS) est trop
> juste. Choisir une table avec **au moins 2 Mo** de LittleFS, ou servir la page depuis le
> dépôt et se connecter en **USB série**.

### Contrat JSON

```json
{ "rpm": 296, "vol": 12.05, "cur": 0.82, "temp": 41.6, "vib": 0.13, "status": "normal" }
```

| Grandeur | Champs acceptés |
| --- | --- |
| Vitesse | `rpm` · `speed_rpm` · `speed` |
| Tension | `vol` · `voltage` · `voltage_v` |
| Courant | `cur` · `current` · `current_a` |
| Température | `temp` · `temperature` · `temp_c` · `temperature_c` |
| Vibrations | `vib` · `vibration` · `vibration_g` |

- Une trame peut être **partielle** : un champ absent conserve la valeur précédente.
- `status` (facultatif) fixe l'état du bandeau : `normal`/`ok`/`info`, `warning`/`warn`/`alerte`,
  `critical`/`critique`/`error`.
- Un **événement** peut être envoyé seul ou avec les mesures :
  `{"event": "Moteur prêt", "level": "info"}` — il rejoint le journal.
- En USB, une **ligne JSON par mesure** ; en HTTP, un objet par réponse à `GET /data`.
- Depuis la démo hébergée (autre origine), ajouter l'en-tête CORS au serveur :

```cpp
server.on("/data", HTTP_GET, [](AsyncWebServerRequest *r) {
  String j = "{\"rpm\":" + String(rpm) +
             ",\"vol\":" + String(ina.getBusVoltage(), 3) +
             ",\"cur\":" + String(ina.getCurrent(), 3) +
             ",\"temp\":" + String(readDS18B20(), 2) +
             ",\"vib\":" + String(readVibration(), 3) + "}";
  r->send(200, "application/json", j);
});
DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
```

### Commande moteur (facultatif) — protocole `smg/1`

L'interface est en **lecture seule** par défaut. Dans le dialogue de connexion, la section
**Autorisation de commande USB** demande deux validations pour la session en cours : la
case « Banc et protections validés par le responsable technique » et la **vitesse maximale
vérifiée** (plafond de consigne). L'autorisation est oubliée à la déconnexion et n'existe
qu'en **USB série** ; **Wi-Fi / HTTP reste en lecture seule**.

Le firmware doit transmettre la vitesse, `status=normal` et les champs de sécurité dans
chaque mesure :

```json
{"rpm":0,"status":"normal","control":{"protocol":"smg/1","enabled":true,"running":false,"max_rpm":30,"target_rpm":0,"interlock_ok":true,"fault":false,"watchdog_enabled":true}}
```

Les actions partent en JSON par ligne sur l'USB uniquement :

```json
{"protocol":"smg/1","id":"…","action":"start","rpm":10}
```

`start`, `set_speed` et `stop` (le curseur seul n'envoie rien ; `start` et `set_speed`
demandent une confirmation). La trame suivante doit renvoyer dans `control` les champs
`ack` (l'`id` reçu), `accepted` (booléen) et l'état actualisé. Sans confirmation sous 5 s,
vérifier le banc avant de se reconnecter. L'interface révoque l'autorisation dès que
`interlock_ok` n'est plus `true`, que `fault` est vrai, que `watchdog_enabled` n'est plus
`true`, que `enabled` est faux, que `target_rpm` dépasse le plafond, que `status` n'est
plus normal ou que la trame ou l'état de sécurité est périmé (3,5 s) ; seule l'action
**Arrêter** reste alors disponible. **Déconnecter n'arrête pas le moteur** et le bouton
Arrêter ne remplace pas l'arrêt d'urgence physique.

> Le guide d'origine, avec ses diagrammes UML de déploiement, de séquence et d'états, est
> conservé tel quel dans [`docs/guide-esp32.en.html`](docs/guide-esp32.en.html) (anglais).

## 7. Seuils et logique

| Grandeur | Capteur | Alerte | Critique |
| --- | --- | --- | --- |
| Vitesse | TCRT5000 | ± 10 % de la consigne | ± 20 % de la consigne |
| Température | DS18B20 | ≥ 50 °C | ≥ 65 °C |
| Vibrations | MPU6050 | ≥ 0,35 g | ≥ 0,70 g |
| Courant | INA226 | ≥ 1,2 A | ≥ 2,0 A |
| Tension | INA226 | ≤ 11 V · ≥ 13 V | ≤ 10 V · ≥ 14 V |

En simulation, ces seuils sont appliqués par la page (la vitesse se juge par rapport à la
consigne, par défaut 30 tr/min). En mode ESP32, **le firmware fait foi** : c'est son champ
`status` qui pilote le bandeau, le journal et la couleur de la scène.

> [!IMPORTANT]
> Les seuils de vibration (0,35 g / 0,70 g) sont des valeurs **choisies pour la
> simulation**, pas des valeurs mesurées sur ce moteur. Lancer l'essai 1, relever la
> vibration réelle, puis ajuster ces deux valeurs dans le sketch et dans la page.

## 8. Essais de validation

| Essai | Effet sur le banc 3D | Résultat attendu |
| --- | --- | --- |
| 1 · Normal | — | valeurs nominales, état **Normal** |
| 2 · Déséquilibre | masse de lestage sur le disque, régime qui décroche | ~27 tr/min, ~1,3 A, vibrations ~0,8 g → **Critique** |
| 3 · Poche chaude | poche chauffante sur la carcasse | ≥ 65 °C en une dizaine de secondes → **Critique** |

Ces essais n'existent qu'en simulation. En mode ESP32, ils se déroulent sur le banc physique
et la page se contente de constater.

## 9. Matériel du banc

| Rôle | Élément | Repère |
| --- | --- | --- |
| Cerveau | ESP32 DevKit V1 | Wi-Fi, HTTP, seuils |
| Température | DS18B20 étanche | 1-Wire, GPIO 4 |
| Vibration | MPU6050 (GY-521) | I²C, 0x68 |
| Courant / tension | INA226 + shunt 0,01 Ω | I²C, 0x40 |
| Vitesse | TCRT5000 + marqueur réfléchissant | GPIO 27 |
| Affichage local | OLED 0,96″ SSD1306 | I²C, 0x3C |
| Signalisation | 3 LED + buzzer actif | GPIO 25 / 26 / 14 / 13 |
| Puissance | Alimentation 12 V 5 A, fusible 5 A | banc |
| Conversion | LM2596 12 → 5 V | ESP32 et IBT-2 |
| Commande | BTS7960 (IBT-2) | PWM GPIO 32 |
| Actionneur | Motoréducteur ZGB37RG 12 V, 300 tr/min | disque + moyeu |

La nomenclature complète, avec quantités, figure dans le cahier des charges et dans la
fenêtre **Nomenclature** de l'interface.

## 10. Dépannage

| Symptôme | Cause probable / action |
| --- | --- |
| Aucun port COM | câble USB « charge seule » ; installer le pilote CP210x ou CH340 |
| Bloqué sur `Connecting...` | maintenir **BOOT** pendant la connexion |
| Courant et tension à 0 | vérifier le 12 V et la liaison `VBS` de l'INA226 |
| Vitesse à 0 | rapprocher le TCRT5000 du marqueur (~5 mm) ; sinon passer `FALLING` à `RISING` dans le sketch |
| Température à 0 | résistance 4,7 kΩ absente, ou fil de données sur le mauvais GPIO |
| Buzzer actif alors que tout va bien | module actif à l'état bas : inverser `HIGH` et `LOW` |
| Page inaccessible depuis le téléphone | couper les données mobiles, rester sur `SmartMotor` |
| `Liaison en défaut` | l'ESP32 ne répond plus : vérifier l'alimentation et `http://192.168.4.1/data` |
| USB série absent | navigateur sans Web Serial (Firefox, Safari, mobile) ou page en `http://` distant : utiliser Chrome/Edge, `localhost` ou HTTPS |
| Wi-Fi / HTTP refusé en HTTPS | contenu mixte : ouvrir la page servie par le banc, ou passer par l'USB |
| Données figées en local | page ouverte en `file://` : servir la page en HTTP (`python -m http.server`) |

## 11. Fichiers et développement

```
index.html            tout l'interface : styles, polices, Three.js, icônes, scène, logique
README.md             ce document
docs/                 captures d'écran et guide ESP32 d'origine (anglais)
_archive/             v1 et v2 de l'interface, smg-3d-lab.html d'origine
manifest.webmanifest  ancien manifeste PWA, plus chargé par la page
assets/               anciennes icônes PWA, plus référencées par la page
```

- **Aucune étape de build** : modifier `index.html` puis recharger la page suffit.
- **Fichier autonome** : `index.html` ne charge aucun fichier voisin ; le favicon est
  embarqué en `data:` et la page fonctionne seul, y compris hors ligne.
- **LittleFS** : seul `index.html` est nécessaire. Sans WebGL 2, un message remplace la
  scène.
- **Aucun paquet, aucun CDN** : pas de `node_modules`, pas de bundler, pas de Google Fonts.
  Tout est dans le fichier, y compris les polices et le moteur 3D.
- **Cible** : navigateurs WebGL 2 (Chrome, Edge, Firefox, Safari 15+). L'archive de
  sessions utilise IndexedDB lorsqu'il est disponible ; sinon l'export du journal récent
  reste possible.
- **Contrôles avant commit** : ouvrir la page, vérifier les rendus 1440, 1024, 768, 430 et
  390 px, et la console (aucune erreur).

## 12. Références de design

- Scène 3D et dispositions : relevé du banc, captures Grafana du projet.
- Mobbin : [Better Stack](https://mobbin.com/screens/a6fefc36-f40b-4a53-9bd9-f1199becd668),
  [Sentry](https://mobbin.com/screens/ac81ee7f-550f-4395-aafe-13da3dc10e05),
  [Databricks](https://mobbin.com/screens/07f017b1-eff5-4995-b346-a0cc108b5940),
  [Railway](https://mobbin.com/screens/900a1f2b-eb37-43b0-9992-3533b4d91c7d),
  [Modal](https://mobbin.com/screens/c45ca886-b69b-4675-8ef3-abeb91ff887e).
- Awwwards : [data visualization](https://www.awwwards.com/websites/data-visualization/),
  [WhisperNode](https://www.awwwards.com/inspiration/analytics-dashboard-whispernode-1).

Parti pris : salle de contrôle industrielle — graphite bleuté, ambre réservé aux alertes,
rouge au critique — et une scène 3D traitée comme une maquette de banc, pas comme un
gadget.

## 13. Vérifications effectuées

- Rendu 390×844, 360×640, 768×1024 et 1280×720 (Chrome headless) : aucun débordement
  horizontal, dialogues contenus dans l'écran, aucune erreur console ; avec WebGL
  désactivé, message de repli et télémétrie toujours active ; avec
  `prefers-reduced-motion`, aucune animation CSS et ASCII figé.
- Essais : Normal → état Normal ; Déséquilibre → vibrations ~0,8 g, état Critique ;
  Poche chaude → 68 °C en ~10 s, état Critique.
- Journal, Nomenclature et Archives : ouverture, fermeture par `Échap`, clic sur le fond et
  `Entrée`, persistance dans `localStorage`, archive IndexedDB, export CSV, repères de
  configuration `23 / 39`, canvases ASCII peints.
- Télémétrie : bascule Grafana, agrandissement à 820 px, sélecteur de durée 1 min / 5 min /
  15 min / 1 h, retour à la disposition compacte.
- Commande USB `smg/1` (port série simulé) : lecture seule par défaut, autorisation +
  plafond, démarrage, consigne, arrêt, ack accepté ou rejeté, révocation sur interlock,
  défaut, watchdog, dépassement de plafond ou périmètre de 3,5 s, trame hors ligne,
  expiration à 5 s, et bouton **Arrêter** toujours actif après révocation, blocage ou
  perte de liaison.
- Déploiement Vercel : <https://gsea2f.vercel.app> (statique, aucun réglage nécessaire).
