// Muelles físicos (masa 1) para que la isla cambie de forma como en Material 3 Expressive.
// Clutter en GNOME 46 no trae springs, así que los integramos nosotros en cada fotograma.

import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';

// Spatial spring "por defecto" de M3 Expressive: rebote suave.
export const SPATIAL = {stiffness: 520, damping: 0.72};

export class SpringSet {
    /**
     * @param {Clutter.Actor} actor  actor al que se ata el reloj de fotogramas
     * @param {Object<string, number>} values  valores iniciales
     * @param {(v: Object<string, number>) => void} onFrame
     */
    constructor(actor, values, onFrame, params = SPATIAL) {
        this._v = {...values};
        this._t = {...values};
        this._vel = Object.fromEntries(Object.keys(values).map(k => [k, 0]));
        this._onFrame = onFrame;
        this._k = params.stiffness;
        this._c = 2 * params.damping * Math.sqrt(params.stiffness);
        this._last = 0;
        this._timeline = new Clutter.Timeline({actor, duration: 60000, repeat_count: -1});
        this._timeline.connect('new-frame', () => this._step());
    }

    get values() {
        return this._v;
    }

    get target() {
        return this._t;
    }

    set(target) {
        Object.assign(this._t, target);
        if (!this._timeline.is_playing()) {
            this._last = GLib.get_monotonic_time();
            this._timeline.start();
        }
    }

    jump(values) {
        Object.assign(this._v, values);
        Object.assign(this._t, values);
        for (const k of Object.keys(values))
            this._vel[k] = 0;
        this._onFrame(this._v);
    }

    _step() {
        const now = GLib.get_monotonic_time();
        let dt = Math.min((now - this._last) / 1e6, 0.05);
        this._last = now;
        let settled = true;
        // Subpasos de ≤4 ms: estable aunque el compositor salte fotogramas.
        while (dt > 0) {
            const h = Math.min(dt, 0.004);
            dt -= h;
            for (const k in this._v) {
                const a = -this._k * (this._v[k] - this._t[k]) - this._c * this._vel[k];
                this._vel[k] += a * h;
                this._v[k] += this._vel[k] * h;
            }
        }
        for (const k in this._v) {
            if (Math.abs(this._v[k] - this._t[k]) > 0.3 || Math.abs(this._vel[k]) > 3)
                settled = false;
        }
        if (settled) {
            Object.assign(this._v, this._t);
            for (const k in this._vel)
                this._vel[k] = 0;
            this._timeline.stop();
        }
        this._onFrame(this._v);
    }

    destroy() {
        this._timeline.stop();
        this._timeline = null;
    }
}
