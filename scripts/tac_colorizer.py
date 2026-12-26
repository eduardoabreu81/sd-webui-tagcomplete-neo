"""
TagComplete Neo — Live Tag Colorizer settings (ported from Prompt Studio Neo).

Registers the options in TAC's own settings section. The colorizing is done
client-side by javascript/promptHighlight.js, which reads these options through the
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
            "Live Tag Colorizer: color the prompt while you type (tags by category, LoRA, embeddings, "
            "wildcards, weights, prompt editing, comments). Tags use the TAC color map.",
            section=TAC_SECTION,
        ),
    )
    shared.opts.add_option(
        "tac_colorizer_syntax",
        shared.OptionInfo(
            True,
            "Colorizer: color the syntax",
            section=TAC_SECTION,
        ).info("LoRA, wildcards, weights, prompt editing, BREAK / AND, variants, comments, unmatched brackets"),
    )
    shared.opts.add_option(
        "tac_colorizer_weights",
        shared.OptionInfo(
            True,
            "Colorizer: shade the text by its weight",
            section=TAC_SECTION,
        ).info("warm above 1, cool below 1, stronger the further from 1"),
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
    shared.opts.add_option(
        "tac_colorizer_colors",
        shared.OptionInfo(
            "",
            "Colorizer: other colors (JSON)",
            gr.Code,
            lambda: {"language": "json", "interactive": True},
            section=TAC_SECTION,
        ),
    )


script_callbacks.on_ui_settings(on_ui_settings)
