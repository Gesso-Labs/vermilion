/* Design Studio: the agent panel. A chat UI connected over WebSocket to the agent server
   (server/agent), which runs an omp agent session; the agent's design_* tool calls come back here
   and run against the live document. */
import { S } from "../engine/core";

const AGENT_URL = process.env.NEXT_PUBLIC_AGENT_URL || "ws://localhost:4317/ws";
let everConnected = false;
const TOOL_LABELS = {
  design_read: "Reading the design",
  design_render: "Looking at the design",
  design_write: "Building the design",
  design_insert: "Adding layers",
  design_replace: "Reworking a layer",
  design_update: "Editing layers",
  design_delete: "Deleting layers",
  design_arrange: "Arranging layers",
  design_artboard: "Changing the artboard",
  design_add_image: "Placing an image",
  design_lint: "Checking quality",
  design_undo: "Undoing",
  web_search: "Searching the web",
  todo: "Planning",
  generate_image: "Generating an image",
  find_product_images: "Finding product photos",
};
const SUGGESTIONS = [
  "Design an Instagram post (1080×1080) launching the Nike React Gato: bold, sporty, premium.",
  "Critique this design, then apply your top 3 improvements.",
  "Make the current design feel more premium without changing the copy.",
  'Create a YouTube thumbnail: "I tested 10 indoor football shoes".',
];

let ws = null;
let connected = false;
let busy = false;
let state = { models: [], transcript: [], thinkingLevels: [] };
let last = null; // the block currently receiving streamed text: { kind, el, text }
let runSnapshot = null;
let includeSelection = true;
let attachments = []; // { data, mimeType, url }
const toolCards = new Map();
let el = {};

