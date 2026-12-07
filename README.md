# Smart Motor Guardian

[![Démo en ligne](https://img.shields.io/badge/d%C3%A9mo-gsea2f.vercel.app-ffa62b?logo=vercel&logoColor=1a1a1a)](https://gsea2f.vercel.app)
[![Stars](https://img.shields.io/github/stars/FYI88/ESP32interface?label=stars&color=42e3a4)](https://github.com/FYI88/ESP32interface/stargazers)
[![Dernier commit](https://img.shields.io/github/last-commit/FYI88/ESP32interface?label=dernier%20commit&color=69c8ff)](https://github.com/FYI88/ESP32interface/commits/main)
![Dépendances](https://img.shields.io/badge/d%C3%A9pendances-0-42e3a4)
![Build](https://img.shields.io/badge/build-aucun-69c8ff)
![Cible](https://img.shields.io/badge/cible-ESP32%20%C2%B7%20LittleFS-e7352c)
![3D](https://img.shields.io/badge/3D-WebGL%202-9eb0ff)

Supervision temps réel du banc **Smart Motor Guardian** : motoréducteur **ZGB37RG 12 V
(300 tr/min)** piloté par un **ESP32 DevKit V1** via un pont en H **BTS7960**, instrumenté
par MPU6050, DS18B20, INA226 et TCRT5000, avec écran OLED SSD1306, trois voyants et un
buzzer.

HTML / CSS / JavaScript natifs, **sans build ni dépendance** : les fichiers se servent
tels quels depuis le LittleFS de l'ESP32. La vue 3D utilise WebGL 2 ; sans WebGL 2, une
vue ASCII de repli s'affiche et le reste de la supervision fonctionne.

**Démo en ligne : <https://gsea2f.vercel.app>**

![Banc d'essai et télémétrie](docs/apercu-banc.webp)

| Télémétrie — panneaux Grafana | Labo 3D plein écran |
| --- | --- |
| ![Télémétrie](docs/apercu-grafana.webp) | ![Labo 3D](docs/apercu-lab.webp) |

Vue mobile (390 px) :

<img src="docs/apercu-mobile.webp" alt="Vue mobile de la supervision" width="300">

---

## 1. Aperçu

Trois états, hérités du cahier des charges et identiques côté ESP32 et côté page :

| État | Signification | Sorties locales |
| --- | --- | --- |
| **NORMAL** | Tout est dans les limites | LED verte · aucune alarme |
| **WARNING** | Un seuil d'alerte est franchi | LED ambre · bip court |
| **CRITICAL** | Un seuil critique est franchi | LED rouge · buzzer continu · défaut mémorisé |

Le moteur n'est pas seulement mesuré : il est **représenté**. La page affiche un jumeau
numérique 3D du banc, alimenté par les mêmes mesures que les jauges et les courbes.

## 2. Démarrage rapide

| Mode | Commande | Ce que vous voyez |
| --- | --- | --- |
| **Simulation** | ouvrir `index.html` | 12 h d'historique simulé, essais cliquables |
| **Serveur local** | `python -m http.server 8080` puis `http://localhost:8080/` | idem, via HTTP |
| **ESP32 (point d'accès)** | rejoindre `SmartMotor`, ouvrir `http://192.168.4.1` | télémétrie réelle, essais désactivés |
| **ESP32 (source imposée)** | `index.html?source=http&url=/data` | force la source HTTP |
| **ESP32 (WebSocket)** | `index.html?source=ws&url=ws://192.168.4.1:81/` | flux poussé au lieu du sondage |

En mode ESP32, rien n'est inventé : pas d'historique fabriqué, pas d'essai simulé (ils se
font sur le banc physique). La puce passe à `ESP32 · HTTP · 1 Hz`, le bandeau à
`banc réel`, et la reconnexion est automatique.

> **Détection automatique.** Si la page est servie en HTTP sans paramètre, elle sonde une
> fois `data` puis `api/telemetry`. Une trame JSON valide suffit à basculer en mode réel :
> ouvrir `http://192.168.4.1` est donc la seule manœuvre nécessaire. La sonde n'est pas
> exécutée en HTTPS ni en `file://`, pour ne pas retarder la démo hébergée.

## 3. L'interface

Quatre sections numérotées, reliées par la barre de navigation :

| Section | Contenu |
| --- | --- |
| Bandeau système | État global, étape GRAFCET active, session, **Son**, **Acquitter** |
| **[01] Banc d'essai** | Jumeau numérique 3D + panneau d'état : voyants, buzzer, mesures en pointillés, domaines, miroir OLED |
| **[02] Télémétrie** | Tableau de bord au format **Grafana** : jauges à seuils, tendance avec zones d'alerte, journal (Logs), séries par capteur ; rangées repliables, sélecteur de période, export CSV |
| **[03] Automatisme** | **Synoptique ASCII** avec valeurs en direct, **GRAFCET** dont l'étape active s'allume, **moniteur série** (trames JSON, événements), seuils avec barres ASCII |
| **[04] Protocole & matériel** | Les trois essais du cahier des charges et la nomenclature de `list.pdf` |

### Labo 3D plein écran

Cliquer la vue 3D (ou **Ouvrir le labo 3D**, ou `Entrée` quand la vue a le focus) la déplie
en plein écran : c'est la scène de `smg-3d-lab.html`, avec son panneau Grafana, ses
dispositions **Compact / Grafana / Immersif**, ses plateaux **Paillasse / Studio**, les
essais et la nomenclature. **← Tableau de bord**, `Échap` ou le bouton Précédent du
navigateur ramènent à la vue d'ensemble. L'URL `index.html#labo-3d` ouvre directement le labo.

La scène n'a pas de simulation propre : elle affiche exactement les données du tableau de
bord (rotation à la vitesse mesurée, carcasse qui rougit, vibrations, voyant actif, écran
OLED texturé, masse excentrée et poche chaude pendant les essais 2 et 3).

## 4. Du capteur à l'écran

L'ESP32 crée son propre réseau Wi-Fi et sert lui-même la page : aucun routeur, aucun accès
Internet, aucune dépendance à un service extérieur.

```mermaid
flowchart TB
  HOST["Téléphone / ordinateur<br/>navigateur"]
  ESP["ESP32 DevKit V1<br/>point d'accès Wi-Fi<br/>serveur Web + seuils"]
  HOST <-->|"Wi-Fi « SmartMotor »<br/>GET / · GET /data"| ESP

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
  E-->>N: page, styles, scripts
  loop toutes les secondes
    E->>C: lecture
    C-->>E: °C · g · A · V · tr/min
    E->>E: seuils → NORMAL / WARNING / CRITICAL
    E->>S: LED, OLED, buzzer
    N->>E: GET /data
    E-->>N: trame JSON
    N->>N: jauges, courbe, journal, 3D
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
| 14 | LED rouge (CRITICAL) |
| 21 / 22 | I²C : MPU6050, INA226, OLED |
| 25 / 26 | LED verte (NORMAL) / LED ambre (WARNING) |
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
2. Ouvrir `http://192.168.4.1`. La page se charge depuis le LittleFS de l'ESP32 et bascule
   seule en télémétrie réelle.
3. Pour contrôler les données brutes : `http://192.168.4.1/data` renvoie une ligne JSON.

### Contrat JSON

```json
{ "ts": 1765042141000, "temperature": 41.6, "vibration": 0.13, "current": 0.82, "voltage": 12.05, "rpm": 296 }
```

Alias acceptés : `temp`/`t`, `vib`/`v`, `courant`/`i`, `tension`/`u`, `speed`/`vitesse`,
`timestamp`. `ts` en millisecondes ou en secondes, optionnel. Un tableau est accepté (la
dernière trame est utilisée). Un champ manquant reprend la valeur précédente. La puissance
n'est pas transmise : elle est calculée (`U × I`).

```cpp
server.on("/data", HTTP_GET, [](AsyncWebServerRequest *r) {
  String j = "{\"temperature\":" + String(readDS18B20(), 2) +
             ",\"vibration\":"  + String(readVibration(), 3) +
             ",\"current\":"    + String(ina.getCurrent(), 3) +
             ",\"voltage\":"    + String(ina.getBusVoltage(), 3) +
             ",\"rpm\":"        + String(rpm) + "}";
  r->send(200, "application/json", j);
});
// Page servie depuis un autre hôte (démo Vercel, serveur local) :
DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
```

> Le guide d'origine, avec ses diagrammes UML de déploiement, de séquence et d'états, est
> conservé tel quel dans [`docs/guide-esp32.en.html`](docs/guide-esp32.en.html) (anglais).

## 7. Seuils et logique

| Grandeur | Capteur | Alerte | Critique |
| --- | --- | --- | --- |
| Température | DS18B20 | ≥ 50 °C | ≥ 65 °C |
| Vibrations | MPU6050 | ≥ 0,35 g | ≥ 0,70 g |
| Courant | INA226 | ≥ 1,2 A | ≥ 2,0 A |
| Tension | INA226 | ≤ 11 V · ≥ 13 V | ≤ 10 V · ≥ 14 V |
| Vitesse | TCRT5000 | ≤ 270 · ≥ 330 tr/min | ≤ 240 · ≥ 360 tr/min |
| Puissance | U × I | ≥ 15 W | ≥ 24 W |

Valeurs alignées sur le matériel : régime nominal ~296 tr/min, ~0,8 A, fusibles 5 A. Elles
se modifient dans le tableau `METRICS` de `app.js` — et dans le sketch, qui applique les
mêmes limites.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> NORMAL
  NORMAL --> WARNING: un seuil d'alerte est franchi
  WARNING --> NORMAL: retour sous les seuils
  WARNING --> CRITICAL: un seuil critique est franchi
  CRITICAL --> CRITICAL: défaut mémorisé
  CRITICAL --> NORMAL: acquittement + mesures revenues
```

**GRAFCET** — X0 initialisation · X1 NORMAL · X2 WARNING · X3 CRITICAL.
X2 revient à X1 dès que les mesures repassent sous les seuils. **X3 est mémorisée** :
après un défaut critique, l'état reste CRITICAL jusqu'à l'**acquittement** *et* au retour
des mesures. Acquitter pendant le défaut coupe le buzzer (icône barrée) sans réarmer.

**Buzzer** : bip court en alerte, alarme en défaut. Le bouton **Son** reproduit le buzzer
dans le navigateur (désactivé par défaut, les navigateurs interdisant l'audio avant une
interaction).

> [!IMPORTANT]
> Les seuils de vibration (0,35 g / 0,70 g) sont des valeurs **choisies pour la
> simulation**, pas des valeurs mesurées sur ce moteur. Lancer l'essai 1, relever la
> vibration réelle, puis ajuster ces deux valeurs dans le sketch (`lvHi(vib, …)`) et dans
> la page pour que le fonctionnement normal reste en NORMAL.

## 8. Essais de validation

| Essai | Effet sur le banc 3D | Résultat attendu |
| --- | --- | --- |
| 1 · Normal | — | X1 NORMAL |
| 2 · Déséquilibre mécanique | masse excentrée (rondelles de lestage) sur le disque | vibrations ~0,52 g → X2 WARNING en ~2 s |
| 3 · Élévation de température | poche chauffante contre la carcasse, qui rougit | ≥ 65 °C → X3 CRITICAL en ~12 s, mémorisé |

En mode ESP32, les boutons sont désactivés : les essais se déroulent sur le banc physique
et la page se contente de les constater.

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
section **[04]** de l'interface (`[■]` = élément modélisé en 3D).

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
| Puce `HORS LIGNE` | l'ESP32 ne répond plus : vérifier l'alimentation et `http://192.168.4.1/data` |
| Démo OK, données figées en local | page ouverte en `file://` avec `?source=http` : `fetch` est bloqué par l'origine — servir la page en HTTP (`python -m http.server`) |

## 11. Fichiers et développement

```
index.html           structure : vue d'ensemble + labo 3D
styles.css           design system graphite/ambre, panneaux Grafana, terminaux ASCII
scene3d.js           moteur WebGL 2 porté de smg-3d-lab.html (API SMG3D.create)
app.js               simulation, seuils, GRAFCET, Grafana, séries, sources, labo
manifest.webmanifest nom, icônes et couleur de thème pour l'écran d'accueil
assets/              logo : favicon, icône iOS, icônes 192/512 et version maskable
README.md            ce document
docs/                guide ESP32 d'origine, avec ses diagrammes UML (anglais)
_archive/            v1 de l'interface et smg-3d-lab.html d'origine
```

- **Aucune étape de build** : modifier un fichier puis recharger la page suffit.
- **LittleFS** : déposer `index.html`, `styles.css`, `scene3d.js`, `app.js`,
  `manifest.webmanifest` et le dossier `assets/`. Si une icône manque, le navigateur
  affiche son icône par défaut ; la page reste pleinement fonctionnelle.
- **Aucun paquet** : pas de `node_modules`, pas de bundler, pas de CDN de framework.
  Seules les polices viennent de Google Fonts ; hors ligne, la pile système prend le relais.
- **Cible** : navigateurs WebGL 2 (Chrome, Edge, Firefox, Safari 15+). Sans WebGL 2, un
  schéma ASCII remplace la scène, le reste est inchangé.
- **Accessibilité** : navigation clavier complète, focus visible, `Échap` pour fermer le
  labo, `inert` sur la page derrière la modale, contrastes AA, animations coupées avec
  `prefers-reduced-motion`.

Intégration continue : le dépôt n'en a pas. Les contrôles avant commit sont :
`node --check app.js && node --check scene3d.js`, puis un rendu aux largeurs 1440, 1024,
768 et 390 px.

## 12. Références de design

- Scène 3D et panneau Grafana : `smg-3d-lab.html` (fourni), capture Grafana du projet.
- Mobbin : [Better Stack](https://mobbin.com/screens/a6fefc36-f40b-4a53-9bd9-f1199becd668),
  [Sentry](https://mobbin.com/screens/ac81ee7f-550f-4395-aafe-13da3dc10e05),
  [Databricks](https://mobbin.com/screens/07f017b1-eff5-4995-b346-a0cc108b5940),
  [Railway](https://mobbin.com/screens/900a1f2b-eb37-43b0-9992-3533b4d91c7d),
  [Modal](https://mobbin.com/screens/c45ca886-b69b-4675-8ef3-abeb91ff887e).
- Awwwards : [data visualization](https://www.awwwards.com/websites/data-visualization/),
  [WhisperNode](https://www.awwwards.com/inspiration/analytics-dashboard-whispernode-1).

Parti pris : salle de contrôle industrielle (graphite, phosphore, ambre réservé aux
alertes) pour la page, palette Grafana d'origine pour la télémétrie, et une couche ASCII
— synoptique, GRAFCET, moniteur série, barres de seuil, pied de page — qui reprend la
culture électronique / automatisme du projet.

## 13. Vérifications effectuées

- Rendu 1440, 1024, 768 et 390 px (émulation CDP), sans débordement horizontal, 0 erreur console.
- Labo : ouverture par clic souris, bouton et `#labo-3d` ; fermeture par `Échap`, bouton
  et Précédent ; focus rendu au déclencheur ; page inert pendant le labo.
- Essai 3 → X3 CRITICAL, mémorisé après l'arrêt, retour X1 après acquittement.
- Mode HTTP : trames reçues, essais désactivés, synoptique et série à jour.
- Détection automatique : page servie en HTTP sans paramètre → bascule seule en `ESP32`
  dès qu'une trame répond ; `file://` et HTTPS restent en simulation.
- Déploiement Vercel : <https://gsea2f.vercel.app> (statique, aucun réglage nécessaire).
