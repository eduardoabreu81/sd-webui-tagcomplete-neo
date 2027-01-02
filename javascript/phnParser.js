// Prompt Highlight - prompt parser.
// Splits a prompt into tokens, following what Forge Neo itself does with the text:
// comments (modules/processing_scripts/comments.py), extra networks (modules/extra_networks.py),
// weights (backend/text_processing/parsing.py) and prompt editing (modules/prompt_parser.py).
// No DOM access here, so the file also runs in Node (see tests/).

(function () {
    "use strict";

    const RE_NET = /<(\w+):([^<>\n]*)>/y;
    // Names carry single underscores (__hair_style__), so only a double one ends the wildcard.
    const RE_WILDCARD = /__(?![\s_])(?:[^_\n]|_(?!_))*__/y;
    const RE_WEIGHT = /:\s*([+-]?[.\d]+)\s*(?=\))/y;
    const RE_STEP = /:\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*(?=\])/y;
    const RE_KEYWORD = /\b(?:BREAK|AND)\b/y;
    const RE_VARIANT_WEIGHT = /\s*\d*\.?\d+::/y;
    const RE_VARIANT_COUNT = /[\d-]+\$\$/y;
    const RE_HEX = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3})(?!\w)/iy;
    const CLOSER = { "(": ")", "[": "]", "{": "}" };
    const OPENER = { ")": "(", "]": "[", "}": "{" };

    function matchAt(re, text, pos) {
        re.lastIndex = pos;
        return re.exec(text);
    }

    // Forge removes /* */ first and only then cuts each line at # or //.
    // The mask says which one took each character: an index of COMMENTS, or 0 for what is not in a comment.
    const COMMENTS = [null, "comment_hash", "comment_slash", "comment_block"];
    function commentMask(text) {
        const mask = new Uint8Array(text.length);
        const block = /\/\*[\s\S]*?\*\//g;
        let m;
        while ((m = block.exec(text))) mask.fill(3, m.index, m.index + m[0].length);
        let inLine = 0;
        for (let i = 0; i < text.length; i++) {
            if (mask[i]) continue;
            if (text[i] === "\n") inLine = 0;
            else if (!inLine && text[i] === "#") inLine = 1;
            else if (!inLine && text[i] === "/" && text[i + 1] === "/" && !mask[i + 1]) inLine = 2;
            mask[i] = inLine;
        }
        return mask;
    }

    const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
    const LAYOUTS = {
        moss: (v) => isObject(v.summary) && Array.isArray(v.items),
        ming: (v) => Array.isArray(v.layers) && v.layers.every(isObject) && (v.canvas_settings === undefined || isObject(v.canvas_settings)),
    };

    // Forge cuts at every #, with or without a space after it, so "#D23A2F" is lost too. The MOSS-Image and
    // Ming-Image extensions give the model a JSON layout as it was written, # colors included.
    // names: the layouts whose extension is installed.
    function isKeptLayout(text, names) {
        if (!names || !names.length || !text.includes("{")) return false;
        const plain = text.replace(/<\w+:[^>]+>/g, "").trimStart();
        if (plain[0] !== "{") return false;
        let depth = 0, quoted = false;
        for (let i = 0; i < plain.length; i++) {
            const c = plain[i];
            if (quoted) {
                if (c === "\\") i++;
                else if (c === '"') quoted = false;
            } else if (c === '"') {
                quoted = true;
            } else if (c === "{") {
                depth++;
            } else if (c === "}" && --depth === 0) {
                try {
                    const value = JSON.parse(plain.slice(0, i + 1));
                    return names.some((name) => LAYOUTS[name](value));
                } catch (e) {
                    return false;
                }
            }
        }
        return false;
    }

    // Returns [{ start, end, kind, weight, phrase? }], covering the whole text in order.
    // kind: text | separator | bracket | number | edit | keyword | net | netname |
    //       wildcard | variant | comment_hash | comment_slash | comment_block | hex | error
    function parse(text, options) {
        const comments = (!options || options.comments !== false) && !isKeptLayout(text, options && options.layouts);
        const emphasis = !options || options.emphasis !== false;
        const mask = comments ? commentMask(text) : new Uint8Array(text.length);
        const tokens = [];
        const stack = [];
        let phrase = null;

        const push = (start, end, kind) => {
            const token = { start, end, kind, weight: 1 };
            tokens.push(token);
            return token;
        };
        // A tag may be cut by escapes, as in "miku \(vocaloid\)": its pieces share one phrase.
        const addText = (start, end, value) => {
            if (!phrase) phrase = { value: "" };
            phrase.value += value;
            const last = tokens[tokens.length - 1];
            if (last && last.kind === "text" && last.phrase === phrase && last.end === start) last.end = end;
            else push(start, end, "text").phrase = phrase;
        };
        const scale = (group, factor) => {
            if (!emphasis || !Number.isFinite(factor)) return;
            for (let k = group.index; k < tokens.length; k++) tokens[k].weight *= factor;
        };

        let i = 0;
        while (i < text.length) {
            if (mask[i]) {
                let j = i;
                while (j < text.length && mask[j] === mask[i]) j++;
                push(i, j, COMMENTS[mask[i]]);
                i = j;
                continue;
            }
            const c = text[i];
            const top = stack[stack.length - 1];
            let m;

            if (c === "\\" && i + 1 < text.length && !mask[i + 1]) {
                addText(i, i + 2, text[i + 1]);
                i += 2;
            } else if (c === "<" && (m = matchAt(RE_NET, text, i)) && !mask[i + m[0].length - 1]) {
                phrase = null;
                const nameStart = i + 2 + m[1].length;
                const colon = m[2].indexOf(":");
                const nameEnd = colon < 0 ? nameStart + m[2].length : nameStart + colon;
                const end = i + m[0].length;
                push(i, nameStart, "net");
                if (nameEnd > nameStart) push(nameStart, nameEnd, "netname");
                if (colon >= 0) {
                    push(nameEnd, nameEnd + 1, "net");
                    if (end - 1 > nameEnd + 1) push(nameEnd + 1, end - 1, "number");
                }
                push(end - 1, end, "net");
                i = end;
            } else if (c === "_" && (m = matchAt(RE_WILDCARD, text, i))) {
                phrase = null;
                push(i, i + m[0].length, "wildcard");
                i += m[0].length;
            } else if (CLOSER[c]) {
                phrase = null;
                const token = push(i, i + 1, c === "{" ? "variant" : "bracket");
                stack.push({ open: c, index: tokens.length - 1, token, marks: [] });
                i++;
                if (c === "{" && (m = matchAt(RE_VARIANT_COUNT, text, i))) {
                    push(i, i + m[0].length, "variant");
                    i += m[0].length;
                }
            } else if (OPENER[c]) {
                phrase = null;
                const token = push(i, i + 1, c === "}" ? "variant" : "bracket");
                i++;
                let k = stack.length - 1;
                while (k >= 0 && stack[k].open !== OPENER[c]) k--;
                if (k < 0) {
                    token.kind = "error";
                    continue;
                }
                // whatever was opened inside this pair and never closed
                for (const open of stack.splice(k + 1)) open.token.kind = "error";
                const group = stack.pop();
                if (c === ")") {
                    scale(group, group.weight === undefined ? 1.1 : group.weight);
                } else if (c === "]") {
                    if (group.step || group.alternate) {
                        group.token.kind = token.kind = "edit";
                        for (const mark of group.marks) mark.kind = "edit";
                    } else {
                        scale(group, 1 / 1.1);
                    }
                }
            } else if (c === ":" && top && top.open === "(" && (m = matchAt(RE_WEIGHT, text, i))) {
                phrase = null;
                push(i, i + 1, "bracket");
                push(i + 1, i + m[0].length, "number");
                top.weight = parseFloat(m[1]);
                i += m[0].length;
            } else if (c === ":" && top && top.open === "[") {
                phrase = null;
                top.marks.push(push(i, i + 1, "separator"));
                if ((m = matchAt(RE_STEP, text, i))) {
                    push(i + 1, i + m[0].length, "number");
                    top.step = true;
                    i += m[0].length;
                } else {
                    i++;
                }
            } else if (c === "|") {
                phrase = null;
                const token = push(i, i + 1, top && top.open === "{" ? "variant" : "separator");
                if (top && top.open === "[") {
                    top.alternate = true;
                    top.marks.push(token);
                }
                i++;
            } else if (top && top.open === "{" && /[\s\d.]/.test(c) && (m = matchAt(RE_VARIANT_WEIGHT, text, i))) {
                phrase = null;
                push(i, i + m[0].length - 2, "number");
                push(i + m[0].length - 2, i + m[0].length, "variant");
                i += m[0].length;
            } else if (c === "," || c === "\n") {
                phrase = null;
                push(i, i + 1, "separator");
                i++;
            } else if ((c === "B" || c === "A") && (m = matchAt(RE_KEYWORD, text, i))) {
                phrase = null;
                push(i, i + m[0].length, "keyword");
                i += m[0].length;
                phrase = null;
            } else if (c === "#" && (m = matchAt(RE_HEX, text, i))) {
                phrase = null;
                push(i, i + m[0].length, "hex");
                i += m[0].length;
            } else {
                addText(i, i + 1, c);
                i++;
            }
        }
        // Forge applies an unclosed weight up to the end of the prompt.
        while (stack.length) {
            const group = stack.pop();
            group.token.kind = "error";
            if (group.open === "(") scale(group, 1.1);
            else if (group.open === "[") scale(group, 1 / 1.1);
        }
        return tokens;
    }

    // Where the words chosen by the user are: [{ start, end, index }], index in the list. A word is found whole, in
    // any case, and the longest one wins. "long hair" also finds "long_hair", and "(" finds "\(" too.
    let finder = null, finderKey = "";
    function findWords(text, words) {
        if (!words.length) return [];
        const key = JSON.stringify(words);
        if (key !== finderKey) {
            finderKey = key;
            const inWord = /[\p{L}\p{M}\p{N}_]/u;
            const source = words.map((word, index) => ({ chars: [...word], index }))
                .sort((a, b) => b.chars.length - a.chars.length)
                .map(({ chars, index }) => {
                    const body = chars.map((c, i) => {
                        if ((c === " " || c === "_") && /[^\s_]/.test(chars[i - 1] || " ") && /[^\s_]/.test(chars[i + 1] || " ")) return "[ _]";
                        return (/[()[\]{}]/.test(c) ? "\\\\?" : "") + c.replace(/[\\^$.*+?()[\]{}|/]/, "\\$&");
                    }).join("");
                    return (inWord.test(chars[0]) ? "(?<![\\p{L}\\p{M}\\p{N}_])" : "") + "(?<w" + index + ">" + body + ")" +
                        (inWord.test(chars[chars.length - 1]) ? "(?![\\p{L}\\p{M}\\p{N}_])" : "");
                }).join("|");
            finder = new RegExp(source, "giu");
        }
        return Array.from(text.matchAll(finder), (m) => ({
            start: m.index,
            end: m.index + m[0].length,
            index: words.findIndex((_, i) => m.groups["w" + i] !== undefined),
        }));
    }

    const root = typeof window !== "undefined" ? window : globalThis;
    if (!root.phnParser) root.phnParser = { parse, findWords };   // first copy wins, as in promptHighlight.js
})();
