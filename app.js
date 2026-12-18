/* Kocaeli Açık Şehir Radarı — Frontend Uygulaması */

const state = {
  bootstrap: null,
  districtsGeo: null,
  mahalleGeoCache: {},
  afadCache: {},
  mode: "air", // air | afad | quakes | climate
  selectedDistrict: null, // slug or null
  selectedMahalle: null,  // mahalle name or null
  darkBasemap: true,
  map: null,
  tileLayer: null,
  districtLayer: null,
  mahalleLayer: null,
  afadMarkerLayer: null,
  quakeLayer: null,
  kafLayer: null,
  labelLayer: null,
  charts: {},
  mahalleTableRows: [],
};

const fmtInt = (n) => {
  const num = Number(n || 0);
  return Math.round(num).toLocaleString("tr-TR");
};

const fmtDec = (n, d = 1) => {
  const num = Number(n || 0);
  return num.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
};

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
  if (durum === "Kısıtlı") return "#f59e0b";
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

  let airArr = null;
  let wthArr = null;
  let airStatus = "unavailable";
  let weatherStatus = "unavailable";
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
    const aItem = airArr?.[idx] || {};
    const curA = aItem.current || {};
    const hrA = aItem.hourly || {};
    const pm25 = Math.round(Number(curA.pm2_5 || 0) * 10) / 10;
    const aqi = Math.round(Number(curA.european_aqi || 0));
    const [cat, catCol] = aqiCategory(aqi);

    const wItem = wthArr?.[idx] || {};
    const curW = wItem.current || {};
    const dayW = wItem.daily || {};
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
        gunluk_14g: {
          time: (dayW.time || []).slice(0, 14),
          rain_mm: pastRain,
        },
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
    live_status: {
      air: airStatus,
      weather: weatherStatus,
      earthquakes: eqBundle.events?.length ? "live" : "cached",
    },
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
      en_temiz_ilce: {
        slug: bestAir.slug,
        name: bestAir.name,
        pm2_5: bestAir.hava.pm2_5,
        aqi: bestAir.hava.aqi,
      },
      ort_yagis_14g_mm: avgRain14,
      kritik_mahalle_sayisi: mahalleIndex.filter((m) => m.yeterlilik_durumu === "Alan Yok" || m.yeterlilik_durumu === "Kritik Açık").length,
      alan_yok_mahalle_sayisi: mahalleIndex.filter((m) => m.yeterlilik_durumu === "Alan Yok").length,
    },
    districts: mergedDistricts,
    earthquakes: eqBundle,
    kaf_fault: eqBundle.kaf_fault,
    mahalle_index: mahalleIndex,
    sources_meta: sourcesMeta,
  };

  return [bootstrap, districtsGeo];
}

function statusChipHtml(durum) {
  if (durum === "Yeterli") return `<span class="status-chip st-ok">Yeterli</span>`;
  if (durum === "Kısıtlı") return `<span class="status-chip st-warn">Kısıtlı</span>`;
  if (durum === "Kritik Açık") return `<span class="status-chip st-crit">Kritik Açık</span>`;
  return `<span class="status-chip st-none">Alan Yok</span>`;
}

function districtBySlug(slug) {
  return state.bootstrap?.districts.find((d) => d.slug === slug) || null;
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

function initMap() {
  state.map = L.map("map", {
    center: [40.82, 29.85],
    zoom: 10,
    zoomControl: true,
    preferCanvas: true,
  });

  setBasemap(true);
  state.kafLayer = L.layerGroup().addTo(state.map);
  state.districtLayer = L.layerGroup().addTo(state.map);
  state.mahalleLayer = L.layerGroup().addTo(state.map);
  state.labelLayer = L.layerGroup().addTo(state.map);
  state.afadMarkerLayer = L.layerGroup().addTo(state.map);
  state.quakeLayer = L.layerGroup().addTo(state.map);
}

function setBasemap(dark) {
  state.darkBasemap = dark;
  const mapEl = document.getElementById("map");
  mapEl.classList.toggle("map-dark-tiles", dark);
  if (!state.tileLayer) {
    state.tileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap katılımcıları",
      maxZoom: 19,
    }).addTo(state.map);
  }
  document.getElementById("themeToggleBtn").textContent = dark ? "☀️ Açık Altlık" : "🌑 Koyu Altlık";
}

