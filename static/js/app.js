"use strict";
/* App chrome: new note, rename/delete, the ⌘K palette, and relative times. */
(() => {
    const json = (url, options) =>
        fetch(url, options).then(async (r) => {
            const data = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(data.detail || data.error || "Request failed");
            return data;
        });

    // --- theme ------------------------------------------------------------
    const applyTheme = (theme) => {
        document.documentElement.setAttribute("data-theme", theme);
        try { localStorage.setItem("folio-theme", theme); } catch { /* ignore */ }
        for (const button of document.querySelectorAll("[data-theme-toggle]")) {
            button.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
        }
        window.dispatchEvent(new CustomEvent("folio:theme", { detail: { theme } }));
    };
    document.addEventListener("click", (event) => {
        if (event.target.closest("[data-theme-toggle]")) {
            applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
        }
    });
    applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");

    // --- new note ---------------------------------------------------------
    document.addEventListener("click", async (event) => {
        const button = event.target.closest("[data-new-note]");
        if (!button) return;
        button.disabled = true;
        try {
            const data = await json("/api/notes", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ title: "Untitled" }),
            });
            if (data.slug) window.location.href = "/note/" + data.slug;
        } catch (error) {
            button.disabled = false;
            window.alert(error.message);
        }
    });

    // --- rename / delete (editor page) -----------------------------------
    const studio = document.querySelector("[data-studio]");
    if (studio) {
        const slug = studio.dataset.noteSlug;
        document.addEventListener("click", async (event) => {
            if (event.target.closest("[data-rename]")) {
                const field = document.querySelector("#folio-title");
                const next = window.prompt("Rename note", field ? field.value : "");
                if (next === null || !next.trim()) return;
                try {
                    const data = await json(`/api/notes/${slug}/rename`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ title: next.trim() }),
                    });
                    window.location.href = "/note/" + data.slug;
                } catch (error) {
                    window.alert(error.message);
                }
            }
            if (event.target.closest("[data-delete]")) {
                if (!window.confirm("Delete this note? The Markdown file is removed from your vault.")) return;
                try {
                    await json(`/api/notes/${slug}`, { method: "DELETE" });
                    window.location.href = "/";
                } catch (error) {
                    window.alert(error.message);
                }
            }
        });
    }

    // --- command palette --------------------------------------------------
    const palette = document.querySelector("[data-palette]");
    if (palette) {
        const input = palette.querySelector("[data-palette-input]");
        const results = palette.querySelector("[data-palette-results]");
        let items = [];
        let selected = -1;
        let timer = null;

        const open = () => {
            palette.hidden = false;
            input.value = "";
            render([]);
            input.focus();
        };
        const close = () => { palette.hidden = true; };

        function render(list) {
            items = list;
            selected = list.length ? 0 : -1;
            results.innerHTML = "";
            for (const item of list) {
                const li = document.createElement("li");
                const a = document.createElement("a");
                a.href = "/note/" + item.slug;
                const title = document.createElement("div");
                title.className = "palette-title";
                title.textContent = item.title;
                a.appendChild(title);
                if (item.snippet) {
                    const snippet = document.createElement("div");
                    snippet.className = "palette-snippet";
                    snippet.textContent = item.snippet;
                    a.appendChild(snippet);
                }
                li.appendChild(a);
                results.appendChild(li);
            }
            highlight();
        }
        function highlight() {
            [...results.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === selected)));
        }
        async function search() {
            const q = input.value.trim();
            if (!q) return render([]);
            try {
                render(await json("/api/search?q=" + encodeURIComponent(q)));
            } catch { render([]); }
        }

        document.addEventListener("click", (event) => {
            if (event.target.closest("[data-palette-open]")) open();
            if (event.target.closest("[data-palette-close]")) close();
        });
        input.addEventListener("input", () => {
            clearTimeout(timer);
            timer = setTimeout(search, 140);
        });
        palette.addEventListener("keydown", (event) => {
            if (event.key === "ArrowDown") { event.preventDefault(); selected = Math.min(selected + 1, items.length - 1); highlight(); }
            else if (event.key === "ArrowUp") { event.preventDefault(); selected = Math.max(selected - 1, 0); highlight(); }
            else if (event.key === "Enter" && items[selected]) { event.preventDefault(); window.location.href = "/note/" + items[selected].slug; }
            else if (event.key === "Escape") { close(); }
        });
        document.addEventListener("keydown", (event) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                palette.hidden ? open() : close();
            }
        });
    }

    // --- relative times ---------------------------------------------------
    const format = (value) => {
        const then = new Date(value);
        if (Number.isNaN(then.getTime())) return null;
        const seconds = Math.round((Date.now() - then.getTime()) / 1000);
        if (seconds < 60) return "just now";
        if (seconds < 3600) return Math.round(seconds / 60) + "m ago";
        if (seconds < 86400) return Math.round(seconds / 3600) + "h ago";
        if (seconds < 604800) return Math.round(seconds / 86400) + "d ago";
        return then.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
    };
    for (const el of document.querySelectorAll("[data-reltime]")) {
        const text = format(el.getAttribute("datetime"));
        if (text) el.textContent = text;
    }
})();
