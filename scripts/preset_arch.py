"""The architecture behind each Forge Neo UI preset, for the browser.

Since Forge Neo's preset rewrite (Haoming02/sd-webui-forge-classic#1680) the UI Preset
dropdown shows a preset's name ("Anima", "Z-Image-Turbo", or one of the user's own made in
the Preset Editor, such as "Anima Fast"), and several presets can share an architecture.
Before it, the dropdown showed the architecture itself ("anima", "zit"). The LoRA
architecture filter and the Anima artist prefix need the architecture, so the browser asks
for this map (GET tacapi/v1/preset-archs) and looks the dropdown's value up in it; a value
the map does not have is taken as the architecture itself.

Imports Forge only when called, so the tests can run it with stand-ins.
"""


def preset_archs() -> dict:
    """Map each UI preset's name to its architecture; empty on a Forge Neo from before the
    preset rewrite, where the name already is the architecture."""
    try:
        from modules_forge import main_entry, presets
    except ImportError:
        return {}
    if not hasattr(presets, "register_arch"):
        return {}
    # main_entry rebinds ALL_PRESETS every time the UI is built (Reload UI): read it now
    all_presets = getattr(main_entry, "ALL_PRESETS", None) or {}
    return {str(name): str(preset.arch) for name, preset in all_presets.items()}
