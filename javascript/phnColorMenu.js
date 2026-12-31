// Prompt Highlight - color menu, opened by a button in the row of tools below Generate.
// promptHighlight.js owns the colors: it calls mount() at every pass and hands over
//   api.theme()             0 = dark, 1 = light
//   api.color(kind, theme)  "#rrggbb" in use now
//   api.choice()            { palette, colors: { palette: { kind: [dark, light] } } }
//   api.choose(choice)      draws with it at once
//   api.save()              promise, rejected when the WebUI did not keep it
// Prompt Studio Neo and TagComplete Neo ship this file too, byte for byte (tests/copies.test.mjs).

(function () {
    "use strict";

    if (window.phnColorMenu) return;

    // [dark theme, light theme]. A kind that is not listed keeps its default color.
    const PALETTES = {
        default: { label: "Default", colors: {} },
        contrast: {
            label: "High contrast",
            colors: {
                bracket: ["#a8dcff", "#00427a"], number: ["#ffc9a0", "#7a2e00"], edit: ["#e0ccff", "#4a1a94"],
                keyword: ["#ffe98a", "#574000"], net: ["#c0ceff", "#1c3399"], netname: ["#f0d6ff", "#5f1290"],
                wildcard: ["#ffd75e", "#5f4300"], variant: ["#8df0da", "#004d3f"], comment: ["#c4cad3", "#454d59"],
                error: ["#ffaaa4", "#9b1010"],
            },
        },
        colorblind: {
            label: "Color-blind friendly",
            colors: {
                bracket: ["#56b4e9", "#005a8c"], number: ["#f0a030", "#8a5000"], edit: ["#e79ac4", "#8f3d6c"],
                keyword: ["#f0e442", "#665f00"], net: ["#7fb8ff", "#0047a3"], netname: ["#f2b8d8", "#7a2f5c"],
                wildcard: ["#ffc04d", "#7a4a00"], variant: ["#3fcfa5", "#00664a"], error: ["#ff8a50", "#a83e00"],
                weight_up: ["#e69f00", "#e69f00"], weight_down: ["#3a9bdc", "#56b4e9"],
            },
        },
    };

    const ROWS = [
        ["bracket", "Weight brackets", "(text)"],
        ["number", "Numbers", "1.3"],
        ["edit", "Prompt editing", "[a:b:0.5]"],
        ["keyword", "Keywords", "BREAK"],
        ["net", "LoRA tag", "<lora:>"],
        ["netname", "LoRA name", "style"],
        ["wildcard", "Wildcards", "__hair__"],
        ["variant", "Variants", "{a|b}"],
        ["comment", "Comments", "# note"],
        ["error", "Unmatched bracket", "(("],
        ["weight_up", "Weight above 1", "1.3"],
        ["weight_down", "Weight below 1", "0.7"],
    ];

    const ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
        'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.6-2.1' +
        '-.5-1.5.4-2.9 2-2.9H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1"/>' +
        '<circle cx="11" cy="7.5" r="1"/><circle cx="15.5" cy="8.5" r="1"/></svg>';

    const CSS_RULES = `
.phn-menu-button {
    display: inline-flex !important;
    align-items: center;
    justify-content: center;
}

.phn-menu-button svg {
    flex: none;
    width: 18px;
    height: 18px;
}

#phn-menu {
    position: absolute;
    z-index: 1100;
    box-sizing: border-box;
    width: 330px;
    max-width: calc(100vw - 16px);
    padding: 12px;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 8px;
    background: var(--background-fill-primary, Canvas);
    color: var(--body-text-color, CanvasText);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
    font: 14px/1.4 var(--font, sans-serif);
}

#phn-menu[hidden] {
    display: none;
}

#phn-menu select {
    box-sizing: border-box;
    width: 100%;
    padding: 6px 8px;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 6px;
    background: var(--input-background-fill, Canvas);
    color: inherit;
    font: inherit;
}

#phn-menu .phn-menu-rows {
    margin: 8px 0;
}

#phn-menu .phn-menu-row {
    display: grid;
    grid-template-columns: 28px 1fr auto 24px;
    align-items: center;
    gap: 10px;
    padding: 3px 4px;
    border-radius: 5px;
}

#phn-menu .phn-menu-row:hover {
    background: var(--background-fill-secondary, transparent);
}

#phn-menu .phn-menu-row label {
    margin: 0;
    color: inherit;
    font: inherit;
    cursor: pointer;
}

#phn-menu input[type="color"] {
    box-sizing: border-box;
    width: 28px;
    height: 22px;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 4px;
    background: none;
    cursor: pointer;
}

#phn-menu input[type="color"]::-webkit-color-swatch-wrapper {
    padding: 0;
}

#phn-menu input[type="color"]::-webkit-color-swatch {
    border: 0;
    border-radius: 3px;
}

#phn-menu code {
    padding: 0 2px;
    border: 0;
    border-radius: 2px;
    background: none;
    color: inherit;
    font: 13px var(--font-mono, monospace);
}

#phn-menu .phn-menu-undo {
    visibility: hidden;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font-size: 15px;
    cursor: pointer;
}

#phn-menu .phn-menu-changed .phn-menu-undo {
    visibility: visible;
}

#phn-menu .phn-menu-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 13px;
}

#phn-menu .phn-menu-reset {
    flex: none;
    padding: 3px 9px;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 5px;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
}
`;

    const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const isOpen = () => !!menu && !menu.hidden;

    let api = null, menu = null, opener = null, saveTimer = 0, saveFailed = false, shownTheme = null;

    const paletteOf = (choice) => (PALETTES[choice.palette] ? choice.palette : "default");

    // the colors picked by hand in the palette in use
    function picked(choice, create) {
        const name = paletteOf(choice);
        if (create && !choice.colors[name]) choice.colors[name] = {};
        return choice.colors[name] || {};
    }

    function change(edit) {
        const choice = api.choice();
        edit(choice);
        api.choose(choice);
        paint();
        clearTimeout(saveTimer);
        saveTimer = setTimeout(save, 400);
    }

    function save() {
        saveTimer = 0;
        api.save().then(() => { saveFailed = false; }, (e) => {
            saveFailed = true;
            console.warn("[Prompt Highlight] The colors were not saved:", e.message);
        }).then(paint);
    }

    function setPicked(kind, color) {
        const theme = api.theme();
        change((choice) => {
            const own = picked(choice, true);
            const pair = own[kind] || [null, null];
            pair[theme] = color;
            if (pair[0] || pair[1]) own[kind] = pair;
            else delete own[kind];
        });
    }

    function paint() {
        if (!isOpen()) return;
        const choice = api.choice(), own = picked(choice), theme = api.theme();
        shownTheme = theme;
        menu.querySelector("select").value = paletteOf(choice);
        for (const row of menu.querySelectorAll(".phn-menu-row")) {
            const kind = row.dataset.kind, color = api.color(kind, theme);
            const input = row.querySelector("input"), sample = row.querySelector("code");
            if (input.value !== color) input.value = color;
            row.classList.toggle("phn-menu-changed", !!(own[kind] && own[kind][theme]));
            if (kind.startsWith("weight_")) sample.style.backgroundColor = color + "59";   // 35%
            else sample.style.color = color;
        }
        menu.querySelector(".phn-menu-note").textContent = saveFailed
            ? "Not saved: these colors last until the page is reloaded"
            : "Editing the " + (theme ? "light" : "dark") + " theme";
    }

    function build() {
        menu = document.createElement("div");
        menu.id = "phn-menu";
        menu.hidden = true;
        menu.setAttribute("role", "dialog");
        menu.setAttribute("aria-label", "Prompt colors");
        menu.innerHTML = '<select aria-label="Palette">' +
            Object.keys(PALETTES).map((name) => '<option value="' + name + '">' + PALETTES[name].label + "</option>").join("") +
            '</select><div class="phn-menu-rows">' +
            ROWS.map(([kind, label, sample]) => '<div class="phn-menu-row" data-kind="' + kind + '"><input type="color" id="phn-menu-' + kind +
                '"><label for="phn-menu-' + kind + '">' + label + "</label><code>" + escapeHtml(sample) +
                '</code><button type="button" class="phn-menu-undo" title="Back to the color of the palette" aria-label="Reset ' + label +
                '">\u21ba</button></div>').join("") +
            '</div><div class="phn-menu-foot"><span class="phn-menu-note" role="status"></span>' +
            '<button type="button" class="phn-menu-reset" title="Back to the colors of this palette, in both themes">Reset colors</button></div>';
        document.body.appendChild(menu);

        menu.querySelector("select").addEventListener("change", (e) => change((choice) => { choice.palette = e.target.value; }));
        menu.querySelector(".phn-menu-reset").addEventListener("click", () => change((choice) => { delete choice.colors[paletteOf(choice)]; }));
        for (const row of menu.querySelectorAll(".phn-menu-row")) {
            row.querySelector("input").addEventListener("input", (e) => setPicked(row.dataset.kind, e.target.value));
            row.querySelector(".phn-menu-undo").addEventListener("click", () => setPicked(row.dataset.kind, null));
        }
        document.addEventListener("pointerdown", (e) => {
            if (isOpen() && !menu.contains(e.target) && !e.target.closest(".phn-menu-button")) close();
        }, true);
        document.addEventListener("keydown", (e) => {
            if (e.key !== "Escape" || !isOpen()) return;
            // Esc also interrupts the generation in the WebUI
            e.stopPropagation();
            e.preventDefault();
            const button = opener;
            close();
            if (button) button.focus();
        }, true);
        window.addEventListener("resize", place);
    }

    function place() {
        if (!isOpen() || !opener) return;
        const box = opener.getBoundingClientRect();
        const left = Math.min(box.left, document.documentElement.clientWidth - menu.offsetWidth - 8);
        // relative to whatever the menu is positioned against
        const parent = menu.offsetParent === document.body && getComputedStyle(document.body).position === "static" ? null : menu.offsetParent;
        const origin = parent ? parent.getBoundingClientRect() : { left: -window.scrollX, top: -window.scrollY };
        menu.style.left = Math.max(8, left) - origin.left + "px";
        menu.style.top = box.bottom + 6 - origin.top + "px";
    }

    function open(button) {
        if (!menu) build();
        opener = button;
        menu.hidden = false;
        button.setAttribute("aria-expanded", "true");
        paint();
        place();
    }

    function close() {
        if (!isOpen()) return;
        menu.hidden = true;
        if (opener) opener.setAttribute("aria-expanded", "false");
        opener = null;
        if (saveTimer) {
            clearTimeout(saveTimer);
            save();
        }
    }

    // Runs at every pass: Gradio 6 mounts the img2img row only when its tab opens.
    function mount(owner) {
        api = owner;
        for (const tab of ["txt2img", "img2img"]) {
            const row = document.getElementById(tab + "_tools");
            if (!row || row.querySelector(".phn-menu-button")) continue;
            const native = row.querySelector("button.tool");
            const button = document.createElement("button");
            button.type = "button";
            button.className = (native ? native.className : "tool") + " phn-menu-button";
            button.title = "Prompt colors";
            button.setAttribute("aria-label", "Prompt colors");
            button.setAttribute("aria-haspopup", "dialog");
            button.setAttribute("aria-expanded", "false");
            button.innerHTML = ICON;
            button.addEventListener("click", () => {
                const again = isOpen() && opener === button;
                close();
                if (!again) open(button);
            });
            row.appendChild(button);
        }
        if (isOpen()) {
            if (!opener.isConnected || opener.offsetParent === null) close();
            else if (shownTheme !== api.theme()) paint();
        }
    }

    function unmount() {
        close();
        document.querySelectorAll(".phn-menu-button").forEach((button) => button.remove());
    }

    const css = document.createElement("style");
    css.textContent = CSS_RULES;
    document.head.appendChild(css);

    window.phnColorMenu = { PALETTES, mount, unmount };
})();
