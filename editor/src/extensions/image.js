import Image from "@tiptap/extension-image";
import { mergeAttributes } from "@tiptap/core";

// Images are stored in the vault as relative `assets/<file>` paths so the
// Markdown stays portable, but displayed through the `/media/` route.
export function toDisplaySrc(stored) {
  if (!stored) return "";
  if (/^(https?:)?\/\//.test(stored) || stored.startsWith("/") || stored.startsWith("data:")) return stored;
  return "/media/" + stored.split("/").pop();
}

export function toStoredSrc(display) {
  if (!display) return "";
  if (display.startsWith("/media/")) return "assets/" + display.slice("/media/".length);
  return display;
}

export const FolioImage = Image.extend({
  renderHTML({ HTMLAttributes }) {
    return ["img", mergeAttributes({ class: "folio-image" }, HTMLAttributes)];
  },
  parseMarkdown(token) {
    const raw = token.href || token.src || "";
    return {
      type: "image",
      attrs: { src: toDisplaySrc(raw), alt: token.text || token.alt || "", title: token.title || null },
    };
  },
  renderMarkdown(node) {
    const src = toStoredSrc(node.attrs?.src);
    const alt = node.attrs?.alt || "";
    const title = node.attrs?.title ? ` "${node.attrs.title}"` : "";
    return `![${alt}](${src}${title})`;
  },
});