function renderTopKPIs() {
  const b = state.bootstrap;
  const k = b.province_kpis;
  const q = b.earthquakes;
  const dirty = k.en_kirli_ilce;
  const clean = k.en_temiz_ilce;

  // KPI 1: Air
  document.getElementById("kpiAirVal").textContent = `${dirty.name}: ${fmtDec(dirty.pm2_5)} µg/m³`;
  document.getElementById("kpiAirSub").innerHTML =
    `DSÖ sınırının <b>${fmtDec(dirty.who_kati, 2)}×</b> katı (≈${fmtDec(dirty.sigara, 2)} sigara/gün) · En temiz: <b>${clean.name}</b> (${fmtDec(clean.pm2_5)})`;

  // KPI 2: AFAD
  document.getElementById("kpiAfadVal").textContent = `${fmtInt(k.afad_alan_sayisi)} Alan · ${fmtDec(k.afad_toplam_m2 / 1e6, 2)}M m²`;
  document.getElementById("kpiAfadSub").innerHTML =
    `Elk <b>%${k.elektrik_oran_yuzde}</b> · Su <b>%${k.su_oran_yuzde}</b> · WC <b>%${k.wc_oran_yuzde}</b> · <b>${fmtInt(k.kritik_mahalle_sayisi)}/${k.mahalle_sayisi}</b> mahalle kritik/alansız`;

  // KPI 3: Earthquakes
  const maxEv = q.max_event;
  document.getElementById("kpiQuakeVal").textContent = `${q.count_90d} Deprem (90g)`;
  if (maxEv) {
    document.getElementById("kpiQuakeSub").innerHTML =
      `Son 7 günde <b>${q.count_7d}</b> · En büyük: <span class="kpi-link" id="jumpMaxQuakeBtn">M${fmtDec(maxEv.magnitude)} — ${maxEv.location}</span>`;
    document.getElementById("jumpMaxQuakeBtn")?.addEventListener("click", () => jumpToQuake(maxEv));
  } else {
    document.getElementById("kpiQuakeSub").textContent = "Son 90 günde Kocaeli çevresinde M≥0.5 olay bulunmadı.";
  }

  // KPI 4: Population & Climate
  document.getElementById("kpiPopVal").textContent = `${fmtInt(k.toplam_nufus_2025)} Kişi`;
  document.getElementById("kpiPopSub").innerHTML =
    `<b>12</b> ilçe · <b>${k.mahalle_sayisi}</b> kesin mahalle · 14g ort. yağış <b>${fmtDec(k.ort_yagis_14g_mm)} mm</b>`;

  const stText = b.live_status.air === "live" && b.live_status.earthquakes === "live" ? "CANLI" : "ÖNBELLEK";
  document.getElementById("liveTimeText").textContent = `${stText} · ${b.updated_at.slice(11, 16)}`;
}

