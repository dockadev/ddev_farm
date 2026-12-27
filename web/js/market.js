let currentPrices = {};

let currentProgress = null;

let playerStock = {};

let currentCrates = null;

let currentFocus = null;

// Booklet state: one page per crop (+ crates page when enabled). Page turns
// are handled by the vendored StPageFlip engine (web/vendor/page-flip.browser.js,
// UMD global `St`); this section builds the page elements, hands them to the
// engine, and mirrors the engine's current page into the tabs/counter.
let bookPageKey = null;

let bookIndex = 0;

let bookPageDefs = [];

let bookFlip = null;

let bookFallback = false;

let bookPendingPages = null;

// Real page elements handed to StPageFlip (loadFromHTML / updateFromHtml).
// A forward flip's turning sheet is a cloneNode() of the current page (see
// bookInstallBackObserver), never one of these; the WeakSet tells them apart
// without keeping replaced pages alive.
let bookRealPages = new WeakSet();

let bookBackObserver = null;

let bookBackObserverHost = null;

// Chained page travel: bookGoTo may need several adjacent flips to reach a
// tab several pages away (e.g. Apple -> Crates). bookTravelTarget holds the
// final page index; each landed flip schedules the next adjacent flip until
// it is reached (or travel is cancelled by a re-render / close / user fold).
let bookTravelTarget = null;

let bookTravelTimer = null;

let bookTravelWatchdog = null;

let bookTravelScheduled = false;

let bookTravelAttempts = 0;

let bookTravelWaitPolls = 0;

const BOOK_TRAVEL_STEP_MS = 60;

// StPageFlip's built-in corner grab zone is 1/5 of the page diagonal
// (~101px on 426x272) and curled the sheet over the top-right
// price/qty/PACK controls; we override the controller's corner test on
// our instance with diagonal / this divisor (~56px -- roughly half the
// grab width, same four-corner square shape). Single shared constant so
// the backward-flip bypass below stays in sync.
const BOOK_CORNER_DIVISOR = 9;

const BOOK_TRAVEL_WATCHDOG_MS = 1500;

function bookReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function qualityLabel(quality) {
    const key = ['qualitySpoiled', 'qualityNormal', 'qualityPrime'][quality];
    return t(key);
}

const QUALITY_ICON_SUFFIX = ['_spoiled', '', '_prime'];

const SELL_DONE_MS = 450;

function btnInner(label) {
    return `<span class="btn-label">${label}</span>` +
        `<span class="btn-sold">${t('marketSold')}</span>`;
}

function qualityIcon(key, quality) {
    const suffix = QUALITY_ICON_SUFFIX[quality] !== undefined ? QUALITY_ICON_SUFFIX[quality] : '';
    return suffix ? `${key}${suffix}.png` : `${key}.png`;
}

function normalizeStock(entry) {
    if (typeof entry === 'number') {
        return { total: entry, broken: 0, normal: entry, good: 0 };
    }
    if (entry && typeof entry === 'object') {
        return {
            total: entry.total || 0,
            broken: entry.broken || 0,
            normal: entry.normal || 0,
            good: entry.good || 0,
        };
    }
    return { total: 0, broken: 0, normal: 0, good: 0 };
}

function priceTrend(index, change) {
    const cap = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);
    const pct = typeof change === 'number' ? change : null;

    if (pct !== null) {
        if (pct > 0.05) {
            return { icon: '', cls: 'trend-up', text: `${pct.toFixed(1)}% ${cap(t('priceRising'))}` };
        }

        if (pct < -0.05) {
            return { icon: '', cls: 'trend-down', text: `${Math.abs(pct).toFixed(1)}% ${cap(t('priceFalling'))}` };
        }

        return { icon: '—', cls: 'trend-flat', text: '' };
    }

    const value = typeof index === 'number' ? index : 1.0;

    if (value > 1.03) {
        const fallbackPct = Math.round((value - 1) * 100);
        return { icon: '', cls: 'trend-up', text: `${fallbackPct}% ${cap(t('priceRising'))}` };
    }

    if (value < 0.97) {
        const fallbackPct = Math.round((1 - value) * 100);
        return { icon: '', cls: 'trend-down', text: `${fallbackPct}% ${cap(t('priceFalling'))}` };
    }

    return { icon: '—', cls: 'trend-flat', text: '' };
}

function cratesEnabled() {
    return !!(currentCrates && currentCrates.enabled);
}

function cratesRequired() {
    return (currentCrates && currentCrates.requiredCount) || 10;
}

function packDisabledFor(part, quality) {
    const info = currentCrates;
    if (!info) return true;
    if (quality === 0 && info.allowSpoiled === false) return true;
    return part.n < cratesRequired() || (info.emptyCount || 0) < 1;
}

