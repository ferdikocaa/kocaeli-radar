"""AFAD Deprem Dairesi (APIV2) 90 günlük Kocaeli/Doğu Marmara sismik kataloğunu günceller."""

from __future__ import annotations

import json
import math
import ssl
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
OUT_FILE = BASE_DIR / "data" / "earthquakes_live.json"

KAF_REFERENCE_GEOJSON = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "properties": {
                "name": "Kuzey Anadolu Fayı (İzmit–Gölcük–Sapanca Segmenti)",
                "etiket": "[REFERANS — MTA/AFAD KAF İZMİT SEGMENTİ]",
            },
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [29.10, 40.720],
                    [29.40, 40.710],
                    [29.65, 40.720],
                    [29.82, 40.725],
                    [29.95, 40.730],
                    [30.15, 40.720],
                    [30.35, 40.700],
                ],
            },
        }
    ],
}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 1)


def main() -> None:
    end_dt = datetime.now(timezone.utc)
    start_dt = end_dt - timedelta(days=90)
    params = urllib.parse.urlencode(
        {
            "start": start_dt.strftime("%Y-%m-%dT%H:%M:%S"),
            "end": end_dt.strftime("%Y-%m-%dT%H:%M:%S"),
            "minlat": "40.3",
            "maxlat": "41.3",
            "minlon": "29.0",
            "maxlon": "30.6",
            "limit": "150",
        }
    )
    url = f"https://deprem.afad.gov.tr/apiv2/event/filter?{params}"
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    req = urllib.request.Request(url, headers={"User-Agent": "KocaeliAcikSehirRadari/1.0"})
    with urllib.request.urlopen(req, context=ctx, timeout=20) as resp:
        raw_events = json.loads(resp.read().decode("utf-8"))

    if not isinstance(raw_events, list):
        raw_events = []

    now_7d = end_dt - timedelta(days=7)
    count_7d = 0
    events = []
    for ev in raw_events:
        try:
            lat = float(ev.get("latitude", 0.0))
            lon = float(ev.get("longitude", 0.0))
            mag = float(ev.get("magnitude", 0.0))
            depth = float(ev.get("depth", 0.0))
            date_str = str(ev.get("date", ""))
            if date_str:
                try:
                    dt = datetime.fromisoformat(date_str.replace("Z", "+00:00"))
                    if dt.tzinfo is None:
                        dt = dt.replace(tzinfo=timezone.utc)
                    if dt >= now_7d:
                        count_7d += 1
                except ValueError:
                    pass
            events.append(
                {
                    "eventID": str(ev.get("eventID", "")),
                    "date": date_str,
                    "magnitude": round(mag, 1),
                    "type": str(ev.get("type", "ML")),
                    "depth_km": round(depth, 1),
                    "latitude": round(lat, 4),
                    "longitude": round(lon, 4),
                    "location": str(ev.get("location", "")),
                    "province": str(ev.get("province", "")),
                    "district": str(ev.get("district", "")),
                    "neighborhood": str(ev.get("neighborhood", "")),
                    "dist_izmit_km": haversine_km(40.766, 29.917, lat, lon),
                }
            )
        except (TypeError, ValueError):
            continue

    events.sort(key=lambda e: e["date"], reverse=True)
    kocaeli_only = [e for e in events if "kocaeli" in e["province"].lower()]
    max_ev = max(events, key=lambda e: e["magnitude"]) if events else None
    avg_depth = round(sum(e["depth_km"] for e in events) / max(len(events), 1), 1) if events else 0.0

    payload = {
        "updated_at": end_dt.isoformat(),
        "count_90d": len(events),
        "count_7d": count_7d,
        "kocaeli_count_90d": len(kocaeli_only),
        "max_mag": max_ev["magnitude"] if max_ev else 0.0,
        "max_event": max_ev,
        "avg_depth_km": avg_depth,
        "events": events,
        "kaf_fault": KAF_REFERENCE_GEOJSON,
    }
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Updated {OUT_FILE}: {len(events)} events (max M{payload['max_mag']})")


if __name__ == "__main__":
    main()
