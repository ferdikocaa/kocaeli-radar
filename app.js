/* Kocaeli Açık Şehir Radarı — E2SFCA, HiGHS MILP MCLP, Mahalle Özel Modu & Mobil */

const state = {
  bootstrap: null,
  districtsGeo: null,
  mahalleGeoCache: {},
  afadCache: {},
  pointEnvCache: {},
  mode: "air", // air | afad | quakes | climate
  selectedDistrict: null,
  selectedMahalle: null,
  darkBasemap: true,
  map: null,
  tileLayer: null,
  districtLayer: null,
  mahalleLayer: null,
  labelLayer: null,
  afadMarkerLayer: null,
  blindSpotLayer: null,
  mclpLayer: null,
  quakeLayer: null,
  kafLayer: null,
  charts: {},
  mahalleTableRows: [],
};

const fmtInt = (n) => Math.round(Number(n || 0)).toLocaleString("tr-TR");
const fmtDec = (n, d = 1) => Number(n || 0).toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
const isTouchDevice = () => window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
const popupOpts = () => ({ maxWidth: window.innerWidth <= 768 ? 245 : 300, autoPanPadding: [16, 90] });

function pm25Color(val) {
  if (val <= 15) return "#10b981";
  if (val <= 25) return "#84cc16";
  if (val <= 40) return "#f59e0b";
  if (val <= 60) return "#f97316";
  return "#ef4444";
}

function readinessColor(score) {
  if (score >= 85) return "#10b981";
  if (score >= 60) return "#84cc16";
  if (score >= 35) return "#f59e0b";
  return "#ef4444";
}

function mahalleColor(durum) {
  if (durum === "Yeterli") return "#10b981";
  if (String(durum).includes("Kısıtlı")) return "#f59e0b";
  if (durum === "Kritik Açık") return "#ef4444";
  return "#7f1d1d";
}

function rainColor(mm) {
  if (mm >= 90) return "#0284c7";
  if (mm >= 70) return "#0ea5e9";
  if (mm >= 50) return "#38bdf8";
  if (mm >= 30) return "#7dd3fc";
  return "#94a3b8";
}

function depthColor(depthKm) {
  if (depthKm <= 7) return "#ef4444";
  if (depthKm <= 15) return "#f59e0b";
  return "#38bdf8";
}

function statusChipHtml(durum) {
  if (durum === "Yeterli") return `<span class="status-chip st-ok">Yeterli</span>`;
  if (String(durum).includes("Kısıtlı")) return `<span class="status-chip st-warn">${durum}</span>`;
  if (durum === "Kritik Açık") return `<span class="status-chip st-crit">Kritik Açık</span>`;
  return `<span class="status-chip st-none">Alan Yok</span>`;
}

function aqiCategory(aqi) {
  if (aqi <= 20) return ["İyi", "#10b981"];
  if (aqi <= 40) return ["Orta", "#84cc16"];
  if (aqi <= 60) return ["Hassas", "#f59e0b"];
  if (aqi <= 80) return ["Kötü", "#f97316"];
  if (aqi <= 100) return ["Çok Kötü", "#ef4444"];
  return ["Tehlikeli", "#991b1b"];
}

function windCompass(deg) {
  const dirs = ["K", "KD", "D", "GD", "G", "GB", "B", "KB"];
  return dirs[Math.floor((Number(deg || 0) + 22.5) / 45) % 8];
}

function districtBySlug(slug) {
  return state.bootstrap?.districts.find((d) => d.slug === slug) || null;
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

async function fetchDistrictMahalle(slug) {
  if (!state.mahalleGeoCache[slug]) {
    const url = window.STATIC_MODE ? `./data/kocaeli_mahalleler/${slug}.geojson` : `/api/geo/mahalle/${slug}`;
    state.mahalleGeoCache[slug] = await fetchJson(url);
  }
  return state.mahalleGeoCache[slug];
}

async function fetchAfadAreas(slug) {
  if (window.STATIC_MODE) {
    if (!state.afadCache.all) {
      state.afadCache.all = await fetchJson("./data/kocaeli_afad_areas.json");
    }
    if (slug !== "all" && !state.afadCache[slug]) {
      state.afadCache[slug] = state.afadCache.all.filter((a) => a.ilce_slug === slug);
    }
    return slug === "all" ? state.afadCache.all : state.afadCache[slug];
  }
  if (!state.afadCache[slug]) {
    const resp = await fetchJson(`/api/afad/${slug}`);
    state.afadCache[slug] = resp.areas;
  }
  return state.afadCache[slug];
}

async function fetchPointLiveEnv(lat, lon) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (state.pointEnvCache[key]) return state.pointEnvCache[key];

  if (!window.STATIC_MODE) {
    const data = await fetchJson(`/api/live/point?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`);
    state.pointEnvCache[key] = data;
    return data;
  }

  const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=pm10,pm2_5,nitrogen_dioxide,sulphur_dioxide,european_aqi&hourly=pm2_5,nitrogen_dioxide&past_days=3&forecast_days=1&timezone=Europe%2FIstanbul`;
  const wthUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m&daily=precipitation_sum&past_days=14&forecast_days=3&timezone=Europe%2FIstanbul`;
  const [ra, rw] = await Promise.all([fetchJson(airUrl), fetchJson(wthUrl)]);
  const curA = ra.current || {};
  const hrA = ra.hourly || {};
  const curW = rw.current || {};
  const dayW = rw.daily || {};
  const pm25 = Math.round(Number(curA.pm2_5 || 0) * 10) / 10;
  const aqi = Math.round(Number(curA.european_aqi || 0));
  const [cat, col] = aqiCategory(aqi);
  const pastRain = (dayW.precipitation_sum || []).slice(0, 14).map((x) => Number(x || 0));

  const payload = {
    lat,
    lon,
    hava: {
      pm2_5: pm25,
      pm10: Math.round(Number(curA.pm10 || 0) * 10) / 10,
      no2: Math.round(Number(curA.nitrogen_dioxide || 0) * 10) / 10,
      so2: Math.round(Number(curA.sulphur_dioxide || 0) * 10) / 10,
      aqi,
      aqi_kategori: cat,
      aqi_renk: col,
      who_pm25_kati: Math.round((pm25 / 15) * 100) / 100,
      sigara_esdegeri: Math.round((pm25 / 22) * 100) / 100,
      saatlik_72s: {
        time: (hrA.time || []).slice(-72),
        pm2_5: (hrA.pm2_5 || []).slice(-72).map((x) => Math.round(Number(x || 0) * 10) / 10),
        no2: (hrA.nitrogen_dioxide || []).slice(-72).map((x) => Math.round(Number(x || 0) * 10) / 10),
      },
    },
    iklim: {
      sicaklik_c: Math.round(Number(curW.temperature_2m || 0) * 10) / 10,
      nem_yuzde: Math.round(Number(curW.relative_humidity_2m || 0)),
      ruzgar_kmh: Math.round(Number(curW.wind_speed_10m || 0) * 10) / 10,
      ruzgar_yon_pusula: windCompass(curW.wind_direction_10m || 0),
      yagis_14g_mm: Math.round(pastRain.reduce((s, v) => s + v, 0) * 10) / 10,
    },
  };
  state.pointEnvCache[key] = payload;
  return payload;
}

