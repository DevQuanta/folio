import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { FolioImage } from "./extensions/image.js";
import { WikiLink } from "./extensions/wikilink.js";
import { MathInline, MathBlock } from "./extensions/math.js";
import { MermaidPreview, resetMermaidCache } from "./extensions/mermaid.js";

const studio = document.querySelector("[data-studio]");
if (studio) boot(studio);

function boot(studio) {
  const initial = JSON.parse(document.getElementById("folio-note").textContent);
  const slug = studio.dataset.noteSlug;
  const theme = () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
  const titleEl = document.querySelector("#folio-title");
  const toolbar = studio.querySelector("[data-writing-toolbar]");
  const styleSelect = studio.querySelector("[data-style]");
  const saveStatus = document.querySelector("#save-status");
  const retry = document.querySelector("#retry-save");
  const loadStatus = studio.querySelector("[data-load-status]");
  const focusButton = studio.querySelector("[data-focus]");
  const sidebarToggle = studio.querySelector("[data-sidebar-toggle]");
  const imageDialog = studio.querySelector("[data-image-dialog]");
  const linkDialog = studio.querySelector("[data-link-dialog]");
  const menu = studio.querySelector("[data-wikilink-menu]");

  let editor;
  let ready = false;
  let etag = initial.etag;
  let lastBody = "";
  let lastTitle = titleEl.value.trim();
  let saveTimer = null;
  let saving = false;
  let uploading = false;
  let activeSelection = null;
  let selectedImage = null;
  let selectedImagePos = null;
  let inlineEditor = null;
  let wlState = null;
  let titles = [];

  fetch("/api/titles").then((r) => r.json()).then((d) => { titles = Array.isArray(d) ? d : []; }).catch(() => {});

  function initMermaid() {
    if (window.mermaid && window.FOLIO_MERMAID) window.mermaid.initialize(window.FOLIO_MERMAID(theme()));
  }
  initMermaid();

  // --- saving -----------------------------------------------------------
  const snapshot = () => ({ title: titleEl.value.trim(), body: editor ? editor.getMarkdown() : initial.body });
  const isDirty = () => { const s = snapshot(); return s.title !== lastTitle || s.body !== lastBody; };
  function announce(state, message) {
    saveStatus.dataset.state = state;
    saveStatus.textContent = message;
    retry.hidden = state !== "error" && state !== "conflict";
  }
  function schedule() {
    clearTimeout(saveTimer);
    if (saving) return;
    if (!isDirty()) { announce("saved", "Saved"); return; }
    announce("pending", "Unsaved changes");
    saveTimer = setTimeout(save, 700);
  }
  async function save() {
    clearTimeout(saveTimer);
    if (saving || !isDirty()) return;
    const sent = snapshot();
    saving = true;
    announce("saving", "Saving…");
    try {
      const response = await fetch(`/api/notes/${slug}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ title: sent.title, body: sent.body, etag }),
      });
      if (response.status === 409) { announce("conflict", "Changed on disk — reload to continue."); return; }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        announce("error", "Not saved. " + (data.detail || data.error || "Try again."));
        return;
      }
      const data = await response.json();
      etag = data.etag;
      lastBody = sent.body;
      lastTitle = sent.title;
      announce("saved", isDirty() ? "Unsaved changes" : "Saved");
    } catch {
      announce("error", "Not saved. Retry when connected.");
    } finally {
      saving = false;
      if (isDirty() && saveStatus.dataset.state !== "conflict") schedule();
    }
  }
  retry.addEventListener("click", save);

  // --- stats and outline ------------------------------------------------
  function updateStats() {
    if (!editor) return;
    const text = editor.getText({ blockSeparator: "\n" }).trim();
    const words = text ? text.split(/\s+/u).length : 0;
    studio.querySelector("[data-word-count]").textContent = words + (words === 1 ? " word" : " words");
    studio.querySelector("[data-reading-time]").textContent = words ? (words < 200 ? "< 1 min" : Math.ceil(words / 200) + " min") : "0 min";
  }
  function updateOutline() {
    const list = studio.querySelector("[data-outline]");
    if (!list || !editor) return;
    const items = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "heading") items.push({ level: node.attrs.level, text: node.textContent, pos });
      return true;
    });
    if (!items.length) { list.innerHTML = '<li class="context-empty">No headings yet.</li>'; return; }
    list.innerHTML = "";
    for (const item of items) {
      const li = document.createElement("li");
      li.className = "outline-item outline-level-" + item.level;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = item.text || "(untitled)";
      button.addEventListener("click", () => editor.chain().focus().setTextSelection(item.pos + 1).scrollIntoView().run());
      li.appendChild(button);
      list.appendChild(li);
    }
  }

  const commands = {
    undo: "undo", redo: "redo", bold: "toggleBold", italic: "toggleItalic", strike: "toggleStrike",
    code: "toggleCode", bulletList: "toggleBulletList", orderedList: "toggleOrderedList",
    taskList: "toggleTaskList", blockquote: "toggleBlockquote", codeBlock: "toggleCodeBlock",
    horizontalRule: "setHorizontalRule",
  };
  function updateToolbar() {
    if (!editor) return;
    for (const button of toolbar.querySelectorAll("[data-command]")) {
      const key = button.dataset.command;
      if (key === "undo" || key === "redo") { button.disabled = !editor.can()[key](); continue; }
      if (key === "table") continue;
      if (button.hasAttribute("aria-pressed")) button.setAttribute("aria-pressed", String(editor.isActive(key)));
    }
    let style = "paragraph";
    if (editor.isActive("codeBlock")) style = "code";
    else if (editor.isActive("blockquote")) style = "quote";
    else if (editor.isActive("heading")) style = String(editor.getAttributes("heading").level);
    styleSelect.value = style;
  }

  // --- inline LaTeX editing --------------------------------------------
  function closeInlineEditor(commit) {
    const state = inlineEditor;
    if (!state) return;
    inlineEditor = null;
    const value = state.el.querySelector("input").value;
    state.dom?.classList.remove("tiptap-mathematics-editing");
    state.el.remove();
    if (commit) {
      const latex = value.trim();
      if (latex && latex !== state.original) {
        const chain = editor.chain().focus().setNodeSelection(state.pos);
        (state.kind === "inline" ? chain.updateInlineMath({ latex }) : chain.updateBlockMath({ latex })).run();
        return;
      }
    }
    editor.commands.focus();
  }
  function openInlineEditor(kind, node, pos) {
    closeInlineEditor(false);
    const coords = editor.view.coordsAtPos(pos);
    const el = document.createElement("div");
    el.className = "inline-editor";
    const input = document.createElement("input");
    input.type = "text";
    input.value = node.attrs.latex || "";
    input.setAttribute("aria-label", "LaTeX source");
    input.spellcheck = false;
    el.appendChild(input);
    document.body.appendChild(el);
    const rect = el.getBoundingClientRect();
    let left = coords.left;
    let top = coords.bottom + 8;
    if (left + rect.width > window.innerWidth - 12) left = window.innerWidth - rect.width - 12;
    if (top + rect.height > window.innerHeight - 12) top = coords.top - rect.height - 8;
    el.style.left = Math.max(12, left) + "px";
    el.style.top = Math.max(12, top) + "px";
    const dom = editor.view.nodeDOM(pos);
    if (dom instanceof HTMLElement) dom.classList.add("tiptap-mathematics-editing");
    inlineEditor = { el, pos, kind, original: node.attrs.latex, dom };
    input.focus();
    input.select();
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); closeInlineEditor(true); }
      else if (event.key === "Escape") { event.preventDefault(); closeInlineEditor(false); }
    });
    input.addEventListener("blur", () => closeInlineEditor(true));
  }
  const editMath = (kind) => (node, pos) => openInlineEditor(kind, node, pos);

  // --- image upload helpers --------------------------------------------
  async function uploadFile(file, alt) {
    const payload = new FormData();
    payload.set("image", file);
    payload.set("alt", alt || "");
    const response = await fetch(studio.dataset.uploadUrl, { method: "POST", body: payload, headers: { Accept: "application/json" } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.url) throw new Error(data.detail || "Upload failed.");
    return data.url;
  }
  const altFromName = (name) => (name || "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || "image";
  async function uploadAndInsert(files, pos) {
    for (const file of files) {
      try {
        const url = await uploadFile(file, altFromName(file.name));
        editor.chain().focus().insertContentAt(pos ?? editor.state.selection.from, { type: "image", attrs: { src: url, alt: altFromName(file.name) } }).run();
      } catch (error) {
        announce("error", error.message || "Image upload failed.");
      }
    }
  }

  try {
    editor = new Editor({
      element: studio.querySelector("#folio-editor"),
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4, 5, 6] },
          link: { openOnClick: false, autolink: false, linkOnPaste: false },
        }),
        Placeholder.configure({ placeholder: "Start writing…" }),
        Markdown.configure({ markedOptions: { gfm: true } }),
        Table.configure({ resizable: false }),
        TableRow, TableHeader, TableCell,
        TaskList, TaskItem.configure({ nested: true }),
        FolioImage,
        WikiLink,
        MathInline.configure({ katexOptions: { throwOnError: false }, onClick: editMath("inline") }),
        MathBlock.configure({ katexOptions: { throwOnError: false }, onClick: editMath("block") }),
        MermaidPreview,
      ],
      content: initial.body,
      contentType: "markdown",
      editable: true,
      editorProps: {
        attributes: {
          class: "manuscript-content", role: "textbox",
          "aria-label": "Note body", "aria-multiline": "true", spellcheck: "true",
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false;
          const files = Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith("image/"));
          if (!files.length) return false;
          event.preventDefault();
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          uploadAndInsert(files, at);
          return true;
        },
        handlePaste: (view, event) => {
          const files = Array.from(event.clipboardData?.files || []).filter((file) => file.type.startsWith("image/"));
          if (!files.length) return false;
          event.preventDefault();
          uploadAndInsert(files, view.state.selection.from);
          return true;
        },
        handleKeyDown: (view, event) => {
          if (wlState && wlState.items.length) {
            if (event.key === "ArrowDown") { wlState.selected = Math.min(wlState.selected + 1, wlState.items.length - 1); showMenu(); return true; }
            if (event.key === "ArrowUp") { wlState.selected = Math.max(wlState.selected - 1, 0); showMenu(); return true; }
            if (event.key === "Enter") { applyWikilink(wlState.items[wlState.selected]); return true; }
            if (event.key === "Escape") { hideMenu(); return true; }
          }
          return false;
        },
      },
      onCreate: () => {
        ready = true;
        lastBody = editor.getMarkdown();
        lastTitle = titleEl.value.trim();
        loadStatus.hidden = true;
        announce("saved", "Saved");
        updateStats();
        updateToolbar();
        updateOutline();
        loadBacklinks();
      },
      onUpdate: () => { schedule(); updateStats(); updateToolbar(); updateOutline(); computeWikilink(); },
      onSelectionUpdate: () => { updateToolbar(); computeWikilink(); },
      onBlur: () => hideMenu(),
    });
  } catch (error) {
    loadStatus.textContent = "The editor could not open this note. Reload the page.";
    loadStatus.setAttribute("role", "alert");
    return;
  }

  // --- toolbar ----------------------------------------------------------
  toolbar.addEventListener("mousedown", (event) => { if (event.target.closest("button")) event.preventDefault(); });
  toolbar.addEventListener("click", (event) => {
    const button = event.target.closest("[data-command]");
    if (!button || !ready) return;
    const key = button.dataset.command;
    const chain = editor.chain().focus();
    if (key === "table") chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    else if (commands[key]) chain[commands[key]]().run();
    else return;
    updateToolbar();
  });
  styleSelect.addEventListener("change", () => {
    if (!ready) return;
    const value = styleSelect.value;
    const chain = editor.chain().focus();
    if (value === "paragraph") { if (editor.isActive("blockquote")) chain.unsetBlockquote(); chain.setParagraph().run(); }
    else if (value === "quote") chain.toggleBlockquote().run();
    else if (value === "code") chain.toggleCodeBlock().run();
    else chain.setHeading({ level: Number(value) }).run();
    updateToolbar();
  });

  // --- title ------------------------------------------------------------
  function resizeTitle() {
    titleEl.style.height = "auto";
    titleEl.style.height = Math.max(titleEl.scrollHeight, 46) + "px";
  }
  titleEl.addEventListener("input", () => {
    if (/[\r\n]/.test(titleEl.value)) titleEl.value = titleEl.value.replace(/[\r\n]+/g, " ");
    resizeTitle();
    schedule();
  });
  titleEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); if (ready) editor.commands.focus("start"); }
  });
  resizeTitle();
  window.addEventListener("resize", resizeTitle);
  if (document.fonts?.ready) document.fonts.ready.then(resizeTitle);

  // --- focus, sidebar, theme -------------------------------------------
  const setSidebar = (open) => {
    studio.dataset.side = open ? "open" : "closed";
    sidebarToggle?.setAttribute("aria-pressed", String(open));
    try { localStorage.setItem("folio-sidebar", open ? "1" : "0"); } catch { /* ignore */ }
  };
  let sidebarOpen = false;
  try { sidebarOpen = localStorage.getItem("folio-sidebar") === "1"; } catch { sidebarOpen = false; }
  if (window.matchMedia("(min-width: 1280px)").matches && localStorage.getItem("folio-sidebar") === null) sidebarOpen = true;
  setSidebar(sidebarOpen);
  sidebarToggle?.addEventListener("click", () => setSidebar(studio.dataset.side !== "open"));

  function setFocus(on) {
    studio.dataset.focusMode = on ? "on" : "off";
    focusButton.setAttribute("aria-pressed", String(on));
    focusButton.setAttribute("aria-label", on ? "Exit focus mode" : "Enter focus mode");
    const label = focusButton.querySelector("[data-focus-label]");
    if (label) label.textContent = on ? "Exit focus" : "Focus";
    if (on && studio.requestFullscreen && document.fullscreenEnabled && !document.fullscreenElement) {
      studio.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    } else if (!on && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }
  focusButton.addEventListener("click", () => setFocus(studio.dataset.focusMode !== "on"));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && studio.dataset.focusMode === "on" && !imageDialog.open && !linkDialog.open) setFocus(false);
    if ((event.metaKey || event.ctrlKey) && event.key === "\\") { event.preventDefault(); setFocus(studio.dataset.focusMode !== "on"); }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); save(); }
  });
  window.addEventListener("folio:theme", () => {
    initMermaid();
    resetMermaidCache();
    if (editor) editor.view.dispatch(editor.state.tr.setMeta("mermaidRefresh", Date.now()));
  });

  // --- image dialog -----------------------------------------------------
  const imageStatus = studio.querySelector("[data-image-status]");
  const imageInsert = studio.querySelector("[data-image-insert]");
  const imageTitle = studio.querySelector("#image-dialog-title");
  const imageFile = studio.querySelector("#folio-image-file");
  const imageAlt = studio.querySelector("#folio-image-alt");
  const notice = (el, message, error = false) => { el.textContent = message; el.dataset.error = String(error); };
  function rememberSelection() { activeSelection = { from: editor.state.selection.from, to: editor.state.selection.to }; return activeSelection; }
  function restoreSelection(collapse = false) {
    if (!activeSelection) return editor.chain().focus();
    return editor.chain().focus().setTextSelection(collapse ? activeSelection.to : activeSelection);
  }
  function openImageDialog(existing, pos) {
    rememberSelection();
    selectedImage = existing || null;
    selectedImagePos = pos ?? null;
    imageFile.value = "";
    imageAlt.value = existing?.attrs.alt || "";
    notice(imageStatus, "");
    if (imageTitle) imageTitle.textContent = existing ? "Update image" : "Add an image";
    imageInsert.textContent = existing ? "Update image" : "Add image";
    imageDialog.showModal();
    (existing ? imageAlt : imageFile).focus();
  }
  studio.querySelector("[data-image-open]").addEventListener("click", () => { if (ready) openImageDialog(null, null); });
  studio.querySelector("[data-image-close]").addEventListener("click", () => { if (!uploading) { imageDialog.close(); editor.commands.focus(); } });
  imageDialog.addEventListener("cancel", (event) => { if (uploading) event.preventDefault(); });
  imageInsert.addEventListener("click", async () => {
    if (uploading || !editor) return;
    const file = imageFile.files[0];
    const description = imageAlt.value.trim();
    if (!selectedImage && !file) { notice(imageStatus, "Choose an image.", true); return; }
    if (!description) { notice(imageStatus, "Enter alternative text for the image.", true); return; }
    uploading = true;
    imageInsert.disabled = true;
    try {
      let src = selectedImage?.attrs.src || null;
      if (file) { notice(imageStatus, "Uploading…"); src = await uploadFile(file, description); }
      if (!src) throw new Error("This image is unavailable.");
      imageDialog.close();
      if (selectedImage && selectedImagePos !== null) {
        editor.chain().focus().setNodeSelection(selectedImagePos).updateAttributes("image", { src, alt: description }).run();
      } else {
        restoreSelection(true).insertContent({ type: "image", attrs: { src, alt: description } }).run();
      }
    } catch (error) {
      notice(imageStatus, error.message || "Image upload failed.", true);
    } finally {
      uploading = false;
      imageInsert.disabled = false;
    }
  });

  // Clicking an image opens the dialog to edit its alt text or replace it.
  studio.querySelector("#folio-editor").addEventListener("click", (event) => {
    const img = event.target.closest("img.folio-image");
    if (!img || !ready) return;
    let found = null;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "image" && editor.view.nodeDOM(pos) === img) { found = { node, pos }; return false; }
      return true;
    });
    if (found) openImageDialog(found.node, found.pos);
  });

  // --- link dialog ------------------------------------------------------
  const linkStatus = studio.querySelector("[data-link-status]");
  const linkURL = studio.querySelector("#folio-link-url");
  const linkLabel = studio.querySelector("#folio-link-label");
  const linkRemove = studio.querySelector("[data-link-remove]");
  function allowedURL(value) {
    if (typeof value !== "string" || value.length > 2048 || /[\x00-\x20\x7f\\]/.test(value)) return false;
    if (value.startsWith("#") || (value.startsWith("/") && !value.startsWith("//"))) return true;
    try {
      const url = new URL(value);
      return ((url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname))
        || (url.protocol === "mailto:" && Boolean(url.pathname));
    } catch { return false; }
  }
  studio.querySelector("[data-link-open]").addEventListener("click", () => {
    if (!ready) return;
    if (editor.isActive("link")) editor.commands.extendMarkRange("link");
    const { from, to } = rememberSelection();
    linkURL.value = editor.getAttributes("link").href || "";
    linkLabel.value = editor.state.doc.textBetween(from, to, " ");
    linkRemove.hidden = !editor.isActive("link");
    notice(linkStatus, "");
    linkDialog.showModal();
    linkURL.focus();
  });
  studio.querySelector("[data-link-close]").addEventListener("click", () => { linkDialog.close(); editor.commands.focus(); });
  studio.querySelector("[data-link-insert]").addEventListener("click", () => {
    const href = linkURL.value.trim();
    const label = linkLabel.value.trim() || href;
    if (!allowedURL(href)) { notice(linkStatus, "Enter a valid http, https or email link.", true); return; }
    linkDialog.close();
    restoreSelection().insertContent({ type: "text", text: label, marks: [{ type: "link", attrs: { href } }] }).run();
  });
  linkRemove.addEventListener("click", () => { linkDialog.close(); restoreSelection().unsetLink().run(); });
  for (const dialog of [imageDialog, linkDialog]) {
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.target.matches("input:not([type=file])")) {
        event.preventDefault();
        (dialog === imageDialog ? imageInsert : studio.querySelector("[data-link-insert]")).click();
      }
    });
  }

  // --- wiki-link suggestions -------------------------------------------
  function wikilinkQuery() {
    const { $from } = editor.state.selection;
    if (!$from || !$from.parent || !$from.parent.isTextblock) return null;
    const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
    const match = /\[\[([^\]\n|]*)$/.exec(before);
    if (!match) return null;
    return { from: $from.pos - match[0].length, to: $from.pos, query: match[1] };
  }
  function computeWikilink() {
    if (!ready) return;
    const q = wikilinkQuery();
    if (!q) { hideMenu(); return; }
    const needle = q.query.toLowerCase();
    const items = titles.filter((t) => t.title.toLowerCase().includes(needle)).slice(0, 8)
      .map((t) => ({ slug: t.slug, title: t.title }));
    if (q.query && !items.some((t) => t.title.toLowerCase() === needle)) items.push({ create: true, title: q.query });
    if (!items.length) { hideMenu(); return; }
    wlState = { ...q, items, selected: 0 };
    showMenu();
  }
  function showMenu() {
    if (!wlState || !wlState.items.length) { hideMenu(); return; }
    menu.innerHTML = "";
    wlState.items.forEach((item, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = item.create ? `Create “${item.title}”` : item.title;
      if (item.create) button.className = "wikilink-new";
      button.setAttribute("aria-selected", String(index === wlState.selected));
      button.addEventListener("mousedown", (event) => { event.preventDefault(); applyWikilink(item); });
      menu.appendChild(button);
    });
    const coords = editor.view.coordsAtPos(wlState.from);
    menu.hidden = false;
    const rect = menu.getBoundingClientRect();
    let left = coords.left;
    let top = coords.bottom + 6;
    if (left + rect.width > window.innerWidth - 12) left = window.innerWidth - rect.width - 12;
    if (top + rect.height > window.innerHeight - 12) top = coords.top - rect.height - 6;
    menu.style.left = Math.max(12, left) + "px";
    menu.style.top = Math.max(12, top) + "px";
  }
  function hideMenu() { menu.hidden = true; wlState = null; }
  function applyWikilink(item) {
    if (!wlState) return;
    const { from, to } = wlState;
    hideMenu();
    const insert = (target) => {
      titles.push({ slug: null, title: target });
      editor.chain().focus().deleteRange({ from, to }).insertContent({ type: "wikiLink", attrs: { target, label: null } }).run();
    };
    if (item.create) {
      fetch("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: item.title }) })
        .then((r) => r.json()).then((d) => insert(d.title || item.title)).catch(() => insert(item.title));
    } else {
      insert(item.title);
    }
  }
  studio.querySelector("[data-wikilink-open]").addEventListener("click", () => {
    editor.chain().focus().insertContent("[[").run();
    computeWikilink();
  });

  // --- backlinks --------------------------------------------------------
  async function loadBacklinks() {
    const list = studio.querySelector("[data-backlinks]");
    if (!list) return;
    try {
      const response = await fetch(studio.dataset.backlinksUrl);
      const data = await response.json();
      if (!Array.isArray(data) || !data.length) { list.innerHTML = '<li class="context-empty">No notes link here yet.</li>'; return; }
      list.innerHTML = "";
      for (const item of data) {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = "/note/" + item.slug;
        a.textContent = item.title;
        li.appendChild(a);
        list.appendChild(li);
      }
    } catch { /* leave the empty state */ }
  }

  // --- clicking the empty canvas focuses the editor ---------------------
  studio.querySelector(".editor-scroll")?.addEventListener("mousedown", (event) => {
    if (event.target.closest(".tiptap, textarea, button, a, input, select, label, dialog, .mermaid-preview, .tiptap-mathematics-render")) return;
    if (ready) { event.preventDefault(); editor.commands.focus("end"); }
  });

  window.addEventListener("beforeunload", (event) => {
    if (uploading || isDirty() || saving) { event.preventDefault(); event.returnValue = ""; }
  });
}
