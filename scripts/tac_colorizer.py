"""
TagComplete Neo — Live Tag Colorizer settings (ported from Prompt Studio Neo).

Registers the options in TAC's own settings section. The colorizing is done
client-side by javascript/tacColorizer.js, which reads these options through the
global `opts` object. Colors come from the existing `tac_colormap` setting
(Danbooru types) plus the options below.

The master switch defaults OFF, so this does nothing until the user turns it on.
"""
import gradio as gr

from modules import shared, script_callbacks

TAC_SECTION = ("tac", "Tag Autocomplete")

WILDCARD_DEFAULT = '["#e6b422", "#8a6300"]'  # [dark, light]; TAC has no wildcard color of its own


def on_ui_settings():
    shared.opts.add_option(
        "tac_colorizer_enabled",
        shared.OptionInfo(
            False,
            "Live Tag Colorizer — colorize prompt text by tag type (LoRA / embedding / "
            "wildcard / Danbooru type), with the colors of the color map below. Reload UI after enabling.",
            section=TAC_SECTION,
        ),
    )
    shared.opts.add_option(
        "tac_colorizer_anima_at",
        shared.OptionInfo(
            "Always",
            "Colorizer: treat a leading @ as an artist (Anima convention)",
            gr.Dropdown,
            {"choices": ["Always", "Off"]},
            section=TAC_SECTION,
        ).info("Anima checkpoints write artist tags as @artist"),
    )
    shared.opts.add_option(
        "tac_colorizer_wildcard_color",
        shared.OptionInfo(
            WILDCARD_DEFAULT,
            # no .info() on a gr.Code: Gradio 6 stacks it in a narrow column beside the editor
            "Colorizer: wildcard color as JSON [darkThemeColor, lightThemeColor]",
            gr.Code,
            lambda: {"language": "json", "interactive": True},
            section=TAC_SECTION,
        ),
    )


script_callbacks.on_ui_settings(on_ui_settings)
