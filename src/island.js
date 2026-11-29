// La isla: una pastilla que cambia de forma con muelles. Dónde va, qué tamaño y colores tiene
// lo decide el usuario en Preferencias (ver schemas/ y prefs.js).
//
// Las fuentes (música, notificaciones, OSD, batería) le pasan "items":
//   { id, priority, transient, duration, startExpanded, hasExpanded, buildView(mode), activate?() }
// - persistentes (música): viven hasta que la fuente los quita; gana el de mayor prioridad.
// - transitorios (avisos, volumen, carga): se ponen delante unos segundos y se van.
// buildView(mode) devuelve { actor, width, height, update?(), destroy?() } para 'compact' o
// 'expanded' (o null si ese modo no existe).

import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {SpringSet} from './spring.js';

const EXPANDED_RADIUS = 28;
const FADE_OUT = 110;
const FADE_IN = 160;
const LEAVE_COLLAPSE = 2500;   // ms fuera de la isla expandida antes de recogerse
const HOVER_RESUME = 1800;     // ms extra de un transitorio tras sacar el ratón

export class Island {
    /**
     * @param {Gio.Settings} settings
     * @param {() => void} openPrefs  clic derecho en la isla
     */
    constructor(settings, openPrefs) {
        this._settings = settings;
        this._openPrefs = openPrefs;
        this._persistent = new Map();
        this._transients = [];
        this._cur = null;          // {item, mode, view}
        this._expandedId = null;
        this._timerId = 0;
        this._leaveId = 0;
        this._stageId = 0;

        this.actor = new St.Widget({
            style_class: 'mi-island mi-custom',
            reactive: true,
            track_hover: true,
            clip_to_allocation: true,
            opacity: 0,
        });
        this.actor.connect('button-release-event', (_a, ev) => this._onClick(ev));
        this.actor.connect('notify::hover', () => this._onHover());

        Main.layoutManager.addTopChrome(this.actor, {affectsInputRegion: true, trackFullscreen: true});

        this._monitorsId = Main.layoutManager.connect('monitors-changed', () => this._relayout());
        this._workAreaId = global.display.connect('workareas-changed', () => this._relayout());
        // En Actividades el dock ocupa el mismo sitio: la isla se aparta mientras tanto.
        this._overviewIds = [
            Main.overview.connect('showing', () => this._setOverview(true)),
            Main.overview.connect('hidden', () => this._setOverview(false)),
        ];
        this._computeAnchor();

        const h = this._compactH;
        this._springs = new SpringSet(this.actor, {w: h * 2, h: h * 0.5, r: h / 2}, v => this._applyFrame(v));
        this._springs.jump({w: h * 2, h: h * 0.5, r: h / 2});
        this.actor.reactive = false;
        if (Main.overview.visible)
            this._setOverview(true);
    }

    /** Altura de la pastilla compacta; las fuentes la usan para dimensionar sus vistas. */
    get compactHeight() {
        return this._compactH;
    }

    // ---------- API para las fuentes ----------

    set(item) {
        // Pruebas en un shell anidado (sin ratón): MATERIAL_ISLAND_EXPAND=media abre la tarjeta sola.
        if (!this._persistent.has(item.id) && GLib.getenv('MATERIAL_ISLAND_EXPAND') === item.id)
            this._expandedId = item.id;
        this._persistent.set(item.id, item);
        this._render();
    }

    remove(id) {
        this._persistent.delete(id);
        this._transients = this._transients.filter(t => t.id !== id);
        if (this._expandedId === id)
            this._expandedId = null;
        this._render();
    }

    /** Muestra (o vuelve a mostrar, reiniciando su tiempo) un aviso transitorio. */
    push(item) {
        const i = this._transients.findIndex(t => t.id === item.id);
        if (i >= 0)
            this._transients[i] = item;
        else
            this._transients.push(item);
        if (this._cur?.item.id === item.id)
            this._armTimer();
        this._render();
    }

    isExpanded(id) {
        return this._expandedId === id;
    }

