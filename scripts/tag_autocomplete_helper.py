# This helper script scans folders for wildcards and embeddings and writes them
# to a temporary file to expose it to the javascript side

import glob
import importlib
import json
import os
import sqlite3
import sys
import urllib.parse
from asyncio import sleep
from pathlib import Path

import requests

import gradio as gr
import yaml
from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse, Response
from modules import hashes, script_callbacks, sd_models, shared
from pydantic import BaseModel

from scripts.model_keyword_support import (get_lora_simple_hash,
                                           load_hash_cache, update_hash_cache,
                                           write_model_keyword_path)
from scripts.shared_paths import *
from scripts.lora_arch import CLASSIFIER_VERSION, classify, read_safetensors_header, user_label
from scripts.preset_arch import preset_archs

try:
    try:
        from scripts import tag_frequency_db as tdb
    except ModuleNotFoundError:
        from inspect import currentframe, getframeinfo
        filename = getframeinfo(currentframe()).filename
        parent = Path(filename).resolve().parent
        sys.path.append(str(parent))
        import tag_frequency_db as tdb

    # Ensure the db dependency is reloaded on script reload
    importlib.reload(tdb)

    db = tdb.TagFrequencyDb()
    if int(db.version) != int(tdb.db_ver):
        raise ValueError("Database version mismatch")
except (ImportError, ValueError, sqlite3.Error) as e:
    print(f"[Tag Autocomplete Neo] Tag frequency database error: {e}")
    db = None

# Attributes that hold a ClassicTextProcessingEngine (the only Forge Neo engine with
# textual inversion support): SD1.5 uses the plain name, SDXL/Flux/Mugen use _l,
# and the SDXL refiner only has _g.
EMBED_ENGINE_ATTRS = ("text_processing_engine", "text_processing_engine_l", "text_processing_engine_g")
# Same file types accepted by backend/text_processing/textual_inversion.py
EMB_FILE_EXTENSIONS = {".safetensors", ".bin", ".pt", ".png", ".webp", ".jxl", ".avif"}

def get_embed_db(sd_model=None):
    """Returns the embedding database from the Forge Neo text processing engine.

    Returns None when no model is loaded or the model's text encoder has no
    textual inversion support (Anima, Chroma, Qwen, Lumina, Wan, etc.).
    """
    try:
        # the model already loaded, without loading one: on reForge and A1111 get_sd_model() loads the
        # checkpoint when none is loaded yet, which would happen here while the scripts are imported
        forge_model = sd_model if sd_model is not None else getattr(sd_models.model_data, "sd_model", None)
        if forge_model is None:
            return None
        for attr in EMBED_ENGINE_ATTRS:
            embed_db = getattr(getattr(forge_model, attr, None), "embeddings", None)
            if embed_db is not None:
                return embed_db
        return None
    except Exception:
        return None

# Attempt to get embedding load function, using the same call as api.
try:
    embed_db = get_embed_db()
    if embed_db is not None:
        load_textual_inversion_embeddings = embed_db.load_textual_inversion_embeddings
    else:
        load_textual_inversion_embeddings = lambda *args, **kwargs: None
except Exception as e: # Not supported.
    load_textual_inversion_embeddings = lambda *args, **kwargs: None
    print("[Tag Autocomplete Neo] Cannot reload embeddings instantly:", e)

# Sorting functions for extra networks / embeddings stuff
sort_criteria = {
    "Name": lambda path, name, subpath: name.lower() if subpath else path.stem.lower(),
    # File name only, so models in different folders interleave alphabetically
    "Name (ignore folders)": lambda path, name, subpath: path.stem.lower(),
    "Date Modified (newest first)": lambda path, name, subpath: path.stat().st_mtime if path.exists() else name.lower(),
    "Date Modified (oldest first)": lambda path, name, subpath: path.stat().st_mtime if path.exists() else name.lower()
}

def sort_models(model_list, sort_method = None, name_has_subpath = False):
    """Sorts models according to the setting.
    
    Input: list of (full_path, display_name, {hash}) models. 
    Returns models in the format of name, sort key, meta.
    Meta is optional and can be a hash, version string or other required info.
    """
    if len(model_list) == 0:
        return model_list

    if sort_method is None:
        sort_method = getattr(shared.opts, "tac_modelSortOrder", "Name")

    # Get sorting method from dictionary
    sorter = sort_criteria.get(sort_method, sort_criteria["Name"])

    # During merging on the JS side we need to re-sort anyway, so here only the sort criteria are calculated.
    # The list itself doesn't need to get sorted at this point.
    if len(model_list[0]) > 2:
        results = [f'"{name}","{sorter(path, name, name_has_subpath)}",{meta}' for path, name, meta in model_list]
    else:
        results = [f'"{name}","{sorter(path, name, name_has_subpath)}"' for path, name in model_list]
    return results


def get_wildcards():
    """Returns a list of all wildcards. Works on nested folders."""
    wildcard_files = list(WILDCARD_PATH.rglob("*.txt"))
    resolved = [(w, w.relative_to(WILDCARD_PATH).as_posix())
                for w in wildcard_files
                if w.name != "put wildcards here.txt"
                and w.is_file()]
    return sort_models(resolved, name_has_subpath=True)


def get_ext_wildcards():
    """Returns a list of all extension wildcards. Works on nested folders."""
    wildcard_files = []
    excluded_folder_names = [s.strip() for s in getattr(shared.opts, "tac_wildcardExclusionList", "").split(",")]
    for path in WILDCARD_EXT_PATHS:
        wildcard_files.append(path.as_posix())
        resolved = [(w, w.relative_to(path).as_posix())
                    for w in path.rglob("*.txt")
                    if w.name != "put wildcards here.txt"
                    and not any(excluded in w.parts for excluded in excluded_folder_names)
                    and w.is_file()]
        wildcard_files.extend(sort_models(resolved, name_has_subpath=True))
        wildcard_files.append("-----")

    return wildcard_files

def is_umi_format(data):
    """Returns True if the YAML file is in UMI format."""
    issue_found = False
    for item in data:
        try:
            if not (data[item] and 'Tags' in data[item] and isinstance(data[item]['Tags'], list)):
                issue_found = True
                break
        except:
            issue_found = True
            break
    return not issue_found

count = 0
def parse_umi_format(umi_tags, data):
    global count
    for item in data:
        umi_tags[count] = ','.join(data[item]['Tags'])
        count += 1


def parse_dynamic_prompt_format(yaml_wildcards, data, path):
    # Recurse subkeys, delete those without string lists as values
    def recurse_dict(d: dict):
        for key, value in d.copy().items():
            if isinstance(value, dict):
                recurse_dict(value)
            elif not (isinstance(value, list) and all(isinstance(v, str) for v in value)):
                del d[key]

    try:
        recurse_dict(data)
        # Add to yaml_wildcards
        yaml_wildcards[path.name] = data
    except:
        return