function renderDistrictPills() {
  const wrap = document.getElementById("districtPills");
  const districts = state.bootstrap.districts;
  wrap.innerHTML = `<button class="d-pill ${state.selectedDistrict === null ? "active" : ""}" data-slug="all" type="button">Tüm Kocaeli (12)</button>`;
  for (const d of districts) {
    const active = state.selectedDistrict === d.slug ? "active" : "";
    const btn = document.createElement("button");
    btn.className = `d-pill ${active}`;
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
}

function renderLegend() {
  const el = document.getElementById("mapLegend");
  if (state.selectedDistrict) {
    el.innerHTML = `
      <b>Mahalle Toplanma Yeterliliği:</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#10b981"></i>Yeterli (≥2.5 m²/kişi)</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>Kısıtlı (1.5–2.5 m²)</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>Kritik Açık (&lt;1.5 m²)</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#7f1d1d"></i>Alan Yok (0 m²)</span>
    `;
    return;
  }
  if (state.mode === "air") {
    el.innerHTML = `
      <b>PM2.5 (µg/m³):</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#10b981"></i>≤15 (DSÖ)</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#84cc16"></i>15–25</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>25–40</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f97316"></i>40–60</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>&gt;60 Yüksek</span>
    `;
  } else if (state.mode === "afad") {
    el.innerHTML = `
      <b>AFAD Altyapı Hazırlığı (%):</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#10b981"></i>≥%85</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#84cc16"></i>%60–85</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>%35–60</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>&lt;%35 Kritik</span>
    `;
  } else if (state.mode === "quakes") {
    el.innerHTML = `
      <b>AFAD Deprem Derinliği:</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#ef4444"></i>Sığ (≤7 km)</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f59e0b"></i>Orta (7–15 km)</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#38bdf8"></i>Derin (&gt;15 km)</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#f43f5e"></i>KAF Segmenti</span>
    `;
  } else {
    el.innerHTML = `
      <b>14 Günlük Toplam Yağış:</b>
      <span class="legend-item"><i class="legend-swatch" style="background:#94a3b8"></i>&lt;30 mm</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#7dd3fc"></i>30–50 mm</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#38bdf8"></i>50–70 mm</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#0ea5e9"></i>70–90 mm</span>
      <span class="legend-item"><i class="legend-swatch" style="background:#0284c7"></i>&gt;90 mm</span>
    `;
  }
}

function renderMapLayers() {
  state.kafLayer.clearLayers();
  state.districtLayer.clearLayers();
  state.mahalleLayer.clearLayers();
  state.labelLayer.clearLayers();
  state.afadMarkerLayer.clearLayers();
  state.quakeLayer.clearLayers();

  const showKaf = document.getElementById("chkShowKaf").checked;
  const showAfad = document.getElementById("chkShowAfadMarkers").checked;

  // 1. KAF Fault Line
  if (showKaf && (state.mode === "afad" || state.mode === "quakes" || state.selectedDistrict)) {
    L.geoJSON(state.bootstrap.kaf_fault, {
      style: {
        color: "#f43f5e",
        weight: 3,
        dashArray: "8, 6",
        opacity: 0.85,
      },
      onEachFeature: (f, layer) => {
        layer.bindTooltip(`${f.properties.name}<br><small>${f.properties.etiket}</small>`);
      },
    }).addTo(state.kafLayer);
  }

  // 2. Province View vs District Drill-Down
  if (!state.selectedDistrict) {
    document.getElementById("backToProvinceBtn").classList.add("hidden");
    document.getElementById("activeLocationChip").textContent = "📍 Kocaeli İli · 12 İlçe (Tıklayarak Mahalleye İnin)";

    const geoLayer = L.geoJSON(state.districtsGeo, {
      style: (feat) => {
        const slug = feat.properties.slug;
        const d = districtBySlug(slug);
        let fill = "#38bdf8";
        let fillOpacity = 0.52;
        if (state.mode === "air") fill = pm25Color(d?.hava?.pm2_5 || 0);
        else if (state.mode === "afad") fill = readinessColor(d?.altyapi_hazirlik_skoru || 0);
        else if (state.mode === "climate") fill = rainColor(d?.iklim?.yagis_14g_mm || 0);
        else if (state.mode === "quakes") {
          fill = "#1e293b";
          fillOpacity = 0.32;
        }
        return {
          color: "#0f172a",
          weight: 1.6,
          fillColor: fill,
          fillOpacity,
        };
      },
      onEachFeature: (feat, layer) => {
        const slug = feat.properties.slug;
        const d = districtBySlug(slug);
        const pm25 = fmtDec(d?.hava?.pm2_5 || 0);
        const rain14 = fmtDec(d?.iklim?.yagis_14g_mm || 0);
        layer.bindTooltip(
          `<div style="font-family:sans-serif;min-width:190px">
            <b>${d.name}</b> (${d.mahalle_sayisi} mahalle)<br>
            Nüfus (2025): <b>${fmtInt(d.nufus_2025)}</b><br>
            PM2.5: <b>${pm25} µg/m³</b> (AQI ${d?.hava?.aqi || 0})<br>
            AFAD: <b>${d.afad_alan_sayisi}</b> alan · Altyapı <b>%${d.altyapi_hazirlik_skoru}</b><br>
            14g Yağış: <b>${rain14} mm</b> · Rüzgar ${d?.iklim?.ruzgar_kmh} km/s ${d?.iklim?.ruzgar_yon_pusula}
          </div>`,
          { sticky: true }
        );
        layer.on({
          mouseover: (e) => e.target.setStyle({ weight: 2.8, color: "#38bdf8" }),
          mouseout: (e) => geoLayer.resetStyle(e.target),
          click: () => selectDistrict(slug, null),
        });
      },
    }).addTo(state.districtLayer);

    // District badge labels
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

    if (state.mode === "afad" && showAfad) {
      renderAfadMarkers("all");
    }
  } else {
    const d = districtBySlug(state.selectedDistrict);
    document.getElementById("backToProvinceBtn").classList.remove("hidden");
    document.getElementById("activeLocationChip").textContent = state.selectedMahalle
      ? `📍 ${d.name} › ${state.selectedMahalle}`
      : `📍 ${d.name} · ${d.mahalle_sayisi} Mahalle (Mahalle seçin)`;

    // Faint district context border
    const otherDistricts = {
      type: "FeatureCollection",
      features: state.districtsGeo.features.filter((f) => f.properties.slug !== state.selectedDistrict),
    };
    L.geoJSON(otherDistricts, {
      style: { color: "#334155", weight: 1, fillColor: "#0f172a", fillOpacity: 0.45 },
      interactive: false,
    }).addTo(state.districtLayer);

    // Exact mahalle polygons
    const mGj = state.mahalleGeoCache[state.selectedDistrict];
    if (mGj) {
      const mLayer = L.geoJSON(mGj, {
        style: (feat) => {
          const p = feat.properties;
          const isSel = state.selectedMahalle === p.mahalle;
          return {
            color: isSel ? "#38bdf8" : "#0f172a",
            weight: isSel ? 3.2 : 1.25,
            fillColor: mahalleColor(p.yeterlilik_durumu),
            fillOpacity: isSel ? 0.68 : 0.44,
          };
        },
        onEachFeature: (feat, layer) => {
          const p = feat.properties;
          layer.bindTooltip(
            `<div style="font-family:sans-serif;min-width:190px">
              <b>${p.mahalle}</b> (${p.ilce})<br>
              2025 Nüfus: <b>${fmtInt(p.nufus_2025)}</b><br>
              AFAD Alanı: <b>${p.afad_alan_sayisi}</b> adet (${fmtInt(p.afad_toplam_m2)} m²)<br>
              Kişi Başı: <b>${fmtDec(p.kisi_basi_m2, 2)} m²</b> (${p.yeterlilik_durumu})
            </div>`,
            { sticky: true }
          );
          layer.on({
            mouseover: (e) => e.target.setStyle({ weight: 2.6, color: "#7dd3fc" }),
            mouseout: (e) => mLayer.resetStyle(e.target),
            click: () => selectMahalle(p.mahalle, true),
          });
        },
      }).addTo(state.mahalleLayer);

      // Show crisp labels on larger / urban mahalleler (avoid clutter when 100 rural villages)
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
    }

    if (showAfad) {
      renderAfadMarkers(state.selectedDistrict);
    }
  }

  // 3. Live Earthquakes Layer
  if (state.mode === "quakes") {
    for (const ev of state.bootstrap.earthquakes.events) {
      const col = depthColor(ev.depth_km);
      const rad = Math.max(5, ev.magnitude * 4.2);
      const m = L.circleMarker([ev.latitude, ev.longitude], {
        radius: rad,
        color: "#ffffff",
        weight: 1.2,
        fillColor: col,
        fillOpacity: 0.85,
      });
      m.bindPopup(
        `<div style="font-family:sans-serif;min-width:210px">
          <h4 style="margin:0 0 5px 0;color:${col}">M ${fmtDec(ev.magnitude)} (${ev.type})</h4>
          <b>Konum:</b> ${ev.location}<br>
          <b>Tarih:</b> ${ev.date.replace("T", " ").slice(0, 19)} UTC<br>
          <b>Derinlik:</b> ${ev.depth_km} km<br>
          <b>İzmit Merkeze:</b> ${ev.dist_izmit_km} km
        </div>`
      );
      m.addTo(state.quakeLayer);
    }
  }

  renderLegend();
}

function renderAfadMarkers(slug) {
  const areas = slug === "all" ? state.afadCache.all : state.afadCache[slug];
  if (!areas) return;

  const isProvinceAll = slug === "all";
  for (const a of areas) {
    if (state.selectedMahalle && a.mahalle !== state.selectedMahalle) {
      // Dim non-selected mahalle markers slightly
      L.circleMarker([a.lat, a.lon], {
        radius: 4,
        color: "#475569",
        weight: 1,
        fillColor: "#64748b",
        fillOpacity: 0.35,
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
      a.konum_kalitesi === "tam_koordinat"
        ? "Doğrulanmış Saha Koordinatı"
        : "Resmi Mahalle Poligon İçi Yerleşim";
    marker.bindPopup(
      `<div style="font-family:sans-serif;min-width:220px">
        <h4 style="margin:0 0 5px 0;color:#6ee7b7">${a.alan_adi}</h4>
        <b>İlçe / Mahalle:</b> ${a.ilce} / ${a.mahalle}<br>
        <b>Cadde-Sokak:</b> ${a.cadde_sokak || "-"}<br>
        <b>Yüzölçümü:</b> ${fmtInt(a.yuzolcumu_m2)} m²<br>
        <b>Kapasite (1.5 / 2.5 m²):</b> ${fmtInt(a.kapasite_1_5)} / ${fmtInt(a.kapasite_2_5)} kişi<br>
        <small style="color:#94a3b8">${qualLabel}</small>
      </div>`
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
    if (feat && feat.properties.bbox) {
      const [sLat, wLon, nLat, eLon] = feat.properties.bbox;
      state.map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [45, 45], maxZoom: 15 });
    }
  } else if (d && d.bbox) {
    const [sLat, wLon, nLat, eLon] = d.bbox;
    state.map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [30, 30] });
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
    if (feat && feat.properties.bbox) {
      const [sLat, wLon, nLat, eLon] = feat.properties.bbox;
      state.map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [50, 50], maxZoom: 15 });
    }
  }
  renderDetailScorecard();
  renderDistrictAfadTable();
  highlightMahalleRow(mahalleName);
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
    const b = L.geoJSON(state.districtsGeo).getBounds();
    state.map.fitBounds(b, { padding: [18, 18] });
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
}

