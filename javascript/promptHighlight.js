// Prompt Highlight - colors the native prompt boxes while you type.
// A read-only layer sits behind each textarea, whose own text turns transparent. The layer
// never writes to the textarea nor fires input/change, so typing, undo, copy/paste and
// autocomplete keep working as before. Only colors change: bold, italic or padding would
// shift the glyphs away from the real text and caret.
//
// Prompt Studio Neo and TagComplete Neo ship this file, phnParser.js and phnColorMenu.js too, byte for byte
// (tests/copies.test.mjs). Only the first copy on the page runs, with the settings of HOSTS.

(function () {
    "use strict";

    if (window.promptHighlight) return;
    // for the suggestions of TagComplete Neo and Prompt Studio Neo
    window.promptHighlight = { tagColor: (category, theme) => categoryColor(category, theme) };

    const BOX_IDS = ["txt2img_prompt", "txt2img_neg_prompt", "img2img_prompt", "img2img_neg_prompt", "hires_prompt", "hires_neg_prompt"];
    // [dark theme, light theme]; the phn_colors setting and the color menu override any of them
    const COLORS = {
        bracket: ["#7cc4ff", "#0b66b0"],
        number: ["#ffab70", "#a84300"],
        edit: ["#c9a6ff", "#6b35b8"],
        keyword: ["#ffd866", "#7a5b00"],
        net: ["#8fa8ff", "#3450c8"],
        netname: ["#e0b8ff", "#8128b8"],
        wildcard: ["#e6b422", "#8a6300"],
        variant: ["#4fd1b5", "#00705c"],
        comment_hash: ["#949ca8", "#667080"],
        comment_slash: ["#949ca8", "#667080"],
        comment_block: ["#949ca8", "#667080"],
        error: ["#ff7b72", "#c62828"],
        weight_up: ["#ff6e5a", "#ff6e5a"],
        weight_down: ["#4696ff", "#4696ff"],
        embedding: ["#b0c4de", "#2b5797"],
    };
    // "comment" is the name of the three kinds of comment together, in the JSON and in the palettes
    const isComment = (kind) => kind.startsWith("comment_");
    // of a word of the user, until a color is picked for it
    const WORD_COLOR = ["#ff94d1", "#b0107a"];
    const COPIED_STYLES = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontKerning", "fontFeatureSettings",
        "lineHeight", "letterSpacing", "wordSpacing", "textTransform", "textIndent", "textAlign", "direction", "tabSize", "wordBreak",
        "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];

    // Here and not in a style.css, so that the copies are just the files in javascript/.
    const CSS_RULES = `
.phn-layer {
    position: absolute;
    z-index: 0;
    margin: 0;
    overflow: hidden;
    pointer-events: none;
}

.phn-layer .phn-content {
    box-sizing: border-box;
    width: 100%;
    margin: 0;
    border: 0;
    white-space: pre-wrap;
    overflow-wrap: break-word;
    pointer-events: none;
}

.phn-layer .phn-content span {
    margin: 0;
    padding: 0;
    border-radius: 2px;
}

/* The textarea's own text is transparent, but its placeholder has to stay visible. */
textarea.phn-on::placeholder {
    color: var(--input-placeholder-color, gray) !important;
    -webkit-text-fill-color: var(--input-placeholder-color, gray) !important;
}
`;

    // The first one that is turned on lends its settings. The page only gets the options of the
    // extensions that are installed and enabled. "old" is the colorizer script of the versions
    // from before this file, which paint the boxes on their own.
    const HOSTS = [
        { name: "Prompt Highlight", prefix: "phn_" },
        { name: "Prompt Studio Neo", prefix: "psn_colorizer_", old: "promptColorizer.js" },
        { name: "TagComplete Neo", prefix: "tac_colorizer_", old: "tacColorizer.js" },
    ];

    const attached = new Set();
    let colorsSource = null, colors = COLORS, choice = { palette: "default", colors: {}, themes: {} };
    let palette = "default", picked = {};
    let words = [], wordColors = [];   // the words of the user, and [dark, light] for each
    let colorMapSource = null, colorMap = null;
    const strongColors = new Map();
    let tagMap = null, tagMapSize = -1;
    let embeddingNames = null, embeddingSource = null, embeddingSize = -1;
    let groupColors = null, groupColorsAsked = false;
    let warned = false;
    let wasDark = null;

    // --- settings ------------------------------------------------------------
    const option = (name) => (typeof opts !== "undefined" && opts ? opts[name] : undefined);
    const isOld = (host) => host.old && document.querySelector('script[src*="' + host.old + '"]');
    const activeHosts = () => HOSTS.filter((host) => option(host.prefix + "enabled"));
    // of the extension in charge
    const setting = (name) => {
        const host = activeHosts()[0];
        return host && option(host.prefix + name);
    };

    function parseColors(source) {
        if (!source || !String(source).trim()) return null;
        try {
            return JSON.parse(source);
        } catch (e) {
            console.warn("[Prompt Highlight] The colors in Settings are not valid JSON, using the default ones:", e.message);
            return null;
        }
    }

    const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

    // What was chosen in the color menu, kept in an option that has no field in Settings.
    function readChoice() {
        const saved = parseColors(setting("palette"));
        const valid = isObject(saved) ? saved : {};
        const byPalette = isObject(valid.colors) ? valid.colors : {};
        // until v0.2.0 the three kinds of comment had one color
        for (const kinds of Object.values(byPalette)) {
            if (!isObject(kinds) || !kinds.comment) continue;
            for (const kind of Object.keys(COLORS).filter(isComment)) kinds[kind] = kinds[kind] || [].concat(kinds.comment);
            delete kinds.comment;
        }
        return {
            palette: String(valid.palette || "default"),
            colors: byPalette,
            themes: isObject(valid.themes) ? valid.themes : {},
        };
    }

    // From the strongest: picked in the menu, the palette of the menu, the JSON in Settings, the default.
    // The JSON belongs to the default palette, so that the other ones show as they are.
    function readColors() {
        const own = setting("colors"), wildcard = setting("wildcard_color");
        const source = [own, wildcard, setting("palette")].join("\n");
        if (source === colorsSource) return;
        colorsSource = source;
        choice = readChoice();
        const palettes = window.phnColorMenu.PALETTES;
        // a theme saved in the menu stands on one of the palettes
        const saved = Object.hasOwn(choice.themes, choice.palette);
        const ground = saved ? choice.themes[choice.palette] : choice.palette;
        palette = Object.hasOwn(palettes, ground) ? ground : "default";
        const base = palette === "default" ? { wildcard: parseColors(wildcard), ...parseColors(own) } : palettes[palette].colors;
        const mine = choice.colors[saved ? choice.palette : palette];
        picked = isObject(mine) ? mine : {};
        const at = (value, i) => {
            const color = Array.isArray(value) ? value[i] : value;
            return typeof color === "string" && CSS.supports("color", color) ? color : null;
        };
        colors = {};
        for (const kind of Object.keys(COLORS)) {
            const group = isComment(kind) ? base.comment : null;
            colors[kind] = COLORS[kind].map((color, i) => at(picked[kind], i) || at(base[kind], i) || at(group, i) || color);
        }
        const contrast = palettes[palette].tagContrast;
        words = Object.keys(picked).filter((kind) => /^word:./.test(kind)).map((kind) => kind.slice(5));
        wordColors = words.map((word) => WORD_COLOR.map((color, i) =>
            at(picked["word:" + word], i) || (contrast ? strengthen(color, i, contrast) : color)));
    }

    // Any CSS color as "#rrggbb"
    const pen = document.createElement("canvas").getContext("2d");
    function toHex(color) {
        pen.fillStyle = "#000";
        pen.fillStyle = color;
        const m = pen.fillStyle.match(/^rgba\((\d+), (\d+), (\d+)/);
        return m ? "#" + m.slice(1).map((v) => (+v).toString(16).padStart(2, "0")).join("") : pen.fillStyle;
    }

    const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    function luminance(hex) {
        const [r, g, b] = channels(hex).map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    // The color moved towards white (dark theme) or black (light theme) until it has that contrast with the box.
    function strengthen(color, theme, contrast) {
        const key = color + theme;
        if (strongColors.has(key)) return strongColors.get(key);
        const box = luminance(theme ? "#ffffff" : "#27272a"), end = theme ? 0 : 255;
        const start = channels(toHex(color));
        let hex = toHex(color);
        for (let step = 1; step <= 20; step++) {
            const own = luminance(hex);
            if ((Math.max(own, box) + 0.05) / (Math.min(own, box) + 0.05) >= contrast) break;
            hex = "#" + start.map((v) => Math.round(v + (end - v) * step / 20).toString(16).padStart(2, "0")).join("");
        }
        strongColors.set(key, hex);
        return hex;
    }

    // --- color menu ------------------------------------------------------------
    // The WebUI of an older version has no palette option, and no address to save it.
    const menuApi = {
        theme() {
            for (const state of attached) return state.theme;
            return document.body.classList.contains("dark") ? 0 : 1;
        },
        color(kind, theme) {
            if (kind.startsWith("word:")) return toHex(wordColors[words.indexOf(kind.slice(5))][theme]);
            return toHex(kind.startsWith("tag:") ? categoryColor(kind.split(":").pop(), theme) : colors[kind][theme]);
        },
        // the tag list in use and its categories, or null without TagComplete Neo and Prompt Studio Neo
        tags() {
            const list = tagList();
            return list && { name: list.name, categories: Object.keys(list.map) };
        },
        choice: () => JSON.parse(JSON.stringify(choice)),
        choose(next) {
            opts[activeHosts()[0].prefix + "palette"] = JSON.stringify(next);
            readColors();
            renderAll();
        },
        save() {
            const name = activeHosts()[0].prefix + "palette";
            return fetch("./prompt-highlight/" + name, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: opts[name],
                keepalive: true,
            }).then((r) => {
                if (!r.ok) throw new Error("HTTP " + r.status);
            });
        },
    };

    // 0 = dark, 1 = light, from the text color of the box. The page background cannot tell: Gradio
    // paints it after the system preference, even with the other theme chosen in the WebUI.
    function themeOf(textColor) {
        const m = textColor.match(/^rgba?\(([^)]+)\)/);
        if (!m) return document.body.classList.contains("dark") ? 0 : 1;
        const [r, g, b] = m[1].split(/[\s,/]+/).map(Number);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? 1 : 0;
    }

    // --- tag categories, from TagComplete Neo or Prompt Studio Neo -------------
    // The tag list is loaded on the first use of the autocomplete, so its size is checked at every pass.
    function refreshTagMap() {
        const list = typeof allTags !== "undefined" && Array.isArray(allTags) ? allTags : [];
        const extra = typeof extras !== "undefined" && Array.isArray(extras) ? extras : [];
        const size = list.length + extra.length;
        if (size === tagMapSize) return false;
        tagMapSize = size;
        tagMap = new Map();
        for (const source of [list, extra]) {
            for (const tag of source) {
                if (tag && tag[0] != null && /^-?\d+$/.test(String(tag[1]))) tagMap.set(String(tag[0]).trim().toLowerCase(), String(tag[1]));
            }
        }
        return true;
    }

    function refreshEmbeddings() {
        const list = typeof embeddings !== "undefined" && Array.isArray(embeddings) ? embeddings : null;
        if (list === embeddingSource && (!list || list.length === embeddingSize)) return false;
        embeddingSource = list;
        embeddingSize = list ? list.length : -1;
        embeddingNames = new Set((list || []).map((e) => String(Array.isArray(e) ? e[0] : e).trim().toLowerCase()));
        return true;
    }

    // Prompt Studio Neo also has a color per tag group.
    function askGroupColors() {
        if (groupColorsAsked || option("psn_colorizer_enabled") === undefined) return;
        groupColorsAsked = true;
        fetch("./prompt-studio-neo/paio-colors")
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
                if (data && typeof data === "object") {
                    groupColors = data;
                    renderAll();
                }
            })
            .catch(() => {});
    }

    // The colors for the tag file in use: { name, map }. A variant takes those of its list: e621_sfw has the
    // categories of e621.
    function tagList() {
        const source = option("tac_colormap");
        if (source !== colorMapSource) {
            colorMapSource = source;
            const parsed = parseColors(source);
            colorMap = isObject(parsed) ? parsed : null;
        }
        if (!colorMap) return null;
        const file = String(option("tac_tagFile") || "danbooru").split(".")[0];
        const name = Object.keys(colorMap).filter((key) => file === key || file.startsWith(key + "_"))
            .sort((a, b) => b.length - a.length)[0] || "danbooru";
        return isObject(colorMap[name]) ? { name, map: colorMap[name] } : null;
    }

    function categoryColor(category, theme) {
        const list = tagList();
        if (!list) return null;
        const known = list.map[category] ? category : "-1";
        const base = list.map[known] && list.map[known][theme];
        // the menu belongs to the colors of the prompt: with them off, the suggestions keep the map
        if (!base || !activeHosts().length) return base || null;
        const own = picked["tag:" + list.name + ":" + known];
        if (own && own[theme]) return own[theme];
        const contrast = window.phnColorMenu.PALETTES[palette].tagContrast;
        return contrast ? strengthen(base, theme, contrast) : base;
    }

    function tagColor(phrase, theme) {
        const plain = phrase.trim().toLowerCase();
        if (!plain) return null;
        const name = plain.replace(/\s+/g, "_");
        const group = groupColors && (groupColors[name] || groupColors[plain]);
        if (group) return group[theme];
        if (embeddingNames && embeddingNames.has(name)) return colors.embedding[theme];
        if (!tagMap || !tagMap.size) return null;
        if (tagMap.has(name)) return categoryColor(tagMap.get(name), theme);
        // "@artist" (Anima); a few tags really start with @, so the full name goes first
        if (name[0] === "@" && setting("anima_at") !== "Off" && tagMap.has(name.slice(1))) return categoryColor(tagMap.get(name.slice(1)), theme);
        return null;
    }

    // Extensions that hand the model a JSON layout with its # colors, told by an option of theirs, or by their
    // accordion: Ming-Image has no option on reForge. Gradio's config lists it before it is mounted.
    const LAYOUT_OWNERS = {
        moss: { option: "moss_image_regional_lora", label: "MOSS-Image" },
        ming: { option: "ming_img2img_reference", label: "Ming-Image" },
    };
    let accordions = null;
    function keptLayouts() {
        if (!accordions) {
            const all = (window.gradio_config && window.gradio_config.components) || [];
            accordions = new Set(all.filter((c) => c.type === "accordion" && c.props).map((c) => c.props.label));
        }
        return Object.keys(LAYOUT_OWNERS).filter((name) =>
            option(LAYOUT_OWNERS[name].option) !== undefined || accordions.has(LAYOUT_OWNERS[name].label));
    }

    // A hex color is drawn on itself, with black or white text.
    function hexStyle(hex) {
        const digits = hex.length === 4 ? [...hex.slice(1)].map((d) => d + d).join("") : hex.slice(1, 7);
        const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16));
        const text = 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#000" : "#fff";
        return "color:" + text + ";background-color:#" + digits + ";";
    }

    // --- drawing ---------------------------------------------------------------
    const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    function toHtml(text, theme) {
        const syntax = setting("syntax") !== false;
        const weights = setting("weights") !== false;
        const tags = setting("tags") !== false;
        const emphasis = option("emphasis") !== "None";
        const tokens = window.phnParser.parse(text, { comments: option("enable_prompt_comments") !== false, layouts: keptLayouts(), emphasis });
        const phraseColors = new Map();
        const shades = [toHex(colors.weight_up[theme]), toHex(colors.weight_down[theme])];
        const parts = [];
        const add = (start, end, style) => {
            if (start >= end) return;
            const last = parts[parts.length - 1];
            if (last && last.style === style) last.text += text.slice(start, end);
            else parts.push({ style, text: text.slice(start, end) });
        };
        const found = window.phnParser.findWords(text, words);
        let next = 0;
        for (const token of tokens) {
            let style = "", shade = "";
            if (token.kind === "text") {
                if (tags && token.phrase) {
                    if (!phraseColors.has(token.phrase)) phraseColors.set(token.phrase, tagColor(token.phrase.value, theme));
                    const color = phraseColors.get(token.phrase);
                    if (color) style = "color:" + color + ";";
                }
            } else if (syntax && token.kind === "hex") {
                style = hexStyle(text.slice(token.start, token.end));
            } else if (syntax && colors[token.kind] && (emphasis || token.kind !== "bracket")) {
                style = "color:" + colors[token.kind][theme] + ";";
                if (token.kind === "error") style += "text-decoration:underline wavy;";
            }
            const change = token.weight - 1;
            if (weights && !isComment(token.kind) && !(syntax && token.kind === "hex") && Math.abs(change) > 0.001) {
                const alpha = Math.min(0.1 + Math.abs(change) * 0.4, 0.45).toFixed(2);
                shade = "background-color:" + shades[change > 0 ? 0 : 1] + Math.round(alpha * 255).toString(16).padStart(2, "0") + ";";
            }
            // a word of the user goes over any other color, but a comment, a hex color and an error stay as they are
            let from = token.start;
            while (next < found.length && found[next].end <= from) next++;
            if (!isComment(token.kind) && !(syntax && (token.kind === "hex" || token.kind === "error"))) {
                for (let k = next; k < found.length && found[k].start < token.end; k++) {
                    const start = Math.max(found[k].start, token.start), end = Math.min(found[k].end, token.end);
                    add(from, start, style + shade);
                    add(start, end, "color:" + wordColors[found[k].index][theme] + ";" + shade);
                    from = end;
                }
            }
            add(from, token.end, style + shade);
        }
        return parts.map((p) => (p.style ? '<span style="' + p.style.replace(/"/g, "&quot;") + '">' + escapeHtml(p.text) + "</span>" : escapeHtml(p.text))).join("");
    }

    function attach(textarea) {
        const host = textarea.parentElement;
        const style = getComputedStyle(textarea);
        const baseColor = style.webkitTextFillColor || style.color;
        const theme = themeOf(baseColor);
        const hostWasStatic = getComputedStyle(host).position === "static";
        if (hostWasStatic) host.style.position = "relative";

        const layer = document.createElement("div");
        layer.className = "phn-layer";
        const content = document.createElement("div");
        content.className = "phn-content";
        content.style.color = baseColor;
        layer.setAttribute("aria-hidden", "true");
        layer.appendChild(content);
        host.appendChild(layer);

        // Sizes come from the fractional layout box: clientWidth rounds to whole pixels, and with
        // display scaling a word could wrap in the textarea but not in the layer.
        function place() {
            const cs = getComputedStyle(textarea);
            const px = (v) => parseFloat(v) || 0;
            const left = px(cs.borderLeftWidth), right = px(cs.borderRightWidth), top = px(cs.borderTopWidth), bottom = px(cs.borderBottomWidth);
            let w = parseFloat(cs.width), h = parseFloat(cs.height);
            if (!(w > 0) || !(h > 0)) return;
            if (cs.boxSizing !== "border-box") {
                w += px(cs.paddingLeft) + px(cs.paddingRight) + left + right;
                h += px(cs.paddingTop) + px(cs.paddingBottom) + top + bottom;
            }
            let barX = textarea.offsetWidth - textarea.clientWidth - left - right;
            let barY = textarea.offsetHeight - textarea.clientHeight - top - bottom;
            if (barX < 1) barX = 0;
            if (barY < 1) barY = 0;
            const box = textarea.getBoundingClientRect(), hostBox = host.getBoundingClientRect();
            const zoom = box.width ? box.width / w : 1;
            const hostStyle = getComputedStyle(host);
            layer.style.top = (box.top - hostBox.top) / zoom - px(hostStyle.borderTopWidth) + top + "px";
            layer.style.left = (box.left - hostBox.left) / zoom - px(hostStyle.borderLeftWidth) + left + "px";
            layer.style.width = w - left - right - barX + "px";
            layer.style.height = h - top - bottom - barY + "px";
        }

        function scroll() {
            content.style.transform = "translate(" + -textarea.scrollLeft + "px," + -textarea.scrollTop + "px)";
        }

        const state = { textarea, layer, theme, value: null, disabled: null, frame: 0 };
        state.render = () => {
            const cs = getComputedStyle(textarea);
            for (const name of COPIED_STYLES) content.style[name] = cs[name];
            place();
            state.value = textarea.value;
            state.disabled = textarea.disabled;
            content.innerHTML = toHtml(state.value, theme);
            // Forge disables the negative prompt at CFG 1; its dimming is on the text hidden below
            content.style.opacity = state.disabled ? "0.5" : "1";
            scroll();
        };
        state.schedule = () => {
            if (state.frame) return;
            state.frame = requestAnimationFrame(() => {
                state.frame = 0;
                if (textarea._phn === state) state.render();
            });
        };
        const resize = new ResizeObserver(() => { place(); scroll(); });
        state.detach = () => {
            textarea.removeEventListener("input", state.schedule);
            textarea.removeEventListener("scroll", scroll);
            resize.disconnect();
            cancelAnimationFrame(state.frame);
            layer.remove();
            for (const name of ["color", "-webkit-text-fill-color", "caret-color", "background"]) textarea.style.removeProperty(name);
            textarea.classList.remove("phn-on");
            if (hostWasStatic) host.style.removeProperty("position");
            delete textarea._phn;
            attached.delete(state);
        };

        state.render();
        textarea.addEventListener("input", state.schedule);
        textarea.addEventListener("scroll", scroll);
        resize.observe(textarea);
        textarea.style.setProperty("color", "transparent", "important");
        textarea.style.setProperty("-webkit-text-fill-color", "transparent", "important");
        textarea.style.setProperty("caret-color", baseColor, "important");
        textarea.style.setProperty("background", "transparent", "important");
        textarea.classList.add("phn-on");
        textarea._phn = state;
        attached.add(state);
    }

    const renderAll = () => attached.forEach((state) => state.render());
    const detachAll = () => [...attached].forEach((state) => state.detach());

    // Runs all the time: Gradio 6 mounts some boxes only when their tab opens, Gradio may replace a
    // textarea, and values also change without an input event.
    function scan() {
        const hosts = activeHosts();
        // two layers on one box would leave its caret transparent
        const old = hosts.find(isOld);
        if (!hosts.length || old) {
            if (attached.size) detachAll();
            window.phnColorMenu.unmount();
            if (old && hosts.length > 1 && !warned) {
                warned = true;
                console.warn("[Prompt Highlight] The Live Tag Colorizer of " + old.name + " is on, so nothing is colored here. " +
                    "Update " + old.name + ", or turn its colorizer off in Settings.");
            }
            return;
        }
        const dark = document.body.classList.contains("dark");
        if (dark !== wasDark) detachAll();   // theme switched: the text color has to be read again
        wasDark = dark;
        readColors();
        if (setting("palette") !== undefined) window.phnColorMenu.mount(menuApi);
        else window.phnColorMenu.unmount();
        askGroupColors();
        const tagsChanged = refreshTagMap();
        const embeddingsChanged = refreshEmbeddings();
        for (const state of [...attached]) {
            // also when something else reset the styles that hide the textarea's own text
            const hidden = state.textarea.style.getPropertyValue("-webkit-text-fill-color") === "transparent";
            if (!state.textarea.isConnected || !state.layer.isConnected || !hidden) state.detach();
        }
        for (const id of BOX_IDS) {
            const box = document.getElementById(id);
            const textarea = box && box.querySelector("textarea");
            if (!textarea) continue;
            const state = textarea._phn;
            if (state) {
                if (tagsChanged || embeddingsChanged || state.value !== textarea.value || state.disabled !== textarea.disabled) state.schedule();
            } else if (textarea.offsetParent !== null && !textarea._psnTc && !textarea._tacTc) {
                try {
                    attach(textarea);
                } catch (e) {
                    console.error("[Prompt Highlight] Could not color " + id + ":", e);
                }
            }
        }
    }

    const css = document.createElement("style");
    css.textContent = CSS_RULES;
    document.head.appendChild(css);

    onUiLoaded(() => {
        scan();
        setInterval(scan, 500);
    });
    onOptionsChanged(() => {
        scan();
        renderAll();
    });
})();