function openMarket(prices, stock, progress, focus, crates) {
    currentPrices = prices || {};
    playerStock = stock || {};
    currentFocus = focus || null;
    if (focus) bookPageKey = focus;
    if (crates) currentCrates = crates;

    if (progress) currentProgress = progress;

    document.getElementById('market-container').classList.remove('hidden');
    document.getElementById('market-container').setAttribute('aria-hidden', 'false');
    renderMarket();
    renderProgress();
}

function renderProgress() {
    const el = document.getElementById('market-progress');
    if (!el) return;

    const p = currentProgress;

    if (!p || !p.enabled) {
        el.classList.add('hidden');
        el.innerHTML = '';
        return;
    }

    const bonusPct = (Math.round((p.bonus || 0) * 1000) / 10).toFixed(1);
    const isMax = !p.nextAt;

    let pct = 100;
    let nextText = t('marketMaxLevel');

    if (!isMax) {
        const span = Math.max(1, p.nextAt - (p.currentAt || 0));
        pct = Math.max(0, Math.min(100, ((p.units - (p.currentAt || 0)) / span) * 100));
        nextText = `${p.units} / ${p.nextAt}`;
    }

    el.innerHTML =
        '<span class="mp-level">Lv. ' + p.level + '</span>' +
        `<span class="mp-bonus">${t('marketBonusLabel')} +${bonusPct}%</span>` +
        `<div class="mp-bar"><i style="width:${pct}%"></i></div>` +
        `<span class="mp-next">${nextText}</span>`;

    el.classList.remove('hidden');
}

function closeMarket() {
    bookCancelTravel();
    currentFocus = null;
    document.getElementById('market-container').classList.add('hidden');
    document.getElementById('market-container').setAttribute('aria-hidden', 'true');
    fetch('https://ddev_farm/closeMarket', { method: 'POST' });
}

function updatePrices(prices, stock, progress, crates) {
    // A price re-render cancels any chained travel: pages are rebuilt and
    // bookPageKey preserves the page the user is on.
    bookCancelTravel();
    currentPrices = prices || currentPrices;
    if (stock) playerStock = stock;
    if (progress) currentProgress = progress;
    if (crates) currentCrates = crates;

    if (!document.getElementById('market-container').classList.contains('hidden')) {
        renderMarket();
        renderProgress();
    }
}

// Legacy hover detail card was removed by the booklet; kept as a safe no-op
// for any older callers.
function hideDetail() {
}

function bookCurrentIndex() {
    if (bookFlip && typeof bookFlip.getCurrentPageIndex === 'function') {
        return bookFlip.getCurrentPageIndex();
    }

    return bookIndex;
}

function bookFlipState() {
    if (bookFlip && typeof bookFlip.getState === 'function') return bookFlip.getState();

    return 'read';
}

// A corner-peek hover ('fold_corner') is not treated as animating: the
// library finishes it on the next mouse move, while a real flip or a
// user fold must not have its pages swapped underneath it.
function bookIsAnimating() {
    const state = bookFlipState();
    return state === 'flipping' || state === 'user_fold';
}

function bookCancelTravel() {
    bookTravelTarget = null;
    bookTravelAttempts = 0;
    bookTravelWaitPolls = 0;
    bookTravelScheduled = false;

    if (bookTravelTimer !== null) {
        clearTimeout(bookTravelTimer);
        bookTravelTimer = null;
    }

    if (bookTravelWatchdog !== null) {
        clearTimeout(bookTravelWatchdog);
        bookTravelWatchdog = null;
    }
}

function bookTravelFallbackTo(target) {
    const finalTarget = Math.max(0, Math.min(target, bookPageDefs.length - 1));

    // Cancel first so the flip event fired by turnToPage cannot re-chain.
    bookCancelTravel();

    if (bookFlip) {
        try {
            bookFlip.turnToPage(finalTarget);
        } catch (err) {
        }
    }

    bookSyncUI(finalTarget);
}

