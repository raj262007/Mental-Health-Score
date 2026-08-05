"""
Mansik Santulan Score (Mental Health Score) — FastAPI backend
----------------------------------------------------------------
Serves the trained model (Mental_Health_Model.pkl) behind a small
REST API, validates input with Pydantic, and returns:
  - the predicted score
  - a plain-language "band" (Low / Moderate / Good / Excellent)
  - a breakdown of which factors are pulling the score up or down
  - a short list of practical suggestions

NOTE: Adjust FEATURE_COLUMNS / encoding below to match exactly how
Mental_Health_Model.pkl was trained (column order + encoders) in
your notebook. This file assumes the columns described in the
dataset: Age, Gender, Country, Avg_Daily_Usage_Hours, Daily_Unlocks,
Most_Used_Platform, Study_Hours, Sleep_Hours_Per_Night,
Physical_Activity_Hours, Stress_Level.
"""

import traceback
import joblib
from pathlib import Path
from typing import Literal

import numpy as np
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

APP_DIR = Path(__file__).parent
MODEL_PATH = APP_DIR / "Mental_Health_Model.pkl"

app = FastAPI(title="Mansik Santulan Score API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------
# Load model once at startup
# ---------------------------------------------------------------------
try:
    model = joblib.load(MODEL_PATH)
except FileNotFoundError:
    model = None


# ---------------------------------------------------------------------
# Request / response schemas
# ---------------------------------------------------------------------
class StudentInput(BaseModel):
    age: int = Field(..., ge=10, le=60, description="Age in years")
    gender: Literal["Male", "Female", "Other"]
    country: str = Field(..., min_length=2, max_length=56)
    avg_daily_usage_hours: float = Field(..., ge=0, le=24, description="Avg daily social media use (hrs)")
    daily_unlocks: int = Field(..., ge=0, le=500, description="Phone unlocks per day")
    most_used_platform: str = Field(..., min_length=2)
    study_hours: float = Field(..., ge=0, le=24)
    sleep_hours_per_night: float = Field(..., ge=0, le=24)
    physical_activity_hours: float = Field(..., ge=0, le=24)
    stress_level: Literal["Low", "Medium", "High", "Very High"]
    academic_level: str = Field(..., min_length=2)
    purpose_of_use: str = Field(..., min_length=2)

    class Config:
        json_schema_extra = {
            "example": {
                "age": 20,
                "gender": "Female",
                "country": "India",
                "avg_daily_usage_hours": 4.5,
                "daily_unlocks": 80,
                "most_used_platform": "Instagram",
                "study_hours": 3,
                "sleep_hours_per_night": 6,
                "physical_activity_hours": 1,
                "stress_level": "High",
                "academic_level": "Undergraduate",
                "purpose_of_use": "Entertainment",
            }
        }


class Suggestion(BaseModel):
    factor: str
    message: str
    impact: Literal["positive", "negative"]


class PredictionResponse(BaseModel):
    score: float
    band: str
    band_color: str
    suggestions: list[Suggestion]
    factor_breakdown: dict[str, float]


# ---------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------
FEATURE_COLUMNS = [
    "Study_Hours",
    "Age",
    "Avg_Daily_Usage_Hours",
    "Daily_Unlocks",
    "Physical_Activity_Hours",
    "Sleep_Hours_Per_Night",
    "Stress_Level",
    "Gender",
    "Academic_Level",
    "Most_Used_Platform",
    "Purpose_Of_Use",
    "Grouped_country",
]

# The training notebook keeps the top-10 most frequent countries as their own
# category and buckets everything else into "Other". We don't know the exact
# top-10 list here, so we pass the raw country through — OneHotEncoder was
# fit with handle_unknown="ignore", so an unrecognized country is handled
# safely (just loses that specific signal, no crash). If you want this to be
# fully accurate, replace this with the real top_countries list from your
# notebook: `df['Country'].value_counts().index[:10].tolist()`.
def grouped_country(country: str) -> str:
    return country.strip()


def to_dataframe(payload: StudentInput) -> pd.DataFrame:
    row = {
        "Study_Hours": payload.study_hours,
        "Age": payload.age,
        "Avg_Daily_Usage_Hours": payload.avg_daily_usage_hours,
        "Daily_Unlocks": payload.daily_unlocks,
        "Physical_Activity_Hours": payload.physical_activity_hours,
        "Sleep_Hours_Per_Night": payload.sleep_hours_per_night,
        "Stress_Level": payload.stress_level,
        "Gender": payload.gender,
        "Academic_Level": payload.academic_level,
        "Most_Used_Platform": payload.most_used_platform,
        "Purpose_Of_Use": payload.purpose_of_use,
        "Grouped_country": grouped_country(payload.country),
    }
    return pd.DataFrame([row], columns=FEATURE_COLUMNS)


def score_band(score: float) -> tuple[str, str]:
    if score < 4.5:
        return "Needs Attention", "#e07a5f"
    if score < 6.5:
        return "Moderate", "#f2cc8f"
    if score < 8.5:
        return "Good", "#81b29a"
    return "Excellent", "#3d8361"


def build_suggestions(payload: StudentInput) -> list[Suggestion]:
    tips: list[Suggestion] = []

    if payload.avg_daily_usage_hours > 4:
        tips.append(Suggestion(
            factor="Screen Time",
            message="Try trimming daily social media use closer to 2-3 hours; set app timers.",
            impact="negative",
        ))
    else:
        tips.append(Suggestion(
            factor="Screen Time",
            message="Your screen time is in a healthy range — keep it up.",
            impact="positive",
        ))

    if payload.sleep_hours_per_night < 7:
        tips.append(Suggestion(
            factor="Sleep",
            message="Aim for 7-9 hours of sleep; avoid screens 30 minutes before bed.",
            impact="negative",
        ))
    else:
        tips.append(Suggestion(
            factor="Sleep",
            message="Good sleep duration — this is a strong support for mental health.",
            impact="positive",
        ))

    if payload.physical_activity_hours < 1:
        tips.append(Suggestion(
            factor="Physical Activity",
            message="Even a 20-30 minute walk daily can meaningfully lift mood and focus.",
            impact="negative",
        ))
    else:
        tips.append(Suggestion(
            factor="Physical Activity",
            message="Nice — regular movement is helping your score.",
            impact="positive",
        ))

    if payload.stress_level in ("High", "Very High"):
        tips.append(Suggestion(
            factor="Stress",
            message="High stress reported. Consider short breathing breaks or talking to someone you trust.",
            impact="negative",
        ))

    if payload.daily_unlocks > 100:
        tips.append(Suggestion(
            factor="Phone Unlocks",
            message="Frequent phone checking can fragment focus — try grouping notifications.",
            impact="negative",
        ))

    return tips


def factor_breakdown(payload: StudentInput) -> dict[str, float]:
    """A simple, transparent 0-100 'health contribution' view per factor
    (not the model's internal feature importance, just a readable proxy
    so users understand which habits to work on)."""
    stress_score = {"Low": 1.0, "Medium": 0.66, "High": 0.33, "Very High": 0.0}[payload.stress_level]
    return {
        "Sleep": round(min(payload.sleep_hours_per_night / 9, 1) * 100, 1),
        "Physical Activity": round(min(payload.physical_activity_hours / 2, 1) * 100, 1),
        "Screen Time (lower is better)": round(max(0, 1 - payload.avg_daily_usage_hours / 8) * 100, 1),
        "Stress (lower is better)": round(stress_score * 100, 1),
        "Study Balance": round(min(payload.study_hours / 6, 1) * 100, 1),
    }


# ---------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------
@app.get("/api/health")
def health():
    return {"status": "ok", "model_loaded": model is not None}


@app.post("/api/predict", response_model=PredictionResponse)
def predict(payload: StudentInput):
    if model is None:
        raise HTTPException(status_code=503, detail="Model not loaded on server.")

    df = to_dataframe(payload)
    try:
        raw_score = float(model.predict(df)[0])
    except Exception as exc:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Prediction failed: {type(exc).__name__}: {exc}") from exc

    raw_score = float(np.clip(raw_score, 0, 10))
    band, color = score_band(raw_score)

    return PredictionResponse(
        score=round(raw_score, 2),
        band=band,
        band_color=color,
        suggestions=build_suggestions(payload),
        factor_breakdown=factor_breakdown(payload),
    )


# ---------------------------------------------------------------------
# Static frontend
# ---------------------------------------------------------------------
app.mount("/static", StaticFiles(directory=APP_DIR), name="static")


@app.get("/")
def root():
    return FileResponse(APP_DIR / "index.html")