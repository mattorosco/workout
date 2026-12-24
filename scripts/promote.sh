#!/usr/bin/env bash
# Copy the preview app onto the live root and bump the live cache version.
# Leaves data/week.json and the live home-screen icons alone.
set -euo pipefail
cd "$(dirname "$0")/.."

current=$(sed -n 's/^const CACHE = "\(workout-v[0-9][0-9]*\)".*/\1/p' sw.js | head -n 1)
if [[ -z "${current}" ]]; then
  echo "Could not read the live cache version from sw.js" >&2
  exit 1
fi
num=${current#workout-v}
next="workout-v$((num + 1))"

cp preview/index.html preview/styles.css preview/app.js preview/logic.js preview/speech.js preview/sw.js preview/manifest.webmanifest .

python3 - "$next" << 'PY'
import pathlib, sys
next_cache = sys.argv[1]
preview_cache = pathlib.Path("preview/sw.js").read_text().splitlines()[0]
if not preview_cache.startswith('const CACHE = "workout-preview-v'):
    raise SystemExit("Could not read the preview cache version")
preview_cache_line = preview_cache
replacements = [
    ("Workout Preview", "Workout"),
    ("../data/week.json", "./data/week.json"),
    ("../images/exercises/", "./images/exercises/"),
    (preview_cache_line, f'const CACHE = "{next_cache}";'),
    ('const CACHE_PREFIX = "workout-preview-"', 'const CACHE_PREFIX = "workout-v"'),
    ('const MARK_KEY = "workout-preview-marks"', 'const MARK_KEY = "workout-marks"'),
    ('const SWAP_KEY = "workout-preview-swaps"', 'const SWAP_KEY = "workout-swaps"'),
]
for name in ("index.html", "styles.css", "app.js", "sw.js", "manifest.webmanifest"):
    path = pathlib.Path(name)
    text = path.read_text()
    for old, new in replacements:
        text = text.replace(old, new)
    path.write_text(text)
print(next_cache)
PY

mkdir -p images/exercises/gifs images/exercises/stills
cp preview/images/exercises/gifs/*.mp4 images/exercises/gifs/
cp preview/images/exercises/gifs/manifest.json images/exercises/gifs/manifest.json
cp preview/images/exercises/stills/*.jpg images/exercises/stills/

echo "Promoted preview onto the live root as ${next}."
echo "data/week.json was not changed. Live home-screen icons were not changed."