// Animated one-page-back turn. flipPrev('bottom') cannot work in portrait:
// the library builds its start point as a raw { x: 10, y: height - 2 }, and
// Flip.flip vetoes it via isPointOnCorners once disableFlipByClick is on
// (convertToBook subtracts rect.left, which is -pageWidth in portrait, so
// bookPos.x lands at pageWidth + 10, outside every corner zone). Bypass by
// calling the public flip controller directly with a book-space bottom-left
// corner point: rect.left + inset converts back to a small bookPos.x, which
// passes isPointOnCorners, picks BACK direction and the bottom corner, and
// runs the same animated reverse flip as a bottom-left corner drag.
function bookFlipPrevAnimated() {
    if (!bookFlip) return false;

    let portrait = false;

    try {
        portrait = !!(bookFlip.getOrientation && bookFlip.getOrientation() === 'portrait');
    } catch (err) {
        portrait = false;
    }

    if (!portrait) {
        try {
            if (typeof bookFlip.flipPrev === 'function') bookFlip.flipPrev('bottom');
        } catch (err) {
            return false;
        }

        return bookIsAnimating();
    }

    try {
        if (typeof bookFlip.getFlipController !== 'function' || typeof bookFlip.getBoundsRect !== 'function') {
            if (typeof bookFlip.flipPrev === 'function') bookFlip.flipPrev('bottom');
            return bookIsAnimating();
        }

        const ctrl = bookFlip.getFlipController();
        const rect = bookFlip.getBoundsRect();

        if (!ctrl || typeof ctrl.flip !== 'function' || !rect) return false;

        const pageWidth = typeof rect.pageWidth === 'number' ? rect.pageWidth : 0;
        const height = typeof rect.height === 'number' ? rect.height : 0;
        const cornerSize = Math.sqrt(pageWidth * pageWidth + height * height) / BOOK_CORNER_DIVISOR;
        const inset = cornerSize > 4 ? Math.min(50, Math.max(1, cornerSize / 2)) : 1;

        ctrl.flip({ x: rect.left + inset, y: rect.top + rect.height - 2 });
    } catch (err) {
        return false;
    }

    return bookIsAnimating();
}

function bookFlipNextAnimated() {
    if (!bookFlip) return false;

    try {
        bookFlip.flipNext('bottom');
    } catch (err) {
        return false;
    }

    return bookIsAnimating();
}

function bookStartAdjacentFlip(dir) {
    if (!bookFlip || bookIsAnimating()) return false;
    return dir > 0 ? bookFlipNextAnimated() : bookFlipPrevAnimated();
}

function bookScheduleTravelStep() {
    if (bookTravelTarget === null || bookTravelScheduled) return;

    bookTravelScheduled = true;
    bookTravelTimer = setTimeout(function () {
        bookTravelTimer = null;
        bookTravelScheduled = false;
        bookContinueTravel();
    }, BOOK_TRAVEL_STEP_MS);
}

function bookArmTravelWatchdog() {
    if (bookTravelWatchdog !== null) clearTimeout(bookTravelWatchdog);

    bookTravelWatchdog = setTimeout(function () {
        bookTravelWatchdog = null;

        if (bookTravelTarget === null) return;

        if (bookIsAnimating()) {
            bookArmTravelWatchdog();
            return;
        }

        // A flip finished (or failed to emit 'flip') without chaining:
        // continue toward the target, or fall back inside bookContinueTravel.
        bookContinueTravel();
    }, BOOK_TRAVEL_WATCHDOG_MS);
}

function bookBeginTravelStep() {
    if (bookTravelTarget === null || !bookFlip) return false;

    const target = bookTravelTarget;
    const current = bookCurrentIndex();

    if (current === target) {
        bookCancelTravel();
        bookSyncUI(current);
        return true;
    }

    if (bookReducedMotion()) {
        bookTravelFallbackTo(target);
        return false;
    }

    if (bookIsAnimating()) {
        bookScheduleTravelStep();
        return false;
    }

    const maxAttempts = Math.max(8, bookPageDefs.length * 3 + 2);

    if (bookTravelAttempts >= maxAttempts) {
        bookTravelFallbackTo(target);
        return false;
    }

    bookTravelAttempts += 1;
    bookTravelWaitPolls = 0;

    const started = bookStartAdjacentFlip(target > current ? 1 : -1);

    if (!started) {
        // Flip refused to start (state not read, boundary, vetoed corner):
        // jump instantly so navigation never dead-ends.
        bookTravelFallbackTo(target);
        return false;
    }

    bookArmTravelWatchdog();
    return true;
}

function bookContinueTravel() {
    if (bookTravelTarget === null) return;

    const target = bookTravelTarget;
    const current = bookCurrentIndex();

    if (current === target) {
        bookCancelTravel();
        bookSyncUI(current);
        return;
    }

    if (bookReducedMotion()) {
        bookTravelFallbackTo(target);
        return;
    }

    if (bookIsAnimating()) {
        bookTravelWaitPolls += 1;

        if (bookTravelWaitPolls > 30) {
            // Stuck mid-animation for well over one flip duration: stop
            // chaining instead of polling forever. The in-flight flip (if
            // it ever lands) still syncs the UI via the 'flip' handler.
            bookCancelTravel();
            return;
        }

        bookScheduleTravelStep();
        return;
    }

    bookBeginTravelStep();
}

