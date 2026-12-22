import { BlockMath, InlineMath } from "@tiptap/extension-mathematics";

// WYSIWYG maths: the official extension renders LaTeX with KaTeX in the editor.
// These overrides give the nodes Markdown round-trip support so `$…$` and
// `$$…$$` survive a save/reload.
export const MathInline = InlineMath.extend({
  markdownTokenizer: {
    name: "inlineMath",
    level: "inline",
    start: (src) => src.indexOf("$"),
    tokenize: (src) => {
      const match = /^\$([^$\n]+?)\$(?!\$)/.exec(src);
      if (!match) return undefined;
      return { type: "inlineMath", raw: match[0], latex: match[1] };
    },
  },
  parseMarkdown: (token) => ({ type: "inlineMath", attrs: { latex: token.latex || "" } }),
  renderMarkdown: (node) => `$${node.attrs?.latex || ""}$`,
});

export const MathBlock = BlockMath.extend({
  markdownTokenizer: {
    name: "blockMath",
    level: "block",
    start: (src) => src.indexOf("$$"),
    tokenize: (src) => {
      const match = /^\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$/.exec(src);
      if (!match) return undefined;
      return { type: "blockMath", raw: match[0], latex: match[1].trim() };
    },
  },
  parseMarkdown: (token) => ({ type: "blockMath", attrs: { latex: token.latex || "" } }),
  renderMarkdown: (node) => `$$\n${node.attrs?.latex || ""}\n$$\n\n`,
});