def get_yaml_wildcards():
    """Returns a list of all tags found in extension YAML files found under a Tags: key."""
    yaml_files = []
    for path in WILDCARD_EXT_PATHS:
        yaml_files.extend(p for p in path.rglob("*.yml") if p.is_file())
        yaml_files.extend(p for p in path.rglob("*.yaml") if p.is_file())

    yaml_wildcards = {}

    umi_tags = {} # { tag: count }

    for path in yaml_files:
        try:
            with open(path, encoding="utf8") as file:
                data = yaml.safe_load(file)
                if (data):
                    if (is_umi_format(data)):
                        parse_umi_format(umi_tags, data)
                    else:
                        parse_dynamic_prompt_format(yaml_wildcards, data, path)
                else:
                    print('[Tag Autocomplete Neo] No data found in ' + path.name)
        except (yaml.YAMLError, UnicodeDecodeError, AttributeError, TypeError) as e:
            # YAML file not in wildcard format or couldn't be read
            print(f'[Tag Autocomplete Neo] Issue in parsing YAML file {path.name}: {e}')
            continue
        except Exception as e:
            # Something else went wrong, just skip
            continue

    # Sort by count
    umi_sorted = sorted(umi_tags.items(), key=lambda item: item[1], reverse=True)
    umi_output = []
    for tag, count in umi_sorted:
        umi_output.append(f"{tag},{count}")

    if (len(umi_output) > 0):
        write_to_temp_file('umi_tags.txt', umi_output)

    with open(TEMP_PATH.joinpath("wc_yaml.json"), "w", encoding="utf-8") as file:
        json.dump(yaml_wildcards, file, ensure_ascii=False)


def get_embeddings(sd_model):
    """Write a list of all embeddings with their version"""

    # Version constants
    V1_SHAPE = 768
    V2_SHAPE = 1024
    VXL_SHAPE = 2048
    emb_v1 = []
    emb_v2 = []
    emb_vXL = []
    emb_unknown = []
    results = []

    embed_db = get_embed_db(sd_model)
    if embed_db is None:
        # Expected for models without textual inversion support; list files silently.
        write_to_temp_file('emb.txt', get_embeddings_from_folder())
        return

    try:
        # Re-register callback if needed
        global load_textual_inversion_embeddings
        if load_textual_inversion_embeddings != embed_db.load_textual_inversion_embeddings:
            load_textual_inversion_embeddings = embed_db.load_textual_inversion_embeddings

        loaded = embed_db.word_embeddings
        skipped = embed_db.skipped_embeddings

        # Add embeddings to the correct list
        for key, emb in (skipped | loaded).items():
            filename = getattr(emb, "filename", None)
            
            if filename is None:
                if emb.shape is None:
                    emb_unknown.append((Path(key), key, ""))
                elif emb.shape == V1_SHAPE:
                    emb_v1.append((Path(key), key, "v1"))
                elif emb.shape == V2_SHAPE:
                    emb_v2.append((Path(key), key, "v2"))
                elif emb.shape == VXL_SHAPE:
                    emb_vXL.append((Path(key), key, "vXL"))
                else:
                    emb_unknown.append((Path(key), key, ""))
            
            else:
                if emb.filename is None:
                    continue

                # Resolve symlinks and make the path absolute before calling
                # relative_to() — guards against #291 (relative/symlinked paths
                # that don't appear to be under EMB_PATH until resolved).
                emb_resolved = Path(emb.filename).resolve()
                emb_base = EMB_PATH.resolve()
                try:
                    rel = emb_resolved.relative_to(emb_base).as_posix()
                except ValueError:
                    # Path is genuinely outside EMB_PATH (e.g. symlink to
                    # another drive). Use just the filename as the display key.
                    rel = emb_resolved.name

                if emb.shape is None:
                    emb_unknown.append((emb_resolved, rel, ""))
                elif emb.shape == V1_SHAPE:
                    emb_v1.append((emb_resolved, rel, "v1"))
                elif emb.shape == V2_SHAPE:
                    emb_v2.append((emb_resolved, rel, "v2"))
                elif emb.shape == VXL_SHAPE:
                    emb_vXL.append((emb_resolved, rel, "vXL"))
                else:
                    emb_unknown.append((emb_resolved, rel, ""))

        results = sort_models(emb_v1) + sort_models(emb_v2) + sort_models(emb_vXL) + sort_models(emb_unknown)
    except AttributeError as e:
        print(f"[Tag Autocomplete Neo] Unexpected embedding database structure, using folder scan fallback: {e}")
        results = get_embeddings_from_folder()

    write_to_temp_file('emb.txt', results)

def get_embeddings_from_folder():
    """Fallback: list embedding files from EMB_PATH without version info."""
    try:
        all_embeds = [
            e.relative_to(EMB_PATH).as_posix()
            for e in EMB_PATH.rglob("*")
            if e.suffix.lower() in EMB_FILE_EXTENSIONS and e.is_file() and e.stat().st_size > 0
        ]
    except OSError as e:
        print(f"[Tag Autocomplete Neo] Error scanning embeddings folder: {e}")
        return []
    # Remove file extensions
    return [e[:e.rfind('.')] + "," for e in all_embeds]

model_keyword_installed = write_model_keyword_path()


LORA_ARCH_CACHE = "lora_arch_cache.json"


def _load_lora_arch_cache() -> dict:
    try:
        with open(TEMP_PATH.joinpath(LORA_ARCH_CACHE), "r", encoding="utf-8") as f:
            cache = json.load(f)
        return cache if isinstance(cache, dict) else {}
    except Exception:
        return {}


def _save_lora_arch_cache(cache: dict):
    try:
        with open(TEMP_PATH.joinpath(LORA_ARCH_CACHE), "w", encoding="utf-8") as f:
            json.dump(cache, f)
    except Exception as e:
        print(f"[Tag Autocomplete Neo] Warning: could not write {LORA_ARCH_CACHE}: {e}")


def _safetensors_info(path: Path, cache: dict, seen: dict):
    """Return (ss_output_name or None, architecture labels) for a .safetensors file.

    Both come from one header read (tensor data is never read). Results are
    cached by size and modification time; the user's "sd version" is not part
    of the cache, since it lives in a separate file the user can edit.
    """
    key = path.absolute().as_posix()
    try:
        st = path.stat()
    except OSError:
        return None, []
    entry = cache.get(key)
    if not (isinstance(entry, dict) and entry.get("size") == st.st_size
            and entry.get("mtime_ns") == st.st_mtime_ns and entry.get("version") == CLASSIFIER_VERSION):
        try:
            tensors, metadata = read_safetensors_header(path)
            output_name = metadata.get("ss_output_name") or None
            arch = sorted(classify(tensors, metadata))
        except Exception:
            output_name, arch = None, []
        entry = {"size": st.st_size, "mtime_ns": st.st_mtime_ns, "version": CLASSIFIER_VERSION,
                 "output_name": output_name, "arch": arch}
    seen[key] = entry
    return entry["output_name"], entry["arch"]


def _user_sd_version(path: Path):
    """The "sd version" saved by Forge's Extra Networks metadata editor, if any."""
    json_path = path.with_suffix(".json")
    if not json_path.is_file():
        return None
    try:
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data.get("sd version") if isinstance(data, dict) else None
    except Exception:
        return None


# Try to import the built-in Lora module for alias resolution.
# When available, model.get_alias() respects the user's "lora_preferred_name"
# setting ("Alias from file" = ss_output_name, "Filename" = filename stem).
# We keep a reference to the module rather than overriding _get_lora/_get_lyco
# so that filesystem scanning always runs — lora.available_loras is empty until
# a model is first loaded (Forge Neo loads on demand), which would cause lora.txt
# to be written as empty on startup.
_lora_module = None
try:
    import sys
    from modules import extensions
    sys.path.append(Path(extensions.extensions_builtin_dir).joinpath("Lora").as_posix())
    import lora as _lora_module  # pyright: ignore [reportMissingImports]
