// Batería (UPower): al enchufar o desenchufar, y avisos de batería baja al 20 % y al 10 %.

import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import {LevelBar, icon, label} from '../ui.js';

const State = {CHARGING: 1, DISCHARGING: 2, FULL: 4, PENDING_CHARGE: 5};
const LOW = [20, 10];

class PowerView {
    constructor(src, h) {
        const {kind, pct} = src.event;
        this.height = h;
        this.width = Math.max(250, h * 8);
        const tone = kind === 'low' ? 'mi-tone-error' : kind === 'unplug' ? 'mi-tone-neutral' : 'mi-tone-charge';
        this.actor = new St.BoxLayout({style_class: `mi-compact mi-power ${tone}`, width: this.width, height: h});
        this.actor.set_style(`padding: 0 ${Math.round(h * 0.5)}px;`);
        const lvl = Math.min(100, Math.round(pct / 10) * 10);
        const name = kind === 'unplug' || kind === 'low'
            ? `battery-level-${lvl}-symbolic`
            : `battery-level-${lvl}-charging-symbolic`;
        const text = {charge: 'Charging', full: 'Charged', unplug: 'On battery', low: 'Battery low'}[kind];
        const left = new St.BoxLayout({style_class: 'mi-power-left', y_align: Clutter.ActorAlign.CENTER});
        left.add_child(icon({icon_name: name, icon_size: Math.round(h * 0.55)}, 'mi-power-icon'));
        left.add_child(label(text, 'mi-power-label'));
        const spacer = new St.Widget({x_expand: true});
        const bar = new LevelBar(Math.round(h * 1.6), Math.max(4, Math.round(h * 0.2)), 'mi-level-fill mi-power-fill');
        bar.set(pct / 100, false);
        this.actor.add_child(left);
        this.actor.add_child(spacer);
        this.actor.add_child(bar.actor);
        this.actor.add_child(label(`${Math.round(pct)}%`, 'mi-power-pct'));
    }
}

export class PowerSource {
    constructor(island) {
        this._island = island;
        this._state = null;
        this._pct = null;
        this.event = null;
        this._cancel = new Gio.Cancellable();
        this.item = {
            id: 'power',
            transient: true,
            duration: 3500,
            buildView: () => new PowerView(this, island.compactHeight),
        };
        Gio.DBusProxy.new(Gio.DBus.system, Gio.DBusProxyFlags.NONE, null, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice', 'org.freedesktop.UPower.Device', this._cancel,
            (_o, res) => {
                try {
                    this._proxy = Gio.DBusProxy.new_finish(res);
                } catch {
                    return;
                }
                if (!this._proxy.get_cached_property('IsPresent')?.unpack())
                    return; // sobremesa sin batería
                this._read(true);
                this._id = this._proxy.connect('g-properties-changed', () => this._read(false));
            });
    }

    _read(initial) {
        const state = this._proxy.get_cached_property('State')?.unpack() ?? 0;
        const pct = this._proxy.get_cached_property('Percentage')?.unpack() ?? 0;
        const prevState = this._state;
        const prevPct = this._pct;
        this._state = state;
        this._pct = pct;
        if (initial)
            return;

        const plugged = s => s === State.CHARGING || s === State.FULL || s === State.PENDING_CHARGE;
        let kind = null;
        if (plugged(state) && !plugged(prevState))
            kind = state === State.FULL ? 'full' : 'charge';
        else if (!plugged(state) && plugged(prevState))
            kind = 'unplug';
        else if (state === State.FULL && prevState === State.CHARGING)
            kind = 'full';
        else if (state === State.DISCHARGING && LOW.some(l => prevPct > l && pct <= l))
            kind = 'low';
        if (!kind)
            return;
        this.event = {kind, pct};
        this._island.remove('power'); // vista nueva aunque ya estuviera mostrándose
        this._island.push(this.item);
    }

    destroy() {
        this._cancel.cancel();
        if (this._id)
            this._proxy.disconnect(this._id);
        this._island.remove('power');
    }
}

