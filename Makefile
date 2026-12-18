UUID := emoji-picker@sushantpadha.github.io
ZIP  := dist/$(UUID).shell-extension.zip
SRC  := $(wildcard $(UUID)/*.js) $(UUID)/metadata.json $(UUID)/stylesheet.css \
        $(UUID)/data/emoji.json $(wildcard $(UUID)/schemas/*.xml)

.PHONY: pack install uninstall lint prefs log clean

pack: $(ZIP)

$(ZIP): $(SRC)
	@mkdir -p dist
	gnome-extensions pack $(UUID) --force -o dist \
	  --extra-source=emojiIndex.js --extra-source=inserter.js \
	  --extra-source=picker.js --extra-source=data

install: $(ZIP)
	gnome-extensions install --force $(ZIP)
	@echo "Now log out and back in (Wayland) or Alt+F2 r (Xorg), then: gnome-extensions enable $(UUID)"

uninstall:
	gnome-extensions uninstall $(UUID)

lint:
	npx --yes eslint@9 $(UUID)
	glib-compile-schemas --strict --dry-run $(UUID)/schemas

prefs:
	gnome-extensions prefs $(UUID)

log:
	journalctl -f -o cat /usr/bin/gnome-shell

clean:
	rm -rf dist
