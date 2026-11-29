// Colores elegidos por el usuario → una hoja de estilo generada que se carga encima de
// stylesheet.css. De dos colores (fondo y acento) salen todos los tonos, con contraste automático:
// si el fondo es claro, el texto pasa a oscuro.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';

function parse(hex, fallback) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
    const h = m ? m[1] : fallback.slice(1);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

const hex = c => `#${c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);   // t = cuánto de b
const rgba = (c, a) => `rgba(${c.map(Math.round).join(', ')}, ${a})`;

function luminance(c) {
    const [r, g, b] = c.map(v => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

export function buildCss(settings) {
    const bg = parse(settings.get_string('background-color'), '#000000');
    const accent = parse(settings.get_string('accent-color'), '#A8C7FA');
    const alpha = settings.get_int('background-opacity') / 100;

    const light = luminance(bg) > 0.4;
    const fg = light ? [27, 27, 31] : WHITE;
    const fg2 = mix(fg, bg, 0.3);
    const onAccent = luminance(accent) > 0.35 ? mix(accent, BLACK, 0.72) : WHITE;
    const container = mix(bg, accent, light ? 0.18 : 0.16);     // fondos de carátula y botones
    const containerHi = mix(bg, accent, light ? 0.28 : 0.26);
    const tile = light ? mix(accent, BLACK, 0.15) : mix(accent, WHITE, 0.55);   // círculo del icono de aviso
    const onTile = light ? WHITE : mix(accent, BLACK, 0.55);

    return `
.mi-island.mi-custom { background-color: ${rgba(bg, alpha)}; color: ${hex(fg)}; }
.mi-island .mi-compact-title, .mi-island .mi-title, .mi-island .mi-osd-label,
.mi-island .mi-power-label, .mi-island .mi-osd-pct, .mi-island .mi-osd-icon,
.mi-island .mi-ctl { color: ${hex(fg)}; }
.mi-island .mi-body, .mi-island .mi-time, .mi-island .mi-close,
.mi-island .mi-tone-neutral .mi-power-icon { color: ${hex(fg2)}; }
.mi-island .mi-caption, .mi-island .mi-art-fallback { color: ${hex(light ? mix(accent, BLACK, 0.35) : accent)}; }
.mi-island .mi-bar, .mi-island .mi-level-fill { background-color: ${hex(light ? mix(accent, BLACK, 0.2) : accent)}; }
.mi-island .mi-level-track { background-color: ${rgba(fg, 0.16)}; }
.mi-island .mi-art, .mi-island .mi-art-big { background-color: ${hex(container)}; }
.mi-island .mi-ctl:hover, .mi-island .mi-close:hover { background-color: ${rgba(fg, 0.1)}; color: ${hex(fg)}; }
.mi-island .mi-ctl:active { background-color: ${rgba(fg, 0.18)}; }
.mi-island .mi-ctl-main { background-color: ${hex(accent)}; color: ${hex(onAccent)}; }
.mi-island .mi-ctl-main:hover { background-color: ${hex(mix(accent, WHITE, 0.15))}; }
.mi-island .mi-ctl-main:active { background-color: ${hex(mix(accent, WHITE, 0.35))}; }
.mi-island .mi-banner-icon { background-color: ${hex(tile)}; }
.mi-island .mi-banner-icon .mi-art-fallback { color: ${hex(onTile)}; }
.mi-island .mi-pill { background-color: ${hex(container)}; color: ${hex(light ? mix(accent, BLACK, 0.5) : mix(accent, WHITE, 0.5))}; }
.mi-island .mi-pill:hover { background-color: ${hex(containerHi)}; }
.mi-island .mi-pill:active { background-color: ${hex(accent)}; color: ${hex(onAccent)}; }
`;
}

/** Carga (y recarga cuando cambian los ajustes) la hoja generada. */
export class Theme {
    constructor(settings) {
        this._settings = settings;
        this._file = Gio.File.new_for_path(GLib.build_filenamev([
            GLib.get_user_runtime_dir(), 'material-island', 'colors.css']));
        this._loaded = null;
        this.apply();
    }

    apply() {
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        if (this._loaded)
            theme.unload_stylesheet(this._loaded);
        GLib.mkdir_with_parents(this._file.get_parent().get_path(), 0o700);
        // Nombre nuevo cada vez: St guarda en caché las hojas por ruta.
        const file = this._file.get_parent().get_child(`colors-${GLib.get_monotonic_time()}.css`);
        file.replace_contents(new TextEncoder().encode(buildCss(this._settings)), null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        theme.load_stylesheet(file);
        if (this._loaded)
            this._loaded.delete(null);
        this._loaded = file;
    }

    destroy() {
        if (!this._loaded)
            return;
        St.ThemeContext.get_for_stage(global.stage).get_theme().unload_stylesheet(this._loaded);
        try {
            this._loaded.delete(null);
        } catch {}
        this._loaded = null;
    }
}