async function loadBootstrapStatic() {
  const [districtsGeo, mahalleIndex, sourcesMeta, eqBundle] = await Promise.all([
    fetchJson("./data/kocaeli_districts.geojson"),
    fetchJson("./data/mahalle_index.json"),
    fetchJson("./data/kocaeli_sources_meta.json"),
    fetchJson("./data/earthquakes_live.json"),
  ]);

  const districtsBase = districtsGeo.features.map((f) => ({ ...f.properties })).sort((a, b) => a.name.localeCompare(b.name, "tr"));
  const lats = districtsBase.map((d) => d.cent_lat.toFixed(5)).join(",");
  const lons = districtsBase.map((d) => d.cent_lon.toFixed(5)).join(",");

  const airUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lats}&longitude=${lons}&current=pm10,pm2_5,nitrogen_dioxide,sulphur_dioxide,ozone,european_aqi&hourly=pm2_5,pm10,nitrogen_dioxide,sulphur_dioxide,european_aqi&past_days=3&forecast_days=1&timezone=Europe%2FIstanbul`;
  const wthUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation&daily=precipitation_sum,temperature_2m_max,temperature_2m_min&past_days=14&forecast_days=3&timezone=Europe%2FIstanbul`;

  let airArr = null, wthArr = null, airStatus = "unavailable", weatherStatus = "unavailable";
  try {
    const [aRes, wRes] = await Promise.all([fetchJson(airUrl), fetchJson(wthUrl)]);
    airArr = Array.isArray(aRes) ? aRes : [aRes];
    wthArr = Array.isArray(wRes) ? wRes : [wRes];
    airStatus = "live";
    weatherStatus = "live";
  } catch (err) {
    console.warn("Open-Meteo live fallback:", err);
  }

  let totPop = 0, totAreas = 0, totM2 = 0, totElk = 0, totSu = 0, totWc = 0, totLev = 0;
  const mergedDistricts = districtsBase.map((d, idx) => {
    const curA = airArr?.[idx]?.current || {};
    const hrA = airArr?.[idx]?.hourly || {};
    const pm25 = Math.round(Number(curA.pm2_5 || 0) * 10) / 10;
    const aqi = Math.round(Number(curA.european_aqi || 0));
    const [cat, catCol] = aqiCategory(aqi);

    const curW = wthArr?.[idx]?.current || {};
    const dayW = wthArr?.[idx]?.daily || {};
    const pastRain = (dayW.precipitation_sum || []).slice(0, 14).map((x) => Math.round(Number(x || 0) * 10) / 10);
    const rain14 = Math.round(pastRain.reduce((s, v) => s + v, 0) * 10) / 10;
    const wDeg = Number(curW.wind_direction_10m || 0);

    totPop += Number(d.nufus_2025 || 0);
    totAreas += Number(d.afad_alan_sayisi || 0);
    totM2 += Number(d.afad_toplam_m2 || 0);
    totElk += Number(d.elektrik_var || 0);
    totSu += Number(d.su_var || 0);
    totWc += Number(d.wc_var || 0);
    totLev += Number(d.levha_var || 0);

    return {
      ...d,
      hava: {
        pm2_5: pm25,
        pm10: Math.round(Number(curA.pm10 || 0) * 10) / 10,
        no2: Math.round(Number(curA.nitrogen_dioxide || 0) * 10) / 10,
        so2: Math.round(Number(curA.sulphur_dioxide || 0) * 10) / 10,
        o3: Math.round(Number(curA.ozone || 0) * 10) / 10,
        aqi,
        aqi_kategori: airStatus === "live" ? cat : "Veri Yok",
        aqi_renk: catCol,
        who_pm25_kati: Math.round((pm25 / 15) * 100) / 100,
        sigara_esdegeri: Math.round((pm25 / 22) * 100) / 100,
        olcum_zamani: curA.time || "",
        saatlik_72s: {
          time: (hrA.time || []).slice(-72),
          pm2_5: (hrA.pm2_5 || []).slice(-72).map((x) => Math.round(Number(x || 0) * 10) / 10),
          pm10: (hrA.pm10 || []).slice(-72).map((x) => Math.round(Number(x || 0) * 10) / 10),
          no2: (hrA.nitrogen_dioxide || []).slice(-72).map((x) => Math.round(Number(x || 0) * 10) / 10),
          so2: (hrA.sulphur_dioxide || []).slice(-72).map((x) => Math.round(Number(x || 0) * 10) / 10),
        },
      },
      iklim: {
        sicaklik_c: Math.round(Number(curW.temperature_2m || 0) * 10) / 10,
        nem_yuzde: Math.round(Number(curW.relative_humidity_2m || 0)),
        ruzgar_kmh: Math.round(Number(curW.wind_speed_10m || 0) * 10) / 10,
        ruzgar_yon_derece: Math.round(wDeg),
        ruzgar_yon_pusula: windCompass(wDeg),
        anlik_yagis_mm: Math.round(Number(curW.precipitation || 0) * 10) / 10,
        yagis_14g_mm: rain14,
        gunluk_14g: { time: (dayW.time || []).slice(0, 14), rain_mm: pastRain },
      },
    };
  });

  const worstAir = mergedDistricts.reduce((a, b) => (b.hava.pm2_5 > a.hava.pm2_5 ? b : a), mergedDistricts[0]);
  const bestAir = mergedDistricts.reduce((a, b) => (b.hava.pm2_5 < a.hava.pm2_5 ? b : a), mergedDistricts[0]);
  const avgPm25 = Math.round((mergedDistricts.reduce((s, d) => s + d.hava.pm2_5, 0) / mergedDistricts.length) * 10) / 10;
  const avgRain14 = Math.round((mergedDistricts.reduce((s, d) => s + d.iklim.yagis_14g_mm, 0) / mergedDistricts.length) * 10) / 10;
  const denom = Math.max(totAreas, 1);
  const nowStr = new Date().toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", hour12: false }).replace(",", "");

  const bootstrap = {
    updated_at: nowStr,
    live_status: { air: airStatus, weather: weatherStatus, earthquakes: eqBundle.events?.length ? "live" : "cached" },
    province_kpis: {
      toplam_nufus_2025: totPop,
      ilce_sayisi: mergedDistricts.length,
      mahalle_sayisi: mahalleIndex.length,
      afad_alan_sayisi: totAreas,
      afad_toplam_m2: totM2,
      il_ort_kisi_basi_m2: Math.round((totM2 / Math.max(totPop, 1)) * 100) / 100,
      elektrik_oran_yuzde: Math.round((totElk / denom) * 1000) / 10,
      su_oran_yuzde: Math.round((totSu / denom) * 1000) / 10,
      wc_oran_yuzde: Math.round((totWc / denom) * 1000) / 10,
      levha_oran_yuzde: Math.round((totLev / denom) * 1000) / 10,
      altyapi_hazirlik_skoru: Math.min(100, Math.round(((totElk + totSu + totWc) / (3 * denom)) * 1000) / 10),
      ort_pm25: avgPm25,
      en_kirli_ilce: {
        slug: worstAir.slug,
        name: worstAir.name,
        pm2_5: worstAir.hava.pm2_5,
        who_kati: worstAir.hava.who_pm25_kati,
        sigara: worstAir.hava.sigara_esdegeri,
        aqi: worstAir.hava.aqi,
      },
      en_temiz_ilce: { slug: bestAir.slug, name: bestAir.name, pm2_5: bestAir.hava.pm2_5, aqi: bestAir.hava.aqi },
      ort_yagis_14g_mm: avgRain14,
      yeterli_mahalle_sayisi: mahalleIndex.filter((m) => m.yeterlilik_durumu === "Yeterli").length,
      kisitli_mahalle_sayisi: mahalleIndex.filter((m) => String(m.yeterlilik_durumu).includes("Kısıtlı")).length,
      kritik_mahalle_sayisi: mahalleIndex.filter((m) => m.yeterlilik_durumu === "Alan Yok" || m.yeterlilik_durumu === "Kritik Açık").length,
      alan_yok_mahalle_sayisi: mahalleIndex.filter((m) => m.yeterlilik_durumu === "Alan Yok").length,
      toplam_kor_nokta_nufus: mahalleIndex.reduce((s, m) => s + Number(m.kor_nokta_nufus || 0), 0),
    },
    districts: mergedDistricts,
    earthquakes: eqBundle,
    kaf_fault: eqBundle.kaf_fault,
    mahalle_index: mahalleIndex,
    sources_meta: sourcesMeta,
  };

  return [bootstrap, districtsGeo];
}

function initMap() {
  state.map = L.map("map", { center: [40.82, 29.85], zoom: 10, zoomControl: true, preferCanvas: true });
  setBasemap(true);
  state.kafLayer = L.layerGroup().addTo(state.map);
  state.districtLayer = L.layerGroup().addTo(state.map);
  state.mahalleLayer = L.layerGroup().addTo(state.map);
  state.blindSpotLayer = L.layerGroup().addTo(state.map);
  state.mclpLayer = L.layerGroup().addTo(state.map);
  state.labelLayer = L.layerGroup().addTo(state.map);
  state.afadMarkerLayer = L.layerGroup().addTo(state.map);
  state.quakeLayer = L.layerGroup().addTo(state.map);
}

function setBasemap(dark) {
  state.darkBasemap = dark;
  document.getElementById("map").classList.toggle("map-dark-tiles", dark);
  if (!state.tileLayer) {
    state.tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap katılımcıları",
      maxZoom: 19,
    }).addTo(state.map);
  }
  const btn = document.getElementById("themeToggleBtn");
  btn.innerHTML = dark ? `☀️ <span class="hide-xs">Açık Altlık</span>` : `🌑 <span class="hide-xs">Koyu Altlık</span>`;
}

function setMobileTab(tab) {
  const activeTab = tab === "panel" || tab === "districts" ? tab : "map";
  document.body.classList.toggle("mobile-tab-map", activeTab === "map");
  document.body.classList.toggle("mobile-tab-panel", activeTab === "panel");
  document.body.classList.toggle("mobile-tab-districts", activeTab === "districts");
  document.getElementById("mobTabMap")?.classList.toggle("active", activeTab === "map");
  document.getElementById("mobTabPanel")?.classList.toggle("active", activeTab === "panel");
  document.getElementById("mobTabDistricts")?.classList.toggle("active", activeTab === "districts");

  const pop = document.getElementById("mapLayersPopover");
  if (pop) pop.classList.remove("open");
  document.getElementById("mobileLayersBtn")?.setAttribute("aria-expanded", "false");

  if (activeTab === "panel") {
    const sp = document.getElementById("sidePanel");
    if (sp) sp.scrollTop = 0;
  } else if (activeTab === "districts") {
    const dv = document.getElementById("mobileDistrictsView");
    if (dv) dv.scrollTop = 0;
  } else if (state.map) {
    setTimeout(() => state.map.invalidateSize(), 120);
  }
}

function renderMobilePeekCard() {
  if (!state.bootstrap) return;
  const titleEl = document.getElementById("peekTitle");
  const badgeEl = document.getElementById("peekBadge");
  const subEl = document.getElementById("peekSub");
  const ctaEl = document.getElementById("peekCta");
  const tabLbl = document.getElementById("mobTabPanelLabel");
  if (!titleEl || !badgeEl || !subEl || !ctaEl) return;

  if (!state.selectedDistrict) {
    const k = state.bootstrap.province_kpis;
    titleEl.textContent = "Kocaeli · 12 İlçe";
    badgeEl.innerHTML = `<span class="status-chip st-warn">${k.yeterli_mahalle_sayisi}/${k.mahalle_sayisi} Yeterli</span>`;
    subEl.textContent = `En kirli: ${k.en_kirli_ilce.name} ${fmtDec(k.en_kirli_ilce.pm2_5)} µg/m³ · ${fmtInt(k.afad_alan_sayisi)} AFAD alanı`;
    ctaEl.textContent = "Özet ›";
    if (tabLbl) tabLbl.textContent = "Karne";
  } else if (!state.selectedMahalle) {
    const d = districtBySlug(state.selectedDistrict);
    const cls = d.altyapi_hazirlik_skoru >= 60 ? "st-ok" : d.altyapi_hazirlik_skoru >= 35 ? "st-warn" : "st-crit";
    titleEl.textContent = `${d.name} İlçesi`;
    badgeEl.innerHTML = `<span class="status-chip ${cls}">%${d.altyapi_hazirlik_skoru} Altyapı</span>`;
    subEl.textContent = `${fmtInt(d.nufus_2025)} kişi · ${d.mahalle_sayisi} mah. · PM2.5 ${fmtDec(d.hava?.pm2_5 || 0)} µg/m³`;
    ctaEl.textContent = "Karne ›";
    if (tabLbl) tabLbl.textContent = d.name;
  } else {
    const mGj = state.mahalleGeoCache[state.selectedDistrict];
    const p = mGj?.features.find((f) => f.properties.mahalle === state.selectedMahalle)?.properties;
    if (!p) return;
    const mclpLen = Array.isArray(p.mclp_onerileri) ? p.mclp_onerileri.length : 0;
    titleEl.textContent = `${p.mahalle} Mh.`;
    badgeEl.innerHTML = statusChipHtml(p.yeterlilik_durumu);
    subEl.textContent = `E2SFCA ${fmtDec(p.e2sfca_m2_kisi, 2)} m²/k · ${p.afad_alan_sayisi} AFAD · ★ ${mclpLen} MCLP`;
    ctaEl.textContent = "Öneriler ›";
    if (tabLbl) tabLbl.textContent = p.mahalle;
  }
}

