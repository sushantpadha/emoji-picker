// Emoji data and search. Pure JS apart from Gio for loading, so it can be
// tested with plain gjs outside the Shell.

const TONE_COUNT = 5;

/**
 * Fold a string for matching: drop accents, lowercase, punctuation to spaces.
 *
 * @param {string} s text
 * @returns {string}
 */
export function fold(s) {
    return s.normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

export class EmojiIndex {
    /**
     * @param {import('gi://Gio').File} file the emoji.json file
     * @returns {EmojiIndex}
     */
    static load(file) {
        const [, bytes] = file.load_contents(null);
        return new EmojiIndex(JSON.parse(new TextDecoder().decode(bytes)));
    }

    constructor(data) {
        this.groups = [];
        this.all = [];
        this.byChar = new Map();
        for (const group of data.groups) {
            const items = group.emoji.map(([char, name, keywords, tones]) => {
                const nameFold = fold(name);
                const entry = {
                    char,
                    name,
                    keywords,
                    tones: tones?.length === TONE_COUNT ? tones : null,
                    order: this.all.length,
                    nameWords: ` ${nameFold} `,
                    nameFold,
                    hay: ` ${nameFold} ${fold(keywords)} `,
                };
                this.all.push(entry);
                this.byChar.set(char, entry);
                if (entry.tones)
                    entry.tones.forEach(t => this.byChar.set(t, entry));
                return entry;
            });
            this.groups.push({name: group.name, items});
        }
    }

    /**
     * Find emoji matching a query. Every word of the query has to start a
     * word of the emoji's name or keywords (falling back to anywhere in
     * them). Name matches rank above keyword matches.
     *
     * @param {string} query what the user typed
     * @returns {object[]} matching entries, best first
     */
    search(query) {
        const raw = query.trim();
        if (!raw)
            return [];
        const q = fold(raw);
        if (!q) {
            // The query is an emoji (or other symbols): look it up directly.
            const hits = [...new Set([...raw].map(c => this.byChar.get(c)).filter(Boolean))];
            const whole = this.byChar.get(raw);
            return whole ? [whole, ...hits.filter(h => h !== whole)] : hits;
        }
        const tokens = q.split(' ');
        const words = tokens.map(t => ` ${t} `);
        const prefixes = tokens.map(t => ` ${t}`);
        const scored = [];
        for (const e of this.all) {
            // Lower is better. Whole words beat prefixes, the name beats
            // keywords: "joy" finds 😂 before 🕹️ (joystick).
            let score;
            if (e.nameFold === q)
                score = 0;
            else if (words.every(w => e.nameWords.includes(w)))
                score = 1;
            else if (words.every(w => e.hay.includes(w)))
                score = 2;
            else if (e.nameFold.startsWith(q))
                score = 3;
            else if (prefixes.every(p => e.nameWords.includes(p)))
                score = 4;
            else if (prefixes.every(p => e.hay.includes(p)))
                score = 5;
            else if (tokens.every(t => e.hay.includes(t)))
                score = 6;
            else
                continue;
            scored.push([score, e]);
        }
        // Within the name tiers shorter names first ("red heart" before
        // "heart with ribbon"), otherwise Unicode order.
        scored.sort((a, b) => a[0] - b[0] ||
            ((a[0] === 1 || a[0] === 3) && a[1].name.length - b[1].name.length) ||
            a[1].order - b[1].order);
        return scored.map(s => s[1]);
    }
}

/**
 * The character to show and insert for an entry at a skin tone.
 *
 * @param {object} entry index entry
 * @param {number} tone 0 for default, 1-5 light to dark
 * @returns {string}
 */
export function displayChar(entry, tone) {
    return tone > 0 && entry.tones ? entry.tones[tone - 1] : entry.char;
}
