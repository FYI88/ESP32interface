/* ==========================================================================
   Smart Motor Guardian — supervision v2
   JavaScript natif, sans dépendance. Compatible hébergement ESP32 (LittleFS).
   Vue d'ensemble (3D + Grafana + automatisme) et labo 3D plein écran.
   ========================================================================== */
(() => {
  'use strict';

  /* ---------- Raccourcis & formats -------------------------------------- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const nfCache = new Map();
  function fmt(value, decimals = 0) {
    if (!Number.isFinite(value)) return '—';
    if (!nfCache.has(decimals)) {
      nfCache.set(decimals, new Intl.NumberFormat('fr-FR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
    }
    return nfCache.get(decimals).format(value);
  }
  const clockFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const hmFmt = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const dateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
  const fmtClock = (ts) => clockFmt.format(new Date(ts));
  const fmtHM = (ts) => hmFmt.format(new Date(ts));
  const fmtMs = (ts) => `${fmtClock(ts)}.${String(new Date(ts).getMilliseconds()).padStart(3, '0')}`;

  function fmtAgo(ts) {
    if (!ts) return '—';
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 45) return "à l'instant";
    const m = Math.round(s / 60);
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60);
    return h < 24 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
  }
  function fmtDuration(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    return [Math.floor(t / 3600), Math.floor((t % 3600) / 60), t % 60].map((n) => String(n).padStart(2, '0')).join(':');
  }
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rnd = (amp) => (Math.random() * 2 - 1) * amp;
  function hexA(hex, a) {
    const h = hex.replace('#', '');
    return `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}, ${a})`;
  }

  /* ---------- Métriques ---------------------------------------------------
     Seuils calés sur le matériel : ZGB37RG 12 V / 300 tr/min, alimentation
     12 V 5 A, fusibles 5 A. Tension et vitesse sont surveillées des deux côtés. */

  const METRICS = [
    { key: 'temperature', label: 'Température', short: 'TEMP', tab: 'Temp.', sensor: 'DS18B20', unit: '°C', decimals: 1, color: '#ff8a4c',
      warnHi: 50, critHi: 65, min: 20, max: 90 },
    { key: 'vibration', label: 'Vibrations', short: 'VIB', tab: 'Vib.', sensor: 'MPU6050', unit: 'g', decimals: 2, color: '#7be0a8',
      warnHi: 0.35, critHi: 0.7, min: 0, max: 1.2 },
    { key: 'current', label: 'Courant', short: 'I', tab: 'Courant', sensor: 'INA226', unit: 'A', decimals: 2, color: '#69c8ff',
      warnHi: 1.2, critHi: 2, min: 0, max: 3 },
    { key: 'voltage', label: 'Tension', short: 'U', tab: 'Tension', sensor: 'INA226', unit: 'V', decimals: 2, color: '#9eb0ff',
      warnLo: 11, critLo: 10, warnHi: 13, critHi: 14, min: 8, max: 15 },
    { key: 'rpm', label: 'Vitesse', short: 'N', tab: 'Vitesse', sensor: 'TCRT5000', unit: 'tr/min', decimals: 0, color: '#b9e986',
      warnLo: 270, critLo: 240, warnHi: 330, critHi: 360, min: 0, max: 400 },
    { key: 'power', label: 'Puissance', short: 'P', tab: 'Puiss.', sensor: 'U × I', unit: 'W', decimals: 1, color: '#ffc46b',
      warnHi: 15, critHi: 24, min: 0, max: 30, derived: true },
  ];
  const METRIC_BY_KEY = Object.fromEntries(METRICS.map((m) => [m.key, m]));
  const RAW_KEYS = ['temperature', 'vibration', 'current', 'voltage', 'rpm'];

  const DOMAINS = [
    { id: 'thermal', label: 'Thermique', keys: ['temperature'] },
    { id: 'mechanical', label: 'Mécanique', keys: ['vibration', 'rpm'] },
    { id: 'electrical', label: 'Électrique', keys: ['current', 'voltage', 'power'] },
  ];

  const RANK = { normal: 0, warning: 1, critical: 2 };
  const LEVELS = ['normal', 'warning', 'critical'];
  const LEVEL_LABEL = { normal: 'NORMAL', warning: 'WARNING', critical: 'CRITICAL' };
  const LEVEL_FR = { normal: 'Nominal', warning: 'Anomalie', critical: 'Défaut' };
  const LEVEL_SHORT = { normal: 'OK', warning: 'Alerte', critical: 'Critique' };
  const GF = { normal: '#73bf69', warning: '#ff9830', critical: '#f2495c' };
  const STEP_FOR = { normal: 1, warning: 2, critical: 3 };

  const HISTORY_SPAN = 12 * 3600 * 1000;
  const SEED_STEP = 5000;
  const MAX_POINTS = 11000;

  /* ---------- État applicatif ------------------------------------------- */

  const app = {
    points: [],
    view: 'temperature',
    range: 1800000,
    level: 'normal',      // niveau affiché (mémorisation comprise)
    raw: { level: 'normal', issues: [] },
    latched: false,       // X3 mémorisée
    latchAcked: false,    // acquittée, en attente du retour des mesures
    step: 0,
    prevLevels: {},
    lastAlertAt: {},
    lastIncident: null,
    unacked: 0,
    scenario: 'normal',
    alerts: [],
    alertSeq: 0,
    source: 'demo',
    online: true,
    startedAt: Date.now(),
    serialPaused: false,
    sound: false,
    labOpen: false,
  };
  const CAPTURE_DB = 'smg-telemetry-capture';
  const CAPTURE_STORE = 'samples';
  const CAPTURE_LIMIT = 50000;
  let captureDbPromise = null;
  let captureActive = false;
  let captureCount = 0;
  let captureWrites = 0;

  /* ---------- Simulation physique ---------------------------------------- */

  const TARGETS = {
    normal: { temperature: 41.5, vibration: 0.13, current: 0.82, voltage: 12.05, rpm: 296 },
    imbalance: { temperature: 44, vibration: 0.52, current: 0.97, voltage: 12.0, rpm: 287 },
    overheat: { temperature: 74, vibration: 0.14, current: 0.86, voltage: 12.04, rpm: 295 },
  };
  const TAU = { temperature: 9, vibration: 2.4, current: 3.5, voltage: 2, rpm: 3.5 };
  const NOISE = { temperature: 0.1, vibration: 0.008, current: 0.012, voltage: 0.008, rpm: 1.2 };
  const sim = { t: 0, base: { ...TARGETS.normal } };

  function getValue(point, key) {
    if (!point) return NaN;
    return key === 'power' ? point.voltage * point.current : point[key];
  }
  const pt = (ts, v) => ({ ts, temperature: v.temperature, vibration: v.vibration, current: v.current, voltage: v.voltage, rpm: v.rpm });

  const INCIDENT_AGO = 22 * 60000;

  function seedHistory() {
    const now = Date.now();
    const incidentAt = now - INCIDENT_AGO;
    const out = [];
    for (let i = Math.floor(HISTORY_SPAN / SEED_STEP); i >= 0; i -= 1) {
      const ts = now - i * SEED_STEP;
      const t = ts / 1000;
      const m = (ts - incidentAt) / 60000;
      const bump = Math.exp(-(m * m) / (2 * 1.6 * 1.6));
      out.push(pt(ts, {
        temperature: 41.3 + 1.1 * Math.sin(t / 2100) + 0.4 * Math.sin(t / 470) + rnd(0.12) + bump * 3.4,
        vibration: 0.13 + 0.018 * Math.sin(t / 95) + 0.008 * Math.sin(t / 13) + rnd(0.006) + bump * 0.43,
        current: 0.82 + 0.03 * Math.sin(t / 510) + rnd(0.01) + bump * 0.12,
        voltage: 12.05 + 0.03 * Math.sin(t / 730) + rnd(0.006),
        rpm: 296 + 3 * Math.sin(t / 310) + rnd(1.5) - bump * 9,
      }));
    }
    return out;
  }
  function simStep(seconds) {
    sim.t += seconds;
    const target = TARGETS[app.scenario];
    for (const key of RAW_KEYS) sim.base[key] += (target[key] - sim.base[key]) * (1 - Math.exp(-seconds / TAU[key]));
  }
  function simSample() {
    const t = sim.t, b = sim.base;
    return pt(Date.now(), {
      temperature: b.temperature + 0.25 * Math.sin(t / 37) + rnd(NOISE.temperature),
      vibration: Math.max(0, b.vibration + 0.01 * Math.sin(t / 4.7) + 0.004 * Math.sin(t / 1.3) + rnd(NOISE.vibration)),
      current: b.current + 0.02 * Math.sin(t / 9) + rnd(NOISE.current),
      voltage: b.voltage + 0.012 * Math.sin(t / 9 + 1) + rnd(NOISE.voltage),
      rpm: b.rpm + 1.5 * Math.sin(t / 6) + rnd(NOISE.rpm),
    });
  }

  /* ---------- Évaluation des seuils (deux côtés) ------------------------- */

  function levelFor(m, v) {
    if (!Number.isFinite(v)) return 'normal';
    if ((m.critHi != null && v >= m.critHi) || (m.critLo != null && v <= m.critLo)) return 'critical';
    if ((m.warnHi != null && v >= m.warnHi) || (m.warnLo != null && v <= m.warnLo)) return 'warning';
    return 'normal';
  }
  const sideFor = (m, v) => (m.warnLo != null && v <= m.warnLo ? 'lo' : 'hi');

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

  const PHRASE = {
    temperature: { hi: 'Échauffement carcasse' },
    vibration: { hi: 'Vibrations anormales' },
    current: { hi: 'Surintensité' },
    voltage: { hi: 'Surtension', lo: 'Sous-tension' },
    rpm: { hi: 'Survitesse', lo: 'Vitesse insuffisante' },
    power: { hi: 'Puissance élevée' },
  };
  function issueSentence({ metric, value, level }) {
    const side = sideFor(metric, value);
    const th = side === 'lo' ? (level === 'critical' ? metric.critLo : metric.warnLo) : (level === 'critical' ? metric.critHi : metric.warnHi);
    const which = level === 'critical' ? 'critique' : "d'alerte";
    return `${PHRASE[metric.key][side]} — ${fmt(value, metric.decimals)} ${metric.unit} (seuil ${which} ${fmt(th, metric.decimals)} ${metric.unit}).`;
  }
  function stateMessage() {
    if (app.level === 'normal') return 'Tous les paramètres sont dans les limites de fonctionnement.';
    const main = app.raw.issues[0];
    if (app.latched && app.raw.level !== 'critical') {
      return app.latchAcked ? 'Défaut acquitté — réarmement dès le retour des mesures sous les seuils.'
        : 'Défaut critique mémorisé — mesures revenues, acquitter pour réarmer.';
    }
    const s = main ? issueSentence(main) : 'Anomalie détectée.';
    return app.level === 'critical' ? `${s} Arrêt recommandé.` : s;
  }

  /* ---------- Journal ---------------------------------------------------- */

  function pushAlert(level, title, text, ts = Date.now(), silent = false) {
    app.alerts.unshift({ id: ++app.alertSeq, ts, level, title, text });
    if (app.alerts.length > 60) app.alerts.length = 60;
    if (!silent && level !== 'info') app.unacked += 1;
    if (level !== 'info') app.lastIncident = { ts, title };
    if (!silent) renderAlerts();
  }
  function seedAlerts() {
    const now = Date.now(), at = now - INCIDENT_AGO;
    pushAlert('info', 'Système', 'Démarrage de la supervision — 5 modules initialisés.', now - 6.2 * 3600000, true);
    pushAlert('info', 'Auto-test', 'DS18B20, MPU6050, INA226, TCRT5000 et SSD1306 répondent.', now - 41 * 60000, true);
    pushAlert('warning', 'Vibrations', '0,56 g — seuil d\u2019alerte 0,35 g franchi, surveillance renforcée.', at, true);
    pushAlert('info', 'Retour normal', 'Vibrations revenues sous le seuil après 3 min.', at + 180000, true);
    pushAlert('info', 'Liaison', 'Wi-Fi stable — RSSI −52 dBm, 0 paquet perdu.', now - 9 * 60000, true);
  }

  /* ---------- Références DOM --------------------------------------------- */

  const el = {
    body: document.body, page: $('#page'),
    rail: $('#systemRail'), railState: $('#railState'), railMsg: $('#railMsg'), railStep: $('#railStep'),
    uptime: $('#uptime'), ackBtn: $('#ackBtn'), ackCount: $('#ackCount'), soundBtn: $('#soundBtn'),
    clockTime: $('#clockTime'), clockDate: $('#clockDate'),
    linkChip: $('#linkChip'), linkText: $('#linkText'), linkDetail: $('#linkDetail'), linkSpin: $('#linkSpin'),
    statePanel: $('#statePanel'), stateLabel: $('#stateLabel'), stateHint: $('#stateHint'), stateStep: $('#stateStep'),
    stateMsg: $('#stateMsg'), buzzer: $('#buzzer'), leaders: $('#leaders'), domains: $('#domains'), lastIncident: $('#lastIncident'),
    oledScreen: $('#oledScreen'), oledState: $('#oledState'), oledTemp: $('#oledTemp'), oledVib: $('#oledVib'),
    oledCur: $('#oledCur'), oledVolt: $('#oledVolt'), oledRpm: $('#oledRpm'),
    motorTag: $('#motorTag'), viewport: $('#viewport'), vpSlot: $('#vpSlot'), scene: $('#scene'), vpHud: $('#vpHud'), vpFallback: $('#vpFallback'),
    openLab: $('#openLab'),
    gauges: $('#gauges'), minis: $('#minis'), tabs: $('#metricTabs'), rangeSel: $('#rangeSel'), trendMeta: $('#trendMeta'),
    tsTitle: $('#tsTitle'), lgSwatch: $('#lgSwatch'), lgName: $('#lgName'),
    statLast: $('#statLast'), statAvg: $('#statAvg'), statMin: $('#statMin'), statMax: $('#statMax'), statThreshold: $('#statThreshold'),
    chartWrap: $('#chartWrap'), chart: $('#chart'), chartTip: $('#chartTip'),
    log: $('#log'), eventCount: $('#eventCount'), csvBtn: $('#csvBtn'),
    deviceUrl: $('#deviceUrl'), connectBtn: $('#connectBtn'), demoBtn: $('#demoBtn'), connectionHint: $('#connectionHint'),
    captureCount: $('#captureCount'), captureStatus: $('#captureStatus'), captureBtn: $('#captureBtn'), captureViewBtn: $('#captureViewBtn'), captureView: $('#captureView'), captureRows: $('#captureRows'), captureExportBtn: $('#captureExportBtn'), captureClearBtn: $('#captureClearBtn'),
    synoptic: $('#synoptic'), grafcet: $('#grafcet'), grafcetTag: $('#grafcetTag'),
    serial: $('#serial'), serialPause: $('#serialPause'), serialClear: $('#serialClear'),
    thresholdBody: $('#thresholdBody'), tests: $('#tests'), benchTag: $('#benchTag'), benchNote: $('#benchNote'), bom: $('#bom'),
    footSource: $('#footSource'),
    lab: $('#lab'), labStage: $('#labStage'), closeLab: $('#closeLab'), labState: $('#labState'),
    labHud: $('#labHud'), labGf: $('#labGf'), labBom: $('#labBom'), labBomBtn: $('#labBomBtn'), labCam: $('#labCam'),
    labEss: $('#labEss'), labPlat: $('#labPlat'), labLay: $('#labLay'),
    labZoomIn: $('#labZoomIn'), labZoomOut: $('#labZoomOut'), labReset: $('#labReset'),
  };

  function captureDb() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB indisponible'));
    if (!captureDbPromise) captureDbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(CAPTURE_DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(CAPTURE_STORE, { keyPath: 'id', autoIncrement: true });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Ouverture du journal impossible'));
    });
    return captureDbPromise;
  }
  function renderCapture() {
    el.captureCount.textContent = `${captureCount} trame${captureCount > 1 ? 's' : ''} enregistrée${captureCount > 1 ? 's' : ''}`;
    el.captureStatus.textContent = captureActive ? `Capture en cours · ${app.source === 'demo' ? 'simulation' : 'ESP32'}` : 'Capture arrêtée';
    el.captureBtn.textContent = captureActive ? 'Arrêter la capture' : 'Démarrer la capture';
    el.captureBtn.disabled = !captureActive && captureWrites > 0;
    el.captureBtn.setAttribute('aria-pressed', String(captureActive));
    el.captureViewBtn.disabled = captureCount === 0;
    el.captureExportBtn.disabled = captureCount === 0;
    el.captureClearBtn.disabled = captureActive || captureWrites > 0 || captureCount === 0;
  }
  async function toggleCapture() {
    if (captureActive) { captureActive = false; renderCapture(); return; }
    try {
      const db = await captureDb();
      const tx = db.transaction(CAPTURE_STORE, 'readonly');
      const count = await new Promise((resolve, reject) => {
        const req = tx.objectStore(CAPTURE_STORE).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      captureCount = count;
      if (captureCount >= CAPTURE_LIMIT) throw new Error('Limite de 50 000 trames atteinte. Exportez le journal pour continuer.');
      captureActive = true;
      renderCapture();
    } catch (err) {
      el.captureStatus.textContent = err.message || 'Stockage local indisponible';
    }
  }
  function capturePoint(point) {
    if (!captureActive) return;
    if (captureCount + captureWrites >= CAPTURE_LIMIT) {
      captureActive = false;
      el.captureStatus.textContent = 'Limite atteinte · exportez le journal';
      renderCapture();
      return;
    }
    captureWrites += 1;
    captureDb().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(CAPTURE_STORE, 'readwrite');
      tx.objectStore(CAPTURE_STORE).add({
        receivedAt: Date.now(), deviceTimestamp: point.ts, source: app.source, state: app.level,
        temperature: point.temperature, vibration: point.vibration, current: point.current,
        voltage: point.voltage, rpm: point.rpm, power: point.voltage * point.current,
        rawFrame: point.rawFrame || JSON.stringify({ ts: point.ts, temperature: point.temperature, vibration: point.vibration, current: point.current, voltage: point.voltage, rpm: point.rpm }),
      });
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error('Écriture impossible'));
      tx.onabort = () => reject(tx.error || new Error('Écriture annulée'));
    })).then(() => {
      captureCount += 1;
      if (captureCount % 10 === 0) {
        renderCapture();
        if (!el.captureView.hidden) renderCaptureRows();
      }
    }).catch((err) => {
      captureActive = false;
      el.captureStatus.textContent = err.message || 'Erreur de stockage';
      renderCapture();
    }).finally(() => { captureWrites = Math.max(0, captureWrites - 1); if (!captureWrites) renderCapture(); });
  }
  async function exportCapture() {
    try {
      const db = await captureDb();
      const records = await new Promise((resolve, reject) => {
        const tx = db.transaction(CAPTURE_STORE, 'readonly');
        const req = tx.objectStore(CAPTURE_STORE).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (!records.length) return;
      const head = 'heure_reception,horodatage_esp32,source,etat,temperature_C,vibration_g,courant_A,tension_V,vitesse_tr_min,puissance_W,trame_json\n';
      const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
      const rows = records.map((r) => [new Date(r.receivedAt).toISOString(), new Date(r.deviceTimestamp).toISOString(), r.source, r.state,
        r.temperature.toFixed(2), r.vibration.toFixed(3), r.current.toFixed(3), r.voltage.toFixed(3), Math.round(r.rpm), r.power.toFixed(2), csvCell(r.rawFrame || '')].join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF', head, rows], { type: 'text/csv;charset=utf-8' }));
      a.download = `smg-journal-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err) { el.captureStatus.textContent = err.message || 'Export impossible'; }
  }
  async function renderCaptureRows() {
    try {
      const db = await captureDb();
      const records = await new Promise((resolve, reject) => {
        const tx = db.transaction(CAPTURE_STORE, 'readonly');
        const req = tx.objectStore(CAPTURE_STORE).getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      el.captureRows.innerHTML = records.slice(-100).reverse().map((r) => `
        <li><time>${esc(new Date(r.receivedAt).toLocaleString('fr-FR'))}</time>
          <strong>${esc(r.source)} · ${esc(r.state)}</strong>
          <span>T ${fmt(r.temperature, 1)} °C · Vib. ${fmt(r.vibration, 3)} g · I ${fmt(r.current, 2)} A · U ${fmt(r.voltage, 2)} V · ${fmt(r.rpm, 0)} tr/min · P ${fmt(r.power, 1)} W</span>
          <details><summary>Trame JSON</summary><pre>${esc(r.rawFrame || '')}</pre></details></li>`).join('') || '<li class="capture-empty">Aucune trame capturée pour le moment.</li>';
    } catch (err) { el.captureRows.innerHTML = `<li class="capture-empty">${esc(err.message || 'Lecture impossible')}</li>`; }
  }
  async function toggleCaptureView() {
    const show = el.captureView.hidden;
    el.captureView.hidden = !show;
    el.captureViewBtn.textContent = show ? 'Masquer les trames' : 'Voir les trames';
    if (show) await renderCaptureRows();
  }
  async function clearCapture() {
    if (captureActive || captureWrites > 0 || !captureCount || !window.confirm('Effacer toutes les trames enregistrées dans ce navigateur ?')) return;
    try {
      const db = await captureDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(CAPTURE_STORE, 'readwrite');
        tx.objectStore(CAPTURE_STORE).clear();
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Effacement impossible'));
      });
      captureCount = 0;
      el.captureView.hidden = true;
      el.captureViewBtn.textContent = 'Voir les trames';
      el.captureRows.textContent = '';
      renderCapture();
    } catch (err) { el.captureStatus.textContent = err.message || 'Effacement impossible'; }
  }

  /* ---------- Panneau d'état : mesures en pointillés --------------------- */

  const leaderNodes = new Map();
  function renderLeaders() {
    el.leaders.innerHTML = METRICS.map((m) => `
      <li><button type="button" class="leader" data-key="${m.key}" aria-pressed="${app.view === m.key}">
        <span class="ld-dot" aria-hidden="true"></span><span class="ld-name">${m.label}</span>
        <span class="ld-fill" aria-hidden="true"></span>
        <span class="ld-val"><b data-v>—</b> ${m.unit}</span>
      </button></li>`).join('');
    for (const node of $$('.leader', el.leaders)) leaderNodes.set(node.dataset.key, { root: node, v: $('[data-v]', node) });
    el.leaders.addEventListener('click', (e) => { const b = e.target.closest('.leader'); if (b) selectMetric(b.dataset.key, true); });
  }
  function updateLeaders(point) {
    for (const m of METRICS) {
      const n = leaderNodes.get(m.key); const v = getValue(point, m.key);
      n.v.textContent = fmt(v, m.decimals); n.root.dataset.state = levelFor(m, v);
    }
  }

  const domainNodes = new Map();
  function renderDomains() {
    el.domains.innerHTML = DOMAINS.map((d) => `<span class="domain" data-domain="${d.id}" data-state="normal"><b>${d.label}</b><em data-s>OK</em></span>`).join('');
    for (const n of $$('.domain', el.domains)) domainNodes.set(n.dataset.domain, { root: n, s: $('[data-s]', n) });
  }
  function updateDomains(point) {
    for (const d of DOMAINS) {
      let level = 'normal';
      for (const k of d.keys) { const c = levelFor(METRIC_BY_KEY[k], getValue(point, k)); if (RANK[c] > RANK[level]) level = c; }
      const n = domainNodes.get(d.id); n.root.dataset.state = level; n.s.textContent = LEVEL_SHORT[level];
    }
  }

  /* ---------- État global ------------------------------------------------ */

  const buzzerMode = () => (app.level === 'critical' ? (app.latchAcked ? 'muted' : 'alarm') : app.level === 'warning' ? 'chirp' : 'off');

  function updateStatus(point) {
    const level = app.level;
    for (const node of [el.body, el.rail, el.statePanel, el.oledScreen]) node.dataset.state = level;
    el.body.dataset.buzzer = buzzerMode();
    el.railState.textContent = LEVEL_LABEL[level];
    el.stateLabel.textContent = LEVEL_LABEL[level];
    el.stateHint.textContent = app.latched && app.raw.level !== 'critical' ? 'Mémorisé' : LEVEL_FR[level];
    el.stateStep.textContent = `X${app.step}`;
    el.railStep.textContent = `X${app.step}`;
    el.stateMsg.textContent = stateMessage();
    const n = app.raw.issues.length;
    el.railMsg.textContent = level === 'normal' ? 'Surveillance active — moteur ZGB37RG 12 V'
      : level === 'warning' ? `${n} anomalie${n > 1 ? 's' : ''} détectée${n > 1 ? 's' : ''} — intervention à prévoir`
        : app.latched && app.raw.level !== 'critical' ? 'Défaut mémorisé — acquittement requis' : 'Défaut critique — arrêter le moteur';
    if (app.lastIncident) el.lastIncident.textContent = `${fmtAgo(app.lastIncident.ts)} · ${app.lastIncident.title}`;
    updateAck();
    el.labState.textContent = LEVEL_LABEL[level];
    el.labState.dataset.state = level;
    if (!point) return;
    updateLeaders(point);
    updateDomains(point);
    updateOled(point);
    el.motorTag.textContent = `${fmt(point.rpm)} tr/min`;
  }

  function updateAck() {
    el.ackBtn.disabled = app.unacked === 0 && !(app.latched && !app.latchAcked);
    el.ackCount.hidden = app.unacked === 0;
    el.ackCount.textContent = app.unacked > 9 ? '9+' : String(app.unacked);
  }

  function updateOled(p) {
    el.oledState.textContent = LEVEL_LABEL[app.level];
    el.oledTemp.textContent = `${p.temperature.toFixed(1)}C`;
    el.oledVib.textContent = `${p.vibration.toFixed(2)}G`;
    el.oledCur.textContent = `${p.current.toFixed(2)}A`;
    el.oledVolt.textContent = `${p.voltage.toFixed(1)}V`;
    el.oledRpm.textContent = `${Math.round(p.rpm)}RPM`;
  }

  /* ---------- Jauges Grafana -------------------------------------------- */

  function bands(m) {
    const stops = [m.min, m.critLo, m.warnLo, m.warnHi, m.critHi, m.max].filter((v) => v != null && v >= m.min && v <= m.max);
    const out = [];
    for (let i = 0; i < stops.length - 1; i += 1) {
      if (stops[i + 1] <= stops[i]) continue;
      out.push({ a: stops[i], b: stops[i + 1], level: levelFor(m, (stops[i] + stops[i + 1]) / 2) });
    }
    return out;
  }
  function arc(R, f0, f1) {
    if (f1 - f0 < 0.0005) f1 = f0 + 0.0005;
    const a = (d) => [50 + R * Math.cos((135 + 270 * d) * Math.PI / 180), 54 + R * Math.sin((135 + 270 * d) * Math.PI / 180)];
    const p = a(f0), q = a(f1);
    return `M${p[0].toFixed(2)} ${p[1].toFixed(2)}A${R} ${R} 0 ${(f1 - f0) * 270 > 180 ? 1 : 0} 1 ${q[0].toFixed(2)} ${q[1].toFixed(2)}`;
  }
  function gaugeSvg(m, id) {
    const f = (v) => (v - m.min) / (m.max - m.min);
    const seg = bands(m).map((b) => `<path class="g-band" stroke="${GF[b.level]}" d="${arc(45.5, f(b.a), f(b.b))}"/>`).join('');
    return `<svg viewBox="0 0 100 92" aria-hidden="true"><path class="g-track" d="${arc(36, 0, 1)}"/>${seg}
      <path class="g-val" data-g="${id}"/><text class="g-num" x="50" y="62" data-gt="${id}">—</text><text class="g-unit" x="50" y="76">${m.unit}</text></svg>`;
  }
  function setGauge(root, id, m, v) {
    const path = root.querySelector(`[data-g="${id}"]`), txt = root.querySelector(`[data-gt="${id}"]`);
    if (!path) return;
    const level = levelFor(m, v), c = GF[level];
    path.setAttribute('d', arc(36, 0, clamp((v - m.min) / (m.max - m.min), 0, 1)));
    path.setAttribute('stroke', c);
    txt.textContent = fmt(v, m.decimals); txt.setAttribute('fill', c);
  }

  function renderGauges() {
    el.gauges.innerHTML = METRICS.map((m) => `
      <button type="button" class="gf-panel gf-gauge" data-key="${m.key}" aria-pressed="${app.view === m.key}" aria-label="${m.label} — inspecter dans la tendance">
        <span class="gf-ptitle"><span>${m.label}</span><small>${m.sensor}</small></span>
        ${gaugeSvg(m, 'o-' + m.key)}
      </button>`).join('');
    el.gauges.addEventListener('click', (e) => { const b = e.target.closest('.gf-gauge'); if (b) selectMetric(b.dataset.key, true); });
  }
  function updateGauges(point) {
    for (const m of METRICS) setGauge(el.gauges, 'o-' + m.key, m, getValue(point, m.key));
  }

  /* ---------- Graphiques ------------------------------------------------- */

  function niceTicks(min, max, count = 4) {
    const span = Math.abs(max - min) || 1, raw = span / count, mag = 10 ** Math.floor(Math.log10(raw)), n = raw / mag;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
    const out = [];
    for (let v = Math.ceil(min / step) * step; v <= max + step * 0.001; v += step) out.push(Number(v.toFixed(8)));
    return out;
  }
  function since(from) {
    const P = app.points; let lo = 0, hi = P.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (P[mid].ts < from) lo = mid + 1; else hi = mid; }
    return P.slice(lo);
  }
  function decimate(points, key, columns) {
    if (points.length <= columns * 1.6) return points;
    const per = points.length / columns, out = [];
    for (let i = 0; i < points.length; i += per) {
      const s = Math.floor(i), e = Math.min(points.length, Math.ceil(i + per));
      let lo = points[s], hi = points[s], lv = getValue(lo, key), hv = lv;
      for (let j = s + 1; j < e; j += 1) { const v = getValue(points[j], key); if (v < lv) { lv = v; lo = points[j]; } if (v > hv) { hv = v; hi = points[j]; } }
      const [a, b] = lo.ts <= hi.ts ? [lo, hi] : [hi, lo];
      if (out[out.length - 1] !== a) out.push(a);
      if (b !== a) out.push(b);
    }
    return out;
  }

  /* Graphe série temporelle façon Grafana.
     mode 'big' : échelle fixe, zones de seuils, curseur ; 'mini' : auto-échelle, couleur = état. */
  class Series {
    constructor(canvas, mode, tip) {
      this.c = canvas; this.mode = mode; this.tip = tip; this.ctx = canvas.getContext('2d');
      this.w = 0; this.h = 0; this.metric = METRICS[0]; this.points = []; this.from = Date.now(); this.hoverX = null;
      new ResizeObserver(() => this.resize()).observe(canvas);
      if (tip) {
        canvas.addEventListener('pointermove', (e) => { this.hoverX = e.clientX - canvas.getBoundingClientRect().left; this.draw(); });
        canvas.addEventListener('pointerleave', () => { this.hoverX = null; tip.hidden = true; this.draw(); });
      }
    }
    resize() {
      const r = this.c.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = r.width; this.h = r.height;
      this.c.width = Math.round(r.width * dpr); this.c.height = Math.round(r.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }
    update(metric, points, from) { this.metric = metric; this.points = points; this.from = from; this.draw(); }
    draw() {
      const { ctx, w, h, metric: m, mode } = this;
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      const big = mode === 'big';
      const pad = big ? { l: 42, r: 12, t: 10, b: 22 } : { l: 32, r: 6, t: 6, b: 16 };
      const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
      if (pw <= 0 || ph <= 0) return;
      const P = this.points, last = P[P.length - 1];
      const x0 = this.from, x1 = Math.max(Date.now(), last?.ts || 0), sx = Math.max(1, x1 - x0);

      let lo = m.min, hi = m.max;
      if (!big && P.length) {
        const vs = P.map((p) => getValue(p, m.key));
        lo = Math.min(...vs); hi = Math.max(...vs);
        const minSpan = (m.max - m.min) * 0.06, c = (lo + hi) / 2;
        if (hi - lo < minSpan) { lo = c - minSpan / 2; hi = c + minSpan / 2; }
        const pd = (hi - lo) * 0.18; lo -= pd; hi += pd;
      }
      const Y = (v) => pad.t + ph - ((v - lo) / (hi - lo)) * ph;
      const X = (ts) => pad.l + ((ts - x0) / sx) * pw;

      // zones de seuil (big)
      if (big) {
        for (const b of bands(m)) {
          if (b.level === 'normal') continue;
          const ya = Y(Math.min(b.b, hi)), yb = Y(Math.max(b.a, lo));
          ctx.fillStyle = hexA(GF[b.level], b.level === 'critical' ? 0.07 : 0.045);
          ctx.fillRect(pad.l, ya, pw, yb - ya);
        }
      }
      // grille
      ctx.font = `${big ? 9.5 : 8.5}px "JetBrains Mono", Consolas, monospace`;
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.lineWidth = 1;
      for (const v of niceTicks(lo, hi, big ? 5 : 3)) {
        const y = Math.round(Y(v)) + 0.5;
        ctx.strokeStyle = 'rgba(204, 204, 220, .07)'; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + pw, y); ctx.stroke();
        ctx.fillStyle = 'rgba(204, 204, 220, .5)'; ctx.fillText(fmt(v, m.decimals > 1 ? (big ? 1 : 2) : m.decimals), pad.l - 6, y);
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const nx = big ? 6 : 2;
      for (let i = 0; i <= nx; i += 1) {
        const ts = x0 + (sx * i) / nx, x = Math.round(X(ts)) + 0.5;
        if (big && i > 0 && i < nx) { ctx.strokeStyle = 'rgba(204, 204, 220, .05)'; ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, pad.t + ph); ctx.stroke(); }
        ctx.fillStyle = 'rgba(204, 204, 220, .45)';
        ctx.textAlign = i === 0 ? 'left' : i === nx ? 'right' : 'center';
        ctx.fillText(sx <= 600000 ? fmtClock(ts).slice(3) : fmtHM(ts), i === 0 ? pad.l : x, pad.t + ph + (big ? 7 : 4));
      }
      if (!last) {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = 'rgba(204,204,220,.45)';
        ctx.fillText('En attente de mesures…', pad.l + pw / 2, pad.t + ph / 2);
        return;
      }
      // lignes de seuil
      ctx.save(); ctx.setLineDash([4, 3]);
      for (const [v, lvl] of [[m.warnHi, 'warning'], [m.critHi, 'critical'], [m.warnLo, 'warning'], [m.critLo, 'critical']]) {
        if (v == null || v < lo || v > hi) continue;
        const y = Math.round(Y(v)) + 0.5;
        ctx.strokeStyle = hexA(GF[lvl], 0.55); ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + pw, y); ctx.stroke();
      }
      ctx.restore();

      // tracé
      const lastLevel = levelFor(m, getValue(last, m.key));
      const col = big ? m.color : GF[lastLevel];
      const S = decimate(P, m.key, pw);
      const line = new Path2D();
      S.forEach((p, i) => { const x = X(p.ts), y = Y(getValue(p, m.key)); if (i) line.lineTo(x, y); else line.moveTo(x, y); });
      if (S.length > 1) {
        const fill = new Path2D(line);
        fill.lineTo(X(S[S.length - 1].ts), pad.t + ph); fill.lineTo(X(S[0].ts), pad.t + ph); fill.closePath();
        const g = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
        g.addColorStop(0, hexA(col, big ? 0.28 : 0.22)); g.addColorStop(1, hexA(col, 0));
        ctx.fillStyle = g; ctx.fill(fill);
        ctx.strokeStyle = col; ctx.lineWidth = big ? 1.6 : 1.4; ctx.lineJoin = 'round'; ctx.stroke(line);
      }
      if (big) {
        const lx = X(last.ts), ly = Y(getValue(last, m.key));
        ctx.fillStyle = hexA(col, 0.2); ctx.beginPath(); ctx.arc(lx, ly, 6, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(lx, ly, 2.6, 0, Math.PI * 2); ctx.fill();
      }
      // curseur
      if (this.tip && this.hoverX != null && this.hoverX >= pad.l && this.hoverX <= pad.l + pw) {
        const target = x0 + ((this.hoverX - pad.l) / pw) * sx;
        let lo2 = 0, hi2 = P.length - 1;
        while (lo2 < hi2) { const mid = (lo2 + hi2) >> 1; if (P[mid].ts < target) lo2 = mid + 1; else hi2 = mid; }
        const near = P[lo2], v = getValue(near, m.key), hx = X(near.ts), hy = Y(v);
        ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(204,204,220,.3)';
        ctx.beginPath(); ctx.moveTo(hx, pad.t); ctx.lineTo(hx, pad.t + ph); ctx.stroke(); ctx.restore();
        ctx.fillStyle = '#111217'; ctx.strokeStyle = col; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(hx, hy, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        const lvl = levelFor(m, v);
        this.tip.innerHTML = `<span class="tip-time">${fmtClock(near.ts)}</span><span class="tip-row"><i style="background:${m.color}"></i>${m.label}<b>${fmt(v, m.decimals)} ${m.unit}</b></span><span class="tip-state" style="color:${GF[lvl]}">${LEVEL_LABEL[lvl]}</span>`;
        const tw = 170, lx = hx + 14 + tw > w ? hx - tw - 14 : hx + 14;
        this.tip.style.left = `${Math.max(4, lx)}px`;
        this.tip.style.top = `${clamp(hy - 30, 4, h - 70)}px`;
        this.tip.hidden = false;
      }
    }
  }

  const bigChart = new Series(el.chart, 'big', el.chartTip);
  const miniCharts = new Map();
  const labCharts = new Map();

  function renderMinis() {
    el.minis.innerHTML = METRICS.map((m) => `
      <div class="gf-panel gf-mini" data-key="${m.key}">
        <div class="gf-ptitle"><span>${m.label}</span><b class="gf-mini-v" data-mv>—</b></div>
        <canvas data-mc aria-hidden="true"></canvas>
      </div>`).join('');
    for (const p of $$('.gf-mini', el.minis)) miniCharts.set(p.dataset.key, { chart: new Series($('[data-mc]', p), 'mini'), v: $('[data-mv]', p) });
  }

  function renderTabs() {
    el.tabs.innerHTML = METRICS.map((m) => `<button type="button" class="tab" role="tab" data-key="${m.key}" style="--tab-color:${m.color}" aria-selected="${app.view === m.key}">${m.tab}</button>`).join('');
    el.tabs.addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) selectMetric(t.dataset.key); });
  }

  function selectMetric(key, scroll = false) {
    if (!METRIC_BY_KEY[key]) return;
    app.view = key;
    for (const t of $$('.tab', el.tabs)) t.setAttribute('aria-selected', String(t.dataset.key === key));
    for (const g of $$('.gf-gauge', el.gauges)) g.setAttribute('aria-pressed', String(g.dataset.key === key));
    for (const [k, n] of leaderNodes) n.root.setAttribute('aria-pressed', String(k === key));
    updateCharts();
    if (scroll) el.chartWrap.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }

  const RANGE_LABEL = { 300000: '5 min', 1800000: '30 min', 7200000: '2 h', 43200000: '12 h' };
  function updateCharts() {
    const m = METRIC_BY_KEY[app.view];
    const from = Date.now() - app.range;
    const P = since(from);
    bigChart.update(m, P, from);
    const vs = P.map((p) => getValue(p, m.key));
    const avg = vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : NaN;
    const u = ` ${m.unit}`;
    el.tsTitle.textContent = `${m.label} · ${m.sensor}`;
    el.trendMeta.textContent = `${m.label} · ${RANGE_LABEL[app.range]}`;
    el.lgSwatch.style.background = m.color;
    el.lgName.textContent = m.label;
    el.statLast.textContent = fmt(vs[vs.length - 1], m.decimals) + u;
    el.statAvg.textContent = fmt(avg, m.decimals) + u;
    el.statMin.textContent = fmt(vs.length ? Math.min(...vs) : NaN, m.decimals) + u;
    el.statMax.textContent = fmt(vs.length ? Math.max(...vs) : NaN, m.decimals) + u;
    el.statThreshold.textContent = [m.critLo != null ? `≤ ${fmt(m.critLo, m.decimals)}` : null, `≥ ${fmt(m.critHi, m.decimals)}`].filter(Boolean).join(' · ') + u;
    el.chart.setAttribute('aria-label', `${m.label} sur ${RANGE_LABEL[app.range]} : dernier ${el.statLast.textContent}, moyenne ${el.statAvg.textContent}.`);

    const fromMini = Date.now() - 300000, PM = since(fromMini);
    for (const mm of METRICS) {
      const n = miniCharts.get(mm.key); n.chart.update(mm, PM, fromMini);
      const lastV = getValue(PM[PM.length - 1], mm.key);
      n.v.textContent = `${fmt(lastV, mm.decimals)} ${mm.unit}`;
      n.v.style.color = GF[levelFor(mm, lastV)];
    }
    if (app.labOpen) {
      const fromLab = Date.now() - 120000, PL = since(fromLab);
      for (const [k, c] of labCharts) c.update(METRIC_BY_KEY[k], PL, fromLab);
    }
  }

  /* ---------- Journal (panneau Logs) ------------------------------------- */

  const SEV = { info: 'INFO', warning: 'WARN', critical: 'CRIT' };
  function renderAlerts() {
    el.log.innerHTML = app.alerts.length ? app.alerts.map((a) => `
      <li class="log-item" data-level="${a.level}">
        <time datetime="${new Date(a.ts).toISOString()}">${fmtClock(a.ts)}</time>
        <span class="log-sev">${SEV[a.level]}</span>
        <span class="log-body"><b>${esc(a.title)}</b> ${esc(a.text)}</span>
      </li>`).join('') : '<li class="log-empty">Aucun événement.</li>';
    el.eventCount.textContent = String(app.alerts.length);
    updateAck();
  }

  function acknowledge() {
    if (app.unacked === 0 && !app.latched) return;
    app.unacked = 0;
    if (app.latched) app.latchAcked = true;
    pushAlert('info', 'Acquittement', app.latched ? 'Défaut acquitté par l\u2019opérateur — buzzer coupé.' : 'Alertes acquittées par l\u2019opérateur.');
    serialEvent('ACK', 'acquittement opérateur (BP1)');
    const last = app.points[app.points.length - 1];
    if (last) applyLevel(last, false);
    renderAlerts();
  }

  /* ---------- Moniteur série --------------------------------------------- */

  const SERIAL_MAX = 90;
  function serialLine(html, cls = '') {
    if (app.serialPaused) return;
    const line = document.createElement('div');
    line.className = `sl ${cls}`;
    line.innerHTML = html;
    el.serial.appendChild(line);
    while (el.serial.childElementCount > SERIAL_MAX) el.serial.firstElementChild.remove();
    el.serial.scrollTop = el.serial.scrollHeight;
  }
  function serialBoot(live) {
    const lines = [
      'ets Jul 29 2019 12:21:46',
      'rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)',
      '<b>SMG-01</b> Smart Motor Guardian · firmware 2.0',
      'I2C  scan : 0x3C SSD1306 · 0x40 INA226 · 0x68 MPU6050',
      '1W   DS18B20 @ GPIO4 · ROM 28-0B2C9A3F1E01',
      'IRQ  TCRT5000 @ GPIO27 · 1 impulsion/tour',
      'PWM  BTS7960 RPWM GPIO32 · LPWM GND · 20 kHz',
      'LED  verte 25 · ambre 26 · rouge 14 · BUZ 13',
      'WiFi connecté · 192.168.1.42 · RSSI −52 dBm',
      `HTTP :80 · WS :81 · ${live ? 'flux ESP32 réel' : 'mode SIMULATION'}`,
      '────────────────────────────────────────────',
    ];
    for (const l of lines) serialLine(`<span class="s-dim">${l}</span>`);
  }
  function serialFrame(p) {
    const st = LEVEL_LABEL[app.level];
    const json = `{"t":${p.temperature.toFixed(1)},"vib":${p.vibration.toFixed(2)},"i":${p.current.toFixed(2)},"u":${p.voltage.toFixed(2)},"rpm":${Math.round(p.rpm)}}`;
    serialLine(`<span class="s-ts">${fmtMs(p.ts)}</span> <span class="s-dir">&gt;</span> ${json} <span class="s-st" data-state="${app.level}">${st}</span>`);
  }
  function serialEvent(tag, text) {
    serialLine(`<span class="s-ts">${fmtMs(Date.now())}</span> <span class="s-ev">[${tag}]</span> ${esc(text)}`, `s-${tag.toLowerCase()}`);
  }

  /* ---------- GRAFCET ---------------------------------------------------- */

  const GRAFCET = [
    [null, '        ╔═══╗'],
    [0, '        ║ 0 ║   INIT   auto-test des 5 modules'],
    [null, '        ╚═╤═╝          connexion Wi-Fi'],
    [null, '          │'],
    [null, '        ──┼──  capteurs OK · liaison établie'],
    [null, '          │'],
    [null, '        ┌─┴─┐'],
    [1, '   ┌───>│ 1 │   NORMAL   LED verte · PWM moteur'],
    [null, '   │    └─┬─┘'],
    [null, '   │    ──┼──  mesure ≥ seuil d\'alerte'],
    [null, '   │    ┌─┴─┐'],
    [2, '   │    │ 2 │   WARNING  LED ambre · bip court'],
    [null, '   │    └─┬─┘'],
    [null, '   │    ──┼──  mesure ≥ seuil critique'],
    [null, '   │    ┌─┴─┐'],
    [3, '   │    │ 3 │   CRITICAL LED rouge · buzzer'],
    [null, '   │    └─┬─┘            défaut mémorisé'],
    [null, '   │    ──┼──  acquittement · mesures OK'],
    [null, '   └──────┘'],
  ];
  function renderGrafcet() {
    el.grafcet.innerHTML = GRAFCET.map(([s, t]) => (s == null ? esc(t)
      : `<span class="gx" data-step="${s}"${s === app.step ? ' data-on' : ''}>${esc(t)}</span>`)).join('\n');
    el.grafcetTag.textContent = `X${app.step} active`;
    el.grafcetTag.dataset.state = app.level;
  }

  /* ---------- Synoptique ASCII ------------------------------------------- */

  /* Grille fixe : colonnes 2 (capteurs), 38 (ESP32 / pont en H), 61 (sorties).
     Chaque ligne est assemblée par position pour que les traits restent alignés. */
  const LED_TXT = '● ● ●';
  function synopticText(p) {
    const v = (k, d, w = 8) => (p ? fmt(getValue(p, k), d) : '—').padStart(w);
    const fit = (s, w) => s.padEnd(w).slice(0, w);
    const line = (...parts) => { let s = ''; for (const [col, txt] of parts) s = s.padEnd(col) + txt; return s; };
    const box = (w) => ['┌' + '─'.repeat(w) + '┐', '└' + '─'.repeat(w) + '┘'];
    const [sT, sB] = box(26), [mT, mB] = box(14);
    const sens = (name, val, unit) => `│${fit(` ${name.padEnd(8)} ${val} ${unit}`, 26)}`;
    const mid = (txt) => `│${fit(txt, 14)}`;
    const st = LEVEL_LABEL[app.level];
    const bz = { off: 'repos', chirp: 'bip', alarm: '))) ON', muted: 'coupé' }[buzzerMode()];
    return [
      line([2, 'CAPTEURS'], [38, 'TRAITEMENT'], [61, 'SIGNALISATION']),
      line([2, sT], [38, mT], [61, mT]),
      line([2, sens('DS18B20', v('temperature', 1), '°C')], [29, '├─1-Wire>'], [38, mid('')], [53, '├─GPIO─>'], [61, mid(` LED  ${LED_TXT}`)], [76, '│']),
      line([2, sens('MPU6050', v('vibration', 2), 'g')], [29, '├─I²C───>'], [38, mid('   ESP32')], [53, '├─GPIO─>'], [61, mid(` BUZZ ${bz}`)], [76, '│']),
      line([2, sens('INA226', v('current', 2), 'A')], [29, '├─I²C───>'], [38, mid('   DevKit V1')], [53, '├─I²C──>'], [61, mid(' OLED 0,96″')], [76, '│']),
      line([2, sens('', v('voltage', 2), 'V')], [29, '│'], [38, mid('')], [53, '│'], [61, mB]),
      line([2, sens('TCRT5000', v('rpm', 0), 'tr/min')], [29, '├─IRQ───>'], [38, mid(`   ${st}`)], [53, '├─WiFi─> supervision web']),
      line([2, sB], [38, '└──────┬───────┘']),
      line([45, '│ PWM 20 kHz']),
      line([2, '┌──────────────┐'], [38, '┌──────▼───────┐'], [61, mT]),
      line([2, '│ ALIM 12V 5A  ├──[F 5A]───────────>'], [38, mid(' BTS7960')], [53, '├──────>'], [61, mid(' ZGB37RG 12 V')], [76, '│']),
      line([2, '└──────┬───────┘'], [38, mid(' IBT-2')], [53, '│'], [61, mid(` ${v('rpm', 0, 3)} tr/min`)], [76, '│']),
      line([9, '│'], [38, mB], [61, mB]),
      line([9, '└──> LM2596 12V→5V ──> VIN ESP32']),
    ].join('\n');
  }
  function renderSynoptic(p) {
    const leds = LEVELS.map((l) => `<span class="led led-${l}${app.level === l ? ' on' : ''}">●</span>`).join(' ');
    el.synoptic.innerHTML = esc(synopticText(p)).replace(LED_TXT, leds);
  }

  /* ---------- Seuils ------------------------------------------------------ */

  const thresholdNodes = new Map();
  function band(m, which) {
    const d = m.decimals > 1 ? 2 : m.decimals;
    const lo = which === 'warn' ? m.warnLo : m.critLo, hi = which === 'warn' ? m.warnHi : m.critHi;
    return [lo != null ? `≤ ${fmt(lo, d)}` : null, hi != null ? `≥ ${fmt(hi, d)}` : null].filter(Boolean).join(' · ') + ` ${m.unit}`;
  }
  function asciiBar(m, v, n = 10) {
    const f = clamp((v - m.min) / (m.max - m.min), 0, 1), k = Math.round(f * n);
    return `[${'■'.repeat(k)}${'·'.repeat(n - k)}]`;
  }
  function renderThresholds() {
    el.thresholdBody.innerHTML = METRICS.map((m) => `
      <tr data-key="${m.key}" data-state="normal">
        <th scope="row"><span class="th-name">${m.label}</span><span class="th-sensor">${m.sensor}</span></th>
        <td class="th-warn">${band(m, 'warn')}</td>
        <td class="th-crit">${band(m, 'crit')}</td>
        <td><span class="th-bar" data-bar></span> <span class="mini-state" data-measure>—</span></td>
      </tr>`).join('');
    for (const row of $$('tr', el.thresholdBody)) thresholdNodes.set(row.dataset.key, { row, bar: $('[data-bar]', row), m: $('[data-measure]', row) });
  }
  function updateThresholds(p) {
    for (const m of METRICS) {
      const n = thresholdNodes.get(m.key), v = getValue(p, m.key), l = levelFor(m, v);
      n.row.dataset.state = l; n.m.dataset.state = l;
      n.m.textContent = `${fmt(v, m.decimals)} ${m.unit}`;
      n.bar.textContent = asciiBar(m, v);
    }
  }

  /* ---------- Essais ------------------------------------------------------ */

  const TESTS = [
    { id: 'normal', num: '01', title: 'Fonctionnement normal', short: 'Essai 1 · Normal', desc: 'Conditions de référence : mesures stables, état NORMAL (X1).' },
    { id: 'imbalance', num: '02', title: 'Déséquilibre mécanique', short: 'Essai 2 · Déséquilibre', desc: 'Rondelles de lestage sur le disque — vibrations ≥ 0,35 g, état WARNING (X2).' },
    { id: 'overheat', num: '03', title: 'Élévation de température', short: 'Essai 3 · Poche chaude', desc: 'Poche chauffante contre la carcasse — ≥ 65 °C, défaut CRITICAL mémorisé (X3).' },
  ];
  const isLive = () => app.source !== 'demo';

  function renderTests() {
    const live = isLive();
    el.tests.innerHTML = TESTS.map((t) => {
      const active = app.scenario === t.id, ref = t.id === 'normal';
      const status = live ? 'Banc réel' : active ? (ref ? 'Référence' : 'En cours') : 'Prêt';
      const label = ref ? (active ? 'Actif' : 'Rétablir') : active ? 'Arrêter' : 'Lancer';
      return `<li class="test" data-active="${active && !live}">
        <span class="test-num">${t.num}</span>
        <span class="test-body"><span class="test-title">${t.title}<span class="test-status">${status}</span></span><span class="test-desc">${t.desc}</span></span>
        <button type="button" class="btn test-btn" data-test="${t.id}" aria-pressed="${active}" ${(active && ref) || live ? 'disabled' : ''}>${label}</button>
      </li>`;
    }).join('');
    el.labEss.querySelectorAll('button').forEach((b) => b.remove());
    for (const t of TESTS) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = t.short; b.dataset.test = t.id;
      b.setAttribute('aria-pressed', String(app.scenario === t.id)); b.disabled = live;
      el.labEss.appendChild(b);
    }
  }
  function setScenario(id) {
    if (isLive()) return;
    if (app.scenario === id) {
      if (id === 'normal') return;
      id = 'normal';
      pushAlert('info', 'Essai terminé', 'Conditions de référence rétablies.');
    } else if (id === 'imbalance') {
      pushAlert('info', 'Essai 2', 'Rondelles de lestage fixées sur le disque — surveillance des vibrations.');
    } else if (id === 'overheat') {
      pushAlert('info', 'Essai 3', 'Poche chauffante appliquée près de la carcasse — surveillance de la température.');
    } else {
      pushAlert('info', 'Essai 1', 'Retour aux conditions de référence.');
    }
    app.scenario = id;
    serialEvent('TEST', `scénario → ${id}`);
    renderTests();
    push3D(app.points[app.points.length - 1]);
  }

  /* ---------- Nomenclature (list.pdf) ------------------------------------ */

  const BOM = {
    'Électronique': ['+ESP32 DevKit V1~1', '+MPU6050 GY-521~1', '+DS18B20 étanche~1', '+INA226 · shunt 0,01 Ω~1', '+TCRT5000~1', '+OLED 0,96″ SSD1306~1'],
    'Moteur & alimentation': ['+Motoréducteur ZGB37RG 12 V 300 tr/min~1', '+Driver BTS7960 IBT-2~1', '+Alimentation 12 V 5 A~1', '+Buck LM2596 12→5 V~1', 'Jack DC~1', '+Marqueur réfléchissant~1', '+Porte-fusible auto~1', '+Fusibles 5 A~3', 'Fil 18 AWG rouge / noir~3 m ch.'],
    'Signalisation & câblage': ['+LED verte / ambre / rouge~3', '+Buzzer actif~1', '+Boutons poussoirs~2', '+Résistances 4,7 kΩ~2', '+Plaque à pastilles~1', 'Dupont M-M et F-F~1 jeu ch.', 'Borniers 2 et 3 pts~4 + 2', 'Colliers, gaine thermo~1 lot'],
    'Mécanique': ['Plaque de base 40 × 30 cm~1', '+Équerre moteur 37 mm~1', '+Disque et moyeu~1 jeu', '+Rondelles (masse excentrée)~1 jeu', '+Protection transparente~1', 'Boîtier électronique~1', 'Vis M3, entretoises~1 jeu', 'Pieds caoutchouc~4', '+Poche chaude (essai 3)~1'],
  };
  function bomHtml() {
    return Object.entries(BOM).map(([cat, items]) => `<section class="bom-cat"><h4>${cat}</h4><ul>${items.map((s) => {
      const on = s[0] === '+', [name, q] = s.slice(on ? 1 : 0).split('~');
      return `<li><span class="bx${on ? ' bx-on' : ''}">${on ? '[■]' : '[ ]'}</span><span class="bom-n">${esc(name)}</span><i aria-hidden="true"></i><em>${esc(q)}</em></li>`;
    }).join('')}</ul></section>`).join('');
  }

  /* ---------- Scène 3D & labo ------------------------------------------- */

  const scene = window.SMG3D ? window.SMG3D.create(el.scene, { dist: 15.5, platform: 1, onActivate: () => openLab(), onLost: () => { el.vpFallback.hidden = false; } }) : null;
  if (!scene) { el.vpFallback.hidden = false; el.scene.hidden = true; }

  function push3D(p) {
    if (!scene || !p) return;
    const sc = isLive() ? 0 : { normal: 0, imbalance: 1, overheat: 2 }[app.scenario];
    scene.set({ temp: p.temperature, vib: p.vibration, cur: p.current, vol: p.voltage, rpm: p.rpm }, LEVELS.indexOf(app.level), sc);
  }

  const deg = (r) => { const d = Math.round(((r * 180 / Math.PI) % 360 + 540) % 360 - 180); return `${d >= 0 ? '+' : '−'}${String(Math.abs(d)).padStart(3, '0')}°`; };
  function tickCam() {
    if (!scene) return;
    const c = scene.camera();
    const fps = String(c.fps || '--').padStart(2);
    if (app.labOpen) {
      el.labCam.textContent = `CAM  yaw ${deg(c.yaw)}  pit ${deg(c.pit)}  d ${c.dist.toFixed(1).padStart(4)}  ${c.orbit ? 'orbite' : 'manuel'}  ${fps} fps`;
    } else {
      el.vpHud.textContent = `┌ CAM 3D ${c.orbit ? '· orbite' : '· manuel'}\n│ yaw  ${deg(c.yaw)}\n│ pit  ${deg(c.pit)}\n└ fps  ${fps}`;
    }
  }

  function renderLab() {
    el.labGf.innerHTML = METRICS.map((m) => `
      <section class="lgf-row" data-key="${m.key}">
        <h4><button type="button" aria-expanded="true"><i aria-hidden="true">▾</i>${m.label}</button></h4>
        <div class="lgf-body">
          <div class="lgf-p"><b>${m.label}</b>${gaugeSvg(m, 'l-' + m.key)}</div>
          <div class="lgf-p"><b>${m.label} · 2 min</b><canvas data-lc aria-hidden="true"></canvas></div>
        </div>
      </section>`).join('');
    for (const r of $$('.lgf-row', el.labGf)) labCharts.set(r.dataset.key, new Series($('[data-lc]', r), 'mini'));
    el.labGf.addEventListener('click', (e) => {
      const b = e.target.closest('h4 button'); if (!b) return;
      const row = b.closest('.lgf-row'); const open = row.classList.toggle('is-closed');
      b.setAttribute('aria-expanded', String(!open));
    });
    el.labBom.innerHTML = bomHtml();

    const chips = (root, labels, cur, onPick) => {
      labels.forEach((t, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.dataset.i = i; root.appendChild(b); });
      const press = (i) => $$('button', root).forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.i) === i)));
      press(cur);
      root.addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (b) { press(Number(b.dataset.i)); onPick(Number(b.dataset.i)); } });
    };
    chips(el.labPlat, ['Paillasse', 'Studio'], 0, (i) => scene && scene.setPlatform(i + 1));
    const lay = window.innerWidth > 900 ? 1 : 0;
    el.lab.dataset.lay = lay;
    chips(el.labLay, ['Compact', 'Grafana', 'Immersif'], lay, (i) => { el.lab.dataset.lay = i; updateLab(app.points[app.points.length - 1]); });
    el.labEss.addEventListener('click', (e) => { const b = e.target.closest('[data-test]'); if (b) setScenario(b.dataset.test); });
    el.labBomBtn.addEventListener('click', () => { const show = el.labBom.hidden; el.labBom.hidden = !show; el.labBomBtn.setAttribute('aria-pressed', String(show)); });
    el.labZoomIn.addEventListener('click', () => scene && scene.zoom(0.88));
    el.labZoomOut.addEventListener('click', () => scene && scene.zoom(1.14));
    el.labReset.addEventListener('click', () => scene && scene.resetView());
    el.closeLab.addEventListener('click', () => closeLab());
  }

  function updateLab(p) {
    if (!app.labOpen || !p) return;
    if (el.lab.dataset.lay === '0') {
      el.labHud.innerHTML = METRICS.map((m) => {
        const v = getValue(p, m.key), l = levelFor(m, v);
        return `<div><span><i style="background:${GF[l]}"></i>${m.label}</span><b>${fmt(v, m.decimals)} ${m.unit}</b></div>`;
      }).join('');
    }
    if (el.lab.dataset.lay === '1') for (const m of METRICS) setGauge(el.labGf, 'l-' + m.key, m, getValue(p, m.key));
  }

  let lastFocus = null;
  function doOpen() {
    app.labOpen = true;
    el.lab.hidden = false;
    el.labStage.appendChild(el.scene);
    el.page.inert = true;
    el.body.classList.add('lab-open');
    if (scene) { scene.setInteractive(true); scene.kick(); }
    updateLab(app.points[app.points.length - 1]);
    updateCharts();
    el.closeLab.focus();
  }
  function openLab() {
    if (app.labOpen || !scene) return;
    lastFocus = document.activeElement;
    if (location.hash !== '#labo-3d') history.pushState({ lab: true }, '', '#labo-3d');
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(doOpen);
    else doOpen();
  }
  function doClose() {
    app.labOpen = false;
    el.vpSlot.appendChild(el.scene);
    el.lab.hidden = true;
    el.page.inert = false;
    el.body.classList.remove('lab-open');
    if (scene) { scene.setInteractive(false); scene.kick(); }
    updateCharts();
    (lastFocus && document.contains(lastFocus) ? lastFocus : el.openLab).focus();
  }
  function closeLab(fromHistory = false) {
    if (!app.labOpen) return;
    if (!fromHistory && location.hash === '#labo-3d' && history.state && history.state.lab) { history.back(); return; }
    if (!fromHistory && location.hash === '#labo-3d') history.replaceState(null, '', location.pathname + location.search);
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(doClose);
    else doClose();
  }
  window.addEventListener('popstate', () => { if (location.hash === '#labo-3d') openLab(); else closeLab(true); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && app.labOpen) { e.preventDefault(); closeLab(); } });

  /* ---------- Buzzer navigateur (optionnel) ----------------------------- */

  let audio = null, beepTick = 0;
  function beep(freq, dur) {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.06, audio.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur + 0.02);
  }
  function soundTick() {
    if (!app.sound) return;
    beepTick += 1;
    const mode = buzzerMode();
    if (mode === 'alarm') { beep(2600, 0.12); setTimeout(() => beep(2600, 0.12), 250); }
    else if (mode === 'chirp' && beepTick % 4 === 0) beep(2200, 0.06);
  }
  el.soundBtn.addEventListener('click', () => {
    app.sound = !app.sound;
    if (app.sound && !audio) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audio = new AC(); }
    if (audio && audio.state === 'suspended') audio.resume();
    el.soundBtn.setAttribute('aria-pressed', String(app.sound));
    el.soundBtn.textContent = app.sound ? 'Son : on' : 'Son : off';
  });

  /* ---------- Niveau affiché, GRAFCET & ingestion ------------------------ */

  function applyLevel(point, fromSample) {
    const raw = app.raw.level;
    if (raw === 'critical') { if (!app.latched) app.latchAcked = false; app.latched = true; }
    if (app.latched && app.latchAcked && raw !== 'critical') { app.latched = false; app.latchAcked = false; }
    const prevLevel = app.level, prevStep = app.step;
    app.level = app.latched ? 'critical' : raw;
    app.step = STEP_FOR[app.level];
    if (prevStep !== app.step) serialEvent(`X${app.step}`, `étape ${prevStep} → ${app.step} · ${LEVEL_LABEL[app.level]}`);
    if (fromSample && app.level === 'normal' && prevLevel !== 'normal') pushAlert('info', 'Retour normal', 'Tous les paramètres sont revenus dans les limites.');
    updateStatus(point);
    renderGrafcet();
    renderSynoptic(point);
    push3D(point);
  }

  function handleTransitions(point) {
    const now = Date.now();
    for (const m of METRICS) {
      const v = getValue(point, m.key), level = levelFor(m, v), prev = app.prevLevels[m.key] || 'normal';
      if (RANK[level] > RANK[prev]) {
        if (level === 'critical' || now - (app.lastAlertAt[m.key] || 0) > 20000) {
          app.lastAlertAt[m.key] = now;
          const s = issueSentence({ metric: m, value: v, level }).replace(/\.$/, '');
          pushAlert(level, m.label, s, now);
          serialEvent(level === 'critical' ? 'CRIT' : 'WARN', s);
        }
      }
      app.prevLevels[m.key] = level;
    }
  }

  function ingest(point) {
    if (!point || RAW_KEYS.some((k) => !Number.isFinite(point[k]))) return;
    app.points.push(point);
    const cutoff = Date.now() - HISTORY_SPAN;
    while (app.points.length > MAX_POINTS || (app.points.length && app.points[0].ts < cutoff)) app.points.shift();

    app.raw = evaluate(point);
    handleTransitions(point);
    applyLevel(point, true);
    capturePoint(point);
    serialFrame(point);
    updateGauges(point);
    updateThresholds(point);
    updateCharts();
    updateLab(point);
    soundTick();
    pulse();
  }

  const SPIN = ['|', '/', '─', '\\'];
  let spinI = 0;
  function pulse() {
    spinI = (spinI + 1) % 4;
    el.linkSpin.textContent = app.online ? SPIN[spinI] : '×';
    el.synoptic.classList.remove('is-pulse'); void el.synoptic.offsetWidth; el.synoptic.classList.add('is-pulse');
  }

  function normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const pick = (...names) => {
      for (const n of names) if (raw[n] != null && raw[n] !== '') { const v = Number(raw[n]); if (Number.isFinite(v)) return v; }
      return NaN;
    };
    let ts = Date.now();
    const t = raw.ts ?? raw.timestamp;
    if (t != null && Number.isFinite(Number(t))) ts = Number(t) < 1e12 ? Number(t) * 1000 : Number(t);
    const prev = app.points[app.points.length - 1] || {};
    const v = {
      temperature: pick('temperature', 'temp', 't'), vibration: pick('vibration', 'vib', 'v'),
      current: pick('current', 'courant', 'i'), voltage: pick('voltage', 'tension', 'u'), rpm: pick('rpm', 'speed', 'vitesse'),
    };
    for (const k of RAW_KEYS) if (!Number.isFinite(v[k])) { if (prev[k] != null) v[k] = prev[k]; else return null; }
    return { ...pt(ts, v), rawFrame: JSON.stringify(raw).slice(0, 4096) };
  }

  /* ---------- Sources ---------------------------------------------------- */

  function updateChip() {
    const label = app.source === 'demo' ? 'SIMULATION' : 'ESP32';
    const detail = app.source === 'demo' ? 'données locales' : app.source === 'http' ? 'HTTP · 1 Hz' : 'WebSocket';
    el.linkText.textContent = app.online ? label : 'HORS LIGNE';
    el.linkDetail.textContent = app.online ? detail : 'reconnexion…';
    el.linkChip.classList.toggle('is-offline', !app.online);
    el.footSource.textContent = app.source === 'demo' ? 'mode simulation' : `source ${app.source.toUpperCase()}`;
    if (el.connectionHint) el.connectionHint.textContent = app.source === 'demo'
      ? 'Simulation active. Connectez l’ESP32 quand il sera prêt.'
      : app.online ? `ESP32 ${app.source.toUpperCase()} connecté · mesures reçues en direct.` : 'ESP32 hors ligne. Vérifiez le Wi-Fi et l’adresse /data.';
    if (captureActive) renderCapture();
  }
  function setOnline(online) {
    if (app.online === online) return;
    app.online = online;
    updateChip();
    pushAlert(online ? 'info' : 'warning', 'Liaison', online ? 'Connexion rétablie avec l\u2019ESP32.' : 'Perte de connexion — dernière mesure conservée.');
    serialEvent(online ? 'LINK' : 'LOST', online ? 'liaison rétablie' : 'liaison perdue');
  }
  function startDemo() {
    app.source = 'demo'; app.online = true; updateChip();
    const tick = () => { simStep(1); ingest(simSample()); };
    tick(); setInterval(tick, 1000);
  }
  function startHttp(url) {
    app.source = 'http'; updateChip();
    let first = true;
    const poll = async () => {
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const payload = await r.json();
        const p = normalize(Array.isArray(payload) ? payload[payload.length - 1] : payload);
        if (!p) throw new Error('trame incomplète');
        setOnline(true); ingest(p);
        if (first) { first = false; pushAlert('info', 'Liaison', `Télémétrie ESP32 connectée — ${url}`); }
      } catch { setOnline(false); }
      setTimeout(poll, 1000);
    };
    poll();
  }
  function startWs(url) {
    app.source = 'ws'; updateChip();
    let retry = 1000;
    const connect = () => {
      let s;
      try { s = new WebSocket(url); } catch { setTimeout(connect, 4000); return; }
      s.addEventListener('open', () => { retry = 1000; setOnline(true); pushAlert('info', 'Liaison', 'Flux WebSocket ESP32 connecté.'); });
      s.addEventListener('message', (e) => {
        try { const d = JSON.parse(e.data); const p = normalize(Array.isArray(d) ? d[d.length - 1] : d); if (p) { setOnline(true); ingest(p); } } catch { /* trame ignorée */ }
      });
      s.addEventListener('close', () => { setOnline(false); setTimeout(connect, retry); retry = Math.min(retry * 1.7, 15000); });
      s.addEventListener('error', () => s.close());
    };
    connect();
  }

  /* ---------- Horloge, export, navigation -------------------------------- */

  function tickClock() {
    const now = Date.now();
    el.clockTime.textContent = fmtClock(now);
    el.clockDate.textContent = dateFmt.format(new Date(now));
    el.uptime.textContent = fmtDuration(now - app.startedAt);
  }
  function exportCsv() {
    if (!app.points.length) return;
    const head = 'horodatage,temperature_C,vibration_g,courant_A,tension_V,vitesse_tr_min,puissance_W\n';
    const rows = app.points.map((p) => [new Date(p.ts).toISOString(), p.temperature.toFixed(2), p.vibration.toFixed(3), p.current.toFixed(3),
      p.voltage.toFixed(3), Math.round(p.rpm), (p.voltage * p.current).toFixed(2)].join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([head + rows], { type: 'text/csv;charset=utf-8' }));
    a.download = `smart-motor-guardian-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function initRows() {
    for (const row of $$('[data-row]')) {
      const b = $('.gf-row-head button', row);
      b.addEventListener('click', () => {
        const closed = row.classList.toggle('is-closed');
        b.setAttribute('aria-expanded', String(!closed));
        if (!closed) requestAnimationFrame(updateCharts);
      });
    }
  }
  function initNavObserver() {
    const links = new Map($$('.nav a').map((a) => [a.getAttribute('href').slice(1), a]));
    if (!('IntersectionObserver' in window)) return;
    const navIO = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) for (const [id, a] of links) { if (id === e.target.id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
    }, { rootMargin: '-35% 0px -60% 0px' });
    links.forEach((_, id) => { const s = document.getElementById(id); if (s) navIO.observe(s); });
  }

  /* ---------- Démarrage -------------------------------------------------- */

  /* L'ESP32 sert la page depuis son propre point d'accès (http://192.168.4.1) et
     publie une trame JSON sur /data. Si aucune source n'est demandée, on sonde ces
     deux chemins une seule fois : la page passe alors d'elle-même en télémétrie
     réelle. Le test est réservé au HTTP : la démo hébergée en HTTPS ne le paie pas. */
  const LIVE_PATHS = ['data', 'api/telemetry'];
  async function probeLive() {
    if (location.protocol !== 'http:') return null;
    for (const path of LIVE_PATHS) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 1500);
      try {
        const res = await fetch(path, { cache: 'no-store', signal: ctl.signal });
        if (res.ok && normalize(await res.json())) return path;
      } catch {
        /* rien sur ce chemin */
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }

  async function boot() {
    const params = new URLSearchParams(location.search);
    const asked = (params.get('source') || '').toLowerCase();
    let url = params.get('url');
    let source = asked;
    let live = (asked === 'http' || asked === 'ws') && Boolean(url);

    if (el.deviceUrl) {
      const espHost = location.hostname === '192.168.4.1';
      el.deviceUrl.value = url || (espHost ? new URL('data', location.href).href : 'http://192.168.4.1/data');
    }

    if (!asked) {
      const found = await probeLive();
      if (found) { source = 'http'; url = found; live = true; }
    }
    if (live) app.source = source;

    app.points = live ? [] : seedHistory();
    const last = app.points[app.points.length - 1] || null;
    if (last) sim.base = { temperature: last.temperature, vibration: last.vibration, current: last.current, voltage: last.voltage, rpm: last.rpm };
    if (!live) seedAlerts();

    renderLeaders(); renderDomains(); renderGauges(); renderTabs(); renderMinis();
    renderThresholds(); renderTests(); renderAlerts(); renderLab();
    el.bom.innerHTML = bomHtml();
    initRows(); initNavObserver();
    serialBoot(live);

    if (last) {
      for (const m of METRICS) app.prevLevels[m.key] = levelFor(m, getValue(last, m.key));
      app.raw = evaluate(last);
      applyLevel(last, false);
      updateGauges(last); updateThresholds(last);
    } else {
      app.step = 0;
      updateStatus(null); renderGrafcet(); renderSynoptic(null);
      el.stateMsg.textContent = 'En attente de la première trame ESP32…';
      el.railMsg.textContent = 'Connexion à l\u2019ESP32…';
      el.benchTag.textContent = 'banc réel';
      el.benchNote.textContent = 'Source ESP32 active : les essais se pilotent sur le banc physique, l\u2019interface affiche les mesures reçues.';
    }
    updateCharts(); tickClock();

    try {
      const db = await captureDb();
      captureCount = await new Promise((resolve, reject) => {
        const req = db.transaction(CAPTURE_STORE, 'readonly').objectStore(CAPTURE_STORE).count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    } catch { /* le navigateur peut désactiver le stockage local */ }
    renderCapture();

    el.rangeSel.value = String(app.range);
    el.rangeSel.addEventListener('change', () => { app.range = Number(el.rangeSel.value); updateCharts(); });
    el.ackBtn.addEventListener('click', acknowledge);
    el.tests.addEventListener('click', (e) => { const b = e.target.closest('[data-test]'); if (b) setScenario(b.dataset.test); });
    el.csvBtn.addEventListener('click', exportCsv);
    el.captureBtn.addEventListener('click', toggleCapture);
    el.captureViewBtn.addEventListener('click', toggleCaptureView);
    el.captureExportBtn.addEventListener('click', exportCapture);
    el.captureClearBtn.addEventListener('click', clearCapture);
    el.connectBtn.addEventListener('click', () => {
      let endpoint;
      try { endpoint = new URL(el.deviceUrl.value.trim(), location.href); }
      catch { el.connectionHint.textContent = 'Adresse invalide. Exemple : http://192.168.4.1/data'; return; }
      if (!['http:', 'https:'].includes(endpoint.protocol)) { el.connectionHint.textContent = 'Utilisez une adresse HTTP ou HTTPS.'; return; }
      if (location.protocol === 'https:' && endpoint.protocol === 'http:') {
        endpoint.pathname = '/'; endpoint.search = ''; endpoint.hash = '';
        el.connectionHint.textContent = 'Ouverture de l’interface sur le réseau ESP32…';
        location.assign(endpoint.href);
        return;
      }
      const next = new URL(location.href);
      next.searchParams.set('source', 'http');
      next.searchParams.set('url', endpoint.href);
      location.assign(next.href);
    });
    el.demoBtn.addEventListener('click', () => {
      const next = new URL(location.href);
      next.searchParams.delete('source'); next.searchParams.delete('url');
      location.assign(next.pathname + next.search + next.hash);
    });
    el.openLab.addEventListener('click', openLab);
    el.serialPause.addEventListener('click', () => {
      app.serialPaused = !app.serialPaused;
      el.serialPause.setAttribute('aria-pressed', String(app.serialPaused));
      el.serialPause.textContent = app.serialPaused ? 'Reprendre' : 'Pause';
    });
    el.serialClear.addEventListener('click', () => { el.serial.textContent = ''; });
    setInterval(tickClock, 1000);
    setInterval(tickCam, 250);

    pushAlert('info', 'Session', live ? 'Connexion à la source de télémétrie…' : 'Supervision ouverte — historique de 12 h chargé.');
    if (source === 'http' && url) startHttp(url);
    else if (source === 'ws' && url) startWs(url);
    else startDemo();

    if (location.hash === '#labo-3d' && scene) { history.replaceState(null, '', location.pathname + location.search); openLab(); }
  }

  boot();
})();
