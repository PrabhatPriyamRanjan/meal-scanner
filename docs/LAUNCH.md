# Plate IQ — Global launch checklist

A living list of every channel + region we can ship through. Order: cheap wins → high-effort.

## Web (now)
- [ ] Deploy on Vercel (free tier OK with `lite` OFF backend).
- [ ] Custom domain + SSL.
- [ ] OpenGraph + Twitter cards (already wired in metadata).
- [ ] Sitemap.xml + robots.txt.
- [ ] Schema.org `WebApplication` + FAQ structured data.
- [ ] Privacy policy + Terms (GDPR + CCPA boilerplate).
- [ ] Cookie consent banner (only if any analytics/tracking added).

## Distribution channels
- [ ] **PWA** install prompt (already configured via manifest + SW).
- [ ] **iOS Add-to-Home-Screen** copy on landing.
- [ ] **Android via Capacitor** (web → APK; Health Connect, native camera, share sheet).
- [ ] **Microsoft Store (PWA)** — free, accepts manifests.
- [ ] **Chrome Web Store** as a PWA.
- [ ] **Samsung Galaxy Store** (PWA-friendly).

## Marketing surfaces
- [ ] **Product Hunt** launch (Tuesday/Thursday, 12:01 AM PT).
- [ ] **Reddit**: r/loseit, r/intermittentfasting, r/EatCheapAndHealthy, r/mealprep.
- [ ] **Hacker News** Show HN (technical post: "Two-pass vision for meal nutrition").
- [ ] **Twitter/X** thread with sample analyses (before/after vs MyFitnessPal).
- [ ] **TikTok / Reels** demos: "Snap → see hidden oil grams."
- [ ] **YouTube Shorts** with health/fitness creators.
- [ ] **Indie Hackers** post on the journey.

## Localization (i18n hooks ready)
| Locale | Notes |
|---|---|
| en-US | default |
| en-GB | salt vs sodium label, kJ option |
| es-ES / es-MX | Spanish nutrient names |
| pt-BR | huge fitness market |
| de-DE | EU NutriScore native |
| fr-FR | EU NutriScore native |
| hi-IN, ta-IN | Indian regional food set; rupee pricing for premium |
| zh-CN, zh-TW | rich packaged-food data in OFF |
| ar-SA | RTL layout testing |
| ja-JP | very specific portion sizes |

## Region-specific compliance
- [ ] EU: GDPR data export + deletion (already implemented).
- [ ] California: CCPA opt-out link.
- [ ] India: DPDP-A 2023 — explicit consent on first run.
- [ ] EU: cookie banner only if marketing cookies added.
- [ ] USA: medical disclaimer ("not medical advice"); avoid HIPAA scope.

## Premium / monetization paths
- [ ] **Free**: 5 scans/day, basic macros + micros, 7-day history.
- [ ] **Pro ($4.99/mo or $39/yr)**:
  - unlimited scans
  - cloud sync (Supabase)
  - barcode scan
  - Apple Health / Google Fit / Health Connect
  - shareable meal cards
  - recipe builder
  - export to CSV/PDF
  - macro coach (weekly recap with suggestions)
- [ ] **Family ($7.99/mo)** up to 5 profiles.
- [ ] **B2B**: dietitians' dashboard (multi-client view).

## Partnerships
- [ ] Fitness coaches → affiliate program with tracking codes.
- [ ] Gyms → branded skin + shared meal libraries.
- [ ] Meal-prep services → "scan → log" deep links.
- [ ] Diabetes / chronic-illness orgs → diabetes-mode certification.

## Press & launch lists
- TechCrunch, The Verge, Lifehacker, Wired, Engadget
- Health-tech newsletters: Out-of-Pocket, Rock Health weekly
- Fitness press: Men's Health, Women's Health, Self
- Local: country-specific tech blogs once localized

## Trust + retention
- [ ] Public methodology page ("how we estimate nutrition").
- [ ] Per-number confidence bands stay visible (already shipped).
- [ ] Onboarding: 30-second guided first scan.
- [ ] Push notifications (web push first, then native): meal-time nudges, weekly recap.
- [ ] Streaks + share cards = organic social loop.
