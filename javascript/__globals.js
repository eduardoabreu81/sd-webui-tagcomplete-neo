// Core components
var TAC_CFG = null;
var tagBasePath = "";
var modelKeywordPath = "";
var tacSelfTrigger = false;

// Tag completion data loaded from files
var allTags = [];
var translations = new Map();
var extras = [];
// Same for tag-likes
var wildcardFiles = [];
var wildcardExtFiles = [];
var yamlWildcards = [];
var umiWildcards = [];
var embeddings = [];
var loras = [];
var lycos = [];
var modelKeywordDict = new Map();
var chants = [];
var styleNames = [];

// Selected model info for black/whitelisting
var currentModelHash = "";
var currentModelName = "";
// Whether the current checkpoint was detected as ANIMA-based (for artist tag '@' prefixing)
var currentModelIsAnima = false;
// Each Forge Neo UI preset's architecture by the name its dropdown shows (tacapi/v1/preset-archs).
// Empty on a Forge Neo from before the preset rewrite, where the dropdown shows the architecture.
var uiPresetArchs = {};
// Preset names already looked up again because the map above did not have them
const uiPresetArchsAsked = new Set();

// Current results
var results = [];
var resultCount = 0;

// Relevant for parsing
var previousTags = [];
var tagword = "";
var originalTagword = "";
let hideBlocked = false;
// Bumped by every autocomplete run and by anything that closes or consumes the list. A run that
// was overtaken while it awaited (parsers, use counts) drops its results instead of showing them (#9)
let autocompleteRun = 0;

// Tag selection for keyboard navigation
var selectedTag = null;
var oldSelectedTag = null;
var resultCountBeforeNormalTags = 0;

// Lora keyword undo/redo history
var textBeforeKeywordInsertion = "";
var textAfterKeywordInsertion = "";
var lastEditWasKeywordInsertion = false;
var keywordInsertionUndone = false;

// UMI
var umiPreviousTags = [];

/// Extendability system:
/// Provides "queues" for other files of the script (or really any js)
/// to add functions to be called at certain points in the script.
/// Similar to a callback system, but primitive.

// Queues
const QUEUE_AFTER_INSERT = [];
const QUEUE_AFTER_SETUP = [];
const QUEUE_FILE_LOAD = [];
const QUEUE_AFTER_CONFIG_CHANGE = [];
const QUEUE_SANITIZE = [];

// List of parsers to try
const PARSERS = [];