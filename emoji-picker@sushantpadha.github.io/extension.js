import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {EmojiIndex} from './emojiIndex.js';
import {Inserter} from './inserter.js';
import {Picker} from './picker.js';

export default class EmojiPickerExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._inserter = new Inserter(this._settings);
        this._picker = null;

        // Load the data and build the pop-up when the Shell is idle (about
        // 50 ms), so login isn't held up and the first open is instant.
        this._buildId = GLib.idle_add(GLib.PRIORITY_LOW, () => {
            this._buildId = 0;
            this._ensurePicker();
            return GLib.SOURCE_REMOVE;
        });

        Main.wm.addKeybinding('toggle-picker', this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this.toggle());
    }

    disable() {
        Main.wm.removeKeybinding('toggle-picker');
        if (this._buildId) {
            GLib.source_remove(this._buildId);
            this._buildId = 0;
        }
        this._picker?.destroy();
        this._picker = null;
        this._inserter?.destroy();
        this._inserter = null;
        this._settings = null;
    }

    toggle() {
        this._ensurePicker().toggle();
    }

    _ensurePicker() {
        this._picker ??= new Picker({
            index: EmojiIndex.load(this.dir.get_child('data').get_child('emoji.json')),
            settings: this._settings,
            onPick: (text, target) => this._inserter.insert(text, target),
        });
        return this._picker;
    }
}
