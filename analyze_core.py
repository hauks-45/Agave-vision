"""Shared Gemini Vision clinical analysis logic for local server and Vercel."""

import json
import os
import urllib.error
import urllib.request

GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")

CLINICAL_PROMPT = """You are Āgave Vision, a clinical trichology and cosmetic hair/scalp AI analysis model.
You are given four scalp/hair angles (crown/vertex, side/temple, back/occipital, front/hairline) along with extracted pixel-level computer vision telemetry.
Analyze all four images carefully and return ONLY valid JSON matching this exact schema:
{
  "recession": {
    "stage": <integer 1 to 7>,
    "hairLossType": <"Minimal / Healthy Baseline" | "Androgenic Alopecia" | "Diffuse Pattern Thinning" | "Telogen Effluvium" | "Traction Alopecia">,
    "recessionRiskPct": <number 0.0 to 100.0>,
    "hairLossSeverity": <"None" | "Mild" | "Moderate" | "Advanced">,
    "counts": {
      "frontal": <integer 35 to 130>,
      "occipital": <integer 65 to 140>,
      "vertex": <integer 35 to 130>
    }
  },
  "health": {
    "scalpHealthScore": <integer 0 to 100>,
    "splitEnds": <"None" | "Minimal" | "Moderate" | "High">,
    "breakage": <"None" | "Minimal" | "Moderate" | "High">,
    "frizz": <"None" | "Mild" | "Moderate" | "High">,
    "dandruff": <"None" | "Fading" | "Mild" | "Active">
  },
  "attributes": {
    "densityPct": <number 0.0 to 100.0>,
    "hairType": <"Straight" | "Wavy" | "Curly" | "Coily">,
    "texture": <"Fine" | "Medium" | "Coarse">,
    "porosity": <"Low" | "Medium" | "High">,
    "volume": <"Flat" | "Balanced" | "Full">,
    "shinePct": <integer 0 to 100>
  },
  "synthesis": {
    "headline": <concise 6-10 word editorial clinical headline>,
    "body": <2-3 sentence calm, evidence-based synthesis referencing density, regional counts, scalp health, and strand attributes>,
    "protocol": [
      { "title": <short title>, "detail": <1-2 sentence tailored recommendation> },
      { "title": <short title>, "detail": <1-2 sentence tailored recommendation> },
      { "title": <short title>, "detail": <1-2 sentence tailored recommendation> }
    ]
  }
}"""


def parse_data_url(data_url: str):
    if not data_url or "," not in data_url:
        return None, None
    header, b64 = data_url.split(",", 1)
    mime = "image/jpeg"
    if "image/png" in header:
        mime = "image/png"
    elif "image/webp" in header:
        mime = "image/webp"
    return mime, b64


def call_gemini_vision(photos: dict, cv_features: dict, api_key: str):
    parts = [{"text": CLINICAL_PROMPT}]
    if cv_features:
        parts.append({"text": f"Extracted CV Telemetry: {json.dumps(cv_features)}"})

    for angle in ("crown", "side", "back", "front"):
        mime, b64 = parse_data_url(photos.get(angle, ""))
        if b64:
            parts.append({"text": f"Angle: {angle}"})
            parts.append({"inline_data": {"mime_type": mime, "data": b64}})

    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{GEMINI_MODEL}:generateContent?key={api_key}"
    )
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = json.loads(resp.read().decode("utf-8"))

    text = (
        raw.get("candidates", [{}])[0]
        .get("content", {})
        .get("parts", [{}])[0]
        .get("text", "")
    )
    return json.loads(text)


def handle_analyze_request(raw_body: str):
    """Parse JSON request body and return (status_code, response_dict)."""
    try:
        data = json.loads(raw_body or "{}")
    except Exception as exc:
        return 400, {"error": f"Invalid JSON: {exc}"}

    api_key = data.get("apiKey") or os.environ.get("GEMINI_API_KEY", "")
    if not api_key:
        return 200, {
            "engine": "local-fallback",
            "note": "No GEMINI_API_KEY configured; using local multi-factor CV model.",
        }

    try:
        result = call_gemini_vision(
            data.get("photos", {}),
            data.get("cvFeatures", {}),
            api_key,
        )
        return 200, {
            "engine": f"Gemini Vision ({GEMINI_MODEL}) + CV",
            "result": result,
        }
    except urllib.error.HTTPError as exc:
        return 502, {"error": f"Gemini API error: {exc.code}"}
    except Exception as exc:
        return 500, {"error": f"Analysis failed: {exc}"}
