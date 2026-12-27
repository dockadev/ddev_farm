const CROP_COLORS = {
    apple: '#8a3527',
    tomato: '#b4542f',
    corn: '#9a7b2c',
    orange: '#b27d24',
};

const DEFAULT_ACCENT = '#8a3527';

function applyCropAccent(crop) {
    const color = (crop && CROP_COLORS[crop]) || DEFAULT_ACCENT;
    document.documentElement.style.setProperty('--crop-accent', color);
}
