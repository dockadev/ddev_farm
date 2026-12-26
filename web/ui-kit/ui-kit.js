/* ==========================================================================
   DDEV Studio — Afterglow UI Kit v1.1.0
   Vanilla JS, zero dependencies. Exposes window.DDEV.

   API:
     DDEV.openModal(idOrElement, opener?)     DDEV.closeModal(idOrElement?)
     DDEV.closeAllModals()
     DDEV.toast({ title, message, type, timeout })  -> HTMLElement
     DDEV.dismissToast(element)
     DDEV.nuiPost(event, data?)               -> Promise<object|null>
     DDEV.nuiOn(handler)                      -> unsubscribe()
     DDEV.isNui
   ========================================================================== */

(function () {
    "use strict";

    var VERSION = "1.1.0";

    var ICONS = {
        info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8h.01"/></svg>',
        success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.4 12.2 2.5 2.4 4.7-5.1"/></svg>',
        warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.8 21 19.5H3L12 3.8Z"/><path d="M12 9.6v4.4"/><path d="M12 16.9h.01"/></svg>',
        error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6"/><path d="m15 9-6 6"/></svg>',
        close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12"/><path d="m18 6-12 12"/></svg>'
    };

    var TOAST_TYPES = ["info", "success", "warning", "error"];
    var MAX_TOASTS = 4;
    var FOCUSABLE_SELECTOR = [
        "a[href]",
        "button:not([disabled])",
        "input:not([disabled])",
        "select:not([disabled])",
        "textarea:not([disabled])",
        '[tabindex]:not([tabindex="-1"])'
    ].join(",");

    var openModals = [];
    var modalOpeners = new WeakMap();
    var modalHideTimers = new WeakMap();
    var toastTimers = new WeakMap();

    function prefersReducedMotion() {
        return typeof window.matchMedia === "function" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    function resolveModal(target) {
        if (target && typeof target === "object" && target.nodeType === 1) {
            return target.classList.contains("ddev-modal") ? target : null;
        }
        if (typeof target === "string" && target) {
            var el = document.getElementById(target);
            return el && el.classList.contains("ddev-modal") ? el : null;
        }
        return null;
    }

    function getFocusable(modal) {
        return Array.prototype.slice
            .call(modal.querySelectorAll(FOCUSABLE_SELECTOR))
            .filter(function (el) {
                return el.getClientRects().length > 0 && !el.hasAttribute("hidden");
            });
    }

    function syncBodyScrollLock() {
        document.documentElement.classList.toggle("ddev-modal-open", openModals.length > 0);
    }

    function openModal(target, opener) {
        var modal = resolveModal(target);
        if (!modal) {
            return null;
        }

        var pendingHide = modalHideTimers.get(modal);
        if (pendingHide) {
            window.clearTimeout(pendingHide);
            modalHideTimers.delete(modal);
        }

        if (openModals.indexOf(modal) === -1) {
            openModals.push(modal);
            modalOpeners.set(modal, opener || document.activeElement);
        }

        modal.hidden = false;
        modal.removeAttribute("aria-hidden");

        /* Force a frame so the open transition always plays. */
        void modal.offsetWidth;
        modal.classList.add("is-open");
        syncBodyScrollLock();

        var focusTarget =
            modal.querySelector("[data-ddev-autofocus]") ||
            getFocusable(modal)[0] ||
            modal.querySelector(".ddev-modal__panel");

        if (focusTarget) {
            if (focusTarget === modal.querySelector(".ddev-modal__panel") &&
                !focusTarget.hasAttribute("tabindex")) {
                focusTarget.setAttribute("tabindex", "-1");
            }
            window.setTimeout(function () {
                try {
                    focusTarget.focus({ preventScroll: true });
                } catch (err) {
                    focusTarget.focus();
                }
            }, prefersReducedMotion() ? 0 : 40);
        }

        return modal;
    }

    function closeModal(target) {
        var modal = target ? resolveModal(target) : openModals[openModals.length - 1];
        if (!modal || openModals.indexOf(modal) === -1) {
            return false;
        }

        openModals.splice(openModals.indexOf(modal), 1);
        modal.classList.remove("is-open");
        modal.setAttribute("aria-hidden", "true");
        syncBodyScrollLock();

        var opener = modalOpeners.get(modal);
        modalOpeners.delete(modal);

        var hide = function () {
            modal.hidden = true;
            modalHideTimers.delete(modal);
            if (opener && typeof opener.focus === "function" && document.contains(opener)) {
                try {
                    opener.focus({ preventScroll: true });
                } catch (err) {
                    opener.focus();
                }
            }
        };

        if (prefersReducedMotion()) {
            hide();
        } else {
            modalHideTimers.set(modal, window.setTimeout(hide, 240));
        }
        return true;
    }

    function closeAllModals() {
        openModals.slice().forEach(function (modal) {
            closeModal(modal);
        });
    }

    function trapFocus(event, modal) {
        var items = getFocusable(modal);
        if (!items.length) {
            event.preventDefault();
            return;
        }
        var first = items[0];
        var last = items[items.length - 1];
        var active = document.activeElement;

        if (!modal.contains(active)) {
            event.preventDefault();
            first.focus();
            return;
        }
        if (event.shiftKey && active === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
        }
    }

    function getToastStack() {
        var stack = document.querySelector(".ddev-toast-stack");
        if (!stack) {
            stack = document.createElement("div");
            stack.className = "ddev-toast-stack";
            stack.setAttribute("role", "region");
            stack.setAttribute("aria-label", "Notifications");
            document.body.appendChild(stack);
        }
        return stack;
    }

    function dismissToast(toastEl) {
        if (!toastEl || toastEl.classList.contains("is-leaving")) {
            return;
        }
        var timerId = toastTimers.get(toastEl);
        if (timerId) {
            window.clearTimeout(timerId);
            toastTimers.delete(toastEl);
        }
        toastEl.classList.add("is-leaving");

        var remove = function () {
            if (toastEl.parentNode) {
                toastEl.parentNode.removeChild(toastEl);
            }
        };

        if (prefersReducedMotion()) {
            remove();
        } else {
            var done = false;
            var finish = function () {
                if (done) return;
                done = true;
                remove();
            };
            toastEl.addEventListener("animationend", finish, { once: true });
            window.setTimeout(finish, 320);
        }
    }

    function toast(options) {
        options = options || {};
        var type = TOAST_TYPES.indexOf(options.type) !== -1 ? options.type : "info";
        var timeout = options.timeout === undefined ? 3800 : Math.max(0, Number(options.timeout) || 0);
        var stack = getToastStack();

        while (stack.children.length >= MAX_TOASTS) {
            dismissToast(stack.firstElementChild);
            if (stack.firstElementChild && stack.firstElementChild.classList.contains("is-leaving")) {
                break;
            }
        }

        var el = document.createElement("div");
        el.className = "ddev-toast ddev-toast--" + type;
        el.setAttribute("role", type === "warning" || type === "error" ? "alert" : "status");

        var icon = document.createElement("span");
        icon.className = "ddev-toast__icon";
        icon.innerHTML = ICONS[type];

        var content = document.createElement("div");
        content.className = "ddev-toast__content";

        if (options.title) {
            var title = document.createElement("div");
            title.className = "ddev-toast__title";
            title.textContent = String(options.title);
            content.appendChild(title);
        }
        if (options.message) {
            var message = document.createElement("div");
            message.className = "ddev-toast__msg";
            message.textContent = String(options.message);
            content.appendChild(message);
        }

        var close = document.createElement("button");
        close.type = "button";
        close.className = "ddev-toast__close";
        close.setAttribute("aria-label", "Dismiss notification");
        close.setAttribute("data-ddev-toast-close", "");
        close.innerHTML = ICONS.close;

        el.appendChild(icon);
        el.appendChild(content);
        el.appendChild(close);

        if (timeout > 0) {
            var timerBar = document.createElement("span");
            timerBar.className = "ddev-toast__timer";
            timerBar.style.animationDuration = timeout + "ms";
            el.appendChild(timerBar);
            toastTimers.set(el, window.setTimeout(function () {
                dismissToast(el);
            }, timeout));
        }

        stack.appendChild(el);
        return el;
    }

    /* ---- FiveM NUI bridge helpers --------------------------------------- */

    var isNui = typeof window.GetParentResourceName === "function";

    function nuiPost(eventName, data) {
        if (!isNui || typeof fetch !== "function") {
            return Promise.resolve(null);
        }
        var resource = window.GetParentResourceName();
        return fetch("https://" + resource + "/" + encodeURIComponent(eventName), {
            method: "POST",
            headers: { "Content-Type": "application/json; charset=UTF-8" },
            body: JSON.stringify(data || {})
        })
            .then(function (response) {
                return response.json().catch(function () {
                    return null;
                });
            })
            .catch(function (err) {
                console.error("[DDEV UI] NUI callback failed: " + eventName, err);
                return null;
            });
    }

    function nuiOn(handler) {
        if (typeof handler !== "function") {
            return function () {};
        }
        var listener = function (event) {
            if (event.data && typeof event.data.action === "string") {
                handler(event.data, event);
            }
        };
        window.addEventListener("message", listener);
        return function () {
            window.removeEventListener("message", listener);
        };
    }

    /* ---- Global listeners (delegated, bind once) ------------------------- */

    document.addEventListener("click", function (event) {
        var target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        var opener = target.closest("[data-ddev-modal-open]");
        if (opener) {
            event.preventDefault();
            openModal(opener.getAttribute("data-ddev-modal-open"), opener);
            return;
        }

        var closer = target.closest("[data-ddev-modal-close]");
        if (closer) {
            var hostModal = closer.closest(".ddev-modal");
            if (hostModal) {
                event.preventDefault();
                closeModal(hostModal);
            }
            return;
        }

        var toastCloser = target.closest("[data-ddev-toast-close]");
        if (toastCloser) {
            event.preventDefault();
            dismissToast(toastCloser.closest(".ddev-toast"));
        }
    });

    document.addEventListener("keydown", function (event) {
        if (!openModals.length) return;

        if (event.key === "Escape") {
            event.preventDefault();
            closeModal(openModals[openModals.length - 1]);
            return;
        }

        if (event.key === "Tab") {
            trapFocus(event, openModals[openModals.length - 1]);
        }
    });

    function init() {
        var modals = document.querySelectorAll(".ddev-modal");
        Array.prototype.forEach.call(modals, function (modal) {
            if (modal.hidden) {
                modal.setAttribute("aria-hidden", "true");
            }
        });
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }

    window.DDEV = {
        version: VERSION,
        isNui: isNui,
        openModal: openModal,
        closeModal: closeModal,
        closeAllModals: closeAllModals,
        toast: toast,
        dismissToast: dismissToast,
        nuiPost: nuiPost,
        nuiOn: nuiOn
    };
})();
