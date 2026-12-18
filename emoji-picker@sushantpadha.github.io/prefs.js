import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const METHODS = [
    ['auto', 'Automatic', 'Type directly where the app supports it, otherwise paste'],
    ['commit', 'Type directly', 'Input method commit (Wayland apps with text-input-v3)'],
    ['paste', 'Paste', 'Clipboard + Ctrl+V (Ctrl+Shift+V in terminals)'],
    ['copy', 'Copy only', 'Put the emoji on the clipboard and do nothing else'],
];
const TONES = ['Default', 'Light 🏻', 'Medium-light 🏼', 'Medium 🏽', 'Medium-dark 🏾', 'Dark 🏿'];

export default class EmojiPickerPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        window.add(page);

        const general = new Adw.PreferencesGroup();
        page.add(general);

        general.add(this._shortcutRow(window, settings));

        const method = new Adw.ComboRow({
            title: 'Insert method',
            model: Gtk.StringList.new(METHODS.map(m => m[1])),
            selected: Math.max(0, METHODS.findIndex(m => m[0] === settings.get_string('insert-method'))),
        });
        const updateSubtitle = () => (method.subtitle = METHODS[method.selected][2]);
        updateSubtitle();
        method.connect('notify::selected', () => {
            settings.set_string('insert-method', METHODS[method.selected][0]);
            updateSubtitle();
        });
        general.add(method);

        const restore = new Adw.SwitchRow({
            title: 'Restore clipboard after pasting',
            subtitle: 'Only applies when the emoji is pasted',
        });
        settings.bind('restore-clipboard', restore, 'active', 0);
        general.add(restore);

        const tone = new Adw.ComboRow({
            title: 'Skin tone',
            model: Gtk.StringList.new(TONES),
            selected: settings.get_int('skin-tone'),
        });
        tone.connect('notify::selected', () => settings.set_int('skin-tone', tone.selected));
        general.add(tone);

        const recents = new Adw.ActionRow({title: 'Recently used'});
        const clear = new Gtk.Button({label: 'Clear', valign: Gtk.Align.CENTER});
        clear.connect('clicked', () => settings.reset('recent-emoji'));
        const syncClear = () => (clear.sensitive = settings.get_strv('recent-emoji').length > 0);
        syncClear();
        settings.connect('changed::recent-emoji', syncClear);
        recents.add_suffix(clear);
        general.add(recents);
    }

    _shortcutRow(window, settings) {
        const row = new Adw.ActionRow({
            title: 'Shortcut',
            subtitle: 'Click, then press keys. Backspace disables, Esc cancels.',
            activatable: true,
        });
        const label = new Gtk.ShortcutLabel({
            disabled_text: 'Disabled',
            valign: Gtk.Align.CENTER,
        });
        const sync = () => (label.accelerator = settings.get_strv('toggle-picker')[0] ?? '');
        sync();
        settings.connect('changed::toggle-picker', sync);
        row.add_suffix(label);

        let controller = null;
        const stop = () => {
            if (controller) {
                window.remove_controller(controller);
                controller = null;
            }
            row.subtitle = 'Click, then press keys. Backspace disables, Esc cancels.';
        };
        row.connect('activated', () => {
            if (controller)
                return;
            row.subtitle = 'Press the new shortcut…';
            controller = new Gtk.EventControllerKey();
            controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE);
            controller.connect('key-pressed', (_c, keyval, keycode, state) => {
                const mods = state & Gtk.accelerator_get_default_mod_mask();
                if (!mods && keyval === Gdk.KEY_Escape) {
                    stop();
                    return true;
                }
                if (!mods && keyval === Gdk.KEY_BackSpace) {
                    settings.set_strv('toggle-picker', []);
                    stop();
                    return true;
                }
                if (isModifier(keyval))
                    return true;
                const accel = Gtk.accelerator_name_with_keycode(null, keyval, keycode, mods);
                if (Gtk.accelerator_valid(keyval, mods) || keyval >= Gdk.KEY_F1 && keyval <= Gdk.KEY_F35) {
                    settings.set_strv('toggle-picker', [accel]);
                    stop();
                }
                return true;
            });
            window.add_controller(controller);
        });
        return row;
    }
}

function isModifier(keyval) {
    return [
        Gdk.KEY_Shift_L, Gdk.KEY_Shift_R, Gdk.KEY_Control_L, Gdk.KEY_Control_R,
        Gdk.KEY_Alt_L, Gdk.KEY_Alt_R, Gdk.KEY_Super_L, Gdk.KEY_Super_R,
        Gdk.KEY_Meta_L, Gdk.KEY_Meta_R, Gdk.KEY_ISO_Level3_Shift, Gdk.KEY_Caps_Lock,
    ].includes(keyval);
}
