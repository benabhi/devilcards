#!/usr/bin/env python3
"""Arma latest.json, lo que lee la app para saber si hay una versión nueva.

    python3 tools/latest.py v1.2.3 "Novedad" "Otra" -- instalador.exe paquete.deb > latest.json

Cada archivo tiene que tener su firma al lado (archivo.sig).
"""
import json, sys
from datetime import datetime, timezone
from pathlib import Path

URL = "https://github.com/benabhi/devilcards/releases/download"
KEYS = {".exe": "windows-x86_64", ".deb": "linux-x86_64"}

args = sys.argv[1:]
cut = args.index("--")
tag, notes, files = args[0], args[1:cut], [Path(f) for f in args[cut + 1:]]
print(json.dumps({
    "version": tag.lstrip("v"),
    "notes": "\n".join(f"- {n}" for n in notes),
    "pub_date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "platforms": {KEYS[f.suffix]: {"signature": Path(f"{f}.sig").read_text(), "url": f"{URL}/{tag}/{f.name}"} for f in files},
}, ensure_ascii=False, indent=2))