// Mirror the current page into the counter, tabs and prev/next buttons.
// Safe with zero pages (counter shows 0 / 0, buttons disabled).
function bookSyncUI(index) {
    const total = bookPageDefs.length;

    if (total === 0) {
        bookIndex = 0;
    } else {
        bookIndex = Math.max(0, Math.min(index, total - 1));
    }

    if (bookPageDefs[bookIndex]) bookPageKey = bookPageDefs[bookIndex].key;

    const countEl = document.getElementById('market-pagecount');
    if (countEl) countEl.textContent = total ? `${bookIndex + 1} / ${total}` : '0 / 0';

    const prevBtn = document.getElementById('market-prev');
    if (prevBtn) prevBtn.disabled = bookIndex <= 0;

    const nextBtn = document.getElementById('market-next');
    if (nextBtn) nextBtn.disabled = bookIndex >= total - 1;

    document.querySelectorAll('#market-tabs .book-tab').forEach((tab, i) => {
        const active = i === bookIndex;
        tab.classList.toggle('is-active', active);

        if (active) tab.setAttribute('aria-current', 'true');
        else tab.removeAttribute('aria-current');
    });
}

function bookRenderTabs() {
    const tabsEl = document.getElementById('market-tabs');
    if (!tabsEl) return;

    tabsEl.innerHTML = '';

    bookPageDefs.forEach((def, i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'book-tab' + (i === bookIndex ? ' is-active' : '');
        tab.dataset.page = def.key;
        tab.dataset.index = String(i);
        tab.setAttribute('aria-label', def.label || def.key);

        if (def.icon) {
            const img = document.createElement('img');
            img.src = `images/${def.icon}`;
            img.alt = '';
            tab.appendChild(img);
        }

        const label = document.createElement('span');
        label.textContent = def.label || def.key;
        tab.appendChild(label);
        tabsEl.appendChild(tab);
    });
}

// Only used if the vendored engine failed to load/init: stack the pages in
// the host and show the current one, so tabs/arrows still work.
function bookApplyFallback(pages, index) {
    const host = document.getElementById('market-book');
    if (!host) return;

    bookFallback = true;
    host.classList.add('book-stf--fallback');
    host.innerHTML = '';

    pages.forEach((pageEl, i) => {
        pageEl.classList.toggle('hidden', i !== index);
        host.appendChild(pageEl);
    });
}

function bookTrackRealPages(pages) {
    if (!pages) return;

    pages.forEach(function (pageEl) {
        if (pageEl) bookRealPages.add(pageEl);
    });
}

// Forward flips turn a temporary clone of the current page (StPageFlip's
// HTMLPage.newTemporaryCopy: cloneNode(true) appended to the page parent,
// then clipped/rotated as the flipping sheet, and removed again by
// hideTemporaryCopy at rest). Unblanked, the folded-over side of that single
// sheet re-shows the current page's front content -- the duplicate text the
// user saw mid-drag. Watch the book host and blank any appended .book-page
// that is not a real page: its contents become a single .book-back slot
// holding only the dockadev ink stamp printed bottom-center, while the
// clone keeps its crop-<key> class / --crop-tone so the torn sheet and
// coloured stripe in paper.css still render as the cream backside. Real pages
// (bookRealPages) and the backward path -- which flips the real previous
// page, no clone -- are left untouched. Installed once per host; the host
// lives for the resource, and updateFromHtml only refreshes bookRealPages.
function bookInstallBackObserver() {
    const host = document.getElementById('market-book');

    if (!host) return;

    if (bookBackObserver) {
        if (bookBackObserverHost === host) return;
        bookBackObserver.disconnect();
        bookBackObserver = null;
    }

    if (typeof MutationObserver === 'undefined') return;

    bookBackObserver = new MutationObserver(function (mutations) {
        for (const mutation of mutations) {
            for (const node of mutation.addedNodes) {
                if (node.nodeType !== 1 || !(node instanceof HTMLElement)) continue;
                if (!node.classList.contains('book-page')) continue;
                if (bookRealPages.has(node)) continue;
                if (node.classList.contains('book-page--back')) continue;

                node.classList.add('book-page--back');
                node.setAttribute('aria-hidden', 'true');
                node.innerHTML = '<div class="book-back" aria-hidden="true"><span class="brand book-back-brand"><span class="brand-name">docka</span><span class="brand-dev">dev</span></span></div>';
            }
        }
    });
    bookBackObserver.observe(host, { childList: true, subtree: true });
    bookBackObserverHost = host;
}

function bookShrinkCornerZone(flip) {
    try {
        if (!flip || typeof flip.getFlipController !== 'function') return;

        const ctrl = flip.getFlipController();

        if (!ctrl || typeof ctrl.isPointOnCorners !== 'function') return;

        ctrl.isPointOnCorners = function (point) {
            const rect = this.getBoundsRect();
            const bookPos = this.render.convertToBook(point);
            const s = Math.sqrt(rect.pageWidth * rect.pageWidth + rect.height * rect.height) / BOOK_CORNER_DIVISOR;

            return bookPos.x > 0 && bookPos.y > 0 && bookPos.x < rect.width && bookPos.y < rect.height &&
                (bookPos.x < s || bookPos.x > rect.width - s) &&
                (bookPos.y < s || bookPos.y > rect.height - s);
        };
    } catch (err) {
    }
}