function renderMobileKpiGrid() {
  const wrap = document.getElementById("mobileKpiGrid");
  if (!wrap || !state.bootstrap) return;
  const k = state.bootstrap.province_kpis;
  const q = state.bootstrap.earthquakes;
  const dirty = k.en_kirli_ilce;
  const maxEv = q.max_event;
  wrap.innerHTML = `
    <div class="m-kpi-tile" style="border-top-color:var(--amber)">
      <div class="m-kpi-lbl">CANLI HAVA</div>
      <div class="m-kpi-val">${dirty.name}: ${fmtDec(dirty.pm2_5)}</div>
      <div class="m-kpi-sub">DSÖ ${fmtDec(dirty.who_kati, 1)}× · Temiz: ${k.en_temiz_ilce.name}</div>
    </div>
    <div class="m-kpi-tile" style="border-top-color:var(--emerald)">
      <div class="m-kpi-lbl">AFAD &amp; E2SFCA</div>
      <div class="m-kpi-val">${fmtInt(k.afad_alan_sayisi)} Alan</div>
      <div class="m-kpi-sub">${k.yeterli_mahalle_sayisi}/${k.mahalle_sayisi} yeterli · ${fmtDec(k.afad_toplam_m2 / 1e6, 2)}M m²</div>
    </div>
    <div class="m-kpi-tile" style="border-top-color:var(--coral)">
      <div class="m-kpi-lbl">AFAD SİSMİK (90G)</div>
      <div class="m-kpi-val">${q.count_90d} Deprem</div>
      <div class="m-kpi-sub">${maxEv ? `En büyük: M${fmtDec(maxEv.magnitude)} · 7g: ${q.count_7d}` : "Kayıt yok"}</div>
    </div>
    <div class="m-kpi-tile" style="border-top-color:var(--cyan)">
      <div class="m-kpi-lbl">2025 NÜFUS &amp; İKLİM</div>
      <div class="m-kpi-val">${fmtDec(k.toplam_nufus_2025 / 1e6, 2)}M Kişi</div>
      <div class="m-kpi-sub">${k.mahalle_sayisi} mah. · 14g yağış ${fmtDec(k.ort_yagis_14g_mm)} mm</div>
    </div>`;
}

function renderMobileDistrictsList() {
  const wrap = document.getElementById("mobileDistrictsView");
  if (!wrap || !state.bootstrap) return;
  const k = state.bootstrap.province_kpis;
  const districts = state.bootstrap.districts;
  wrap.innerHTML = `
    <button class="mob-dist-card ${state.selectedDistrict === null ? "active" : ""}" data-slug="all" type="button">
      <div>
        <div class="mob-dist-name">Tüm Kocaeli (12 İlçe)</div>
        <div class="mob-dist-meta">${fmtInt(k.toplam_nufus_2025)} nüfus · ${k.mahalle_sayisi} mahalle · ${fmtInt(k.afad_alan_sayisi)} AFAD</div>
      </div>
      <div class="mob-dist-badges">
        <span class="status-chip st-warn">${k.yeterli_mahalle_sayisi}/${k.mahalle_sayisi} Yeterli</span>
      </div>
    </button>
    ${districts
      .map((d) => {
        const pm = d.hava?.pm2_5 || 0;
        const pmCol = pm25Color(pm);
        const cls = d.altyapi_hazirlik_skoru >= 60 ? "st-ok" : d.altyapi_hazirlik_skoru >= 35 ? "st-warn" : "st-crit";
        return `
        <button class="mob-dist-card ${state.selectedDistrict === d.slug ? "active" : ""}" data-slug="${d.slug}" type="button">
          <div>
            <div class="mob-dist-name">${d.name}</div>
            <div class="mob-dist-meta">${fmtInt(d.nufus_2025)} kişi · ${d.mahalle_sayisi} mah. (${d.yeterli_mahalle_sayisi} yeterli) · ${d.afad_alan_sayisi} AFAD</div>
          </div>
          <div class="mob-dist-badges">
            <span class="mono-badge" style="color:${pmCol}">PM2.5: ${fmtDec(pm)}</span>
            <span class="status-chip ${cls}">%${d.altyapi_hazirlik_skoru} alt.</span>
          </div>
        </button>`;
      })
      .join("")}`;

  wrap.querySelectorAll(".mob-dist-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slug = btn.dataset.slug;
      if (slug === "all") resetToProvince();
      else selectDistrict(slug, null);
      setMobileTab("map");
    });
  });
}

function renderTopKPIs() {
  const b = state.bootstrap;
  const k = b.province_kpis;
  const q = b.earthquakes;
  const dirty = k.en_kirli_ilce;
  const clean = k.en_temiz_ilce;

  document.getElementById("kpiAirVal").textContent = `${dirty.name}: ${fmtDec(dirty.pm2_5)} µg/m³`;
  document.getElementById("kpiAirSub").innerHTML =
    `DSÖ sınırının <b>${fmtDec(dirty.who_kati, 2)}×</b> katı (≈${fmtDec(dirty.sigara, 2)} sigara/gün) · En temiz: <b>${clean.name}</b> (${fmtDec(clean.pm2_5)})`;

  document.getElementById("kpiAfadVal").textContent = `${fmtInt(k.afad_alan_sayisi)} Alan · ${fmtDec(k.afad_toplam_m2 / 1e6, 2)}M m²`;
  document.getElementById("kpiAfadSub").innerHTML =
    `<b>${k.yeterli_mahalle_sayisi}/${k.mahalle_sayisi}</b> mahalle tam yeterli · <b>${fmtInt(k.kritik_mahalle_sayisi)}</b> kritik/alansız · Kör nokta: <b>${fmtInt(k.toplam_kor_nokta_nufus)}</b>`;

  const maxEv = q.max_event;
  document.getElementById("kpiQuakeVal").textContent = `${q.count_90d} Deprem (90g)`;
  if (maxEv) {
    document.getElementById("kpiQuakeSub").innerHTML =
      `Son 7g: <b>${q.count_7d}</b> · En büyük: <span class="kpi-link" id="jumpMaxQuakeBtn">M${fmtDec(maxEv.magnitude)} — ${maxEv.location}</span>`;
    document.getElementById("jumpMaxQuakeBtn")?.addEventListener("click", () => jumpToQuake(maxEv));
  } else {
    document.getElementById("kpiQuakeSub").textContent = "Son 90 günde Kocaeli çevresinde M≥0.5 olay bulunmadı.";
  }

  document.getElementById("kpiPopVal").textContent = `${fmtInt(k.toplam_nufus_2025)} Kişi`;
  document.getElementById("kpiPopSub").innerHTML =
    `<b>12</b> ilçe · <b>${k.mahalle_sayisi}</b> kesin mahalle · 14g yağış <b>${fmtDec(k.ort_yagis_14g_mm)} mm</b>`;

  const stText = b.live_status.air === "live" && b.live_status.earthquakes === "live" ? "CANLI" : "ÖNBELLEK";
  document.getElementById("liveTimeText").textContent = `${stText} · ${b.updated_at.slice(11, 16)}`;
  renderMobileKpiGrid();
  renderMobilePeekCard();
}

function renderDistrictPills() {
  const wrap = document.getElementById("districtPills");
  const districts = state.bootstrap.districts;
  wrap.innerHTML = `<button class="d-pill ${state.selectedDistrict === null ? "active" : ""}" data-slug="all" type="button">Tüm Kocaeli (12)</button>`;
  for (const d of districts) {
    const btn = document.createElement("button");
    btn.className = `d-pill ${state.selectedDistrict === d.slug ? "active" : ""}`;
    btn.dataset.slug = d.slug;
    btn.type = "button";
    btn.textContent = d.name;
    wrap.appendChild(btn);
  }
  wrap.querySelectorAll(".d-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slug = btn.dataset.slug;
      if (slug === "all") resetToProvince();
      else selectDistrict(slug, null);
    });
  });
  renderMobileDistrictsList();
}

function renderLegend() {
  const el = document.getElementById("mapLegend");
  if (state.selectedDistrict) {
    el.innerHTML = `
      <b>E2SFCA + Altyapı:</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#10b981"></i>Yeterli</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>Altyapı/Erişim Kısıtlı</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>Kritik Açık</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#7f1d1d"></i>Alan Yok</span>
      ${state.selectedMahalle ? `<span class="legend-item"><i class="legend-swatch" style="background:#8b5cf6"></i>★ MCLP Önerisi</span>` : ""}
    `;
    return;
  }
  if (state.mode === "air") {
    el.innerHTML = `
      <b>PM2.5 (µg/m³):</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#10b981"></i>≤15</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#84cc16"></i>15–25</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>25–40</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>&gt;40 Yüksek</span>
    `;
  } else if (state.mode === "afad") {
    el.innerHTML = `
      <b>AFAD Altyapı (%):</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#10b981"></i>≥%85</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#84cc16"></i>%60–85</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>%35–60</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>&lt;%35</span>
    `;
  } else if (state.mode === "quakes") {
    el.innerHTML = `
      <b>Derinlik:</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>≤7 km</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>7–15 km</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#38bdf8"></i>&gt;15 km</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f43f5e"></i>KAF</span>
    `;
  } else {
    el.innerHTML = `
      <b>14g Yağış:</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#94a3b8"></i>&lt;30 mm</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#38bdf8"></i>50–70</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#0284c7"></i>&gt;90 mm</span>
    `;
  }
}

