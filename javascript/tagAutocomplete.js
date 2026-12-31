const styleColors = {
    "--results-neutral-text": ["#e0e0e0","black"],
    "--results-bg": ["#0b0f19", "#ffffff"],
    "--results-border-color": ["#4b5563", "#e5e7eb"],
    "--results-border-width": ["1px", "1.5px"],
    "--results-bg-odd": ["#111827", "#f9fafb"],
    "--results-hover": ["#1f2937", "#f5f6f8"],
    "--results-selected": ["#374151", "#e5e7eb"],
    "--meta-text-color": ["#6b6f7b", "#a2a9b4"],
    "--embedding-v1-color": ["lightsteelblue", "#2b5797"],
    "--embedding-v2-color": ["skyblue", "#2d89ef"],
    "--lora-color": ["#597ef7", "#2040c8"],
    "--live-translation-rt": ["whitesmoke", "#222"],
    "--live-translation-color-1": ["lightskyblue", "#2d89ef"],
    "--live-translation-color-2": ["palegoldenrod", "#eb5700"],
    "--live-translation-color-3": ["darkseagreen", "darkgreen"],
}
const browserVars = {
    "--results-overflow-y": {
        "firefox": "scroll",
        "other": "auto"
    }
}
// Style for new elements. Gets appended to the Gradio root.
const autocompleteCSS = `
    #quicksettings [id^=setting_tac] {
        background-color: transparent;
        min-width: fit-content;
    }
    .autocompleteParent {
        display: flex;
        position: absolute;
        z-index: 999;
        max-width: calc(100% - 1.5rem);
        flex-wrap: wrap;
        gap: 10px;
    }
    .autocompleteResults {
        background-color: var(--results-bg) !important;
        border: var(--results-border-width) solid var(--results-border-color) !important;
        color: var(--results-neutral-text) !important;
        border-radius: 12px !important;
        height: fit-content;
        flex-basis: fit-content;
        flex-shrink: 0;
        overflow-y: var(--results-overflow-y);
        overflow-x: hidden;
        word-break: break-word;
        margin-top: 10px; /* Margin to create space below the cursor */
    }
    .sideInfo {
        display: none;
        position: relative;
        height: 18rem;
        max-width: 16rem;
    }
    .sideInfo > img {
        object-fit: cover;
        height: 100%;
        width: 100%;
    }
    .autocompleteResultsList > li:nth-child(odd) {
        background-color: var(--results-bg-odd);
    }
    .autocompleteResultsList > li {
        list-style-type: none;
        padding: 10px;
        cursor: pointer;
    }
    .autocompleteResultsList > li:hover {
        background-color: var(--results-hover);
    }
    .autocompleteResultsList > li.selected {
        background-color: var(--results-selected);
    }
    .resultsFlexContainer {
        display: flex;
    }
    .acListItem {
        white-space: break-spaces;
        min-width: 100px;
    }
    .acMetaText {
        position: relative;
        flex-grow: 1;
        text-align: end;
        padding: 0 0 0 15px;
        white-space: nowrap;
        color: var(--meta-text-color);
    }
    .acMetaText.biased::before {
        content: "✨";
        margin-right: 2px;
    }
    .acMetaText span.used::after {
        content: "🔁";
        margin-right: 2px;
    }
    .autocompleteResultsList > li.acUsedTag .acListItem {
        opacity: 0.5;
    }
    .acWikiLink {
        padding: 0.5rem;
        margin: -0.5rem 0 -0.5rem -0.5rem;
    }
    .acWikiLink:hover {
        text-decoration: underline;
    }
    .acListItem.acEmbeddingV1 {
        color: var(--embedding-v1-color);
    }
    .acListItem.acEmbeddingV2 {
        color: var(--embedding-v2-color);
    }
    .acListItem.acLora {
        color: var(--lora-color);
    }
    .acRuby {
        padding: var(--input-padding);
        color: #888;
        font-size: 0.8rem;
        user-select: none;
    }
    .acRuby > ruby {
        display: inline-flex;
        flex-direction: column-reverse;
        margin-top: 0.5rem;
        vertical-align: bottom;
        cursor: pointer;
    }
    .acRuby > ruby::hover {
        text-decoration: underline;
        text-shadow: 0 0 10px var(--live-translation-color-1);
    }
    .acRuby > :nth-child(3n+1) {
        color: var(--live-translation-color-1);
    }
    .acRuby > :nth-child(3n+2) {
        color: var(--live-translation-color-2);
    }
    .acRuby > :nth-child(3n+3) {
        color: var(--live-translation-color-3);
    }
    .acRuby > ruby > rt {
        line-height: 1rem;
        padding: 0px 5px 0px 0px;
        text-align: left;
        font-size: 1rem;
        color: var(--live-translation-rt);
    }
    .acListItem .acPathPart:nth-child(3n+1) {
        color: var(--live-translation-color-1);
    }
    .acListItem .acPathPart:nth-child(3n+2) {
        color: var(--live-translation-color-2);
    }
    .acListItem .acPathPart:nth-child(3n+3) {
        color: var(--live-translation-color-3);
    }
`;

let tagIndex = new Map();
let tagsLoaded = false;

// Adds the index keys of `text` (lowercase): the 3 characters at every place where the normal
// search's `(^|[^a-zA-Z])word` can start a match, that is the start of the text and after any
// character that is not a Latin letter. So "uni" finds "school_uniform", "kan" finds ANIMA's
// "@kantoku" and "art" finds "style_(artist)", as in the full scan.
function addTagIndexKeys(text, keys) {
    for (let i = 0; i + 3 <= text.length; i++) {
        const prev = i > 0 ? text.charCodeAt(i - 1) : 0;
        const prevIsLetter = (prev >= 97 && prev <= 122) || (prev >= 65 && prev <= 90);
        if (!prevIsLetter) keys.add(text.substring(i, i + 3));
    }
}

async function buildTagIndex() {
    tagIndex.clear();
    const CHUNK_SIZE = 5000;
    const total = allTags.length;

    for (let i = 0; i < total; i += CHUNK_SIZE) {
        const end = Math.min(i + CHUNK_SIZE, total);
        for (let j = i; j < end; j++) {
            const tag = allTags[j];
            const name = tag[0].trim();
            const lower = name.toLowerCase();
            tag._lower = lower;
            tag._aliasLower = tag[3] ? tag[3].toLowerCase() : null;

            // Index the name, the aliases and their translations, since the search filters
            // check all of them against the same regex
            const keys = new Set();
            addTagIndexKeys(lower, keys);
            if (tag._aliasLower) addTagIndexKeys(tag._aliasLower, keys);
            const translated = [tag[0], ...(tag[3] ? tag[3].split(",") : [])]
                .map(t => translations.get(t))
                .filter(Boolean);
            translated.forEach(t => addTagIndexKeys(t.toLowerCase(), keys));
            keys.forEach(key => {
                if (!tagIndex.has(key)) {
                    tagIndex.set(key, []);
                }
                tagIndex.get(key).push(tag);
            });
        }
        // Yield to the browser so input events don't starve
        if (end < total) {
            await new Promise(r => setTimeout(r, 0));
        }
    }
}

async function loadTags(c) {
    // Load main tags and aliases
    if (allTags.length === 0 && c.tagFile && c.tagFile !== "None") {
        try {
            allTags = await loadCSV(`${tagBasePath}/${c.tagFile}`);
        } catch (e) {
            console.error("Error loading tags file: " + e);
            return;
        }
    }
    await loadExtraTags(c);
}

async function loadExtraTags(c) {
    if (c.extra.extraFile && c.extra.extraFile !== "None") {
        try {
            extras = await loadCSV(`${tagBasePath}/${c.extra.extraFile}`);
            // Add translations to the main translation map for extra tags that have them
            extras.forEach(e => {
                if (e[4]) translations.set(e[0], e[4]);
            });
        } catch (e) {
            console.error("Error loading extra file: " + e);
            return;
        }
    }
}

async function loadTranslations(c) {
    if (c.translation.translationFile && c.translation.translationFile !== "None") {
        try {
            let tArray = await loadCSV(`${tagBasePath}/${c.translation.translationFile}`);
            tArray.forEach(t => {
                if (c.translation.oldFormat && t[2]) // if 2 doesn't exist, it's probably a new format file and the setting is on by mistake
                    translations.set(t[0], t[2]);
                else if (t[1])
                    translations.set(t[0], t[1]);
                else
                    translations.set(t[0], "Not found");
            });
        } catch (e) {
            console.error("Error loading translations file: " + e);
            return;
        }
    }
}

