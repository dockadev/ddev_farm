(function () {
    const layer = document.getElementById('marker-layer');
    if (!layer) return;

    const elements = new Map();
    let menuEl = null;
    let menuAnchor = { x: 0, y: 0 };

    function createMarker(id) {
        const el = document.createElement('div');
        el.className = 'marker';
        el.dataset.id = id;
        el.innerHTML =
            '<span class="marker-card">' +
            '<span class="marker-diamond"><span class="marker-key">E</span></span>' +
            '<span class="marker-label"></span>' +
            '</span>';

        layer.appendChild(el);
        elements.set(id, el);

        return el;
    }

    function renderMarkers(list) {
        const seen = new Set();
        const width = window.innerWidth;
        const height = window.innerHeight;

        (list || []).forEach(function (item) {
            seen.add(item.id);

            const el = elements.get(item.id) || createMarker(item.id);
            const near = item.state === 'key';

            el.style.transform =
                `translate3d(${item.x * width}px, ${item.y * height}px, 0) ` +
                'translate(-50%, -50%)';
            el.classList.toggle('near', near);

            if (item.crop && typeof CROP_COLORS !== 'undefined' && CROP_COLORS[item.crop]) {
                el.style.setProperty('--marker-accent', CROP_COLORS[item.crop]);
            } else {
                el.style.removeProperty('--marker-accent');
            }

            const keyEl = el.querySelector('.marker-key');
            if (keyEl) keyEl.textContent = item.key || 'E';

            const labelEl = el.querySelector('.marker-label');
            if (labelEl) labelEl.textContent = item.label || '';
        });

        elements.forEach(function (el, id) {
            if (!seen.has(id)) {
                el.remove();
                elements.delete(id);
            }
        });
    }

    function closeMenu() {
        elements.forEach(function (el) { el.classList.remove('menu-active'); });

        if (!menuEl) return;

        menuEl.remove();
        menuEl = null;
    }

    function positionMenu() {
        if (!menuEl) return;

        const width = menuEl.offsetWidth || 288;
        const height = menuEl.offsetHeight || 200;
        const left = Math.min(
            Math.max(menuAnchor.x + 46, 12),
            window.innerWidth - width - 12
        );
        const top = Math.min(
            Math.max(menuAnchor.y - height / 2, 12),
            window.innerHeight - height - 12
        );

        menuEl.style.left = `${left}px`;
        menuEl.style.top = `${top}px`;
    }

    function openMenu(data) {
        closeMenu();

        menuAnchor = {
            x: data.x * window.innerWidth,
            y: data.y * window.innerHeight,
        };

        menuEl = document.createElement('div');
        menuEl.className = 'marker-menu';

        const title = data.title
            ? `<div class="marker-menu-title">${data.title}</div>`
            : '';

        const options = (data.options || []).map(function (option) {
            const crop = option.crop;
            const color = crop && typeof CROP_COLORS !== 'undefined' ? (CROP_COLORS[crop] || '') : '';
            const icon = crop ? `<img src="images/${crop}.png" alt="">` : '';

            return `<button class="ddev-btn ddev-btn--ghost ddev-btn--sm marker-option" data-option="${option.key}" ` +
                `style="--opt-accent:${color};--opt-soft:${hexToRgba(color || '#ff9f1c', 0.18)}">` +
                `${icon}<span>${option.label}</span></button>`;
        }).join('');

        menuEl.innerHTML = title + options;


        layer.appendChild(menuEl);
        elements.forEach(function (el) { el.classList.add('menu-active'); });

        requestAnimationFrame(positionMenu);
    }

    function hexToRgba(hex, alpha) {
        const value = (hex || '').replace('#', '');

        if (value.length !== 6) return `rgba(255, 159, 28, ${alpha})`;

        const r = parseInt(value.slice(0, 2), 16);
        const g = parseInt(value.slice(2, 4), 16);
        const b = parseInt(value.slice(4, 6), 16);

        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    window.addEventListener('message', function (event) {
        const data = event.data || {};

        if (data.action === 'marker') {
            renderMarkers([{
                id: 'active',
                x: data.x,
                y: data.y,
                state: data.state,
                key: data.key,
                label: data.label,
            }]);
        } else if (data.action === 'markers') {
            renderMarkers(data.list);
        } else if (data.action === 'markerActivate') {
            const el = elements.get('active') || elements.get(data.id);

            if (el) {
                el.classList.add('activating');
                setTimeout(function () { el.classList.remove('activating'); }, 240);
            }
        } else if (data.action === 'markerMenuLoading') {
            if (menuEl) menuEl.classList.add('loading');
        } else if (data.action === 'markerMenu') {
            openMenu(data);
        } else if (data.action === 'markerMenuClose') {
            closeMenu();
        }
    });

    window.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape' || !menuEl) return;

        closeMenu();

        fetch('https://ddev_farm/markerClose', { method: 'POST' }).catch(function () {});
    });
})();