function renderMapLayers() {
  state.kafLayer.clearLayers();
  state.districtLayer.clearLayers();
  state.mahalleLayer.clearLayers();
  state.blindSpotLayer.clearLayers();
  state.mclpLayer.clearLayers();
  state.labelLayer.clearLayers();
  state.afadMarkerLayer.clearLayers();
  state.quakeLayer.clearLayers();

  const showKaf = document.getElementById("chkShowKaf").checked;
  const showAfad = document.getElementById("chkShowAfadMarkers").checked;
  const showBlind = document.getElementById("chkShowBlindSpots").checked;
  const showMclp = document.getElementById("chkShowMclp").checked;

  if (showKaf && (state.mode === "afad" || state.mode === "quakes" || state.selectedDistrict)) {
    L.geoJSON(state.bootstrap.kaf_fault, {
      style: { color: "#f43f5e", weight: 3, dashArray: "8, 6", opacity: 0.85 },
      onEachFeature: (f, layer) => layer.bindTooltip(`${f.properties.name}<br><small>${f.properties.etiket}</small>`),
    }).addTo(state.kafLayer);
  }

  const backProvBtn = document.getElementById("backToProvinceBtn");
  const backDistBtn = document.getElementById("backToDistrictBtn");
  const locChip = document.getElementById("activeLocationChip");

  if (!state.selectedDistrict) {
    backProvBtn.classList.add("hidden");
    backDistBtn.classList.add("hidden");
    locChip.textContent = "📍 Kocaeli İli · 12 İlçe";

    const geoLayer = L.geoJSON(state.districtsGeo, {
      style: (feat) => {
        const d = districtBySlug(feat.properties.slug);
        let fill = "#38bdf8", fillOpacity = 0.52;
        if (state.mode === "air") fill = pm25Color(d?.hava?.pm2_5 || 0);
        else if (state.mode === "afad") fill = readinessColor(d?.altyapi_hazirlik_skoru || 0);
        else if (state.mode === "climate") fill = rainColor(d?.iklim?.yagis_14g_mm || 0);
        else if (state.mode === "quakes") { fill = "#1e293b"; fillOpacity = 0.32; }
        return { color: "#0f172a", weight: 1.6, fillColor: fill, fillOpacity };
      },
      onEachFeature: (feat, layer) => {
        const d = districtBySlug(feat.properties.slug);
        if (!isTouchDevice()) {
          layer.bindTooltip(
            `<div style="font-family:sans-serif;min-width:190px">
              <b>${d.name}</b> (${d.mahalle_sayisi} mah · ${d.yeterli_mahalle_sayisi} yeterli)<br>
              Nüfus: <b>${fmtInt(d.nufus_2025)}</b> · PM2.5: <b>${fmtDec(d?.hava?.pm2_5 || 0)} µg/m³</b><br>
              E2SFCA Ort: <b>${fmtDec(d.e2sfca_ort_m2 || 0, 2)} m²/k</b> · Altyapı <b>%${d.altyapi_hazirlik_skoru}</b>
            </div>`,
            { sticky: true }
          );
          layer.on({
            mouseover: (e) => e.target.setStyle({ weight: 2.8, color: "#38bdf8" }),
            mouseout: (e) => geoLayer.resetStyle(e.target),
          });
        }
        layer.on({
          click: () => selectDistrict(d.slug, null),
        });
      },
    }).addTo(state.districtLayer);

    for (const d of state.bootstrap.districts) {
      let badgeVal = `${fmtDec(d.hava?.pm2_5 || 0)} µg/m³`;
      if (state.mode === "afad") badgeVal = `%${d.altyapi_hazirlik_skoru} alt.`;
      else if (state.mode === "climate") badgeVal = `${fmtDec(d.iklim?.sicaklik_c || 0)}°C · ${d.iklim?.ruzgar_yon_pusula}`;
      else if (state.mode === "quakes") badgeVal = `${d.mahalle_sayisi} mah.`;

      L.marker([d.rep_lat, d.rep_lon], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          iconSize: [96, 32],
          iconAnchor: [48, 16],
          html: `<div class="district-label-badge">${d.name}<span class="district-label-sub">${badgeVal}</span></div>`,
        }),
      }).addTo(state.labelLayer);
    }

    if (state.mode === "afad" && showAfad) renderAfadMarkers("all");
  } else {
    const d = districtBySlug(state.selectedDistrict);
    backProvBtn.classList.remove("hidden");
    if (state.selectedMahalle) {
      backDistBtn.classList.remove("hidden");
      backDistBtn.textContent = `← ${d.name}`;
      locChip.textContent = `📍 ${d.name} › ${state.selectedMahalle}`;
    } else {
      backDistBtn.classList.add("hidden");
      locChip.textContent = `📍 ${d.name} · ${d.mahalle_sayisi} Mahalle`;
    }

    const otherDistricts = {
      type: "FeatureCollection",
      features: state.districtsGeo.features.filter((f) => f.properties.slug !== state.selectedDistrict),
    };
    L.geoJSON(otherDistricts, {
      style: { color: "#334155", weight: 1, fillColor: "#0f172a", fillOpacity: 0.45 },
      interactive: false,
    }).addTo(state.districtLayer);

    const mGj = state.mahalleGeoCache[state.selectedDistrict];
    if (mGj) {
      const mLayer = L.geoJSON(mGj, {
        style: (feat) => {
          const p = feat.properties;
          const isSel = state.selectedMahalle === p.mahalle;
          const hasMahSel = Boolean(state.selectedMahalle);
          return {
            color: isSel ? "#38bdf8" : "#0f172a",
            weight: isSel ? 3.5 : 1.2,
            fillColor: mahalleColor(p.yeterlilik_durumu),
            fillOpacity: isSel ? 0.52 : hasMahSel ? 0.14 : 0.46,
          };
        },
        onEachFeature: (feat, layer) => {
          const p = feat.properties;
          if (!isTouchDevice()) {
            layer.bindTooltip(
              `<div style="font-family:sans-serif;min-width:195px">
                <b>${p.mahalle}</b> (${p.ilce})<br>
                2025 Nüfus: <b>${fmtInt(p.nufus_2025)}</b><br>
                E2SFCA: <b>${fmtDec(p.e2sfca_m2_kisi, 2)} m²/k</b> (Ham: ${fmtDec(p.kisi_basi_m2, 2)})<br>
                15 Dk Erişim: <b>%${p.erisim_kapsama_yuzde}</b> (Kırılgan %${p.kirilgan_kapsama_yuzde})<br>
                Karar: <b>${p.yeterlilik_durumu}</b>
              </div>`,
              { sticky: true }
            );
            layer.on({
              mouseover: (e) => e.target.setStyle({ weight: 2.8, color: "#7dd3fc" }),
              mouseout: (e) => mLayer.resetStyle(e.target),
            });
          }
          layer.on({
            click: () => selectMahalle(p.mahalle, true),
          });
        },
      }).addTo(state.mahalleLayer);

      const sortedFeatures = [...mGj.features].sort((a, b) => b.properties.nufus_2025 - a.properties.nufus_2025);
      for (const feat of sortedFeatures.slice(0, 18)) {
        const p = feat.properties;
        L.marker([p.lat, p.lon], {
          interactive: false,
          icon: L.divIcon({
            className: "",
            iconSize: [110, 18],
            iconAnchor: [55, 9],
            html: `<div class="mahalle-label-badge">${p.mahalle}</div>`,
          }),
        }).addTo(state.labelLayer);
      }

      // Dedicated Mahalle overlays: Blind Spots + HiGHS MILP MCLP Recommendations
      if (state.selectedMahalle) {
        const selProps = mGj.features.find((f) => f.properties.mahalle === state.selectedMahalle)?.properties;
        if (selProps) {
          if (showBlind && Array.isArray(selProps.kor_nokta_noktalari)) {
            for (const [blat, blon, bpop, bscore] of selProps.kor_nokta_noktalari) {
              L.circleMarker([blat, blon], {
                radius: 6.5,
                color: "#7f1d1d",
                weight: 1.2,
                fillColor: "#ef4444",
                fillOpacity: 0.72,
              })
                .bindTooltip(`Kör Nokta Hücresi (~${fmtInt(bpop)} kişi · E2SFCA: ${fmtDec(bscore, 2)} m²/k)`)
                .addTo(state.blindSpotLayer);
            }
          }
          if (showMclp && Array.isArray(selProps.mclp_onerileri)) {
            for (const rec of selProps.mclp_onerileri) {
              L.circle([rec.lat, rec.lon], {
                radius: rec.etki_capi_m,
                color: "#8b5cf6",
                weight: 2,
                dashArray: "6, 5",
                fillColor: "#8b5cf6",
                fillOpacity: 0.1,
              }).addTo(state.mclpLayer);

              L.marker([rec.lat, rec.lon], {
                icon: L.divIcon({
                  className: "",
                  iconSize: [30, 30],
                  iconAnchor: [15, 15],
                  html: `<div style="width:30px;height:30px;border-radius:50%;background:#7c3aed;border:2px solid #fff;color:#fff;display:grid;place-items:center;font-weight:800;font-size:13px;box-shadow:0 0 12px rgba(139,92,246,0.9);">★</div>`,
                }),
              })
                .bindPopup(
                  `<div style="font-family:sans-serif;min-width:210px">
                    <h4 style="margin:0 0 5px 0;color:#c4b5fd">★ MCLP Öneri #${rec.sira} — ${rec.mahalle}</h4>
                    <b>Kurtarılan Nüfus:</b> ~${fmtInt(rec.kurtarilan_nufus)} kişi (842 m çap)<br>
                    <b>AFAD 1.5 / 2.5 m²:</b> ≥${fmtInt(rec.min_alan_afad_1_5_m2)} / ${fmtInt(rec.hedef_alan_afad_2_5_m2)} m²<br>
                    <b>Sphere 3.5 m²:</b> ≥${fmtInt(rec.hedef_alan_sphere_3_5_m2)} m²<br>
                    <small style="color:#cbd5e1">${rec.eylem_onerisi}</small>
                  </div>`,
                  popupOpts()
                )
                .bindTooltip(`★ MCLP Öneri #${rec.sira}: +${fmtInt(rec.kurtarilan_nufus)} kişi`)
                .addTo(state.mclpLayer);
            }
          }
        }
      }
    }

    if (showAfad) renderAfadMarkers(state.selectedDistrict);
  }

  if (state.mode === "quakes") {
    for (const ev of state.bootstrap.earthquakes.events) {
      const col = depthColor(ev.depth_km);
      L.circleMarker([ev.latitude, ev.longitude], {
        radius: Math.max(5, ev.magnitude * 4.2),
        color: "#ffffff",
        weight: 1.2,
        fillColor: col,
        fillOpacity: 0.85,
      })
        .bindPopup(
          `<div style="font-family:sans-serif;min-width:200px">
            <h4 style="margin:0 0 5px 0;color:${col}">M ${fmtDec(ev.magnitude)} (${ev.type})</h4>
            <b>Konum:</b> ${ev.location}<br>
            <b>Tarih:</b> ${ev.date.replace("T", " ").slice(0, 19)} UTC<br>
            <b>Derinlik:</b> ${ev.depth_km} km · İzmit'e ${ev.dist_izmit_km} km
          </div>`,
          popupOpts()
        )
        .addTo(state.quakeLayer);
    }
  }

  renderLegend();
  renderMobilePeekCard();
}