function renderSidePanel() {
  const provView = document.getElementById("provinceView");
  const detView = document.getElementById("detailView");
  if (!state.selectedDistrict) {
    provView.classList.remove("hidden");
    detView.classList.add("hidden");
    renderProvinceChartsAndTables();
  } else {
    provView.classList.add("hidden");
    detView.classList.remove("hidden");
    renderDistrictDetailView();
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

  // Dynamic awareness headline
  const sortedAfad = [...districts].sort((a, b) => a.altyapi_hazirlik_skoru - b.altyapi_hazirlik_skoru);
  const lowestAfad = sortedAfad[0];
  const highestAfad = sortedAfad[sortedAfad.length - 1];
  document.getElementById("provinceInsightText").innerHTML =
    `<b>Hava Eşitsizliği:</b> Bugün <b>${k.en_kirli_ilce.name}</b>'da PM2.5 <b>${fmtDec(k.en_kirli_ilce.pm2_5)} µg/m³</b> ` +
    `(DSÖ sınırının <b>${fmtDec(k.en_kirli_ilce.who_kati, 1)}×</b> katı) iken <b>${k.en_temiz_ilce.name}</b>'da ${fmtDec(k.en_temiz_ilce.pm2_5)} µg/m³. ` +
    `<br><b>AFAD Altyapı Uçurumu:</b> <b>${highestAfad.name}</b> %${highestAfad.altyapi_hazirlik_skoru} altyapı hazırlığına sahipken ` +
    `<b>${lowestAfad.name}</b> yalnızca <b>%${lowestAfad.altyapi_hazirlik_skoru}</b> (${lowestAfad.afad_alan_sayisi} alanın ${lowestAfad.elektrik_var}'inde elektrik). ` +
    `Kocaeli'deki ${k.mahalle_sayisi} mahallenin <b>${k.kritik_mahalle_sayisi}</b>'u 1.5 m²/kişi sınırının altında kalıyor.`;

  // Chart 1: 12 District Air PM2.5 + WHO line
  const byAir = [...districts].sort((a, c) => (c.hava?.pm2_5 || 0) - (a.hava?.pm2_5 || 0));
  destroyChart("provinceAir");
  const ctxAir = document.getElementById("chartProvinceAir").getContext("2d");
  state.charts.provinceAir = new Chart(ctxAir, {
    type: "bar",
    data: {
      labels: byAir.map((d) => d.name),
      datasets: [
        {
          label: "PM2.5 (µg/m³)",
          data: byAir.map((d) => d.hava?.pm2_5 || 0),
          backgroundColor: byAir.map((d) => pm25Color(d.hava?.pm2_5 || 0)),
          borderRadius: 4,
        },
        {
          label: "DSÖ 24s Sınırı (15)",
          type: "line",
          data: byAir.map(() => 15),
          borderColor: "#38bdf8",
          borderDash: [5, 5],
          borderWidth: 1.5,
          pointRadius: 0,
        },
      ],
    },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: "#cbd5e1", font: { size: 11 } } },
      },
      scales: {
        x: { grid: { color: "rgba(148,163,184,0.1)" }, ticks: { color: "#94a3b8", font: { size: 10 } } },
        y: { grid: { display: false }, ticks: { autoSkip: false, color: "#e2e8f0", font: { size: 11 } } },
      },
    },
  });

  // Chart 2: AFAD Infrastructure % (Elektrik, Su, WC)
  const byInf = [...districts].sort((a, c) => a.altyapi_hazirlik_skoru - c.altyapi_hazirlik_skoru);
  destroyChart("provinceAfad");
  const ctxAfad = document.getElementById("chartProvinceAfad").getContext("2d");
  state.charts.provinceAfad = new Chart(ctxAfad, {
    type: "bar",
    data: {
      labels: byInf.map((d) => d.name),
      datasets: [
        {
          label: "Elektrik %",
          data: byInf.map((d) => Math.round((d.elektrik_var / Math.max(d.afad_alan_sayisi, 1)) * 100)),
          backgroundColor: "#f59e0b",
        },
        {
          label: "Su %",
          data: byInf.map((d) => Math.round((d.su_var / Math.max(d.afad_alan_sayisi, 1)) * 100)),
          backgroundColor: "#38bdf8",
        },
        {
          label: "WC %",
          data: byInf.map((d) => Math.round((d.wc_var / Math.max(d.afad_alan_sayisi, 1)) * 100)),
          backgroundColor: "#10b981",
        },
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

  // Quake feed
  const qList = document.getElementById("quakeFeedList");
  const qEvents = b.earthquakes.events;
  document.getElementById("quakeFeedCount").textContent = `${qEvents.length} olay`;
  if (!qEvents.length) {
    qList.innerHTML = `<div style="color:var(--text-muted);font-size:0.8rem">Son 90 günde olay kaydı bulunamadı.</div>`;
  } else {
    qList.innerHTML = qEvents
      .slice(0, 20)
      .map((ev, idx) => {
        const bg = depthColor(ev.depth_km);
        return `
          <div class="quake-row" data-qidx="${idx}">
            <span class="mag-pill" style="background:${bg}22;color:${bg};border:1px solid ${bg}66">M ${fmtDec(ev.magnitude)}</span>
            <div style="flex:1;min-width:0">
              <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ev.location}</div>
              <div style="font-size:0.71rem;color:var(--text-muted)">${ev.date.replace("T", " ").slice(0, 16)} · Derinlik ${ev.depth_km} km · İzmit'e ${ev.dist_izmit_km} km</div>
            </div>
          </div>`;
      })
      .join("");
    qList.querySelectorAll(".quake-row").forEach((el) => {
      el.addEventListener("click", () => jumpToQuake(qEvents[Number(el.dataset.qidx)]));
    });
  }

  // Top critical high-pop neighborhoods across Kocaeli
  const critMah = b.mahalle_index
    .filter((m) => m.nufus_2025 >= 5000 && m.kisi_basi_m2 < 1.5)
    .sort((a, c) => a.kisi_basi_m2 - c.kisi_basi_m2 || c.nufus_2025 - a.nufus_2025)
    .slice(0, 25);

  document.getElementById("criticalMahalleTableWrap").innerHTML = `
    <table class="data-table">
      <thead><tr><th>Mahalle</th><th>İlçe</th><th class="num-mono">Nüfus</th><th class="num-mono">m²/Kişi</th><th>Durum</th></tr></thead>
      <tbody>
        ${critMah
          .map(
            (m) => `
          <tr class="clickable-row" data-slug="${m.ilce_slug}" data-mah="${m.mahalle}">
            <td><b>${m.mahalle}</b></td>
            <td>${m.ilce}</td>
            <td class="num-mono">${fmtInt(m.nufus_2025)}</td>
            <td class="num-mono">${fmtDec(m.kisi_basi_m2, 2)}</td>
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

function renderDistrictDetailView() {
  renderDetailScorecard();
  renderDistrictCharts();
  renderDistrictMahalleTable();
  renderDistrictAfadTable();
}

function renderDetailScorecard() {
  const d = districtBySlug(state.selectedDistrict);
  const mGj = state.mahalleGeoCache[state.selectedDistrict];
  let mahProps = null;
  if (state.selectedMahalle && mGj) {
    mahProps = mGj.features.find((f) => f.properties.mahalle === state.selectedMahalle)?.properties || null;
  }

  const el = document.getElementById("detailScorecard");
  if (mahProps) {
    el.innerHTML = `
      <div class="scorecard-top">
        <div>
          <h3 class="scorecard-title">${mahProps.mahalle} Mahallesi</h3>
          <div class="scorecard-sub">${d.name} İlçesi · ${fmtDec(mahProps.alan_km2, 2)} km² · Yoğunluk: ${fmtInt(mahProps.yogunluk_kisi_km2)} kişi/km²</div>
        </div>
        ${statusChipHtml(mahProps.yeterlilik_durumu)}
      </div>
      <div class="metric-grid">
        <div class="metric-mini"><div class="lbl">2025 TÜİK Nüfusu</div><div class="val">${fmtInt(mahProps.nufus_2025)} <small style="font-size:0.7rem;color:var(--text-muted)">(${fmtInt(mahProps.erkek_2025)}E/${fmtInt(mahProps.kadin_2025)}K)</small></div></div>
        <div class="metric-mini"><div class="lbl">Kişi Başı Toplanma</div><div class="val">${fmtDec(mahProps.kisi_basi_m2, 2)} m²/kişi</div></div>
        <div class="metric-mini"><div class="lbl">Resmi AFAD Alanı</div><div class="val">${mahProps.afad_alan_sayisi} adet (${fmtInt(mahProps.afad_toplam_m2)} m²)</div></div>
        <div class="metric-mini"><div class="lbl">1.5 m² Kapasite / Açık</div><div class="val">${fmtInt(mahProps.kapasite_1_5)} / <span style="color:#fca5a5">${fmtInt(mahProps.acik_nufus_1_5)}</span></div></div>
      </div>
      <div style="font-size:0.76rem;color:var(--text-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
        <span>🌫️ İlçe PM2.5: <b>${fmtDec(d.hava.pm2_5)} µg/m³</b> (AQI ${d.hava.aqi})</span>
        <span>🌡️ ${fmtDec(d.iklim.sicaklik_c)}°C · 💨 ${d.iklim.ruzgar_kmh} km/s ${d.iklim.ruzgar_yon_pusula}</span>
      </div>`;
  } else {
    const elkPct = Math.round((d.elektrik_var / Math.max(d.afad_alan_sayisi, 1)) * 100);
    const suPct = Math.round((d.su_var / Math.max(d.afad_alan_sayisi, 1)) * 100);
    const wcPct = Math.round((d.wc_var / Math.max(d.afad_alan_sayisi, 1)) * 100);
    const levPct = Math.round((d.levha_var / Math.max(d.afad_alan_sayisi, 1)) * 100);
    el.innerHTML = `
      <div class="scorecard-top">
        <div>
          <h3 class="scorecard-title">${d.name} İlçesi</h3>
          <div class="scorecard-sub">${d.mahalle_sayisi} Resmi Mahalle · ${fmtDec(d.alan_km2, 1)} km² · ${d.kritik_mahalle_sayisi} mahalle kritik/alansız</div>
        </div>
        <span class="mono-badge" style="color:${pm25Color(d.hava.pm2_5)}">PM2.5: ${fmtDec(d.hava.pm2_5)}</span>
      </div>
      <div class="metric-grid">
        <div class="metric-mini"><div class="lbl">2025 TÜİK Nüfus</div><div class="val">${fmtInt(d.nufus_2025)}</div></div>
        <div class="metric-mini"><div class="lbl">AFAD Resmi Envanter</div><div class="val">${d.afad_alan_sayisi} alan · ${fmtDec(d.afad_kisi_basi_m2, 2)} m²/k</div></div>
        <div class="metric-mini"><div class="lbl">Canlı Hava Kalitesi</div><div class="val">${fmtDec(d.hava.pm2_5)} µg/m³ <small style="font-size:0.7rem;color:var(--text-muted)">(${d.hava.aqi_kategori})</small></div></div>
        <div class="metric-mini"><div class="lbl">Hava / 14g Yağış</div><div class="val">${fmtDec(d.iklim.sicaklik_c)}°C · ${fmtDec(d.iklim.yagis_14g_mm)} mm</div></div>
      </div>
      <div class="infra-bars">
        <div class="infra-row"><span>⚡ Elektrik</span><div class="infra-track"><div class="infra-fill" style="width:${elkPct}%;background:#f59e0b"></div></div><span class="num-mono">%${elkPct}</span></div>
        <div class="infra-row"><span>💧 İçme Suyu</span><div class="infra-track"><div class="infra-fill" style="width:${suPct}%;background:#38bdf8"></div></div><span class="num-mono">%${suPct}</span></div>
        <div class="infra-row"><span>🚻 Tuvalet</span><div class="infra-track"><div class="infra-fill" style="width:${wcPct}%;background:#10b981"></div></div><span class="num-mono">%${wcPct}</span></div>
        <div class="infra-row"><span>🪧 Levha</span><div class="infra-track"><div class="infra-fill" style="width:${levPct}%;background:#a855f7"></div></div><span class="num-mono">%${levPct}</span></div>
      </div>`;
  }
}

function renderDistrictCharts() {
  const d = districtBySlug(state.selectedDistrict);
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

  const g14 = d.iklim?.gunluk_14g || { time: [], rain_mm: [] };
  document.getElementById("rain14dBadge").textContent = `Toplam ${fmtDec(d.iklim?.yagis_14g_mm || 0)} mm`;
  destroyChart("districtRain14d");
  state.charts.districtRain14d = new Chart(document.getElementById("chartDistrictRain14d").getContext("2d"), {
    type: "bar",
    data: {
      labels: g14.time.map((x) => x.slice(5)),
      datasets: [{ label: "Yağış (mm)", data: g14.rain_mm, backgroundColor: "#0ea5e9", borderRadius: 3 }],
    },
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
}

function renderDistrictMahalleTable() {
  const mGj = state.mahalleGeoCache[state.selectedDistrict];
  const rows = mGj ? mGj.features.map((f) => f.properties).sort((a, b) => b.nufus_2025 - a.nufus_2025) : [];
  state.mahalleTableRows = rows;
  document.getElementById("mahalleListTitle").textContent = `🏘️ Mahalleler (${rows.length})`;
  drawFilteredMahalleTable(document.getElementById("mahalleFilterInput").value || "");
}

function drawFilteredMahalleTable(q) {
  const query = q.trim().toLocaleLowerCase("tr-TR");
  const filtered = query
    ? state.mahalleTableRows.filter((r) => r.mahalle.toLocaleLowerCase("tr-TR").includes(query))
    : state.mahalleTableRows;

  document.getElementById("districtMahalleTableWrap").innerHTML = `
    <table class="data-table">
      <thead><tr><th>Mahalle</th><th class="num-mono">Nüfus</th><th class="num-mono">Alan</th><th class="num-mono">m²/Kişi</th><th>Durum</th></tr></thead>
      <tbody>
        ${filtered
          .map(
            (m) => `
          <tr class="clickable-row ${state.selectedMahalle === m.mahalle ? "active-row" : ""}" data-mah="${m.mahalle}">
            <td><b>${m.mahalle}</b></td>
            <td class="num-mono">${fmtInt(m.nufus_2025)}</td>
            <td class="num-mono">${m.afad_alan_sayisi}</td>
            <td class="num-mono">${fmtDec(m.kisi_basi_m2, 2)}</td>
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

function highlightMahalleRow(mahalleName) {
  document.querySelectorAll("#districtMahalleTableWrap tr").forEach((tr) => {
    tr.classList.toggle("active-row", tr.dataset.mah === mahalleName);
  });
}

function renderDistrictAfadTable() {
  const all = state.afadCache[state.selectedDistrict] || [];
  const rows = state.selectedMahalle ? all.filter((a) => a.mahalle === state.selectedMahalle) : all;
  document.getElementById("afadListTitle").textContent = state.selectedMahalle
    ? `🏕️ ${state.selectedMahalle} AFAD Alanları`
    : `🏕️ Resmi AFAD Toplanma Alanları`;
  document.getElementById("afadListBadge").textContent = `${rows.length} alan`;

  if (!rows.length) {
    document.getElementById("districtAfadTableWrap").innerHTML = `<div style="color:var(--text-muted);font-size:0.8rem">Bu mahallede kayıtlı resmi AFAD toplanma alanı bulunmuyor.</div>`;
    return;
  }

  document.getElementById("districtAfadTableWrap").innerHTML = `
    <table class="data-table">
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

  document.querySelectorAll("#districtAfadTableWrap .clickable-row").forEach((tr) => {
    tr.addEventListener("click", () => {
      state.map.setView([Number(tr.dataset.lat), Number(tr.dataset.lon)], 16);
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
      .map((d) => ({ type: "ilce", slug: d.slug, title: `${d.name} (İlçe)`, meta: `${d.mahalle_sayisi} mah. · ${fmtInt(d.nufus_2025)} kişi` }));

    const mMatches = state.bootstrap.mahalle_index
      .filter((m) => m.mahalle.toLocaleLowerCase("tr-TR").includes(q) || m.ilce.toLocaleLowerCase("tr-TR").includes(q))
      .slice(0, 14)
      .map((m) => ({
        type: "mahalle",
        slug: m.ilce_slug,
        ilce: m.ilce,
        mahalle: m.mahalle,
        title: `${m.mahalle} Mahallesi (${m.ilce})`,
        meta: `${fmtInt(m.nufus_2025)} kişi · ${fmtDec(m.kisi_basi_m2, 2)} m²/k`,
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
        selectDistrict(it.slug, it.type === "mahalle" ? it.mahalle : null);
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
    if (!document.getElementById("searchWrap").contains(e.target)) {
      dropdown.classList.add("hidden");
    }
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
    <div style="font-size:0.8rem;color:var(--text-muted)">
      <b>Doğruluk Özeti:</b> ${meta.ilce_sayisi} ilçe, ${meta.mahalle_sayisi} mahalle poligonu, ${meta.afad_alan_sayisi} resmi AFAD alanı
      (<b>${kStats.tam_koordinat}</b> doğrulanmış nokta koordinatı, <b>${kStats.mahalle_poligon_ici}</b> resmi mahalle poligon içi yerleşim,
      <b>${kStats.eslesmeyen_mahalle}</b> eşleşmeyen mahalle).
    </div>
    <table class="data-table">
      <thead><tr><th>Veri Katmanı / Kurum</th><th>Etiket</th><th>Kapsam</th><th>Bağlantı</th></tr></thead>
      <tbody>${kaynakRows}</tbody>
    </table>`;
}

async function boot() {
  initMap();
  setupSearch();

  // Wire controls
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

  document.getElementById("backToProvinceBtn").addEventListener("click", resetToProvince);
  document.getElementById("chkShowKaf").addEventListener("change", renderMapLayers);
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
    document.getElementById("fullscreenMapBtn").textContent = mp.classList.contains("is-fullscreen")
      ? "✕ Küçült"
      : "⛶ Tam Ekran";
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
    btn.textContent = "⏳ Yenileniyor...";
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
      btn.textContent = "↻ Yenile";
    }
  });

  // Initial parallel data fetch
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
