# Smart Motor Guardian — Interface de supervision

Interface web de supervision temps réel pour le banc d'essai **Smart Motor Guardian** :
moteur à courant continu **ZGB37RG 12 V (300 tr/min)** piloté par un **ESP32 DevKit V1**
via un pont en H **BTS7960**.
Elle restitue les grandeurs du cahier des charges — température, vibrations, courant,
tension, vitesse — avec les états **NORMAL / WARNING / CRITICAL**, des courbes de
tendance, un journal d'événements et les trois essais de validation du protocole.

L'ensemble est écrit en **HTML / CSS / JavaScript natif**, sans build, sans framework et
sans dépendance : les trois fichiers peuvent être servis tels quels depuis le LittleFS
de l'ESP32.

---

## 1. Aperçu

| Zone | Contenu |
| --- | --- |
| Bandeau système | État global, source de données, durée de session, bouton **Acquitter** |
| Banc d'essai | Schéma SVG du moteur et des quatre capteurs, animé par la télémétrie |
| Mesures | Six lectures live (dont la puissance calculée) avec seuils et mini/maxi |
| Tendance | Courbe canvas avec lignes de seuil, curseur et infobulle |
| Journal | Événements horodatés, sévérité, acquittement, export CSV |
| Seuils | Tableau de configuration des déclenchements |
| Essais | Les trois scénarios du protocole de validation |

Le schéma du moteur est l'élément signature : la poulie tourne à la vitesse mesurée, le
bâti rougit avec la température, l'ensemble vibre selon l'accéléromètre, et chaque
capteur est relié à sa valeur par un repère. Sous l'état général, un **miroir de l'écran
OLED** du banc reprend en vidéo inverse les mêmes valeurs, et la tour lumineuse à trois
voyants (vert / ambre / rouge) reproduit la signalisation matérielle.

---

## 2. Fichiers

```
index.html    structure et SVG du banc d'essai
styles.css    design system, thème graphite/ambre, responsive
app.js        simulation, seuils, graphique, sources de données, export
README.md     ce document
```

Aucune installation. Aucun `npm install`. Aucun bundler.

---

## 3. Lancer l'interface

### Mode simulation (par défaut)

Ouvrir `index.html` dans un navigateur : l'interface démarre en simulation avec
**12 heures d'historique** générées localement, et évolue seconde par seconde.

> Ouvrir directement en `file://` fonctionne. Les polices Google sont chargées en ligne
> mais l'interface retombe proprement sur `Bahnschrift` / `Cascadia Mono` hors connexion.

### Via un petit serveur (recommandé pour tester le mode live)

```powershell
# Python présent sur la machine
python -m http.server 8080
# puis ouvrir http://localhost:8080/
```

---

## 4. Scénarios de démonstration

Le panneau **Essais de validation** reproduit les trois tests du cahier des charges :

| # | Essai | Effet | Résultat attendu |
| --- | --- | --- | --- |
| 01 | Fonctionnement normal | Conditions de référence | État **NORMAL** stable |
| 02 | Déséquilibre mécanique | Rondelles de lestage sur le disque, vibrations en hausse | Passage en **WARNING** (≈ 8 s) |
| 03 | Élévation de température | Poche chauffante près de la carcasse | Passage en **CRITICAL** (≈ 12–18 s) |

Cliquer à nouveau sur un essai actif (**Arrêter**) rétablit les conditions de référence.
L'état, les couleurs du bandeau, du moteur et du graphique suivent immédiatement.

---

## 5. Brancher l'ESP32 (mode live)

Deux sources sont supportées, sélectionnées par paramètres d'URL.

### HTTP — interrogation à 1 Hz

```
index.html?source=http&url=/api/telemetry
index.html?source=http&url=http://192.168.1.42/api/telemetry
```

### WebSocket — flux poussé

```
index.html?source=ws&url=ws://192.168.1.42:81/
```