function renderAfadMarkers(slug) {
  const areas = slug === "all" ? state.afadCache.all : state.afadCache[slug];
  if (!areas) return;

  const isProvinceAll = slug === "all";
  for (const a of areas) {
    if (state.selectedMahalle && a.mahalle !== state.selectedMahalle) {
      L.circleMarker([a.lat, a.lon], {
        radius: 3.5,
        color: "#475569",
        weight: 1,
        fillColor: "#64748b",
        fillOpacity: 0.3,
      })
        .bindTooltip(`${a.alan_adi} (${a.mahalle})`)
        .addTo(state.afadMarkerLayer);
      continue;
    }

    const r = isProvinceAll ? 3.5 : Math.min(11, Math.max(5.5, Math.sqrt(a.yuzolcumu_m2) / 38));
    const marker = L.circleMarker([a.lat, a.lon], {
      radius: r,
      color: "#ffffff",
      weight: isProvinceAll ? 0.6 : 1.5,
      fillColor: a.konum_kalitesi === "tam_koordinat" ? "#10b981" : "#38bdf8",
      fillOpacity: isProvinceAll ? 0.72 : 0.9,
    });
    const qualLabel =
      a.konum_kalitesi === "tam_koordinat" ? "Doğrulanmış Saha Koordinatı" : "Resmi Mahalle Poligon İçi Yerleşim";
    marker.bindPopup(
      `<div style="font-family:sans-serif;min-width:210px">
        <h4 style="margin:0 0 5px 0;color:#6ee7b7">${a.alan_adi}</h4>
        <b>İlçe / Mahalle:</b> ${a.ilce} / ${a.mahalle}<br>
        <b>Cadde-Sokak:</b> ${a.cadde_sokak || "-"}<br>
        <b>Yüzölçümü:</b> ${fmtInt(a.yuzolcumu_m2)} m²<br>
        <b>Kapasite (1.5 / 2.5 m²):</b> ${fmtInt(a.kapasite_1_5)} / ${fmtInt(a.kapasite_2_5)} kişi<br>
        <small style="color:#94a3b8">${qualLabel}</small>
      </div>`,
      popupOpts()
    );
    marker.bindTooltip(`${a.alan_adi} — ${fmtInt(a.yuzolcumu_m2)} m²`);
    marker.addTo(state.afadMarkerLayer);
  }
}

async function selectDistrict(slug, mahalleName = null) {
  state.selectedDistrict = slug;
  state.selectedMahalle = mahalleName;
  renderDistrictPills();

  await fetchDistrictMahalle(slug);
  await fetchAfadAreas(slug);
  renderMapLayers();

  const d = districtBySlug(slug);
  if (mahalleName) {
    const feat = state.mahalleGeoCache[slug].features.find((f) => f.properties.mahalle === mahalleName);
    if (feat?.properties?.bbox) {
      const [sLat, wLon, nLat, eLon] = feat.properties.bbox;
      state.map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [45, 45], maxZoom: 15 });
    }
  } else if (d?.bbox) {
    const [sLat, wLon, nLat, eLon] = d.bbox;
    state.map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [26, 26] });
  }

  renderSidePanel();
}

function selectMahalle(mahalleName, fitMap = true) {
  state.selectedMahalle = mahalleName;
  renderMapLayers();
  if (fitMap && state.selectedDistrict && state.mahalleGeoCache[state.selectedDistrict]) {
    const feat = state.mahalleGeoCache[state.selectedDistrict].features.find(
      (f) => f.properties.mahalle === mahalleName
    );
    if (feat?.properties?.bbox) {
      const [sLat, wLon, nLat, eLon] = feat.properties.bbox;
      state.map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [48, 48], maxZoom: 15 });
    }
  }
  renderSidePanel();
}

function resetToDistrict() {
  if (!state.selectedDistrict) return resetToProvince();
  state.selectedMahalle = null;
  const d = districtBySlug(state.selectedDistrict);
  const inp = document.getElementById("globalSearchInput");
  if (inp && d) inp.value = `${d.name} (İlçe)`;
  renderMapLayers();
  if (d?.bbox) {
    const [sLat, wLon, nLat, eLon] = d.bbox;
    state.map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [26, 26] });
  }
  renderSidePanel();
}

function resetToProvince() {
  state.selectedDistrict = null;
  state.selectedMahalle = null;
  const inp = document.getElementById("globalSearchInput");
  if (inp) inp.value = "";
  document.getElementById("clearSearchBtn")?.classList.add("hidden");
  document.getElementById("searchDropdown")?.classList.add("hidden");
  renderDistrictPills();
  renderMapLayers();
  if (state.districtsGeo) {
    state.map.fitBounds(L.geoJSON(state.districtsGeo).getBounds(), { padding: [18, 18] });
  }
  renderSidePanel();
}

function jumpToQuake(ev) {
  state.mode = "quakes";
  document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === "quakes"));
  state.selectedDistrict = null;
  state.selectedMahalle = null;
  renderDistrictPills();
  renderMapLayers();
  state.map.setView([ev.latitude, ev.longitude], 12);
  setMobileTab("map");
}

function renderSidePanel() {
  const provView = document.getElementById("provinceView");
  const distView = document.getElementById("districtView");
  const mahView = document.getElementById("mahalleView");

  provView.classList.add("hidden");
  distView.classList.add("hidden");
  mahView.classList.add("hidden");

  if (!state.selectedDistrict) {
    provView.classList.remove("hidden");
    renderProvinceChartsAndTables();
  } else if (!state.selectedMahalle) {
    distView.classList.remove("hidden");
    renderDistrictView();
  } else {
    mahView.classList.remove("hidden");
    renderMahalleSpecialView();
  }
}

function destroyChart(id) {
  if (state.charts[id]) {
    state.charts[id].destroy();
    delete state.charts[id];
  }
}

