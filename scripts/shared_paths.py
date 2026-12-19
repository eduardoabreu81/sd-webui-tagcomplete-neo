import os
from pathlib import Path

from modules import scripts, shared
from modules.paths import extensions_dir, script_path

# Webui root path
FILE_DIR = Path(script_path).absolute()

# The extension base path
EXT_PATH = Path(extensions_dir).absolute()

# Tags base path
TAGS_PATH = Path(scripts.basedir()).joinpath("tags").absolute()

# Embeddings directory (Forge Neo: models/embeddings/)
EMB_PATH = Path(shared.cmd_opts.embeddings_dir).absolute()

# Hypernetworks are removed in Forge Neo — always None
HYP_PATH = None

def _lora_dirs():
    """Every folder the WebUI loads LoRAs from, in the WebUI's own order.

    Forge Neo: --lora-dir (models/Lora) plus every --lora-dirs entry, which is
    also where --forge-ref-a1111-home, --forge-ref-comfy-home and
    --forge-ref-comfy-yaml put their folders. reForge: its model_dirs module,
    where --lora-dir is a list. Other WebUIs: --lora-dir alone.
    """
    dirs = None
    try:
        from modules import model_dirs  # reForge
        dirs = list(model_dirs.lora_dirs())
    except Exception:
        dirs = None
    if dirs is None:
        opts = shared.cmd_opts
        main = getattr(opts, "lora_dir", None)
        main = list(main) if isinstance(main, (list, tuple)) else [main]
        dirs = [*main, *(getattr(opts, "lora_dirs", None) or [])]

    roots, seen = [], set()
    for d in dirs:
        if not d:
            continue
        try:
            root = Path(d).absolute()
            key = os.path.normcase(os.path.realpath(root))
        except (TypeError, ValueError, OSError):
            continue
        if key not in seen:
            seen.add(key)
            roots.append(root)
    return roots


# LoRA and LyCORIS share the same folders in Forge Neo
LORA_PATHS = _lora_dirs()
LYCO_PATHS = LORA_PATHS

# First LoRA folder, kept for code that expects a single path
LORA_PATH = LORA_PATHS[0] if LORA_PATHS else None
LYCO_PATH = LORA_PATH

# Wildcards directory (Forge Neo: scripts/wildcards/ under webui root)
WILDCARD_PATH = FILE_DIR.joinpath("scripts/wildcards").absolute()


def find_ext_wildcard_paths():
    """Returns paths to wildcard folders registered by other extensions."""
    found = list(EXT_PATH.glob("*/wildcards/"))

    # Append custom wildcard path from sd-dynamic-prompts if present
    try:
        from modules.shared import opts as _opts
        custom = getattr(_opts, "wildcard_dir", None)
    except ImportError:
        custom = None

    if custom is not None:
        p = Path(custom).absolute()
        if p.exists():
            found.append(p)

    return found


# The path to the extension wildcards folder
WILDCARD_EXT_PATHS = find_ext_wildcard_paths()

# Temporary file paths
STATIC_TEMP_PATH = FILE_DIR.joinpath("tmp").absolute()
TEMP_PATH = TAGS_PATH.joinpath("temp").absolute()

# Make sure these folders exist.
# Use parents=True + exist_ok=True so the extension keeps working after a Forge
# update or reinstall that might briefly remove the tags/temp subdirectory (#302).
TEMP_PATH.mkdir(parents=True, exist_ok=True)
STATIC_TEMP_PATH.mkdir(parents=True, exist_ok=True)