function bookCreateFlip(targetIndex) {
    const host = document.getElementById('market-book');

    if (!host || !window.St || !window.St.PageFlip) return null;

    const flip = new St.PageFlip(host, {
        width: 426,
        height: 272,
        size: 'stretch',
        minWidth: 260,
        maxWidth: 426,
        minHeight: 160,
        maxHeight: 272,
        usePortrait: true,
        showCover: false,
        // flippingTime must stay > 0 (the library rejects 0); 1ms is the
        // instant turn used for reduced motion.
        flippingTime: bookReducedMotion() ? 1 : 420,
        drawShadow: true,
        maxShadowOpacity: 0.35,
        clickEventForward: true,
        disableFlipByClick: true,
        mobileScrollSupport: false,
        startZIndex: 0,
        autoSize: true,
        swipeDistance: 30,
        showPageCorners: true,
        startPage: targetIndex,
    });

    bookShrinkCornerZone(flip);
    bookInstallBackObserver();

    // Portrait + showCover:false => the flip index is the page index (0-based).
    flip.on('flip', function (event) {
        const index = event && typeof event.data === 'number' ? event.data : flip.getCurrentPageIndex();
        bookSyncUI(index);

        // Chain multi-page travel one adjacent flip at a time. Deferred:
        // 'flip' fires synchronously inside the turn completion, before the
        // library sets state back to 'read', so starting the next flip here
        // would be reset away by that completion tail.
        if (bookTravelTarget !== null) {
            if (index === bookTravelTarget) {
                bookCancelTravel();
            } else {
                bookScheduleTravelStep();
            }
        }
    });

    flip.on('changeState', function (event) {
        if (!event) return;

        if (event.data === 'user_fold') {
            // The user grabbed a corner themselves: a new user action, so
            // any chained programmatic travel stops here.
            bookCancelTravel();
            return;
        }

        if (event.data !== 'read') return;

        // A flip that finished while the market was closed must not swap
        // pages against a hidden (zero-sized) host; the next open re-renders.
        const container = document.getElementById('market-container');
        if (container && container.classList.contains('hidden')) return;

        if (bookPendingPages) {
            const pending = bookPendingPages;
            bookPendingPages = null;
            // Prefer the page the flip just landed on (bookPageKey was
            // synced by the 'flip' handler) over the page captured when
            // the re-render was queued mid-flip.
            const landedIndex = bookPageDefs.findIndex((def) => def.key === bookPageKey);
            bookApplyPages(pending.pages, landedIndex >= 0 ? landedIndex : pending.index);
        }

        if (bookTravelTarget !== null && bookCurrentIndex() !== bookTravelTarget && !bookReducedMotion()) {
            bookScheduleTravelStep();
        }
    });

    flip.on('init', function () {
        bookSyncUI(flip.getCurrentPageIndex());
        flip.update();
    });

    return flip;
}

function bookApplyPages(pages, index) {
    // Every load path (loadFromHTML, updateFromHtml, queued pending pages and
    // the no-engine fallback) funnels through here, so register the real
    // elements before the engine appends any of them to the book host.
    bookTrackRealPages(pages);

    if (!pages.length) {
        bookSyncUI(index);
        return;
    }

    if (bookFallback || !window.St || !window.St.PageFlip) {
        bookApplyFallback(pages, index);
        bookSyncUI(index);
        return;
    }

    if (!bookFlip) {
        bookFlip = bookCreateFlip(index);

        if (!bookFlip) {
            bookApplyFallback(pages, index);
            bookSyncUI(index);
            return;
        }

        try {
            bookFlip.loadFromHTML(pages);
        } catch (err) {
            bookFlip = null;
            bookApplyFallback(pages, index);
            bookSyncUI(index);
            return;
        }

        bookSyncUI(index);
        if (typeof bookFlip.update === 'function') bookFlip.update();
        return;
    }

    if (bookIsAnimating()) {
        // Re-render landed mid-flip: hand the newest pages to the engine
        // once it is back at rest instead of swapping pages under the
        // in-flight animation (flushed by the changeState handler).
        bookPendingPages = { pages: pages, index: index };
        bookSyncUI(index);
        return;
    }

    bookFlip.updateFromHtml(pages);

    if (bookFlip.getCurrentPageIndex() !== index) bookFlip.turnToPage(index);

    bookSyncUI(index);

    if (typeof bookFlip.update === 'function') bookFlip.update();
}

