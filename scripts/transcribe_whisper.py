#!/usr/bin/env python3
"""Offline local Whisper probe & audio transcription helper for antigravity-douyin."""

import argparse
import importlib.util
import json
import os
from pathlib import Path
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

PREFERRED_MODELS = ["small", "base", "tiny", "medium", "large-v3", "large", "turbo"]


def get_cache_info():
    cache_dir = Path.home() / ".cache" / "whisper"
    cached = []
    if cache_dir.is_dir():
        for pt in sorted(cache_dir.glob("*.pt")):
            if pt.is_file() and pt.stat().st_size > 0:
                cached.append(pt.stem)
    default_model = None
    for name in PREFERRED_MODELS:
        if name in cached:
            default_model = name
            break
    if not default_model and cached:
        default_model = cached[0]
    return cache_dir, cached, default_model


def run_probe():
    has_whisper = importlib.util.find_spec("whisper") is not None
    has_torch = importlib.util.find_spec("torch") is not None
    cuda_available = False
    if has_torch:
        try:
            import torch

            cuda_available = bool(torch.cuda.is_available())
        except Exception:
            cuda_available = False

    cache_dir, cached_models, default_model = get_cache_info()
    available = bool(has_whisper and default_model)
    print(
        json.dumps(
            {
                "available": available,
                "packageInstalled": has_whisper,
                "torchInstalled": has_torch,
                "cudaAvailable": cuda_available,
                "python": sys.executable,
                "cacheDir": str(cache_dir),
                "cachedModels": cached_models,
                "defaultModel": default_model,
            },
            ensure_ascii=False,
        )
    )


def run_transcribe(audio_path, model_name=None, language="zh", ffmpeg_dir=None):
    if ffmpeg_dir and os.path.isdir(ffmpeg_dir):
        os.environ["PATH"] = ffmpeg_dir + os.pathsep + os.environ.get("PATH", "")

    if importlib.util.find_spec("whisper") is None:
        raise RuntimeError(f"Python package 'whisper' is not installed in {sys.executable}")

    import torch
    import whisper

    cache_dir, cached_models, default_model = get_cache_info()
    selected = model_name or default_model
    if not selected:
        raise RuntimeError(f"No cached Whisper .pt model found in {cache_dir}")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = whisper.load_model(selected, device=device, download_root=str(cache_dir))
    transcribe_kwargs = {"fp16": (device == "cuda")}
    if language and language.lower() != "auto":
        transcribe_kwargs["language"] = language

    result = model.transcribe(audio_path, **transcribe_kwargs)
    segments = [
        {
            "start": round(float(seg.get("start", 0.0)), 3),
            "end": round(float(seg.get("end", 0.0)), 3),
            "text": str(seg.get("text", "")).strip(),
        }
        for seg in result.get("segments", [])
        if str(seg.get("text", "")).strip()
    ]
    print(
        json.dumps(
            {
                "ok": True,
                "model": selected,
                "device": device,
                "cachedModels": cached_models,
                "language": result.get("language") or language,
                "text": str(result.get("text", "")).strip(),
                "segments": segments,
            },
            ensure_ascii=False,
        )
    )


def main():
    parser = argparse.ArgumentParser(description="Offline Whisper transcription helper")
    parser.add_argument("--probe", action="store_true", help="Probe installed whisper and cached models")
    parser.add_argument("--audio", help="Path to audio/video file to transcribe")
    parser.add_argument("--model", help="Whisper model name (defaults to best cached model)")
    parser.add_argument("--language", default="zh", help="Language code or 'auto' (default: zh)")
    parser.add_argument("--ffmpeg-dir", help="Directory containing ffmpeg executable")
    args = parser.parse_args()

    if args.probe:
        run_probe()
        return

    if not args.audio:
        parser.error("Either --probe or --audio <path> is required")
    if not os.path.isfile(args.audio):
        raise FileNotFoundError(f"Audio file not found: {args.audio}")

    run_transcribe(args.audio, model_name=args.model, language=args.language, ffmpeg_dir=args.ffmpeg_dir)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