async function syncOptions() {
    let newCFG = {
        // Main tag file
        tagFile: opts["tac_tagFile"],
        // Active in settings
        activeIn: {
            global: opts["tac_active"],
            txt2img: opts["tac_activeIn.txt2img"],
            img2img: opts["tac_activeIn.img2img"],
            negativePrompts: opts["tac_activeIn.negativePrompts"],
            thirdParty: opts["tac_activeIn.thirdParty"],
            modelList: opts["tac_activeIn.modelList"],
            modelListMode: opts["tac_activeIn.modelListMode"]
        },
        // Results related settings
        slidingPopup: opts["tac_slidingPopup"],
        maxResults: opts["tac_maxResults"],
        showAllResults: opts["tac_showAllResults"],
        resultStepLength: opts["tac_resultStepLength"],
        delayTime: opts["tac_delayTime"],
        useIndexedSearch: opts["tac_useIndexedSearch"],
        useWildcards: opts["tac_useWildcards"],
        sortWildcardResults: opts["tac_sortWildcardResults"],
        useEmbeddings: opts["tac_useEmbeddings"],
        includeEmbeddingsInNormalResults: opts["tac_includeEmbeddingsInNormalResults"],
        useLoras: opts["tac_useLoras"],
        loraArchFilter: opts["tac_loraArchFilter"],
        useLycos: opts["tac_useLycos"],
        useLoraPrefixForLycos: opts["tac_useLoraPrefixForLycos"],
        showWikiLinks: opts["tac_showWikiLinks"],
        showExtraNetworkPreviews: opts["tac_showExtraNetworkPreviews"],
        modelSortOrder: opts["tac_modelSortOrder"],
        frequencySort: opts["tac_frequencySort"],
        frequencyFunction: opts["tac_frequencyFunction"],
        frequencyRecentCount: opts["tac_frequencyRecentCount"],
        frequencyMinCount: opts["tac_frequencyMinCount"],
        frequencyMaxAge: opts["tac_frequencyMaxAge"],
        frequencyRecommendCap: opts["tac_frequencyRecommendCap"],
        frequencyIncludeAlias: opts["tac_frequencyIncludeAlias"],
        useStyleVars: opts["tac_useStyleVars"],
        // Insertion related settings
        replaceUnderscores: opts["tac_replaceUnderscores"],
        replaceUnderscoresExclusionList: opts["tac_undersocreReplacementExclusionList"],
        escapeParentheses: opts["tac_escapeParentheses"],
        appendComma: opts["tac_appendComma"],
        appendSpace: opts["tac_appendSpace"],
        alwaysSpaceAtEnd: opts["tac_alwaysSpaceAtEnd"],
        wildcardCompletionMode: opts["tac_wildcardCompletionMode"],
        modelKeywordCompletion: opts["tac_modelKeywordCompletion"],
        modelKeywordLocation: opts["tac_modelKeywordLocation"],
        civitaiKeywordLookup: opts["tac_modelKeywordCivitai"],
        animaArtistPrefix: opts["tac_animaArtistPrefix"],
        // Prompt helper settings
        dimUsedTags: opts["tac_dimUsedTags"],
        selectUsedTag: opts["tac_selectUsedTag"],
        formatMode: opts["tac_formatMode"],
        formatTrailingComma: opts["tac_formatTrailingComma"],
        wcWrap: opts["dp_parser_wildcard_wrap"] || "__", // to support custom wrapper chars set by dp_parser
        // Alias settings
        alias: {
            searchByAlias: opts["tac_alias.searchByAlias"],
            onlyShowAlias: opts["tac_alias.onlyShowAlias"]
        },
        // Translation settings
        translation: {
            translationFile: opts["tac_translation.translationFile"],
            oldFormat: opts["tac_translation.oldFormat"],
            searchByTranslation: opts["tac_translation.searchByTranslation"],
            liveTranslation: opts["tac_translation.liveTranslation"],
        },
        // Extra file settings
        extra: {
            extraFile: opts["tac_extra.extraFile"],
            addMode: opts["tac_extra.addMode"]
        },
        // Chant file settings
        chantFile: opts["tac_chantFile"],
        // Settings not from tac but still used by the script
        extraNetworksDefaultMultiplier: opts["extra_networks_default_multiplier"],
        extraNetworksSeparator: opts["extra_networks_add_text_separator"],
        // Custom mapping settings
        keymap: JSON.parse(opts["tac_keymap"]),
        colorMap: JSON.parse(opts["tac_colormap"])
    }

    if (newCFG.alias.onlyShowAlias) {
        newCFG.alias.searchByAlias = true; // if only show translation, enable search by translation is necessary
    }

    // Reload translations if the translation file changed
    const translationsChanged = !TAC_CFG || newCFG.translation.translationFile !== TAC_CFG.translation.translationFile;
    if (translationsChanged) {
        translations.clear();
        await loadTranslations(newCFG);
        await loadExtraTags(newCFG);
    }
    // Reload tags if the tag file changed (after translations so extra tag translations get re-added)
    // On first run (TAC_CFG is null), we defer loading to avoid blocking the main thread during page startup.
    // Tags will be loaded on-demand when the user first interacts with a prompt textarea.
    if (TAC_CFG && (newCFG.tagFile !== TAC_CFG.tagFile || newCFG.extra.extraFile !== TAC_CFG.extra.extraFile)) {
        allTags = [];
        tagsLoaded = false;
        await loadTags(newCFG);
        await buildTagIndex();
        tagsLoaded = true;
    } else if (translationsChanged && tagsLoaded && tagIndex.size > 0) {
        // The index also holds the translations' keys
        await buildTagIndex();
    }

    // Refresh temp files if model sort order changed
    // Contrary to the other loads, this one shouldn't happen on a first time load
    if (TAC_CFG && newCFG.modelSortOrder !== TAC_CFG.modelSortOrder) {
        const dropdown = gradioApp().querySelector("#setting_tac_modelSortOrder");
        dropdown.style.opacity = 0.5;
        dropdown.style.pointerEvents = "none";
        await refreshTacTempFiles(true);
        dropdown.style.opacity = null;
        dropdown.style.pointerEvents = null;
    }

    // Update CSS if maxResults changed
    if (TAC_CFG && newCFG.maxResults !== TAC_CFG.maxResults) {
        gradioApp().querySelectorAll(".autocompleteResults").forEach(r => {
            r.style.maxHeight = `${newCFG.maxResults * 50}px`;
        });
    }

    // Remove ruby div if live preview was disabled
    if (newCFG.translation.liveTranslation === false) {
        [...gradioApp().querySelectorAll('.acRuby')].forEach(r => {
            r.remove();
        });
    }

    // Apply changes
    const animaPrefixChanged = TAC_CFG?.animaArtistPrefix !== newCFG.animaArtistPrefix;
    TAC_CFG = newCFG;
    if (animaPrefixChanged) updateAnimaCheckpointStatus();

    // Callback
    await processQueue(QUEUE_AFTER_CONFIG_CHANGE, null);
}

// Create the result list div and necessary styling
function createResultsDiv(textArea) {
    let parentDiv = document.createElement("div");
    let resultsDiv = document.createElement("div");
    let resultsList = document.createElement("ul");
    let sideDiv = document.createElement("div");
    let sideDivImg = document.createElement("img");

    let textAreaId = getTextAreaIdentifier(textArea);
    let typeClass = textAreaId.replaceAll(".", " ");

    parentDiv.setAttribute("class", `autocompleteParent${typeClass}`);

    resultsDiv.style.maxHeight = `${TAC_CFG.maxResults * 50}px`;
    resultsDiv.setAttribute("class", `autocompleteResults${typeClass} notranslate`);
    resultsDiv.setAttribute("translate", "no");
    resultsList.setAttribute("class", "autocompleteResultsList");
    resultsDiv.appendChild(resultsList);

    sideDiv.setAttribute("class", `autocompleteResults${typeClass} sideInfo`);
    sideDiv.appendChild(sideDivImg);

    parentDiv.appendChild(resultsDiv);
    parentDiv.appendChild(sideDiv);

    return parentDiv;
}

// Show or hide the results div
function isVisible(textArea) {
    let textAreaId = getTextAreaIdentifier(textArea);
    let parentDiv = gradioApp().querySelector('.autocompleteParent' + textAreaId);
    return parentDiv.style.display === "flex";
}
function showResults(textArea) {
    let textAreaId = getTextAreaIdentifier(textArea);
    let parentDiv = gradioApp().querySelector('.autocompleteParent' + textAreaId);
    parentDiv.style.display = "flex";

    if (TAC_CFG.slidingPopup) {
        let caretPosition = getCaretCoordinates(textArea, textArea.selectionEnd);
        // Top cursor offset fix for SDNext modern UI, based on code by https://github.com/Nyx01
        let offsetTop = textArea.offsetTop + caretPosition.top - textArea.scrollTop + 10; // Adjust this value for desired distance below cursor
        let offsetLeft = Math.min(textArea.offsetLeft - textArea.scrollLeft + caretPosition.left, textArea.offsetWidth - parentDiv.offsetWidth);

        parentDiv.style.top = `${offsetTop}px`; // Position below the cursor
        parentDiv.style.left = `${offsetLeft}px`;
    } else {
        if (parentDiv.style.left)
            parentDiv.style.removeProperty("left");
    }
    // Reset here too to make absolutely sure the browser registers it
    parentDiv.scrollTop = 0;

    // Ensure preview is hidden
    let previewDiv = gradioApp().querySelector(`.autocompleteParent${textAreaId} .sideInfo`);
    previewDiv.style.display = "none";
}
function showLoadingResults(textArea) {
    let textAreaId = getTextAreaIdentifier(textArea);
    let resultsDiv = gradioApp().querySelector('.autocompleteResults' + textAreaId);
    let resultsList = resultsDiv?.querySelector('ul');
    if (!resultsList) return;
    resultsList.innerHTML = '<li style="padding:8px 12px;color:#9ca3af;font-style:italic;">Loading tags...</li>';
    showResults(textArea);
}

function hideResults(textArea) {
    let textAreaId = getTextAreaIdentifier(textArea);
    let resultsDiv = gradioApp().querySelector('.autocompleteParent' + textAreaId);

    if (!resultsDiv) return;

    resultsDiv.style.display = "none";
    selectedTag = null;
}

// Function to check activation criteria
function isEnabled() {
    if (TAC_CFG.activeIn.global) {
        // Skip check if the current model was not correctly detected, since it could wrongly disable the script otherwise
        if (!currentModelName || !currentModelHash) return true;

        let modelList = TAC_CFG.activeIn.modelList
            .split(",")
            .map(x => x.trim())
            .filter(x => x.length > 0);

        let shortHash = currentModelHash.substring(0, 10);
        let modelNameWithoutHash = currentModelName.replace(/\[.*\]$/g, "").trim();
        if (TAC_CFG.activeIn.modelListMode.toLowerCase() === "blacklist") {
            // If the current model is in the blacklist, disable
            return modelList.filter(x => x === currentModelName || x === modelNameWithoutHash || x === currentModelHash || x === shortHash).length === 0;
        } else {
            // If the current model is in the whitelist, enable.
            // An empty whitelist is ignored.
            return modelList.length === 0 || modelList.filter(x => x === currentModelName || x === modelNameWithoutHash || x === currentModelHash || x === shortHash).length > 0;
        }
    } else {
        return false;
    }
}

