import { Node, mergeAttributes } from "@tiptap/core";

// The same slug rule the server uses, so a wiki-link resolves to the right note.
export function slugifyName(text) {
  return (
    (text || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-|-$/g, "") || "untitled"
  );
}

export const WikiLink = Node.create({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      target: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-wikilink") || el.textContent || "",
        renderHTML: (attrs) => ({ "data-wikilink": attrs.target }),
      },
      label: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-label"),
        renderHTML: (attrs) => (attrs.label ? { "data-label": attrs.label } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "a[data-wikilink]" }];
  },

  renderHTML({ node }) {
    const label = node.attrs.label || node.attrs.target;
    return [
      "a",
      mergeAttributes({
        class: "wikilink",
        href: "/note/" + slugifyName(node.attrs.target),
        "data-wikilink": node.attrs.target,
      }),
      label,
    ];
  },

  markdownTokenizer: {
    name: "wikiLink",
    level: "inline",
    start: (src) => src.indexOf("[["),
    tokenize: (src) => {
      const match = /^\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/.exec(src);
      if (!match) return undefined;
      return {
        type: "wikiLink",
        raw: match[0],
        target: match[1].trim(),
        label: match[2] ? match[2].trim() : null,
      };
    },
  },

  parseMarkdown: (token) => ({
    type: "wikiLink",
    attrs: { target: token.target || "", label: token.label || null },
  }),

  renderMarkdown: (node) => {
    const target = node.attrs?.target || "";
    const label = node.attrs?.label;
    return label ? `[[${target}|${label}]]` : `[[${target}]]`;
  },
});