function renderProvinceChartsAndTables() {
  const b = state.bootstrap;
  const k = b.province_kpis;
  const districts = b.districts;

  const sortedAfad = [...districts].sort((a, c) => a.altyapi_hazirlik_skoru - c.altyapi_hazirlik_skoru);
  const lowestAfad = sortedAfad[0];
  const highestAfad = sortedAfad[sortedAfad.length - 1];
  document.getElementById("provinceInsightText").innerHTML =
    `<b>Hava Eşitsizliği:</b> Bugün <b>${k.en_kirli_ilce.name}</b> PM2.5 <b>${fmtDec(k.en_kirli_ilce.pm2_5)} µg/m³</b> ` +
    `(DSÖ sınırının <b>${fmtDec(k.en_kirli_ilce.who_kati, 1)}×</b> katı) iken <b>${k.en_temiz_ilce.name}</b> ${fmtDec(k.en_temiz_ilce.pm2_5)} µg/m³. ` +
    `<br><b>E2SFCA Gerçek Yeterlilik:</b> 472 mahallenin yalnızca <b>${k.yeterli_mahalle_sayisi}</b> tanesi hem alan hem 15 dk yürüme hem altyapıda tam yeterli; ` +
    `<b>${lowestAfad.name}</b> %${lowestAfad.altyapi_hazirlik_skoru} altyapı hazırlığıyla (vs ${highestAfad.name} %${highestAfad.altyapi_hazirlik_skoru}) acil yatırım bekliyor.`;

  const byAir = [...districts].sort((a, c) => (c.hava?.pm2_5 || 0) - (a.hava?.pm2_5 || 0));
  destroyChart("provinceAir");
  state.charts.provinceAir = new Chart(document.getElementById("chartProvinceAir").getContext("2d"), {
    type: "bar",
    data: {
      labels: byAir.map((d) => d.name),
      datasets: [
        { label: "PM2.5 (µg/m³)", data: byAir.map((d) => d.hava?.pm2_5 || 0), backgroundColor: byAir.map((d) => pm25Color(d.hava?.pm2_5 || 0)), borderRadius: 4 },
        { label: "DSÖ 24s Sınırı (15)", type: "line", data: byAir.map(() => 15), borderColor: "#38bdf8", borderDash: [5, 5], borderWidth: 1.5, pointRadius: 0 },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 11 } } } },
      scales: {
        x: { grid: { color: "rgba(148,163,184,0.1)" }, ticks: { color: "#94a3b8", font: { size: 10 } } },
        y: { grid: { display: false }, ticks: { autoSkip: false, color: "#e2e8f0", font: { size: 11 } } },
      },
    },
  });

  const byInf = [...districts].sort((a, c) => a.altyapi_hazirlik_skoru - c.altyapi_hazirlik_skoru);
  destroyChart("provinceAfad");
  state.charts.provinceAfad = new Chart(document.getElementById("chartProvinceAfad").getContext("2d"), {
    type: "bar",
    data: {
      labels: byInf.map((d) => d.name),
      datasets: [
        { label: "Elektrik %", data: byInf.map((d) => Math.min(100, Math.round((d.elektrik_var / Math.max(d.afad_alan_sayisi, 1)) * 100))), backgroundColor: "#f59e0b" },
        { label: "Su %", data: byInf.map((d) => Math.min(100, Math.round((d.su_var / Math.max(d.afad_alan_sayisi, 1)) * 100))), backgroundColor: "#38bdf8" },
        { label: "WC %", data: byInf.map((d) => Math.min(100, Math.round((d.wc_var / Math.max(d.afad_alan_sayisi, 1)) * 100))), backgroundColor: "#10b981" },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 11 } } } },
      scales: {
        x: { max: 100, grid: { color: "rgba(148,163,184,0.1)" }, ticks: { color: "#94a3b8", font: { size: 10 } } },
        y: { grid: { display: false }, ticks: { autoSkip: false, color: "#e2e8f0", font: { size: 10.5 } } },
      },
    },
  });

  const qList = document.getElementById("quakeFeedList");
  const qEvents = b.earthquakes.events;
  document.getElementById("quakeFeedCount").textContent = `${qEvents.length} olay`;
  qList.innerHTML = !qEvents.length
    ? `<div style="color:var(--text-muted);font-size:0.8rem">Son 90 günde olay kaydı bulunamadı.</div>`
    : qEvents
        .slice(0, 20)
        .map((ev, idx) => {
          const bg = depthColor(ev.depth_km);
          return `
          <div class="quake-row" data-qidx="${idx}">
            <span class="mag-pill" style="background:${bg}22;color:${bg};border:1px solid ${bg}66">M ${fmtDec(ev.magnitude)}</span>
            <div style="flex:1;min-width:0">
              <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ev.location}</div>
              <div style="font-size:0.71rem;color:var(--text-muted)">${ev.date.replace("T", " ").slice(0, 16)} · ${ev.depth_km} km · İzmit'e ${ev.dist_izmit_km} km</div>
            </div>
          </div>`;
        })
        .join("");
  qList.querySelectorAll(".quake-row").forEach((el) => {
    el.addEventListener("click", () => jumpToQuake(qEvents[Number(el.dataset.qidx)]));
  });

  const critMah = b.mahalle_index
    .filter((m) => m.nufus_2025 >= 5000 && m.yeterlilik_durumu !== "Yeterli")
    .sort((a, c) => Number(a.e2sfca_m2_kisi || 0) - Number(c.e2sfca_m2_kisi || 0) || c.nufus_2025 - a.nufus_2025)
    .slice(0, 25);

  document.getElementById("criticalMahalleTableWrap").innerHTML = `
    <table class="data-table sources-table">
      <thead><tr><th>Mahalle</th><th>İlçe</th><th class="num-mono">Nüfus</th><th class="num-mono">E2SFCA</th><th>Karar</th></tr></thead>
      <tbody>
        ${critMah
          .map(
            (m) => `
          <tr class="clickable-row" data-slug="${m.ilce_slug}" data-mah="${m.mahalle}">
            <td><b>${m.mahalle}</b></td>
            <td>${m.ilce}</td>
            <td class="num-mono">${fmtInt(m.nufus_2025)}</td>
            <td class="num-mono">${fmtDec(m.e2sfca_m2_kisi, 2)} m²</td>
            <td>${statusChipHtml(m.yeterlilik_durumu)}</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;
  document.querySelectorAll("#criticalMahalleTableWrap .clickable-row").forEach((row) => {
    row.addEventListener("click", () => selectDistrict(row.dataset.slug, row.dataset.mah));
  });
}

function renderDistrictView() {
  const d = districtBySlug(state.selectedDistrict);
  const elkPct = Math.min(100, Math.round((d.elektrik_var / Math.max(d.afad_alan_sayisi, 1)) * 100));
  const suPct = Math.min(100, Math.round((d.su_var / Math.max(d.afad_alan_sayisi, 1)) * 100));
  const wcPct = Math.min(100, Math.round((d.wc_var / Math.max(d.afad_alan_sayisi, 1)) * 100));
  const levPct = Math.min(100, Math.round((d.levha_var / Math.max(d.afad_alan_sayisi, 1)) * 100));

  document.getElementById("districtScorecard").innerHTML = `
    <div class="scorecard-top">
      <div>
        <h3 class="scorecard-title">${d.name} İlçesi</h3>
        <div class="scorecard-sub">${d.mahalle_sayisi} Mahalle (${d.yeterli_mahalle_sayisi} yeterli) · ${fmtDec(d.alan_km2, 1)} km² · Kör nokta: ${fmtInt(d.kor_nokta_nufus)} kişi</div>
      </div>
      <span class="mono-badge" style="color:${pm25Color(d.hava.pm2_5)}">PM2.5: ${fmtDec(d.hava.pm2_5)}</span>
    </div>
    <div class="metric-grid">
      <div class="metric-mini"><div class="lbl">2025 TÜİK Nüfus</div><div class="val">${fmtInt(d.nufus_2025)}</div></div>
      <div class="metric-mini"><div class="lbl">E2SFCA / 15 Dk Erişim</div><div class="val">${fmtDec(d.e2sfca_ort_m2, 2)} m² · %${d.erisim_kapsama_yuzde}</div></div>
      <div class="metric-mini"><div class="lbl">AFAD Resmi Alan</div><div class="val">${d.afad_alan_sayisi} alan · ${fmtDec(d.afad_kisi_basi_m2, 2)} m²/k</div></div>
      <div class="metric-mini"><div class="lbl">Hava / 14g Yağış</div><div class="val">${fmtDec(d.iklim.sicaklik_c)}°C · ${fmtDec(d.iklim.yagis_14g_mm)} mm</div></div>
    </div>
    <div class="infra-bars">
      <div class="infra-row"><span>⚡ Elektrik</span><div class="infra-track"><div class="infra-fill" style="width:${elkPct}%;background:#f59e0b"></div></div><span class="num-mono">%${elkPct}</span></div>
      <div class="infra-row"><span>💧 İçme Suyu</span><div class="infra-track"><div class="infra-fill" style="width:${suPct}%;background:#38bdf8"></div></div><span class="num-mono">%${suPct}</span></div>
      <div class="infra-row"><span>🚻 Tuvalet</span><div class="infra-track"><div class="infra-fill" style="width:${wcPct}%;background:#10b981"></div></div><span class="num-mono">%${wcPct}</span></div>
      <div class="infra-row"><span>🪧 Levha</span><div class="infra-track"><div class="infra-fill" style="width:${levPct}%;background:#a855f7"></div></div><span class="num-mono">%${levPct}</span></div>
    </div>`;

  // 72h Air chart
  const h72 = d.hava?.saatlik_72s || { time: [], pm2_5: [], no2: [] };
  const labels72 = h72.time.map((t) => t.slice(5, 16).replace("T", " "));
  destroyChart("districtAir72h");
  state.charts.districtAir72h = new Chart(document.getElementById("chartDistrictAir72h").getContext("2d"), {
    type: "line",
    data: {
      labels: labels72,
      datasets: [
        { label: "PM2.5", data: h72.pm2_5, borderColor: "#f59e0b", backgroundColor: "rgba(245,158,11,0.12)", fill: true, tension: 0.3, pointRadius: 0 },
        { label: "NO₂", data: h72.no2, borderColor: "#38bdf8", tension: 0.3, pointRadius: 0 },
        { label: "DSÖ Sınır (15)", data: labels72.map(() => 15), borderColor: "#10b981", borderDash: [4, 4], borderWidth: 1.3, pointRadius: 0 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10.5 } } } },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#94a3b8", maxTicksLimit: 6, font: { size: 9.5 } } },
        y: { grid: { color: "rgba(148,163,184,0.1)" }, ticks: { color: "#94a3b8", font: { size: 10 } } },
      },
    },
  });

  // 14d Rain chart
  const g14 = d.iklim?.gunluk_14g || { time: [], rain_mm: [] };
  document.getElementById("rain14dBadge").textContent = `Toplam ${fmtDec(d.iklim?.yagis_14g_mm || 0)} mm`;
  destroyChart("districtRain14d");
  state.charts.districtRain14d = new Chart(document.getElementById("chartDistrictRain14d").getContext("2d"), {
    type: "bar",
    data: { labels: g14.time.map((x) => x.slice(5)), datasets: [{ label: "Yağış (mm)", data: g14.rain_mm, backgroundColor: "#0ea5e9", borderRadius: 3 }] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#94a3b8", font: { size: 9.5 } } },
        y: { grid: { color: "rgba(148,163,184,0.1)" }, ticks: { color: "#94a3b8", font: { size: 10 } } },
      },
    },
  });

  const mGj = state.mahalleGeoCache[state.selectedDistrict];
  const rows = mGj ? mGj.features.map((f) => f.properties).sort((a, b) => b.nufus_2025 - a.nufus_2025) : [];
  state.mahalleTableRows = rows;
  document.getElementById("mahalleListTitle").textContent = `🏘️ Mahalleler (${rows.length})`;
  drawFilteredMahalleTable(document.getElementById("mahalleFilterInput").value || "");

  const afadRows = state.afadCache[state.selectedDistrict] || [];
  document.getElementById("districtAfadBadge").textContent = `${afadRows.length} alan`;
  renderAfadListTable("districtAfadTableWrap", afadRows);
}