except Exception:
    pass


def _build_alias_map(roots) -> dict:
    """Build an {absolute_path: alias} map from lora.available_loras.
    Returns an empty dict when the module is unavailable or no model has been
    loaded yet (available_loras is still empty at startup)."""
    if _lora_module is None:
        return {}
    try:
        return {
            Path(model.filename).absolute(): model.get_alias()
            for model in _lora_module.available_loras.values()
            if any(Path(model.filename).absolute().is_relative_to(r) for r in roots)
        }
    except Exception:
        return {}


def _show_hidden_models() -> bool:
    """True when LoRA/LyCORIS files under hidden folders (names starting with
    '.') should be listed. Follows Forge Neo's own 'List the models/files under
    hidden directories' option, since Forge cannot load them when it is off."""
    return bool(getattr(shared.opts, "list_hidden_files", True))


def _scan_models(roots):
    """Returns a list of (path, alias_or_None, root) tuples for all model files
    in every folder of roots (Forge Neo's --lora-dir plus each --lora-dirs).
    Always uses a filesystem scan so files appear even before a model is loaded.
    When lora.available_loras is populated the alias already respects the user's
    'lora_preferred_name' setting; otherwise None is returned and _model_rows()
    resolves via safetensors header or filename stem."""
    roots = [r for r in (roots or []) if r is not None and r.exists()]
    alias_map = _build_alias_map(roots)
    results, seen = [], set()
    for root in roots:
        for m in glob.glob(
            root.joinpath("**/*").as_posix(),
            recursive=True,
            include_hidden=_show_hidden_models(),
        ):
            mf = Path(m)
            if mf.suffix not in {".safetensors", ".ckpt", ".pt"} or not mf.is_file():
                continue
            # A folder inside another listed folder, or a link to it, must not
            # list the same file twice.
            key = os.path.normcase(os.path.realpath(mf))
            if key in seen:
                continue
            seen.add(key)
            results.append((mf, alias_map.get(mf.absolute()), root))
    return results


def _get_lora():
    return _scan_models(LORA_PATHS)


def _get_lyco():
    return _scan_models(LYCO_PATHS)


def _find_model_files(roots, name: str, suffixes) -> list:
    """Files named name.<ext> (ext in suffixes) anywhere under the first folder
    of roots that holds one, searched in the WebUI's own folder order."""
    for root in roots or []:
        if root is None or not root.exists():
            continue
        found = [
            p for p in glob.glob(
                root.as_posix() + f"/**/{glob.escape(name)}.*",
                recursive=True,
                include_hidden=_show_hidden_models(),
            )
            if Path(p).suffix in suffixes and Path(p).is_file()
        ]
        if found:
            return found
    return []


def is_visible(p: Path, base_path: Path) -> bool:
    if _show_hidden_models():
        return True
    return not any(part.startswith('.') for part in p.relative_to(base_path).parts)


def _model_rows(entries):
    """Build CSV rows: "rel/path/name.ext","sort_key",hash,"alias","arch"

    The alias column is what the frontend inserts into <lora:ALIAS:weight>.
    It mirrors Forge Neo's NetworkOnDisk.get_alias(): prefers ss_output_name
    unless the user has chosen "Filename" in the Extra Networks settings, or
    the alias is ambiguous. Training tools write the same ss_output_name into
    every epoch/step checkpoint (lora1-000001000, lora1-000002000, ...), so an
    alias shared by more than one file must fall back to the filename stem.

    The arch column lists the architectures the file can belong to, joined
    with "|" (see scripts/lora_arch.py); it is empty when unknown.

    .pt and .ckpt files take part in the alias rule (Forge counts them too)
    but get no row: they are never suggested, and must be typed by hand.

    entries come from _scan_models(): (path, alias_or_None, root), and the
    path column is relative to the file's own LoRA folder.
    """
    sort_method = getattr(shared.opts, "tac_modelSortOrder", "Name")
    sorter = sort_criteria.get(sort_method, sort_criteria["Name"])
    use_filename = getattr(shared.opts, "lora_preferred_name", "Alias from file") == "Filename"
    cache = _load_lora_arch_cache()
    seen = {}

    models = []
    for m, provided_alias, root in entries:
        if not m.exists() or not m.is_file() or not is_visible(m, root):
            continue
        if m.suffix == ".safetensors":
            output_name, arch = _safetensors_info(m, cache, seen)
            user = user_label(_user_sd_version(m))
            if user:
                arch = [user]
        else:
            output_name, arch = None, []
        # Determine the alias to use for prompt insertion.
        # Priority:
        #   1. Value from lora.available_loras.get_alias() — already respects
        #      the "lora_preferred_name" setting ("Alias from file" / "Filename").
        #   2. ss_output_name from the safetensors header (fallback when the
        #      built-in lora module is not importable or not populated yet).
        #   3. Filename stem (last-resort fallback).
        if use_filename:
            alias = m.stem
        elif provided_alias is not None:
            alias = provided_alias
        else:
            alias = output_name or m.stem
        models.append((m, alias, arch, root))

    if seen != cache:
        _save_lora_arch_cache(seen)

    # Same rule as Forge Neo's forbidden_network_aliases: a name that refers to
    # more than one file (as a stem or as an alias) cannot be used as an alias.
    owners = {}
    for i, (m, alias, _, _) in enumerate(models):
        for key in {m.stem.lower(), alias.lower()}:
            owners.setdefault(key, set()).add(i)
    forbidden = {"none", "addams"}

    results = []
    for i, (m, alias, arch, root) in enumerate(models):
        if m.suffix != ".safetensors":
            continue
        if alias.lower() in forbidden or len(owners[alias.lower()]) > 1:
            alias = m.stem
        name = m.relative_to(root).as_posix()
        hash_val = get_lora_simple_hash(m) if model_keyword_installed else ""
        sort_key = sorter(m, name, True)
        results.append(f'"{name}","{sort_key}",{hash_val},"{alias}","{"|".join(arch)}"')

    return results


def get_lora():
    """Write a list of all lora. See _model_rows() for the format."""
    return _model_rows(_get_lora())


def get_lyco():
    """Write a list of all LyCORIS/LOHA. Same format as get_lora()."""
    return _model_rows(_get_lyco())

def get_style_names():
    try:
        style_names: list[str] = shared.prompt_styles.styles.keys()
        style_names = sorted(style_names, key=len, reverse=True)
        return style_names
    except Exception:
        return None

def write_tag_base_path():
    """Writes the tag base path to a fixed location temporary file"""
    with open(STATIC_TEMP_PATH.joinpath('tagAutocompletePath.txt'), 'w', encoding="utf-8") as f:
        f.write(TAGS_PATH.as_posix())


def write_to_temp_file(name, data):
    """Writes the given data to a temporary file"""
    with open(TEMP_PATH.joinpath(name), 'w', encoding="utf-8") as f:
        f.write(('\n'.join(data)))


