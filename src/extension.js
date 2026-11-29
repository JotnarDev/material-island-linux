// Material Island para Linux (GNOME Shell 46).
// La isla vive centrada en la barra superior; cada fuente le da sus actividades.

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Island} from './island.js';
import {MediaSource} from './sources/media.js';
import {NotificationSource} from './sources/notifications.js';
import {OsdSource} from './sources/osd.js';
import {PowerSource} from './sources/power.js';

export default class MaterialIslandExtension extends Extension {
    enable() {
        this._island = new Island();
        this._sources = [
            new MediaSource(this._island),
            new NotificationSource(this._island),
            new OsdSource(this._island),
            new PowerSource(this._island),
        ];
    }

    disable() {
        for (const s of this._sources ?? [])
            s.destroy();
        this._sources = null;
        this._island?.destroy();
        this._island = null;
    }
}
