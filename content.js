const MAX_TWEET_LENGTH = 280;
const COMPOSER_SELECTOR = '[data-testid^="tweetTextarea_"][contenteditable="true"]';
const SEND_BUTTON_SELECTOR = [
  '[role="button"][data-testid="tweetButton"]',
  '[role="button"][data-testid="tweetButtonInline"]',
  '[data-testid="tweetButtonInline"]',
  '[data-testid="tweetButton"]',
  '[data-testid="tweetButtonDraft"]'
].join(", ");
const DISPOSAL_CLEAR_DELAY_MS = 880;
const DISPOSAL_DURATION_MS = 13600;
const STAMP_FADE_DURATION_MS = 720;
const STAMP_FADE_LEAD_MS = 1600;
const STAMP_MESSAGES = [
  "GARBAGE DISPOSED",
  "FUCK YOU, NOT TODAY",
  "UNCERTIFIED",
  "UNPROCESSABLE CONTENT",
  "BACK TO DRAFTS",
  "THOUGHT REJECTED",
  "PUSHED IT PAST THE LIMIT"
];
const graphemeSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

const state = {
  activeRenderer: null,
  animationActive: false,
  lastFocusedComposer: null
};

document.addEventListener("focusin", handleFocusIn, true);
document.addEventListener("pointerdown", handleSendPointerDown, true);
document.addEventListener("click", handleSendClick, true);
document.addEventListener("submit", handleSubmit, true);
document.addEventListener("keydown", handleComposerShortcut, true);

function handleFocusIn(event) {
  const composer = getComposerFromNode(event.target);
  if (composer) {
    state.lastFocusedComposer = composer;
  }
}

function handleSendPointerDown(event) {
  const sendButton = getSendButtonFromEvent(event);
  if (!sendButton) {
    return;
  }

  interceptOversizedPost(event, sendButton);
}

function handleSendClick(event) {
  const sendButton = getSendButtonFromEvent(event);
  if (!sendButton) {
    return;
  }

  interceptOversizedPost(event, sendButton);
}

function handleSubmit(event) {
  interceptOversizedPost(event, event.submitter || event.target);
}

function handleComposerShortcut(event) {
  const composer = resolveComposer(event.target);
  if (!composer) {
    return;
  }

  if (isManualDisposalShortcut(event)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    event.stopPropagation();

    triggerGarbageDisposal(composer);
    return;
  }

  if (isSendShortcut(event)) {
    interceptOversizedPost(event, composer);
  }
}

function interceptOversizedPost(event, triggerNode) {
  const composer = resolveComposer(triggerNode);
  if (!composer) {
    return;
  }

  const text = getComposerText(composer);
  const currentLength = countCharacters(text);
  if (currentLength <= MAX_TWEET_LENGTH) {
    return;
  }

  event.preventDefault();
  event.stopImmediatePropagation();
  event.stopPropagation();

  triggerGarbageDisposal(composer, text, currentLength);
}

function resolveComposer(triggerNode) {
  const fromSelection = getComposerFromNode(document.getSelection()?.anchorNode);
  if (fromSelection) {
    return fromSelection;
  }

  if (triggerNode instanceof Element) {
    const scopedRoot = triggerNode.closest('[role="dialog"], article, main, section');
    const scopedComposer = scopedRoot?.querySelector(COMPOSER_SELECTOR);
    if (scopedComposer) {
      return scopedComposer;
    }
  }

  if (state.lastFocusedComposer?.isConnected) {
    return state.lastFocusedComposer;
  }

  return document.querySelector(`${COMPOSER_SELECTOR}:focus`) || document.querySelector(COMPOSER_SELECTOR);
}

function getComposerFromNode(node) {
  if (!node) {
    return null;
  }

  const element = node instanceof Element ? node : node.parentElement;
  if (!element) {
    return null;
  }

  if (element.matches?.(COMPOSER_SELECTOR)) {
    return element;
  }

  return element.closest?.(COMPOSER_SELECTOR) || null;
}

function getSendButtonFromEvent(event) {
  return event.target instanceof Element
    ? event.target.closest(SEND_BUTTON_SELECTOR)
    : null;
}

function getComposerText(composer) {
  return (composer.innerText || composer.textContent || "")
    .replace(/\u00A0/g, " ")
    .replace(/\u200B/g, "")
    .replace(/\r/g, "");
}

function countCharacters(text) {
  if (graphemeSegmenter) {
    let count = 0;
    for (const _segment of graphemeSegmenter.segment(text)) {
      count += 1;
    }
    return count;
  }

  return Array.from(text).length;
}

