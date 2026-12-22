"use strict";
/* Reading view: render KaTeX maths and Mermaid diagrams, light or dark. */
(() => {
    const prose = document.querySelector(".folio-prose");
    if (!prose) return;

    const theme = () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");

    function math() {
        if (typeof window.renderMathInElement !== "function") return;
        window.renderMathInElement(prose, {
            delimiters: [
                { left: "$$", right: "$$", display: true },
                { left: "$", right: "$", display: false },
                { left: "\\[", right: "\\]", display: true },
                { left: "\\(", right: "\\)", display: false },
            ],
            ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code", "option"],
            throwOnError: false,
        });
    }

    function diagrams(reset) {
        if (!window.mermaid) return;
        const nodes = document.querySelectorAll(".mermaid");
        if (!nodes.length) return;
        nodes.forEach((node) => {
            // Remember the diagram source before Mermaid replaces it with an SVG,
            // so a re-render (e.g. after a theme change) has the text to re-use.
            if (!node.dataset.src) node.dataset.src = node.textContent;
            if (reset) {
                node.removeAttribute("data-processed");
                node.textContent = node.dataset.src;
            }
        });
        try {
            if (window.FOLIO_MERMAID) window.mermaid.initialize(window.FOLIO_MERMAID(theme()));
            window.mermaid.run({ querySelector: ".mermaid" });
        } catch (error) {
            /* A broken diagram should never break the page. */
        }
    }

    const run = (reset) => { math(); diagrams(reset); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => run(false));
    else run(false);
    window.addEventListener("folio:theme", () => run(true));
})();
