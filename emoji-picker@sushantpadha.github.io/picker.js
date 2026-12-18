// The pop-up. Built once and reused: opening only shows it and takes a
// grab. The grid is virtual: a fixed set of cells whose labels change as you
// scroll or search, so a search over ~1900 emoji relabels at most 70 cells.

import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {displayChar} from './emojiIndex.js';

const COLS = 10;
const ROWS = 7;
const MAX_RECENTS = 40;
const OPEN_ANIMATION_MS = 90;

const GROUP_ICONS = {
    'Smileys & Emotion': 'emoji-people-symbolic',
    'People & Body': 'emoji-body-symbolic',
    'Animals & Nature': 'emoji-nature-symbolic',
    'Food & Drink': 'emoji-food-symbolic',
    'Travel & Places': 'emoji-travel-symbolic',
    'Activities': 'emoji-activities-symbolic',
    'Objects': 'emoji-objects-symbolic',
    'Symbols': 'emoji-symbols-symbolic',
    'Flags': 'emoji-flags-symbolic',
};

export class Picker {
    /**
     * @param {object} params
     * @param {import('./emojiIndex.js').EmojiIndex} params.index emoji data
     * @param {import('gi://Gio').Settings} params.settings extension settings
     * @param {Function} params.onPick called with (text, target) after closing
     */
    constructor({index, settings, onPick}) {
        this._index = index;
        this._settings = settings;
        this._onPick = onPick;
        this._grab = null;
        this._items = [];
        this._sel = 0;
        this._top = 0;
        this._pending = [];
        this._scrollAccum = 0;

        this._categories = [
            {name: 'Recently used', icon: 'emoji-recent-symbolic', recent: true, items: []},
            ...index.groups.map(g => ({name: g.name, icon: GROUP_ICONS[g.name] ?? 'emoji-symbols-symbolic', items: g.items})),
        ];
        this._category = 1;
        this._tone = settings.get_int('skin-tone');
        this._loadRecents();
        this._settingsIds = [
            settings.connect('changed::skin-tone', () => {
                this._tone = settings.get_int('skin-tone');
                this._render();
            }),
            settings.connect('changed::recent-emoji', () => this._loadRecents()),
        ];

        this._build();
    }

    get isOpen() {
        return this._grab !== null;
    }

    destroy() {
        this.close();
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._settingsIds = [];
        this._backdrop.destroy();
    }

    // ---- building -------------------------------------------------------

