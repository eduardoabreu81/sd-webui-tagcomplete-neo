"""The UI presets' architectures for the browser (scripts/preset_arch.py), on both Forge Neo preset systems."""

import sys
import types
import unittest
from dataclasses import dataclass

from scripts.preset_arch import preset_archs


@dataclass
class _Preset:
    name: str
    arch: str


def _forge(*, registry: bool, presets: dict | None = None) -> dict:
    """Stand-ins for modules_forge: with `registry`, the preset system of Forge Neo's preset rewrite."""
    package = types.ModuleType("modules_forge")
    package.__path__ = []
    presets_module = types.ModuleType("modules_forge.presets")
    if registry:
        presets_module.register_arch = lambda arch, preset: None
    main_entry = types.ModuleType("modules_forge.main_entry")
    main_entry.ALL_PRESETS = presets or {}
    package.presets, package.main_entry = presets_module, main_entry
    return {"modules_forge": package, "modules_forge.presets": presets_module, "modules_forge.main_entry": main_entry}


class PresetArchsTests(unittest.TestCase):
    def setUp(self):
        self.saved = {name: sys.modules.get(name) for name in ("modules_forge", "modules_forge.presets", "modules_forge.main_entry")}

    def tearDown(self):
        for name, module in self.saved.items():
            if module is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = module

    def test_names_map_to_their_architecture(self):
        presets = {name: _Preset(name, arch) for name, arch in (
            ("Anima", "anima"), ("Anima Fast", "anima"), ("Z-Image-Turbo", "zit"), ("FLUX.3 Image", "flux3"), ("PAN 2", "pan2"))}
        sys.modules.update(_forge(registry=True, presets=presets))
        self.assertEqual(preset_archs(), {
            "Anima": "anima", "Anima Fast": "anima", "Z-Image-Turbo": "zit", "FLUX.3 Image": "flux3", "PAN 2": "pan2"})

    def test_reads_the_presets_of_the_current_ui_build(self):
        stand_ins = _forge(registry=True, presets={"Anima": _Preset("Anima", "anima")})
        sys.modules.update(stand_ins)
        self.assertEqual(preset_archs(), {"Anima": "anima"})
        # Reload UI rebinds main_entry.ALL_PRESETS
        stand_ins["modules_forge.main_entry"].ALL_PRESETS = {"Moss-Image": _Preset("Moss-Image", "moss")}
        self.assertEqual(preset_archs(), {"Moss-Image": "moss"})

    def test_older_forge_neo_has_no_map(self):
        # before the rewrite the dropdown already shows the architecture ("anima", "zit")
        sys.modules.update(_forge(registry=False, presets={"anima": _Preset("anima", "anima")}))
        self.assertEqual(preset_archs(), {})

    def test_without_forge(self):
        for name in self.saved:
            sys.modules[name] = None  # makes the import fail
        self.assertEqual(preset_archs(), {})


if __name__ == "__main__":
    unittest.main()