En mode live, l'interface **n'invente rien** : aucun historique fabriqué, aucune alerte
simulée. Le bandeau affiche `ESP32 · HTTP · 1 Hz` ou `ESP32 · WebSocket`, et bascule en
« hors ligne » si la source ne répond plus (reconnexion automatique avec back-off).

### Contrat JSON

Une trame = un objet. Les champs suivants sont lus (les alias sont acceptés) :

| Champ | Alias acceptés | Unité | Remarque |
| --- | --- | --- | --- |
| `temperature` | `temp`, `t` | °C | DS18B20 |
| `vibration` | `vib`, `v` | g | MPU6050 |
| `current` | `courant`, `i` | A | INA226 |
| `voltage` | `tension`, `u` | V | INA226 |
| `rpm` | `speed`, `vitesse` | tr/min | TCRT5000 |
| `ts` | `timestamp` | ms ou s | optionnel, sinon horodatage navigateur |

```json
{
  "ts": 1765042141000,
  "temperature": 48.2,
  "vibration": 0.42,
  "current": 1.78,
  "voltage": 12.03,
  "rpm": 286
}
```

Un tableau d'objets est également accepté : seule la **dernière** trame est utilisée.
Si un champ manque, la valeur précédente est conservée ; si aucune valeur n'est
disponible au démarrage, la trame est ignorée. La puissance est calculée côté interface
(`U × I`), il n'est pas nécessaire de l'envoyer.

### Exemple de route côté ESP32 (Arduino)

```cpp
server.on("/api/telemetry", HTTP_GET, [](AsyncWebServerRequest *request) {
  String json = "{";
  json += "\"ts\":" + String(millis()) + ",";
  json += "\"temperature\":" + String(readDS18B20(), 2) + ",";
  json += "\"vibration\":"   + String(readVibration(), 3) + ",";
  json += "\"current\":"     + String(readCurrent(), 3) + ",";
  json += "\"voltage\":"     + String(readVoltage(), 3) + ",";
  json += "\"rpm\":"         + String(readRpm());
  json += "}";
  request->send(200, "application/json", json);
});
```

### CORS

Si l'interface n'est pas servie par l'ESP32 lui-même (page ouverte depuis un autre
hôte), la réponse doit autoriser l'origine :

```cpp
DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
```

Le plus simple reste de servir les trois fichiers depuis le LittleFS de l'ESP32 :
l'interface et l'API partagent alors la même origine, sans en-tête particulier.

---

## 6. Seuils

Valeurs codées dans `app.js` (tableau `METRICS`), calées sur le matériel du banc —
moteur ZGB37RG plafonné à 300 tr/min, alimentation 12 V / 5 A, fusibles 5 A :

| Grandeur | WARNING | CRITICAL | Sens |
| --- | --- | --- | --- |
| Température | 55 °C | 65 °C | haut |
| Vibration | 0,80 g | 1,40 g | haut |
| Courant | 2,20 A | 2,80 A | haut |
| Tension | 11,4 V | 10,8 V | bas |
| Vitesse | 240 tr/min | 190 tr/min | bas |
| Puissance | 26 W | 34 W | haut |

La sévérité globale est le maximum des grandeurs ; un domaine passe en alerte dès que
**l'une** de ses mesures franchit un seuil. Les franchissements sont journalisés avec
anti-rebond, et l'acquittement remet le compteur à zéro sans masquer la mesure.

---

## 7. Détails d'implémentation

- **Graphique** : canvas 2D maison (~200 lignes), axe « nice ticks », décimation
  min/max pour rester fluide sur 12 h, ligne de seuil, curseur et infobulle.
- **Simulation** : modèle physique simple (inertie thermique, dérive de charge,
  vibration corrélée à la vitesse) avec générateur pseudo-aléatoire semé, donc un
  historique reproductible.
- **Accessibilité** : structure sémantique, focus visible, `aria-pressed` sur les essais,
  message d'état en `aria-live`, contrastes vérifiés sur fond graphite.
- **Responsive** : mise en page vérifiée à 1440, 1100, 768 et 390 px
  (émulation CDP réelle). Sous 660 px, le tableau des seuils replie ses trois
  bandes dans une colonne unique pour rester lisible sans défilement.