function bookGoTo(targetIndex) {
    if (!bookPageDefs.length) return;

    const target = Math.max(0, Math.min(targetIndex, bookPageDefs.length - 1));
    const current = bookCurrentIndex();

    if (!bookFlip) {
        bookCancelTravel();
        if (target === current) return;

        bookIndex = target;
        document.querySelectorAll('#market-book > .book-page').forEach((pageEl, i) => {
            pageEl.classList.toggle('hidden', i !== target);
        });
        bookSyncUI(target);
        return;
    }

    // A corner drag in progress owns the book; nav clicks must not fight it.
    if (bookFlipState() === 'user_fold') return;

    if (bookIsAnimating()) {
        // A programmatic flip is in flight: this click is the new user
        // action and retargets the chain. The in-flight flip lands first,
        // then the 'flip' handler continues toward the new target.
        if (!bookReducedMotion()) {
            bookTravelTarget = target;
            bookTravelAttempts = 0;
        }

        return;
    }

    // A fresh navigation supersedes any pending chained travel.
    bookCancelTravel();

    if (target === current) return;

    if (bookReducedMotion()) {
        bookFlip.turnToPage(target);
        bookSyncUI(target);
        return;
    }

    // Animated path for both single steps and multi-page jumps: record the
    // final target and start exactly one adjacent flip now. Forward uses
    // flipNext('bottom'); backward uses bookFlipPrevAnimated() (the
    // flipPrev('bottom') portrait bypass documented there). Multi-page
    // jumps chain from the 'flip' handler via bookTravelTarget.
    bookTravelTarget = target;
    bookTravelAttempts = 0;
    bookBeginTravelStep();
}

function bookStep(dir) {
    bookGoTo(bookCurrentIndex() + (dir === 'next' ? 1 : -1));
}

function bookWireNav() {
    const prevBtn = document.getElementById('market-prev');

    if (prevBtn && !prevBtn.dataset.bookWired) {
        prevBtn.dataset.bookWired = '1';
        prevBtn.addEventListener('click', function () {
            bookStep('prev');
        });
    }

    const nextBtn = document.getElementById('market-next');

    if (nextBtn && !nextBtn.dataset.bookWired) {
        nextBtn.dataset.bookWired = '1';
        nextBtn.addEventListener('click', function () {
            bookStep('next');
        });
    }

    const tabsEl = document.getElementById('market-tabs');

    if (tabsEl && !tabsEl.dataset.bookWired) {
        tabsEl.dataset.bookWired = '1';
        tabsEl.addEventListener('click', function (event) {
            const tab = event.target.closest ? event.target.closest('.book-tab') : null;
            if (!tab) return;
            bookGoTo(parseInt(tab.dataset.index, 10) || 0);
        });
    }
}