csv_files = []
csv_files_withnone = []
def update_tag_files(*args, **kwargs):
    """Returns a list of all potential tag files"""
    global csv_files, csv_files_withnone
    files = [str(t.relative_to(TAGS_PATH)) for t in TAGS_PATH.glob("*.csv") if t.is_file()]
    csv_files = files
    csv_files_withnone = ["None"] + files

json_files = []
json_files_withnone = []
def update_json_files(*args, **kwargs):
    """Returns a list of all potential json files"""
    global json_files, json_files_withnone
    files = [str(j.relative_to(TAGS_PATH)) for j in TAGS_PATH.glob("*.json") if j.is_file()]
    json_files = files
    json_files_withnone = ["None"] + files


# Write the tag base path to a fixed location temporary file
# to enable the javascript side to find our files regardless of extension folder name
if not STATIC_TEMP_PATH.exists():
    STATIC_TEMP_PATH.mkdir(exist_ok=True)

write_tag_base_path()
update_tag_files()
update_json_files()

# Check if the temp path exists and create it if not
if not TEMP_PATH.exists():
    TEMP_PATH.mkdir(parents=True, exist_ok=True)

# Set up files to ensure the script doesn't fail to load them
# even if no wildcards or embeddings are found
write_to_temp_file('wc.txt', [])
write_to_temp_file('wce.txt', [])
write_to_temp_file('wc_yaml.json', [])
write_to_temp_file('umi_tags.txt', [])
write_to_temp_file('hyp.txt', [])
write_to_temp_file('lora.txt', [])
write_to_temp_file('lyco.txt', [])
write_to_temp_file('styles.txt', [])
# Only reload embeddings if the file doesn't exist, since they are already re-written on model load
if not TEMP_PATH.joinpath("emb.txt").exists():
    write_to_temp_file('emb.txt', [])

# Write embeddings to emb.txt if found
if EMB_PATH.exists():
    # Get embeddings after the model loaded callback
    script_callbacks.on_model_loaded(get_embeddings)

def refresh_embeddings(force: bool, *args, **kwargs):
    try:
        embed_db = get_embed_db()
        if embed_db is None:
            return
        # Call directly through embed_db to avoid the stale global binding that is
        # set to a no-op lambda when no model is loaded at import time.
        # Also removed the "any embeddings loaded?" guard so newly-added embeddings
        # are discovered even when the folder was previously empty (#297).
        # Note: Forge Neo removed the force_reload kwarg from this method.
        embed_db.load_textual_inversion_embeddings()
        get_embeddings(None)
    except Exception as e:
        print(f"[Tag Autocomplete Neo] Error refreshing embeddings: {e}")

def refresh_temp_files(*args, **kwargs):
    global WILDCARD_EXT_PATHS
    skip_wildcard_refresh = getattr(shared.opts, "tac_skipWildcardRefresh", False)
    if skip_wildcard_refresh:
        WILDCARD_EXT_PATHS = find_ext_wildcard_paths()
    write_temp_files(skip_wildcard_refresh)
    force_embed_refresh = getattr(shared.opts, "tac_forceRefreshEmbeddings", False)
    refresh_embeddings(force=force_embed_refresh)

def write_style_names(*args, **kwargs):
    styles = get_style_names()
    if styles:
        write_to_temp_file('styles.txt', styles)

def write_temp_files(skip_wildcard_refresh = False):
    # Write wildcards to wc.txt if found
    if WILDCARD_PATH.exists() and not skip_wildcard_refresh:
        try:
            # Attempt to create a relative path, but fall back to an absolute path if not possible
            relative_wildcard_path = WILDCARD_PATH.relative_to(FILE_DIR).as_posix()
        except ValueError:
            # If the paths are not relative, use the absolute path
            relative_wildcard_path = WILDCARD_PATH.as_posix()

        wildcards = [relative_wildcard_path] + get_wildcards()
        if wildcards:
            write_to_temp_file('wc.txt', wildcards)

    # Write extension wildcards to wce.txt if found
    if WILDCARD_EXT_PATHS is not None and not skip_wildcard_refresh:
        wildcards_ext = get_ext_wildcards()
        if wildcards_ext:
            write_to_temp_file('wce.txt', wildcards_ext)
        # Write yaml extension wildcards to umi_tags.txt and wc_yaml.json if found
        get_yaml_wildcards()

    if model_keyword_installed:
        try:
            load_hash_cache()
        except Exception as e:
            print(f"[Tag Autocomplete Neo] Warning: could not load hash cache: {e}")

    lora_exists = any(p.exists() for p in LORA_PATHS)
    if lora_exists:
        try:
            lora = get_lora()
            if lora:
                write_to_temp_file('lora.txt', lora)
        except Exception as e:
            print(f"[Tag Autocomplete Neo] Warning: could not write lora.txt: {e}")

    # In Forge Neo, LYCO_PATHS == LORA_PATHS — LoRA and LyCORIS share the same folders.
    # lora.txt already covers both; lyco.txt is not written separately.

    if model_keyword_installed:
        try:
            update_hash_cache()
        except Exception as e:
            print(f"[Tag Autocomplete Neo] Warning: could not update hash cache: {e}")

    if shared.prompt_styles is not None:
        write_style_names()

write_temp_files()

# Register autocomplete options
# Colors of the older default map that were hard to read on the prompt box, and what they became.
OLD_COLORS = {
    ("red", "maroon"): ["#ff6161", "maroon"],
    ("lightblue", "dodgerblue"): ["lightblue", "#006cd6"],
    ("indianred", "firebrick"): ["#d77d7d", "firebrick"],
    ("orange", "darkorange"): ["orange", "#a85c00"],
    ("gray", "dimgray"): ["#969696", "dimgray"],
    ("gold", "goldenrod"): ["gold", "#8c6a15"],
    ("tomato", "darksalmon"): ["tomato", "#bf4820"],
    ("seagreen", "darkseagreen"): ["#38aa6a", "#487948"],
    ("#60d160", "#3d9d3d"): ["#60d160", "#317e31"],
    ("#fff956", "#918e2e"): ["#fff956", "#747225"],
    ("#cf5bbe", "#6c1e6c"): ["#d673c7", "#6c1e6c"],
    ("#3c8ad9", "#1e5e93"): ["#589bde", "#1e5e93"],
    ("#7871d0", "#392f7d"): ["#938eda", "#392f7d"],
    ("#df3647", "#8e1c2b"): ["#e8717d", "#8e1c2b"],
}


def update_colormap(default):
    """Settings saves every value, so a map nobody edited would keep the older default forever: it moves to the
    new one. A map with any color of the user's own is left alone."""
    try:
        saved, new = json.loads(shared.opts.data.get("tac_colormap", "")), json.loads(default)
        moved = {name: {cat: OLD_COLORS.get(tuple(pair), pair) for cat, pair in cats.items()} for name, cats in saved.items()}
    except (ValueError, TypeError, AttributeError):
        return
    if moved != saved and all(new.get(name) == cats for name, cats in moved.items()):
        shared.opts.data["tac_colormap"] = default


