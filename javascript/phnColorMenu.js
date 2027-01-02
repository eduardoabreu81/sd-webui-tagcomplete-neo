// Prompt Highlight - color menu, opened by a button in the row of tools below Generate.
// promptHighlight.js owns the colors: it calls mount() at every pass and hands over
//   api.theme()             0 = dark, 1 = light
//   api.color(kind, theme)  "#rrggbb" in use now
//   api.tags()              { name, categories } of the tag list, or null
//   api.choice()            { palette, colors: { palette: { kind: [dark, light] } }, themes: { "my:Name": palette } }
//                           a theme saved by the user is a palette named "my:...", on top of one of PALETTES, and
//                           a word with a color of its own is a kind named "word:..."
//   api.choose(choice)      draws with it at once
//   api.save()              promise, rejected when the WebUI did not keep it
// Prompt Studio Neo and TagComplete Neo ship this file too, byte for byte (tests/copies.test.mjs).

(function () {
    "use strict";

    if (window.phnColorMenu) return;

    // [dark theme, light theme]. A kind that is not listed keeps its default color. The tag colors depend on the tag
    // list and on its map in Settings, so a palette says only the contrast they have to reach.
    const PALETTES = {
        default: { label: "Default", colors: {} },
        contrast: {
            label: "High contrast",
            tagContrast: 7,
            colors: {
                bracket: ["#a8dcff", "#00427a"], number: ["#ffc9a0", "#7a2e00"], edit: ["#e0ccff", "#4a1a94"],
                keyword: ["#ffe98a", "#574000"], net: ["#c0ceff", "#1c3399"], netname: ["#f0d6ff", "#5f1290"],
                wildcard: ["#ffd75e", "#5f4300"], variant: ["#8df0da", "#004d3f"], comment: ["#c4cad3", "#454d59"],
                error: ["#ffaaa4", "#9b1010"], embedding: ["#c9d8ea", "#1f3f6e"],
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
        ["comment_hash", "Comment #", "# note"],
        ["comment_slash", "Comment //", "// note"],
        ["comment_block", "Comment /* */", "/* a */"],
        ["error", "Unmatched bracket", "(("],
        ["weight_up", "Weight above 1", "1.3"],
        ["weight_down", "Weight below 1", "0.7"],
    ];

    const E621 = { 0: "General", 1: "Artist", 2: "Contributor", 3: "Copyright", 4: "Character", 5: "Species", 6: "Invalid", 7: "Meta", 8: "Lore" };
    const DANBOORU = { 0: "General", 1: "Artist", 3: "Copyright", 4: "Character", 5: "Meta", 6: "Deprecated" };
    const CATEGORIES = {
        danbooru: DANBOORU,
        gelbooru: DANBOORU,
        e621: E621,
        // the e621 categories come after the ones of Danbooru, 7 numbers up
        danbooru_e621_merged: {
            ...DANBOORU, 6: "Invalid",
            ...Object.fromEntries(Object.entries(E621).map(([n, label]) => [+n + 7, label + " (e621)"])),
        },
        derpibooru: {
            0: "General", 1: "Official content", 3: "Species", 4: "Original character", 5: "Rating", 6: "Body type",
            7: "Character", 8: "Origin", 9: "Error", 10: "Spoiler", 11: "Fan content",
        },
    };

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
    width: 400px;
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

#phn-menu .phn-menu-bar {
    display: flex;
    gap: 8px;
    margin-bottom: 8px;
}

#phn-menu .phn-menu-bar[hidden] {
    display: none;
}

#phn-menu .phn-menu-button-plain {
    flex: none;
    padding: 5px 10px;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 6px;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
}

#phn-menu .phn-menu-side {
    flex: 1;
}

#phn-menu .phn-menu-side[aria-pressed="true"] {
    border-color: var(--body-text-color, CanvasText);
    background: var(--body-text-color, CanvasText);
    color: var(--background-fill-primary, Canvas);
    font-weight: 600;
}