    /** La fuente cambió datos del item: actualiza la vista en sitio. */
    refresh(id) {
        if (this._cur?.item.id === id)
            this._render();
    }

    // ---------- elección y pintado ----------

    _pick() {
        if (this._transients.length)
            return this._transients[0];
        let best = null;
        for (const it of this._persistent.values()) {
            if (!best || it.priority > best.priority)
                best = it;
        }
        return best;
    }

    _render() {
        const item = this._pick();
        let mode = 'idle';
        if (item)
            mode = this._expandedId === item.id || (item.transient && item.startExpanded) ? 'expanded' : 'compact';

        if (this._cur && item && this._cur.item.id === item.id && this._cur.mode === mode) {
            this._cur.item = item;
            this._cur.view.update?.();
            this._retarget();
            return;
        }

        const changedItem = this._cur?.item.id !== item?.id;
        if (this._cur)
            this._dropView(this._cur.view);
        this._cur = null;

        if (!item) {
            this._clearTimer();
            this._setExpandedTracking(false);
            this.actor.reactive = false;
            const h = this._compactH;
            this._springs.set({w: h * 2, h: h * 0.5, r: h / 4});
            this.actor.remove_all_transitions();
            this.actor.ease({opacity: 0, duration: 180, delay: 60, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            return;
        }

        let view = item.buildView(mode);
        if (!view && mode === 'expanded') {
            mode = 'compact';
            view = item.buildView(mode);
        }
        this._cur = {item, mode, view};
        view.actor.opacity = 0;
        this.actor.add_child(view.actor);
        view.actor.ease({opacity: 255, duration: FADE_IN, delay: 70, mode: Clutter.AnimationMode.EASE_OUT_QUAD});

        this.actor.reactive = true;
        if (this._inOverview)
            return this._finishRender(item, mode, changedItem);
        this.actor.remove_all_transitions();
        this.actor.ease({opacity: 255, duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._finishRender(item, mode, changedItem);
    }

    _finishRender(item, mode, changedItem) {
        this._setExpandedTracking(mode === 'expanded' && !item.transient);
        if (changedItem)
            this._armTimer();
        this._retarget();
    }

    _retarget() {
        const v = this._cur.view;
        const expanded = this._cur.mode === 'expanded';
        this._springs.set({
            w: v.width,
            h: v.height,
            r: expanded ? EXPANDED_RADIUS : v.height / 2,
        });
        this._applyFrame(this._springs.values);
    }

    _dropView(view) {
        const a = view.actor;
        a.ease({
            opacity: 0,
            duration: FADE_OUT,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onStopped: () => {
                view.destroy?.();
                a.destroy();
            },
        });
    }

    _applyFrame({w, h, r}) {
        w = Math.max(1, Math.round(w));
        h = Math.max(1, Math.round(h));
        this.actor.set_size(w, h);
        // Anclada al borde elegido: abajo crece hacia arriba, arriba crece hacia abajo.
        let x = this._anchorX - w / 2;
        if (this._align === 'left')
            x = this._anchorX;
        else if (this._align === 'right')
            x = this._anchorX - w;
        const y = this._edge === 'top' ? this._anchorY : this._anchorY - h;
        this.actor.set_position(Math.round(x), Math.round(y));
        this.actor.set_style(`border-radius: ${Math.max(0, Math.min(r, h / 2, w / 2)).toFixed(1)}px;`);
        // Las vistas se quedan centradas mientras la isla crece o encoge a su alrededor.
        for (const child of this.actor.get_children()) {
            const [cw, ch] = child.get_size();
            child.set_position(Math.round((w - cw) / 2), Math.round((h - ch) / 2));
        }
    }

    // ---------- posición ----------

    _computeAnchor() {
        // Se usa el área de trabajo: así nunca tapa la barra de arriba ni un panel inferior.
        const st = this._settings;
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const my = st.get_int('margin-vertical');
        const mx = st.get_int('margin-horizontal');
        this._compactH = st.get_int('size');
        this._edge = st.get_string('position');
        this._align = st.get_string('alignment');
        this._anchorY = this._edge === 'top' ? area.y + my : area.y + area.height - my;
        this._anchorX = {
            left: area.x + mx,
            right: area.x + area.width - mx,
        }[this._align] ?? area.x + area.width / 2;
    }

    /** Ajustes de posición o tamaño cambiados: recolocar al momento. */
    relayout() {
        this._relayout();
        if (this._inOverview && !this._settings.get_boolean('hide-in-overview'))
            this._setOverview(false);
    }

    _setOverview(on) {
        if (on && !this._settings.get_boolean('hide-in-overview'))
            on = false;
        this._inOverview = on;
        this.actor.remove_all_transitions();
        if (on) {
            this.actor.ease({
                opacity: 0, duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
                onComplete: () => this.actor.hide(),
            });
        } else {
            this.actor.show();
            this.actor.ease({opacity: this._cur ? 255 : 0, duration: 150, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
    }

    _relayout() {
        this._computeAnchor();
        if (this._cur) {
            // Las vistas compactas dependen de la altura: se reconstruyen.
            const cur = this._cur;
            this._dropView(cur.view);
            this._cur = null;
            this._render();
        } else {
            this._applyFrame(this._springs.values);
        }
    }

    // ---------- interacción ----------

    _onClick(ev) {
        if (ev.get_button() === Clutter.BUTTON_SECONDARY) {
            this._openPrefs();
            return Clutter.EVENT_STOP;
        }
        if (!this._cur || ev.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        const {item, mode} = this._cur;
        if (mode === 'compact') {
            if (item.hasExpanded && !item.transient) {
                this._expandedId = item.id;
                this._render();
            } else {
                item.activate?.();
            }
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    collapse() {
        if (this._expandedId === null)
            return;
        this._expandedId = null;
        this._render();
    }

    _onHover() {
        const hover = this.actor.hover;
        this._cur?.view.setHover?.(hover);
        if (this._cur?.item.transient) {
            if (hover)
                this._clearTimer();
            else
                this._armTimer(HOVER_RESUME);
        }
        if (this._cur?.mode === 'expanded' && !this._cur.item.transient) {
            if (this._leaveId) {
                GLib.source_remove(this._leaveId);
                this._leaveId = 0;
            }
            if (!hover) {
                this._leaveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LEAVE_COLLAPSE, () => {
                    this._leaveId = 0;
                    this.collapse();
                    return GLib.SOURCE_REMOVE;
                });
            }
        }
    }

    _setExpandedTracking(on) {
        if (on && !this._stageId) {
            // Un clic fuera de la isla la recoge.
            this._stageId = global.stage.connect('captured-event', (_s, ev) => {
                if (ev.type() !== Clutter.EventType.BUTTON_PRESS)
                    return Clutter.EVENT_PROPAGATE;
                const [x, y] = ev.get_coords();
                const [ax, ay] = this.actor.get_transformed_position();
                const [aw, ah] = this.actor.get_transformed_size();
                if (x < ax || y < ay || x > ax + aw || y > ay + ah)
                    this.collapse();
                return Clutter.EVENT_PROPAGATE;
            });
        } else if (!on && this._stageId) {
            global.stage.disconnect(this._stageId);
            this._stageId = 0;
        }
        if (!on && this._leaveId) {
            GLib.source_remove(this._leaveId);
            this._leaveId = 0;
        }
    }

    _armTimer(ms) {
        this._clearTimer();
        const item = this._cur?.item;
        if (!item?.transient || !item.duration)
            return;
        this._timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms ?? item.duration, () => {
            this._timerId = 0;
            this.remove(item.id);
            item.onExpire?.();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearTimer() {
        if (this._timerId) {
            GLib.source_remove(this._timerId);
            this._timerId = 0;
        }
    }

    destroy() {
        this._clearTimer();
        this._setExpandedTracking(false);
        Main.layoutManager.disconnect(this._monitorsId);
        global.display.disconnect(this._workAreaId);
        for (const id of this._overviewIds)
            Main.overview.disconnect(id);
        this._cur?.view.destroy?.();
        this._springs.destroy();
        this.actor.destroy();
    }
}