function drawFilteredMahalleTable(q) {
  const query = q.trim().toLocaleLowerCase("tr-TR");
  const filtered = query
    ? state.mahalleTableRows.filter((r) => r.mahalle.toLocaleLowerCase("tr-TR").includes(query))
    : state.mahalleTableRows;

  document.getElementById("districtMahalleTableWrap").innerHTML = `
    <table class="data-table sources-table">
      <thead><tr><th>Mahalle</th><th class="num-mono">Nüfus</th><th class="num-mono">E2SFCA</th><th class="num-mono">15dk</th><th>Karar</th></tr></thead>
      <tbody>
        ${filtered
          .map(
            (m) => `
          <tr class="clickable-row" data-mah="${m.mahalle}">
            <td><b>${m.mahalle}</b></td>
            <td class="num-mono">${fmtInt(m.nufus_2025)}</td>
            <td class="num-mono">${fmtDec(m.e2sfca_m2_kisi, 2)}</td>
            <td class="num-mono">%${m.erisim_kapsama_yuzde}</td>
            <td>${statusChipHtml(m.yeterlilik_durumu)}</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  document.querySelectorAll("#districtMahalleTableWrap .clickable-row").forEach((tr) => {
    tr.addEventListener("click", () => selectMahalle(tr.dataset.mah, true));
  });
}

async function renderMahalleSpecialView() {
  const d = districtBySlug(state.selectedDistrict);
  const mGj = state.mahalleGeoCache[state.selectedDistrict];
  const p = mGj?.features.find((f) => f.properties.mahalle === state.selectedMahalle)?.properties;
  if (!p) return;

  const reasonClass = p.yeterlilik_durumu === "Yeterli" ? "is-ok" : p.yeterlilik_durumu === "Kritik Açık" || p.yeterlilik_durumu === "Alan Yok" ? "is-crit" : "";
  document.getElementById("mahalleScorecard").innerHTML = `
    <div class="scorecard-top">
      <div>
        <h3 class="scorecard-title">${p.mahalle} Mahallesi</h3>
        <div class="scorecard-sub">${d.name} İlçesi · ${fmtDec(p.alan_km2, 2)} km² · ${fmtInt(p.yogunluk_kisi_km2)} kişi/km²</div>
      </div>
      ${statusChipHtml(p.yeterlilik_durumu)}
    </div>
    <div class="reason-box ${reasonClass}">
      <b>Bilimsel Karar:</b> ${p.karar_gerekcesi}
    </div>
    <div class="metric-grid">
      <div class="metric-mini"><div class="lbl">2025 TÜİK Nüfusu</div><div class="val">${fmtInt(p.nufus_2025)} <small style="font-size:0.68rem;color:var(--text-muted)">(${fmtInt(p.erkek_2025)}E/${fmtInt(p.kadin_2025)}K)</small></div></div>
      <div class="metric-mini"><div class="lbl">E2SFCA Gerçek / Ham</div><div class="val">${fmtDec(p.e2sfca_m2_kisi, 2)} / <small style="color:var(--text-muted)">${fmtDec(p.kisi_basi_m2, 2)} m²</small></div></div>
      <div class="metric-mini"><div class="lbl">15 Dk Erişim (1.2 / 0.8 m/sn)</div><div class="val">%${p.erisim_kapsama_yuzde} <small style="color:var(--text-muted)">(Kırılgan %${p.kirilgan_kapsama_yuzde})</small></div></div>
      <div class="metric-mini"><div class="lbl">Kör Nokta / AFAD Alan</div><div class="val"><span style="color:#fca5a5">${fmtInt(p.kor_nokta_nufus)}</span> · ${p.afad_alan_sayisi} alan</div></div>
    </div>`;

  // Paradox Chart: Ham vs E2SFCA vs AFAD & Sphere Standards
  destroyChart("mahalleStandards");
  const maxY = Math.max(4.5, p.kisi_basi_m2, p.e2sfca_m2_kisi) * 1.15;
  state.charts.mahalleStandards = new Chart(document.getElementById("chartMahalleStandards").getContext("2d"), {
    type: "bar",
    data: {
      labels: ["Ham m²/kişi", "E2SFCA Gerçek", "AFAD Asgari", "AFAD Hedef", "Sphere"],
      datasets: [
        {
          label: "m²/kişi",
          data: [p.kisi_basi_m2, p.e2sfca_m2_kisi, 1.5, 2.5, 3.5],
          backgroundColor: ["#64748b", mahalleColor(p.yeterlilik_durumu), "#ef4444", "#f59e0b", "#10b981"],
          borderRadius: 5,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { display: false }, ticks: { color: "#e2e8f0", font: { size: 10 } } },
        y: { max: Math.round(maxY * 10) / 10, grid: { color: "rgba(148,163,184,0.1)" }, ticks: { color: "#94a3b8", font: { size: 10 } } },
      },
    },
  });

  // MCLP Official Recommendations
  const mclpList = p.mclp_onerileri || [];
  const mclpWrap = document.getElementById("mahalleMclpWrap");
  document.getElementById("mahalleMclpBadge").textContent = `${mclpList.length} Aday · HiGHS MILP`;
  if (!mclpList.length) {
    mclpWrap.innerHTML = `<div style="font-size:0.78rem;color:#a7f3d0">Bu mahallede ek konum gerektiren kör nokta açığı bulunmuyor; mevcut alanların periyodik AFAD bakım/altyapı kontrolü yeterlidir.</div>`;
  } else {
    mclpWrap.innerHTML = mclpList
      .map(
        (rec) => `
      <div class="mclp-card">
        <div class="mclp-head">
          <span class="mclp-title">★ Önerilen Nokta #${rec.sira} (${rec.mahalle})</span>
          <span class="mono-badge">+${fmtInt(rec.kurtarilan_nufus)} kişi</span>
        </div>
        <div>${rec.eylem_onerisi}</div>
        <div class="mclp-actions">
          <button class="mclp-btn mclp-fly-btn" data-lat="${rec.lat}" data-lon="${rec.lon}" type="button">📍 Haritada Odaklan</button>
          <a class="mclp-btn" href="https://www.google.com/maps?q=${rec.lat},${rec.lon}" target="_blank" rel="noopener">🗺️ Google Haritalar ↗</a>
        </div>
      </div>`
      )
      .join("");
    mclpWrap.querySelectorAll(".mclp-fly-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.map.setView([Number(btn.dataset.lat), Number(btn.dataset.lon)], 16);
        setMobileTab("map");
      });
    });
  }

  // Mahalle AFAD areas table
  const mahAfad = (state.afadCache[state.selectedDistrict] || []).filter((a) => a.mahalle === state.selectedMahalle);
  document.getElementById("mahalleAfadBadge").textContent = `${mahAfad.length} alan`;
  renderAfadListTable("mahalleAfadTableWrap", mahAfad);

  // Live Open-Meteo at Mahalle's exact (lat, lon)
  document.getElementById("mahalleLiveCoordBadge").textContent = `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`;
  const envWrap = document.getElementById("mahalleLiveEnvWrap");
  envWrap.innerHTML = `<div style="font-size:0.78rem;color:var(--text-muted)">Mahalle koordinatı için canlı Open-Meteo verisi alınıyor...</div>`;
  try {
    const env = await fetchPointLiveEnv(p.lat, p.lon);
    envWrap.innerHTML = `
      <div class="metric-grid" style="margin-bottom:0">
        <div class="metric-mini"><div class="lbl">Mahalle PM2.5 / AQI</div><div class="val" style="color:${pm25Color(env.hava.pm2_5)}">${fmtDec(env.hava.pm2_5)} µg/m³ <small style="color:var(--text-muted)">(AQI ${env.hava.aqi})</small></div></div>
        <div class="metric-mini"><div class="lbl">Sıcaklık &amp; Rüzgar</div><div class="val">${fmtDec(env.iklim.sicaklik_c)}°C · ${env.iklim.ruzgar_kmh} km/s ${env.iklim.ruzgar_yon_pusula}</div></div>
      </div>`;
    const h72 = env.hava.saatlik_72s;
    const lbl = h72.time.map((t) => t.slice(5, 16).replace("T", " "));
    destroyChart("mahalleAir72h");
    state.charts.mahalleAir72h = new Chart(document.getElementById("chartMahalleAir72h").getContext("2d"), {
      type: "line",
      data: {
        labels: lbl,
        datasets: [
          { label: "PM2.5", data: h72.pm2_5, borderColor: "#f59e0b", backgroundColor: "rgba(245,158,11,0.12)", fill: true, tension: 0.3, pointRadius: 0 },
          { label: "NO₂", data: h72.no2, borderColor: "#38bdf8", tension: 0.3, pointRadius: 0 },
          { label: "DSÖ (15)", data: lbl.map(() => 15), borderColor: "#10b981", borderDash: [4, 4], borderWidth: 1.2, pointRadius: 0 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: "#cbd5e1", font: { size: 10 } } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#94a3b8", maxTicksLimit: 5, font: { size: 9 } } },
          y: { grid: { color: "rgba(148,163,184,0.1)" }, ticks: { color: "#94a3b8", font: { size: 9.5 } } },
        },
      },
    });
  } catch (err) {
    envWrap.innerHTML = `<div style="font-size:0.78rem;color:var(--text-muted)">Mahalle canlı atmosfer verisi şu an alınamadı.</div>`;
  }
}

