// Test driver, loaded next to the real extension in a headless Shell.
// Presses real keys through a virtual keyboard and checks what lands in a
// GTK text field. Config comes from $EMOJI_PICKER_TEST_DIR.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const UUID = 'emoji-picker@sushantpadha.github.io';
const DIR = GLib.getenv('EMOJI_PICKER_TEST_DIR');
const sleep = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => r() ?? GLib.SOURCE_REMOVE));

export default class TestDriver extends Extension {
    enable() {
        // The Shell re-enables extensions loaded after one that gets
        // disabled; never start a second run.
        if (globalThis.__emojiPickerTestStarted)
            return;
        globalThis.__emojiPickerTestStarted = true;
        this._results = {checks: [], log: []};
        this._run()
            .catch(e => this._log(`ERROR ${e}\n${e.stack}`))
            .finally(() => GLib.file_set_contents(`${DIR}/results.json`, JSON.stringify(this._results, null, 2)));
    }

    disable() {}

    _log(msg) {
        this._results.log.push(msg);
    }

    _check(name, got, want) {
        const ok = got === want;
        this._results.checks.push({name, ok, got, want});
    }

    async _waitFor(fn, ms = 5000) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            if (fn())
                return true;
            await sleep(20);
        }
        return false;
    }

    async _keys(keyvals, mods = []) {
        const t = () => GLib.get_monotonic_time();
        for (const m of mods)
            this._dev.notify_keyval(t(), m, Clutter.KeyState.PRESSED);
        for (const k of keyvals) {
            this._dev.notify_keyval(t(), k, Clutter.KeyState.PRESSED);
            this._dev.notify_keyval(t(), k, Clutter.KeyState.RELEASED);
            await sleep(15);
        }
        for (const m of mods.reverse())
            this._dev.notify_keyval(t(), m, Clutter.KeyState.RELEASED);
        await sleep(30);
    }

    _type(text) {
        return this._keys([...text].map(c => Clutter.unicode_to_keysym(c.codePointAt(0))));
    }

    _hotkey() {
        return this._keys([Clutter.KEY_period], [Clutter.KEY_Super_L]);
    }

    async _shot(name) {
        const file = Gio.File.new_for_path(`${DIR}/${name}.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Shell.Screenshot().screenshot(false, stream);
        stream.close(null);
    }

    _readOut(path) {
        try {
            return new TextDecoder().decode(GLib.file_get_contents(path)[1]);
        } catch {
            return '';
        }
    }

    _clipboard() {
        return new Promise(r => St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_c, t) => r(t)));
    }

    async _launchEntry(name, backend) {
        const out = `${DIR}/${name}.txt`;
        GLib.file_set_contents(out, '');
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
        launcher.setenv('GDK_BACKEND', backend, true);
        launcher.set_stdout_file_path(`${DIR}/${name}.log`);
        launcher.set_stderr_file_path(`${DIR}/${name}.err`);
        const proc = launcher.spawnv(['gjs', '-m', `${DIR}/entry-app.js`, out, name]);
        const focused = await this._waitFor(() => global.display.focus_window?.title === 'entry-test', 10000);
        this._check(`${name}: test window focused`, focused, true);
        await sleep(300);
        return {out, proc};
    }

    async _run() {
        await this._waitFor(() => !Main.layoutManager._startingUp, 20000);
        Main.overview.hide();
        await sleep(500);
        const ext = Main.extensionManager.lookup(UUID)?.stateObj;
        this._check('extension loaded', Boolean(ext), true);
        if (!ext)
            return;
        this._dev = Clutter.get_default_backend().get_default_seat()
            .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const settings = ext._settings;
        settings.reset('recent-emoji');
        settings.set_string('insert-method', 'auto');
        await this._waitFor(() => ext._picker !== null);
        this._check('picker prebuilt at idle', ext._picker !== null, true);
        if (!Meta.is_wayland_compositor()) {
            await this._runXorg(ext, settings);
            return;
        }

        // --- Wayland GTK app, direct commit ---
        const wl = await this._launchEntry('wayland', 'wayland');
        this._log(`im focus before open: ${Main.inputMethod.currentFocus !== null}`);

        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'SENTINEL');
        await this._hotkey();
        this._check('hotkey opens picker', ext._picker.isOpen, true);
        await sleep(150);
        await this._shot('01-open');
        await this._type('thumbs');
        await sleep(50);
        this._check('search "thumbs" first hit', ext._picker._items[0]?.char, '👍');
        await this._shot('02-search');
        await this._keys([Clutter.KEY_Return]);
        this._check('Enter closes picker', ext._picker.isOpen, false);
        await sleep(500);
        this._check('wayland commit: text in field', this._readOut(wl.out), '👍');
        this._check('wayland commit: clipboard untouched', await this._clipboard(), 'SENTINEL');

        // Same again with the commit-only method, so no paste fallback can hide a failure.
        settings.set_string('insert-method', 'commit');

        // Queue two with Shift+Enter, then Enter.
        await this._hotkey();
        await this._type('fire');
        await this._keys([Clutter.KEY_Return], [Clutter.KEY_Shift_L]);
        this._check('Shift+Enter keeps picker open', ext._picker.isOpen, true);
        await this._keys(Array(4).fill(Clutter.KEY_BackSpace));
        await this._type('rocket');
        await sleep(50);
        await this._shot('03-queued');
        await this._keys([Clutter.KEY_Return]);
        await sleep(500);
        this._check('queue: both emoji typed', this._readOut(wl.out), '👍🔥🚀');
        this._check('commit-only: clipboard untouched', await this._clipboard(), 'SENTINEL');
        settings.set_string('insert-method', 'auto');

        // Arrow navigation in a category, then Esc.
        await this._hotkey();
        this._check('reopens on recents', ext._picker._sectionLabel.text, 'Recently used');
        await this._keys([Clutter.KEY_Tab]);
        await this._keys([Clutter.KEY_Right, Clutter.KEY_Right, Clutter.KEY_Down]);
        this._check('arrows move selection', ext._picker._sel, 12);
        await sleep(100);
        await this._shot('04-category');
        await this._keys([Clutter.KEY_Escape]);
        await sleep(300);
        this._check('Esc closes without typing', ext._picker.isOpen === false && this._readOut(wl.out) === '👍🔥🚀', true);

        // Skin tone setting.
        settings.set_int('skin-tone', 3);
        await this._hotkey();
        await this._type('waving hand');
        await sleep(50);
        await this._shot('05-tone');
        await this._keys([Clutter.KEY_Return]);
        await sleep(500);
        this._check('skin tone applied', this._readOut(wl.out), '👍🔥🚀👋🏽');
        settings.set_int('skin-tone', 0);

        // Paste path with clipboard restore.
        settings.set_string('insert-method', 'paste');
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'OLD-CLIP');
        await sleep(100);
        await this._hotkey();
        await this._type('cat');
        await this._keys([Clutter.KEY_Return]);
        await sleep(400);
        this._check('paste path: text in field', this._readOut(wl.out), '👍🔥🚀👋🏽🐈');
        await sleep(800);
        this._check('clipboard restored', await this._clipboard(), 'OLD-CLIP');
        settings.set_string('insert-method', 'auto');

        this._check('recents saved', settings.get_strv('recent-emoji').join(''), '🐈👋🚀🔥👍');

        // Open latency: toggle() to the next painted frame.
        const times = [];
        for (let i = 0; i < 5; i++) {
            const t0 = GLib.get_monotonic_time();
            const painted = new Promise(r => {
                const id = global.stage.connect('after-paint', () => {
                    global.stage.disconnect(id);
                    r(GLib.get_monotonic_time());
                });
            });
            ext.toggle();
            const t1 = GLib.get_monotonic_time();
            const t2 = await painted;
            times.push({toggleMs: (t1 - t0) / 1000, firstFrameMs: (t2 - t0) / 1000});
            ext.toggle();
            await sleep(200);
        }
        this._results.openTimings = times;

        // Search speed inside the Shell.
        const t0 = GLib.get_monotonic_time();
        for (const q of ['heart', 'face with', 'flag', 'zzz', 'cat'])
            ext._picker._index.search(q);
        this._results.searchMsPerQuery = (GLib.get_monotonic_time() - t0) / 5000;

        wl.proc.force_exit();
        await sleep(300);

        // --- XWayland GTK app: auto mode must fall back to paste ---
        if (GLib.find_program_in_path('Xwayland')) {
            const xw = await this._launchEntry('xwayland', 'x11');
            const win = global.display.focus_window;
            this._log(`xwayland client type: ${win?.get_client_type()}`);
            await this._hotkey();
            await this._type('grinning face');
            await this._keys([Clutter.KEY_Return]);
            await sleep(900);
            this._check('xwayland (auto -> paste): text in field', this._readOut(xw.out), '😀');
            xw.proc.force_exit();
        }

        // Disable and re-enable: no errors, hotkey works again.
        Main.extensionManager.disableExtension(UUID);
        await sleep(300);
        this._check('disable removes picker actor', Main.layoutManager.uiGroup.get_children()
            .some(a => a.get_first_child()?.has_style_class_name?.('emoji-picker')), false);
        Main.extensionManager.enableExtension(UUID);
        await sleep(500);
        const ext2 = Main.extensionManager.lookup(UUID)?.stateObj;
        await this._hotkey();
        this._check('re-enabled: hotkey opens picker', ext2?._picker?.isOpen, true);
        await this._keys([Clutter.KEY_Escape]);

        // Preferences window opens and renders.
        Gio.Subprocess.new(['gnome-extensions', 'prefs', UUID], Gio.SubprocessFlags.NONE);
        const prefsShown = await this._waitFor(() => global.display.focus_window?.title?.includes('Emoji'), 15000);
        this._check('prefs window opens', prefsShown, true);
        await sleep(1500);
        await this._shot('06-prefs');
        this._log('done');
    }

    // Xorg session: no input-method route, so auto mode pastes via XTest.
    async _runXorg(ext, settings) {
        const x = await this._launchEntry('xorg', 'x11');
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'OLD-CLIP');
        await sleep(100);
        await this._hotkey();
        this._check('xorg: hotkey opens picker', ext._picker.isOpen, true);
        await this._type('thumbs');
        await sleep(50);
        await this._shot('x11-search');
        await this._keys([Clutter.KEY_Return]);
        await sleep(500);
        this._check('xorg (auto -> paste): text in field', this._readOut(x.out), '👍');
        await sleep(800);
        this._check('xorg: clipboard restored', await this._clipboard(), 'OLD-CLIP');
        this._check('xorg: recents saved', settings.get_strv('recent-emoji').join(''), '👍');
        x.proc.force_exit();
        this._log('done');
    }
}
