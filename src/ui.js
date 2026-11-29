// Piezas pequeñas compartidas por las vistas de la isla.

import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

export function label(text, style_class, props = {}) {
    const l = new St.Label({text: text ?? '', style_class, y_align: Clutter.ActorAlign.CENTER, ...props});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
}

export function icon(params, style_class = 'mi-icon') {
    return new St.Icon({style_class, y_align: Clutter.ActorAlign.CENTER, ...params});
}

/** Botón redondo con icono simbólico. */
export function iconButton(iconName, style_class, onClick) {
    const b = new St.Button({
        style_class,
        can_focus: true,
        child: new St.Icon({icon_name: iconName, style_class: 'mi-button-icon'}),
        y_align: Clutter.ActorAlign.CENTER,
    });
    b.connect('clicked', () => onClick());
    return b;
}

export function pillButton(text, style_class, onClick) {
    const b = new St.Button({style_class, label: text, can_focus: true, x_expand: true});
    b.connect('clicked', () => onClick());
    return b;
}

/** Carátula o icono de app en un cuadrado redondeado (la imagen se pinta con CSS). */
export class Art {
    constructor(size, radius, style_class = 'mi-art') {
        this.actor = new St.Bin({style_class, width: size, height: size, y_align: Clutter.ActorAlign.CENTER});
        this._size = size;
        this._radius = radius;
        this._path = undefined;
        this.set(null, null);
    }

    set(path, fallbackGicon, fallbackIconName = 'audio-x-generic-symbolic') {
        if (path && path === this._path)
            return;
        this._path = path;
        if (path) {
            this.actor.set_style(`border-radius: ${this._radius}px; background-image: url("${path.replace(/"/g, '\\"')}"); background-size: cover;`);
            this.actor.child = null;
        } else {
            this.actor.set_style(`border-radius: ${this._radius}px;`);
            // Solo uno de los dos: en St, icon_name = null borra el gicon.
            const source = fallbackGicon ? {gicon: fallbackGicon} : {icon_name: fallbackIconName};
            this.actor.child = new St.Icon({
                ...source,
                icon_size: Math.round(this._size * 0.55),
                style_class: 'mi-art-fallback',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });
        }
    }
}

/** Barra de nivel lineal (volumen, brillo, progreso). */
export class LevelBar {
    constructor(width, height = 6, fillClass = 'mi-level-fill') {
        this.actor = new St.Widget({style_class: 'mi-level-track', width, height, y_align: Clutter.ActorAlign.CENTER});
        this.actor.set_style(`border-radius: ${height / 2}px;`);
        this._fill = new St.Widget({style_class: fillClass, height});
        this._fill.set_style(`border-radius: ${height / 2}px;`);
        this.actor.add_child(this._fill);
        this._w = width;
        this._h = height;
        this.set(0, false);
    }

    set(fraction, animate = true) {
        const f = Math.max(0, Math.min(1, fraction || 0));
        const w = Math.max(f > 0 ? this._h : 0, Math.round(this._w * f));
        if (animate)
            this._fill.ease({width: w, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        else
            this._fill.width = w;
    }

    setOver(over) {
        // Por encima del 100 % (amplificación de volumen) la barra cambia de color.
        if (over)
            this._fill.add_style_class_name('mi-level-over');
        else
            this._fill.remove_style_class_name('mi-level-over');
    }
}

/** Ecualizador de 4 barras que baila mientras suena algo. */
export class Bars {
    constructor(height) {
        this.actor = new St.BoxLayout({style_class: 'mi-bars', y_align: Clutter.ActorAlign.CENTER});
        this._h = height;
        this._bars = [];
        for (let i = 0; i < 4; i++) {
            const b = new St.Widget({style_class: 'mi-bar', width: 3, height: 4, y_align: Clutter.ActorAlign.CENTER});
            this._bars.push(b);
            this.actor.add_child(b);
        }
        this._id = 0;
        this._playing = false;
    }

    setPlaying(playing) {
        if (playing === this._playing)
            return;
        this._playing = playing;
        if (playing && !this._id) {
            this._tick();
            this._id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 230, () => {
                this._tick();
                return GLib.SOURCE_CONTINUE;
            });
        } else if (!playing) {
            this._stop();
            for (const b of this._bars)
                b.ease({height: 4, duration: 220, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
    }

    _tick() {
        for (const b of this._bars) {
            const h = Math.round(4 + Math.random() * (this._h - 4));
            b.ease({height: h, duration: 220, mode: Clutter.AnimationMode.EASE_IN_OUT_SINE});
        }
    }

    _stop() {
        if (this._id) {
            GLib.source_remove(this._id);
            this._id = 0;
        }
    }

    destroy() {
        this._stop();
    }
}

export function formatTime(us) {
    if (!us || us < 0)
        return '0:00';
    const s = Math.floor(us / 1e6);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
