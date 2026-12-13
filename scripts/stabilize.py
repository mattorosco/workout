#!/usr/bin/env python3
"""Lock exercise clips to a fixed camera.

Each frame is translated so a planted foot (or, for the gripper close-up, the
forearm) stays on one pixel. The canvas is the union of those frames plus a
margin, so the figure stays inside and the floor line does not move. Output is
an H.264 loop and a poster that is the first frame of that same canvas.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "images" / "exercises" / "gifs"
OUT_VIDEO = ROOT / "preview" / "images" / "exercises" / "gifs"
OUT_STILL = ROOT / "preview" / "images" / "exercises" / "stills"
VERIFY = Path("/tmp/giflook/verify")

MARGIN = 20
SEARCH = 140


def load_frames(path: Path) -> tuple[list[np.ndarray], float]:
    probe = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-select_streams", "v:0",
            "-show_entries", "stream=r_frame_rate",
            "-of", "default=nw=1:nk=1", str(path),
        ],
        text=True,
    ).strip()
    num, den = probe.split("/")
    fps = float(num) / float(den)
    tmp = VERIFY / "src" / path.stem
    tmp.mkdir(parents=True, exist_ok=True)
    existing = sorted(tmp.glob("f*.png"))
    if not existing:
        subprocess.check_call(
            ["ffmpeg", "-y", "-i", str(path), str(tmp / "f%03d.png")],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        existing = sorted(tmp.glob("f*.png"))
    frames = [np.array(Image.open(p).convert("RGB")) for p in existing]
    return frames, fps


def background(im: np.ndarray) -> np.ndarray:
    samples = np.concatenate([
        im[:8, :8].reshape(-1, 3),
        im[:8, -8:].reshape(-1, 3),
        im[-8:, :8].reshape(-1, 3),
        im[-8:, -8:].reshape(-1, 3),
    ])
    return np.median(samples, axis=0)


def figure_mask(im: np.ndarray, bg: np.ndarray) -> np.ndarray:
    lum = im.max(axis=2).astype(np.int16)
    return lum > max(int(bg.max()) + 22, 48)


def foot_segment(mask: np.ndarray, min_run: int = 16):
    h, w = mask.shape
    lowest = np.full(w, -1, np.int16)
    ys_idx = mask.nonzero()
    # column bottoms
    for x in range(w):
        col = np.where(mask[:, x])[0]
        if len(col):
            lowest[x] = col[-1]
    for y in range(h - 1, int(h * 0.15), -1):
        cols = np.where((lowest >= y - 2) & (lowest <= y))[0]
        if len(cols) < min_run:
            continue
        breaks = np.where(np.diff(cols) > 4)[0]
        starts = np.r_[0, breaks + 1]
        ends = np.r_[breaks, len(cols) - 1]
        best = None
        for s, e in zip(starts, ends):
            run = cols[s:e + 1]
            if len(run) >= min_run and (best is None or len(run) > best[3]):
                best = (int(y), int(run.min()), int(run.max()), int(len(run)))
        if best:
            return best
    return None


def segments(frames: list[np.ndarray], masks: list[np.ndarray]):
    found = []
    for mask in masks:
        found.append(foot_segment(mask))
    return found


def elbow_anchor(mask: np.ndarray):
    ys, xs = np.where(mask)
    if len(xs) < 50:
        return None
    cy, cx = float(ys.mean()), float(xs.mean())
    cov = np.cov(np.vstack([xs - cx, ys - cy]))
    _, vecs = np.linalg.eigh(cov)
    axis = vecs[:, 1]
    proj = (xs - cx) * axis[0] + (ys - cy) * axis[1]
    tips = []
    for idx in (int(np.argmin(proj)), int(np.argmax(proj))):
        x, y = int(xs[idx]), int(ys[idx])
        y0, y1 = max(0, y - 28), min(mask.shape[0], y + 28)
        x0, x1 = max(0, x - 28), min(mask.shape[1], x + 28)
        tips.append((float(mask[y0:y1, x0:x1].mean()), x, y))
    _, x, y = max(tips, key=lambda t: t[0])
    # Step inward toward the centroid so the patch sits on the forearm.
    vx, vy = cx - x, cy - y
    norm = max((vx * vx + vy * vy) ** 0.5, 1)
    x = int(x + 36 * vx / norm)
    y = int(y + 36 * vy / norm)
    return x, y


def foot_shifts(segs):
    """Pin the planted foot. A contact that jumps sideways is a swinging limb, not the floor."""
    parsed = []
    for i, seg in enumerate(segs):
        if not seg:
            continue
        y, x0, x1, _n = seg
        parsed.append((i, int(y), (x0 + x1) / 2.0))
    if len(parsed) < len(segs) * 0.5:
        return None
    med = float(np.median([cx for _, _, cx in parsed]))
    inliers = [(i, y) for i, y, cx in parsed if abs(cx - med) <= 6]
    if len(inliers) < len(segs) * 0.45:
        return None
    # Drop a one-frame spike. Neighbors that agree with each other, and not
    # with this sample, are the planted foot. A camera move changes the
    # neighbors too, so those samples stay.
    trusted = []
    for k, (i, y) in enumerate(inliers):
        prev = inliers[k - 1][1] if k else None
        nxt = inliers[k + 1][1] if k + 1 < len(inliers) else None
        spike = (
            prev is not None and nxt is not None
            and abs(prev - nxt) <= 2
            and abs(y - prev) > 4
            and abs(y - nxt) > 4
        )
        if not spike:
            trusted.append((i, y))
    if len(trusted) < len(segs) * 0.4:
        trusted = list(inliers)
    y_of = {i: y for i, y in trusted}
    base = y_of[min(y_of)]
    raw = max(y_of.values()) - min(y_of.values())
    shifts = []
    last = 0
    for i in range(len(segs)):
        if i in y_of:
            last = int(y_of[i] - base)
        shifts.append((0, last))
    return shifts, raw


def track_patch(frames, px, py, pw, ph, radius):
    patch = cv2.cvtColor(frames[0][py:py + ph, px:px + pw], cv2.COLOR_RGB2GRAY)
    shifts = [(0, 0)]
    scores = [1.0]
    h, w = frames[0].shape[:2]
    last = (px, py)
    for frame in frames[1:]:
        gray = cv2.cvtColor(frame, cv2.COLOR_RGB2GRAY)
        x0 = max(0, last[0] - radius)
        y0 = max(0, last[1] - radius)
        x1 = min(w, last[0] + pw + radius)
        y1 = min(h, last[1] + ph + radius)
        window = gray[y0:y1, x0:x1]
        if window.shape[0] < ph + 2 or window.shape[1] < pw + 2:
            shifts.append(shifts[-1])
            scores.append(0.0)
            continue
        res = cv2.matchTemplate(window, patch, cv2.TM_CCOEFF_NORMED)
        _, score, _, loc = cv2.minMaxLoc(res)
        matched_x = x0 + int(loc[0])
        matched_y = y0 + int(loc[1])
        if score < 0.72:
            shifts.append(shifts[-1])
            scores.append(float(score))
            continue
        shifts.append((matched_x - px, matched_y - py))
        scores.append(float(score))
        last = (matched_x, matched_y)
    return shifts, scores


def edge_empty(frames, bg, side: str) -> bool:
    samples = []
    step = max(1, len(frames) // 8)
    for im in frames[::step]:
        if side == "top":
            strip = im[:2]
        elif side == "bottom":
            strip = im[-2:]
        elif side == "left":
            strip = im[:, :2]
        else:
            strip = im[:, -2:]
        samples.append(np.abs(strip.astype(np.int16) - bg).mean())
    return float(np.median(samples)) < 18


def render(frames, shifts, bg):
    h, w = frames[0].shape[:2]
    if all(s == (0, 0) for s in shifts):
        return frames
    # (dx, dy) is how far the anchor moved in this frame. Pasting at (-dx, -dy)
    # puts that anchor back on one canvas pixel.
    lefts = [-dx for dx, _dy in shifts]
    tops = [-dy for _dx, dy in shifts]
    min_l, min_t = min(lefts), min(tops)
    max_r = max(-dx + w for dx, _dy in shifts)
    max_b = max(-dy + h for _dx, dy in shifts)
    # Pad only edges that are empty background, so a cropped wall does not grow
    # a dark strip. Then square by padding empty sides when that is possible.
    pad = {
        "left": MARGIN if edge_empty(frames, bg, "left") else 0,
        "right": MARGIN if edge_empty(frames, bg, "right") else 0,
        "top": MARGIN if edge_empty(frames, bg, "top") else 0,
        "bottom": MARGIN if edge_empty(frames, bg, "bottom") else 0,
    }
    min_l -= pad["left"]
    max_r += pad["right"]
    min_t -= pad["top"]
    max_b += pad["bottom"]
    cw, ch = max_r - min_l, max_b - min_t
    if cw < ch and pad["left"] and pad["right"]:
        extra = ch - cw
        min_l -= extra // 2
        max_r += extra - extra // 2
    elif ch < cw and pad["top"] and pad["bottom"]:
        extra = cw - ch
        min_t -= extra // 2
        max_b += extra - extra // 2
    cw, ch = max_r - min_l, max_b - min_t
    if cw % 2:
        max_r += 1
        cw += 1
    if ch % 2:
        max_b += 1
        ch += 1
    fill = np.clip(np.round(bg), 0, 255).astype(np.uint8)
    out = []
    for frame, (dx, dy) in zip(frames, shifts):
        canvas = np.empty((ch, cw, 3), np.uint8)
        canvas[:] = fill
        x = -dx - min_l
        y = -dy - min_t
        x0, y0 = max(0, x), max(0, y)
        x1, y1 = min(cw, x + w), min(ch, y + h)
        src_x, src_y = x0 - x, y0 - y
        canvas[y0:y1, x0:x1] = frame[src_y:src_y + (y1 - y0), src_x:src_x + (x1 - x0)]
        out.append(canvas)
    return out


def measure(frames: list[np.ndarray]):
    bgs = [background(im) for im in frames]
    masks = [figure_mask(im, bg) for im, bg in zip(frames, bgs)]
    segs = [foot_segment(m) for m in masks]
    ys = [s[0] for s in segs if s]
    margins = []
    hard = {"top": False, "bottom": False, "left": False, "right": False}
    for mask in masks:
        h, w = mask.shape
        ys_m, xs_m = np.where(mask)
        if len(ys_m) == 0:
            continue
        top, bot = int(ys_m.min()), int(ys_m.max())
        left, right = int(xs_m.min()), int(xs_m.max())
        margins.append((top, h - 1 - bot, left, w - 1 - right))
        if top <= 1 and mask[0].sum() > 8:
            hard["top"] = True
        if bot >= h - 2 and mask[-1].sum() > 8:
            hard["bottom"] = True
        if left <= 1 and mask[:, 0].sum() > 8:
            hard["left"] = True
        if right >= w - 2 and mask[:, -1].sum() > 8:
            hard["right"] = True
    y_range = (max(ys) - min(ys)) if ys else None
    min_margin = [min(m[i] for m in margins) for i in range(4)] if margins else None
    return {
        "floor_range": y_range,
        "floor_ys": ys,
        "min_margin_tblr": min_margin,
        "hard_clip": hard,
        "size": [int(frames[0].shape[1]), int(frames[0].shape[0])],
    }


def contact_sheet(frames, floor_ys, path: Path):
    picks = np.linspace(0, len(frames) - 1, 8).astype(int)
    thumb = 140
    sheet = Image.new("RGB", (thumb * len(picks), thumb + 8), (12, 12, 12))
    for i, idx in enumerate(picks):
        im = Image.fromarray(frames[idx])
        im.thumbnail((thumb, thumb))
        sheet.paste(im, (i * thumb, 0))
        if floor_ys:
            # Map the frame's floor y into the thumbnail.
            scale = im.size[1] / frames[idx].shape[0]
            y = int(round(floor_ys[idx] * scale))
            draw = im.copy()
            px = draw.load()
            for x in range(draw.size[0]):
                if 0 <= y < draw.size[1]:
                    px[x, y] = (255, 40, 40)
            sheet.paste(draw, (i * thumb, 0))
    sheet.save(path, quality=85)


def encode(frames, fps: float, mp4: Path, poster: Path):
    seq = VERIFY / "seq" / mp4.stem
    if seq.exists():
        for old in seq.glob("*.png"):
            old.unlink()
    seq.mkdir(parents=True, exist_ok=True)
    for i, frame in enumerate(frames):
        Image.fromarray(frame).save(seq / f"f{i:03d}.png")
    mp4.parent.mkdir(parents=True, exist_ok=True)
    poster.parent.mkdir(parents=True, exist_ok=True)
    subprocess.check_call(
        [
            "ffmpeg", "-y", "-framerate", f"{fps:.6f}",
            "-i", str(seq / "f%03d.png"),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17",
            "-preset", "slow", "-movflags", "+faststart", "-an", str(mp4),
        ],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    Image.fromarray(frames[0]).save(poster, quality=90)


def forearm_shifts(frames, masks):
    tip = elbow_anchor(masks[0])
    ph, pw = 72, 72
    h, w = frames[0].shape[:2]
    if tip is None:
        return [(0, 0)] * len(frames), [0.0], 0
    px = int(np.clip(tip[0] - pw // 2, 0, w - pw))
    py = int(np.clip(tip[1] - ph // 2, 0, h - ph))
    shifts, scores = track_patch(frames, px, py, pw, ph, radius=24)
    span = max(max(abs(dx), abs(dy)) for dx, dy in shifts)
    if span <= 2 or min(scores) < 0.72:
        shifts = [(0, 0)] * len(frames)
    return shifts, scores, span


def stabilize_one(path: Path):
    frames, fps = load_frames(path)
    bg = background(frames[0])
    masks = [figure_mask(im, background(im)) for im in frames]
    segs = segments(frames, masks)
    foot = foot_shifts(segs)
    if foot is not None:
        shifts, raw_range = foot
        kind = "foot"
        scores = [1.0]
        # Already locked: do not resample the picture.
        if raw_range <= 1:
            shifts = [(0, 0)] * len(frames)
    else:
        shifts, scores, raw_range = forearm_shifts(frames, masks)
        kind = "forearm"
    out = render(frames, shifts, bg)
    before = measure(frames)
    after = measure(out)
    planted = foot_shifts([foot_segment(figure_mask(im, background(im))) for im in out])
    planted_range = None if planted is None else planted[1]
    if kind == "foot" and planted_range is not None and planted_range > 1:
        raise SystemExit(f"{path.name} planted floor still moves by {planted_range}px")
    return {
        "file": path.name,
        "fps": fps,
        "kind": kind,
        "raw_floor_range": raw_range,
        "planted_floor_range": planted_range,
        "shift_max": int(max(max(abs(dx), abs(dy)) for dx, dy in shifts)),
        "shift_span": [
            int(max(dx for dx, _ in shifts) - min(dx for dx, _ in shifts)),
            int(max(dy for _, dy in shifts) - min(dy for _, dy in shifts)),
        ],
        "score_min": round(float(min(scores)), 3),
        "before": {k: before[k] for k in ("floor_range", "min_margin_tblr", "hard_clip", "size")},
        "after": {k: after[k] for k in ("floor_range", "min_margin_tblr", "hard_clip", "size")},
        "frames": out,
        "floor_ys": after["floor_ys"],
        "fps_exact": fps,
    }


def main():
    OUT_VIDEO.mkdir(parents=True, exist_ok=True)
    OUT_STILL.mkdir(parents=True, exist_ok=True)
    VERIFY.mkdir(parents=True, exist_ok=True)
    report = []
    manifest_src = json.loads((SRC / "manifest.json").read_text())
    # One output file per source gif. The name map keeps every exercise key.
    produced = {}
    for gif in sorted(SRC.glob("*.gif")):
        print(f"stabilizing {gif.name}...", flush=True)
        result = stabilize_one(gif)
        frames = result.pop("frames")
        floor_ys = result.pop("floor_ys")
        fps = result.pop("fps_exact")
        stem = gif.stem
        mp4 = OUT_VIDEO / f"{stem}.mp4"
        poster = OUT_STILL / f"{stem}.jpg"
        encode(frames, fps, mp4, poster)
        contact_sheet(frames, floor_ys, VERIFY / f"{stem}.jpg")
        produced[stem] = f"{stem}.mp4"
        result["mp4"] = mp4.name
        result["poster"] = poster.name
        report.append(result)
        print(
            f"  {result['kind']} raw {result['raw_floor_range']} planted {result['planted_floor_range']} "
            f"shift {result['shift_span']} margin {result['after']['min_margin_tblr']} "
            f"hard {result['after']['hard_clip']}"
        )
    manifest = {name: produced[Path(file).stem] for name, file in manifest_src.items()}
    (OUT_VIDEO / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (VERIFY / "report.json").write_text(json.dumps(report, indent=2) + "\n")
    print("wrote", OUT_VIDEO)


if __name__ == "__main__":
    main()
