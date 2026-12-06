.PHONY: validate preview design shots

# Additive Strapi website candidate only; does not start the legacy Payload app.
validate:
	npm test --prefix web
	npm run build --prefix web
	gitleaks dir web --no-banner --redact

# Local editing loop. RUNTIME is a private folder outside Git; CMS is the companion Strapi app.
# The same command starts a new runtime or restarts an existing one with its saved content.
preview:
	@test -n "$(RUNTIME)" -a -n "$(CMS)" || (echo "Usage: make preview RUNTIME=/absolute/runtime CMS=/absolute/cms" && exit 2)
	node web/local-preview.mjs "$(RUNTIME)" "$(CMS)"

# Design mode: restarts on every change in web/ and reads the running runtime's CMS.
design:
	@test -n "$(RUNTIME)" || (echo "Usage: make design RUNTIME=/absolute/runtime [PORT=4321]" && exit 2)
	node --watch-path=web web/dev.mjs "$(RUNTIME)" $(or $(PORT),4321)

# Headless screenshots of all six pages (desktop and mobile). SCHEME is light or dark.
shots:
	@test -n "$(URL)" -a -n "$(OUT)" || (echo "Usage: make shots URL=http://127.0.0.1:PORT OUT=/absolute/folder [SCHEME=light]" && exit 2)
	node web/shots.mjs "$(URL)" "$(OUT)" $(or $(SCHEME),light)
