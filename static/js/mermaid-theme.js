"use strict";
/*
 * Folio's Mermaid look.
 *
 * Mermaid 13's default theme ("redux-color") is the heavy, indigo, obviously
 * machine-made look. This returns a restrained, traditional configuration:
 * the `base` theme with hairline borders, a warm neutral fill, one accent, and
 * straight (`linear`) edges — the classic technical-schematic aesthetic.
 */
window.FOLIO_MERMAID = function (theme) {
    const dark = theme === "dark";
    const vars = dark
        ? {
            background: "#1c1727",
            primaryColor: "#241d33",
            primaryTextColor: "#ece7f5",
            primaryBorderColor: "#8f86a3",
            lineColor: "#a79fb8",
            secondaryColor: "#2b2340",
            tertiaryColor: "#221c30",
            clusterBkg: "#211b2f",
            clusterBorder: "#3a3150",
            edgeLabelBackground: "#1c1727",
            titleColor: "#ece7f5",
            nodeTextColor: "#ece7f5",
        }
        : {
            background: "#ffffff",
            primaryColor: "#fbf9f4",
            primaryTextColor: "#241c33",
            primaryBorderColor: "#5b5266",
            lineColor: "#6f6879",
            secondaryColor: "#f2ecff",
            tertiaryColor: "#f6f2ea",
            clusterBkg: "#f7f4ee",
            clusterBorder: "#cfc7d8",
            edgeLabelBackground: "#fffdfb",
            titleColor: "#241c33",
            nodeTextColor: "#241c33",
        };
    return {
        startOnLoad: false,
        securityLevel: "strict",
        theme: "base",
        look: "classic",
        fontFamily: '"DM Sans", system-ui, sans-serif',
        fontSize: "15px",
        themeVariables: vars,
        flowchart: { curve: "linear", htmlLabels: true, useMaxWidth: true, padding: 12, nodeSpacing: 46, rankSpacing: 56 },
        sequence: { useMaxWidth: true, mirrorActors: false },
        er: { useMaxWidth: true },
        state: { useMaxWidth: true },
        class: { useMaxWidth: true },
        themeCSS:
            ".node rect,.node circle,.node polygon,.node path{stroke-width:1px}" +
            ".edgePath .path{stroke-width:1px}" +
            ".cluster rect{stroke-width:1px}" +
            ".label{font-weight:500}",
    };
};
