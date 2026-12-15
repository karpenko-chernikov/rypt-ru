(function () {
    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var preloader = document.querySelector(".preloader");
    var themeBtn = document.querySelector(".theme");
    var root = document.documentElement;
    var deck = document.querySelector(".deck");
    var railGlass = document.querySelector(".rail-glass");
    var railBar = document.querySelector(".rail-bar");
    var railPrev = document.querySelector(".rail-prev");
    var railNext = document.querySelector(".rail-next");

    function setTheme(name) {
        root.setAttribute("data-theme", name);
        try { localStorage.setItem("rypt-theme", name); } catch (e) {}
    }

    function endRadius(x, y) {
        return Math.hypot(
            Math.max(x, window.innerWidth - x),
            Math.max(y, window.innerHeight - y)
        );
    }

    function toggleTheme(event) {
        var next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
        if (reduce) {
            setTheme(next);
            return;
        }
        var x = event.clientX;
        var y = event.clientY;
        var radius = endRadius(x, y);
        if (document.startViewTransition) {
            var transition = document.startViewTransition(function () {
                setTheme(next);
            });
            transition.ready.then(function () {
                root.animate(
                    {
                        clipPath: [
                            "circle(0px at " + x + "px " + y + "px)",
                            "circle(" + radius + "px at " + x + "px " + y + "px)"
                        ]
                    },
                    {
                        duration: 720,
                        easing: "cubic-bezier(0.76, 0, 0.24, 1)",
                        pseudoElement: "::view-transition-new(root)"
                    }
                );
            });
            return;
        }
        var overlay = document.createElement("div");
        overlay.className = "theme-wipe";
        overlay.style.background = next === "light" ? "#e8e8e8" : "#222222";
        overlay.style.clipPath = "circle(0px at " + x + "px " + y + "px)";
        document.body.appendChild(overlay);
        requestAnimationFrame(function () {
            overlay.style.clipPath = "circle(" + radius + "px at " + x + "px " + y + "px)";
        });
        overlay.addEventListener("transitionend", function () {
            setTheme(next);
            overlay.remove();
        }, { once: true });
    }

    if (themeBtn) themeBtn.addEventListener("click", toggleTheme);

    if (railGlass && !reduce) {
        railGlass.addEventListener("pointermove", function (event) {
            var box = railGlass.getBoundingClientRect();
            railGlass.style.setProperty("--gx", (event.clientX - box.left) + "px");
            railGlass.style.setProperty("--gy", (event.clientY - box.top) + "px");
        });
    }

    function updateRailArrows() {
        if (!railBar) return;
        var maxScroll = railBar.scrollWidth - railBar.clientWidth;
        var canScroll = maxScroll > 1;
        var atStart = railBar.scrollLeft <= 1;
        var atEnd = railBar.scrollLeft >= maxScroll - 1;
        if (railPrev) {
            railPrev.classList.toggle("is-hidden", !canScroll);
            railPrev.classList.toggle("is-disabled", atStart);
        }
        if (railNext) {
            railNext.classList.toggle("is-hidden", !canScroll);
            railNext.classList.toggle("is-disabled", atEnd);
        }
    }

    if (railBar && railPrev && railNext) {
        railPrev.addEventListener("click", function () {
            railBar.scrollBy({
                left: -Math.max(120, railBar.clientWidth * 0.7),
                behavior: reduce ? "auto" : "smooth"
            });
        });
        railNext.addEventListener("click", function () {
            railBar.scrollBy({
                left: Math.max(120, railBar.clientWidth * 0.7),
                behavior: reduce ? "auto" : "smooth"
            });
        });
        railBar.addEventListener("scroll", updateRailArrows, { passive: true });
        window.addEventListener("resize", updateRailArrows);
        window.addEventListener("load", updateRailArrows);
        if (document.fonts && document.fonts.ready) {
            document.fonts.ready.then(updateRailArrows);
        }
        updateRailArrows();
    }

    function hidePreloader() {
        if (!preloader) return;
        preloader.classList.add("is-gone");
        preloader.style.display = "none";
    }

    function startDeck() {
        if (!deck) return;
        var originals = Array.prototype.slice.call(deck.querySelectorAll(".slide"));
        var n = originals.length;
        if (!n) return;
        var start = parseInt(deck.getAttribute("data-index") || "0", 10);
        if (isNaN(start) || start < 0 || start >= n) start = 0;

        var firstClone = originals[0].cloneNode(true);
        var lastClone = originals[n - 1].cloneNode(true);
        firstClone.setAttribute("aria-hidden", "true");
        lastClone.setAttribute("aria-hidden", "true");
        firstClone.querySelectorAll("[data-russia-map], [data-prereg]").forEach(function (el) {
            delete el.dataset.ready;
        });
        lastClone.querySelectorAll("[data-russia-map], [data-prereg]").forEach(function (el) {
            delete el.dataset.ready;
        });
        deck.appendChild(firstClone);
        deck.insertBefore(lastClone, originals[0]);

        // Блокировки на время анимации нет намеренно: transitionend приходит не всегда
        // (клик по текущему разделу, «Назад» посреди сдвига), и навигация зависала.
        var pos = start + 1;

        function apply(animate) {
            if (animate && !reduce) deck.classList.add("is-moving");
            else deck.classList.remove("is-moving");
            deck.style.transform = "translate3d(" + (-pos * 100) + "vw,0,0)";
        }

        function realIndex() {
            if (pos === 0) return n - 1;
            if (pos === n + 1) return 0;
            return pos - 1;
        }

        function syncChrome() {
            var i = realIndex();
            var slide = originals[i];
            if (slide && slide.dataset.title) document.title = slide.dataset.title;
            if (railBar) {
                Array.prototype.forEach.call(railBar.querySelectorAll("a[data-slide]"), function (a) {
                    a.classList.toggle("is-now", a.getAttribute("data-slide") === String(i));
                });
            }
        }

        // Колода ещё едет к клону края: переносим её на настоящий слайд,
        // сохраняя видимое смещение, чтобы следующий переход продолжился плавно.
        function leaveClone() {
            if (pos !== 0 && pos !== n + 1) return;
            var shift = pos === 0 ? n : -n;
            var x = new DOMMatrix(getComputedStyle(deck).transform).m41;
            pos += shift;
            deck.classList.remove("is-moving");
            deck.style.transform = "translate3d(" + (x - shift * window.innerWidth) + "px,0,0)";
            void deck.offsetWidth;
        }

        function step(delta) {
            leaveClone();
            go(pos + delta, true);
        }

        function goTo(index) {
            leaveClone();
            go(index + 1, true);
        }

        function go(nextPos, animate) {
            // «Документы» (PDF) и «Доска заявок» (форма/объявления) не живут
            // внутри transform-колоды — уходим на обычную страницу.
            var probe = nextPos;
            if (probe === 0) probe = n;
            else if (probe === n + 1) probe = 1;
            var probeSlide = originals[probe - 1];
            if (
                probeSlide &&
                (probeSlide.dataset.kind === "documents" || probeSlide.dataset.kind === "training_board") &&
                probeSlide.dataset.url
            ) {
                apply(true);
                window.location.assign(probeSlide.dataset.url);
                return;
            }
            pos = nextPos;
            var canAnimate = animate && !reduce;
            apply(canAnimate);
            if (!canAnimate) {
                if (pos === 0) pos = n;
                else if (pos === n + 1) pos = 1;
                apply(false);
            }
            syncChrome();
            var i = realIndex();
            var slide = originals[i];
            if (slide && slide.dataset.url) {
                var nextUrl = slide.dataset.url;
                if (window.location.pathname !== nextUrl) {
                    history.pushState({ pos: pos }, "", nextUrl);
                }
            }
        }

        deck.addEventListener("transitionend", function (event) {
            if (event.target !== deck || event.propertyName !== "transform") return;
            if (pos === 0) {
                pos = n;
                apply(false);
            } else if (pos === n + 1) {
                pos = 1;
                apply(false);
            }
        });

        apply(false);
        syncChrome();

        document.querySelectorAll(".flip-prev").forEach(function (btn) {
            btn.addEventListener("click", function () { step(-1); });
        });
        document.querySelectorAll(".flip-next").forEach(function (btn) {
            btn.addEventListener("click", function () { step(1); });
        });

        if (railBar) {
            railBar.addEventListener("click", function (event) {
                var a = event.target.closest("a[data-slide]");
                if (!a) return;
                event.preventDefault();
                var i = parseInt(a.getAttribute("data-slide"), 10);
                if (isNaN(i)) return;
                goTo(i);
            });
        }

        var brand = document.querySelector(".chrome .brand");
        if (brand) {
            brand.addEventListener("click", function (event) {
                event.preventDefault();
                goTo(0);
            });
        }

        document.addEventListener("keydown", function (event) {
            if (event.target && /input|textarea|select/i.test(event.target.tagName)) return;
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            // Удержание клавиши листает по одному слайду за анимацию.
            if (event.repeat && deck.getAnimations().length) return;
            step(event.key === "ArrowLeft" ? -1 : 1);
        });

        var startX = 0;
        var startY = 0;
        var tracking = false;
        deck.addEventListener("pointerdown", function (event) {
            if (event.pointerType === "mouse") return;
            tracking = true;
            startX = event.clientX;
            startY = event.clientY;
        });
        window.addEventListener("pointerup", function (event) {
            if (!tracking) return;
            tracking = false;
            var dx = event.clientX - startX;
            var dy = event.clientY - startY;
            if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
            step(dx < 0 ? 1 : -1);
        });

        window.addEventListener("popstate", function () {
            var path = window.location.pathname;
            var i = originals.findIndex(function (slide) {
                return slide.dataset.url === path || (path === "/" && slide.dataset.url === "/");
            });
            if (i < 0) return;
            pos = i + 1;
            apply(false);
            syncChrome();
        });
    }

    function startSeasonTabs() {
        // Только «живые» корни, не клоны колоды (aria-hidden).
        var roots = Array.prototype.slice.call(document.querySelectorAll("[data-season-tabs]")).filter(function (root) {
            return !root.closest('[aria-hidden="true"]');
        });
        if (!roots.length) return;

        roots.forEach(function (root) {
            // Только прямые вкладки/панели этого корня — вложенные data-season-tabs живут отдельно.
            var tabs = Array.prototype.slice.call(root.querySelectorAll(":scope > .season-tabs [role=tab]"));
            var panels = Array.prototype.slice.call(
                root.querySelectorAll(":scope > [role=tabpanel], :scope > .documents-panel, :scope > .season-panel")
            );
            if (!tabs.length) return;
            var isDocuments = root.hasAttribute("data-documents-tabs");

            function show(name, updateHash) {
                var found = false;
                tabs.forEach(function (tab) {
                    var on = tab.getAttribute("data-tab") === name;
                    tab.setAttribute("aria-selected", on ? "true" : "false");
                    tab.tabIndex = on ? 0 : -1;
                    if (on) found = true;
                });
                if (!found) {
                    name = tabs[0].getAttribute("data-tab");
                    tabs[0].setAttribute("aria-selected", "true");
                    tabs[0].tabIndex = 0;
                }
                panels.forEach(function (panel) {
                    var on = panel.id === "panel-" + name;
                    if (on) panel.removeAttribute("hidden");
                    else panel.setAttribute("hidden", "");
                });
                if (updateHash) {
                    var next = "#" + name;
                    if (window.location.hash !== next) {
                        history.replaceState(null, "", next);
                    }
                }
                if (isDocuments && window.ryptDocumentsViewer) {
                    requestAnimationFrame(function () {
                        window.ryptDocumentsViewer.mountVisible(root);
                    });
                }
            }

            var initial = (window.location.hash || "").replace("#", "");
            show(initial || tabs[0].getAttribute("data-tab"), false);

            root.addEventListener("click", function (event) {
                var tab = event.target.closest("[role=tab]");
                if (!tab || !root.contains(tab)) return;
                event.preventDefault();
                show(tab.getAttribute("data-tab"), true);
            });

            root.addEventListener("keydown", function (event) {
                var tab = event.target.closest("[role=tab]");
                if (!tab || !root.contains(tab)) return;
                var i = tabs.indexOf(tab);
                if (i < 0) return;
                var next = i;
                if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (i + 1) % tabs.length;
                else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (i - 1 + tabs.length) % tabs.length;
                else if (event.key === "Home") next = 0;
                else if (event.key === "End") next = tabs.length - 1;
                else return;
                event.preventDefault();
                tabs[next].focus();
                show(tabs[next].getAttribute("data-tab"), true);
            });

            window.addEventListener("hashchange", function () {
                show((window.location.hash || "").replace("#", ""), false);
            });
        });
    }

    function startPhotoStudio() {
        var root = document.querySelector("[data-photo-studio]");
        if (!root) return;

        var switches = Array.prototype.slice.call(root.querySelectorAll("[data-album-view]"));
        var panes = Array.prototype.slice.call(root.querySelectorAll("[data-album-pane]"));
        function showAlbum(name) {
            switches.forEach(function (btn) {
                var on = btn.getAttribute("data-album-view") === name;
                btn.classList.toggle("is-on", on);
                btn.setAttribute("aria-selected", on ? "true" : "false");
            });
            panes.forEach(function (pane) {
                var on = pane.getAttribute("data-album-pane") === name;
                if (on) pane.removeAttribute("hidden");
                else pane.setAttribute("hidden", "");
            });
        }
        switches.forEach(function (btn) {
            btn.addEventListener("click", function () {
                showAlbum(btn.getAttribute("data-album-view"));
            });
        });

        var thumbs = Array.prototype.slice.call(root.querySelectorAll(".photo-thumb"));
        var frame = root.querySelector(".photo-frame img");
        var caption = root.querySelector(".photo-frame figcaption");
        var count = root.querySelector("[data-photo-count]");
        var original = root.querySelector("[data-photo-original]");
        var prev = root.querySelector(".photo-prev");
        var next = root.querySelector(".photo-next");
        if (!thumbs.length || !frame) return;
        var index = 0;

        function show(i) {
            if (!thumbs.length) return;
            index = (i + thumbs.length) % thumbs.length;
            var thumb = thumbs[index];
            frame.src = thumb.getAttribute("data-src") || "";
            frame.alt = thumb.getAttribute("aria-label") || "";
            frame.referrerPolicy = "no-referrer";
            if (caption) caption.textContent = thumb.getAttribute("data-caption") || "";
            if (count) count.textContent = (index + 1) + " / " + thumbs.length;
            if (original) {
                var href = thumb.getAttribute("data-original") || "";
                original.href = href;
                original.hidden = !href;
            }
            thumbs.forEach(function (el, n) {
                el.classList.toggle("is-on", n === index);
            });
        }

        thumbs.forEach(function (thumb, i) {
            thumb.addEventListener("click", function () {
                show(i);
                showAlbum("carousel");
            });
        });
        if (prev) prev.addEventListener("click", function () { show(index - 1); });
        if (next) next.addEventListener("click", function () { show(index + 1); });
        show(0);
    }

    function syncShortScroll() {
        var slides = document.querySelectorAll(".slide");
        if (slides.length) {
            slides.forEach(function (slide) {
                // iframe/PDF внутри слайда: не трогаем overflow — иначе ломаются клики.
                if (slide.querySelector("iframe, object, embed, .documents")) {
                    slide.classList.remove("is-short");
                    return;
                }
                var overflows = slide.scrollHeight > slide.clientHeight + 2;
                slide.classList.toggle("is-short", !overflows);
                if (!overflows) slide.scrollTop = 0;
            });
        }
    }

    startDeck();
    startSeasonTabs();
    startPhotoStudio();
    syncShortScroll();
    window.addEventListener("resize", syncShortScroll);
    window.addEventListener("load", syncShortScroll);

    function parseJsonScript(root, selector) {
        var node = root.querySelector(selector);
        if (!node) return {};
        try {
            return JSON.parse(node.textContent || "{}");
        } catch (e) {
            return {};
        }
    }

    function initRussiaMap(root) {
        if (!root || root.dataset.ready === "1") return;
        var svg = root.querySelector("svg");
        var panel = root.querySelector("[data-russia-panel]");
        if (!svg || !panel) return;
        root.dataset.ready = "1";

        var data = parseJsonScript(root, "#russia-data");
        var names = parseJsonScript(root, "#russia-names");
        var empty = panel.querySelector("[data-russia-empty]");
        var body = panel.querySelector("[data-russia-body]");
        var viewport = root.querySelector("[data-russia-viewport]");
        var zoomLayer = root.querySelector("[data-russia-zoom]");
        var activePath = null;
        var lockedCode = null;

        // —— масштаб / сдвиг ——
        var scale = 1;
        var tx = 0;
        var ty = 0;
        var minScale = 1;
        var maxScale = 6;
        var dragging = false;
        var moved = false;
        var lastX = 0;
        var lastY = 0;
        var pendingCode = null;

        function regionFromEventTarget(target) {
            if (!target) return null;
            if (target.classList && target.classList.contains("russia-region")) return target;
            if (typeof target.closest === "function") return target.closest(".russia-region");
            return null;
        }

        function applyZoom() {
            if (!zoomLayer) return;
            zoomLayer.style.transform =
                "translate(" + tx + "px," + ty + "px) scale(" + scale + ")";
        }

        function clampPan() {
            if (!viewport) return;
            var rect = viewport.getBoundingClientRect();
            var w = rect.width;
            var h = rect.height;
            var maxX = 0;
            var maxY = 0;
            var minX = w * (1 - scale);
            var minY = h * (1 - scale);
            if (scale <= 1) {
                tx = 0;
                ty = 0;
                return;
            }
            tx = Math.min(maxX, Math.max(minX, tx));
            ty = Math.min(maxY, Math.max(minY, ty));
        }

        function zoomAt(clientX, clientY, nextScale) {
            if (!viewport) return;
            nextScale = Math.min(maxScale, Math.max(minScale, nextScale));
            if (nextScale === scale) return;
            var rect = viewport.getBoundingClientRect();
            var x = clientX - rect.left;
            var y = clientY - rect.top;
            // точка под курсором в координатах слоя до зума
            var sx = (x - tx) / scale;
            var sy = (y - ty) / scale;
            scale = nextScale;
            tx = x - sx * scale;
            ty = y - sy * scale;
            clampPan();
            applyZoom();
        }

        function resetZoom() {
            scale = 1;
            tx = 0;
            ty = 0;
            applyZoom();
        }

        if (viewport && zoomLayer) {
            viewport.addEventListener(
                "wheel",
                function (event) {
                    event.preventDefault();
                    var factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
                    zoomAt(event.clientX, event.clientY, scale * factor);
                },
                { passive: false }
            );

            viewport.addEventListener("pointerdown", function (event) {
                if (event.button !== 0) return;
                if (event.target.closest && event.target.closest(".russia-zoom-bar")) return;
                dragging = true;
                moved = false;
                lastX = event.clientX;
                lastY = event.clientY;
                var regionEl = regionFromEventTarget(event.target);
                pendingCode = regionEl ? regionEl.id : null;
                viewport.classList.add("is-panning");
                try {
                    viewport.setPointerCapture(event.pointerId);
                } catch (e) {}
            });

            viewport.addEventListener("pointermove", function (event) {
                if (!dragging) return;
                var dx = event.clientX - lastX;
                var dy = event.clientY - lastY;
                if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
                lastX = event.clientX;
                lastY = event.clientY;
                if (scale <= 1) return;
                tx += dx;
                ty += dy;
                clampPan();
                applyZoom();
            });

            function endPan(event) {
                if (!dragging) return;
                dragging = false;
                viewport.classList.remove("is-panning");
                try {
                    viewport.releasePointerCapture(event.pointerId);
                } catch (e) {}
                // pointer capture ломает click на SVG path — фиксируем/снимаем здесь
                if (!moved && pendingCode) {
                    var tourKey = tournamentKeyForMapRegion(pendingCode);
                    var pathEl = svg.getElementById(pendingCode);
                    if (lockedCode === tourKey) {
                        // Повторный клик — снять фикс, снова работает наведение
                        lockedCode = null;
                        selectRegion(tourKey, pathEl);
                    } else {
                        lockedCode = tourKey;
                        selectRegion(tourKey, pathEl);
                    }
                }
                pendingCode = null;
            }

            viewport.addEventListener("pointerup", endPan);
            viewport.addEventListener("pointercancel", endPan);

            var btnIn = root.querySelector("[data-russia-zoom-in]");
            var btnOut = root.querySelector("[data-russia-zoom-out]");
            var btnReset = root.querySelector("[data-russia-zoom-reset]");
            if (btnIn) {
                btnIn.addEventListener("click", function () {
                    var rect = viewport.getBoundingClientRect();
                    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, scale * 1.25);
                });
            }
            if (btnOut) {
                btnOut.addEventListener("click", function () {
                    var rect = viewport.getBoundingClientRect();
                    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, scale / 1.25);
                });
            }
            if (btnReset) btnReset.addEventListener("click", resetZoom);
            applyZoom();
        }

        function mapCodeOf(card, fallback) {
            if (!card) return fallback;
            var rc = card.region_code || fallback;
            if (!rc || rc === "ONLINE" || rc === "OPEN") return null;
            return rc;
        }

        function tournamentKeysForMapRegion(regionCode) {
            return Object.keys(data).filter(function (key) {
                var card = data[key];
                return card && card.has_tournament && mapCodeOf(card, key) === regionCode;
            });
        }

        function tournamentKeyForMapRegion(regionCode) {
            var keys = tournamentKeysForMapRegion(regionCode);
            return keys.length ? keys[0] : regionCode;
        }

        Object.keys(data).forEach(function (key) {
            if (!data[key] || !data[key].has_tournament) return;
            var mapCode = mapCodeOf(data[key], key);
            if (!mapCode) return;
            var path = svg.getElementById(mapCode);
            if (path) path.classList.add("has-tournament");
        });

        function field(name) {
            return body.querySelector('[data-f="' + name + '"]');
        }

        function showBlock(name, on) {
            var el = body.querySelector('[data-block="' + name + '"]');
            if (el) el.classList.toggle("is-hidden", !on);
        }

        function selectRegion(code, path) {
            var card = data[code];
            var mapCode = mapCodeOf(card, code);
            if (activePath) activePath.classList.remove("is-active");
            activePath = path || (mapCode ? svg.getElementById(mapCode) : null);
            if (activePath) activePath.classList.add("is-active");

            empty.classList.add("is-hidden");
            body.classList.remove("is-hidden");

            var regionName = (card && card.region) || names[mapCode || code] || names[code] || code;
            field("region").textContent = regionName;

            if (!card) {
                field("title").textContent = regionName;
                field("meta").textContent = "";
                showBlock("contacts", false);
                showBlock("info", false);
                showBlock("problems", false);
                showBlock("results", false);
                showBlock("photos", false);
                showBlock("none", true);
                return;
            }

            field("title").textContent = card.title || regionName;
            var metaParts = [];
            if (card.city) metaParts.push(card.city);
            if (card.when) metaParts.push(card.when);
            field("meta").textContent = metaParts.join(" · ");

            var switchEl = field("tour_switch");
            if (switchEl) {
                var siblings = tournamentKeysForMapRegion(mapCodeOf(card, code) || code);
                if (siblings.length > 1) {
                    switchEl.innerHTML = "";
                    switchEl.hidden = false;
                    switchEl.classList.remove("is-hidden");
                    siblings.forEach(function (sibKey) {
                        var sib = data[sibKey];
                        if (!sib) return;
                        var btn = document.createElement("button");
                        btn.type = "button";
                        btn.className = "russia-tour-switch-btn" + (sibKey === code ? " is-on" : "");
                        btn.textContent = sib.short_title || sib.city || sib.title || sibKey;
                        btn.title = sib.title || sibKey;
                        btn.addEventListener("click", function () {
                            lockedCode = sibKey;
                            selectRegion(sibKey, activePath);
                        });
                        switchEl.appendChild(btn);
                    });
                } else {
                    switchEl.innerHTML = "";
                    switchEl.hidden = true;
                    switchEl.classList.add("is-hidden");
                }
            }

            var hasContacts = !!(card.contacts && String(card.contacts).trim());
            showBlock("contacts", hasContacts);
            if (hasContacts) field("contacts").textContent = card.contacts;

            var hasInfo = !!(card.info_html && String(card.info_html).trim());
            showBlock("info", hasInfo);
            if (hasInfo) field("info").innerHTML = card.info_html;

            var problems = card.problems || [];
            var problemsPending = !!card.problems_pending;
            showBlock("problems", problemsPending || problems.length > 0);
            var ol = field("problems");
            var pendingEl = field("problems_pending");
            ol.innerHTML = "";
            if (problemsPending) {
                if (pendingEl) {
                    pendingEl.textContent = card.problems_pending_text || "Задания сезона ещё не выбраны.";
                    pendingEl.classList.remove("is-hidden");
                }
                ol.classList.add("is-hidden");
            } else {
                if (pendingEl) {
                    pendingEl.textContent = "";
                    pendingEl.classList.add("is-hidden");
                }
                ol.classList.remove("is-hidden");
                problems.forEach(function (p) {
                    var li = document.createElement("li");
                    var strong = document.createElement("strong");
                    strong.textContent = (p.number ? p.number + ". " : "") + (p.title || "");
                    li.appendChild(strong);
                    if (p.statement) {
                        var st = document.createElement("span");
                        st.className = "st";
                        st.textContent = p.statement;
                        li.appendChild(st);
                    }
                    ol.appendChild(li);
                });
            }

            var hasResultsText = !!(card.results_text && String(card.results_text).trim());
            var hasResultsUrl = !!(card.results_url && String(card.results_url).trim());
            showBlock("results", hasResultsText || hasResultsUrl);
            field("results_text").textContent = hasResultsText ? card.results_text : "";
            field("results_text").style.display = hasResultsText ? "" : "none";
            var link = field("results_link");
            if (hasResultsUrl) {
                link.href = card.results_url;
                link.textContent = card.results_label || "Оригинал результатов";
                link.style.display = "";
            } else {
                link.removeAttribute("href");
                link.textContent = "";
                link.style.display = "none";
            }

            var photos = card.photos || [];
            showBlock("photos", photos.length > 0);
            var gallery = field("photos");
            gallery.innerHTML = "";
            photos.forEach(function (ph) {
                var a = document.createElement("a");
                a.href = ph.original || ph.src;
                a.target = "_blank";
                a.rel = "noreferrer";
                if (ph.caption) a.title = ph.caption;
                var img = document.createElement("img");
                img.src = ph.thumb || ph.src;
                img.alt = ph.caption || "";
                a.appendChild(img);
                gallery.appendChild(a);
            });

            showBlock("none", false);
        }

        svg.querySelectorAll(".russia-region").forEach(function (path) {
            var regionCode = path.id;
            if (!regionCode) return;
            path.setAttribute("role", "button");
            path.setAttribute("aria-label", names[regionCode] || regionCode);

            // Наведение подсвечивает; панель меняет, только если нет фикса.
            path.addEventListener("mouseenter", function () {
                path.classList.add("is-hover");
                if (!lockedCode) {
                    selectRegion(tournamentKeyForMapRegion(regionCode), path);
                }
            });
            path.addEventListener("mouseleave", function () {
                path.classList.remove("is-hover");
            });
        });

        // Матрица заданий: клик по столбцу = карточка турнира (+ подсветка региона на карте).
        root.querySelectorAll("[data-matrix-region]").forEach(function (btn) {
            btn.addEventListener("click", function () {
                var code = btn.getAttribute("data-matrix-region");
                if (!code) return;
                lockedCode = code;
                var card = data[code];
                var mapCode = mapCodeOf(card, code);
                selectRegion(code, mapCode ? svg.getElementById(mapCode) : null);
                var panel = root.querySelector("[data-russia-panel]");
                if (panel && typeof panel.scrollIntoView === "function") {
                    panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }
            });
        });
    }

    function initAllRussiaMaps() {
        document.querySelectorAll("[data-russia-map]").forEach(initRussiaMap);
    }

    function initPreregMap(root) {
        if (!root || root.dataset.ready === "1") return;
        // Клоны колоды (aria-hidden) не инициализируем — только живой слайд.
        if (root.closest && root.closest('[aria-hidden="true"]')) return;
        var svg = root.querySelector("svg");
        var listEl = root.querySelector("[data-prereg-list]");
        var statusEl = root.querySelector("[data-prereg-status]");
        var metaEl = root.querySelector("[data-prereg-meta]");
        var viewport = root.querySelector("[data-prereg-viewport]");
        var zoomLayer = root.querySelector("[data-prereg-zoom]");
        var tipEl = root.querySelector("[data-prereg-tip]");
        var mapStage = root.querySelector(".prereg-map-stage");
        if (!svg || !listEl) return;
        root.dataset.ready = "1";

        var POLL_MS = 60000;
        var scale = 1;
        var tx = 0;
        var ty = 0;
        var minScale = 1;
        var maxScale = 5;
        var dragging = false;
        var lastX = 0;
        var lastY = 0;
        var timer = null;
        var hoverRegion = null;
        var regionNames = {};
        var namesNode = root.querySelector("#prereg-names");
        if (namesNode) {
            try {
                regionNames = JSON.parse(namesNode.textContent) || {};
            } catch (e) {
                regionNames = {};
            }
        }

        function regionFromEventTarget(target) {
            if (!target) return null;
            if (target.classList && target.classList.contains("russia-region")) return target;
            if (typeof target.closest === "function") return target.closest(".russia-region");
            return null;
        }

        function applyZoom() {
            if (!zoomLayer) return;
            zoomLayer.style.transform =
                "translate(" + tx + "px," + ty + "px) scale(" + scale + ")";
        }

        function resetZoom() {
            scale = 1;
            tx = 0;
            ty = 0;
            applyZoom();
        }

        // Яркая шкала на тёмном фоне: синий → бирюза → золото → коралл.
        var PREREG_SCALE = ["#3d8bfd", "#2ec4a0", "#f0c040", "#ff6a3d"];

        // Дискретно по числу команд: 1 / 2 / 3 / 4+ — каждый свой цвет.
        function colorForCount(count) {
            if (!count) return null;
            if (count <= 1) return PREREG_SCALE[0];
            if (count === 2) return PREREG_SCALE[1];
            if (count === 3) return PREREG_SCALE[2];
            return PREREG_SCALE[3];
        }

        function fillForCount(count) {
            return colorForCount(count)
                || "color-mix(in srgb, var(--fg) 12%, var(--bg))";
        }

        function pluralTeams(n) {
            var mod10 = n % 10;
            var mod100 = n % 100;
            if (mod10 === 1 && mod100 !== 11) return n + " команда";
            if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
                return n + " команды";
            }
            return n + " команд";
        }

        function tipLabel(path) {
            if (!path) return "";
            var code = path.id;
            var name = path.getAttribute("data-region-name")
                || regionNames[code]
                || code;
            var count = parseInt(path.getAttribute("data-team-count") || "0", 10);
            if (count > 0) return name + " · " + pluralTeams(count);
            return name;
        }

        function hideTip() {
            if (hoverRegion) hoverRegion.classList.remove("is-hover");
            hoverRegion = null;
            if (!tipEl) return;
            tipEl.hidden = true;
            tipEl.textContent = "";
        }

        function placeTip(clientX, clientY) {
            if (!tipEl || !mapStage || tipEl.hidden) return;
            var rect = mapStage.getBoundingClientRect();
            var x = clientX - rect.left + 14;
            var y = clientY - rect.top + 16;
            var tipW = tipEl.offsetWidth || 0;
            var tipH = tipEl.offsetHeight || 0;
            if (x + tipW > rect.width - 8) x = clientX - rect.left - tipW - 12;
            if (y + tipH > rect.height - 8) y = clientY - rect.top - tipH - 12;
            if (x < 8) x = 8;
            if (y < 8) y = 8;
            tipEl.style.transform = "translate(" + x + "px," + y + "px)";
        }

        function showTip(path, clientX, clientY) {
            if (!tipEl || !path) return;
            var label = tipLabel(path);
            if (!label) {
                hideTip();
                return;
            }
            if (hoverRegion !== path) {
                if (hoverRegion) hoverRegion.classList.remove("is-hover");
                hoverRegion = path;
                path.classList.add("is-hover");
            }
            tipEl.hidden = false;
            tipEl.textContent = label;
            placeTip(clientX, clientY);
        }

        function paintMap(data) {
            var maxCount = data.max_count || 0;
            var byCode = {};
            (data.regions || []).forEach(function (r) {
                byCode[r.code] = r;
            });
            svg.querySelectorAll(".russia-region").forEach(function (path) {
                var code = path.id;
                var region = byCode[code];
                var count = region ? region.count : 0;
                var name = (region && region.name) || regionNames[code] || code;
                path.style.fill = fillForCount(count);
                path.classList.toggle("has-teams", count > 0);
                path.classList.toggle("is-hot", maxCount > 0 && count === maxCount && count > 0);
                path.setAttribute("data-region-name", name);
                path.setAttribute("data-team-count", String(count));
                path.setAttribute("aria-label", count ? name + ", " + pluralTeams(count) : name);
            });
            if (hoverRegion && tipEl && !tipEl.hidden) {
                tipEl.textContent = tipLabel(hoverRegion);
            }
        }

        function renderList(data) {
            var regions = data.regions || [];
            var unresolved = data.unresolved || [];
            var maxCount = data.max_count || 0;
            var html = "";
            regions.forEach(function () {
                html += '<section class="prereg-region">';
                html += '<div class="prereg-region-head">';
                html += '<h3 class="prereg-region-name"></h3>';
                html += '<span class="prereg-region-count"></span>';
                html += '</div><ul class="prereg-teams"></ul></section>';
            });
            if (unresolved.length) {
                html += '<section class="prereg-region prereg-unresolved">';
                html += '<div class="prereg-region-head">';
                html += '<h3 class="prereg-region-name">Регион не распознан</h3>';
                html += '<span class="prereg-region-count"></span></div>';
                html += '<ul class="prereg-teams"></ul></section>';
            }
            listEl.innerHTML = html;

            var sections = listEl.querySelectorAll(".prereg-region");
            var idx = 0;

            function fillSection(section, title, count, teams, accent) {
                if (!section) return;
                if (accent) section.style.setProperty("--prereg-accent", accent);
                section.querySelector(".prereg-region-name").textContent = title;
                var countEl = section.querySelector(".prereg-region-count");
                countEl.textContent = String(count);
                countEl.title = pluralTeams(count);
                countEl.setAttribute("aria-label", pluralTeams(count));
                var ul = section.querySelector(".prereg-teams");
                ul.innerHTML = "";
                (teams || []).forEach(function (team) {
                    var li = document.createElement("li");
                    var name = document.createElement("span");
                    name.className = "prereg-team-name";
                    name.textContent = team.name || "";
                    var school = document.createElement("span");
                    school.className = "prereg-team-school";
                    var schoolText = team.school || "";
                    if (team.location) {
                        schoolText = schoolText
                            ? schoolText + " · " + team.location
                            : team.location;
                    }
                    school.textContent = schoolText;
                    li.appendChild(name);
                    if (schoolText) li.appendChild(school);
                    ul.appendChild(li);
                });
            }

            regions.forEach(function (region) {
                fillSection(
                    sections[idx++],
                    region.name,
                    region.count,
                    region.teams,
                    colorForCount(region.count)
                );
            });
            if (unresolved.length) {
                fillSection(sections[idx], "Регион не распознан", unresolved.length, unresolved, null);
            }
        }

        function applyPayload(data) {
            paintMap(data);
            renderList(data);
            if (statusEl) {
                statusEl.classList.remove("is-error");
                if (!data.ok && data.error && !(data.regions || []).length) {
                    statusEl.classList.add("is-error");
                    statusEl.textContent = "Не удалось обновить таблицу";
                } else {
                    statusEl.textContent = data.total_teams
                        ? ("Всего " + pluralTeams(data.total_teams))
                        : "Пока нет заявок";
                }
            }
            if (metaEl) {
                if (data.updated_at) {
                    try {
                        var d = new Date(data.updated_at);
                        metaEl.textContent =
                            "Обновление " +
                            d.toLocaleString("ru-RU", {
                                day: "2-digit",
                                month: "2-digit",
                                year: "numeric",
                                hour: "2-digit",
                                minute: "2-digit"
                            });
                    } catch (e) {
                        metaEl.textContent = "Обновление…";
                    }
                } else {
                    metaEl.textContent = "Обновление…";
                }
            }
        }

        function load() {
            // Клоны колоды с aria-hidden не дёргаем лишний раз.
            if (root.closest && root.closest('[aria-hidden="true"]')) return;
            fetch("/api/preregistration/", { credentials: "same-origin" })
                .then(function (res) {
                    if (!res.ok) throw new Error("HTTP " + res.status);
                    return res.json();
                })
                .then(applyPayload)
                .catch(function () {
                    if (statusEl) {
                        statusEl.classList.add("is-error");
                        statusEl.textContent = "Ошибка загрузки предрегистрации";
                    }
                });
        }

        if (viewport && zoomLayer) {
            var btnIn = root.querySelector("[data-prereg-zoom-in]");
            var btnOut = root.querySelector("[data-prereg-zoom-out]");
            var btnReset = root.querySelector("[data-prereg-zoom-reset]");
            if (btnIn) {
                btnIn.addEventListener("click", function () {
                    scale = Math.min(maxScale, scale * 1.25);
                    applyZoom();
                });
            }
            if (btnOut) {
                btnOut.addEventListener("click", function () {
                    scale = Math.max(minScale, scale / 1.25);
                    if (scale === 1) {
                        tx = 0;
                        ty = 0;
                    }
                    applyZoom();
                });
            }
            if (btnReset) btnReset.addEventListener("click", resetZoom);

            viewport.addEventListener("wheel", function (event) {
                event.preventDefault();
                var factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
                var next = Math.min(maxScale, Math.max(minScale, scale * factor));
                if (next === scale) return;
                var rect = viewport.getBoundingClientRect();
                var cx = event.clientX - rect.left;
                var cy = event.clientY - rect.top;
                tx = cx - ((cx - tx) * next) / scale;
                ty = cy - ((cy - ty) * next) / scale;
                scale = next;
                if (scale === 1) {
                    tx = 0;
                    ty = 0;
                }
                applyZoom();
            }, { passive: false });

            viewport.addEventListener("pointerdown", function (event) {
                if (event.button !== 0) return;
                dragging = true;
                lastX = event.clientX;
                lastY = event.clientY;
                viewport.classList.add("is-panning");
                hideTip();
                try {
                    viewport.setPointerCapture(event.pointerId);
                } catch (e) {}
            });
            viewport.addEventListener("pointermove", function (event) {
                if (dragging) {
                    tx += event.clientX - lastX;
                    ty += event.clientY - lastY;
                    lastX = event.clientX;
                    lastY = event.clientY;
                    applyZoom();
                    return;
                }
                var regionEl = regionFromEventTarget(event.target);
                if (regionEl) showTip(regionEl, event.clientX, event.clientY);
                else hideTip();
            });
            function endPan(event) {
                if (!dragging) return;
                dragging = false;
                viewport.classList.remove("is-panning");
                try {
                    viewport.releasePointerCapture(event.pointerId);
                } catch (e) {}
            }
            viewport.addEventListener("pointerup", endPan);
            viewport.addEventListener("pointercancel", endPan);
            viewport.addEventListener("pointerleave", hideTip);
        }

        // Имена регионов до первого ответа API — чтобы ховер уже работал.
        svg.querySelectorAll(".russia-region").forEach(function (path) {
            var code = path.id;
            if (!code) return;
            var name = regionNames[code] || code;
            path.setAttribute("data-region-name", name);
            path.setAttribute("data-team-count", "0");
            path.setAttribute("aria-label", name);
        });

        load();
        timer = window.setInterval(load, POLL_MS);
        document.addEventListener("visibilitychange", function () {
            if (document.visibilityState === "visible") load();
        });
        root.addEventListener(
            "remove",
            function () {
                if (timer) window.clearInterval(timer);
            },
            { once: true }
        );
    }

    function initAllPreregMaps() {
        document.querySelectorAll("[data-prereg]").forEach(initPreregMap);
    }

    initAllRussiaMaps();
    initAllPreregMaps();

    if (!preloader || reduce || typeof anime === "undefined") {
        hidePreloader();
        return;
    }

    var orb = preloader.querySelector(".preloader-orb");
    anime.timeline({ easing: "easeInOutCubic" })
        .add({
            targets: orb,
            scale: [0.15, 1.2, 1],
            duration: 680
        })
        .add({
            targets: preloader,
            clipPath: ["circle(150% at 50% 50%)", "circle(0% at 50% 50%)"],
            duration: 780,
            complete: hidePreloader
        });
})();
