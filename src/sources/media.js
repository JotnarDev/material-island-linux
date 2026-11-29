// Música: cualquier reproductor MPRIS (Spotify, Firefox, Chromium, Rhythmbox, mpv...).
// Compacta: carátula · reloj (o título al pasar el ratón) · ecualizador.
// Expandida: carátula grande, título, artista, progreso y controles.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Art, Bars, LevelBar, iconButton, label, formatTime} from '../ui.js';

const MPRIS = 'org.mpris.MediaPlayer2.';
const PAUSED_GRACE = 20; // s que sigue la isla tras pausar
const ART_DIR = GLib.build_filenamev([GLib.get_user_cache_dir(), 'material-island', 'art']);

class Player {
    constructor(busName, onChange) {
        this.busName = busName;
        this._onChange = onChange;
        this.status = 'Stopped';
        this.title = '';
        this.artists = [];
        this.artUrl = '';
        this.artPath = null;
        this.length = 0;
        this.canNext = false;
        this.canPrev = false;
        this.identity = '';
        this.app = null;
        this.changedAt = 0;
        this._cancel = new Gio.Cancellable();

        Gio.DBusProxy.new(Gio.DBus.session, Gio.DBusProxyFlags.GET_INVALIDATED_PROPERTIES, null,
            busName, '/org/mpris/MediaPlayer2', 'org.mpris.MediaPlayer2.Player', this._cancel,
            (_o, res) => {
                try {
                    this._proxy = Gio.DBusProxy.new_finish(res);
                } catch {
                    return;
                }
                this._propsId = this._proxy.connect('g-properties-changed', () => this._read());
                this._read();
            });

        Gio.DBus.session.call(busName, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties',
            'GetAll', new GLib.Variant('(s)', ['org.mpris.MediaPlayer2']), null,
            Gio.DBusCallFlags.NONE, -1, this._cancel, (c, res) => {
                try {
                    const [props] = c.call_finish(res).recursiveUnpack();
                    this.identity = props.Identity ?? '';
                    if (props.DesktopEntry)
                        this.app = Shell.AppSystem.get_default().lookup_app(`${props.DesktopEntry}.desktop`);
                    this._onChange(this);
                } catch {}
            });
    }

    _get(name) {
        return this._proxy?.get_cached_property(name)?.recursiveUnpack();
    }

    _read() {
        const status = this._get('PlaybackStatus') ?? 'Stopped';
        const md = this._get('Metadata') ?? {};
        if (status !== this.status)
            this.changedAt = GLib.get_monotonic_time();
        this.status = status;
        this.title = typeof md['xesam:title'] === 'string' ? md['xesam:title'] : '';
        this.artists = Array.isArray(md['xesam:artist']) ? md['xesam:artist'].filter(a => typeof a === 'string') : [];
        this.length = Number(md['mpris:length'] ?? 0);
        this.canNext = !!this._get('CanGoNext');
        this.canPrev = !!this._get('CanGoPrevious');
        const art = typeof md['mpris:artUrl'] === 'string' ? md['mpris:artUrl'] : '';
        if (art !== this.artUrl) {
            this.artUrl = art;
            this.artPath = null;
            this._loadArt(art);
        }
        this._onChange(this);
    }

    _loadArt(url) {
        if (!url)
            return;
        if (url.startsWith('file://')) {
            this.artPath = Gio.File.new_for_uri(url).get_path();
            return;
        }
        if (!/^https?:\/\//.test(url))
            return;
        // Las URLs http(s) (Spotify, YouTube...) se bajan una vez a la caché.
        const name = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA1, url, -1);
        const dest = Gio.File.new_for_path(GLib.build_filenamev([ART_DIR, name]));
        if (dest.query_exists(null)) {
            this.artPath = dest.get_path();
            return;
        }
        GLib.mkdir_with_parents(ART_DIR, 0o700);
        Gio.File.new_for_uri(url).copy_async(dest, Gio.FileCopyFlags.OVERWRITE, GLib.PRIORITY_LOW,
            this._cancel, null, (f, res) => {
                try {
                    f.copy_finish(res);
                    if (this.artUrl === url) {
                        this.artPath = dest.get_path();
                        this._onChange(this);
                    }
                } catch {}
            });
    }

    get appName() {
        return this.app?.get_name() ?? this.identity;
    }

    get appIcon() {
        return this.app?.get_icon() ?? null;
    }

    call(method) {
        this._proxy?.call(method, null, Gio.DBusCallFlags.NONE, -1, null, null);
    }