def on_ui_settings():
    TAC_SECTION = ("tac", "Tag Autocomplete")

    # Dictionary of function options and their explanations
    frequency_sort_functions = {
        "Logarithmic (weak)": "Will respect the base order and slightly prefer often used tags",
        "Logarithmic (strong)": "Same as Logarithmic (weak), but with a stronger bias",
        "Usage first": "Will list used tags by frequency before all others",
        "Recent, then frequent": "Lists the last few results you used first (most recent first), then frequently used ones, then the base order",
    }

    tac_options = {
        # Main tag file
        "tac_tagFile": shared.OptionInfo("danbooru.csv", "Tag filename", gr.Dropdown, lambda: {"choices": csv_files_withnone}, refresh=update_tag_files),
        # Active in settings
        "tac_active": shared.OptionInfo(True, "Enable Tag Autocompletion"),
        "tac_activeIn.txt2img": shared.OptionInfo(True, "Active in txt2img").needs_restart(),
        "tac_activeIn.img2img": shared.OptionInfo(True, "Active in img2img").needs_restart(),
        "tac_activeIn.negativePrompts": shared.OptionInfo(True, "Active in negative prompts").needs_restart(),
        "tac_activeIn.thirdParty": shared.OptionInfo(True, "Active in third party textboxes").info("See <a href=\"https://github.com/DominikDoom/a1111-sd-webui-tagcomplete#-features\" target=\"_blank\">README</a> for supported extensions").needs_restart(),
        "tac_activeIn.modelList": shared.OptionInfo("", "Black/Whitelist models").info("Model names [with file extension] or their hashes, separated by commas"),
        "tac_activeIn.modelListMode": shared.OptionInfo("Blacklist", "Mode to use for model list", gr.Dropdown, lambda: {"choices": ["Blacklist","Whitelist"]}),
        # Results related settings
        "tac_slidingPopup": shared.OptionInfo(True, "Move completion popup together with text cursor"),
        "tac_maxResults": shared.OptionInfo(5, "Maximum results"),
        "tac_showAllResults": shared.OptionInfo(False, "Show all results"),
        "tac_resultStepLength": shared.OptionInfo(100, "How many results to load at once"),
        "tac_delayTime": shared.OptionInfo(100, "Time in ms to wait before triggering completion again").needs_restart(),
        "tac_useIndexedSearch": shared.OptionInfo(True, "Use indexed search (faster, recommended for slower PCs / mobile)").info("Builds a prefix index for tags. Disable to use legacy full-scan mode if you experience missing results"),
        "tac_useWildcards": shared.OptionInfo(True, "Search for wildcards"),
        "tac_sortWildcardResults": shared.OptionInfo(True, "Sort wildcard file contents alphabetically").info("If your wildcard files have a specific custom order, disable this to keep it"),
        "tac_wildcardExclusionList": shared.OptionInfo("", "Wildcard folder exclusion list").info("Add folder names that shouldn't be searched for wildcards, separated by comma.").needs_restart(),
        "tac_skipWildcardRefresh": shared.OptionInfo(False, "Don't re-scan for wildcard files when pressing the extra networks refresh button").info("Useful to prevent hanging if you use a very large wildcard collection."),
        "tac_useEmbeddings": shared.OptionInfo(True, "Search for embeddings"),
        "tac_forceRefreshEmbeddings": shared.OptionInfo(False, "Force refresh embeddings when pressing the extra networks refresh button").info("Turn this on if you have issues with new embeddings not registering correctly in TAC. Warning: Seems to cause reloading issues in gradio for some users."),
        "tac_includeEmbeddingsInNormalResults": shared.OptionInfo(False, "Include embeddings in normal tag results").info("The 'JumpTo...' keybinds (End & Home key by default) will select the first non-embedding result of their direction on the first press for quick navigation in longer lists."),
        "tac_useLoras": shared.OptionInfo(True, "Search for Loras"),
        "tac_loraArchFilter": shared.OptionInfo("Show matching first", "Filter Loras by the architecture of the UI preset", gr.Radio, {"choices": ["Off", "Hide other architectures", "Show matching first"]}).info("The architecture is read from each Lora file. Loras whose architecture cannot be determined are always shown, below the matching ones and marked 'unknown'. .pt and .ckpt Loras are never suggested; type them by hand."),
        "tac_useLycos": shared.OptionInfo(True, "Search for LyCORIS/LoHa"),
        "tac_useLoraPrefixForLycos": shared.OptionInfo(True, "Use the '<lora:' prefix instead of '<lyco:' for models in the LyCORIS folder").info("The lyco prefix is included for backwards compatibility and not used anymore by default. Disable this if you are on an old webui version without built-in lyco support."),
        "tac_showWikiLinks": shared.OptionInfo(False, "Show '?' next to tags, linking to its Danbooru or e621 wiki page").info("Warning: This is an external site and very likely contains NSFW examples!"),
        "tac_showExtraNetworkPreviews": shared.OptionInfo(True, "Show preview thumbnails for extra networks if available"),
        "tac_modelSortOrder": shared.OptionInfo("Name", "Model sort order", gr.Dropdown, lambda: {"choices": list(sort_criteria.keys())}).info("Order for extra network models and wildcards in dropdown. 'Name' sorts by the path inside the model folder, so subfolders stay together; 'Name (ignore folders)' sorts by file name alone."),
        "tac_useStyleVars": shared.OptionInfo(False, "Search for webui style names").info("Suggests style names from the webui dropdown with '$'. Currently requires a secondary extension like <a href=\"https://github.com/SirVeggie/extension-style-vars\" target=\"_blank\">style-vars</a> to actually apply the styles before generating."),
        # Frequency sorting settings
        "tac_frequencySort": shared.OptionInfo(True, "Locally record tag usage and sort frequent tags higher").info("Will also work for extra networks, keeping the specified base order"),
        "tac_frequencyFunction": shared.OptionInfo("Logarithmic (weak)", "Function to use for frequency sorting", gr.Dropdown, lambda: {"choices": list(frequency_sort_functions.keys())}).info("; ".join([f'<b>{key}</b>: {val}' for key, val in frequency_sort_functions.items()])),
        "tac_frequencyRecentCount": shared.OptionInfo(3, "Number of recently used results listed first").info("Only for 'Recent, then frequent'. These skip the minimum number of uses below, so a result moves up after its first use. Set to 0 to disable."),
        "tac_frequencyMinCount": shared.OptionInfo(3, "Minimum number of uses for a tag to be considered frequent").info("Tags with less uses than this will not be sorted higher, even if the sorting function would normally result in a higher position."),
        "tac_frequencyMaxAge": shared.OptionInfo(30, "Maximum days since last use for a tag to be considered frequent").info("Similar to the above, tags that haven't been used in this many days will not be sorted higher. Set to 0 to disable."),
        "tac_frequencyRecommendCap": shared.OptionInfo(10, "Maximum number of recommended tags").info("Limits the maximum number of recommended tags to not drown out normal results. Set to 0 to disable."),
        "tac_frequencyIncludeAlias": shared.OptionInfo(False, "Frequency sorting matches aliases for frequent tags").info("Tag frequency will be increased for the main tag even if an alias is used for completion. This option can be used to override the default behavior of alias results being ignored for frequency sorting."),
        # Insertion related settings
        "tac_replaceUnderscores": shared.OptionInfo(True, "Replace underscores with spaces on insertion"),
        "tac_undersocreReplacementExclusionList": shared.OptionInfo("0_0,(o)_(o),+_+,+_-,._.,<o>_<o>,<|>_<|>,=_=,>_<,3_3,6_9,>_o,@_@,^_^,o_o,u_u,x_x,|_|,||_||", "Underscore replacement exclusion list").info("Add tags that shouldn't have underscores replaced with spaces, separated by comma."),
        "tac_escapeParentheses": shared.OptionInfo(True, "Escape parentheses on insertion"),
        "tac_appendComma": shared.OptionInfo(True, "Append comma on tag autocompletion"),
        "tac_appendSpace": shared.OptionInfo(True, "Append space on tag autocompletion").info("will append after comma if the above is enabled"),
        "tac_alwaysSpaceAtEnd": shared.OptionInfo(True, "Always append space if inserting at the end of the textbox").info("takes precedence over the regular space setting for that position"),
        "tac_modelKeywordCompletion": shared.OptionInfo("Never", "Try to add known trigger words for LORA/LyCO models", gr.Dropdown, lambda: {"choices": ["Never","Only user list","Always"]}).info("Uses the native 'activation text' field from the .json sidecar first. Enable 'Fetch from CivitAI' below to auto-populate from the API.").needs_restart(),
        "tac_modelKeywordLocation": shared.OptionInfo("Start of prompt", "Where to insert the trigger keyword", gr.Dropdown, lambda: {"choices": ["Start of prompt","End of prompt","Before LORA/LyCO","After LORA/LyCO"]}).info("Only relevant if the above option is enabled"),
        "tac_modelKeywordCivitai": shared.OptionInfo(False, "Fetch trigger words from CivitAI if not found in local .json").info("Calls GET /api/v1/model-versions/by-hash/{sha256} — result cached in .json sidecar, re-fetched only when the file changes"),
        "tac_civitaiApiKey": shared.OptionInfo("", "CivitAI API key for trigger word lookups").info("Required for early-access models. Leave blank for public models. Get your key at civitai.com/user/account"),
        "tac_animaArtistPrefix": shared.OptionInfo("Off", "Auto-prefix Danbooru artist tags with '@' for ANIMA-based checkpoints", gr.Dropdown, lambda: {"choices": ["Off", "Auto"]}).info("Auto prepends '@' to Danbooru artist-category (category 1) tags on insertion while the UI Preset is an ANIMA one (the Anima preset, or any preset of the anima architecture made in Forge Neo's Preset Editor), matching ANIMA's tag convention. Without a UI Preset it checks the checkpoint's CivitAI base model instead (cached by hash), reusing the CivitAI API key above."),
        # Prompt helper settings
        "tac_dimUsedTags": shared.OptionInfo(True, "Dim results the prompt already contains").info("shown next to the 🔁 marker"),
        "tac_selectUsedTag": shared.OptionInfo(True, "Choosing a tag the prompt already contains selects it instead of adding a duplicate").info("the partly typed word is removed"),
        "tac_formatMode": shared.OptionInfo("Manual (Alt+Shift+F)", "Prompt formatter", gr.Radio, lambda: {"choices": ["Off", "Manual (Alt+Shift+F)", "Automatic (on blur)"]}).info("tidies commas and spaces between tags; Alt+Shift+F works in both modes. The separator follows 'Append space'"),
        "tac_formatTrailingComma": shared.OptionInfo(False, "Prompt formatter ends each line with a comma"),
        "tac_wildcardCompletionMode": shared.OptionInfo("To next folder level", "How to complete nested wildcard paths", gr.Dropdown, lambda: {"choices": ["To next folder level","To first difference","Always fully"]}).info("e.g. \"hair/colours/light/...\""),
        # Alias settings
        "tac_alias.searchByAlias": shared.OptionInfo(True, "Search by alias"),
        "tac_alias.onlyShowAlias": shared.OptionInfo(False, "Only show alias"),
        # Translation settings
        "tac_translation.translationFile": shared.OptionInfo("None", "Translation filename", gr.Dropdown, lambda: {"choices": csv_files_withnone}, refresh=update_tag_files),
        "tac_translation.oldFormat": shared.OptionInfo(False, "Translation file uses old 3-column translation format instead of the new 2-column one"),
        "tac_translation.searchByTranslation": shared.OptionInfo(True, "Search by translation"),
        "tac_translation.liveTranslation": shared.OptionInfo(False, "Show live tag translation below prompt ").info("WIP, expect some bugs"),
        # Extra file settings
        "tac_extra.extraFile": shared.OptionInfo("extra-quality-tags.csv", "Extra filename", gr.Dropdown, lambda: {"choices": csv_files_withnone}, refresh=update_tag_files).info("for small sets of custom tags"),
        "tac_extra.addMode": shared.OptionInfo("Insert before", "Mode to add the extra tags to the main tag list", gr.Dropdown, lambda: {"choices": ["Insert before","Insert after"]}),
        # Chant settings
        "tac_chantFile": shared.OptionInfo("demo-chants.json", "Chant filename", gr.Dropdown, lambda: {"choices": json_files_withnone}, refresh=update_json_files).info("Chants are longer prompt presets"),
    }

    # Add normal settings
    for key, opt in tac_options.items():
        opt.section = TAC_SECTION
        shared.opts.add_option(key, opt)

    # Settings that need special treatment
    # Custom mappings
    keymapDefault = """\
{
    "MoveUp": "ArrowUp",
    "MoveDown": "ArrowDown",
    "JumpUp": "PageUp",
    "JumpDown": "PageDown",
    "JumpToStart": "Home",
    "JumpToEnd": "End",
    "ChooseSelected": "Enter",
    "ChooseFirstOrSelected": "Tab",
    "Close": "Escape"
}\
"""
    colorDefault = """\
{
    "danbooru": {
        "-1": ["#ff6161", "maroon"],
        "0": ["lightblue", "#006cd6"],
        "1": ["#d77d7d", "firebrick"],
        "3": ["violet", "darkorchid"],
        "4": ["lightgreen", "darkgreen"],
        "5": ["orange", "#a85c00"]
    },
    "gelbooru": {
        "-1": ["#ff6161", "maroon"],
        "0": ["lightblue", "#006cd6"],
        "1": ["#d77d7d", "firebrick"],
        "3": ["violet", "darkorchid"],
        "4": ["lightgreen", "darkgreen"],
        "5": ["orange", "#a85c00"],
        "6": ["#969696", "dimgray"]
    },
    "e621": {
        "-1": ["#ff6161", "maroon"],
        "0": ["lightblue", "#006cd6"],
        "1": ["gold", "#8c6a15"],
        "3": ["violet", "darkorchid"],
        "4": ["lightgreen", "darkgreen"],
        "5": ["tomato", "#bf4820"],
        "6": ["#ff6161", "maroon"],
        "7": ["whitesmoke", "black"],
        "8": ["#38aa6a", "#487948"]
    },
    "derpibooru": {
        "-1": ["#ff6161", "maroon"],
        "0": ["#60d160", "#317e31"],
        "1": ["#fff956", "#747225"],
        "3": ["#fd9961", "#a14c2e"],
        "4": ["#d673c7", "#6c1e6c"],
        "5": ["#589bde", "#1e5e93"],
        "6": ["#a6a6a6", "#555555"],
        "7": ["#47abc1", "#1f6c7c"],
        "8": ["#938eda", "#392f7d"],
        "9": ["#e8717d", "#8e1c2b"],
        "10": ["#c98f2b", "#7b470e"],
        "11": ["#e87ebe", "#a83583"]
    },
    "danbooru_e621_merged": {
        "-1": ["#ff6161", "maroon"],
        "0": ["lightblue", "#006cd6"],
        "1": ["#d77d7d", "firebrick"],
        "3": ["violet", "darkorchid"],
        "4": ["lightgreen", "darkgreen"],
        "5": ["orange", "#a85c00"],
        "6": ["#ff6161", "maroon"],
        "7": ["lightblue", "#006cd6"],
        "8": ["gold", "#8c6a15"],
        "9": ["gold", "#8c6a15"],
        "10": ["violet", "darkorchid"],
        "11": ["lightgreen", "darkgreen"],
        "12": ["tomato", "#bf4820"],
        "14": ["whitesmoke", "black"],
        "15": ["#38aa6a", "#487948"]
    }
}\
"""
    keymapLabel = "Configure Hotkeys. For possible values, see https://www.w3.org/TR/uievents-key, or leave empty / set to 'None' to disable. Must be valid JSON."
    colorLabel = "Configure colors. See the Settings section in the README for more info. Must be valid JSON."

    try:
        shared.opts.add_option("tac_keymap", shared.OptionInfo(keymapDefault, keymapLabel, gr.Code, lambda: {"language": "json", "interactive": True}, section=TAC_SECTION))
        shared.opts.add_option("tac_colormap", shared.OptionInfo(colorDefault, colorLabel, gr.Code, lambda: {"language": "json", "interactive": True}, section=TAC_SECTION))
    except AttributeError:
        shared.opts.add_option("tac_keymap", shared.OptionInfo(keymapDefault, keymapLabel, gr.Textbox, section=TAC_SECTION))
        shared.opts.add_option("tac_colormap", shared.OptionInfo(colorDefault, colorLabel, gr.Textbox, section=TAC_SECTION))
    update_colormap(colorDefault)

    shared.opts.add_option("tac_refreshTempFiles", shared.OptionInfo("Refresh TAC temp files", "Refresh internal temp files", gr.HTML, {}, refresh=refresh_temp_files, section=TAC_SECTION))