#phn-menu .phn-menu-name {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    margin: 0;
    padding: 5px 8px;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 6px;
    background: var(--input-background-fill, Canvas);
    color: inherit;
    font: inherit;
}

#phn-menu .phn-menu-name.phn-menu-bad {
    border-color: #d33;
    outline: 1px solid #d33;
}

#phn-menu select {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    padding: 6px 8px;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 6px;
    background: var(--input-background-fill, Canvas);
    color: inherit;
    font: inherit;
}

#phn-menu .phn-menu-rows {
    max-height: min(60vh, 560px);
    margin: 8px 0;
    overflow-y: auto;
}

#phn-menu .phn-menu-title {
    margin: 8px 4px 2px;
    font-size: 13px;
    font-weight: 600;
}

#phn-menu .phn-menu-row {
    display: grid;
    grid-template-columns: 28px 1fr auto 96px 20px;
    align-items: center;
    gap: 10px;
    padding: 3px 4px;
    border-radius: 5px;
}

#phn-menu .phn-menu-row:hover {
    background: var(--background-fill-secondary, transparent);
}

#phn-menu .phn-menu-row label {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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

#phn-menu .phn-menu-value {
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    padding: 2px 6px;
    border: 1px solid var(--border-color-primary, #888);
    border-radius: 4px;
    background: var(--input-background-fill, Canvas);
    color: inherit;
    font: 13px var(--font-mono, monospace);
}

#phn-menu .phn-menu-value.phn-menu-bad {
    border-color: #d33;
    outline: 1px solid #d33;
}

/* on the box of the theme being edited, which may not be the one of the WebUI */
#phn-menu code {
    padding: 0 5px;
    border: 0;
    border-radius: 3px;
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

#phn-menu .phn-menu-changed .phn-menu-undo,
#phn-menu .phn-menu-drop {
    visibility: visible;
}

#phn-menu .phn-menu-add {
    display: flex;
    gap: 8px;
    margin: 4px;
}

#phn-menu .phn-menu-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 13px;
}

