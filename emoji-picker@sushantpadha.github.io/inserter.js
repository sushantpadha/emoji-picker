// Gets the picked text into the app that had focus before the picker opened.
//
// Wayland: the Shell is the input method for text-input-v3 clients, so it
// can commit text straight into the focused field, the same way the
// on-screen keyboard's emoji panel does. Nothing touches the clipboard.
//
// Everything else (Xorg session, XWayland apps, Wayland apps without
// text-input-v3 such as Qt 6.4): put the text on the clipboard, press
// Ctrl+V (Ctrl+Shift+V in terminals) with a virtual keyboard, then put the
// old clipboard text back.

import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// How long to wait for the app's text field to get input-method focus back
// after the picker's grab ends.
const FOCUS_WAIT_MS = 300;
const FOCUS_POLL_MS = 5;
// Delay between the grab ending and the paste keystroke, so the app has
// keyboard focus again.
const PASTE_DELAY_MS = 25;
// How long the app gets to read the clipboard before the old text returns.
const RESTORE_DELAY_MS = 600;

const TERMINALS = new Set([
    'gnome-terminal', 'gnome-terminal-server', 'org.gnome.terminal',
    'kgx', 'org.gnome.console', 'org.gnome.ptyxis', 'ptyxis',
    'kitty', 'alacritty', 'foot', 'footclient', 'org.wezfurlong.wezterm',
    'wezterm', 'tilix', 'com.gexperts.tilix', 'terminator', 'xterm',
    'uxterm', 'konsole', 'org.kde.konsole', 'xfce4-terminal', 'urxvt',
    'st', 'st-256color', 'com.mitchellh.ghostty', 'ghostty', 'blackbox',
    'com.raggesilver.blackbox', 'contour', 'warp', 'tabby', 'hyper',
]);

export class Inserter {
    constructor(settings) {
        this._settings = settings;
        this._device = null;
        this._sources = new Set();
    }

    destroy() {
        this._sources.forEach(id => GLib.source_remove(id));
        this._sources.clear();
        this._device?.run_dispose();
        this._device = null;
    }

    /**
     * @param {string} text what to insert
     * @param {object} target state captured when the picker opened/closed
     * @param {Meta.Window|null} target.window window focused before opening
     * @param {boolean} target.hadImFocus an input-method client had focus
     * @param {object|null} target.ownFocus the picker's own entry's IM focus
     */
    insert(text, target) {
        const method = this._settings.get_string('insert-method');
        if (method === 'copy') {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
            return;
        }
        if (method === 'paste' || (method === 'auto' && !this._canCommit(target))) {
            this._paste(text, target.window);
            return;
        }
        this._commitWhenFocused(text, target, method === 'auto');
    }

    _canCommit({window, hadImFocus}) {
        if (!Meta.is_wayland_compositor() || !hadImFocus)
            return false;
        // XWayland apps talk to IBus directly, not through the Shell.
        return !window || window.get_client_type() === Meta.WindowClientType.WAYLAND;
    }

    _commitWhenFocused(text, target, fallBack) {
        const deadline = GLib.get_monotonic_time() + FOCUS_WAIT_MS * 1000;
        const tryCommit = () => {
            const focus = Main.inputMethod.currentFocus;
            if (focus && focus !== target.ownFocus) {
                Main.inputMethod.commit(text);
                return true;
            }
            return false;
        };
        if (tryCommit())
            return;
        this._timeout(FOCUS_POLL_MS, () => {
            if (tryCommit())
                return GLib.SOURCE_REMOVE;
            if (GLib.get_monotonic_time() < deadline)
                return GLib.SOURCE_CONTINUE;
            if (fallBack)
                this._paste(text, target.window, 0);
            else
                console.warn('emoji-picker: no input-method focus to commit to');
            return GLib.SOURCE_REMOVE;
        });
    }

    _paste(text, window, delay = PASTE_DELAY_MS) {
        const clipboard = St.Clipboard.get_default();
        const restore = this._settings.get_boolean('restore-clipboard');
        const go = previous => {
            clipboard.set_text(St.ClipboardType.CLIPBOARD, text);
            this._timeout(delay, () => {
                this._pressPaste(isTerminal(window));
                if (restore && previous !== null) {
                    this._timeout(RESTORE_DELAY_MS, () => {
                        // Leave it alone if something else was copied since.
                        clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, now) => {
                            if (now === text)
                                clipboard.set_text(St.ClipboardType.CLIPBOARD, previous);
                        });
                        return GLib.SOURCE_REMOVE;
                    });
                }
                return GLib.SOURCE_REMOVE;
            });
        };
        if (restore)
            clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, previous) => go(previous ?? null));
        else
            go(null);
    }

    _pressPaste(withShift) {
        if (!this._device) {
            const seat = Clutter.get_default_backend().get_default_seat();
            this._device = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        }
        const keys = [Clutter.KEY_Control_L];
        if (withShift)
            keys.push(Clutter.KEY_Shift_L);
        keys.push(Clutter.KEY_v);
        let t = GLib.get_monotonic_time();
        for (const k of keys)
            this._device.notify_keyval(t++, k, Clutter.KeyState.PRESSED);
        for (const k of keys.reverse())
            this._device.notify_keyval(t++, k, Clutter.KeyState.RELEASED);
    }

    _timeout(ms, fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            const ret = fn();
            if (ret === GLib.SOURCE_REMOVE)
                this._sources.delete(id);
            return ret;
        });
        this._sources.add(id);
        return id;
    }
}

function isTerminal(window) {
    if (!window)
        return false;
    const ids = [window.get_wm_class(), window.get_wm_class_instance(), window.get_gtk_application_id()];
    return ids.some(id => id && TERMINALS.has(id.toLowerCase()));
}