---

## 8. Références de design

Recherche menée sur Mobbin et Awwwards avant la conception.

**Mobbin — tableaux de bord techniques**

- Better Stack (observabilité) — https://mobbin.com/screens/a6fefc36-f40b-4a53-9bd9-f1199becd668
- Sentry (incidents, sévérités) — https://mobbin.com/screens/ac81ee7f-550f-4395-aafe-13da3dc10e05
- Databricks (densité de données) — https://mobbin.com/screens/07f017b1-eff5-4995-b346-a0cc108b5940
- Railway (statut de service) — https://mobbin.com/screens/900a1f2b-eb37-43b0-9992-3533b4d91c7d
- Modal (monospace, instrumentation) — https://mobbin.com/screens/c45ca886-b69b-4675-8ef3-abeb91ff887e

**Awwwards — data visualisation**

- https://www.awwwards.com/websites/data-visualization/
- https://www.awwwards.com/inspiration/analytics-dashboard-whispernode-1

**Référence fournie** : capture Grafana du projet (`Image 2026-12-06 22.20.44.png`),
reprise pour le fond sombre, les jauges et les aires de tendance.

Parti pris : une **salle de contrôle industrielle** (acier graphite, tracés phosphore,
ambre de sécurité) plutôt qu'un tableau de bord SaaS générique. La typographie est
technique — Chakra Petch pour les titres, JetBrains Mono pour les valeurs — et l'ambre
est réservé aux états d'alerte pour qu'il garde sa valeur de signal.

---

## 9. Matériel du banc

Liste réelle des composants du projet, telle que construite.

**Acquisition et traitement**

| # | Composant | Rôle dans l'interface |
| --- | --- | --- |
| 1 | ESP32 DevKit V1 | serveur web, Wi-Fi, acquisition 1 Hz |
| 2 | MPU6050 GY-521 | vibrations et accélérations (g) |
| 3 | DS18B20 étanche | température de carcasse (°C) |
| 4 | INA226 + shunt 0,01 Ω | courant et tension (A, V) |
| 5 | TCRT5000 | marqueur réfléchissant → vitesse (tr/min) |
| 6 | OLED 0,96″ SSD1306 (I²C) | affichage local, reproduit sous l'état général |

**Moteur et alimentation**

| # | Composant | Rôle |
| --- | --- | --- |
| 7 | ZGB37RG 12 V – 300 tr/min (SKU C12A035) | moteur du banc, plage affichée 0–360 tr/min |
| 8 | BTS7960 IBT-2 | pont en H, commande PWM |
| 9 | Alimentation 12 V / 5 A | source du banc |
| 10 | LM2596 (12 → 5 V) | alimentation de l'ESP32 |
| 12 | Marqueur réfléchissant | cible du TCRT5000 |
| 13–14 | Porte-fusible + 3 fusibles 5 A | protection de la ligne 12 V |

**Signalisation et commande locales**

- Trois voyants (normal / alerte / critique) → tour lumineuse du panneau d'état.
- Buzzer actif → icône sonore ambre en alerte, rouge et pulsée en critique.
- Écran OLED → miroir dans le panneau d'état (vidéo inverse en alerte).
- Deux boutons poussoirs → acquittement / remise à zéro côté banc (le bouton
  **Acquitter** de l'interface joue le même rôle).

**Mécanique**

- Plaque de base ~40 × 30 cm, support 37 mm, disque + moyeu.
- Rondelles de lestage (essai 2), capot de protection transparent.
- Boîtier électronique, entretoises M3, pieds caoutchouc.
- Poche chauffante externe (essai 3).

**Câblage et outillage** : fil 18 AWG rouge/noir, Dupont M-M et F-F, cosses à vis
2 et 3 pôles, gaine thermorétractable, serre-câbles, plaques à pastilles, headers,
LED verte, résistances 4,7 kΩ ; multimètre, fer à souder, pince à dénuder, pince
coupante, tournevis de précision.