// ---------- Markdown (small, safe subset) ----------
function inline(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

function markdown(src) {
  const codeBlocks = [];
  const text = S.escapeHtml(src).replace(/```[\w-]*\n?([\s\S]*?)(```|$)/g, (_, code) => {
    codeBlocks.push(`<pre><code>${code}</code></pre>`);
    return `\u0000${codeBlocks.length - 1}\u0000`;
  });
  const out = [];
  let list = null;
  let para = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join("<br>"))}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const line of text.split("\n")) {
    const code = /^\u0000(\d+)\u0000$/.exec(line.trim());
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (code) {
      flushPara();
      closeList();
      out.push(codeBlocks[Number(code[1])]);
    } else if (heading) {
      flushPara();
      closeList();
      out.push(`<h4>${inline(heading[2])}</h4>`);
    } else if (bullet || numbered) {
      flushPara();
      const kind = bullet ? "ul" : "ol";
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline((bullet || numbered)[1])}</li>`);
    } else if (!line.trim()) {
      flushPara();
      closeList();
    } else {
      closeList();
      para.push(line);
    }
  }
  flushPara();
  closeList();
  return out.join("").replace(/\u0000(\d+)\u0000/g, (_, i) => codeBlocks[Number(i)]);
}

// ---------- Transcript rendering ----------
const nearBottom = () => el.log.scrollHeight - el.log.scrollTop - el.log.clientHeight < 80;
const scrollDown = (force = false) => {
  if (force || nearBottom()) requestAnimationFrame(() => (el.log.scrollTop = el.log.scrollHeight));
};

function append(node) {
  const stick = nearBottom();
  el.log.insertBefore(node, el.working);
  if (stick) scrollDown(true);
  el.empty.hidden = true;
  return node;
}

const imageSrc = (img) => `data:${img.mimeType};base64,${img.data}`;

function addUser(text, images = []) {
  last = null;
  append(
    S.h(
      "div",
      { class: "msg user" },
      images.length
        ? S.h(
            "div",
            { class: "msg-images" },
            images.map((i) => S.h("img", { src: i.url || imageSrc(i), alt: "Attached image" })),
          )
        : null,
      text ? S.h("div", { class: "msg-text" }, text) : null,
    ),
  );
}

function addStream(kind, delta) {
  if (!last || last.kind !== kind) {
    const body = S.h("div", { class: "msg-text" });
    const node =
      kind === "thinking"
        ? S.h("details", { class: "msg thinking" }, S.h("summary", {}, "Thinking"), body)
        : S.h("div", { class: "msg assistant" }, body);
    append(node);
    last = { kind, node, body, text: "", raf: 0 };
  }
  const block = last;
  block.text += delta;
  if (!block.raf) {
    block.raf = requestAnimationFrame(() => {
      block.raf = 0;
      const stick = nearBottom();
      if (block.kind === "thinking") block.body.textContent = block.text;
      else block.body.innerHTML = markdown(block.text);
      if (stick) scrollDown(true);
    });
  }
}

function summarizeArgs(name, args = {}) {
  if (name === "design_update" && Array.isArray(args.changes)) return args.changes.map((c) => c.id).join(", ");
  if (name === "design_delete" || name === "design_arrange") return [args.action, ...(args.ids || [])].filter(Boolean).join(" ");
  if (name === "design_render") return [args.layer_id && `zoom ${args.layer_id}`, args.annotate && "annotated"].filter(Boolean).join(", ");
  if (name === "web_search") return args.query || "";
  if (name === "generate_image") return args.subject || "";
  if (name === "design_add_image") return args.name || "";
  return "";
}

function addTool({ id, name, args, intent, status = "running", text, images }) {
  last = null;
  const detail = S.h("div", { class: "tool-detail", hidden: true });
  const card = S.h(
    "div",
    { class: `tool-card ${status}` },
    S.h(
      "button",
      { class: "tool-head", onclick: () => (detail.hidden = !detail.hidden) },
      S.h("span", { class: "tool-status" }),
      S.h("span", { class: "tool-label" }, TOOL_LABELS[name] || name),
      S.h("span", { class: "tool-intent" }, intent || summarizeArgs(name, args)),
    ),
    detail,
    S.h("div", { class: "tool-images" }),
  );
  detail.append(S.h("div", { class: "tool-sub" }, "Input"), S.h("pre", {}, JSON.stringify(args ?? {}, null, 2)));
  toolCards.set(id, { card, detail, name });
  append(card);
  if (status !== "running") finishTool({ id, isError: status === "error", text, images });
}

function finishTool({ id, isError, text, images }) {
  const entry = toolCards.get(id);
  if (!entry) return;
  entry.card.classList.remove("running");
  entry.card.classList.add(isError ? "error" : "done");
  if (text) entry.detail.append(S.h("div", { class: "tool-sub" }, isError ? "Error" : "Result"), S.h("pre", {}, text));
  if (isError && text) entry.card.querySelector(".tool-intent").textContent = text.split("\n")[0].slice(0, 140);
  const host = entry.card.querySelector(".tool-images");
  for (const img of images || []) {
    const src = imageSrc(img);
    host.append(
      S.h("img", {
        src,
        alt: "Tool image",
        title: "Open full size",
        onclick: () => window.open().document.write(`<img src="${src}" style="max-width:100%">`),
      }),
    );
  }
  scrollDown();
}

function addNotice(text, kind = "notice") {
  last = null;
  append(S.h("div", { class: `msg ${kind}` }, text));
}

function addRunFooter(cost, snapshot) {
  const changed = snapshot != null && snapshot !== S.history.current;
  if (!changed && !cost) return;
  const footer = S.h("div", { class: "run-footer" });
  if (cost) footer.append(S.h("span", {}, `$${cost.toFixed(cost < 0.1 ? 3 : 2)}`));
  if (changed) {
    footer.append(
      S.h(
        "button",
        {
          class: "link-btn",
          title: "Restore the design as it was before this request (undoable)",
          onclick: (e) => {
            S.applyArtboardHTML(snapshot);
            S.setSelection([]);
            S.commit();
            e.target.replaceWith(S.h("span", {}, "Reverted"));
            S.toast("Reverted the agent's changes. Ctrl+Z brings them back.");
          },
        },
        "Revert these changes",
      ),
    );
  }
  append(footer);
}

function renderTranscript(items) {
  for (const n of [...el.log.children]) if (n !== el.working && n !== el.empty) n.remove();
  toolCards.clear();
  last = null;
  for (const item of items || []) {
    if (item.kind === "user") addUser(item.text, item.images);
    else if (item.kind === "text") addStream("text", item.text);
    else if (item.kind === "thinking") addStream("thinking", item.text);
    else if (item.kind === "tool") addTool(item);
    else if (item.kind === "error") addNotice(item.text, "error");
  }
  last = null;
  el.empty.hidden = !!(items && items.length);
  scrollDown(true);
}

// ---------- Header & composer ----------
function renderConfig() {
  const groups = new Map();
  for (const m of state.models || []) {
    if (!groups.has(m.provider)) groups.set(m.provider, []);
    groups.get(m.provider).push(m);
  }
  el.model.replaceChildren(
    ...[...groups].map(([provider, models]) =>
      S.h(
        "optgroup",
        { label: provider },
        models.map((m) => S.h("option", { value: `${m.provider}/${m.id}` }, `${m.name}${m.vision ? "" : " (can't see images)"}`)),
      ),
    ),
  );
  if (state.model) el.model.value = `${state.model.provider}/${state.model.id}`;
  el.thinking.replaceChildren(...(state.thinkingLevels || []).map((l) => S.h("option", { value: l }, `Thinking: ${l}`)));
  el.thinking.value = state.thinking || "auto";
  const current = (state.models || []).find((m) => state.model && m.provider === state.model.provider && m.id === state.model.id);
  el.visionWarning.hidden = !current || current.vision;
}

function setBusy(value) {
  busy = value;
  el.working.hidden = !busy;
  updateSendButton();
  if (busy) scrollDown();
}

function updateSendButton() {
  const hasText = !!el.input.value.trim() || attachments.length > 0;
  el.send.textContent = busy ? (hasText ? "Steer" : "Stop") : "Send";
  el.send.classList.toggle("danger", busy && !hasText);
  el.send.disabled = !connected || (!busy && !hasText);
  el.send.title = busy ? (hasText ? "Send this now to redirect the agent while it works" : "Stop the agent") : "Send (Enter)";
}

function renderContext() {
  const sel = S.getSelection();
  el.context.replaceChildren();
  if (!sel.length) return;
  const label = sel.length === 1 ? `Selection: ${S.nameOf(sel[0])}` : `Selection: ${sel.length} layers`;
  el.context.append(
    S.h(
      "button",
      {
        class: "chip" + (includeSelection ? " on" : ""),
        title: includeSelection
          ? "The agent will focus on the selected layers (click to turn off)"
          : "Click to tell the agent about the selection",
        onclick: () => {
          includeSelection = !includeSelection;
          renderContext();
        },
      },
      S.icon(includeSelection ? "link" : "close", 12),
      label,
    ),
  );
}

function renderAttachments() {
  el.attachments.replaceChildren(
    ...attachments.map((a, i) =>
      S.h(
        "div",
        { class: "attachment" },
        S.h("img", { src: a.url, alt: "Attachment" }),
        S.h(
          "button",
          {
            title: "Remove",
            onclick: () => {
              attachments.splice(i, 1);
              renderAttachments();
            },
          },
          S.icon("close", 10),
        ),
      ),
    ),
  );
  updateSendButton();
}

async function addAttachments(files) {
  for (const file of files) {
    if (!file.type.startsWith("image/")) continue;
    try {
      const { src } = await S.prepareImage(await S.readAsDataURL(file), 1568);
      const [, mimeType, data] = /^data:([^;]+);base64,(.*)$/.exec(src) || [];
      if (data) attachments.push({ data, mimeType, url: src });
    } catch (err) {
      S.toast(err.message, "error");
    }
  }
  renderAttachments();
}

function contextText() {
  const { w, h } = S.artboardSize();
  const lines = [`Artboard: "${S.artboard.dataset.name || "Untitled"}" ${w}×${h}px with ${S.allLayers().length} layers.`];
  const sel = S.getSelection();
  if (includeSelection && sel.length) {
    lines.push(`Selected layers: ${sel.map((e) => `${e.id} ("${S.nameOf(e)}", ${S.typeOf(e)})`).join(", ")}.`);
  }
  return lines.join("\n");
}

function send() {
  const text = el.input.value.trim();
  if (busy && !text && !attachments.length) {
    ws?.send(JSON.stringify({ type: "abort" }));
    return;
  }
  if (!connected || (!text && !attachments.length)) return;
  const images = attachments.map(({ data, mimeType }) => ({ data, mimeType }));
  addUser(text, attachments);
  ws.send(JSON.stringify({ type: "prompt", text: text || "Use the attached image(s) as the brief.", images, context: contextText() }));
  el.input.value = "";
  attachments = [];
  renderAttachments();
  autosize();
  if (!busy) setBusy(true);
}

function autosize() {
  el.input.style.height = "auto";
  el.input.style.height = `${Math.min(el.input.scrollHeight, 200)}px`;
}

// ---------- Connection ----------
function setConnection(ok, message) {
  connected = ok;
  el.conn.classList.toggle("ok", ok);
  el.conn.title = ok ? `Connected to the agent (${state.harness || "omp"})` : "Agent server not connected";
  el.offline.hidden = ok;
  if (message) el.offlineText.textContent = message;
  updateSendButton();
}

async function onToolCall(msg) {
  let reply;
  try {
    reply = { type: "tool_result", id: msg.id, result: await S.runAgentTool(msg.name, msg.args) };
  } catch (err) {
    reply = { type: "tool_result", id: msg.id, error: err?.message || String(err) };
  }
  ws?.send(JSON.stringify(reply));
}

function onMessage(msg) {
  switch (msg.type) {
    case "state":
      state = { ...state, ...msg };
      renderConfig();
      if (msg.transcript) renderTranscript(msg.transcript);
      setBusy(!!msg.busy);
      break;
    case "tool_call":
      onToolCall(msg);
      break;
    case "run_start":
      runSnapshot = S.history.current;
      setBusy(true);
      break;
    case "text_delta":
      addStream("text", msg.delta);
      break;
    case "thinking_delta":
      addStream("thinking", msg.delta);
      break;
    case "assistant_end":
      last = null;
      break;
    case "tool_start":
      addTool(msg);
      break;
    case "tool_end":
      finishTool(msg);
      break;
    case "run_end":
      setBusy(false);
      addRunFooter(msg.cost, runSnapshot);
      runSnapshot = null;
      break;
    case "notice":
      addNotice(msg.text);
      break;
    case "error":
      addNotice(msg.message, "error");
      break;
  }
}

function connect() {
  ws = new WebSocket(AGENT_URL);
  ws.onopen = () => {
    everConnected = true;
    setConnection(true);
  };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    ws = null;
    setBusy(false);
    setConnection(
      false,
      everConnected
        ? "Lost the connection to the agent server. Reconnecting…"
        : `The agent server isn't running (${AGENT_URL}).\n\nStart it with:\n  bun run dev:agent\n\nor start everything with:\n  bun run dev`,
    );
    setTimeout(connect, 2000);
  };
}

