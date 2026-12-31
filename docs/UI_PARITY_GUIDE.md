# Trakr — Web ↔ Android Visual Parity Guide

Exact measurements, tokens, and step-by-step instructions to bring **Trakr Android** (native Kotlin + Jetpack Compose) as close to **Trakr Web** (React + Tailwind v4 + Neon Dark) as native rendering allows.

> Keep Android **native** (Jetpack Compose + Material 3). Do **not** wrap Web in a WebView/TWA. Expect ~95% visual parity (subpixel font rasterization, system bars, scroll physics, and native dialogs will naturally differ slightly).

---

## 1. Typography (Biggest Visual Win)

Web bundles **`Archivo Black`** (display) and **`Archivo`** (body). Android currently falls back to system `FontFamily.SansSerif` in `app/src/main/java/com/trakr/app/ui/theme/Type.kt`.

1. Download the official static `.ttf` files (Apache/OFL from Google Fonts / `Archivo` & `Archivo Black`):
   - `app/src/main/res/font/archivo_black.ttf` (400)
   - `app/src/main/res/font/archivo_regular.ttf` (400)
   - `app/src/main/res/font/archivo_medium.ttf` (500)
   - `app/src/main/res/font/archivo_semibold.ttf` (600)
   - `app/src/main/res/font/archivo_bold.ttf` (700)
2. Update `Type.kt`:
   ```kotlin
   val TrakrDisplayFamily = FontFamily(
       Font(R.font.archivo_black, FontWeight.Normal),
       Font(R.font.archivo_black, FontWeight.Black)
   )
   val TrakrBodyFamily = FontFamily(
       Font(R.font.archivo_regular, FontWeight.Normal),
       Font(R.font.archivo_medium, FontWeight.Medium),
       Font(R.font.archivo_semibold, FontWeight.SemiBold),
       Font(R.font.archivo_bold, FontWeight.Bold)
   )
   ```
3. Enable tabular figures (`fontFeatureSettings = "tnum"`) on counters, progress percentages, and dates to match Web's `.tabular-nums`.

---

## 2. Exact Color Token Alignment (`Color.kt` vs `src/index.css`)

| Role | Web (`src/index.css`) | Android (`Color.kt`) | Action |
| --- | --- | --- | --- |
| Background | `#111114` | `0xFF111114` | Matched |
| Card surface | `#1B1B20` | `0xFF1B1B20` | Matched |
| Control / Elevated | `#24242B` | `0xFF24242B` | Matched |
| Track | `#34343C` | `0xFF34343C` | Matched |
| Field border | `#5E5E68` | `0xFF5E5E68` | Matched |
| Primary ink | `#F5F4F1` | `0xFFF5F4F1` | Matched |
| Muted ink | `#A5A3AA` | `0xFFA5A3AA` | Matched |
| Orange accent | `#FF4B1F` | `0xFFFF4B1F` | Matched |
| Orange warm (`--color-accent-warm`) | `#FF7A38` | `0xFFFF7633` (`NeonOrangeWarm`) | Minor drift — align gradient stop `#FF7633` (used in `.neon-main-gradient`) vs `#FF7A38` accent utility |
| Cyan | `#42C5EB` | `0xFF42C5EB` | Matched |
| Lime | `#C1F000` | `0xFFC1F000` | Matched |
| Violet | `#8957F5` | `0xFF8957F5` | Matched |
| Warning | `#D5A76C` | `0xFFD5A76C` | Matched |
| Error | `#E07670` | `0xFFE07670` | Matched |

---

## 3. Exact Surface, Gradient & Glow Drift to Fix (`NeonModifiers.kt`)

### A. App Canvas Aura (`.neon-app-canvas`) — Currently Drifted
Android currently draws Cyan/Lime/Violet at different corners. Match Web:
- Base: `#111114`
- Top-left **Cyan** radial glow: `center = (0.14f, -0.04f)`, alpha `0.065f` → transparent
- Top-right **Violet** radial glow: `center = (0.88f, -0.02f)`, alpha `0.055f` → transparent
- Bottom-center **Orange** radial glow: `center = (0.50f, 1.06f)`, alpha `0.045f` → transparent

### B. Corner Radii
- Web `--radius-home`: **`36.dp`** (currently `30.dp`/`32.dp` in `ProjectAccent.kt` / `NeonModifiers.kt`)
- Web `--radius-card`: **`28.dp`** (matched)

### C. Neutral & Modal Surfaces
- `.neon-surface`: vertical `#1E1E24` → `#1B1B20`, border `1.dp` white `0.065f`, subtle inner top highlight `0.045f`
- `.neon-surface-elevated`: vertical `#282830` → `#24242B`, border `1.dp` white `0.08f`
- `.neon-modal-surface`: vertical `#202027` → `#1B1B20` + Cyan `0.07f` at `(0.10f, 0f)` + Violet `0.06f` at `(0.95f, 0f)`, border `1.dp` white `0.10f`