script_callbacks.on_ui_settings(on_ui_settings)

def select_use_counts(count_list, cap: int, recent: int):
    """Pick the use counts to send to the frontend.

    count_list holds (name, type, count, last_used) rows. With cap > 0 only the
    cap most used rows are kept; with recent > 0 the recent most recently used
    rows (count > 0) are kept too, whatever their count, for "Recent, then
    frequent". last_used is SQLite's "YYYY-MM-DD HH:MM:SS", so it sorts as text.
    """
    if cap <= 0:
        return count_list
    selected = sorted(count_list, key=lambda x: x[2], reverse=True)[:cap]
    if recent > 0:
        used = [row for row in count_list if row[2] and row[3]]
        for row in sorted(used, key=lambda x: x[3], reverse=True)[:recent]:
            if row not in selected:
                selected.append(row)
    return selected


def get_style_mtime():
    try:
        style_file = getattr(shared, "styles_filename", "styles.csv")
        # Check in case a list is returned
        if isinstance(style_file, list):
            style_file = style_file[0]
        
        style_file = Path(FILE_DIR).joinpath(style_file)
        if Path.exists(style_file):
            return style_file.stat().st_mtime
    except Exception:
        return None

last_style_mtime = get_style_mtime()

def api_tac(_: gr.Blocks, app: FastAPI):
    async def get_json_info(roots, filename: str = None):
        if not any(r is not None and r.exists() for r in roots or []):
            return Response(status_code=404)

        try:
            json_candidates = _find_model_files(roots, filename, {".json"})
            if json_candidates:
                return FileResponse(json_candidates[0])
        except Exception as e:
            return JSONResponse({"error": e}, status_code=500)

    async def get_preview_thumbnail(roots, filename: str = None, blob: bool = False):
        if not any(r is not None and r.exists() for r in roots or []):
            return Response(status_code=404)

        try:
            img_candidates = _find_model_files(roots, filename, {".png", ".jpg", ".jpeg", ".webp", ".gif"})
            if img_candidates:
                if blob:
                    return FileResponse(img_candidates[0])
                else:
                    return JSONResponse({"url": urllib.parse.quote(img_candidates[0])})
        except Exception as e:
            return JSONResponse({"error": e}, status_code=500)

    @app.post("/tacapi/v1/refresh-temp-files")
    async def api_refresh_temp_files():
        await sleep(0) # might help with refresh blocking gradio
        refresh_temp_files()

    @app.post("/tacapi/v1/refresh-embeddings")
    async def api_refresh_embeddings():
        refresh_embeddings(force=False)

    @app.get("/tacapi/v1/lora-info/{lora_name}")
    async def get_lora_info(lora_name):
        return await get_json_info(LORA_PATHS, lora_name)

    @app.get("/tacapi/v1/lyco-info/{lyco_name}")
    async def get_lyco_info(lyco_name):
        return await get_json_info(LYCO_PATHS, lyco_name)

    @app.get("/tacapi/v1/civitai-trigger-words/{lora_name}")
    async def get_civitai_trigger_words(lora_name: str):
        """Look up trigger words for a LoRA from CivitAI by-hash API.

        Priority:
          1. Return cached result from .json sidecar if sha256 matches.
          2. Call CivitAI GET /api/v1/model-versions/by-hash/{sha256}.
          3. Save trainedWords to .json sidecar for future cache hits.
        """
        # Locate the LoRA file in any LoRA folder
        paths = _find_model_files(LORA_PATHS, lora_name, {".safetensors", ".ckpt", ".pt"})
        if not paths:
            return Response(status_code=404)

        lora_path = Path(paths[0])
        json_path = lora_path.with_suffix(".json")

        # Compute SHA256 (uses Forge's cache, fast on repeat calls)
        sha256 = hashes.sha256_from_cache(
            str(lora_path), f"lora/{lora_name}", lora_path.suffix == ".safetensors"
        )
        if not sha256:
            return Response(status_code=404)

        sha256_upper = sha256.upper()

        # Check sidecar cache
        sidecar: dict = {}
        if json_path.is_file():
            try:
                sidecar = json.loads(json_path.read_text(encoding="utf-8"))
            except Exception:
                sidecar = {}

        if (
            sidecar.get("civitai_sha256", "").upper() == sha256_upper
            and "civitai_trained_words" in sidecar
        ):
            return JSONResponse({"trainedWords": sidecar["civitai_trained_words"]})

        # Fetch from CivitAI
        api_key = getattr(shared.opts, "tac_civitaiApiKey", "").strip()
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        try:
            response = requests.get(
                f"https://civitai.com/api/v1/model-versions/by-hash/{sha256_upper}",
                headers=headers,
                timeout=(10, 20),
            )
            if response.status_code != 200:
                return Response(status_code=response.status_code)
            data = response.json()
            if "error" in data:
                return Response(status_code=404)

            trained_words = data.get("trainedWords", [])
            trained_str = ", ".join(trained_words) if trained_words else ""

            # Persist to sidecar
            sidecar["civitai_sha256"] = sha256_upper
            sidecar["civitai_trained_words"] = trained_str
            try:
                json_path.write_text(
                    json.dumps(sidecar, ensure_ascii=False, indent=2), encoding="utf-8"
                )
            except Exception as e:
                print(f"[Tag Autocomplete Neo] Could not save civitai trigger words to sidecar: {e}")

            return JSONResponse({"trainedWords": trained_str})
        except Exception as e:
            print(f"[Tag Autocomplete Neo] CivitAI trigger word lookup failed: {e}")
            return Response(status_code=500)

    checkpoint_basemodel_cache_path = TEMP_PATH.joinpath("known_checkpoint_basemodels.json")

    def load_checkpoint_basemodel_cache():
        if not checkpoint_basemodel_cache_path.is_file():
            return {}
        try:
            return json.loads(checkpoint_basemodel_cache_path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def save_checkpoint_basemodel_cache(cache: dict):
        try:
            checkpoint_basemodel_cache_path.write_text(
                json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8"
            )
        except Exception as e:
            print(f"[Tag Autocomplete Neo] Could not save checkpoint base model cache: {e}")

    @app.get("/tacapi/v1/civitai-checkpoint-basemodel/{sha256}")
    async def get_civitai_checkpoint_basemodel(sha256: str):
        """Look up a checkpoint's CivitAI base model family by hash.

        Used to detect ANIMA-based checkpoints (and other base model families) so
        the frontend can adjust tag insertion behavior (e.g. '@' artist prefix).

        Priority:
          1. Return cached result from the local JSON cache if the hash is known.
          2. Call CivitAI GET /api/v1/model-versions/by-hash/{sha256}.
          3. Save the baseModel field to the cache for future cache hits.
        """
        sha256_upper = sha256.upper()
        cache = load_checkpoint_basemodel_cache()

        if sha256_upper in cache:
            return JSONResponse({"baseModel": cache[sha256_upper]})

        api_key = getattr(shared.opts, "tac_civitaiApiKey", "").strip()
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        try:
            response = requests.get(
                f"https://civitai.com/api/v1/model-versions/by-hash/{sha256_upper}",
                headers=headers,
                timeout=(10, 20),
            )
            if response.status_code != 200:
                return Response(status_code=response.status_code)
            data = response.json()
            if "error" in data:
                return Response(status_code=404)

            base_model = data.get("baseModel", "")

            cache[sha256_upper] = base_model
            save_checkpoint_basemodel_cache(cache)

            return JSONResponse({"baseModel": base_model})
        except Exception as e:
            print(f"[Tag Autocomplete Neo] CivitAI checkpoint base model lookup failed: {e}")
            return Response(status_code=500)

    @app.get("/tacapi/v1/preset-archs")
    async def get_preset_archs():
        """Each UI preset's architecture by its name, for the LoRA architecture filter and
        the ANIMA artist prefix; empty before Forge Neo's preset rewrite (see preset_arch.py)."""
        try:
            return JSONResponse(preset_archs())
        except Exception as e:
            print(f"[Tag Autocomplete Neo] Could not list the UI presets' architectures: {e}")
            return JSONResponse({})

    @app.get("/tacapi/v1/lora-cached-hash/{lora_name}")
    async def get_lora_cached_hash(lora_name: str):
        paths = _find_model_files(LORA_PATHS, lora_name, {".safetensors", ".ckpt", ".pt"})
        if paths:
            path = paths[0]
            hash = hashes.sha256_from_cache(path, f"lora/{lora_name}", path.endswith(".safetensors"))
            if hash is not None:
                return hash
        
        return None

    def get_path_for_type(type):
        """The folders to search for a model of this type, in order."""
        if type == "lora":
            return LORA_PATHS
        elif type == "lyco":
            return LYCO_PATHS
        elif type == "embedding":
            return [EMB_PATH]
        else:
            return []

    @app.get("/tacapi/v1/thumb-preview/{filename}")
    async def get_thumb_preview(filename, type):
        return await get_preview_thumbnail(get_path_for_type(type), filename, False)

    @app.get("/tacapi/v1/thumb-preview-blob/{filename}")
    async def get_thumb_preview_blob(filename, type):
        return await get_preview_thumbnail(get_path_for_type(type), filename, True)

    @app.get("/tacapi/v1/wildcard-contents")
    async def get_wildcard_contents(basepath: str, filename: str):
        if basepath is None or basepath == "":
            return Response(status_code=404)

        base = Path(basepath)
        if base is None or (not base.exists()):
            return Response(status_code=404)

        try:
            wildcard_path = base.joinpath(filename)
            if wildcard_path.exists() and wildcard_path.is_file():
                return FileResponse(wildcard_path)
            else:
                return Response(status_code=404)
        except Exception as e:
            return JSONResponse({"error": e}, status_code=500)

    @app.get("/tacapi/v1/refresh-styles-if-changed")
    async def refresh_styles_if_changed():
        global last_style_mtime
        
        mtime = get_style_mtime()
        if mtime is not None and mtime > last_style_mtime:
            last_style_mtime = mtime
            # Update temp file
            if shared.prompt_styles is not None:
                write_style_names()
            
            return Response(status_code=200) # Success
        else:
            return Response(status_code=304) # Not modified
    def db_request(func, get = False):
        if db is not None:
            try:
                if get:
                    ret = func()
                    if ret is list:
                        ret = [{"name": t[0], "type": t[1], "count": t[2], "lastUseDate": t[3]} for t in ret]
                    return JSONResponse({"result": ret})
                else:
                    func()
            except sqlite3.Error as e:
                return JSONResponse({"error": e.__cause__}, status_code=500)
        else:
            return JSONResponse({"error": "Database not initialized"}, status_code=500)

    @app.post("/tacapi/v1/increase-use-count")
    async def increase_use_count(tagname: str, ttype: int, neg: bool):
        db_request(lambda: db.increase_tag_count(tagname, ttype, neg))

    @app.get("/tacapi/v1/get-use-count")
    async def get_use_count(tagname: str, ttype: int, neg: bool):
        return db_request(lambda: db.get_tag_count(tagname, ttype, neg), get=True)
    
    # Small dataholder class
    class UseCountListRequest(BaseModel):
        tagNames: list[str]
        tagTypes: list[int]
        neg: bool = False

    # Semantically weird to use post here, but it's required for the body on js side
    @app.post("/tacapi/v1/get-use-count-list")
    async def get_use_count_list(body: UseCountListRequest):
        # If a date limit is set > 0, pass it to the db
        date_limit = getattr(shared.opts, "tac_frequencyMaxAge", 30)
        date_limit = date_limit if date_limit > 0 else None

        if db:
            count_list = list(db.get_tag_counts(body.tagNames, body.tagTypes, body.neg, date_limit))
        else:
            count_list = None

        if count_list:
            recent = 0
            if getattr(shared.opts, "tac_frequencyFunction", "") == "Recent, then frequent":
                recent = int(getattr(shared.opts, "tac_frequencyRecentCount", 3))
            count_list = select_use_counts(count_list, int(getattr(shared.opts, "tac_frequencyRecommendCap", 10)), recent)

        return db_request(lambda: count_list, get=True)

    @app.put("/tacapi/v1/reset-use-count")
    async def reset_use_count(tagname: str, ttype: int, pos: bool, neg: bool):
        db_request(lambda: db.reset_tag_count(tagname, ttype, pos, neg))

    @app.get("/tacapi/v1/get-all-use-counts")
    async def get_all_tag_counts():
        return db_request(lambda: db.get_all_tags(), get=True)

script_callbacks.on_app_started(api_tac)
