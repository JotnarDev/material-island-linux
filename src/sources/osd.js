// Volumen, brillo, retroiluminación del teclado, micro...: el OSD de GNOME pasa a la isla.

import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {LevelBar, icon, label} from '../ui.js';

class OsdView {
    constructor(src, h) {
        this._src = src;
        this.height = h;
        this.width = Math.max(250, h * 8);
        this.actor = new St.BoxLayout({style_class: 'mi-compact mi-osd', width: this.width, height: h});
        this.actor.set_style(`padding: 0 ${Math.round(h * 0.5)}px;`);
        this._icon = icon({icon_size: Math.round(h * 0.55)}, 'mi-osd-icon');
        this._mid = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true});
        this._bar = new LevelBar(this.width - h * 3.6, Math.max(4, Math.round(h * 0.2)));
        this._bar.actor.x_align = Clutter.ActorAlign.CENTER;
        this._label = label('', 'mi-osd-label', {x_align: Clutter.ActorAlign.CENTER});
        this._mid.add_child(this._bar.actor);
        this._mid.add_child(this._label);
        this._pct = label('', 'mi-osd-pct');
        this.actor.add_child(this._icon);
        this.actor.add_child(this._mid);
        this.actor.add_child(this._pct);
        this._first = true;
        this.update();
    }

    update() {
        const {gicon, text, level, maxLevel} = this._src.state;
        this._icon.gicon = gicon;
        const hasLevel = typeof level === 'number';
        this._bar.actor.visible = hasLevel;
        this._pct.visible = hasLevel;
        this._label.visible = !hasLevel;
        this._label.text = text ?? '';
        if (hasLevel) {
            const max = maxLevel || 1;
            this._bar.set(level / max, !this._first);
            this._bar.setOver(level > 1);
            this._pct.text = `${Math.round(level * 100)}`;
        }
        this._first = false;
    }
}

export class OsdSource {
    constructor(island) {
        this._island = island;
        this.state = {};
        this.item = {
            id: 'osd',
            transient: true,
            duration: 1500,
            buildView: () => new OsdView(this, island.compactHeight),
        };
        const mgr = Main.osdWindowManager;
        this._mgr = mgr;
        mgr.show = (_monitorIndex, gicon, text, level, maxLevel) => {
            this.state = {gicon, text, level, maxLevel};
            this._island.push(this.item);
            this._island.refresh(this.item.id);
        };
    }

    destroy() {
        delete this._mgr.show;
        this._island.remove('osd');
    }
}
