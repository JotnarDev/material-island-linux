// Avisos: los banners de GNOME salen desde la isla en vez de en su sitio de siempre.
//
// Nos colgamos de MessageTray._showNotification, que GNOME solo llama cuando él mismo ya decidió
// enseñar un banner. Así se respetan sus reglas: «No molestar», urgencia baja, pantalla completa,
// apps con banners desactivados... Los avisos siguen llegando a la lista del calendario igual.

import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {Art, iconButton, label, pillButton} from '../ui.js';

class BannerView {
    constructor(src, item) {
        const n = item.notification;
        this._n = n;
        const actions = n.actions ?? [];
        this.width = 440;
        this.height = actions.length ? 128 : 84;
        this.actor = new St.BoxLayout({style_class: 'mi-card mi-banner', vertical: true, width: this.width, height: this.height});

        const row = new St.BoxLayout({style_class: 'mi-banner-row', reactive: true, track_hover: true});
        row.connect('button-release-event', (_a, ev) => {
            if (ev.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            src.dismiss(item);
            n.activate();
            return Clutter.EVENT_STOP;
        });
        this._icon = new Art(44, 22, 'mi-banner-icon');
        const text = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'mi-banner-text'});
        this._app = label('', 'mi-caption');
        this._title = label('', 'mi-title');
        this._body = label('', 'mi-body');
        text.add_child(this._app);
        text.add_child(this._title);
        text.add_child(this._body);
        const close = iconButton('window-close-symbolic', 'mi-close', () => src.dismiss(item));
        close.y_align = Clutter.ActorAlign.START;
        row.add_child(this._icon.actor);
        row.add_child(text);
        row.add_child(close);
        this.actor.add_child(row);

        if (actions.length) {
            const bar = new St.BoxLayout({style_class: 'mi-banner-actions'});
            for (const a of actions.slice(0, 3)) {
                bar.add_child(pillButton(a.label, 'mi-pill', () => {
                    src.dismiss(item);
                    a.activate();
                }));
            }
            this.actor.add_child(bar);
        }
        this.update();
    }

    update() {
        const n = this._n;
        const fallback = 'preferences-system-notifications-symbolic';
        let icon = n.gicon ?? n.source?.icon ?? null;
        // notify-send -i <nombre> con un icono que no existe dejaría el círculo vacío.
        if (icon instanceof Gio.ThemedIcon)
            icon = Gio.ThemedIcon.new_from_names([...icon.get_names(), fallback]);
        this._icon.set(null, icon, fallback);
        this._app.text = n.source?.title ?? '';
        this._title.text = (n.title ?? '').replace(/\s+/g, ' ');
        this._body.text = (n.body ?? '').replace(/\s+/g, ' ');
        this._body.visible = !!this._body.text;
    }
}

export class NotificationSource {
    constructor(island, settings) {
        this._island = island;
        this._settings = settings;
        this._seq = 0;
        const tray = Main.messageTray;
        this._tray = tray;
        // Sombrea el método del prototipo solo en esta instancia; disable() lo borra.
        tray._showNotification = () => {
            while (tray._notificationQueue.length)
                this._show(tray._notificationQueue.shift());
            tray.emit('queue-changed');
        };
    }

    _show(n) {
        const item = {
            id: `notification-${++this._seq}`,
            transient: true,
            startExpanded: true,
            duration: n.urgency === MessageTray.Urgency.CRITICAL ? 0 : this._settings.get_int('notification-duration') * 1000,
            notification: n,
            buildView: () => new BannerView(this, item),
        };
        item._ids = [
            n.connect('destroy', () => this._island.remove(item.id)),
            n.connect('notify::title', () => this._island.refresh(item.id)),
            n.connect('notify::body', () => this._island.refresh(item.id)),
        ];
        item.onExpire = () => this._disconnect(item);
        this._island.push(item);
    }

    dismiss(item) {
        this._island.remove(item.id);
        this._disconnect(item);
    }

    _disconnect(item) {
        for (const id of item._ids ?? []) {
            try {
                item.notification.disconnect(id);
            } catch {}
        }
        item._ids = [];
    }

    destroy() {
        delete this._tray._showNotification;
    }
}
