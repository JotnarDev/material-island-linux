// Material Island para Linux (GNOME Shell 46).
// Cada fuente le da sus actividades a la isla; los ajustes (prefs.js) se aplican en vivo.

import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Island} from './island.js';
import {Theme} from './theme.js';
import {Bars, label} from './ui.js';
import {MediaSource} from './sources/media.js';
import {NotificationSource} from './sources/notifications.js';
import {OsdSource} from './sources/osd.js';
import {PowerSource} from './sources/power.js';

const SOURCES = {
    'show-media': (island, _s) => new MediaSource(island),
    'show-notifications': (island, s) => new NotificationSource(island, s),
    'show-osd': (island, _s) => new OsdSource(island),
    'show-battery': (island, _s) => new PowerSource(island),
};

const LAYOUT_KEYS = ['position', 'alignment', 'margin-vertical', 'margin-horizontal', 'size', 'hide-in-overview'];
const COLOR_KEYS = ['background-color', 'background-opacity', 'accent-color'];

/** Vista previa que sale al tocar un ajuste, para ver dónde y cómo queda la isla. */
class PreviewView {
    constructor(h) {
        this.height = h;
        this.width = Math.max(240, h * 8);
        this.actor = new St.BoxLayout({style_class: 'mi-compact', width: this.width, height: h});
        this.actor.set_style(`padding: 0 ${Math.round(h * 0.4)}px;`);
        this._bars = new Bars(Math.round(h * 0.5));
        this._bars.actor.height = Math.round(h * 0.5);
        this._bars.setPlaying(true);
        this.actor.add_child(label('Material Island', 'mi-compact-title', {x_expand: true}));
        this.actor.add_child(this._bars.actor);
    }

    destroy() {
        this._bars.destroy();
    }
}

export default class MaterialIslandExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._theme = new Theme(this._settings);
        this._island = new Island(this._settings, () => this.openPreferences());
        this._sources = new Map();
        for (const key of Object.keys(SOURCES))
            this._syncSource(key);

        this._preview = {
            id: 'preview',
            transient: true,
            duration: 2500,
            buildView: () => new PreviewView(this._island.compactHeight),
        };
        this._settingsId = this._settings.connect('changed', (_s, key) => this._onChanged(key));
    }

    _onChanged(key) {
        if (key in SOURCES) {
            this._syncSource(key);
            return;
        }
        if (COLOR_KEYS.includes(key))
            this._theme.apply();
        else if (LAYOUT_KEYS.includes(key))
            this._island.relayout();
        else
            return;
        // Un único aviso de prueba aunque el deslizador mande muchos cambios seguidos.
        if (this._previewId)
            GLib.source_remove(this._previewId);
        this._previewId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this._previewId = 0;
            this._island.push(this._preview);
            return GLib.SOURCE_REMOVE;
        });
    }

    _syncSource(key) {
        const on = this._settings.get_boolean(key);
        const cur = this._sources.get(key);
        if (on && !cur)
            this._sources.set(key, SOURCES[key](this._island, this._settings));
        else if (!on && cur) {
            cur.destroy();
            this._sources.delete(key);
        }
    }

    disable() {
        if (this._previewId)
            GLib.source_remove(this._previewId);
        this._previewId = 0;
        this._settings.disconnect(this._settingsId);
        for (const s of this._sources.values())
            s.destroy();
        this._sources = null;
        this._island.destroy();
        this._island = null;
        this._theme.destroy();
        this._theme = null;
        this._settings = null;
    }
}
