// Tiny GTK 4 window with one text field; writes the field's text to ARGV[0]
// whenever it changes. Used by run-headless.sh as the "focused app".
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

const out = ARGV[0];
const app = new Gtk.Application({
    application_id: `local.EmojiTestEntry${ARGV[1] ?? ''}`,
    flags: Gio.ApplicationFlags.NON_UNIQUE,
});
app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: 'entry-test', default_width: 420, default_height: 80});
    const entry = new Gtk.Entry();
    entry.connect('changed', () => GLib.file_set_contents(out, entry.text));
    win.set_child(entry);
    win.present();
    entry.grab_focus();
});
app.run([]);
