// Preferencias de Material Island (app Extensiones, o clic derecho en la isla).
// Cada cambio se guarda en GSettings y la isla lo aplica al momento con una vista previa.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const PRESETS = [
    {name: 'Material', bg: '#000000', accent: '#A8C7FA'},
    {name: 'Ink', bg: '#111318', accent: '#A8C7FA'},
    {name: 'Light', bg: '#F8F9FC', accent: '#0B57D0'},
    {name: 'Mint', bg: '#000000', accent: '#6DD58C'},
    {name: 'Sunset', bg: '#1A1110', accent: '#FFB59E'},
    {name: 'Lavender', bg: '#141218', accent: '#CFBCFF'},
];

function comboRow(settings, key, title, subtitle, options) {
    const row = new Adw.ComboRow({
        title, subtitle,
        model: Gtk.StringList.new(options.map(o => o.label)),
    });
    const sync = () => {
        const i = options.findIndex(o => o.value === settings.get_string(key));
        row.selected = Math.max(0, i);
    };
    sync();
    row.connect('notify::selected', () => settings.set_string(key, options[row.selected].value));
    settings.connect(`changed::${key}`, sync);
    return row;
}

function spinRow(settings, key, title, subtitle, lower, upper, step = 1) {
    const row = new Adw.SpinRow({
        title, subtitle,
        adjustment: new Gtk.Adjustment({lower, upper, step_increment: step, page_increment: step * 10}),
    });
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({title, subtitle});
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    return row;
}

function toHex(rgba) {
    return `#${[rgba.red, rgba.green, rgba.blue].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function colorRow(settings, key, title, subtitle) {
    const button = new Gtk.ColorDialogButton({
        dialog: new Gtk.ColorDialog({with_alpha: false, title}),
        valign: Gtk.Align.CENTER,
    });
    const sync = () => {
        const c = new Gdk.RGBA();
        if (c.parse(settings.get_string(key)) && toHex(c) !== toHex(button.rgba))
            button.rgba = c;
    };
    sync();
    button.connect('notify::rgba', () => {
        const hex = toHex(button.rgba);
        if (hex !== settings.get_string(key).toUpperCase())
            settings.set_string(key, hex);
    });
    settings.connect(`changed::${key}`, sync);
    const row = new Adw.ActionRow({title, subtitle, activatable_widget: button});
    row.add_suffix(button);
    return row;
}

/** Fila de muestras: cada una pinta el fondo con una pastilla del color de acento dentro. */
function presetsRow(settings) {
    const css = new Gtk.CssProvider();
    css.load_from_string(PRESETS.map((p, i) => `
        .mi-swatch-${i} { background: ${p.bg}; border-radius: 999px; min-width: 54px; min-height: 26px;
                          padding: 0; border: 1px solid alpha(currentColor, 0.15); }
        .mi-swatch-${i} .dot { background: ${p.accent}; border-radius: 999px; min-width: 22px; min-height: 8px; }
    `).join('\n'));
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    const box = new Gtk.FlowBox({
        selection_mode: Gtk.SelectionMode.NONE,
        max_children_per_line: 6,
        column_spacing: 10, row_spacing: 10,
        margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12,
        homogeneous: true,
    });
    PRESETS.forEach((p, i) => {
        const dot = new Gtk.Box({css_classes: ['dot'], halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER});
        const b = new Gtk.Button({child: dot, css_classes: [`mi-swatch-${i}`], tooltip_text: p.name,
            halign: Gtk.Align.CENTER});
        b.connect('clicked', () => {
            settings.set_string('background-color', p.bg);
            settings.set_string('accent-color', p.accent);
        });
        const col = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
        col.append(b);
        col.append(new Gtk.Label({label: p.name, css_classes: ['caption', 'dim-label']}));
        box.append(col);
    });
    return box;
}

export default class MaterialIslandPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const s = this.getSettings();
        window.set_default_size(620, 720);

        // ---------- Position ----------
        const pos = new Adw.PreferencesPage({title: 'Position', icon_name: 'view-dual-symbolic'});
        const where = new Adw.PreferencesGroup({
            title: 'Where it sits',
            description: 'Changes show up right away with a short preview on the island. Right-click the island to come back here.',
        });
        where.add(comboRow(s, 'position', 'Edge', 'Top grows downwards, bottom grows upwards', [
            {value: 'bottom', label: 'Bottom'},
            {value: 'top', label: 'Top (under the bar)'},
        ]));
        where.add(comboRow(s, 'alignment', 'Alignment', null, [
            {value: 'left', label: 'Left'},
            {value: 'center', label: 'Centre'},
            {value: 'right', label: 'Right'},
        ]));
        where.add(spinRow(s, 'margin-vertical', 'Distance from the edge', 'Pixels from the top or bottom', 0, 400));
        const side = spinRow(s, 'margin-horizontal', 'Distance from the side', 'Only for left or right alignment', 0, 2000, 4);
        const syncSide = () => (side.sensitive = s.get_string('alignment') !== 'center');
        syncSide();
        s.connect('changed::alignment', syncSide);
        where.add(side);
        pos.add(where);

        const look = new Adw.PreferencesGroup({title: 'Size and behaviour'});
        look.add(spinRow(s, 'size', 'Pill height', 'Height of the compact island, in pixels', 26, 48));
        look.add(switchRow(s, 'hide-in-overview', 'Hide in Activities', 'So it never covers the dash'));
        pos.add(look);
        window.add(pos);

        // ---------- Colours ----------
        const colors = new Adw.PreferencesPage({title: 'Colours', icon_name: 'applications-graphics-symbolic'});
        const presets = new Adw.PreferencesGroup({title: 'Presets'});
        presets.add(presetsRow(s));
        colors.add(presets);

        const custom = new Adw.PreferencesGroup({
            title: 'Custom',
            description: 'Text colour adjusts itself: a light background gets dark text.',
        });
        custom.add(colorRow(s, 'background-color', 'Background', 'The island itself'));
        custom.add(colorRow(s, 'accent-color', 'Accent', 'Equaliser, progress bars, play button'));
        custom.add(spinRow(s, 'background-opacity', 'Background opacity', 'Percent', 40, 100, 5));
        const reset = new Gtk.Button({label: 'Reset colours', valign: Gtk.Align.CENTER, css_classes: ['flat']});
        reset.connect('clicked', () => ['background-color', 'accent-color', 'background-opacity'].forEach(k => s.reset(k)));
        custom.set_header_suffix(reset);
        colors.add(custom);
        window.add(colors);

        // ---------- Activities ----------
        const acts = new Adw.PreferencesPage({title: 'Activities', icon_name: 'view-grid-symbolic'});
        const what = new Adw.PreferencesGroup({title: 'What the island shows'});
        what.add(switchRow(s, 'show-media', 'Music', 'Any player: Spotify, Firefox, Chromium, Rhythmbox…'));
        what.add(switchRow(s, 'show-notifications', 'Notifications', 'Off: GNOME shows its usual banners again'));
        what.add(switchRow(s, 'show-osd', 'Volume and brightness', 'Off: GNOME shows its usual pop-up again'));
        what.add(switchRow(s, 'show-battery', 'Battery', 'Plugged in, unplugged, charged, low'));
        acts.add(what);
        const timing = new Adw.PreferencesGroup({title: 'Timing'});
        timing.add(spinRow(s, 'notification-duration', 'Notification time', 'Seconds on the island (hovering keeps it open)', 2, 30));
        acts.add(timing);
        window.add(acts);
    }
}