function buildDetail(key, price, stock, detail) {
    if (!detail) return;

    const parts = [];
    if (stock.broken > 0) parts.push({ q: 0, n: stock.broken });
    if (stock.normal > 0) parts.push({ q: 1, n: stock.normal });
    if (stock.good > 0) parts.push({ q: 2, n: stock.good });

    const qtyHtml = parts.length
        ? `<div class="qty-list">${parts.map((p) => {
            const unit = price.qualityPrices ? price.qualityPrices[String(p.q)] : null;
            const unitText = unit !== null && unit !== undefined ? `$${unit}` : '';

            return `<div class="qty-row" data-quality="${p.q}" data-max="${p.n}">` +
                `<img src="images/${qualityIcon(key, p.q)}" alt="">` +
                `<span class="qty-name q${p.q}">${qualityLabel(p.q)}</span>` +
                `<span class="qty-have">${p.n}&times;</span>` +
                `<span class="qty-price">${unitText}</span>` +
                `<span class="qty-value">0</span>` +
                (cratesEnabled()
                    ? `<button class="btn btn--muted btn--sm crate-pack-btn sell-btn" data-quality="${p.q}" ${packDisabledFor(p, p.q) ? 'disabled' : ''}>${t('packCrate', cratesRequired())}</button>`
                    : '') +
                `</div>`;
        }).join('')}</div>`
        : '';

    detail.className = `mc-detail card crop-${key}`;
    detail.innerHTML = `
        <div class="mc-meta">
            <span>${t('marketColumnStock')} <b>${stock.total}</b></span>
            <span>${t('marketColumnBase')} <b>$${price.basePrice}</b></span>
        </div>
        ${qtyHtml}
        <div class="mc-foot">
            <span class="mc-total">${t('marketTotal')} <b class="qty-total">$0</b></span>
            <div class="detail-actions">
                ${stock.total > 0
                    ? `<button class="btn btn--primary btn--sm sell-btn sell-all" data-units="${stock.total}">${btnInner(t('marketSellAll'))}</button>
                       <button class="btn btn--accent btn--sm sell-btn sell-picked" disabled>${btnInner(t('marketSellCount', 0))}</button>`
                    : `<span class="no-stock">${t('marketNoStock')}</span>`}
            </div>
        </div>
    `;

    const picked = { 0: 0, 1: 0, 2: 0 };
    const sellPickedBtn = detail.querySelector('.sell-picked');
    const totalEl = detail.querySelector('.qty-total');

    function pickedTotal() {
        return picked[0] + picked[1] + picked[2];
    }

    function pickedAmount() {
        let sum = 0;

        for (const q of [0, 1, 2]) {
            if (picked[q] < 1) continue;

            const unit = price.qualityPrices
                ? Number(price.qualityPrices[String(q)]) || 0
                : 0;

            sum += picked[q] * unit;
        }

        return sum;
    }

    function refreshPicked() {
        const total = pickedTotal();

        if (sellPickedBtn) {
            const labelEl = sellPickedBtn.querySelector('.btn-label');
            if (labelEl) labelEl.textContent = t('marketSellCount', total);
            sellPickedBtn.disabled = total < 1;
        }

        if (totalEl) {
            totalEl.textContent = `$${pickedAmount()}`;
        }
    }

    detail.querySelectorAll('.qty-row').forEach((row) => {
        const quality = parseInt(row.dataset.quality, 10);
        const max = parseInt(row.dataset.max, 10) || 0;
        const valueEl = row.querySelector('.qty-value');

        row.addEventListener('wheel', function (e) {
            e.preventDefault();

            const step = e.deltaY < 0 ? 1 : -1;
            picked[quality] = Math.max(0, Math.min(max, picked[quality] + step));

            if (valueEl) valueEl.textContent = picked[quality];
            refreshPicked();
        }, { passive: false });
    });

    detail.querySelectorAll('.crate-pack-btn').forEach((btn) => {
        btn.addEventListener('click', function () {
            const quality = parseInt(btn.dataset.quality, 10);
            btn.disabled = true;
            postCrate('packCrate', { crop: key, quality: quality, crates: 1 }).then(renderMarket);
        });
    });

    const sellAllBtn = detail.querySelector('.sell-all');

    if (sellAllBtn) {
        sellAllBtn.addEventListener('click', function () {
            const items = [];

            if (stock.broken > 0) items.push({ quality: 0, units: stock.broken });
            if (stock.normal > 0) items.push({ quality: 1, units: stock.normal });
            if (stock.good > 0) items.push({ quality: 2, units: stock.good });

            if (items.length > 0) sellItems(key, items, sellAllBtn);
        });
    }

    if (sellPickedBtn) {
        sellPickedBtn.addEventListener('click', function () {
            const items = [];

            for (const q of [0, 1, 2]) {
                if (picked[q] > 0) items.push({ quality: q, units: picked[q] });
            }

            if (items.length > 0) sellItems(key, items, sellPickedBtn);
        });
    }

    refreshPicked();
}

