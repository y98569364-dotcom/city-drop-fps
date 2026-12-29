# CITY DROP: OUTBREAK

A Free Fire-style 3D first-person shooter for Android, built with
[Three.js](https://threejs.org/) + [Vite](https://vitejs.dev/) and packaged
with [Capacitor](https://capacitorjs.com/). You parachute into a gritty
golden-dusk city block that has gone wrong: mutated creatures are loose in
the streets, and you are the only one dropped in to clear them out.

**Target device:** Oppo A79 5G (landscape, touch controls, fully offline —
no network calls, no external URLs).

## Gameplay

- **Parachute drop** into the city at golden-hour dusk, wind rushing past,
  landing in the central plaza.
- **3 waves** of creatures with rising pressure:
  - Wave 1: 8 runners
  - Wave 2: 10 runners + 3 brutes
  - Wave 3: 8 runners + 4 brutes + 1 boss
- **Weapons:** assault rifle (primary) and pistol (sidearm), with reload,
  dry-fire, muzzle flash, hitmarkers and headshot feedback.
- **HUD:** health, ammo, wave counter, minimap/radar, crosshair, damage
  vignette, heal and ammo pickups scattered through the streets.
- Creatures: fast **runners**, tanky **brutes** with ground-thump attacks,
  and a **boss** with a roar that shakes the block.

## Controls (touch, landscape)

| Input | Action |
|---|---|
| Left virtual joystick | Move |
| Drag on right half of screen | Look / aim |
| Fire button (right) | Shoot |
| Jump button | Jump |
| Reload button | Reload weapon |
| Weapon-swap button | Switch rifle / pistol |

## Assets

All art is generated imagery in one consistent gritty golden-dusk style,
stored under `public/assets/`. The 25 Step-1 source images:

- **Sky / title:** `sky_dusk.jpg`, `title_bg.jpg`
- **Ground:** `road_asphalt.png`, `road_intersection.png`,
  `sidewalk_tiles.png`, `plaza_concrete.png`
- **Buildings:** `building_apartment.png`, `building_commercial.png`,
  `building_shopfront.png`, `building_warehouse.png`
- **Props:** `props_street_sheet.png`, `props_cover_atlas.png`,
  `prop_tree_foliage_alpha.png`, `car_wreck_side.png`, `car_wreck_front.png`
- **Weapon:** `weapon_ar_side.png`, `weapon_ar_metal_tile.png`
- **Creatures:** `creature_runner_turnaround.png`,
  `creature_brute_turnaround.png`, `creature_boss_turnaround.png`,
  `creature_skin_tile.png`
- **Player / FX:** `parachute_canopy.png`, `muzzle_flash_alpha.png`,
  `hit_spark_alpha.png`, `blood_vignette_alpha.png`

Derived assets built from those sources:

- **PBR maps:** `_normal` + `_roughness` variants for the 10 tileable bases
  (roads, sidewalk, plaza, 4 buildings, weapon metal, creature skin).
- **Sliced props:** 8 individual prop sprites cut from the prop atlases in
  `public/assets/images/props/`.
- **Audio:** 16 synthesized MP3s in `public/assets/audio/` — wind loop,
  landing thud, rifle/pistol fire, reload, dry fire, hitmarker, headshot,
  creature snarl, runner scream, brute thump, boss roar, hurt grunt, heal
  chime, pickup, ambience loop.

### A note on the 3D models (sculpted-mesh fallback)

There is no image-to-3D generation tool in this pipeline, so nothing here is
a true image-to-3D conversion. Buildings, cars, props, the rifle and the
creatures are **sculpted multi-part Three.js meshes** (boxes, cylinders,
cones, custom geometry assembled by hand in code) **UV-mapped with the
Step-1 images above** — facades, turnaround sheets, wreck photos and tiles
become the skins of hand-built geometry. That keeps everything offline,
lightweight and fast on the target phone, at the cost of true sculpted
silhouettes: expect stylised, texture-led models rather than AAA geometry.

## Build

### Web (dev / preview)

```bash
npm install
npm run dev      # local dev server
npm run build    # production bundle into dist/
```

### Android APK (GitHub Actions — the normal route)

Push to `main`/`master`, or run the **Build City Drop Outbreak APK**
workflow manually (`workflow_dispatch`). It:

1. Checks out the repo, sets up Node 20 and Java 21 (Temurin).
2. Accepts Android SDK licenses (`yes | sdkmanager --licenses`).
3. Runs `npm install && npm run build`.
4. Adds the Android platform with Capacitor if missing
   (`npx cap add android`), patches `versionCode 1` / `versionName "1.0"`,
   package `com.citydrop.outbreak`, landscape orientation, and writes a
   `MainActivity` with immersive fullscreen UI plus WebView
   pause/resume handling so game audio stops when the app is backgrounded.
5. Runs `npx cap sync android` and `./gradlew assembleDebug`.
6. Uploads the result as the **`CityDrop-Outbreak-V1`** artifact
   (`CityDrop-Outbreak-V1.apk`, kept for 30 days) — download it from the
   workflow run and install it on the phone.

### Android APK (local, optional)

Requires Node 20, JDK 21 and the Android SDK:

```bash
npm install
npm run build
npx cap add android      # first time only
npx cap sync android
cd android && ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

## Audit

```bash
node tools/audit.mjs
```

Dependency-free checker that verifies: all 25 Step-1 images exist **and**
are referenced from `src/**` or `index.html`; the 20 derived PBR maps, 8
sliced props and 16 audio files exist; the spatial layout in
`src/layout.js` is sane (no building overlapping a road, no floating props,
nothing within 3 m of the player spawn, props inside world bounds, no
creature spawn inside a building); and the code contains zero Unicode
emojis and zero external http/https URLs. Prints a PASS/FAIL table and
exits non-zero on any failure.