const WEIGHT_REGEX = /[([]([^()[\]:|]+)(?::(?:\d+(?:\.\d+)?|\.\d+))?[)\]]/g;
const POINTY_REGEX = /<[^\s,<](?:[^\t\n\r,<>]*>|[^\t\n\r,> ]*)/g;
const COMPLETED_WILDCARD_REGEX = /__[^\s,_][^\t\n\r,_]*[^\s,_]__[^\s,_]*/g;
const STYLE_VAR_REGEX = /\$\(?[^$|\[\],\s]*\)?/g;
const NORMAL_TAG_REGEX = /[^\s,|<>\[\]:]+_\([^\s,|<>\[\]:]*\)?|[^\s,|<>():\[\]]+|</g;
const RUBY_TAG_REGEX = /[\w\d<][\w\d' \-?!/$%]{2,}>?/g;
let cachedTagRegex = null;
let cachedWcWrap = null;
function getTagRegex() {
    if (cachedTagRegex === null || TAC_CFG.wcWrap !== cachedWcWrap) {
        cachedWcWrap = TAC_CFG.wcWrap;
        cachedTagRegex = new RegExp(`${POINTY_REGEX.source}|${COMPLETED_WILDCARD_REGEX.source.replaceAll("__", escapeRegExp(TAC_CFG.wcWrap))}|${STYLE_VAR_REGEX.source}|${NORMAL_TAG_REGEX.source}`, "g");
    }
    return cachedTagRegex;
}

// Replaces the whole prompt the same way insertTextAtCursor does, so Gradio picks up the change
function setPromptText(textArea, text, caret) {
    textArea.value = text;
    textArea.selectionStart = textArea.selectionEnd = Math.min(caret, text.length);
    updateInput(textArea);
}

// Choosing a tag the prompt already contains selects that occurrence instead of adding a duplicate.
// Only applies while the tag being typed sits alone in a plain segment, which is then removed.
function selectUsedTag(textArea, tag) {
    const text = textArea.value;
    const caret = textArea.selectionStart;
    const current = TacPromptTools.segmentAt(text, caret);
    if (!current || !current.text.trim() || /[()[\]{}<>:|]/.test(current.text)) return false;
    const found = TacPromptTools.findTag(text, tag, caret);
    if (!found) return false;

    const removal = TacPromptTools.removalRange(text, current);
    const shift = found.start > removal.start ? removal.end - removal.start : 0;
    setPromptText(textArea, text.slice(0, removal.start) + text.slice(removal.end), found.start - shift);
    textArea.setSelectionRange(found.start - shift, found.end - shift);
    hideResults(textArea);
    tagword = "";
    return true;
}

// Tidies commas and spaces between tags. The separator follows the "Append space" setting.
function formatPromptArea(textArea) {
    const text = textArea.value;
    const formatted = TacPromptTools.formatPrompt(text, {
        separator: TAC_CFG.appendSpace ? ", " : ",",
        trailingComma: TAC_CFG.formatTrailingComma
    });
    if (formatted !== text) setPromptText(textArea, formatted, textArea.selectionStart);
}

// On click, insert the tag into the prompt textbox with respect to the cursor position
async function insertTextAtCursor(textArea, result, tagword, tabCompletedWithoutChoice = false) {
    // A search still running for the word just completed must not reopen the list (#9)
    autocompleteRun++;
    if (TAC_CFG.selectUsedTag && result.type === ResultType.tag && selectUsedTag(textArea, result.text)) return;

    let text = result.text;
    let tagType = result.type;

    let cursorPos = textArea.selectionStart;
    var sanitizedText = text

    // Run sanitize queue and use first result as sanitized text
    sanitizeResults = await processQueueReturn(QUEUE_SANITIZE, null, tagType, text);

    if (sanitizeResults && sanitizeResults.length > 0) {
        sanitizedText = sanitizeResults[0];
    } else {
        const excluded_tags = TAC_CFG.replaceUnderscoresExclusionList?.split(',').map(s => s.trim()) || [];
        if (TAC_CFG.replaceUnderscores && !excluded_tags.includes(sanitizedText)) {
            sanitizedText = text.replaceAll("_", " ")
        } else {
            sanitizedText = text;
        }
        if (TAC_CFG.escapeParentheses && tagType === ResultType.tag) {
            sanitizedText = sanitizedText
                .replaceAll("(", "\\(")
                .replaceAll(")", "\\)")
                .replaceAll("[", "\\[")
                .replaceAll("]", "\\]");
        }
    }

    // ANIMA-based checkpoints use '@' prefixed artist tags; auto-add it for Danbooru artist tags (category 1)
    if (TAC_CFG.animaArtistPrefix !== "Off" && checkpointIsAnima()
        && tagType === ResultType.tag && result.category == 1
        && TAC_CFG.tagFile && TAC_CFG.tagFile.toLowerCase().startsWith("danbooru")
        && !sanitizedText.startsWith("@")) {
        sanitizedText = "@" + sanitizedText;
    }

    if ((tagType === ResultType.wildcardFile || tagType === ResultType.yamlWildcard)
        && tabCompletedWithoutChoice
        && TAC_CFG.wildcardCompletionMode !== "Always fully"
        && sanitizedText.includes("/")) {
        if (TAC_CFG.wildcardCompletionMode === "To next folder level") {
            let regexMatch = sanitizedText.match(new RegExp(`${escapeRegExp(tagword)}([^/]*\\/?)`, "i"));
            if (regexMatch) {
                let pathPart = regexMatch[0];
                // In case the completion would have just added a slash, try again one level deeper
                if (pathPart === `${tagword}/`) {
                    pathPart = sanitizedText.match(new RegExp(`${escapeRegExp(tagword)}\\/([^/]*\\/?)`, "i"))[0];
                }
                sanitizedText = pathPart;
            }
        } else if (TAC_CFG.wildcardCompletionMode === "To first difference") {
            let firstDifference = 0;
            let longestResult = results.map(x => x.text.length).reduce((a, b) => Math.max(a, b));
            // Compare the results to each other to find the first point where they differ
            for (let i = 0; i < longestResult; i++) {
                let char = results[0].text[i];
                if (results.every(x => x.text[i] === char)) {
                    firstDifference++;
                } else {
                    break;
                }
            }
            // Don't cut off the __ at the end if it is already the full path
            if (firstDifference > 0 && firstDifference < longestResult) {
                // +2 because the sanitized text already has the __ at the start but the matched text doesn't
                sanitizedText = sanitizedText.substring(0, firstDifference + TAC_CFG.wcWrap.length);
            } else if (firstDifference === 0) {
                sanitizedText = tagword;
            }
        }
    }

    // Frequency db update
    if (TAC_CFG.frequencySort) {
        let name = null;

        switch (tagType) {
            case ResultType.wildcardFile:
            case ResultType.yamlWildcard:
                // We only want to update the frequency for a full wildcard, not partial paths
                if (sanitizedText.endsWith(TAC_CFG.wcWrap))
                    name = text
                break;
            case ResultType.chant:
                // Chants use a slightly different format
                name = result.aliases;
                break;
            default:
                name = text;
                break;
        }

        if (name && name.length > 0) {
            // Check if it's a negative prompt
            let textAreaId = getTextAreaIdentifier(textArea);
            let isNegative = textAreaId.includes("n");
            // Sanitize name for API call
            name = encodeURIComponent(name)
            // Call API & update db
            increaseUseCount(name, tagType, isNegative)
        }
    }

    var prompt = textArea.value;

    // Edit prompt text
    let editStart = Math.max(cursorPos - tagword.length, 0);
    let editEnd = Math.min(cursorPos + tagword.length, prompt.length);
    let surrounding = prompt.substring(editStart, editEnd);
    let tagPattern = escapeRegExp(`${tagword}`);
    let match = surrounding.match(new RegExp(tagPattern, "i"));
    // A multi-word query such as "long_hai" was typed with spaces ("long hai")
    if (!match && tagword.includes("_")) {
        tagPattern = tagPattern.replaceAll("_", "[ _]");
        match = surrounding.match(new RegExp(tagPattern, "i"));
    }
    // The word the list was built for is no longer around the caret (the prompt changed after the list
    // was drawn). A click used to throw here and silently do nothing (#9): replace the longest text right
    // before the caret that starts the chosen tag ("hand on own ch" for hand_on_own_cheek), else the word
    // typed before the caret, or insert at the caret when there is none.
    if (!match) {
        const before = prompt.slice(0, cursorPos);
        const flat = before.toLowerCase().replaceAll(" ", "_");
        const tagStart = text.toLowerCase();
        let typed = before.match(/[^\s,|()[\]{}<>:]*$/)[0];
        for (let k = Math.min(tagStart.length, flat.length); k > typed.length; k--) {
            const boundary = cursorPos - k === 0 || /[\s,|()[\]{}<>:]/.test(before[cursorPos - k - 1]);
            if (boundary && tagStart.startsWith(flat.slice(-k))) { typed = before.slice(-k); break; }
        }
        editStart = cursorPos - typed.length;
        editEnd = cursorPos;
        surrounding = typed;
        tagPattern = escapeRegExp(typed);
        match = Object.assign([typed], { index: 0 }); // shaped like a RegExp match: replace() below uses it as a string
    }
    let afterInsertCursorPos = editStart + match.index + sanitizedText.length;

    var optionalSeparator = "";
    let extraNetworkTypes = [ResultType.lora];
    let noCommaTypes = [ResultType.wildcardFile, ResultType.yamlWildcard, ResultType.umiWildcard].concat(extraNetworkTypes);
    if (!noCommaTypes.includes(tagType)) {
        // Append comma if enabled and not already present
        let beforeComma = surrounding.match(new RegExp(`${tagPattern}[,:]`, "i")) !== null;
        if (TAC_CFG.appendComma)
            optionalSeparator = beforeComma ? "" : ",";
        // Add space if enabled
        if (TAC_CFG.appendSpace && !beforeComma)
            optionalSeparator += " ";
        // If at end of prompt and enabled, override the normal setting if not already added
        if (!TAC_CFG.appendSpace && TAC_CFG.alwaysSpaceAtEnd)
            optionalSeparator += surrounding.match(new RegExp(`${tagPattern}$`, "im")) !== null ? " " : "";
    } else if (extraNetworkTypes.includes(tagType)) {
        // Use the dedicated separator for extra networks if it's defined, otherwise fall back to space
        optionalSeparator = TAC_CFG.extraNetworksSeparator || " ";
    }

    // Escape $ signs since they are special chars for the replace function
    // We need four since we're also escaping them in replaceAll in the first place
    sanitizedText = sanitizedText.replaceAll("$", "$$$$");

    // Replace partial tag word with new text, add comma if needed
    let insert = surrounding.replace(match, sanitizedText + optionalSeparator);

    // Add back start
    var newPrompt = prompt.substring(0, editStart) + insert + prompt.substring(editEnd);

    // Add lora/lyco keywords if enabled and found
    let keywordsLength = 0;

    if (TAC_CFG.modelKeywordCompletion !== "Never" && (tagType === ResultType.lora || tagType === ResultType.lyco)) {
        let keywords = null;
        // Check built-in activation words first (.json sidecar "activation text" field)
        if (tagType === ResultType.lora || tagType === ResultType.lyco) {
            let info = await fetchTacAPI(`tacapi/v1/lora-info/${result.text}`)
            if (info && info["activation text"]) {
                keywords = info["activation text"];
            }
        }

        // CivitAI API fallback: fetch trigger words by SHA256 (cached in sidecar)
        if (!keywords && TAC_CFG.civitaiKeywordLookup) {
            let civitaiData = await fetchTacAPI(`tacapi/v1/civitai-trigger-words/${result.text}`);
            if (civitaiData && civitaiData.trainedWords && civitaiData.trainedWords.length > 0) {
                keywords = civitaiData.trainedWords;
            }
        }

        if (!keywords && modelKeywordPath.length > 0 && result.hash && result.hash !== "NOFILE" && result.hash.length > 0) {
            let nameDict = modelKeywordDict.get(result.hash);
            let names = [result.text + ".safetensors", result.text + ".pt", result.text + ".ckpt"];

            // No match, try to find a sha256 match from the cache file
            if (!nameDict) {
                const sha256 = await fetchTacAPI(`/tacapi/v1/lora-cached-hash/${result.text}`)
                if (sha256) {
                    nameDict = modelKeywordDict.get(sha256);
                }
            }

            if (nameDict) {
                let found = false;
                names.forEach(name => {
                    if (!found && nameDict.has(name)) {
                        found = true;
                        keywords = nameDict.get(name);
                    }
                });

                if (!found)
                    keywords = nameDict.get("none");
            }
        }

        if (keywords && keywords.length > 0) {
            textBeforeKeywordInsertion = newPrompt;

            if (TAC_CFG.modelKeywordLocation === "Start of prompt")
                newPrompt = `${keywords}, ${newPrompt}`; // Insert keywords
            else if (TAC_CFG.modelKeywordLocation === "End of prompt")
                newPrompt = `${newPrompt}, ${keywords}`; // Insert keywords
            else if (TAC_CFG.modelKeywordLocation === "After LORA/LyCO") {
                // Insert keywords immediately after the <lora:…> token in the already-built prompt
                let loraStart = editStart + match.index;
                let loraEnd = loraStart + sanitizedText.length;
                newPrompt = newPrompt.substring(0, loraEnd) + `, ${keywords}` + newPrompt.substring(loraEnd);
            } else {
                // "Before LORA/LyCO" (default)
                let keywordStart = prompt[editStart - 1] === " " ? editStart - 1 : editStart;
                newPrompt = prompt.substring(0, keywordStart) + `, ${keywords} ${insert}` + prompt.substring(editEnd);
            }


            textAfterKeywordInsertion = newPrompt;
            keywordInsertionUndone = false;
            setTimeout(() => lastEditWasKeywordInsertion = true, 200)

            keywordsLength = keywords.length + 2; // +2 for the comma and space
        }
    }

    // Insert into prompt textbox and reposition cursor
    textArea.value = newPrompt;
    textArea.selectionStart = afterInsertCursorPos + optionalSeparator.length + keywordsLength;
    textArea.selectionEnd = textArea.selectionStart

    // Set self trigger flag to show wildcard contents after the filename was inserted
    if ([ResultType.wildcardFile, ResultType.yamlWildcard, ResultType.umiWildcard].includes(result.type))
        tacSelfTrigger = true;
    // Since we've modified a Gradio Textbox component manually, we need to simulate an `input` DOM event to ensure it's propagated back to python.
    // Uses a built-in method from the webui's ui.js which also already accounts for event target
    if (tagType === ResultType.wildcardTag || tagType === ResultType.wildcardFile || tagType === ResultType.yamlWildcard)
        tacSelfTrigger = true;
    updateInput(textArea);

    // Update previous tags with the edited prompt to prevent re-searching the same term
    let weightedTags = [...newPrompt.matchAll(WEIGHT_REGEX)]
        .map(match => match[1])
        .sort((a, b) => a.length - b.length);
    let tags = [...newPrompt.match(getTagRegex())].sort((a, b) => a.length - b.length);
    
    if (weightedTags !== null && tags !== null) {
        const weightedSet = new Set(weightedTags);
        let workingTags = tags.filter(tag => !weightedSet.has(tag) || tag.startsWith("<[") || tag.startsWith("$("));
        tags = workingTags.concat(weightedTags);
    }
    previousTags = tags;
    tagword = ""; // Clear current tagword so next keystroke starts fresh

    // Callback
    let returns = await processQueueReturn(QUEUE_AFTER_INSERT, null, tagType, sanitizedText, newPrompt, textArea);
    // Return if any queue function returned true (has handled hide/show already)
    if (returns.some(x => x === true))
        return;

    // Hide results after inserting, if it hasn't been hidden already by a queue function
    if (!hideBlocked && isVisible(textArea)) {
        hideResults(textArea);
    }
}

function addResultsToList(textArea, results, tagword, resetList) {
    let textAreaId = getTextAreaIdentifier(textArea);
    let resultDiv = gradioApp().querySelector('.autocompleteResults' + textAreaId);
    let resultsList = resultDiv.querySelector('ul');

    // Reset list, selection and scrollTop since the list changed
    if (resetList) {
        resultsList.innerHTML = "";
        selectedTag = null;
        oldSelectedTag = null;
        resultDiv.scrollTop = 0;
        resultCount = 0;
    }

    // Find right colors from config
    let tagFileName = TAC_CFG.tagFile.split(".")[0];
    let tagColors = TAC_CFG.colorMap;
    let mode = (document.querySelector(".dark") || gradioApp().querySelector(".dark")) ? 0 : 1;
    let nextLength = Math.min(results.length, resultCount + TAC_CFG.resultStepLength);
    const IS_DAN_OR_E621_TAG_FILE =  (tagFileName.toLowerCase().startsWith("danbooru") || tagFileName.toLowerCase().startsWith("e621"));

    const tagCount = {};

    // Indicate if tag was used before 
    if (IS_DAN_OR_E621_TAG_FILE) {
        const prompt = textArea.value.trim();
        const tags = prompt.replaceAll('\n', ',').split(',').map(tag => tag.trim()).filter(tag => tag);

        const unsanitizedTags = tags.map(tag => {
            const weightedTags = [...tag.matchAll(WEIGHT_REGEX)].flat();
            if (weightedTags.length === 2) {
                return weightedTags[1];
            } else {
                // normal tags
                return tag;
            }
        }).map(tag => tag.replaceAll(" ", "_").replaceAll("\\(", "(").replaceAll("\\)", ")"));
    
        // Split tags by `,`  and count tag 
        for (const tag of unsanitizedTags) {
            tagCount[tag] = tagCount[tag] ? tagCount[tag] + 1 : 1;
        }
    }

    const fragment = document.createDocumentFragment();
    for (let i = resultCount; i < nextLength; i++) {
        let result = results[i];

        // Skip if the result is null or undefined
        if (!result)
            continue;

        let li = document.createElement("li");

        let flexDiv = document.createElement("div");
        flexDiv.classList.add("resultsFlexContainer");
        li.appendChild(flexDiv);

        let itemText = document.createElement("div");
        itemText.classList.add("acListItem");

        let displayText = "";
        // If the tag matches the tagword, we don't need to display the alias
        if(result.type === ResultType.chant) {
            displayText = escapeHTML(result.aliases);
        } else if (result.aliases && !result.text.includes(tagword)) { // Alias
            let splitAliases = result.aliases.split(",");
            let bestAlias = splitAliases.find(a => a.toLowerCase().includes(tagword));

            // search in translations if no alias matches
            if (!bestAlias) {
                for (const alias of splitAliases) {
                    const tr = translations.get(alias);
                    if (tr && tr.toLowerCase().includes(tagword)) {
                        bestAlias = alias;
                        break;
                    }
                }
                if (!bestAlias) {
                    const tr = translations.get(result.text);
                    if (tr && tr.toLowerCase().includes(tagword)) {
                        bestAlias = result.text;
                    }
                }
            }

            displayText = escapeHTML(bestAlias);

            // Append translation for alias if it exists and is not what the user typed
            if (translations.has(bestAlias) && translations.get(bestAlias) !== bestAlias && bestAlias !== result.text)
                displayText += `[${translations.get(bestAlias)}]`;

            if (!TAC_CFG.alias.onlyShowAlias && result.text !== bestAlias)
                displayText += " ➝ " + result.text;
        } else { // No alias
            displayText = escapeHTML(result.text);
        }

        // Append translation for result if it exists
        if (translations.has(result.text))
            displayText += `[${translations.get(result.text)}]`;

        // Print search term bolded in result
        // Escape tagword so it matches displayText (which was already escaped by escapeHTML)
        const escapedTagword = escapeHTML(tagword);
        itemText.innerHTML = displayText.replace(escapedTagword, `<b>${escapedTagword}</b>`);

        const splitTypes = [ResultType.wildcardFile, ResultType.yamlWildcard]
        if (splitTypes.includes(result.type) && itemText.innerHTML.includes("/")) {
            let parts = itemText.innerHTML.split("/");
            let lastPart = parts[parts.length - 1];
            parts = parts.slice(0, parts.length - 1);

            itemText.innerHTML = "<span class='acPathPart'>" + parts.join("</span><span class='acPathPart'>/") + "</span>" + "/" + lastPart;
        }

        // Add wiki link if the setting is enabled and a supported tag set loaded
        if (
            TAC_CFG.showWikiLinks &&
            result.type === ResultType.tag &&
            IS_DAN_OR_E621_TAG_FILE
        ) {
            let wikiLink = document.createElement("a");
            wikiLink.classList.add("acWikiLink");
            wikiLink.innerText = "?";
            wikiLink.title = "Open external wiki page for this tag";

            let linkPart = displayText;
            // Only use alias result if it is one
            if (displayText.includes("➝")) linkPart = displayText.split(" ➝ ")[1];

            // Remove any trailing translations
            if (linkPart.includes("[")) {
                linkPart = linkPart.split("[")[0];
            }

            linkPart = encodeURIComponent(linkPart);

            // Set link based on selected file
            let tagFileNameLower = tagFileName.toLowerCase();
            if (tagFileNameLower.startsWith("danbooru_e621_merged")) {
                // Use danbooru for categories 0-5, e621 for 6+
                // Based on the merged categories from https://github.com/DraconicDragon/dbr-e621-lists-archive/tree/main/tag-lists/danbooru_e621_merged
                // Danbooru is also the fallback if result.category is not set
                wikiLink.href =
                    result.category && result.category >= 6
                        ? `https://e621.net/wiki_pages/${linkPart}`
                        : `https://danbooru.donmai.us/wiki_pages/${linkPart}`;
            } else if (tagFileNameLower.startsWith("danbooru")) {
                wikiLink.href = `https://danbooru.donmai.us/wiki_pages/${linkPart}`;
            } else if (tagFileNameLower.startsWith("e621")) {
                wikiLink.href = `https://e621.net/wiki_pages/${linkPart}`;
            }

            wikiLink.target = "_blank";
            flexDiv.appendChild(wikiLink);
        }

        flexDiv.appendChild(itemText);

        // Add post count & color if it's a tag
        // Wildcards & Embeds have no tag category
        if (result.category) {
            // Set the color of the tag
            let cat = result.category;
            let colorGroup = tagColors[tagFileName];
            // Default to danbooru scheme if no matching one is found
            if (!colorGroup)
                colorGroup = tagColors["danbooru"];

            // Set tag type to invalid if not found
            if (!colorGroup[cat])
                cat = "-1";

            // Prompt Highlight's copy knows the colors picked in its menu, and which map a list like e621_sfw uses
            const menuColor = window.promptHighlight?.tagColor?.(result.category, mode);
            flexDiv.style = `color: ${menuColor || colorGroup[cat][mode]};`;
        }

        // Post count
        if (result.count && !isNaN(result.count) && result.count !== Number.MAX_SAFE_INTEGER) {
            let postCount = result.count;
            let formatter;

            // Danbooru formats numbers with a padded fraction for 1M or 1k, but not for 10/100k
            if (postCount >= 1000000 || (postCount >= 1000 && postCount < 10000))
                formatter = Intl.NumberFormat("en", { notation: "compact", minimumFractionDigits: 1, maximumFractionDigits: 1 });
            else
                formatter = Intl.NumberFormat("en", {notation: "compact"});

            let formattedCount = formatter.format(postCount);

            let countDiv = document.createElement("div");
            countDiv.textContent = formattedCount;
            countDiv.classList.add("acMetaText");
            flexDiv.appendChild(countDiv);
        } else if (result.meta) { // Check if there is meta info to display
            let metaDiv = document.createElement("div");
            metaDiv.textContent = result.meta;
            metaDiv.classList.add("acMetaText");

            // Add version info classes if it is an embedding
            if (result.type === ResultType.embedding) {
                if (result.meta.startsWith("v1"))
                    itemText.classList.add("acEmbeddingV1");
                else if (result.meta.startsWith("v2"))
                    itemText.classList.add("acEmbeddingV2");
            }

            // Color LoRA and LyCORIS entries
            if (result.type === ResultType.lora || result.type === ResultType.lyco) {
                itemText.classList.add("acLora");
            }

            flexDiv.appendChild(metaDiv);
        }

        // Add small ✨ marker to indicate usage sorting
        if (result.usageBias) {
            const metaNode = flexDiv.querySelector(".acMetaText");
            if (metaNode) metaNode.classList.add("biased");
            flexDiv.title = "✨ Frequent tag. Ctrl/Cmd + click to reset usage count.";
        }

        // Add 🔁 to indicate if tag was used before
        if (IS_DAN_OR_E621_TAG_FILE && tagCount[result.text]) {
            // Fix PR#313#issuecomment-2592551794
            if (!(result.text === tagword && tagCount[result.text] === 1)) {
                const textNode = flexDiv.querySelector(".acMetaText");
                if (textNode) {
                    const span = document.createElement("span");
                    textNode.insertBefore(span, textNode.firstChild);
                    span.classList.add("used");
                    span.title = "🔁 The prompt already contains this tag";
                }
                if (TAC_CFG.dimUsedTags) li.classList.add("acUsedTag");
            }
        }

        // Check if it's a negative prompt
        let isNegative = textAreaId.includes("n");

        // Add click listener
        li.addEventListener("click", (e) => {
            if (e.ctrlKey || e.metaKey) {
                resetUseCount(result.text, result.type, !isNegative, isNegative);
                flexDiv.querySelector(".acMetaText").classList.remove("biased");
            } else {
                insertTextAtCursor(textArea, result, tagword);
            }
        });
        // Add delayed hover listener for extra network previews
        if (
            TAC_CFG.showExtraNetworkPreviews &&
            [
                ResultType.embedding,
                ResultType.lora,
                ResultType.lyco,
            ].includes(result.type)
        ) {
            li.addEventListener("mouseover", async () => {
                const me = this;
                let hoverTimeout;

                hoverTimeout = setTimeout(async () => {
                    // If the tag we hover over is already selected, do nothing
                    if (selectedTag && selectedTag === i) return;

                    oldSelectedTag = selectedTag;
                    selectedTag = i;

                    // Update selection without scrolling to the item (since we would
                    // immediately trigger the next scroll as the items move under the cursor)
                    updateSelectionStyle(textArea, selectedTag, oldSelectedTag, false);
                }, 400);
                // Reset delay timer if we leave the item
                me.addEventListener("mouseout", () => {
                    clearTimeout(hoverTimeout);
                }, { once: true });
            });
        }

        // Add element to fragment
        fragment.appendChild(li);
    }
    resultsList.appendChild(fragment);
    resultCount = nextLength;

    if (resetList) {
        selectedTag = null;
        oldSelectedTag = null;
        resultDiv.scrollTop = 0;
    }
}

async function updateSelectionStyle(textArea, newIndex, oldIndex, scroll = true) {
    let textAreaId = getTextAreaIdentifier(textArea);
    let resultDiv = gradioApp().querySelector('.autocompleteResults' + textAreaId);
    let resultsList = resultDiv.querySelector('ul');
    let items = resultsList.getElementsByTagName('li');

    if (oldIndex != null) {
        items[oldIndex].classList.remove('selected');
    }

    // make it safer
    if (newIndex !== null) {
        let selected = items[newIndex];
        selected.classList.add('selected');

        // Set scrolltop to selected item
        if (scroll) resultDiv.scrollTop = selected.offsetTop - resultDiv.offsetTop;
    }

    // Show preview if enabled and the selected type supports it
    if (newIndex !== null) {
        let selectedResult = results[newIndex];
        let selectedType = selectedResult.type;
        // These types support previews (others could technically too, but are not native to the webui gallery)
        let previewTypes = [ResultType.embedding, ResultType.lora, ResultType.lyco];

        let previewDiv = gradioApp().querySelector(`.autocompleteParent${textAreaId} .sideInfo`);

        if (TAC_CFG.showExtraNetworkPreviews && previewTypes.includes(selectedType)) {
            let img = previewDiv.querySelector("img");
            // String representation of our type enum
            const typeString = Object.keys(ResultType)[selectedType - 1].toLowerCase();
            // Get image from API
            let url = await getTacExtraNetworkPreviewURL(selectedResult.text, typeString);
            if (url) {
                img.src = url;
                previewDiv.style.display = "block";
            } else {
                previewDiv.style.display = "none";
            }
        } else {
            previewDiv.style.display = "none";
        }
    }
}

function updateRuby(textArea, prompt) {
    if (!TAC_CFG.translation.liveTranslation) return;
    if (!TAC_CFG.translation.translationFile || TAC_CFG.translation.translationFile === "None") return;

    let ruby = gradioApp().querySelector('.acRuby' + getTextAreaIdentifier(textArea));
    if (!ruby) {
        let textAreaId = getTextAreaIdentifier(textArea);
        let typeClass = textAreaId.replaceAll(".", " ");
        ruby = document.createElement("div");
        ruby.setAttribute("class", `acRuby${typeClass} notranslate`);
        textArea.parentNode.appendChild(ruby);
    }

    ruby.innerText = prompt;

    let bracketEscapedPrompt = prompt.replaceAll("\\(", "$").replaceAll("\\)", "%");

    let rubyTags = bracketEscapedPrompt.match(RUBY_TAG_REGEX);
    if (!rubyTags) return;

    rubyTags.sort((a, b) => b.length - a.length);
    rubyTags = new Set(rubyTags);

    const prepareTag = (tag) => {
        tag = tag.replaceAll("$", "\\(").replaceAll("%", "\\)");

        let unsanitizedTag = tag
            .replaceAll(" ", "_")
            .replaceAll("\\(", "(")
            .replaceAll("\\)", ")");

        const translation = translations?.get(tag) || translations?.get(unsanitizedTag); 

        let escapedTag = escapeRegExp(tag);
        return { tag, escapedTag, translation };
    }

    const replaceOccurences = (text, tuple) => {
        let { tag, escapedTag, translation } = tuple;
        let searchRegex = new RegExp(`(?<!<ruby>)(?:\\b)${escapedTag}(?:\\b|$|(?=[,|: \\t\\n\\r]))(?!<rt>)`, "g");
        return text.replaceAll(searchRegex, `<ruby>${escapeHTML(tag)}<rt>${translation}</rt></ruby>`);
    }

    let html = escapeHTML(prompt);

    // First try to find direct matches
    [...rubyTags].forEach(tag => {
        let tuple = prepareTag(tag);

        if (tuple.translation) {
            html = replaceOccurences(html, tuple);
        } else {
            let subTags = tuple.tag.split(" ").filter(x => x.trim().length > 0);
            // Return if there is only one word
            if (subTags.length === 1) return;

            let subHtml = tag.replaceAll("$", "\\(").replaceAll("%", "\\)");

            let translateNgram = (windows) => {
                windows.forEach(window => {
                    let combinedTag = window.join(" ");
                    let subTuple = prepareTag(combinedTag);

                    if (subTuple.tag.length <= 2) return;

                    if (subTuple.translation) {
                        subHtml = replaceOccurences(subHtml, subTuple);
                    }
                });
            }

            // Perform n-gram sliding window search
            translateNgram(toNgrams(subTags, 3));
            translateNgram(toNgrams(subTags, 2));
            translateNgram(toNgrams(subTags, 1));

            let escapedTag = escapeRegExp(tuple.tag);

            let searchRegex = new RegExp(`(?<!<ruby>)(?:\\b)${escapedTag}(?:\\b|$|(?=[,|: \\t\\n\\r]))(?!<rt>)`, "g");
            html = html.replaceAll(searchRegex, subHtml);
        }
    });

    ruby.innerHTML = html;

    // Add listeners for auto selection
    const childNodes = [...ruby.childNodes];
    [...ruby.children].forEach(child => {
        const textBefore = childNodes.slice(0, childNodes.indexOf(child)).map(x => x.childNodes[0]?.textContent || x.textContent).join("")
        child.onclick = () => rubyTagClicked(child, textBefore, prompt, textArea);
    });
}

function rubyTagClicked(node, textBefore, prompt, textArea) {
    let selectionText = node.childNodes[0].textContent;

    // Find start and end position of the tag in the prompt
    let startPos = prompt.indexOf(textBefore) + textBefore.length;
    let endPos = startPos + selectionText.length;

    // Select in text area
    textArea.focus();
    textArea.setSelectionRange(startPos, endPos);
}

// Check if the last edit was the keyword insertion, and catch undo/redo in that case
function checkKeywordInsertionUndo(textArea, event) {
    if (TAC_CFG.modelKeywordCompletion === "Never") return;

    switch (event.inputType) {
        case "historyUndo":
            if (lastEditWasKeywordInsertion && !keywordInsertionUndone) {
                keywordInsertionUndone = true;
                textArea.value = textBeforeKeywordInsertion;
                tacSelfTrigger = true;
                updateInput(textArea);
            }
            break;
        case "historyRedo":
            if (lastEditWasKeywordInsertion && keywordInsertionUndone) {
                keywordInsertionUndone = false;
                textArea.value = textAfterKeywordInsertion;
                tacSelfTrigger = true;
                updateInput(textArea);
            }
        case undefined:
            // undefined is caused by the updateInput event firing, so we just ignore it
            break;
        default:
            // Everything else deactivates the keyword undo and returns to normal undo behavior
            lastEditWasKeywordInsertion = false;
            keywordInsertionUndone = false;
            textBeforeKeywordInsertion = "";
            textAfterKeywordInsertion = "";
            break;
    }
}

async function ensureTagsLoaded() {
    if (tagsLoaded) return;
    if (TAC_CFG && TAC_CFG.tagFile && TAC_CFG.tagFile !== "None") {
        allTags = [];
        await loadTags(TAC_CFG);
        if (TAC_CFG.useIndexedSearch) {
            await buildTagIndex();
        }
        tagsLoaded = true;
    }
}

// True when a tag name contains `word` at a word start (the normal search's rule), checked
// against the prefix index when it is available
function hasTagMatch(word) {
    const regex = new RegExp(`(^|[^a-zA-Z])${escapeRegExp(word)}`, "i");
    const matches = t => (t._lower || t[0].toLowerCase()).search(regex) > -1;
    if (TAC_CFG.useIndexedSearch && tagIndex.size > 0 && word.length >= 3) {
        return (tagIndex.get(word.toLowerCase().substring(0, 3)) || []).some(matches);
    }
    return allTags.some(matches);
}

async function autocomplete(textArea, prompt, fixedTag = null) {
    // Lazy-load tags on first interaction so startup doesn't block the main thread.
    // If not loaded yet, show a brief loading indicator and retry automatically.
    if (!tagsLoaded) {
        showLoadingResults(textArea);
        await ensureTagsLoaded();
        // Re-run now that tags are ready
        return autocomplete(textArea, prompt, fixedTag);
    }

    // Return if the function is deactivated in the UI
    if (!isEnabled()) return;

    // #9: runs overlap when a search awaits the server (frequency sort asks for use counts on every
    // run, and the first letter's huge result list is the slowest). A run that finished late used to
    // show its stale list over the newer one, or hide it, so only the latest run may touch the list.
    const run = ++autocompleteRun;
    const overtaken = () => run !== autocompleteRun;

    // Guard for empty prompt
    if (prompt.length === 0) {
        hideResults(textArea);
        previousTags = [];
        tagword = "";
        return;
    }

    if (fixedTag === null) {
        // Match tags with RegEx to get the last edited one
        // We also match for the weighting format (e.g. "tag:1.0") here, and combine the two to get the full tag word set
        let weightedTags = [...prompt.matchAll(WEIGHT_REGEX)]
            .map(match => match[1])
            .sort((a, b) => a.length - b.length);
        let tags = [...prompt.match(getTagRegex())].sort((a, b) => a.length - b.length);
        
        if (weightedTags !== null && tags !== null) {
            const weightedSet = new Set(weightedTags);
            let workingTags = tags.filter(tag => !weightedSet.has(tag) || tag.startsWith("<[") || tag.startsWith("$("));
            tags = workingTags.concat(weightedTags);
        }

        // Guard for no tags
        if (!tags || tags.length === 0) {
            previousTags = [];
            tagword = "";
            hideResults(textArea);
            return;
        }

        let tagCountChange = tags.length - previousTags.length;
        let diff = difference(tags, previousTags);
        previousTags = tags;

        // Guard for no difference / only whitespace remaining / last edited tag was fully removed
        if (diff === null || diff.length === 0 || (diff.length === 1 && tagCountChange < 0)) {
            if (!hideBlocked) hideResults(textArea);
            return;
        }

        tagword = diff[0]

        // Guard for empty tagword
        if (tagword === null || tagword.length === 0) {
            hideResults(textArea);
            return;
        }
    } else {
        tagword = fixedTag;
    }

    results = [];
    resultCountBeforeNormalTags = 0;
    tagword = tagword.toLowerCase().replace(/[\n\r]/g, "");

    // Needed for slicing check later
    let normalTags = false;

    // Process all parsers
    let resultCandidates = (await processParsers(textArea, prompt))?.filter(x => x.length > 0);
    if (overtaken()) return;
    // If one ore more result candidates match, use their results
    if (resultCandidates && resultCandidates.length > 0) {
        // Flatten our candidate(s)
        results = resultCandidates.flat();
        // Sort results, but not if it's umi tags since they are sorted by count
        if (!(resultCandidates.length === 1 && results[0].type === ResultType.umiWildcard))
            results = results.sort(getSortFunction());
    }
    // Else search the normal tag list
    if (!resultCandidates || resultCandidates.length === 0
        || (TAC_CFG.includeEmbeddingsInNormalResults && !(tagword.startsWith("<") || tagword.startsWith("*<")))
    ) {
        normalTags = true;
        resultCountBeforeNormalTags = results.length;

        // "long hai" also completes to long_hair: when the last few plain words before the caret
        // match a tag together, search for them as one tag instead of only the last word
        if (fixedTag === null && !tagword.startsWith("*")) {
            const caret = textArea.selectionStart;
            if (!/[^\s,|]/.test(prompt[caret] ?? "")) {
                const phrase = TacPromptTools.spacedTagQueries(prompt.slice(0, caret))
                    .find(q => q.endsWith("_" + tagword) && hasTagMatch(q));
                if (phrase) tagword = phrase;
            }
        }

        // Create escaped search regex with support for * as a start placeholder
        let searchRegex;
        const matchAnywhere = tagword.startsWith("*");
        if (matchAnywhere) {
            tagword = tagword.slice(1);
            searchRegex = new RegExp(`${escapeRegExp(tagword)}`, 'i');
        } else {
            searchRegex = new RegExp(`(^|[^a-zA-Z])${escapeRegExp(tagword)}`, 'i');
        }

        // Both normal tags and aliases/translations are included depending on the config
        // Use cached _lower / _aliasLower when available (set by buildTagIndex)
        let baseFilter = (x) => (x._lower || x[0].toLowerCase()).search(searchRegex) > -1;
        let aliasFilter = (x) => {
            const al = x._aliasLower || (x[3] ? x[3].toLowerCase() : null);
            return al && al.search(searchRegex) > -1;
        };
        let translationFilter = (x) => {
            const al = x._aliasLower || (x[3] ? x[3].toLowerCase() : null);
            return (translations.has(x[0]) && translations.get(x[0]).toLowerCase().search(searchRegex) > -1)
                || (al && al.split(",").some(y => translations.has(y) && translations.get(y).toLowerCase().search(searchRegex) > -1));
        };

        let fil;
        if (TAC_CFG.alias.searchByAlias && TAC_CFG.translation.searchByTranslation)
            fil = (x) => baseFilter(x) || aliasFilter(x) || translationFilter(x);
        else if (TAC_CFG.alias.searchByAlias && !TAC_CFG.translation.searchByTranslation)
            fil = (x) => baseFilter(x) || aliasFilter(x);
        else if (TAC_CFG.translation.searchByTranslation && !TAC_CFG.alias.searchByAlias)
            fil = (x) => baseFilter(x) || translationFilter(x);
        else
            fil = (x) => baseFilter(x);

        // Use the indexed subset for 3+ characters, the full scan otherwise. Every match starts
        // where the index has a key, so the tagword's first 3 characters pick the whole subset.
        // A leading * matches anywhere, which the index doesn't cover.
        let tagsToSearch = allTags;
        if (TAC_CFG.useIndexedSearch && !matchAnywhere && tagword.length >= 3 && tagIndex.size > 0) {
            tagsToSearch = tagIndex.get(tagword.substring(0, 3)) || [];
        }

        let filtered = tagsToSearch.filter(fil);
        // If indexed search yields nothing, fallback to full scan to avoid missing results
        if (filtered.length === 0 && tagsToSearch !== allTags) {
            filtered = allTags.filter(fil);
        }
        filtered.forEach(t => {
            let result = new AutocompleteResult(t[0].trim(), ResultType.tag)
            result.category = t[1];
            result.count = t[2];
            result.aliases = t[3];
            results.push(result);
        });

        // Add extras
        if (TAC_CFG.extra.extraFile) {
            let extraResults = [];

            extras.filter(fil).forEach(e => {
                let result = new AutocompleteResult(e[0].trim(), ResultType.extra)
                result.category = e[1] || 0; // If no category is given, use 0 as the default
                result.meta = e[2] || "Custom tag";
                result.aliases = e[3] || "";
                extraResults.push(result);
            });

            if (TAC_CFG.extra.addMode === "Insert before") {
                results = extraResults.concat(results);
            } else {
                results = results.concat(extraResults);
            }
        }
    }

    // Guard for empty results
    if (!results || results.length === 0) {
        //console.log('No results found for "' + tagword + '"');
        hideResults(textArea);
        return;
    }

    // Sort again with frequency / usage count if enabled
    if (TAC_CFG.frequencySort) {
        // Split our results into a list of names and types
        let tagNames = [];
        let aliasNames = [];
        let types = [];
        // Limit to 2k for performance reasons
        const aliasTypes = [ResultType.tag, ResultType.extra];
        results.slice(0,2000).forEach(r => {
            const name = r.type === ResultType.chant ? r.aliases : r.text;
            // Add to alias list or tag list depending on if the name includes the tagword
            // (the same criteria is used in the filter in calculateUsageBias)
            if (aliasTypes.includes(r.type) && !name.includes(tagword)) {
                aliasNames.push(name);
            } else {
                tagNames.push(name);
            }
            types.push(r.type);
        });

        // Check if it's a negative prompt
        let textAreaId = getTextAreaIdentifier(textArea);
        let isNegative = textAreaId.includes("n");

        // Request use counts from the DB
        const names = TAC_CFG.frequencyIncludeAlias ? tagNames.concat(aliasNames) : tagNames;
        const counts = await getUseCounts(names, types, isNegative) || [];
        if (overtaken()) return;

        results = sortByUsage(results, counts);
    }

    // LoRA architecture filter: LoRAs of the UI preset's architecture, then unknown, then others
    // (others only remain in "Show matching first"). Array.prototype.sort is stable, so
    // name/date/frequency order is kept inside each group.
    if (TAC_CFG.loraArchFilter && TAC_CFG.loraArchFilter !== "Off" && results.some(r => r.archRank !== undefined)) {
        results = results.sort((a, b) => (a.archRank ?? 1) - (b.archRank ?? 1));
    }

    // Slice if the user has set a max result count and we are not in a extra networks / wildcard list
    if (!TAC_CFG.showAllResults && normalTags) {
        results = results.slice(0, TAC_CFG.maxResults + resultCountBeforeNormalTags);
    }

    // Defer DOM rendering to next frame so input stays responsive
    requestAnimationFrame(() => {
        if (overtaken()) return;
        addResultsToList(textArea, results, tagword, true);
        showResults(textArea);
    });
}

function navigateInList(textArea, event) {
    // Return if the function is deactivated in the UI or the current model is excluded due to white/blacklist settings
    if (!isEnabled()) return;

    let keys = TAC_CFG.keymap;

    // Close window if Home or End is pressed while not a keybinding, since it would break completion on leaving the original tag
    if ((event.key === "Home" || event.key === "End") && !Object.values(keys).includes(event.key)) {
        hideResults(textArea);
        return;
    }

    // All set keys that are not None or empty are valid
    // Default keys are: ArrowUp, ArrowDown, PageUp, PageDown, Home, End, Enter, Tab, Escape
    validKeys = Object.values(keys).filter(x => x !== "None" && x !== "");

    if (!validKeys.includes(event.key)) return;
    if (!isVisible(textArea)) return
    // Add modifier keys to base as text+.
    let modKey = "";
    if (event.ctrlKey) modKey += "Ctrl+";
    if (event.altKey) modKey += "Alt+";
    if (event.shiftKey) modKey += "Shift+";
    if (event.metaKey) modKey += "Meta+";
        modKey += event.key;

    oldSelectedTag = selectedTag;

    switch (modKey) {
        case keys["MoveUp"]:
            if (selectedTag === null) {
                selectedTag = resultCount - 1;
            } else {
                selectedTag = (selectedTag - 1 + resultCount) % resultCount;
            }
            break;
        case keys["MoveDown"]:
            if (selectedTag === null) {
                selectedTag = 0;
            } else {
                selectedTag = (selectedTag + 1) % resultCount;
            }
            break;
        case keys["JumpUp"]:
            if (selectedTag === null || selectedTag === 0) {
                selectedTag = resultCount - 1;
            } else {
                selectedTag = (Math.max(selectedTag - 5, 0) + resultCount) % resultCount;
            }
            break;
        case keys["JumpDown"]:
            if (selectedTag === null || selectedTag === resultCount - 1) {
                selectedTag = 0;
            } else {
                selectedTag = Math.min(selectedTag + 5, resultCount - 1) % resultCount;
            }
            break;
        case keys["JumpToStart"]:
            if (TAC_CFG.includeEmbeddingsInNormalResults &&
                selectedTag > resultCountBeforeNormalTags &&
                resultCountBeforeNormalTags > 0
            ) {
                selectedTag = resultCountBeforeNormalTags;
            } else {
                selectedTag = 0;
            }
            break;
        case keys["JumpToEnd"]:
            // Jump to the end of the list, or the end of embeddings if they are included in the normal results
            if (TAC_CFG.includeEmbeddingsInNormalResults &&
                selectedTag < resultCountBeforeNormalTags &&
                resultCountBeforeNormalTags > 0
            ) {
                selectedTag = Math.min(resultCountBeforeNormalTags, resultCount - 1);
            } else {
                selectedTag = resultCount - 1;
            }
            break;
        case keys["ChooseSelected"]:
            if (selectedTag !== null) {
                insertTextAtCursor(textArea, results[selectedTag], tagword);
            } else {
                hideResults(textArea);
                return;
            }
            break;
        case keys["ChooseFirstOrSelected"]:
            let withoutChoice = false;
            if (selectedTag === null) {
                selectedTag = 0;
                withoutChoice = true;
            } else if (TAC_CFG.wildcardCompletionMode === "To next folder level") {
                withoutChoice = true;
            }
            insertTextAtCursor(textArea, results[selectedTag], tagword, withoutChoice);
            break;
        case keys["Close"]:
            autocompleteRun++; // and keep a search still running from reopening it
            hideResults(textArea);
            break;
        default:
            if (event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
    }
    let moveKeys = [keys["MoveUp"], keys["MoveDown"], keys["JumpUp"], keys["JumpDown"], keys["JumpToStart"], keys["JumpToEnd"]];
    if (selectedTag === resultCount - 1 && moveKeys.includes(event.key)) {
        addResultsToList(textArea, results, tagword, false);
    }
    // Update highlighting
    if (selectedTag !== null)
        updateSelectionStyle(textArea, selectedTag, oldSelectedTag);

    // Prevent default behavior
    event.preventDefault();
    event.stopPropagation();
}

async function refreshTacTempFiles(api = false) {
    const reload = async () => {
        wildcardFiles = [];
        wildcardExtFiles = [];
        umiWildcards = [];
        embeddings = [];
        loras = [];
        lycos = [];
        modelKeywordDict.clear();
        await processQueue(QUEUE_FILE_LOAD, null);

        console.log("TAC: Refreshed temp files");
    }
    
    if (api) {
        await postTacAPI("tacapi/v1/refresh-temp-files");
        await reload();
    } else {
        setTimeout(async () => {
            await reload();
        }, 2000);
    }
}

async function refreshEmbeddings() {
    await postTacAPI("tacapi/v1/refresh-embeddings", null);
    embeddings = [];
    await processQueue(QUEUE_FILE_LOAD, null);
    console.log("TAC: Refreshed embeddings");
}

function addAutocompleteToArea(area) {
    // Return if autocomplete is disabled for the current area type in config
    let textAreaId = getTextAreaIdentifier(area);
    if ((!TAC_CFG.activeIn.img2img && textAreaId.includes("img2img"))
        || (!TAC_CFG.activeIn.txt2img && textAreaId.includes("txt2img"))
        || (!TAC_CFG.activeIn.negativePrompts && textAreaId.includes("n"))
        || (!TAC_CFG.activeIn.thirdParty && textAreaId.includes("thirdParty"))) {
        return;
    }

    // Only add listeners once
    if (!area.classList.contains('autocomplete')) {
        // Add our new element
        var resultsDiv = createResultsDiv(area);
        area.parentNode.insertBefore(resultsDiv, area.nextSibling);
        // Hide by default so it doesn't show up on page load
        hideResults(area);

        // Debounced handlers per textarea to avoid shared timeout interference
        const debouncedAutocomplete = debounce(() => autocomplete(area, area.value), Math.min(TAC_CFG.delayTime, 50));
        const debouncedUpdateRuby = debounce(() => updateRuby(area, area.value), 300);

        // Add autocomplete event listener
        const onAreaInput = async (e) => {
            // Cancel autocomplete itself if the event has no inputType (e.g. because it was triggered by the updateInput() function)
            if (!e.inputType && !tacSelfTrigger) return;
            lastSeenValue = area.value;
            // A self trigger (e.g. a wildcard file was just inserted, to show its contents) runs right away, as upstream:
            // insertTextAtCursor records the new prompt's tags right after this event, so a debounced run would find
            // no change and show nothing
            const isSelfTrigger = !e.inputType;
            tacSelfTrigger = false;

            // Block hide we are composing (IME), so enter doesn't close the results
            if (e.isComposing) {
                hideBlocked = true;
                setTimeout(() => { hideBlocked = false; }, 100);
            }

            const isDelete = e.inputType === 'deleteContentBackward' || e.inputType === 'deleteContentForward';

            // Skip heavy translation update on delete to prevent lag.
            // Run autocomplete immediately on delete (no debounce) so the dropdown
            // stays perfectly in sync while backspacing; the indexed search is fast
            // enough that this doesn't cause noticeable lag on modern devices.
            if (!isDelete)
                debouncedUpdateRuby();
            if (isDelete || isSelfTrigger)
                await autocomplete(area, area.value);
            else
                await debouncedAutocomplete();
            checkKeywordInsertionUndo(area, e);
        };
        // Forge Neo's "Delay before a prompt edit is sent to Gradio" (prompt_debounce) stops every keystroke's
        // input event at the textarea and sends one copy only once typing pauses, so the list lagged a whole
        // delay behind and searched words typed long before (#9). Listening in the capture phase on the parent
        // runs before that, so the list follows every key. The copy sent later carries no new text: skip it.
        let lastSeenValue = null;
        area.parentNode.addEventListener('input', (e) => {
            if (e.target === area && e.isTrusted) onAreaInput(e);
        }, true);
        area.addEventListener('input', (e) => {
            if (e.isTrusted) return; // already handled in the capture phase above
            if (e.inputType && area.value === lastSeenValue) return; // prompt_debounce's delayed copy
            onAreaInput(e);
        });
        // Add focusout event listener
        area.addEventListener('focusout', debounce(() => {
            if (!hideBlocked) {
                autocompleteRun++;
                hideResults(area);
            }
        }, 400));
        // Pressing the mouse on the results must not take the focus from the textbox (#9). Otherwise the
        // focusout above hides the list 400 ms later: a click held a bit longer, or a drag of the list's
        // scrollbar, lost the list and its tag, and the textbox stayed blurred after a click.
        // The click itself still fires, so clicking a result inserts it as before.
        resultsDiv.addEventListener('mousedown', (e) => e.preventDefault());
        // Prompt formatter on leaving the textbox
        area.addEventListener('focusout', () => {
            if (TAC_CFG.formatMode === "Automatic (on blur)" && isEnabled())
                formatPromptArea(area);
        });
        // Add up and down arrow event listener, plus the Alt+Shift+F formatter shortcut
        area.addEventListener('keydown', (e) => {
            if (e.code === "KeyF" && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey
                && TAC_CFG.formatMode !== "Off" && isEnabled()) {
                e.preventDefault();
                hideResults(area);
                formatPromptArea(area);
                return;
            }
            navigateInList(area, e);
        });
        // CompositionEnd fires after the user has finished IME composing
        // We need to block hide here to prevent the enter key from insta-closing the results
        area.addEventListener('compositionend', () => {
            hideBlocked = true;
            setTimeout(() => { hideBlocked = false; }, 100);
        });

        // Add class so we know we've already added the listeners
        area.classList.add('autocomplete');
    }
}

// One-time setup, triggered from onUiUpdate
async function setup() {
    // Each UI preset's architecture by its name, for the LoRA filter and the ANIMA prefix (not awaited)
    loadUiPresetArchs();

    // Load external files needed by completion extensions (parallel for speed)
    await processQueueParallel(QUEUE_FILE_LOAD, null);

    // Find all textareas
    let textAreas = getTextAreas();

    // Add mutation observer to accordions inside a base that has onDemand set to true
    addOnDemandObservers(addAutocompleteToArea);

    // Add change listener to our quicksettings to change our internal config without the apply button for them
    let quicksettings = gradioApp().querySelector('#quicksettings');
    let commonQueryPart = "[id^=setting_tac] > label";
    quicksettings?.querySelectorAll(`${commonQueryPart} input, ${commonQueryPart} textarea, ${commonQueryPart} select`).forEach(e => {
        e.addEventListener("change", () => {
            setTimeout(async () => { 
                await syncOptions();
            }, 500);
        });
    });
    quicksettings?.querySelectorAll(`[id^=setting_tac].gradio-dropdown input`).forEach(e => {
        observeElement(e, "value", () => {
            setTimeout(async () => { 
                await syncOptions();
            }, 500);
        })
    });
    // Listener for internal temp files refresh button
    gradioApp().querySelector("#refresh_tac_refreshTempFiles")?.addEventListener("click", refreshTacTempFiles);

    // Also add listener for external network refresh button (plus triggering python code)
    let alreadyAdded = new Set();
    ["#img2img_extra_refresh", "#txt2img_extra_refresh", ".extra-network-control--refresh"].forEach(e => {
        const elems = gradioApp().querySelectorAll(e);
        elems.forEach(elem => {
            if (!elem || alreadyAdded.has(elem)) return;

            alreadyAdded.add(elem);
            elem.addEventListener("click", ()=>{
                refreshTacTempFiles(true);
            });
        });
    })

    // Add mutation observer for the model hash text to also allow hash-based blacklist again
    let modelHashText = gradioApp().querySelector("#sd_checkpoint_hash");
    updateModelName();
    if (modelHashText) {
        currentModelHash = modelHashText.title
        updateAnimaCheckpointStatus();
        let modelHashObserver = new MutationObserver((mutationList, observer) => {
            for (const mutation of mutationList) {
                if (mutation.type === "attributes" && mutation.attributeName === "title") {
                    currentModelHash = mutation.target.title;
                    updateModelName();
                    updateAnimaCheckpointStatus();
                    refreshEmbeddings();
                }
            }
        });
        modelHashObserver.observe(modelHashText, { attributes: true });
    }

    // Not found, we're on a page without prompt textareas
    if (textAreas.every(v => v === null || v === undefined)) return;
    // Already added or unnecessary to add
    if (gradioApp().querySelector('.autocompleteParent.p')) {
        if (gradioApp().querySelector('.autocompleteParent.n') || !TAC_CFG.activeIn.negativePrompts) {
            return;
        }
    } else if (!TAC_CFG.activeIn.txt2img && !TAC_CFG.activeIn.img2img) {
        return;
    }

    textAreas.forEach(area => addAutocompleteToArea(area));

    // Add style to dom
    let acStyle = document.createElement('style');
    let mode = (document.querySelector(".dark") || gradioApp().querySelector(".dark")) ? 0 : 1;
    // Check if we are on webkit
    let browser = navigator.userAgent.toLowerCase().indexOf('firefox') > -1 ? "firefox" : "other";

    let css = autocompleteCSS;
    // Replace vars with actual values (can't use actual css vars because of the way we inject the css)
    Object.keys(styleColors).forEach((key) => {
        css = css.replaceAll(`var(${key})`, styleColors[key][mode]);
    })
    Object.keys(browserVars).forEach((key) => {
        css = css.replaceAll(`var(${key})`, browserVars[key][browser]);
    })

    if (acStyle.styleSheet) {
        acStyle.styleSheet.cssText = css;
    } else {
        acStyle.appendChild(document.createTextNode(css));
    }
    document.head.appendChild(acStyle);

    // Callback
    await processQueue(QUEUE_AFTER_SETUP, null);

    // Preload tags immediately so first autocomplete feels instant
    if (!tagsLoaded) {
        createTacStatusDot();
        ensureTagsLoaded().then(() => {
            updateTacStatusDot('ready');
        }).catch(() => {
            updateTacStatusDot('error');
        });
    } else {
        createTacStatusDot();
        updateTacStatusDot('ready');
    }
}

// ------------------------------------------------------------------
// Status dot inside the toolbar below Generate (right side, absolute)
// ------------------------------------------------------------------
let tacStatusDot = null;

function createTacStatusDot() {
    const toolbar = gradioApp().querySelector('#txt2img_tools');
    if (!toolbar || toolbar.querySelector('.tac-status-dot')) return;

    // Ensure toolbar is a positioning context
    if (getComputedStyle(toolbar).position === 'static') {
        toolbar.style.position = 'relative';
    }

    const dot = document.createElement('span');
    dot.className = 'tac-status-dot';
    dot.title = 'TagComplete: Loading tags...';
    dot.style.cssText = `
        position: absolute !important;
        right: 8px !important;
        top: 50% !important;
        transform: translateY(-50%) !important;
        width: 10px !important;
        height: 10px !important;
        min-width: 10px !important;
        max-width: 10px !important;
        border-radius: 50% !important;
        background: #f59e0b !important;
        box-shadow: 0 0 5px rgba(245,158,11,0.8) !important;
        border: 2px solid rgba(255,255,255,0.15) !important;
        transition: background 0.3s, box-shadow 0.3s !important;
        pointer-events: none !important;
        z-index: 10 !important;
        flex: none !important;
    `;
    toolbar.appendChild(dot);
    tacStatusDot = dot;
}

function updateTacStatusDot(state) {
    if (!tacStatusDot) return;
    switch (state) {
        case 'ready':
            tacStatusDot.style.background = '#22c55e';
            tacStatusDot.style.boxShadow = '0 0 5px rgba(34, 197, 94, 0.8)';
            tacStatusDot.title = 'TagComplete: Ready';
            break;
        case 'error':
            tacStatusDot.style.background = '#ef4444';
            tacStatusDot.style.boxShadow = '0 0 5px rgba(239, 68, 68, 0.8)';
            tacStatusDot.title = 'TagComplete: Error loading tags';
            break;
        default:
            tacStatusDot.style.background = '#f59e0b';
            tacStatusDot.style.boxShadow = '0 0 5px rgba(245, 158, 11, 0.8)';
            tacStatusDot.title = 'TagComplete: Loading tags...';
    }
}
var tacLoading = false;

// Mirror applied settings to our internal config. Forge Neo calls this every time the
// settings JSON is written, even if nothing changed, so compare our own options first.
let lastTacOptions = null;
onOptionsChanged(() => {
    const tacOptions = JSON.stringify(Object.entries(opts).filter(([key]) => key.startsWith("tac_")));
    if (tacOptions === lastTacOptions) return;
    lastTacOptions = tacOptions;
    if (TAC_CFG) syncOptions();
});

onUiUpdate(async () => {
    if (tacLoading) return;
    if (Object.keys(opts).length === 0) return;
    // If TAC was already initialized but the DOM was cleared (e.g. after a Forge Neo server
    // restart where the browser reconnects without a full page reload), reset state so we
    // can re-initialize cleanly. Fixes: no init on 2nd WebUI launch (#328).
    if (TAC_CFG && !gradioApp().querySelector('.autocompleteParent')) {
        TAC_CFG = null;
        allTags = [];
        tagsLoaded = false;
        embeddings = [];
        loras = [];
        lycos = [];
    }
    if (TAC_CFG) return;
    tacLoading = true;
    // Get our tag base path from the temp file.
    // .trim() guards against any trailing whitespace/newline (#302 hardening).
    tagBasePath = (await readFile(`tmp/tagAutocompletePath.txt`))?.trim();
    // Load config from webui opts
    await syncOptions();
    // Await setup() so tacLoading stays true until fully done (#328).
    await setup();
    tacLoading = false;
});

// Gradio 6 (reForge) renders img2img and other tabs only when they are first opened, after setup():
// the text areas that appeared since then get their autocomplete on the next UI update (it is added once per area)
if (typeof onAfterUiUpdate === "function") {
    onAfterUiUpdate(() => {
        if (!TAC_CFG || tacLoading) return;
        getTextAreas().forEach(area => addAutocompleteToArea(area));
    });
}
