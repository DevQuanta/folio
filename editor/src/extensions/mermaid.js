import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// WYSIWYG diagrams: a rendered Mermaid preview sits under every ```mermaid
// code block, updating as the fence changes. Results are cached by source so
// typing in the rest of the document never re-renders a diagram.
const cache = new Map();
const pending = new Set();
let refresh = () => {};

export function resetMermaidCache() {
  cache.clear();
  pending.clear();
}

async function renderDiagram(code) {
  if (!window.mermaid) return '<div class="mermaid-preview-error">Diagram renderer unavailable</div>';
  try {
    const id = "mmd-" + Math.random().toString(36).slice(2);
    const { svg } = await window.mermaid.render(id, code);
    return svg;
  } catch {
    return '<div class="mermaid-preview-error">Diagram could not be rendered</div>';
  }
}

function widget(code) {
  const dom = document.createElement("div");
  dom.className = "mermaid-preview";
  dom.setAttribute("contenteditable", "false");
  if (cache.has(code)) {
    dom.innerHTML = cache.get(code);
    return dom;
  }
  dom.innerHTML = '<span class="mermaid-preview-pending">Rendering diagram…</span>';
  if (!pending.has(code)) {
    pending.add(code);
    renderDiagram(code).then((svg) => {
      cache.set(code, svg);
      pending.delete(code);
      refresh();
    });
  }
  return dom;
}

function buildDecorations(doc) {
  const decorations = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock" && (node.attrs.language || "").toLowerCase() === "mermaid") {
      decorations.push(
        Decoration.widget(pos + node.nodeSize, () => widget(node.textContent), { side: 1 }),
      );
    }
    return true;
  });
  return DecorationSet.create(doc, decorations);
}

export const MermaidPreview = Extension.create({
  name: "mermaidPreview",
  addProseMirrorPlugins() {
    const editor = this.editor;
    refresh = () => {
      try { editor.view.dispatch(editor.state.tr.setMeta("mermaidRefresh", Date.now())); } catch { /* disposed */ }
    };
    return [
      new Plugin({
        key: new PluginKey("mermaidPreview"),
        props: { decorations: (state) => buildDecorations(state.doc) },
      }),
    ];
  },
});