function renderAfadListTable(targetId, rows) {
  const el = document.getElementById(targetId);
  if (!rows.length) {
    el.innerHTML = `<div style="color:var(--text-muted);font-size:0.78rem">Bu mahallede kayıtlı resmi AFAD toplanma alanı bulunmuyor; MCLP öneri kartındaki komşu/yeni alan planına bakın.</div>`;
    return;
  }
  el.innerHTML = `
    <table class="data-table sources-table">
      <thead><tr><th>Alan Adı</th><th>Mahalle</th><th class="num-mono">m²</th></tr></thead>
      <tbody>
        ${rows
          .map(
            (a) => `
          <tr class="clickable-row" data-lat="${a.lat}" data-lon="${a.lon}" data-name="${a.alan_adi}">
            <td><b>${a.alan_adi}</b><br><small style="color:var(--text-muted)">${a.cadde_sokak || ""}</small></td>
            <td>${a.mahalle}</td>
            <td class="num-mono">${fmtInt(a.yuzolcumu_m2)}</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>`;

  el.querySelectorAll(".clickable-row").forEach((tr) => {
    tr.addEventListener("click", () => {
      const lat = Number(tr.dataset.lat);
      const lon = Number(tr.dataset.lon);
      state.map.setView([lat, lon], 16);
      setMobileTab("map");
    });
  });
}

function setupSearch() {
  const input = document.getElementById("globalSearchInput");
  const clearBtn = document.getElementById("clearSearchBtn");
  const dropdown = document.getElementById("searchDropdown");

  const runSearch = () => {
    const q = input.value.trim().toLocaleLowerCase("tr-TR");
    clearBtn.classList.toggle("hidden", !q);
    if (!q || !state.bootstrap) {
      dropdown.classList.add("hidden");
      return;
    }
    const dMatches = state.bootstrap.districts
      .filter((d) => d.name.toLocaleLowerCase("tr-TR").includes(q))
      .map((d) => ({ type: "ilce", slug: d.slug, title: `${d.name} (İlçe)`, meta: `${d.mahalle_sayisi} mah. · ${fmtInt(d.nufus_2025)}` }));

    const mMatches = state.bootstrap.mahalle_index
      .filter((m) => m.mahalle.toLocaleLowerCase("tr-TR").includes(q) || m.ilce.toLocaleLowerCase("tr-TR").includes(q))
      .slice(0, 14)
      .map((m) => ({
        type: "mahalle",
        slug: m.ilce_slug,
        ilce: m.ilce,
        mahalle: m.mahalle,
        title: `${m.mahalle} Mahallesi (${m.ilce})`,
        meta: `${fmtInt(m.nufus_2025)} · ${m.yeterlilik_durumu}`,
      }));

    const items = [...dMatches, ...mMatches].slice(0, 16);
    if (!items.length) {
      dropdown.innerHTML = `<div class="search-item"><span class="search-item-meta">Eşleşen ilçe veya mahalle bulunamadı.</span></div>`;
      dropdown.classList.remove("hidden");
      return;
    }

    dropdown.innerHTML = items
      .map(
        (it, idx) => `
      <div class="search-item" data-idx="${idx}">
        <span class="search-item-main">${it.title}</span>
        <span class="search-item-meta">${it.meta}</span>
      </div>`
      )
      .join("");
    dropdown.classList.remove("hidden");

    dropdown.querySelectorAll(".search-item").forEach((el) => {
      el.addEventListener("click", () => {
        const it = items[Number(el.dataset.idx)];
        dropdown.classList.add("hidden");
        input.value = it.type === "ilce" ? it.title : `${it.mahalle} (${it.ilce})`;
        input.blur();
        selectDistrict(it.slug, it.type === "mahalle" ? it.mahalle : null);
        if (window.innerWidth <= 768) setMobileTab("map");
      });
    });
  };

  input.addEventListener("input", runSearch);
  input.addEventListener("focus", runSearch);
  clearBtn.addEventListener("click", () => {
    input.value = "";
    clearBtn.classList.add("hidden");
    dropdown.classList.add("hidden");
  });
  document.addEventListener("click", (e) => {
    if (!document.getElementById("searchWrap").contains(e.target)) dropdown.classList.add("hidden");
  });
}

function renderSourcesModal() {
  const meta = state.bootstrap.sources_meta;
  const kStats = meta.koordinat_kalite_dagilimi;
  const kaynakRows = meta.kaynaklar
    .map(
      (k) => `
    <tr>
      <td><b>${k.katman}</b><br><small style="color:var(--text-muted)">${k.kurum}</small></td>
      <td><span class="tag tag-official">${k.etiket}</span></td>
      <td>${k.kapsam}</td>
      <td><a class="api-pill" href="${k.url}" target="_blank" rel="noopener">Kaynak ↗</a></td>
    </tr>`
    )
    .join("");

  const apiLinksHtml = window.STATIC_MODE
    ? `<div class="api-links">
        <a class="api-pill" href="./data/kocaeli_districts.geojson" target="_blank">kocaeli_districts.geojson ↗</a>
        <a class="api-pill" href="./data/kocaeli_afad_areas.json" target="_blank">kocaeli_afad_areas.json (708 Alan) ↗</a>
        <a class="api-pill" href="./data/earthquakes_live.json" target="_blank">earthquakes_live.json ↗</a>
        <a class="api-pill" href="./data/kocaeli_sources_meta.json" target="_blank">kocaeli_sources_meta.json ↗</a>
      </div>`
    : `<div class="api-links">
        <a class="api-pill" href="/api/bootstrap" target="_blank">GET /api/bootstrap ↗</a>
        <a class="api-pill" href="/api/geo/districts" target="_blank">GET /api/geo/districts ↗</a>
        <a class="api-pill" href="/api/afad/all" target="_blank">GET /api/afad/all (708 Alan) ↗</a>
      </div>`;

  document.getElementById("sourcesModalBody").innerHTML = `
    ${apiLinksHtml}
    <div style="font-size:0.79rem;color:var(--text-muted)">
      <b>Doğruluk Özeti:</b> ${meta.ilce_sayisi} ilçe, ${meta.mahalle_sayisi} mahalle poligonu, ${meta.afad_alan_sayisi} resmi AFAD alanı
      (<b>${kStats.tam_koordinat}</b> doğrulanmış saha koordinatı, <b>${kStats.mahalle_poligon_ici}</b> resmi mahalle poligon içi yerleşim,
      <b>${kStats.eslesmeyen_mahalle}</b> eşleşmeyen mahalle).
    </div>
    <table class="data-table sources-table">
      <thead><tr><th>Veri Katmanı / Yöntem</th><th>Etiket</th><th>Kapsam</th><th>Bağlantı</th></tr></thead>
      <tbody>${kaynakRows}</tbody>
    </table>`;
}

async function boot() {
  initMap();
  setupSearch();

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.mode = btn.dataset.mode;
      document.querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b === btn));
      if (state.mode === "afad" && !state.selectedDistrict && !state.afadCache.all) {
        await fetchAfadAreas("all");
      }
      renderMapLayers();
    });
  });

  document.getElementById("mobTabMap").addEventListener("click", () => setMobileTab("map"));
  document.getElementById("mobTabPanel").addEventListener("click", () => setMobileTab("panel"));
  document.getElementById("mobTabDistricts")?.addEventListener("click", () => setMobileTab("districts"));
  document.getElementById("mobTabSources")?.addEventListener("click", () => {
    renderSourcesModal();
    document.getElementById("sourcesModal").classList.remove("hidden");
  });

  const mapPeek = document.getElementById("mobileMapPeek");
  mapPeek?.addEventListener("click", () => setMobileTab("panel"));
  mapPeek?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setMobileTab("panel");
    }
  });

  const layersBtn = document.getElementById("mobileLayersBtn");
  const layersPop = document.getElementById("mapLayersPopover");
  layersBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = layersPop?.classList.toggle("open");
    layersBtn.setAttribute("aria-expanded", String(Boolean(isOpen)));
  });
  state.map.on("click", () => {
    if (layersPop?.classList.contains("open")) {
      layersPop.classList.remove("open");
      layersBtn?.setAttribute("aria-expanded", "false");
    }
  });

  let resizeTimer = null;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => state.map?.invalidateSize(), 150);
  });

  document.getElementById("backToProvinceBtn").addEventListener("click", resetToProvince);
  document.getElementById("backToDistrictBtn").addEventListener("click", resetToDistrict);

  for (const id of ["chkShowKaf", "chkShowBlindSpots", "chkShowMclp"]) {
    document.getElementById(id).addEventListener("change", renderMapLayers);
  }
  document.getElementById("chkShowAfadMarkers").addEventListener("change", async () => {
    if (!state.selectedDistrict && !state.afadCache.all && state.mode === "afad") {
      await fetchAfadAreas("all");
    }
    renderMapLayers();
  });

  document.getElementById("themeToggleBtn").addEventListener("click", () => setBasemap(!state.darkBasemap));
  document.getElementById("fullscreenMapBtn").addEventListener("click", () => {
    const mp = document.getElementById("mapPanel");
    mp.classList.toggle("is-fullscreen");
    document.getElementById("fullscreenMapBtn").textContent = mp.classList.contains("is-fullscreen") ? "✕ Küçült" : "⛶ Tam Ekran";
    setTimeout(() => state.map.invalidateSize(), 150);
  });

  document.getElementById("mahalleFilterInput").addEventListener("input", (e) => {
    drawFilteredMahalleTable(e.target.value);
  });

  document.getElementById("sourcesBtn").addEventListener("click", () => {
    renderSourcesModal();
    document.getElementById("sourcesModal").classList.remove("hidden");
  });
  document.getElementById("closeModalBtn").addEventListener("click", () => {
    document.getElementById("sourcesModal").classList.add("hidden");
  });

  document.getElementById("refreshBtn").addEventListener("click", async () => {
    const btn = document.getElementById("refreshBtn");
    btn.disabled = true;
    try {
      if (window.STATIC_MODE) {
        const [bootData] = await loadBootstrapStatic();
        state.bootstrap = bootData;
      } else {
        state.bootstrap = await fetchJson("/api/live/refresh", { method: "POST" });
      }
      renderTopKPIs();
      renderMapLayers();
      renderSidePanel();
    } finally {
      btn.disabled = false;
    }
  });

  const [bootstrap, districtsGeo] = window.STATIC_MODE
    ? await loadBootstrapStatic()
    : await Promise.all([fetchJson("/api/bootstrap"), fetchJson("/api/geo/districts")]);
  state.bootstrap = bootstrap;
  state.districtsGeo = districtsGeo;

  renderTopKPIs();
  renderDistrictPills();
  renderMapLayers();
  state.map.fitBounds(L.geoJSON(state.districtsGeo).getBounds(), { padding: [18, 18] });
  renderSidePanel();
}

boot().catch((err) => {
  console.error("Boot failed:", err);
  document.getElementById("provinceInsightText").textContent = `Veri yüklenemedi: ${err.message}`;
});