    /** Posición actual en µs (MPRIS no la anuncia: hay que pedirla). */
    position(cb) {
        Gio.DBus.session.call(this.busName, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties',
            'Get', new GLib.Variant('(ss)', ['org.mpris.MediaPlayer2.Player', 'Position']), null,
            Gio.DBusCallFlags.NONE, 500, this._cancel, (c, res) => {
                try {
                    const [v] = c.call_finish(res).recursiveUnpack();
                    cb(Number(v));
                } catch {
                    cb(null);
                }
            });
    }

    raise() {
        if (this.app) {
            this.app.activate();
            return;
        }
        Gio.DBus.session.call(this.busName, '/org/mpris/MediaPlayer2', 'org.mpris.MediaPlayer2',
            'Raise', null, null, Gio.DBusCallFlags.NONE, -1, null, null);
    }

    destroy() {
        this._cancel.cancel();
        if (this._propsId)
            this._proxy.disconnect(this._propsId);
        this._proxy = null;
    }
}

class CompactView {
    constructor(src, h) {
        this._src = src;
        this.height = h;
        this.width = Math.max(240, h * 8);
        this.actor = new St.BoxLayout({style_class: 'mi-compact', width: this.width, height: h});
        this.actor.set_style(`padding: 0 ${Math.round(h * 0.3)}px 0 ${Math.round(h * 0.18)}px;`);
        const artSize = h - Math.round(h * 0.3);
        this._art = new Art(artSize, Math.round(artSize * 0.3));
        this._center = new St.Widget({layout_manager: new Clutter.BinLayout(), x_expand: true});
        this._clock = label('', 'mi-compact-clock', {x_align: Clutter.ActorAlign.CENTER});
        this._title = label('', 'mi-compact-title', {x_align: Clutter.ActorAlign.CENTER, opacity: 0});
        this._center.add_child(this._clock);
        this._center.add_child(this._title);
        this._bars = new Bars(Math.round(h * 0.5));
        this._bars.actor.height = Math.round(h * 0.5);
        this.actor.add_child(this._art.actor);
        this.actor.add_child(this._center);
        this.actor.add_child(this._bars.actor);

        // La isla tapa el reloj de la barra: lo repetimos dentro.
        this._clockSrc = Main.panel.statusArea.dateMenu?._clockDisplay ?? null;
        this._clockId = this._clockSrc?.connect('notify::text', () => this._syncClock()) ?? 0;
        this._syncClock();
        this.update();
    }

    _syncClock() {
        this._clock.text = this._clockSrc?.text ?? GLib.DateTime.new_now_local().format('%H:%M');
    }

    setHover(hover) {
        const mode = Clutter.AnimationMode.EASE_OUT_QUAD;
        this._clock.ease({opacity: hover ? 0 : 255, duration: 150, mode});
        this._title.ease({opacity: hover ? 255 : 0, duration: 150, mode});
    }

    update() {
        const p = this._src.current;
        if (!p)
            return;
        this._art.set(p.artPath, p.appIcon);
        this._title.text = p.title || p.appName;
        this._bars.setPlaying(p.status === 'Playing');
    }

    destroy() {
        this._bars.destroy();
        if (this._clockId)
            this._clockSrc.disconnect(this._clockId);
    }
}

