# Smart Motor Guardian — Interface de supervision v2

Supervision temps réel du banc **Smart Motor Guardian** : motoréducteur **ZGB37RG 12 V
(300 tr/min)** piloté par un **ESP32 DevKit V1** via un pont en H **BTS7960**, instrumenté
par MPU6050, DS18B20, INA226 et TCRT5000, avec écran OLED SSD1306, trois voyants et un
buzzer.

HTML / CSS / JavaScript natifs, **sans build ni dépendance** : les fichiers se servent
tels quels depuis le LittleFS de l'ESP32. La vue 3D utilise WebGL 2 ; sans WebGL 2,
une vue ASCII de repli s'affiche et le reste de la supervision fonctionne.

**Démo en ligne : <https://gsea2f.vercel.app>**

---

## 1. Structure de la page

| Section | Contenu |
| --- | --- |
| Bandeau système | État global, étape GRAFCET active, session, **Son**, **Acquitter** |
| **[01] Banc d'essai** | Jumeau numérique 3D (carte) + panneau d'état : voyants, buzzer, mesures en pointillés, domaines, miroir OLED |
| **[02] Télémétrie** | Tableau de bord au format **Grafana** : jauges à seuils, tendance avec zones d'alerte, journal (Logs), séries par capteur ; rangées repliables, sélecteur de période |
| **[03] Automatisme** | **Synoptique ASCII** avec valeurs en direct, **GRAFCET** dont l'étape active s'allume, **moniteur série** (trames JSON, événements), seuils avec barres ASCII |
| **[04] Protocole & matériel** | Les trois essais du cahier des charges, nomenclature de `list.pdf` (`[■]` = modélisé en 3D) |

### Labo 3D plein écran

Cliquer la vue 3D (ou **Ouvrir le labo 3D**, ou `Entrée` quand la vue a le focus) la déplie
en plein écran : c'est la scène de `smg-3d-lab.html`, avec son panneau Grafana, ses
dispositions **Compact / Grafana / Immersif**, ses plateaux **Paillasse / Studio**, les
essais et la nomenclature. **← Tableau de bord**, `Échap` ou le bouton Précédent du
navigateur ramènent à la vue d'ensemble. L'URL `index.html#labo-3d` ouvre directement le labo.

La scène n'a pas de simulation propre : elle affiche exactement les données du tableau de
bord (rotation à la vitesse mesurée, carcasse qui rougit, vibrations, voyant actif, écran
OLED texturé, masse excentrée et poche chaude pendant les essais 2 et 3).

---

## 2. Fichiers

```
index.html    structure : vue d'ensemble + labo 3D
styles.css    design system graphite/ambre, panneaux Grafana, terminaux ASCII
scene3d.js    moteur WebGL 2 porté de smg-3d-lab.html (API SMG3D.create)
app.js        simulation, seuils, GRAFCET, Grafana, série, sources, labo
README.md     ce document
_archive/     v1 de l'interface et smg-3d-lab.html d'origine
```

---

## 3. Lancer

- **Simulation** : ouvrir `index.html` (12 h d'historique, incident de vibration il y a 22 min).
- **Serveur local** : `python -m http.server 8080` puis `http://localhost:8080/`.
- **ESP32 en HTTP** : `index.html?source=http&url=/api/telemetry`
- **ESP32 en WebSocket** : `index.html?source=ws&url=ws://192.168.1.42:81/`

En mode ESP32, rien n'est inventé : pas d'historique fabriqué, essais désactivés (ils se
font sur le banc réel), puce `ESP32 · HTTP · 1 Hz` et reconnexion automatique.

### Contrat JSON

```json
{ "ts": 1765042141000, "temperature": 41.6, "vibration": 0.13, "current": 0.82, "voltage": 12.05, "rpm": 296 }
```

Alias acceptés : `temp`/`t`, `vib`/`v`, `courant`/`i`, `tension`/`u`, `speed`/`vitesse`,
`timestamp`. `ts` en ms ou s, optionnel. Un tableau est accepté (dernière trame). Un champ
manquant reprend la valeur précédente. La puissance est calculée (`U × I`).

```cpp
server.on("/api/telemetry", HTTP_GET, [](AsyncWebServerRequest *r) {
  String j = "{\"temperature\":" + String(readDS18B20(), 2) +
             ",\"vibration\":"  + String(readVibration(), 3) +
             ",\"current\":"    + String(ina.getCurrent(), 3) +
             ",\"voltage\":"    + String(ina.getBusVoltage(), 3) +
             ",\"rpm\":"        + String(rpm) + "}";
  r->send(200, "application/json", j);
});
// Si la page est servie ailleurs que par l'ESP32 :
DefaultHeaders::Instance().addHeader("Access-Control-Allow-Origin", "*");
```

---

## 4. Seuils et logique

| Grandeur | Capteur | Alerte | Critique |
| --- | --- | --- | --- |
| Température | DS18B20 | ≥ 50 °C | ≥ 65 °C |
| Vibrations | MPU6050 | ≥ 0,35 g | ≥ 0,70 g |
| Courant | INA226 | ≥ 1,2 A | ≥ 2,0 A |
| Tension | INA226 | ≤ 11 V · ≥ 13 V | ≤ 10 V · ≥ 14 V |
| Vitesse | TCRT5000 | ≤ 270 · ≥ 330 tr/min | ≤ 240 · ≥ 360 tr/min |
| Puissance | U × I | ≥ 15 W | ≥ 24 W |

Valeurs alignées sur `smg-3d-lab.html` et sur le matériel (régime nominal ~296 tr/min,
~0,8 A, fusibles 5 A). Elles se modifient dans le tableau `METRICS` de `app.js`.

**GRAFCET** — X0 initialisation · X1 NORMAL · X2 WARNING · X3 CRITICAL.
X2 revient à X1 dès que les mesures repassent sous les seuils. **X3 est mémorisée** :
après un défaut critique, l'état reste CRITICAL jusqu'à l'**acquittement** *et* au retour
des mesures. Acquitter pendant le défaut coupe le buzzer (icône barrée) sans réarmer.

**Buzzer** : bip court en alerte, alarme en défaut. Le bouton **Son** reproduit le buzzer
dans le navigateur (désactivé par défaut).

---

## 5. Essais (simulateur)

| Essai | Effet sur le banc 3D | Résultat |
| --- | --- | --- |
| 1 · Normal | — | X1 NORMAL |
| 2 · Déséquilibre | masse excentrée sur le disque | vibrations ~0,52 g → X2 WARNING en ~2 s |
| 3 · Poche chaude | poche chauffante, carcasse qui rougit | ≥ 65 °C → X3 CRITICAL en ~12 s, mémorisé |

---

## 6. Références de design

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

---

## 7. Vérifications effectuées

- Rendu 1440, 1024, 768 et 390 px (émulation CDP), sans débordement horizontal, 0 erreur console.
- Labo : ouverture par clic souris, bouton et `#labo-3d` ; fermeture par `Échap`, bouton
  et Précédent ; focus rendu au déclencheur ; page inerte pendant le labo.
- Essai 3 → X3 CRITICAL, mémorisé après l'arrêt, retour X1 après acquittement.
- Mode HTTP avec un faux ESP32 : trames reçues, essais désactivés, synoptique et série à jour.
