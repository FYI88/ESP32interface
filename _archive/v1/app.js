/* ==========================================================================
   Smart Motor Guardian — interface de supervision
   JavaScript natif, sans dépendance. Compatible hébergement ESP32.
   ========================================================================== */
(() => {
  'use strict';

  /* ---------- Raccourcis & formats -------------------------------------- */

  const $ = (sel, root = document) => root.querySelector(sel);

  const nfCache = new Map();
  function fmt(value, decimals = 0) {
    if (!Number.isFinite(value)) return '—';
    const key = decimals;
    if (!nfCache.has(key)) {
      nfCache.set(key, new Intl.NumberFormat('fr-FR', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }));
    }
    return nfCache.get(key).format(value);
  }

  const clockFmt = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const hmFmt = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit', minute: '2-digit',
  });
  const dateFmt = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short', day: '2-digit', month: 'short',
  });

  const fmtClock = (ts) => clockFmt.format(new Date(ts));
  const fmtHM = (ts) => hmFmt.format(new Date(ts));

  function fmtAgo(ts) {
    if (!ts) return '—';
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 45) return "à l'instant";
    const m = Math.round(s / 60);
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60);
    if (h < 24) return `il y a ${h} h`;
    return `il y a ${Math.round(h / 24)} j`;
  }

  function fmtDuration(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = String(Math.floor(total / 3600)).padStart(2, '0');
    const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rnd = (amp) => (Math.random() * 2 - 1) * amp;

  /* ---------- Métriques -------------------------------------------------- */

  const METRICS = [
    {
      key: 'temperature', label: 'Température', tab: 'Temp.', sensor: 'DS18B20',
      unit: '°C', decimals: 1, tick: 0, color: '#ff8a4c', family: 'Thermique',
      warn: 55, crit: 65, dir: 'up', min: 20, max: 85,
    },
    {
      key: 'vibration', label: 'Vibration', tab: 'Vibration', sensor: 'MPU6050',
      unit: 'g', decimals: 2, tick: 1, color: '#7be0a8', family: 'Mécanique',
      warn: 0.8, crit: 1.4, dir: 'up', min: 0, max: 2,
    },
    {
      key: 'current', label: 'Courant', tab: 'Courant', sensor: 'INA226',
      unit: 'A', decimals: 2, tick: 1, color: '#69c8ff', family: 'Électrique',
      warn: 2.2, crit: 2.8, dir: 'up', min: 0, max: 3.5,
    },
    {
      key: 'voltage', label: 'Tension', tab: 'Tension', sensor: 'INA226',
      unit: 'V', decimals: 2, tick: 1, color: '#9eb0ff', family: 'Électrique',
      warn: 11.4, crit: 10.8, dir: 'down', min: 10, max: 14,
    },
    {
      key: 'rpm', label: 'Vitesse', tab: 'Vitesse', sensor: 'TCRT5000',
      unit: 'tr/min', decimals: 0, tick: 0, color: '#b9e986', family: 'Mécanique',
      warn: 240, crit: 190, dir: 'down', min: 0, max: 360,
    },
    {
      key: 'power', label: 'Puissance', tab: 'Puiss.', sensor: 'INA226 · calc.',
      unit: 'W', decimals: 1, tick: 0, color: '#ffc46b', family: 'Électrique',
      warn: 26, crit: 34, dir: 'up', min: 0, max: 45, derived: true,
    },
  ];

  const METRIC_BY_KEY = Object.fromEntries(METRICS.map((m) => [m.key, m]));

  const DOMAINS = [
    { id: 'thermal', label: 'Thermique', keys: ['temperature'] },
    { id: 'mechanical', label: 'Mécanique', keys: ['vibration', 'rpm'] },
    { id: 'electrical', label: 'Électrique', keys: ['current', 'voltage', 'power'] },
  ];

  const RANK = { normal: 0, warning: 1, critical: 2 };
  const LEVEL_LABEL = { normal: 'NORMAL', warning: 'WARNING', critical: 'CRITICAL' };
  const LEVEL_FR = { normal: 'Nominal', warning: 'Anomalie', critical: 'Défaut' };
  const LEVEL_SHORT = { normal: 'OK', warning: 'Alerte', critical: 'Critique' };

  const HISTORY_SPAN = 12 * 3600 * 1000;
  const SEED_STEP = 5000;
  const MAX_POINTS = 11000;

  /* ---------- État applicatif ------------------------------------------- */

  const app = {
    points: [],
    view: 'temperature',
    range: 43200000,
    level: 'normal',
    issues: [],
    prevLevels: {},
    lastAlertAt: {},
    lastIncident: null,
    unacked: 0,
    scenario: 'normal',
    alerts: [],
    alertSeq: 0,
    source: 'demo',
    online: true,
    offlineLogged: false,
    startedAt: Date.now(),
    lastSampleAt: 0,
  };

  /* ---------- Simulation physique ---------------------------------------- */

  /* ZGB37RG : réducteur 37 mm, 12 V, 300 tr/min à vide. Les cibles restent
     sous cette vitesse de rotation maximale. */
  const TARGETS = {
    normal: { temperature: 46.4, vibration: 0.34, current: 1.72, voltage: 12.07, rpm: 286 },
    imbalance: { temperature: 51.2, vibration: 1.06, current: 1.94, voltage: 11.94, rpm: 271 },
    overheat: { temperature: 79, vibration: 0.42, current: 1.79, voltage: 12.01, rpm: 288 },
  };

  const TAU = { temperature: 9, vibration: 2.4, current: 3.5, voltage: 2, rpm: 3.5 };
  const NOISE = { temperature: 0.1, vibration: 0.014, current: 0.02, voltage: 0.008, rpm: 1.2 };

  const sim = {
    t: 0,
    base: { ...TARGETS.normal },
    last: null,
  };

  function getValue(point, key) {
    if (!point) return NaN;
    if (key === 'power') return point.voltage * point.current;
    return point[key];
  }

  function buildPoint(ts, values) {
    return {
      ts,
      temperature: values.temperature,
      vibration: values.vibration,
      current: values.current,
      voltage: values.voltage,
      rpm: values.rpm,
    };
  }

  function seedHistory() {
    const now = Date.now();
    const count = Math.floor(HISTORY_SPAN / SEED_STEP);
    const incidentAt = now - 3.05 * 3600 * 1000;
    const pts = [];

    for (let i = count; i >= 0; i--) {
      const ts = now - i * SEED_STEP;
      const t = ts / 1000;

      let temperature = 46.2 + 1.55 * Math.sin(t / 2100) + 0.5 * Math.sin(t / 470) + rnd(0.16);
      let vibration = 0.33 + 0.045 * Math.sin(t / 95) + 0.017 * Math.sin(t / 13) + rnd(0.011);
      let current = 1.72 + 0.06 * Math.sin(t / 510) + rnd(0.014);
      let voltage = 12.07 + 0.035 * Math.sin(t / 730) + rnd(0.007);
      let rpm = 286 + 9 * Math.sin(t / 310) + rnd(4);

      // Incident passé : léger déséquilibre, il y a ~3 h.
      const minutes = (ts - incidentAt) / 60000;
      const bump = Math.exp(-(minutes * minutes) / (2 * 3.2 * 3.2));
      vibration += bump * 0.72;
      temperature += bump * 7.2;
      rpm -= bump * 38;
      current += bump * 0.08;

      pts.push(buildPoint(ts, { temperature, vibration, current, voltage, rpm }));
    }

    return pts;
  }

  function simStep(seconds) {
    sim.t += seconds;
    const target = TARGETS[app.scenario];

    for (const key of Object.keys(sim.base)) {
      const alpha = 1 - Math.exp(-seconds / TAU[key]);
      sim.base[key] += (target[key] - sim.base[key]) * alpha;
    }
  }

  function simSample() {
    const t = sim.t;
    const b = sim.base;

    return buildPoint(Date.now(), {
      temperature: b.temperature + 0.32 * Math.sin(t / 37) + rnd(NOISE.temperature),
      vibration: b.vibration + 0.014 * Math.sin(t / 4.7) + 0.005 * Math.sin(t / 1.3) + rnd(NOISE.vibration),
      current: b.current + 0.03 * Math.sin(t / 9) + rnd(NOISE.current),
      voltage: b.voltage + 0.012 * Math.sin(t / 9 + 1) + rnd(NOISE.voltage),
      rpm: b.rpm + 2 * Math.sin(t / 6) + rnd(NOISE.rpm),
    });
  }

  /* ---------- Évaluation des seuils -------------------------------------- */

  function levelFor(metric, value) {
    if (!Number.isFinite(value)) return 'normal';
    if (metric.dir === 'up') {
      if (value >= metric.crit) return 'critical';
      if (value >= metric.warn) return 'warning';
    } else {
      if (value <= metric.crit) return 'critical';
      if (value <= metric.warn) return 'warning';
    }
    return 'normal';
  }

  function evaluate(point) {
    const issues = [];
    for (const metric of METRICS) {
      const value = getValue(point, metric.key);
      const level = levelFor(metric, value);
      if (level !== 'normal') issues.push({ metric, value, level });
    }
    issues.sort((a, b) => RANK[b.level] - RANK[a.level]);
    return { level: issues[0]?.level || 'normal', issues };
  }

  function issueSentence(issue) {
    const { metric, value, level } = issue;
    const v = fmt(value, metric.decimals);
    const u = metric.unit;
    const threshold = level === 'critical' ? metric.crit : metric.warn;
    const th = fmt(threshold, metric.decimals);
    const which = level === 'critical' ? 'critique' : "d'alerte";

    switch (metric.key) {
      case 'temperature':
        return `Température carcasse à ${v} ${u} — seuil ${which} de ${th} ${u} franchi.`;
      case 'vibration':
        return `Vibrations anormales — ${v} ${u} (seuil ${which} ${th} ${u}).`;
      case 'current':
        return `Surintensité — ${v} ${u} (seuil ${which} ${th} ${u}).`;
      case 'voltage':
        return `Sous-tension — ${v} ${u} (seuil ${which} ${th} ${u}).`;
      case 'rpm':
        return `Vitesse insuffisante — ${v} ${u} (seuil ${which} ${th} ${u}).`;
      case 'power':
        return `Puissance élevée — ${v} ${u} (seuil ${which} ${th} ${u}).`;
      default:
        return `${metric.label} hors limites — ${v} ${u}.`;
    }
  }

  function stateMessage(level, issues) {
    if (level === 'normal') {
      return 'Tous les paramètres sont dans les limites de fonctionnement.';
    }
    const main = issues[0];
    const sentence = main ? issueSentence(main) : 'Anomalie détectée.';
    return level === 'critical' ? `${sentence} Arrêt recommandé.` : sentence;
  }

  /* ---------- Journal ---------------------------------------------------- */

  function pushAlert(level, title, text, ts = Date.now(), silent = false) {
    const alert = { id: ++app.alertSeq, ts, level, title, text };
    app.alerts.unshift(alert);
    if (app.alerts.length > 40) app.alerts.length = 40;

    if (!silent && level !== 'info') {
      app.unacked += 1;
    }

    if (level !== 'normal' && RANK[level] > 0) {
      app.lastIncident = { ts, title };
    }

    if (!silent) renderAlerts();
    return alert;
  }

  function seedAlerts() {
    const now = Date.now();
    const incidentAt = now - 3.05 * 3600 * 1000;

    pushAlert('info', 'Système', 'Démarrage de la supervision — 4 capteurs initialisés.', now - 6.2 * 3600 * 1000, true);
    pushAlert('warning', 'Vibration', '0,98 g — seuil d\u2019alerte franchi, surveillance renforcée.', incidentAt, true);
    pushAlert('info', 'Retour normal', 'Vibration revenue sous le seuil après 2 min.', incidentAt + 165000, true);
    pushAlert('info', 'Auto-test', 'DS18B20, MPU6050, INA226 et TCRT5000 répondent (4/4).', now - 32 * 60000, true);
    pushAlert('info', 'Liaison', 'Wi-Fi stable — RSSI −52 dBm, 0 paquet perdu.', now - 9 * 60000, true);

    app.lastIncident = { ts: incidentAt, title: 'Vibration' };
  }

  /* ---------- Références DOM --------------------------------------------- */

  const el = {
    body: document.body,
    rail: $('#systemRail'),
    railState: $('#railState'),
    railMsg: $('#railMsg'),
    railUpdate: $('#railUpdate'),
    uptime: $('#uptime'),
    ackBtn: $('#ackBtn'),
    ackCount: $('#ackCount'),
    clockTime: $('#clockTime'),
    clockDate: $('#clockDate'),
    linkChip: $('#linkChip'),
    linkText: $('#linkText'),
    linkDetail: $('#linkDetail'),
    statePanel: $('#statePanel'),
    stateLabel: $('#stateLabel'),
    stateHint: $('#stateHint'),
    stateMsg: $('#stateMsg'),
    domains: $('#domains'),
    oledScreen: $('#oledScreen'),
    oledState: $('#oledState'),
    oledTemp: $('#oledTemp'),
    oledVib: $('#oledVib'),
    oledCur: $('#oledCur'),
    oledVolt: $('#oledVolt'),
    oledRpm: $('#oledRpm'),
    lastIncident: $('#lastIncident'),
    stage: $('#machineStage'),
    heatGlow: $('#heatGlow'),
    motorTag: $('#motorTag'),
    stripNote: $('#stripNote'),
    readouts: $('#readouts'),
    tabs: $('#metricTabs'),
    rangeSel: $('#rangeSel'),
    chartValue: $('#chartValue'),
    chartUnit: $('#chartUnit'),
    statThreshold: $('#statThreshold'),
    statAvg: $('#statAvg'),
    statMin: $('#statMin'),
    statMax: $('#statMax'),
    log: $('#log'),
    eventCount: $('#eventCount'),
    thresholdBody: $('#thresholdBody'),
    tests: $('#tests'),
    csvBtn: $('#csvBtn'),
    chartWrap: $('#chartWrap'),
    chart: $('#chart'),
    chartTip: $('#chartTip'),
  };

  /* ---------- Relevés ---------------------------------------------------- */

  const readoutNodes = new Map();

  function renderReadouts() {
    el.readouts.innerHTML = METRICS.map((metric) => `
      <button type="button" class="readout" data-key="${metric.key}"
        style="--m-color:${metric.color}"
        aria-pressed="${app.view === metric.key}"
        aria-label="${metric.label}, ${metric.sensor}">
        <span class="readout-head">
          <span class="readout-label">${metric.label}</span>
          <span class="readout-sensor">${metric.sensor}</span>
        </span>
        <span class="readout-value"><span class="num" data-num>—</span><span class="unit">${metric.unit}</span></span>
        <span class="readout-foot">
          <span class="readout-trend" data-trend>—</span>
          <span class="readout-state" data-state-label>OK</span>
        </span>
        <span class="meter" aria-hidden="true">
          <span class="meter-fill" data-fill></span>
          <span class="meter-mark" data-mark></span>
        </span>
      </button>
    `).join('');

    for (const node of el.readouts.querySelectorAll('.readout')) {
      readoutNodes.set(node.dataset.key, {
        root: node,
        num: node.querySelector('[data-num]'),
        trend: node.querySelector('[data-trend]'),
        state: node.querySelector('[data-state-label]'),
        fill: node.querySelector('[data-fill]'),
        mark: node.querySelector('[data-mark]'),
      });
    }

    el.readouts.addEventListener('click', (event) => {
      const button = event.target.closest('.readout');
      if (!button) return;
      selectMetric(button.dataset.key);
    });
  }

  function findPointBefore(ts) {
    for (let i = app.points.length - 1; i >= 0; i -= 1) {
      if (app.points[i].ts <= ts) return app.points[i];
    }
    return app.points[0] || null;
  }

  function updateReadouts(point) {
    if (!point) return;
    const past = findPointBefore(point.ts - 60000);

    for (const metric of METRICS) {
      const node = readoutNodes.get(metric.key);
      if (!node) continue;
      const value = getValue(point, metric.key);
      const level = levelFor(metric, value);

      node.num.textContent = fmt(value, metric.decimals);
      node.state.textContent = LEVEL_SHORT[level];
      node.root.dataset.state = level;
      node.root.classList.toggle('is-active', app.view === metric.key);
      node.root.setAttribute('aria-pressed', String(app.view === metric.key));

      const ratio = clamp((value - metric.min) / (metric.max - metric.min), 0, 1);
      node.fill.style.width = `${(ratio * 100).toFixed(2)}%`;

      const warnRatio = clamp((metric.warn - metric.min) / (metric.max - metric.min), 0, 1);
      node.mark.style.left = `${(warnRatio * 100).toFixed(2)}%`;

      if (past) {
        const delta = value - getValue(past, metric.key);
        const step = metric.key === 'temperature' ? 0.05 : metric.key === 'vibration' ? 0.005
          : metric.key === 'current' || metric.key === 'voltage' ? 0.005 : metric.key === 'rpm' ? 1 : 0.05;
        if (Math.abs(delta) < step) {
          node.trend.textContent = 'stable';
          node.trend.className = 'readout-trend';
        } else {
          const up = delta > 0;
          node.trend.textContent = `${up ? '▲' : '▼'} ${up ? '+' : '−'}${fmt(Math.abs(delta), metric.decimals)}`;
          node.trend.className = `readout-trend ${up ? 'up' : 'down'}`;
        }
      }
    }
  }

  /* ---------- Domaines --------------------------------------------------- */

  const domainNodes = new Map();

  function renderDomains() {
    el.domains.innerHTML = DOMAINS.map((domain) => `
      <span class="domain" data-domain="${domain.id}" data-state="normal">
        <b>${domain.label}</b><em data-domain-state>OK</em>
      </span>
    `).join('');

    for (const node of el.domains.querySelectorAll('.domain')) {
      domainNodes.set(node.dataset.domain, {
        root: node,
        label: node.querySelector('[data-domain-state]'),
      });
    }
  }

  function updateDomains(point) {
    if (!point) return;
    for (const domain of DOMAINS) {
      let level = 'normal';
      for (const key of domain.keys) {
        const metric = METRIC_BY_KEY[key];
        const candidate = levelFor(metric, getValue(point, key));
        if (RANK[candidate] > RANK[level]) level = candidate;
      }
      const node = domainNodes.get(domain.id);
      if (!node) continue;
      node.root.dataset.state = level;
      node.label.textContent = LEVEL_SHORT[level];
    }
  }

  /* ---------- État & machine --------------------------------------------- */

  function updateStatus(point, result) {
    const level = result.level;
    const message = stateMessage(level, result.issues);

    app.level = level;
    el.body.dataset.state = level;
    el.rail.dataset.state = level;
    el.statePanel.dataset.state = level;
    el.stage.dataset.state = level;

    el.railState.textContent = LEVEL_LABEL[level];
    el.stateLabel.textContent = LEVEL_LABEL[level];
    el.stateHint.textContent = LEVEL_FR[level];
    el.stateMsg.textContent = message;

    const issueCount = result.issues.length;
    el.railMsg.textContent = level === 'normal'
      ? 'Surveillance active — moteur CC 12 V'
      : level === 'warning'
        ? `${issueCount} anomalie${issueCount > 1 ? 's' : ''} détectée${issueCount > 1 ? 's' : ''} — intervention à prévoir`
        : 'Défaut critique — arrêter le moteur';

    if (app.lastIncident) {
      el.lastIncident.textContent = `${fmtAgo(app.lastIncident.ts)} · ${app.lastIncident.title}`;
    }

    el.ackBtn.disabled = app.unacked === 0;
    if (app.unacked > 0) {
      el.ackCount.hidden = false;
      el.ackCount.textContent = app.unacked > 9 ? '9+' : String(app.unacked);
    } else {
      el.ackCount.hidden = true;
    }

    if (point) {
      updateMachine(point, level);
      updateDomains(point);
      updateOled(point, level);
    }
  }

  /* Écran OLED du banc : mêmes valeurs, format ASCII compact. */
  function updateOled(point, level) {
    el.oledScreen.dataset.state = level;
    el.oledState.textContent = LEVEL_LABEL[level];
    el.oledTemp.textContent = `${getValue(point, 'temperature').toFixed(1)}C`;
    el.oledVib.textContent = `${getValue(point, 'vibration').toFixed(2)}G`;
    el.oledCur.textContent = `${getValue(point, 'current').toFixed(2)}A`;
    el.oledVolt.textContent = `${getValue(point, 'voltage').toFixed(2)}V`;
    el.oledRpm.textContent = `${Math.round(getValue(point, 'rpm'))}RPM`;
  }

  function updateMachine(point, level) {
    const { temperature, vibration, rpm } = point;
    const heat = clamp((temperature - 42) / 36, 0, 1);
    el.heatGlow.style.opacity = heat.toFixed(2);

    const amp = clamp(0.25 + (vibration - 0.25) * 1.55, 0.25, 2.9);
    el.stage.style.setProperty('--amp', amp.toFixed(2));

    const running = rpm > 40;
    el.stage.classList.toggle('is-running', running);
    /* Rotation visuelle ralentie : un tour complet par seconde à 300 tr/min. */
    const spin = clamp(300 / Math.max(rpm, 1), 0.18, 3);
    el.stage.style.setProperty('--spin', `${spin.toFixed(2)}s`);

    el.motorTag.textContent = `${fmt(rpm)} tr/min`;
    el.stage.setAttribute('aria-label', level === 'normal'
      ? 'Moteur en fonctionnement normal'
      : `Moteur en état ${LEVEL_LABEL[level].toLowerCase()}`);
  }

  /* ---------- Journal ---------------------------------------------------- */

  const SEV_LABEL = { info: 'Info', warning: 'Alerte', critical: 'Critique' };

  function renderAlerts() {
    if (!app.alerts.length) {
      el.log.innerHTML = '<li class="log-empty">Aucun événement enregistré.</li>';
    } else {
      el.log.innerHTML = app.alerts.map((alert) => `
        <li class="log-item" data-level="${alert.level}">
          <time class="log-time" datetime="${new Date(alert.ts).toISOString()}">${fmtHM(alert.ts)}</time>
          <span class="log-sev">${SEV_LABEL[alert.level] || alert.level}</span>
          <span class="log-body"><strong>${alert.title}</strong><span>${alert.text}</span></span>
        </li>
      `).join('');
    }

    el.eventCount.textContent = String(app.alerts.length);
    el.ackBtn.disabled = app.unacked === 0;
    if (app.unacked > 0) {
      el.ackCount.hidden = false;
      el.ackCount.textContent = app.unacked > 9 ? '9+' : String(app.unacked);
    } else {
      el.ackCount.hidden = true;
    }
  }

  function acknowledge() {
    if (app.unacked === 0) return;
    app.unacked = 0;
    pushAlert('info', 'Acquittement', 'Alertes acquittées par l\u2019opérateur.', Date.now());
    renderAlerts();
    updateStatus(app.points[app.points.length - 1], { level: app.level, issues: app.issues });
  }

  /* ---------- Seuils & essais -------------------------------------------- */

  const thresholdNodes = new Map();

  function thresholdText(metric, kind) {
    const d = metric.tick;
    const u = ` ${metric.unit}`;
    if (kind === 'normal') {
      return metric.dir === 'up'
        ? `< ${fmt(metric.warn, d)}${u}`
        : `> ${fmt(metric.warn, d)}${u}`;
    }
    if (kind === 'warn') {
      return metric.dir === 'up'
        ? `${fmt(metric.warn, d)} – ${fmt(metric.crit, d)}${u}`
        : `${fmt(metric.crit, d)} – ${fmt(metric.warn, d)}${u}`;
    }
    return metric.dir === 'up'
      ? `≥ ${fmt(metric.crit, d)}${u}`
      : `≤ ${fmt(metric.crit, d)}${u}`;
  }

  function renderThresholds() {
    el.thresholdBody.innerHTML = METRICS.map((metric) => `
      <tr data-key="${metric.key}" data-state="normal">
        <td><span class="th-name">${metric.label}</span></td>
        <td class="th-sensor">${metric.sensor}</td>
        <td class="th-band">${thresholdText(metric, 'normal')}</td>
        <td class="th-band">${thresholdText(metric, 'warn')}</td>
        <td class="th-band">${thresholdText(metric, 'crit')}</td>
        <td class="th-combined">
          <span class="th-band-row"><i>Normal</i><b>${thresholdText(metric, 'normal')}</b></span>
          <span class="th-band-row"><i>Alerte</i><b>${thresholdText(metric, 'warn')}</b></span>
          <span class="th-band-row"><i>Critique</i><b>${thresholdText(metric, 'crit')}</b></span>
        </td>
        <td><span class="mini-state" data-measure>—</span></td>
      </tr>
    `).join('');

    for (const row of el.thresholdBody.querySelectorAll('tr')) {
      thresholdNodes.set(row.dataset.key, {
        row,
        measure: row.querySelector('[data-measure]'),
      });
    }
  }

  function updateThresholds(point) {
    if (!point) return;
    for (const metric of METRICS) {
      const node = thresholdNodes.get(metric.key);
      if (!node) continue;
      const value = getValue(point, metric.key);
      const level = levelFor(metric, value);
      node.row.dataset.state = level;
      node.measure.dataset.state = level;
      node.measure.textContent = `${fmt(value, metric.decimals)} ${metric.unit}`;
    }
  }

  const TESTS = [
    {
      id: 'normal', num: '01', title: 'Fonctionnement normal',
      desc: 'Conditions de référence : mesures stables, état NORMAL.',
      cta: 'Rétablir',
    },
    {
      id: 'imbalance', num: '02', title: 'Déséquilibre mécanique',
      desc: 'Rondelles de lestage sur le disque — montée anormale des vibrations.',
      cta: 'Lancer',
    },
    {
      id: 'overheat', num: '03', title: 'Élévation de température',
      desc: 'Poche chauffante près de la carcasse — franchissement du seuil critique.',
      cta: 'Lancer',
    },
  ];

  function renderTests() {
    el.tests.innerHTML = TESTS.map((test) => {
      const active = app.scenario === test.id;
      const isReference = test.id === 'normal';
      const status = active && !isReference ? 'En cours' : isReference && active ? 'Référence' : 'Prêt';
      const label = isReference ? (active ? 'Actif' : test.cta) : active ? 'Arrêter' : test.cta;
      const disabled = active && isReference;
      return `
        <li class="test" data-id="${test.id}" data-active="${active}">
          <span class="test-num">${test.num}</span>
          <span class="test-body">
            <span class="test-title">${test.title}<span class="test-status" data-status>${status}</span></span>
            <p class="test-desc">${test.desc}</p>
          </span>
          <button type="button" class="btn test-btn" data-test="${test.id}" aria-pressed="${active}" ${disabled ? 'disabled' : ''}>
            ${label}
          </button>
        </li>
      `;
    }).join('');
  }

  function setScenario(id) {
    if (app.scenario === id) {
      if (id !== 'normal') {
        app.scenario = 'normal';
        pushAlert('info', 'Essai terminé', 'Conditions de référence rétablies, moteur stabilisé.', Date.now());
        renderTests();
      }
      return;
    }

    app.scenario = id;
    renderTests();

    if (id === 'imbalance') {
      pushAlert('info', 'Essai 2', 'Rondelles de lestage fixées sur le disque — surveillance des vibrations.', Date.now());
    } else if (id === 'overheat') {
      pushAlert('info', 'Essai 3', 'Poche chauffante appliquée près de la carcasse — surveillance de la température.', Date.now());
    } else {
      pushAlert('info', 'Essai 1', 'Retour aux conditions de référence.', Date.now());
    }
  }

  /* ---------- Graphique -------------------------------------------------- */

  function hexA(hex, alpha) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function niceTicks(min, max, count = 5) {
    const span = Math.abs(max - min) || 1;
    const raw = span / count;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const norm = raw / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    const start = Math.ceil(min / step) * step;
    const ticks = [];
    for (let v = start; v <= max + step * 0.001; v += step) {
      ticks.push(Number(v.toFixed(8)));
    }
    return ticks;
  }

  function decimate(points, metric, columns) {
    if (points.length <= columns * 1.6) return points;

    const perBucket = points.length / columns;
    const out = [];
    for (let i = 0; i < points.length; i += perBucket) {
      const end = Math.min(points.length, Math.ceil(i + perBucket));
      const start = Math.floor(i);
      let minP = points[start];
      let maxP = points[start];
      let minV = getValue(minP, metric.key);
      let maxV = minV;

      for (let j = start + 1; j < end; j += 1) {
        const p = points[j];
        const v = getValue(p, metric.key);
        if (v < minV) { minV = v; minP = p; }
        if (v > maxV) { maxV = v; maxP = p; }
      }

      if (minP.ts <= maxP.ts) {
        if (out[out.length - 1] !== minP) out.push(minP);
        if (maxP !== minP && out[out.length - 1] !== maxP) out.push(maxP);
      } else {
        if (out[out.length - 1] !== maxP) out.push(maxP);
        if (minP !== maxP && out[out.length - 1] !== minP) out.push(minP);
      }
    }
    return out;
  }

  class TrendChart {
    constructor(canvas, wrap, tip) {
      this.canvas = canvas;
      this.wrap = wrap;
      this.tip = tip;
      this.ctx = canvas.getContext('2d');
      this.w = 0;
      this.h = 0;
      this.metric = METRIC_BY_KEY.temperature;
      this.points = [];
      this.from = Date.now() - app.range;
      this.hoverX = null;

      this.resize = this.resize.bind(this);
      new ResizeObserver(this.resize).observe(wrap);
      canvas.addEventListener('pointermove', (event) => this.onMove(event));
      canvas.addEventListener('pointerleave', () => {
        this.hoverX = null;
        this.tip.hidden = true;
        this.draw();
      });
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = rect.width;
      this.h = rect.height;
      this.canvas.width = Math.round(rect.width * dpr);
      this.canvas.height = Math.round(rect.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }

    update(metric, points, from) {
      this.metric = metric;
      this.points = points;
      this.from = from;
      this.draw();
    }

    onMove(event) {
      const rect = this.canvas.getBoundingClientRect();
      this.hoverX = event.clientX - rect.left;
      this.draw();
    }

    draw() {
      const ctx = this.ctx;
      const { w, h, metric } = this;
      if (!w || !h) return;

      ctx.clearRect(0, 0, w, h);

      const pad = { l: 44, r: 18, t: 14, b: 24 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;
      if (pw <= 0 || ph <= 0) return;

      const now = Date.now();
      const first = this.points[0];
      const last = this.points[this.points.length - 1];
      const x0 = this.from;
      const x1 = Math.max(now, last?.ts || now);
      const spanX = Math.max(1, x1 - x0);

      const yOf = (v) => pad.t + ph - ((v - metric.min) / (metric.max - metric.min)) * ph;
      const xOf = (ts) => pad.l + ((ts - x0) / spanX) * pw;

      // grille horizontale
      const ticks = niceTicks(metric.min, metric.max, 5);
      ctx.font = '9px "JetBrains Mono", Consolas, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const value of ticks) {
        const y = Math.round(yOf(value)) + 0.5;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(122, 160, 174, 0.10)';
        ctx.lineWidth = 1;
        ctx.moveTo(pad.l, y);
        ctx.lineTo(pad.l + pw, y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(122, 160, 174, 0.62)';
        ctx.fillText(fmt(value, metric.tick), pad.l - 8, y);
      }

      // grille verticale
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const xTicks = 5;
      for (let i = 0; i <= xTicks; i += 1) {
        const ts = x0 + (spanX * i) / xTicks;
        const x = Math.round(xOf(ts)) + 0.5;
        if (i > 0 && i < xTicks) {
          ctx.beginPath();
          ctx.strokeStyle = 'rgba(122, 160, 174, 0.065)';
          ctx.moveTo(x, pad.t);
          ctx.lineTo(x, pad.t + ph);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(122, 160, 174, 0.55)';
        ctx.fillText(fmtHM(ts), x, pad.t + ph + 8);
      }

      if (!first || !last) {
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(122, 160, 174, 0.5)';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillText('En attente de mesures…', pad.l + pw / 2, pad.t + ph / 2);
        return;
      }

      // seuil
      const thresholdY = Math.round(yOf(metric.crit)) + 0.5;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 92, 92, 0.42)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.l, thresholdY);
      ctx.lineTo(pad.l + pw, thresholdY);
      ctx.stroke();
      ctx.restore();

      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.font = '8px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = 'rgba(255, 120, 120, 0.78)';
      ctx.fillText(`SEUIL ${fmt(metric.crit, metric.decimals)} ${metric.unit}`, pad.l + pw, thresholdY - 4);

      // tracé
      const sampled = decimate(this.points, metric, pw);
      const linePath = new Path2D();
      let lastX = pad.l;
      let lastY = pad.t + ph;

      sampled.forEach((point, i) => {
        const px = xOf(point.ts);
        const py = yOf(getValue(point, metric.key));
        if (i === 0) linePath.moveTo(px, py);
        else linePath.lineTo(px, py);
        lastX = px;
        lastY = py;
      });

      if (sampled.length > 1) {
        const fill = new Path2D(linePath);
        fill.lineTo(lastX, pad.t + ph);
        fill.lineTo(xOf(sampled[0].ts), pad.t + ph);
        fill.closePath();

        const gradient = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
        gradient.addColorStop(0, hexA(metric.color, 0.26));
        gradient.addColorStop(0.7, hexA(metric.color, 0.05));
        gradient.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gradient;
        ctx.fill(fill);

        ctx.save();
        ctx.strokeStyle = metric.color;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.shadowColor = hexA(metric.color, 0.45);
        ctx.shadowBlur = 7;
        ctx.stroke(linePath);
        ctx.restore();
      }

      // point courant
      const lastValue = getValue(last, metric.key);
      const lx = xOf(last.ts);
      const ly = yOf(lastValue);
      ctx.beginPath();
      ctx.fillStyle = hexA(metric.color, 0.18);
      ctx.arc(lx, ly, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = metric.color;
      ctx.arc(lx, ly, 3, 0, Math.PI * 2);
      ctx.fill();

      // curseur
      if (this.hoverX != null && this.hoverX >= pad.l && this.hoverX <= pad.l + pw) {
        let nearest = this.points[0];
        const target = x0 + ((this.hoverX - pad.l) / pw) * spanX;
        let best = Infinity;
        for (const point of this.points) {
          const d = Math.abs(point.ts - target);
          if (d < best) { best = d; nearest = point; }
        }

        const hx = xOf(nearest.ts);
        const hv = getValue(nearest, metric.key);
        const hy = yOf(hv);

        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(228, 237, 240, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, pad.t);
        ctx.lineTo(hx, pad.t + ph);
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.fillStyle = '#0b1114';
        ctx.arc(hx, hy, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.strokeStyle = metric.color;
        ctx.lineWidth = 1.5;
        ctx.arc(hx, hy, 4, 0, Math.PI * 2);
        ctx.stroke();

        const level = levelFor(metric, hv);
        this.tip.innerHTML = `
          <span class="tip-time">${fmtClock(nearest.ts)}</span>
          <strong style="color:${metric.color}">${fmt(hv, metric.decimals)} ${metric.unit}</strong>
          <span class="tip-state">${LEVEL_LABEL[level]}</span>`;
        const tipW = 118;
        const localX = hx + 12 + tipW > w ? hx - tipW - 12 : hx + 12;
        this.tip.style.left = `${Math.max(6, localX + this.canvas.offsetLeft)}px`;
        this.tip.style.top = `${Math.max(6, Math.min(h - 74, hy - 34) + this.canvas.offsetTop)}px`;
        this.tip.hidden = false;
      }
    }
  }

  const chart = new TrendChart(el.chart, el.chartWrap, el.chartTip);

  /* ---------- Vue graphique ---------------------------------------------- */

  function renderTabs() {
    el.tabs.innerHTML = METRICS.map((metric) => `
      <button type="button" class="tab" role="tab" data-key="${metric.key}"
        style="--tab-color:${metric.color}"
        aria-selected="${app.view === metric.key}">${metric.tab}</button>
    `).join('');

    el.tabs.addEventListener('click', (event) => {
      const tab = event.target.closest('.tab');
      if (tab) selectMetric(tab.dataset.key);
    });
  }

  function selectMetric(key) {
    if (!METRIC_BY_KEY[key]) return;
    app.view = key;
    for (const tab of el.tabs.querySelectorAll('.tab')) {
      tab.setAttribute('aria-selected', String(tab.dataset.key === key));
    }
    for (const [id, node] of readoutNodes) {
      node.root.classList.toggle('is-active', id === key);
      node.root.setAttribute('aria-pressed', String(id === key));
    }
    updateChart();
  }

  function updateChart() {
    const metric = METRIC_BY_KEY[app.view];
    const from = Date.now() - app.range;
    const points = app.points.filter((p) => p.ts >= from);
    chart.update(metric, points, from);

    const values = points
      .map((p) => getValue(p, metric.key))
      .filter((v) => Number.isFinite(v));
    const last = values[values.length - 1];
    const min = values.length ? Math.min(...values) : NaN;
    const max = values.length ? Math.max(...values) : NaN;
    const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN;

    el.chartValue.textContent = fmt(last, metric.decimals);
    el.chartUnit.textContent = metric.unit;
    el.statThreshold.textContent = `${fmt(metric.crit, metric.decimals)} ${metric.unit}`;
    el.statAvg.textContent = `${fmt(avg, metric.decimals)} ${metric.unit}`;
    el.statMin.textContent = `${fmt(min, metric.decimals)} ${metric.unit}`;
    el.statMax.textContent = `${fmt(max, metric.decimals)} ${metric.unit}`;

    el.chart.setAttribute('aria-label',
      `${metric.label} — minimum ${fmt(min, metric.decimals)}, moyenne ${fmt(avg, metric.decimals)}, ` +
      `maximum ${fmt(max, metric.decimals)} ${metric.unit} sur la période sélectionnée.`);
  }

  /* ---------- Transitions & ingestion ------------------------------------ */

  function handleTransitions(point, result) {
    const now = Date.now();

    for (const metric of METRICS) {
      const value = getValue(point, metric.key);
      const level = levelFor(metric, value);
      const previous = app.prevLevels[metric.key] || 'normal';

      if (RANK[level] > RANK[previous]) {
        const lastLog = app.lastAlertAt[metric.key] || 0;
        if (level === 'critical' || now - lastLog > 20000) {
          app.lastAlertAt[metric.key] = now;
          const issue = { metric, value, level };
          pushAlert(level, metric.label, issueSentence(issue).replace(/\.$/, ''), now);
        }
      }

      app.prevLevels[metric.key] = level;
    }

    if (result.level === 'normal' && app.level !== 'normal') {
      pushAlert('info', 'Retour normal', 'Tous les paramètres sont revenus dans les limites.', now);
    }
  }

  function ingest(point) {
    if (!point) return;

    for (const metric of METRICS) {
      if (!Number.isFinite(getValue(point, metric.key))) return;
    }

    app.lastSampleAt = Date.now();
    app.points.push(point);

    const cutoff = Date.now() - HISTORY_SPAN;
    while (app.points.length > MAX_POINTS || (app.points.length && app.points[0].ts < cutoff)) {
      app.points.shift();
    }

    const result = evaluate(point);
    handleTransitions(point, result);
    updateStatus(point, result);
    updateReadouts(point);
    updateThresholds(point);
    updateChart();
    app.issues = result.issues;
  }

  function normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const pick = (...names) => {
      for (const name of names) {
        if (raw[name] != null && raw[name] !== '') {
          const value = Number(raw[name]);
          if (Number.isFinite(value)) return value;
        }
      }
      return NaN;
    };

    let ts = Date.now();
    if (raw.ts != null) {
      const numeric = Number(raw.ts);
      if (Number.isFinite(numeric)) ts = numeric < 1e12 ? numeric * 1000 : numeric;
    } else if (raw.timestamp != null) {
      const numeric = Number(raw.timestamp);
      if (Number.isFinite(numeric)) ts = numeric < 1e12 ? numeric * 1000 : numeric;
    }

    const previous = app.points[app.points.length - 1] || {};
    const values = {
      temperature: pick('temperature', 'temp', 't'),
      vibration: pick('vibration', 'vib', 'v'),
      current: pick('current', 'courant', 'i'),
      voltage: pick('voltage', 'tension', 'u'),
      rpm: pick('rpm', 'speed', 'vitesse'),
    };

    for (const key of Object.keys(values)) {
      if (!Number.isFinite(values[key])) {
        if (previous[key] != null) values[key] = previous[key];
        else return null;
      }
    }

    return { ts, ...values };
  }

  /* ---------- Liaison ---------------------------------------------------- */

  function updateChip() {
    const label = app.source === 'demo' ? 'SIMULATION' : 'ESP32';
    const detail = app.source === 'demo' ? 'données locales' : app.source === 'http' ? 'HTTP · 1 Hz' : 'WebSocket';
    el.linkText.textContent = app.online ? label : 'HORS LIGNE';
    el.linkDetail.textContent = app.online ? detail : 'reconnexion…';
    el.linkChip.classList.toggle('is-offline', !app.online);
  }

  function setOnline(online) {
    if (app.online === online) return;
    app.online = online;
    updateChip();
    if (online) {
      pushAlert('info', 'Liaison', 'Connexion rétablie avec l\u2019ESP32.', Date.now());
    } else {
      pushAlert('warning', 'Liaison', 'Perte de connexion — dernière mesure conservée.', Date.now());
    }
  }

  function startDemo() {
    app.source = 'demo';
    app.online = true;
    updateChip();

    const tick = () => {
      simStep(1);
      ingest(simSample());
    };

    tick();
    window.setInterval(tick, 1000);
  }

  function startHttp(url) {
    app.source = 'http';
    updateChip();
    let first = true;

    const poll = async () => {
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        const raw = Array.isArray(payload) ? payload[payload.length - 1] : payload;
        const point = normalize(raw);
        if (!point) throw new Error('Données incomplètes');

        setOnline(true);
        ingest(point);

        if (first) {
          first = false;
          pushAlert('info', 'Liaison', `Télémétrie ESP32 connectée — ${url}`, Date.now());
        }
      } catch {
        setOnline(false);
      }
      window.setTimeout(poll, 1000);
    };

    poll();
  }

  function startWs(url) {
    app.source = 'ws';
    updateChip();
    let retry = 1000;

    const connect = () => {
      let socket;
      try {
        socket = new WebSocket(url);
      } catch {
        window.setTimeout(connect, 4000);
        return;
      }

      socket.addEventListener('open', () => {
        retry = 1000;
        setOnline(true);
        pushAlert('info', 'Liaison', 'Flux WebSocket ESP32 connecté.', Date.now());
      });

      socket.addEventListener('message', (event) => {
        try {
          const payload = JSON.parse(event.data);
          const raw = Array.isArray(payload) ? payload[payload.length - 1] : payload;
          const point = normalize(raw);
          if (point) {
            setOnline(true);
            ingest(point);
          }
        } catch {
          /* trame ignorée */
        }
      });

      socket.addEventListener('close', () => {
        setOnline(false);
        window.setTimeout(connect, retry);
        retry = Math.min(retry * 1.7, 15000);
      });

      socket.addEventListener('error', () => socket.close());
    };

    connect();
  }

  /* ---------- Horloge & export ------------------------------------------- */

  function tickClock() {
    const now = Date.now();
    el.clockTime.textContent = fmtClock(now);
    el.clockDate.textContent = dateFmt.format(new Date(now));
    el.uptime.textContent = fmtDuration(now - app.startedAt);
  }

  function exportCsv() {
    if (!app.points.length) return;
    const header = 'horodatage,temperature_C,vibration_g,courant_A,tension_V,vitesse_tr_min\n';
    const rows = app.points.map((point) => [
      new Date(point.ts).toISOString(),
      point.temperature.toFixed(2),
      point.vibration.toFixed(3),
      point.current.toFixed(3),
      point.voltage.toFixed(3),
      Math.round(point.rpm),
    ].join(',')).join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    link.href = URL.createObjectURL(blob);
    link.download = `smart-motor-guardian-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }

  /* ---------- Démarrage -------------------------------------------------- */

  function boot() {
    const params = new URLSearchParams(window.location.search);
    const source = (params.get('source') || 'demo').toLowerCase();
    const url = params.get('url');
    const live = (source === 'http' || source === 'ws') && Boolean(url);

    app.points = live ? [] : seedHistory();
    const last = app.points[app.points.length - 1] || null;

    if (last) {
      sim.base = {
        temperature: last.temperature,
        vibration: last.vibration,
        current: last.current,
        voltage: last.voltage,
        rpm: last.rpm,
      };
    }

    app.startedAt = Date.now();
    if (!live) seedAlerts();

    renderTabs();
    renderReadouts();
    renderDomains();
    renderThresholds();
    renderTests();
    renderAlerts();

    if (last) {
      for (const metric of METRICS) {
        app.prevLevels[metric.key] = levelFor(metric, getValue(last, metric.key));
      }
      updateStatus(last, evaluate(last));
      updateReadouts(last);
      updateThresholds(last);
    } else {
      updateStatus(null, { level: 'normal', issues: [] });
      el.stateMsg.textContent = 'En attente de la première trame ESP32…';
      el.railMsg.textContent = 'Connexion à l\u2019ESP32…';
      el.lastIncident.textContent = '—';
    }

    updateChart();
    tickClock();

    el.rangeSel.addEventListener('change', () => {
      app.range = Number(el.rangeSel.value);
      updateChart();
    });

    el.ackBtn.addEventListener('click', acknowledge);

    el.tests.addEventListener('click', (event) => {
      const button = event.target.closest('[data-test]');
      if (button) setScenario(button.dataset.test);
    });

    el.csvBtn.addEventListener('click', exportCsv);

    window.setInterval(tickClock, 1000);
    pushAlert('info', 'Session', live
      ? 'Connexion à la source de télémétrie…'
      : 'Supervision ouverte — historique de 12 h chargé.', Date.now());

    if (source === 'http' && url) {
      startHttp(url);
    } else if (source === 'ws' && url) {
      startWs(url);
    } else {
      startDemo();
    }
  }

  boot();
})();