    _build() {
        // Full-screen, transparent: catches clicks outside the pop-up.
        this._backdrop = new St.Widget({reactive: true, visible: false});
        this._backdrop.add_constraint(new Clutter.BindConstraint({
            source: global.stage, coordinate: Clutter.BindCoordinate.ALL,
        }));
        this._backdrop.connect('button-press-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });
        Main.layoutManager.uiGroup.add_child(this._backdrop);

        this._box = new St.BoxLayout({vertical: true, style_class: 'emoji-picker', reactive: true});
        this._box.connect('button-press-event', () => Clutter.EVENT_STOP);
        this._box.connect('scroll-event', (_a, event) => this._onScroll(event));
        this._backdrop.add_child(this._box);

        this._entry = new St.Entry({
            style_class: 'emoji-picker-search',
            hint_text: 'Search emoji',
            can_focus: true,
            x_expand: true,
            primary_icon: new St.Icon({icon_name: 'edit-find-symbolic', style_class: 'emoji-picker-search-icon'}),
        });
        this._entry.clutter_text.connect('text-changed', () => this._refresh(true));
        this._entry.clutter_text.connect('key-press-event', (_a, event) => this._onKeyPress(event));
        this._box.add_child(this._entry);

        const tabs = new St.BoxLayout({style_class: 'emoji-picker-tabs', x_align: Clutter.ActorAlign.CENTER});
        this._tabs = this._categories.map((cat, i) => {
            const button = new St.Button({
                style_class: 'emoji-picker-tab',
                child: new St.Icon({icon_name: cat.icon}),
                can_focus: false,
                accessible_name: cat.name,
            });
            button.connect('clicked', () => this._setCategory(i));
            tabs.add_child(button);
            return button;
        });
        this._box.add_child(tabs);

        this._sectionLabel = new St.Label({style_class: 'emoji-picker-section'});
        this._box.add_child(this._sectionLabel);

        const gridArea = new St.BoxLayout({style_class: 'emoji-picker-grid-area'});
        const grid = new St.BoxLayout({vertical: true, style_class: 'emoji-picker-grid'});
        this._cells = [];
        for (let r = 0; r < ROWS; r++) {
            const row = new St.BoxLayout({style_class: 'emoji-picker-row'});
            for (let c = 0; c < COLS; c++) {
                const slot = r * COLS + c;
                const cell = new St.Button({
                    style_class: 'emoji-picker-cell',
                    can_focus: false,
                    label: '',
                    button_mask: St.ButtonMask.ONE | St.ButtonMask.THREE,
                });
                cell._shown = '';
                cell.connect('notify::hover', () => {
                    if (cell.hover)
                        this._hover(slot);
                });
                cell.connect('clicked', (_b, button) => this._click(slot, button));
                row.add_child(cell);
                this._cells.push(cell);
            }
            grid.add_child(row);
        }
        gridArea.add_child(grid);

        this._track = new St.Widget({style_class: 'emoji-picker-scroll-track', y_expand: true});
        this._thumb = new St.Widget({style_class: 'emoji-picker-scroll-thumb'});
        this._track.add_child(this._thumb);
        this._track.connect('notify::height', () => this._renderScrollbar());
        gridArea.add_child(this._track);
        this._box.add_child(gridArea);

        const footer = new St.BoxLayout({style_class: 'emoji-picker-footer'});
        this._preview = new St.Label({style_class: 'emoji-picker-preview', y_align: Clutter.ActorAlign.CENTER});
        footer.add_child(this._preview);
        const info = new St.BoxLayout({vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._nameLabel = new St.Label({style_class: 'emoji-picker-name'});
        this._kwLabel = new St.Label({style_class: 'emoji-picker-keywords'});
        this._nameLabel.clutter_text.ellipsize = 3; // Pango.EllipsizeMode.END
        this._kwLabel.clutter_text.ellipsize = 3;
        info.add_child(this._nameLabel);
        info.add_child(this._kwLabel);
        footer.add_child(info);
        this._pendingLabel = new St.Label({style_class: 'emoji-picker-pending', y_align: Clutter.ActorAlign.CENTER});
        footer.add_child(this._pendingLabel);
        this._box.add_child(footer);

        const hints = new St.Label({
            style_class: 'emoji-picker-hints',
            text: '↵ insert   ⇧↵ queue   Tab section   Ctrl+C copy   Esc close',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._box.add_child(hints);
    }

    // ---- open / close ---------------------------------------------------

    open() {
        if (this.isOpen)
            return true;
        const window = global.display.focus_window;
        this._target = {
            window,
            hadImFocus: Main.inputMethod.currentFocus !== null,
            ownFocus: null,
        };

        this._pending = [];
        this._entry.text = '';
        this._category = this._categories[0].items.length ? 0 : 1;
        this._refresh(true);

        this._backdrop.show();
        Main.layoutManager.uiGroup.set_child_above_sibling(this._backdrop, null);
        this._place(window);

        const grab = Main.pushModal(this._backdrop, {actionMode: Shell.ActionMode.POPUP});
        if ((grab.get_seat_state() & Clutter.GrabState.KEYBOARD) === 0) {
            Main.popModal(grab);
            this._backdrop.hide();
            return false;
        }
        this._grab = grab;
        this._entry.grab_key_focus();

        this._box.remove_all_transitions();
        this._box.set({opacity: 0, scale_x: 0.97, scale_y: 0.97});
        this._box.ease({
            opacity: 255, scale_x: 1, scale_y: 1,
            duration: OPEN_ANIMATION_MS,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        return true;
    }

    close(text = null) {
        if (!this.isOpen)
            return;
        // Our own entry holds input-method focus right now; the inserter
        // waits for focus to move back to the app.
        this._target.ownFocus = Main.inputMethod.currentFocus;
        global.stage.set_key_focus(null);
        Main.popModal(this._grab);
        this._grab = null;
        this._box.remove_all_transitions();
        this._backdrop.hide();
        if (text)
            this._onPick(text, this._target);
        this._target = null;
    }

    toggle() {
        if (this.isOpen)
            this.close();
        else
            this.open();
    }

    _place(window) {
        const monitorIndex = window && !Main.overview.visible
            ? window.get_monitor() : Main.layoutManager.currentMonitor.index;
        const area = Main.layoutManager.getWorkAreaForMonitor(monitorIndex);
        const [, , natW, natH] = this._box.get_preferred_size();
        const x = area.x + Math.round((area.width - natW) / 2);
        const y = area.y + Math.max(0, Math.round((area.height - natH) * 0.4));
        this._box.set_position(x, y);
        this._box.set_pivot_point(0.5, 0.5);
    }

    // ---- model ----------------------------------------------------------

    _loadRecents() {
        const chars = this._settings.get_strv('recent-emoji');
        this._categories[0].items = chars.map(c => this._index.byChar.get(c)).filter(Boolean);
    }

    _setCategory(i) {
        const n = this._categories.length;
        this._category = ((i % n) + n) % n;
        if (this._category === 0 && !this._categories[0].items.length)
            this._category = i > 0 ? 1 : n - 1;
        if (this._entry.text)
            this._entry.text = ''; // triggers _refresh
        else
            this._refresh(true);
    }

    _refresh(resetSelection) {
        const query = this._entry.text;
        if (query.trim()) {
            this._items = this._index.search(query);
            const n = this._items.length;
            this._sectionLabel.text = n ? `${n} result${n === 1 ? '' : 's'}` : 'No emoji found';
        } else {
            const cat = this._categories[this._category];
            this._items = cat.items;
            this._sectionLabel.text = cat.name;
        }
        this._tabs.forEach((t, i) => {
            if (!query.trim() && i === this._category)
                t.add_style_pseudo_class('checked');
            else
                t.remove_style_pseudo_class('checked');
        });
        if (resetSelection) {
            this._sel = 0;
            this._top = 0;
        }
        this._render();
    }

    _render() {
        if (!this._cells)
            return;
        const base = this._top * COLS;
        for (let i = 0; i < this._cells.length; i++) {
            const cell = this._cells[i];
            const entry = this._items[base + i];
            const text = entry ? displayChar(entry, this._tone) : '';
            if (cell._shown !== text) {
                cell.label = text;
                cell._shown = text;
            }
            cell.reactive = Boolean(entry);
            if (entry && base + i === this._sel)
                cell.add_style_class_name('selected');
            else
                cell.remove_style_class_name('selected');
        }
        this._renderFooter();
        this._renderScrollbar();
    }

    _renderFooter() {
        const entry = this._items[this._sel];
        this._preview.text = entry ? displayChar(entry, this._tone) : '';
        this._nameLabel.text = entry ? entry.name : '';
        this._kwLabel.text = entry ? entry.keywords.replaceAll(' | ', ', ') : '';
        this._pendingLabel.text = this._pending.join('');
        this._pendingLabel.visible = this._pending.length > 0;
    }

    _renderScrollbar() {
        const rows = Math.ceil(this._items.length / COLS);
        const track = this._track.height;
        if (rows <= ROWS || track <= 0) {
            this._thumb.hide();
            return;
        }
        this._thumb.show();
        const h = Math.max(16, Math.round(track * ROWS / rows));
        this._thumb.set_size(this._track.width, h);
        this._thumb.y = Math.round((track - h) * this._top / (rows - ROWS));
    }

    _maxTop() {
        return Math.max(0, Math.ceil(this._items.length / COLS) - ROWS);
    }

    _select(index) {
        if (!this._items.length)
            return;
        this._sel = Math.max(0, Math.min(this._items.length - 1, index));
        const row = Math.floor(this._sel / COLS);
        if (row < this._top)
            this._top = row;
        else if (row >= this._top + ROWS)
            this._top = row - ROWS + 1;
        this._render();
    }

    _scrollBy(rows) {
        const top = Math.max(0, Math.min(this._maxTop(), this._top + rows));
        if (top === this._top)
            return;
        this._top = top;
        this._render();
    }

    _hover(slot) {
        const index = this._top * COLS + slot;
        if (index < this._items.length && index !== this._sel) {
            this._sel = index;
            this._render();
        }
    }

    // ---- picking --------------------------------------------------------

    _current() {
        const entry = this._items[this._sel];
        return entry ? {entry, text: displayChar(entry, this._tone)} : null;
    }

    _queue() {
        const cur = this._current();
        if (!cur)
            return;
        this._pending.push(cur.text);
        this._remember([cur.entry]);
        this._renderFooter();
    }

    _pick(copyOnly = false) {
        const cur = this._current();
        if (cur) {
            this._pending.push(cur.text);
            this._remember([cur.entry]);
        }
        const text = this._pending.join('');
        if (!text)
            return;
        if (copyOnly) {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
            this.close();
        } else {
            this.close(text);
        }
    }

    _remember(entries) {
        const recents = this._settings.get_strv('recent-emoji');
        for (const e of entries) {
            const i = recents.indexOf(e.char);
            if (i >= 0)
                recents.splice(i, 1);
            recents.unshift(e.char);
        }
        this._settings.set_strv('recent-emoji', recents.slice(0, MAX_RECENTS));
    }

    _click(slot, button) {
        const index = this._top * COLS + slot;
        if (index >= this._items.length)
            return;
        this._sel = index;
        const state = Clutter.get_current_event()?.get_state() ?? 0;
        if (button === Clutter.BUTTON_SECONDARY || (state & Clutter.ModifierType.SHIFT_MASK)) {
            this._queue();
            this._render();
        } else {
            this._pick();
        }
    }

    // ---- input ----------------------------------------------------------

    _onScroll(event) {
        const dir = event.get_scroll_direction();
        if (dir === Clutter.ScrollDirection.UP)
            this._scrollBy(-1);
        else if (dir === Clutter.ScrollDirection.DOWN)
            this._scrollBy(1);
        else if (dir === Clutter.ScrollDirection.SMOOTH) {
            const [, dy] = event.get_scroll_delta();
            this._scrollAccum += dy;
            const rows = Math.trunc(this._scrollAccum);
            if (rows) {
                this._scrollAccum -= rows;
                this._scrollBy(rows);
            }
        }
        return Clutter.EVENT_STOP;
    }

    _onKeyPress(event) {
        const key = event.get_key_symbol();
        const state = event.get_state();
        const ctrl = (state & Clutter.ModifierType.CONTROL_MASK) !== 0;
        const shift = (state & Clutter.ModifierType.SHIFT_MASK) !== 0;
        const alt = (state & Clutter.ModifierType.MOD1_MASK) !== 0;
        const searching = this._entry.text.trim() !== '';

        switch (key) {
        case Clutter.KEY_Escape:
            this.close();
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
        case Clutter.KEY_ISO_Enter:
            if (shift) {
                this._queue();
                this._render();
            } else {
                this._pick();
            }
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this._select(this._sel - COLS);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this._select(this._sel + COLS);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Left:
            if (ctrl)
                break;
            this._select(this._sel - 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Right:
            if (ctrl)
                break;
            this._select(this._sel + 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Page_Up:
            this._select(this._sel - COLS * ROWS);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Page_Down:
            this._select(this._sel + COLS * ROWS);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Tab:
            this._setCategory(searching ? 1 : this._category + 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_ISO_Left_Tab:
            this._setCategory(searching ? 1 : this._category - 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_c:
        case Clutter.KEY_C:
            if (ctrl && !this._entry.clutter_text.get_selection()) {
                this._pick(true);
                return Clutter.EVENT_STOP;
            }
            break;
        }
        // Alt+0 … Alt+9 jump to a section (0 = recently used).
        if (alt && key >= Clutter.KEY_0 && key <= Clutter.KEY_9) {
            this._setCategory(key - Clutter.KEY_0);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
}