function postCrate(endpoint, payload) {
    return fetch(`https://ddev_farm/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {}),
    }).catch(() => ({}));
}

function postSell(payload) {
    return fetch('https://ddev_farm/sell', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    }).catch(() => ({}));
}

function animateSell(btn, request) {
    if (!btn) {
        request.then(renderMarket);
        return;
    }

    const started = performance.now();

    btn.disabled = true;
    btn.classList.add('done');

    request.then(() => {
        const wait = Math.max(0, SELL_DONE_MS - (performance.now() - started));

        setTimeout(() => {
            btn.classList.remove('done');
            btn.disabled = false;
            renderMarket();
        }, wait);
    });
}

function sellItems(crop, items, btn) {
    animateSell(btn, postSell({ crop: crop, items: items }));
}

function sell(crop, units, btn, quality) {
    const payload = { crop: crop, units: units };

    if (typeof quality === 'number') {
        payload.quality = quality;
    }

    animateSell(btn, postSell(payload));
}

function buildCratesPage() {
    const el = document.createElement('div');
    el.className = 'book-page mc-crates';
    el.dataset.page = 'crates';

    const info = currentCrates;

    const rows = (info.crates || []).map((group) => {
        const price = currentPrices[group.crop];
        const unit = price && price.qualityPrices ? Number(price.qualityPrices[String(group.quality)]) || 0 : 0;
        const payout = Math.round(unit * group.count * (info.payoutMultiplier || 1.1));
        const label = price ? price.label : group.crop;

        return `<div class="mc-crate-row">` +
            `<img src="images/${qualityIcon(group.crop, group.quality)}" alt="">` +
            `<span class="mc-crate-name">${label} (${qualityLabel(group.quality)}) x${group.count}</span>` +
            `<span class="mc-crate-have">${group.have}</span>` +
            `<span class="mc-crate-price">$${payout}</span>` +
            `<button class="btn btn--primary btn--sm sell-btn mc-crate-sell" data-crop="${group.crop}" data-quality="${group.quality}" data-count="${group.count}">${t('sellCrate')}</button>` +
            `</div>`;
    }).join('');

    // Class, not id: StPageFlip clones page content while a page turns, and
    // a cloned id would duplicate it in the DOM during the flip.
    el.innerHTML =
        `<div class="mc-crates-head">` +
            `<span class="mc-crates-title">${t('cratesTitle')}</span>` +
            `<span class="mc-crates-empty">${t('emptyCrates')}: <b>${info.emptyCount || 0}</b></span>` +
            `<button class="btn btn--muted btn--sm sell-btn buy-crate-btn">${t('buyEmptyCrate')} ($${info.emptyPrice || 0})</button>` +
        `</div>` +
        (rows ? `<div class="mc-crate-rows">${rows}</div>` : '') +
        `<div class="mc-crates-hint">${t('cratesHint', info.requiredCount || 10)}</div>`;

    const buyBtn = el.querySelector('.buy-crate-btn');
    if (buyBtn) {
        buyBtn.addEventListener('click', function () {
            buyBtn.disabled = true;
            postCrate('buyEmptyCrate', {}).then(renderMarket);
        });
    }

    el.querySelectorAll('.mc-crate-sell').forEach((btn) => {
        btn.addEventListener('click', function () {
            btn.disabled = true;
            postCrate('sellCrate', {
                crop: btn.dataset.crop,
                quality: parseInt(btn.dataset.quality, 10),
                count: parseInt(btn.dataset.count, 10),
            }).then(renderMarket);
        });
    });

    return el;
}

function renderMarket() {
    // Re-rendering cancels chained travel safely: the rebuilt pages keep
    // the current page via bookPageKey and nothing stays half-flipping.
    bookCancelTravel();

    const host = document.getElementById('market-book');
    if (!host) return;

    const pages = [];
    const defs = [];
    const order = currentFocus ? [currentFocus] : ['apple', 'tomato', 'corn', 'orange'];

    for (const key of order) {
        const price = currentPrices[key];
        if (!price) continue;

        const stock = normalizeStock(playerStock[key]);
        const trend = priceTrend(price.index, price.change);

        const priceClass = price.price > price.basePrice ? 'price-up'
            : price.price < price.basePrice ? 'price-down' : '';
        const changePct = Math.round((price.change || 0) * 10) / 10;
        const prevPrice = price.previousPrice !== undefined ? price.previousPrice : price.price;
        const changeCls = changePct > 0 ? 'up' : changePct < 0 ? 'down' : '';
        const changeText = (changePct > 0 ? '+' : '') + changePct.toFixed(1) + '%';

        const card = document.createElement('div');
        card.className = `market-product book-page crop-${key}`;
        card.dataset.page = key;

        card.innerHTML = `
            <div class="mc-head">
                <img class="mc-icon" src="images/${price.icon || key + '.png'}" alt="">
                <div class="mc-title">
                    <span class="mc-name">${price.label}</span>
                    ${trend.text ? `<span class="mc-trend ${trend.cls}">${trend.icon} ${trend.text}</span>` : ''}
                </div>
                <div class="mc-price">
                    <span class="mc-now ${priceClass}">$${price.price}</span>
                    <span class="mc-prev ${changeCls}">$${prevPrice} · ${changeText}</span>
                </div>
            </div>
            <div class="mc-body"></div>
        `;

        buildDetail(key, price, stock, card.querySelector('.mc-body'));

        pages.push(card);
        defs.push({ key: key, label: price.label, icon: price.icon || key + '.png' });
    }

    if (cratesEnabled()) {
        pages.push(buildCratesPage());
        defs.push({ key: 'crates', label: t('cratesTitle'), icon: null });
    }

    bookPageDefs = defs;

    const found = defs.findIndex((def) => def.key === bookPageKey);
    const index = found >= 0 ? found : Math.max(0, Math.min(bookIndex, defs.length - 1));

    bookIndex = index;
    bookRenderTabs();
    bookApplyPages(pages, index);
    bookSyncUI(index);
}

bookWireNav();

window.addEventListener('keydown', function (event) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;

    const container = document.getElementById('market-container');
    if (!container || container.classList.contains('hidden')) return;

    const target = event.target;
    const tag = target && target.tagName ? target.tagName : '';

    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return;

    event.preventDefault();
    bookStep(event.key === 'ArrowRight' ? 'next' : 'prev');
});

window.addEventListener('message', function (event) {
    const data = event.data;
    if (!data || !data.action) return;

    if (data.action === 'openMarket') {
        openMarket(data.prices, data.stock, data.progress, data.focus, data.crates);
    } else if (data.action === 'updatePrices') {
        updatePrices(data.prices, data.stock, data.progress, data.crates);
    } else if (data.action === 'closeMarket') {
        bookCancelTravel();
        document.getElementById('market-container').classList.add('hidden');
    document.getElementById('market-container').setAttribute('aria-hidden', 'true');
    }
});