### D. Main Orange Hero Card (`.neon-main-gradient`)
- Linear gradient angled ~148°: `#FF7633` (0%) → `#FF5A26` (48%) → `#FF4B1F` (100%)
- Radial overlay: `#FF8547` → transparent at `(0.14f, 0.08f)`, radius ~`0.95 × max(w, h)`
- Border: `1.dp` `#FFC8AF` at `0.28f`
- Outer colored drop shadow (Android API 28+ `shadow(ambientColor, spotColor)`): `NeonOrange.copy(alpha = 0.26f)`

### E. Glow Cards — Match Exact Web Origins, Base Gradients & Alphas
Android currently uses a single `(0.18f, 0.08f)` origin and fixed `0.20f`/`0.30f` glow alphas. Match Web:

| Card | Glow Origin | Glow Alpha (normal / strong) | Border Alpha (normal / strong) | Base Vertical Gradient (normal) |
| --- | --- | --- | --- | --- |
| Cyan | `(0.14, 0.08)` / `(0.12, 0.00)` | `0.20f` / `0.34f` | `0.22f` / `0.36f` | `#1D1E24` → `#18181D` |
| **Lime** | **`(0.88, 0.10)` (top-right!)** | `0.18f` / `0.30f` | `0.20f` / `0.32f` | `#1D1E20` → `#18181C` |
| Violet | `(0.15, 0.06)` / `(0.14, 0.00)` | `0.22f` / `0.38f` | `0.26f` / `0.42f` | `#1E1C26` → `#18181E` |
| Orange | `(0.14, 0.04)` / `(0.14, 0.00)` | `0.20f` / `0.34f` | `0.28f` / `0.42f` | `#221C1B` → `#1B1B20` |

Note the mid-stop at ~45–48% of ~`0.30–0.37×` the peak glow alpha (fading to `0f` by ~76–84%).

---

## 4. Exact Icon Set (Lucide → Android Vector Drawables)

Web uses **24 Lucide icons** (thin 2px rounded stroke, 24×24 viewBox). Replace mismatched Material icons with matching Vector Drawables (`res/drawable/ic_lucide_*.xml`) using stroke `#FFFFFF` (tinted in Compose) and `strokeWidth="2"`, `strokeLineCap="round"`, `strokeLineJoin="round"`:

`Home`, `FolderKanban`, `Inbox`, `Settings`, `Plus`, `Minus`, `X`, `Search`, `SlidersHorizontal`, `ChevronUp`, `ChevronDown`, `ChevronRight`, `Check`, `Square`, `Copy`, `Upload`, `Download`, `RotateCcw`, `AlertTriangle`, `Cloud`, `CloudOff`, `CloudAlert`, `RefreshCw`, `LogOut`.

---

## 5. Mobile Bottom Navigation Pill
Web uses a smoked floating glass pill (`.nav-glass-pill`) with:
- Vertical gradient `rgba(38,40,52,0.56)` → `rgba(19,19,25,0.72)`, border `1.dp` white `0.15f`
- Inner subtle Cyan/Lime diagonal sheen (`0.16f` Cyan → transparent → `0.12f` Lime)
- Frosted blur on Android 12+ (`Modifier.blur` / RenderEffect where appropriate; translucent fallback on API 26–30)
- Active sliding white pill indicator (`rgba(255,255,255,0.94)` with subtle bottom shade)
- Floating circular Capture orb: linear `#FF8547` → `#FF602A` → `#FF4B1F` with orange glow shadow

---

## 6. Motion & Interaction Timing Parity
Match Web's CSS easing (`FastOutSlowIn` ≈ `cubic-bezier(0.22, 1, 0.36, 1)`):
- Button tap press: scale to `0.975f` (`90ms` down, `200ms` release)
- Tab switch fade/lift: `260ms`
- Push / pop screen transition: `300ms` / `260ms` (`20.dp` / `-16.dp` slide)
- Sheet / modal enter: `280ms` enter, `190ms` exit
- Bottom nav active indicator slide: `420ms` with gentle spring overshoot
- Progress bar fill animation: `520ms`
- Respect system animator duration scale (`prefers-reduced-motion` equivalent).

---

## 7. Side-by-Side Visual Verification Loop (Run on JDK 17 + Emulator)
1. Capture **mobile Web screenshots at `390 × 844`** (`?autostart=1` or seeded state) for all **13 screens**:
   `Welcome`, `Home`, `Projects`, `ProjectDetails`, `ProjectForm`, `ImportMarkdown`, `Milestones`, `MilestoneEditor`, `Tasks`, `TaskEditor`, `QuickCapture`, `Inbox`, `Settings`.
2. Capture **Android emulator screenshots** at `1080 × 2340` (or equivalent ~390–412dp logical width) using the **same seeded snapshot**.
3. Compare side-by-side and fix in priority order:
   1. Font family/weight/line-height wrapping (`Archivo Black` headlines & `tnum` counters)
   2. Canvas aura corners + card glow origins (especially **Lime top-right**)
   3. Card radii (`36.dp` hero vs `28.dp` cards), vertical padding, and horizontal gutters
   4. Icon stroke weights (Lucide vectors)
   5. Bottom pill nav proportions & safe-area inset clearance
   6. Contrast & clipping on small screens (360dp width) and large font-scale accessibility (`1.3×`).
4. Do not touch Web styling to match Android fallbacks — **Web is the visual reference.**