// ---------- Panel ----------
S.toggleAgentPanel = (open = !S.$(".studio").classList.contains("agent-open")) => {
  S.$(".studio").classList.toggle("agent-open", open);
  S.settings.agentOpen = open;
  S.saveSettings();
  S.$("#agentToggle").classList.toggle("active", open);
  if (open) requestAnimationFrame(() => el.input.focus());
};

S.initAgentPanel = () => {
  el = {
    log: S.$("#agentLog"),
    input: S.$("#agentInput"),
    send: S.$("#agentSend"),
    model: S.$("#agentModel"),
    thinking: S.$("#agentThinking"),
    conn: S.$("#agentConn"),
    context: S.$("#agentContext"),
    attachments: S.$("#agentAttachments"),
    offline: S.$("#agentOffline"),
    offlineText: S.$("#agentOfflineText"),
    visionWarning: S.$("#agentVision"),
  };
  el.working = S.h("div", { class: "working", hidden: true }, S.h("span", { class: "dots" }), "Working");
  el.empty = S.h(
    "div",
    { class: "agent-empty" },
    S.h("div", { class: "agent-empty-title" }, S.icon("sparkles", 22), "What should we design?"),
    S.h(
      "p",
      {},
      "Describe a design or a change. The agent builds it on the canvas, looks at the result and refines it. Every change can be undone.",
    ),
    SUGGESTIONS.map((s) =>
      S.h(
        "button",
        {
          class: "suggestion",
          onclick: () => {
            el.input.value = s;
            autosize();
            updateSendButton();
            el.input.focus();
          },
        },
        s,
      ),
    ),
  );
  el.log.append(el.empty, el.working);

  S.$("#agentIcon").replaceChildren(S.icon("sparkles", 16));
  S.$("#agentNew").replaceChildren(S.icon("plus", 15));
  S.$("#agentClose").replaceChildren(S.icon("close", 15));
  S.$("#agentAttach").replaceChildren(S.icon("image", 16));
  S.$("#agentToggle").prepend(S.icon("sparkles", 16));

  el.send.addEventListener("click", send);
  el.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });
  el.input.addEventListener("input", () => {
    autosize();
    updateSendButton();
  });
  el.input.addEventListener("paste", (e) => {
    const files = [...e.clipboardData.items]
      .filter((i) => i.kind === "file")
      .map((i) => i.getAsFile())
      .filter(Boolean);
    if (files.length) {
      e.preventDefault();
      addAttachments(files);
    }
  });
  const composer = S.$(".agent-composer");
  composer.addEventListener("dragover", (e) => {
    if ([...e.dataTransfer.types].includes("Files")) e.preventDefault();
  });
  composer.addEventListener("drop", (e) => {
    e.preventDefault();
    addAttachments([...e.dataTransfer.files]);
  });
  S.$("#agentAttach").addEventListener("click", async () => addAttachments(await S.pickFiles("image/*", true)));
  S.$("#agentNew").addEventListener("click", () => {
    if (!connected) return;
    ws.send(JSON.stringify({ type: "new_chat" }));
    attachments = [];
    renderAttachments();
  });
  S.$("#agentClose").addEventListener("click", () => S.toggleAgentPanel(false));
  S.$("#agentToggle").addEventListener("click", () => S.toggleAgentPanel());
  el.model.addEventListener("change", () => {
    const [provider, ...rest] = el.model.value.split("/");
    ws?.send(JSON.stringify({ type: "set_model", provider, id: rest.join("/") }));
  });
  el.thinking.addEventListener("change", () => ws?.send(JSON.stringify({ type: "set_thinking", level: el.thinking.value })));

  S.on("selection", renderContext);
  S.toggleAgentPanel(S.settings.agentOpen);
  renderContext();
  setConnection(false, "Connecting to the agent server…");
  connect();
};