`;

    const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const isOpen = () => !!menu && !menu.hidden;

    let api = null, menu = null, opener = null, saveTimer = 0, saveFailed = false, shownTheme = null, shownRows = null;
    let editing = 0;   // the theme whose colors are in the menu: 0 = dark, 1 = light
    let message = "";
    const MAX_THEMES = 20, MAX_WORDS = 50;
    const BOXES = [["#1f2937", "#f3f4f6"], ["#ffffff", "#1f2937"]];   // background and text of the samples

    const isMine = (choice, name) => name.startsWith("my:") && Object.hasOwn(choice.themes, name);
    const paletteOf = (choice) => (Object.hasOwn(PALETTES, choice.palette) || isMine(choice, choice.palette) ? choice.palette : "default");

    // the colors picked by hand in the palette in use
    function picked(choice, create) {
        const name = paletteOf(choice);
        if (create && !choice.colors[name]) choice.colors[name] = {};
        return choice.colors[name] || {};
    }

    const wordsOf = (colors) => Object.keys(colors).filter((kind) => kind.startsWith("word:"));

    function change(edit) {
        const choice = api.choice();
        message = "";
        menu.querySelector(".phn-menu-reset").dataset.sure = "";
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
        const theme = editing;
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
        const choice = api.choice(), own = picked(choice), theme = editing, name = paletteOf(choice);
        shownTheme = api.theme();
        buildRows(wordsOf(own));
        paintThemes(choice);
        menu.querySelector("select").value = name;
        menu.querySelectorAll(".phn-menu-side").forEach((side, i) => side.setAttribute("aria-pressed", String(i === theme)));
        const reset = menu.querySelector(".phn-menu-reset");
        if (reset.dataset.name !== name) {
            reset.dataset.name = name;
            reset.dataset.sure = "";
        }
        reset.textContent = isMine(choice, name) ? (reset.dataset.sure ? "Click again to delete" : "Delete theme")
            : reset.dataset.sure ? "Click again: removes your words" : "Reset colors";
        reset.title = isMine(choice, name) ? "Delete this saved theme" : "Back to the first colors, dark and light, without your words";
        for (const row of menu.querySelectorAll(".phn-menu-row")) {
            const kind = row.dataset.kind, color = api.color(kind, theme);
            const input = row.querySelector('input[type="color"]'), sample = row.querySelector("code");
            const value = row.querySelector(".phn-menu-value");
            if (input.value !== color) input.value = color;
            // not while it is being typed in
            if (value !== document.activeElement) {
                value.value = color;
                value.classList.remove("phn-menu-bad");
            }
            row.classList.toggle("phn-menu-changed", !!(own[kind] && own[kind][theme]));
            const shade = kind.startsWith("weight_");
            sample.style.backgroundColor = BOXES[theme][0];
            sample.style.backgroundImage = shade ? "linear-gradient(" + color + "59," + color + "59)" : "none";   // 35%
            sample.style.color = shade ? BOXES[theme][1] : color;
        }
        menu.querySelector(".phn-menu-note").textContent = saveFailed
            ? "Not saved: these colors last until the page is reloaded"
            : message || (theme === shownTheme ? "Your prompt shows these colors" : "For the " + (theme ? "light" : "dark") + " WebUI theme");
    }

    // The saved themes come after the ready-made palettes.
    function paintThemes(choice) {
        const group = menu.querySelector("optgroup"), names = Object.keys(choice.themes).sort((a, b) => a.localeCompare(b));
        if (group.dataset.names === JSON.stringify(names)) return;
        group.dataset.names = JSON.stringify(names);
        group.hidden = !names.length;
        group.replaceChildren(...names.map((name) => new Option(name.slice(3), name)));
    }

    function askName(show) {
        const bar = menu.querySelector(".phn-menu-new"), field = bar.querySelector("input");
        bar.hidden = !show;
        field.value = "";
        field.classList.remove("phn-menu-bad");
        if (show) field.focus();
    }

    // The colors in the menu, under a name. A ready-made palette goes back to its first colors: what was picked
    // on it is in the saved theme now.
    function saveTheme() {
        const field = menu.querySelector(".phn-menu-name"), label = field.value.trim().replace(/\s+/g, " "), name = "my:" + label;
        const choice = api.choice(), from = paletteOf(choice);
        const problem = !label ? "Type a name for the theme"
            : Object.hasOwn(choice.themes, name) ? "There is a theme with this name"
            : Object.keys(choice.themes).length >= MAX_THEMES ? "There is room for " + MAX_THEMES + " themes: delete one first" : "";
        if (problem) {
            message = problem;
            field.classList.add("phn-menu-bad");
            field.focus();
            paint();
            return;
        }
        change((next) => {
            next.colors[name] = JSON.parse(JSON.stringify(picked(next)));
            next.themes[name] = isMine(next, from) ? next.themes[from] : from;
            if (!isMine(next, from)) delete next.colors[from];
            next.palette = name;
        });
        askName(false);
    }

    function resetOrDelete(button) {
        const choice = api.choice(), name = paletteOf(choice);
        // what was typed by hand does not go in one click
        if ((isMine(choice, name) || wordsOf(picked(choice)).length) && !button.dataset.sure) {
            button.dataset.sure = "1";
            paint();
            return;
        }
        change((next) => {
            delete next.colors[name];
            if (!isMine(next, name)) return;
            next.palette = next.themes[name];
            delete next.themes[name];
        });
    }

    // A word starts with the color of WORD_COLOR in promptHighlight.js, until one is picked.
    function addWord() {
        const field = menu.querySelector(".phn-menu-word"), word = field.value.replace(/[\s\x00-\x1f\x7f]+/g, " ").trim();
        const have = wordsOf(picked(api.choice()));
        message = !word ? "Type a word or a character"
            : have.some((kind) => kind.slice(5).toLowerCase() === word.toLowerCase()) ? "It is in the list already"
            : have.length >= MAX_WORDS ? "There is room for " + MAX_WORDS + " words: remove one first" : "";
        if (message) {
            field.classList.add("phn-menu-bad");
            field.focus();
            paint();
            return;
        }
        change((choice) => { picked(choice, true)["word:" + word] = [null, null]; });
        focusWord();
    }

    function dropWord(kind) {
        change((choice) => { delete picked(choice)[kind]; });
        focusWord();
    }

    // the rows were built again
    function focusWord() {
        const field = menu.querySelector(".phn-menu-word");
        field.focus({ preventScroll: true });
        field.scrollIntoView({ block: "nearest" });
    }

    // "#0b66b0", "0b66b0", "#06b", "rgb(11, 102, 176)" or "11, 102, 176" as "#rrggbb"; null for anything else
    function readColor(text) {
        const value = text.trim().toLowerCase();
        const hex = value.match(/^#?([\da-f]{3}|[\da-f]{6})$/);
        if (hex) return "#" + (hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join("") : hex[1]);
        const rgb = value.match(/^(?:rgb\()?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*\)?$/);
        if (!rgb || rgb.slice(1).some((v) => +v > 255)) return null;
        return "#" + rgb.slice(1).map((v) => (+v).toString(16).padStart(2, "0")).join("");
    }

    function rowHtml([kind, label, sample]) {
        const id = "phn-menu-" + kind.replace(/[^\w-]/g, "_");
        return '<div class="phn-menu-row" data-kind="' + kind + '"><input type="color" id="' + id + '"><label for="' + id + '">' +
            escapeHtml(label) + "</label><code>" + escapeHtml(sample) + '</code><input type="text" class="phn-menu-value" ' +
            'spellcheck="false" autocomplete="off" title="#0b66b0 or 11, 102, 176" aria-label="' + label + ', as # or RGB">' +
            '<button type="button" class="phn-menu-undo" ' +
            'title="Back to the color of the palette" aria-label="Reset ' + label + '">\u21ba</button></div>';
    }

    function wordHtml(kind, index) {
        const id = "phn-menu-word-" + index, word = escapeHtml(kind.slice(5));
        return '<div class="phn-menu-row" data-kind="' + escapeHtml(kind) + '"><input type="color" id="' + id + '"><label for="' + id +
            '" title="' + word + '"><code>' + word + '</code></label><span></span><input type="text" class="phn-menu-value" ' +
            'spellcheck="false" autocomplete="off" title="#0b66b0 or 11, 102, 176" aria-label="' + word + ', as # or RGB">' +
            '<button type="button" class="phn-menu-undo phn-menu-drop" title="Remove from the list" aria-label="Remove ' + word +
            '">\u00d7</button></div>';
    }

    // The words come from the palette in use, and the tag rows follow the tag list chosen in Settings.
    function buildRows(words) {
        const tags = api.tags(), key = JSON.stringify([words, tags && [tags.name, tags.categories]]);
        if (key === shownRows) return;
        shownRows = key;
        let html = ROWS.map(rowHtml).join("") + '<div class="phn-menu-title">My words</div>' + words.map(wordHtml).join("") +
            '<div class="phn-menu-add"><input type="text" class="phn-menu-name phn-menu-word" maxlength="40" autocomplete="off" ' +
            'spellcheck="false" placeholder="A word or a character, like ," aria-label="Word or character to color">' +
            '<button type="button" class="phn-menu-button-plain phn-menu-add-word">Add</button></div>';
        // the names come from the JSON in Settings
        if (tags && /^[\w .()-]{1,60}$/.test(tags.name)) {
            const labels = CATEGORIES[tags.name] || {};
            const order = tags.categories.filter((c) => /^-?\d{1,3}$/.test(c)).sort((a, b) => (a < 0) - (b < 0) || a - b);
            html += '<div class="phn-menu-title">Tags: ' + tags.name + "</div>" +
                order.map((c) => rowHtml(["tag:" + tags.name + ":" + c, c === "-1" ? "Other" : labels[c] || "Category " + c, "tag"])).join("") +
                rowHtml(["embedding", "Embeddings", "name"]);
        }
        menu.querySelector(".phn-menu-rows").innerHTML = html;
    }

    function build() {
        menu = document.createElement("div");
        menu.id = "phn-menu";
        menu.hidden = true;
        menu.setAttribute("role", "dialog");
        menu.setAttribute("aria-label", "Prompt colors");
        const plain = 'type="button" class="phn-menu-button-plain ';
        menu.innerHTML = '<div class="phn-menu-bar" role="group" aria-label="Colors for the theme">' +
            "<button " + plain + 'phn-menu-side">Dark</button><button ' + plain + 'phn-menu-side">Light</button></div>' +
            '<div class="phn-menu-bar"><select aria-label="Color theme">' +
            Object.keys(PALETTES).map((name) => '<option value="' + name + '">' + PALETTES[name].label + "</option>").join("") +
            '<optgroup label="My themes" hidden></optgroup></select><button ' + plain + 'phn-menu-save">Save as\u2026</button></div>' +
            '<div class="phn-menu-bar phn-menu-new" hidden><input type="text" class="phn-menu-name" maxlength="40" autocomplete="off" ' +
            'placeholder="Theme name" aria-label="Theme name"><button ' + plain + 'phn-menu-confirm">Save</button></div>' +
            '<div class="phn-menu-rows">' +
            '</div><div class="phn-menu-foot"><span class="phn-menu-note" role="status"></span>' +
            "<button " + plain + 'phn-menu-reset"></button></div>';
        document.body.appendChild(menu);

        menu.querySelector("select").addEventListener("change", (e) => change((choice) => { choice.palette = e.target.value; }));
        menu.querySelector(".phn-menu-reset").addEventListener("click", (e) => resetOrDelete(e.currentTarget));
        menu.querySelectorAll(".phn-menu-side").forEach((side, i) => side.addEventListener("click", () => {
            editing = i;
            paint();
        }));
        menu.querySelector(".phn-menu-save").addEventListener("click", () => askName(menu.querySelector(".phn-menu-new").hidden));
        menu.querySelector(".phn-menu-confirm").addEventListener("click", saveTheme);
        menu.querySelector(".phn-menu-name").addEventListener("keydown", (e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            saveTheme();
        });
        const rows = menu.querySelector(".phn-menu-rows");
        rows.addEventListener("input", (e) => {
            if (e.target.type === "color") setPicked(e.target.closest(".phn-menu-row").dataset.kind, e.target.value);
            else e.target.classList.remove("phn-menu-bad");
        });
        // Enter, or leaving the field
        rows.addEventListener("change", (e) => {
            if (!e.target.classList.contains("phn-menu-value")) return;
            const color = readColor(e.target.value);
            e.target.classList.toggle("phn-menu-bad", !color);
            if (!color) return;
            e.target.value = color;
            setPicked(e.target.closest(".phn-menu-row").dataset.kind, color);
        });
        rows.addEventListener("focusout", (e) => {
            if (e.target.classList.contains("phn-menu-value")) setTimeout(paint);
        });
        rows.addEventListener("click", (e) => {
            if (e.target.closest(".phn-menu-add-word")) addWord();
            if (!e.target.closest(".phn-menu-undo")) return;
            const kind = e.target.closest(".phn-menu-row").dataset.kind;
            if (kind.startsWith("word:")) dropWord(kind);
            else setPicked(kind, null);
        });
        rows.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" || !e.target.classList.contains("phn-menu-word")) return;
            e.preventDefault();
            addWord();
        });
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
        editing = api.theme();
        message = "";
        menu.querySelector(".phn-menu-reset").dataset.sure = "";
        askName(false);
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
            else if (shownTheme !== api.theme()) {
                editing = api.theme();
                paint();
            }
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