function isSendShortcut(event) {
  return event.key === "Enter" && !event.shiftKey && (event.metaKey || event.ctrlKey);
}

function isManualDisposalShortcut(event) {
  return event.key === "Enter" && event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
}

function triggerGarbageDisposal(composer, text = getComposerText(composer), currentLength = countCharacters(text)) {
  runGarbageDisposal({
    composer,
    text,
    currentLength
  });
}

function runGarbageDisposal({ composer, text, currentLength }) {
  if (state.animationActive || !document.body) {
    return;
  }

  state.animationActive = true;

  const overlay = createOverlay(currentLength);
  const canvas = overlay.querySelector(".gd-shader-canvas");
  const fireCanvas = overlay.querySelector(".gd-fire-canvas");
  const stamp = overlay.querySelector(".gd-stamp");
  const counter = overlay.querySelector(".gd-counter");

  document.body.appendChild(overlay);
  composer.classList.add("gd-composer-hit");

  let renderer = null;
  try {
    const RendererClass = globalThis.GarbageDisposalWebGLRenderer;
    if (RendererClass && canvas) {
      renderer = new RendererClass({
        canvas,
        fireCanvas,
        composer,
        text,
        durationMs: DISPOSAL_DURATION_MS
      });
      renderer.start();
    }
  } catch (error) {
    stamp?.classList.add("gd-stamp--fallback");
    counter?.classList.add("gd-counter--fallback");
    console.error("Garbage Disposal renderer failed to initialize.", error);
  }

  state.activeRenderer = renderer;

  window.setTimeout(() => {
    clearComposerDraft(composer);
  }, DISPOSAL_CLEAR_DELAY_MS);

  window.setTimeout(() => {
    composer.classList.remove("gd-composer-hit");
  }, 900);

  window.setTimeout(() => {
    state.activeRenderer?.destroy?.();
    state.activeRenderer = null;
    overlay.remove();
    state.animationActive = false;
  }, DISPOSAL_DURATION_MS);
}

function createOverlay(currentLength) {
  const overlay = document.createElement("div");
  overlay.className = "gd-overlay";
  overlay.setAttribute("aria-hidden", "true");

  const fireCanvas = document.createElement("canvas");
  fireCanvas.className = "gd-fire-canvas";
  overlay.appendChild(fireCanvas);

  const canvas = document.createElement("canvas");
  canvas.className = "gd-shader-canvas";
  overlay.appendChild(canvas);

  const stamp = document.createElement("div");
  stamp.className = "gd-stamp";
  stamp.textContent = chooseStampMessage();
  stamp.style.setProperty("--gd-stamp-fade-delay", `${Math.max(800, DISPOSAL_DURATION_MS - STAMP_FADE_LEAD_MS - STAMP_FADE_DURATION_MS)}ms`);
  overlay.appendChild(stamp);

  const counter = document.createElement("div");
  counter.className = "gd-counter";
  counter.textContent = `${currentLength}/${MAX_TWEET_LENGTH}`;
  overlay.appendChild(counter);

  return overlay;
}

function clearComposerDraft(composer) {
  if (!composer?.isConnected) {
    return;
  }

  composer.focus();
  dispatchInputEvent(composer, "beforeinput", "deleteByCut");

  const selection = window.getSelection();
  if (selection) {
    selection.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(composer);
    selection.addRange(range);
  }

  let deleted = false;

  try {
    deleted = document.execCommand("delete");
  } catch {
    deleted = false;
  }

  if (!deleted) {
    composer.textContent = "";
  }

  composer.innerHTML = "";
  composer.appendChild(document.createElement("br"));

  if (selection) {
    selection.removeAllRanges();
    const caretRange = document.createRange();
    caretRange.selectNodeContents(composer);
    caretRange.collapse(true);
    selection.addRange(caretRange);
  }

  dispatchInputEvent(composer, "input", "deleteByCut");
  composer.dispatchEvent(new Event("change", { bubbles: true }));
}

function chooseStampMessage() {
  return STAMP_MESSAGES[Math.floor(Math.random() * STAMP_MESSAGES.length)] || STAMP_MESSAGES[0];
}

function dispatchInputEvent(target, type, inputType) {
  let event;

  try {
    event = new InputEvent(type, {
      bubbles: true,
      cancelable: type === "beforeinput",
      composed: true,
      inputType,
      data: null
    });
  } catch {
    event = new Event(type, {
      bubbles: true,
      cancelable: type === "beforeinput"
    });
  }

  target.dispatchEvent(event);
}
