// ----- Config -----
const API_URL = "/api/predict"; // same-origin FastAPI backend
const HISTORY_KEY = "mansik_santulan_history";

// ----- Dark mode -----
const themeToggle = document.getElementById("themeToggle");
const savedTheme = localStorage.getItem("theme") || "light";
document.documentElement.setAttribute("data-theme", savedTheme);
themeToggle.textContent = savedTheme === "dark" ? "☀️" : "🌙";

themeToggle.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme");
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("theme", next);
  themeToggle.textContent = next === "dark" ? "☀️" : "🌙";
});

// ----- Slider live values -----
const sliderPairs = [
  ["usage", "usageVal"],
  ["unlocks", "unlocksVal"],
  ["study", "studyVal"],
  ["sleep", "sleepVal"],
  ["activity", "activityVal"],
];
sliderPairs.forEach(([sliderId, labelId]) => {
  const slider = document.getElementById(sliderId);
  const label = document.getElementById(labelId);
  slider.addEventListener("input", () => (label.textContent = slider.value));
});

// ----- Form submit -----
const form = document.getElementById("scoreForm");
const submitBtn = document.getElementById("submitBtn");
const spinner = document.getElementById("spinner");
const resultCard = document.getElementById("resultCard");

form.addEventListener("submit", async (e) => {
  e.preventDefault();

  const payload = {
    age: Number(document.getElementById("age").value),
    gender: document.getElementById("gender").value,
    country: document.getElementById("country").value,
    avg_daily_usage_hours: Number(document.getElementById("usage").value),
    daily_unlocks: Number(document.getElementById("unlocks").value),
    most_used_platform: document.getElementById("platform").value,
    academic_level: document.getElementById("academicLevel").value,
    purpose_of_use: document.getElementById("purpose").value,
    study_hours: Number(document.getElementById("study").value),
    sleep_hours_per_night: Number(document.getElementById("sleep").value),
    physical_activity_hours: Number(document.getElementById("activity").value),
    stress_level: document.getElementById("stress").value,
  };

  setLoading(true);
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Server error ${res.status}`);
    const data = await res.json();
    renderResult(data);
    saveToHistory(data.score);
    renderHistory();
  } catch (err) {
    alert("Couldn't get a prediction. Is the backend running? " + err.message);
  } finally {
    setLoading(false);
  }
});

function setLoading(loading) {
  submitBtn.disabled = loading;
  spinner.hidden = !loading;
}

// ----- Render gauge + breakdown + suggestions -----
function renderResult(data) {
  resultCard.hidden = false;

  document.getElementById("scoreNumber").textContent = data.score.toFixed(1);
  const pill = document.getElementById("bandPill");
  pill.textContent = data.band;
  pill.style.background = data.band_color;
  pill.style.color = "#fff";

  const arc = document.getElementById("gaugeArc");
  const pct = Math.max(0, Math.min(1, data.score / 10));
  const circumference = 283; // approx path length for the semi-circle
  arc.style.stroke = data.band_color;
  arc.style.strokeDashoffset = String(circumference - circumference * pct);

  const breakdownEl = document.getElementById("breakdown");
  breakdownEl.innerHTML = "";
  Object.entries(data.factor_breakdown).forEach(([label, value]) => {
    const row = document.createElement("div");
    row.className = "bar-row";
    row.innerHTML = `
      <span class="label">${label}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${value}%"></span></span>
      <span>${value}%</span>
    `;
    breakdownEl.appendChild(row);
  });

  const suggestionsEl = document.getElementById("suggestions");
  suggestionsEl.innerHTML = "";
  data.suggestions.forEach((tip) => {
    const div = document.createElement("div");
    div.className = `tip ${tip.impact}`;
    div.innerHTML = `<div><b>${tip.factor}</b>${tip.message}</div>`;
    suggestionsEl.appendChild(div);
  });

  resultCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// ----- History (localStorage) -----
function saveToHistory(score) {
  const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  history.push({ score, date: new Date().toISOString() });
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-30)));
}

function renderHistory() {
  const history = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  const emptyHint = document.getElementById("historyEmpty");
  const canvas = document.getElementById("historyChart");
  const tooltip = document.getElementById("historyTooltip");

  if (history.length === 0) {
    emptyHint.hidden = false;
    canvas.hidden = true;
    return;
  }
  emptyHint.hidden = true;
  canvas.hidden = false;

  const cssWidth = canvas.parentElement.clientWidth || canvas.clientWidth || 600;
  const cssHeight = 160;
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = cssWidth + "px";
  canvas.style.height = cssHeight + "px";
  canvas.width = cssWidth * dpr;
  canvas.height = cssHeight * dpr;

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const padLeft = 30;
  const padRight = 16;
  const padTop = 14;
  const padBottom = 26;
  const plotW = cssWidth - padLeft - padRight;
  const plotH = cssHeight - padTop - padBottom;

  const muted = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim() || "#6b7c93";
  const track = getComputedStyle(document.documentElement).getPropertyValue("--track").trim() || "#e3ebe9";
  let accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  if (!accent) accent = "#6fa8a0";

  const yFor = (score) => padTop + plotH - (score / 10) * plotH;
  const step = history.length > 1 ? plotW / (history.length - 1) : 0;
  const xFor = (i) => padLeft + step * i;

  // Y-axis gridlines + labels (0, 2.5, 5, 7.5, 10)
  ctx.font = "10px sans-serif";
  ctx.fillStyle = muted;
  ctx.strokeStyle = track;
  ctx.lineWidth = 1;
  [0, 2.5, 5, 7.5, 10].forEach((val) => {
    const y = yFor(val);
    ctx.beginPath();
    ctx.moveTo(padLeft, y);
    ctx.lineTo(cssWidth - padRight, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(val.toString(), padLeft - 6, y);
  });

  // X-axis date labels (first, middle, last to avoid crowding)
  const labelIdxs = history.length <= 5
    ? history.map((_, i) => i)
    : [0, Math.floor((history.length - 1) / 2), history.length - 1];
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  labelIdxs.forEach((i) => {
    const d = new Date(history[i].date);
    const label = d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    ctx.fillText(label, xFor(i), cssHeight - padBottom + 8);
  });

  // Line
  ctx.beginPath();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.5;
  history.forEach((point, i) => {
    const x = xFor(i);
    const y = yFor(point.score);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Points
  history.forEach((point, i) => {
    const x = xFor(i);
    const y = yFor(point.score);
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
  });

  // Hover tooltip
  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    let closest = 0;
    let closestDist = Infinity;
    history.forEach((_, i) => {
      const d = Math.abs(xFor(i) - mouseX);
      if (d < closestDist) { closestDist = d; closest = i; }
    });
    if (closestDist > 20) {
      tooltip.hidden = true;
      return;
    }
    const point = history[closest];
    const d = new Date(point.date);
    tooltip.hidden = false;
    tooltip.textContent = `${point.score.toFixed(1)} / 10 — ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    tooltip.style.left = xFor(closest) + "px";
    tooltip.style.top = (yFor(point.score) - 34) + "px";
  };
  canvas.onmouseleave = () => { tooltip.hidden = true; };
}

window.addEventListener("resize", renderHistory);

document.getElementById("clearHistory").addEventListener("click", () => {
  localStorage.removeItem(HISTORY_KEY);
  renderHistory();
});

renderHistory();