class ExpandedView {
    constructor(src) {
        this._src = src;
        this.width = 420;
        this.height = 182;
        this.actor = new St.BoxLayout({style_class: 'mi-card', vertical: true, width: this.width, height: this.height});

        const top = new St.BoxLayout({style_class: 'mi-media-top'});
        this._art = new Art(76, 20, 'mi-art mi-art-big');
        this._art.actor.reactive = true;
        this._art.actor.connect('button-release-event', () => {
            this._src.current?.raise();
            return Clutter.EVENT_STOP;
        });
        const text = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER, style_class: 'mi-media-text'});
        this._app = label('', 'mi-caption');
        this._titleL = label('', 'mi-title');
        this._artist = label('', 'mi-body');
        text.add_child(this._app);
        text.add_child(this._titleL);
        text.add_child(this._artist);
        top.add_child(this._art.actor);
        top.add_child(text);

        const prog = new St.BoxLayout({style_class: 'mi-media-progress'});
        this._pos = label('0:00', 'mi-time');
        this._bar = new LevelBar(300, 6);
        this._bar.actor.x_expand = true;
        this._len = label('0:00', 'mi-time');
        prog.add_child(this._pos);
        prog.add_child(this._bar.actor);
        prog.add_child(this._len);

        const ctl = new St.BoxLayout({style_class: 'mi-media-controls', x_align: Clutter.ActorAlign.CENTER});
        this._prev = iconButton('media-skip-backward-symbolic', 'mi-ctl', () => this._src.current?.call('Previous'));
        this._play = iconButton('media-playback-start-symbolic', 'mi-ctl mi-ctl-main', () => this._src.current?.call('PlayPause'));
        this._next = iconButton('media-skip-forward-symbolic', 'mi-ctl', () => this._src.current?.call('Next'));
        ctl.add_child(this._prev);
        ctl.add_child(this._play);
        ctl.add_child(this._next);

        this.actor.add_child(top);
        this.actor.add_child(prog);
        this.actor.add_child(ctl);

        this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            this._poll();
            return GLib.SOURCE_CONTINUE;
        });
        this.update();
        this._poll();
    }

    _poll() {
        const p = this._src.current;
        p?.position(us => {
            if (us === null || !this._tickId)
                return;
            this._pos.text = formatTime(us);
            this._bar.set(p.length ? us / p.length : 0);
        });
    }

    update() {
        const p = this._src.current;
        if (!p)
            return;
        this._art.set(p.artPath, p.appIcon);
        this._app.text = p.appName;
        this._titleL.text = p.title || p.appName;
        this._artist.text = p.artists.join(', ');
        this._len.text = formatTime(p.length);
        this._play.child.icon_name = p.status === 'Playing' ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._prev.reactive = p.canPrev;
        this._prev.opacity = p.canPrev ? 255 : 90;
        this._next.reactive = p.canNext;
        this._next.opacity = p.canNext ? 255 : 90;
    }

    destroy() {
        if (this._tickId)
            GLib.source_remove(this._tickId);
        this._tickId = 0;
    }
}

export class MediaSource {
    constructor(island) {
        this._island = island;
        this._players = new Map();
        this.current = null;
        this._graceId = 0;

        this.item = {
            id: 'media',
            priority: 60,
            transient: false,
            hasExpanded: true,
            buildView: mode => mode === 'expanded' ? new ExpandedView(this) : new CompactView(this, island.compactHeight),
            activate: () => this.current?.raise(),
        };

        this._sub = Gio.DBus.session.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus',
            'NameOwnerChanged', '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
            (_c, _s, _p, _i, _sig, params) => {
                const [name, oldOwner, newOwner] = params.deepUnpack();
                if (!name.startsWith(MPRIS))
                    return;
                if (oldOwner)
                    this._remove(name);
                if (newOwner)
                    this._add(name);
            });

        Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
            'ListNames', null, new GLib.VariantType('(as)'), Gio.DBusCallFlags.NONE, -1, null, (c, res) => {
                try {
                    const [names] = c.call_finish(res).deepUnpack();
                    names.filter(n => n.startsWith(MPRIS)).forEach(n => this._add(n));
                } catch {}
            });
    }

    _add(name) {
        // playerctld solo reenvía otro reproductor: saldría repetido.
        if (this._players.has(name) || name.includes('playerctld'))
            return;
        this._players.set(name, new Player(name, () => this._update()));
    }

    _remove(name) {
        this._players.get(name)?.destroy();
        this._players.delete(name);
        this._update();
    }

    _update() {
        const all = [...this._players.values()].filter(p => p.title || p.status === 'Playing');
        const playing = all.filter(p => p.status === 'Playing').sort((a, b) => b.changedAt - a.changedAt);
        let next = playing[0] ?? null;
        if (!next && this.current && this._players.has(this.current.busName) && all.includes(this.current))
            next = this.current; // pausado: sigue un rato

        this.current = next;
        if (this._graceId) {
            GLib.source_remove(this._graceId);
            this._graceId = 0;
        }
        if (!next) {
            this._island.remove('media');
            return;
        }
        if (next.status !== 'Playing') {
            this._graceId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, PAUSED_GRACE, () => {
                if (this._island.isExpanded('media'))
                    return GLib.SOURCE_CONTINUE; // la estás mirando: no se va
                this._graceId = 0;
                if (this.current?.status !== 'Playing') {
                    this.current = null;
                    this._island.remove('media');
                }
                return GLib.SOURCE_REMOVE;
            });
        }
        this._island.set(this.item);
    }

    destroy() {
        Gio.DBus.session.signal_unsubscribe(this._sub);
        if (this._graceId)
            GLib.source_remove(this._graceId);
        for (const p of this._players.values())
            p.destroy();
        this._players.clear();
        this._island.remove('media');
    }
}
